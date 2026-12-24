import { DurableObject } from "cloudflare:workers";
import type {
  ClientMessage,
  DeltaPacket,
  ServerMessage,
  SocketAttachment,
} from "../shared/types";
import type { RoomState } from "../shared/types";
import {
  addLog,
  advanceRoomTo,
  buildHostView,
  buildPlayerView,
  computeNextAlarmAt,
  createInitialRoomState,
  finishMatch,
  handlePassCommit,
  handlePassHoldCancel,
  handlePassHoldStart,
  handlePlayerDisconnect,
  joinOrReconnectPlayer,
  kickPlayer,
  pauseGame,
  processEffectRolls,
  resetToLobby,
  resumeGame,
  startMatch,
  startRound,
  updateLobbyConfig,
} from "./gameEngine";

export const HOST_GRACE_PERIOD_MS = 60_000;

export class PassTheBombRoom extends DurableObject<Env> {
  private roomState: RoomState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          state_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
      const rows = this.ctx.storage.sql
        .exec<{ state_json: string }>("SELECT state_json FROM room_state WHERE id = 1")
        .toArray();
      if (rows.length > 0) {
        try {
          this.roomState = JSON.parse(rows[0].state_json) as RoomState;
        } catch {
          this.roomState = null;
        }
      }
    });
  }

  private persistState(now: number): void {
    if (!this.roomState) return;
    this.ctx.storage.sql.exec(
      `INSERT INTO room_state (id, state_json, updated_at)
       VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
      JSON.stringify(this.roomState),
      now
    );
  }

  private hasActiveSockets(exclude?: WebSocket): boolean {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      if (ws.readyState === WebSocket.OPEN) return true;
    }
    return false;
  }

  private async destroyRoom(now: number, reason: string): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      this.sendJson(ws, { type: "ROOM_CLOSED", serverNow: now, reason });
      try {
        ws.close(4005, "Room closed");
      } catch {
        // ignore closed sockets
      }
    }
    this.ctx.storage.sql.exec("DELETE FROM room_state");
    this.roomState = null;
    await this.ctx.storage.deleteAlarm();
  }

  private async scheduleNextAlarm(now: number, excludeWs?: WebSocket): Promise<void> {
    if (!this.roomState) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const deadline = this.roomState.hostReconnectDeadlineAt ?? null;
    // In lobby or finished, stay fully hibernated unless empty OR waiting on Host grace period
    if (this.roomState.phase === "lobby" || this.roomState.phase === "finished") {
      if (deadline !== null) {
        await this.ctx.storage.setAlarm(Math.max(now + 20, Math.ceil(deadline)));
        return;
      }
      if (this.hasActiveSockets(excludeWs)) {
        await this.ctx.storage.deleteAlarm();
        return;
      }
      const cleanupAt = Math.max(now + 20, this.roomState.cleanupAt);
      await this.ctx.storage.setAlarm(cleanupAt);
      return;
    }
    const nextAt = computeNextAlarmAt(this.roomState, now);
    if (nextAt !== null) {
      await this.ctx.storage.setAlarm(nextAt);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private sendJson(ws: WebSocket, payload: ServerMessage): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Closed socket; close handler will clean up
    }
  }

  private getAttachment(ws: WebSocket): SocketAttachment | null {
    try {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      return att ?? null;
    } catch {
      return null;
    }
  }

  private broadcastFullState(now: number, receivedBombPlayerId?: number): void {
    if (!this.roomState) return;
    const hostView = buildHostView(this.roomState, now);
    for (const ws of this.ctx.getWebSockets()) {
      const att = this.getAttachment(ws);
      if (!att) continue;
      if (att.role === "host") {
        this.sendJson(ws, { type: "FULL_STATE", role: "host", serverNow: now, state: hostView });
      } else {
        const playerView = buildPlayerView(this.roomState, att.playerId, now);
        this.sendJson(ws, {
          type: "FULL_STATE",
          role: "player",
          serverNow: now,
          state: playerView,
          receivedBomb:
            receivedBombPlayerId !== undefined && att.playerId === receivedBombPlayerId,
        });
      }
    }
  }

  private broadcastDelta(
    now: number,
    delta: DeltaPacket,
    receivedBombPlayerId?: number
  ): void {
    if (!this.roomState) return;
    const hostView = buildHostView(this.roomState, now);
    for (const ws of this.ctx.getWebSockets()) {
      const att = this.getAttachment(ws);
      if (!att) continue;
      if (att.role === "host") {
        this.sendJson(ws, {
          type: "DELTA",
          serverNow: now,
          delta: {
            reason: delta.reason,
            logs: delta.logs,
            eventBanner: delta.eventBanner,
          },
          hostState: hostView,
        });
      } else {
        const playerView = buildPlayerView(this.roomState, att.playerId, now);
        this.sendJson(ws, {
          type: "DELTA",
          serverNow: now,
          delta: {
            reason: delta.reason,
            logs: delta.logs,
            eventBanner: delta.eventBanner,
            holdInterrupted:
              delta.holdInterrupted && playerView.isHolding ? delta.holdInterrupted : undefined,
          },
          receivedBomb:
            receivedBombPlayerId !== undefined && att.playerId === receivedBombPlayerId,
          playerState: playerView,
        });
      }
    }
  }

  private ensureRoom(roomCode: string, now: number, hostToken?: string): RoomState {
    if (!this.roomState) {
      const token = hostToken || crypto.randomUUID();
      this.roomState = createInitialRoomState(roomCode, token, now);
      this.persistState(now);
    }
    return this.roomState;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();

    if (url.pathname.endsWith("/init") && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as {
        roomCode?: string;
        hostToken?: string;
        maxPlayers?: number;
        password?: string;
      };
      const code = (body.roomCode || "ROOM01").toUpperCase();
      const hostToken = body.hostToken || crypto.randomUUID();
      const maxPlayers =
        typeof body.maxPlayers === "number" && Number.isFinite(body.maxPlayers)
          ? Math.max(2, Math.min(20, Math.round(body.maxPlayers)))
          : undefined;
      const password = typeof body.password === "string" ? body.password.trim().slice(0, 32) : "";
      this.roomState = createInitialRoomState(
        code,
        hostToken,
        now,
        maxPlayers ? { maxPlayers } : undefined,
        password
      );
      this.persistState(now);
      await this.scheduleNextAlarm(now);
      return Response.json({
        roomCode: this.roomState.roomCode,
        hostToken: this.roomState.hostToken,
        hasPassword: Boolean(this.roomState.roomPassword),
        maxPlayers: this.roomState.config.maxPlayers,
      });
    }

    if (url.pathname.endsWith("/info")) {
      if (!this.roomState) {
        return Response.json({ exists: false }, { status: 404 });
      }
      const view = buildHostView(this.roomState, now);
      return Response.json({
        exists: true,
        roomCode: view.roomCode,
        phase: view.phase,
        aliveCount: view.aliveCount,
        totalPlayers: view.totalPlayers,
        maxPlayers: view.configSummary.maxPlayers,
        hasPassword: view.hasPassword,
      });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const parts = url.pathname.split("/").filter(Boolean);
    const roomCode = (parts[parts.length - 1] || "ROOM01").toUpperCase();
    const roleParam = url.searchParams.get("role") === "host" ? "host" : "player";

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (roleParam === "host") {
      const providedHostToken = url.searchParams.get("hostToken") || "";
      if (!this.roomState) {
        server.accept();
        this.sendJson(server, {
          type: "ROOM_CLOSED",
          serverNow: now,
          reason: "Room no longer exists.",
        });
        server.close(4005, "Room closed");
        return new Response(null, { status: 101, webSocket: client });
      }
      const state = this.roomState;
      if (state.hostToken && providedHostToken !== state.hostToken) {
        server.accept();
        this.sendJson(server, {
          type: "ERROR",
          serverNow: now,
          code: "INVALID_HOST_TOKEN",
          message: "Invalid host token for this room.",
        });
        server.close(4003, "Forbidden");
        return new Response(null, { status: 101, webSocket: client });
      }

      // Close any stale host socket before attaching the reconnected host
      for (const oldWs of this.ctx.getWebSockets("host")) {
        try {
          oldWs.close(4000, "Replaced by host reconnect");
        } catch {
          // ignore
        }
      }

      const wasGrace = state.hostReconnectDeadlineAt != null;
      state.hostReconnectDeadlineAt = null;
      const attachment: SocketAttachment = {
        role: "host",
        playerId: null,
        sessionToken: state.hostToken,
        roomCode: state.roomCode,
      };
      this.ctx.acceptWebSocket(server, ["host"]);
      server.serializeAttachment(attachment);

      if (state.phase === "playing") {
        advanceRoomTo(state, now);
      }
      if (wasGrace) {
        this.persistState(now);
        this.broadcastFullState(now);
      } else {
        this.sendJson(server, {
          type: "FULL_STATE",
          role: "host",
          serverNow: now,
          state: buildHostView(state, now),
        });
      }
      await this.scheduleNextAlarm(now);
      return new Response(null, { status: 101, webSocket: client });
    }

    const state = this.ensureRoom(roomCode, now);

    // Player connection
    const name = url.searchParams.get("name") || "PLAYER";
    const incomingToken = url.searchParams.get("sessionToken") || crypto.randomUUID();
    const providedPassword = (url.searchParams.get("password") || "").trim();

    // Check room password for NEW players (returning sessionToken bypasses password on F5 reconnect)
    const isReturningPlayer = state.players.some((p) => p.sessionToken === incomingToken);
    if (!isReturningPlayer && state.roomPassword) {
      const enc = new TextEncoder();
      const a = enc.encode(providedPassword);
      const b = enc.encode(state.roomPassword);
      const sameLen = a.byteLength === b.byteLength;
      let diff = sameLen ? 0 : 1;
      const len = Math.min(a.byteLength, b.byteLength);
      for (let i = 0; i < len; i++) {
        diff |= a[i] ^ b[i];
      }
      if (!providedPassword || diff !== 0) {
        server.accept();
        const code = !providedPassword ? "PASSWORD_REQUIRED" : "WRONG_PASSWORD";
        const msg = !providedPassword
          ? "This room requires a password."
          : "Incorrect room password.";
        this.sendJson(server, { type: "ERROR", serverNow: now, message: msg, code });
        server.close(4004, msg);
        return new Response(null, { status: 101, webSocket: client });
      }
    }

    if (state.phase === "playing") {
      advanceRoomTo(state, now);
    }

    const joined = joinOrReconnectPlayer(state, { name, sessionToken: incomingToken }, now);
    if (!joined.ok) {
      server.accept();
      this.sendJson(server, { type: "ERROR", serverNow: now, message: joined.error });
      server.close(4001, joined.error);
      return new Response(null, { status: 101, webSocket: client });
    }

    // Close any stale duplicate WebSocket with same sessionToken
    for (const oldWs of this.ctx.getWebSockets()) {
      const oldAtt = this.getAttachment(oldWs);
      if (oldAtt && oldAtt.role === "player" && oldAtt.playerId === joined.player.id) {
        try {
          oldWs.close(4000, "Replaced by new session");
        } catch {
          // ignore
        }
      }
    }

    const attachment: SocketAttachment = {
      role: "player",
      playerId: joined.player.id,
      sessionToken: incomingToken,
      roomCode: state.roomCode,
    };
    this.ctx.acceptWebSocket(server, ["player", `p:${joined.player.id}`]);
    server.serializeAttachment(attachment);

    this.persistState(now);
    const isHoldingNow = state.bombs.some((b) => b.holderId === joined.player.id && joined.player.alive);
    this.sendJson(server, {
      type: "FULL_STATE",
      role: "player",
      serverNow: now,
      state: buildPlayerView(state, joined.player.id, now),
      sessionToken: incomingToken,
      receivedBomb: isHoldingNow,
    });
    this.broadcastFullState(now);
    await this.scheduleNextAlarm(now);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string" || !this.roomState) return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(message) as ClientMessage;
    } catch {
      return;
    }

    const now = Date.now();
    const att = this.getAttachment(ws);
    if (!att) return;
    const state = this.roomState;

    if (msg.type === "PING") {
      this.sendJson(ws, { type: "PONG", serverNow: now, clientTs: msg.clientTs });
      return;
    }

    if (msg.type === "HOST_RECONNECT") {
      const matchCode = (msg.roomCode || "").toUpperCase() === state.roomCode;
      const matchToken = Boolean(msg.hostToken && msg.hostToken === state.hostToken);
      if (!matchCode || !matchToken) {
        this.sendJson(ws, {
          type: "ERROR",
          serverNow: now,
          code: "INVALID_HOST_TOKEN",
          message: "Invalid host token for this room.",
        });
        return;
      }
      state.hostReconnectDeadlineAt = null;
      this.persistState(now);
      this.broadcastFullState(now);
      await this.scheduleNextAlarm(now);
      return;
    }

    // Host commands
    if (att.role === "host") {
      switch (msg.type) {
        case "HOST_UPDATE_CONFIG": {
          const res = updateLobbyConfig(state, msg.patch);
          if (!res.ok) {
            this.sendJson(ws, { type: "ERROR", serverNow: now, message: res.error });
            return;
          }
          this.persistState(now);
          this.broadcastFullState(now);
          await this.scheduleNextAlarm(now);
          return;
        }
        case "HOST_KICK_PLAYER": {
          const res = kickPlayer(state, msg.playerId, now);
          if (!res.ok) {
            this.sendJson(ws, { type: "ERROR", serverNow: now, message: res.error });
            return;
          }
          for (const targetWs of this.ctx.getWebSockets(`p:${msg.playerId}`)) {
            this.sendJson(targetWs, {
              type: "KICKED",
              serverNow: now,
              reason: "You were removed from the room by Host.",
            });
            try {
              targetWs.close(4002, "Kicked");
            } catch {
              // ignore
            }
          }
          this.persistState(now);
          this.broadcastFullState(now, res.newHolderId);
          await this.scheduleNextAlarm(now);
          return;
        }
        case "HOST_START_MATCH": {
          const res = startMatch(state, now);
          if (!res.ok) {
            this.sendJson(ws, { type: "ERROR", serverNow: now, message: res.error });
            return;
          }
          this.persistState(now);
          const firstHolderId = state.bombs[0]?.holderId;
          this.broadcastFullState(now, firstHolderId);
          await this.scheduleNextAlarm(now);
          return;
        }
        case "HOST_PAUSE_TOGGLE": {
          if (state.phase === "playing") {
            const res = pauseGame(state, now);
            if (!res.ok) {
              this.sendJson(ws, { type: "ERROR", serverNow: now, message: res.error });
              return;
            }
          } else if (state.phase === "paused") {
            const res = resumeGame(state, now);
            if (!res.ok) {
              this.sendJson(ws, { type: "ERROR", serverNow: now, message: res.error });
              return;
            }
          } else {
            return;
          }
          this.persistState(now);
          this.broadcastFullState(now);
          await this.scheduleNextAlarm(now);
          return;
        }
        case "HOST_FINISH_MATCH": {
          if (state.phase === "lobby" || state.phase === "finished") return;
          if (state.phase === "playing") {
            advanceRoomTo(state, now);
          }
          const currentPhase: string = state.phase;
          if (currentPhase !== "finished") {
            finishMatch(state, now, false);
          }
          this.persistState(now);
          this.broadcastFullState(now);
          await this.scheduleNextAlarm(now);
          return;
        }
        case "HOST_TOGGLE_TIMER": {
          state.showTimer = Boolean(msg.showTimer);
          state.config.ui.defaultShowTimer = state.showTimer;
          this.persistState(now);
          this.broadcastDelta(now, { reason: "timer_visibility" });
          return;
        }
        case "HOST_RESET_LOBBY": {
          resetToLobby(state, now);
          this.persistState(now);
          this.broadcastFullState(now);
          await this.scheduleNextAlarm(now);
          return;
        }
        case "HOST_CLOSE_ROOM": {
          await this.destroyRoom(now, "Host closed the room.");
          return;
        }
        default:
          return;
      }
    }

    // Player commands
    if (att.role !== "player" || att.playerId === null) return;

    switch (msg.type) {
      case "PASS_HOLD_START": {
        const res = handlePassHoldStart(state, att.playerId, now);
        if (!res.ok) {
          this.sendJson(ws, { type: "PASS_REJECTED", serverNow: now, reason: res.reason });
          return;
        }
        this.broadcastDelta(now, { reason: "hold_start" });
        await this.scheduleNextAlarm(now);
        return;
      }
      case "PASS_HOLD_CANCEL": {
        handlePassHoldCancel(state, att.playerId, now);
        this.broadcastDelta(now, { reason: "hold_cancel" });
        return;
      }
      case "PASS_COMMIT": {
        const res = handlePassCommit(state, att.playerId, now);
        if (!res.ok) {
          if (res.events?.exploded || res.events?.gameOver) {
            this.persistState(now);
            this.broadcastFullState(now, state.bombs[0]?.holderId);
            await this.scheduleNextAlarm(now);
          } else {
            this.sendJson(ws, { type: "PASS_REJECTED", serverNow: now, reason: res.reason });
          }
          return;
        }
        this.persistState(now);
        this.broadcastDelta(
          now,
          { reason: res.wasRandom ? "pass_random" : "pass", logs: state.logs.slice(-4) },
          res.toPlayer.id
        );
        await this.scheduleNextAlarm(now);
        return;
      }
      default:
        return;
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    if (!this.roomState) return;
    // Ignore close events caused by socket replacement or explicit room teardown
    if (code === 4000 || code === 4005) return;

    const now = Date.now();
    const att = this.getAttachment(ws);

    if (!att || att.role === "host") {
      if (att && att.role === "host") {
        const anotherHostOpen = this.ctx
          .getWebSockets("host")
          .some((other) => other !== ws && other.readyState === WebSocket.OPEN);
        if (!anotherHostOpen) {
          // Unexpected disconnect / tab close: keep room alive for 60s grace period
          this.roomState.hostReconnectDeadlineAt = now + HOST_GRACE_PERIOD_MS;
          this.persistState(now);
          this.broadcastFullState(now);
          await this.scheduleNextAlarm(now, ws);
          return;
        }
      }
      return;
    }

    if (att.playerId === null) return;

    const stillConnected = this.ctx
      .getWebSockets(`p:${att.playerId}`)
      .some((other) => other !== ws && other.readyState === WebSocket.OPEN);
    if (stillConnected) return;

    const ev = handlePlayerDisconnect(this.roomState, att.playerId, now);
    if (
      (this.roomState.phase === "lobby" || this.roomState.phase === "finished") &&
      !this.hasActiveSockets(ws)
    ) {
      this.roomState.cleanupAt = now + this.roomState.config.cleanup.idleRoomTtlMs;
    }
    this.persistState(now);
    if (ev.exploded || ev.gameOver) {
      this.broadcastFullState(now, this.roomState.bombs[0]?.holderId);
    } else {
      this.broadcastDelta(now, { reason: "disconnect", logs: this.roomState.logs.slice(-4) });
    }
    await this.scheduleNextAlarm(now, ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws, 1006);
  }

  async alarm(): Promise<void> {
    if (!this.roomState) return;
    const state = this.roomState;
    const now = Date.now();

    // Host 60s reconnect grace period expired without host returning -> tear down room completely
    if (
      typeof state.hostReconnectDeadlineAt === "number" &&
      now >= state.hostReconnectDeadlineAt - 20
    ) {
      const hostOnline = this.ctx
        .getWebSockets("host")
        .some((s) => s.readyState === WebSocket.OPEN);
      if (!hostOnline) {
        await this.destroyRoom(now, "Host disconnected for too long. Room closed.");
        return;
      }
      state.hostReconnectDeadlineAt = null;
      this.persistState(now);
    }

    if (state.phase === "intermission") {
      if (state.roundStartAt !== null && now >= state.roundStartAt - 20) {
        startRound(state, now);
        this.persistState(now);
        this.broadcastFullState(now, state.bombs[0]?.holderId);
      }
      await this.scheduleNextAlarm(now);
      return;
    }

    if (state.phase === "lobby" || state.phase === "finished") {
      if (!this.hasActiveSockets() && now >= state.cleanupAt - 20) {
        this.ctx.storage.sql.exec("DELETE FROM room_state");
        this.roomState = null;
        await this.ctx.storage.deleteAlarm();
        return;
      }
      await this.scheduleNextAlarm(now);
      return;
    }

    if (state.phase === "playing") {
      const adv = advanceRoomTo(state, now);
      let critical = adv.exploded || adv.gameOver || adv.subPhaseStarted || adv.effectsChanged || adv.passed;

      if (state.phase === "playing" && state.nextRollAt !== null && now >= state.nextRollAt - 20) {
        const roll = processEffectRolls(state, now);
        if (roll.effectsChanged || roll.passed || roll.holdInterrupted) {
          critical = true;
          this.broadcastDelta(
            now,
            {
              reason: roll.holdInterrupted ? "hold_interrupted" : "effect",
              eventBanner: roll.banner ?? undefined,
              holdInterrupted: roll.holdInterrupted ?? undefined,
              logs: state.logs.slice(-4),
            },
            roll.passed ? state.bombs[0]?.holderId : undefined
          );
        }
      }

      if (adv.exploded || adv.gameOver || adv.subPhaseStarted || adv.roundEnded) {
        this.persistState(now);
        this.broadcastFullState(
          now,
          adv.subPhaseStarted ? state.bombs[0]?.holderId : undefined
        );
      } else if (adv.passed) {
        this.persistState(now);
        this.broadcastDelta(
          now,
          { reason: "disconnect_autopass", eventBanner: adv.banner ?? undefined },
          state.bombs[0]?.holderId
        );
      } else if (adv.effectsChanged) {
        this.persistState(now);
        this.broadcastDelta(now, { reason: "effect_expired" });
      } else if (critical) {
        this.persistState(now);
      } else if (this.hasActiveSockets()) {
        // Periodic lightweight heartbeat sync so clients stay exact without SQLite writes
        this.broadcastDelta(now, { reason: "tick" });
      }
      await this.scheduleNextAlarm(now);
      return;
    }

    await this.scheduleNextAlarm(now);
  }

  // Optional debug/unused log helper safeguard
  public appendSystemLog(text: string): void {
    if (!this.roomState) return;
    addLog(this.roomState, text, Date.now());
  }
}
