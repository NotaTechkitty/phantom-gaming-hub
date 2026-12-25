export { PassTheBombRoom } from "./roomDO";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SITE_PASSCODE = "123465";
const ROBOTS_HEADER = "noindex, nofollow, noarchive, nosnippet, noimageindex";

function constantTimeEqual(aStr: string, bStr: string): boolean {
  const enc = new TextEncoder();
  const a = enc.encode(aStr);
  const b = enc.encode(bStr);
  const sameLen = a.byteLength === b.byteLength;
  let diff = sameLen ? 0 : 1;
  const len = Math.min(a.byteLength, b.byteLength);
  for (let i = 0; i < len; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function withNoIndex(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("X-Robots-Tag", ROBOTS_HEADER);
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function generateRoomCode(len = 6): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // Site-wide private access code gate
    if (pathname === "/api/access" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as { passcode?: string };
      const provided = typeof body.passcode === "string" ? body.passcode.trim() : "";
      if (provided && constantTimeEqual(provided, SITE_PASSCODE)) {
        return withNoIndex(Response.json({ ok: true }));
      }
      return withNoIndex(
        Response.json({ ok: false, error: "Incorrect access code." }, { status: 401 })
      );
    }

    // Create a new room (accepts optional roomCode, maxPlayers, password)
    if (pathname === "/api/rooms" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as {
        roomCode?: string;
        maxPlayers?: number;
        password?: string;
      };
      const cleanedCode = (body.roomCode || "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 6);
      const roomCode = cleanedCode.length === 6 ? cleanedCode : generateRoomCode(6);
      const hostToken = crypto.randomUUID();
      const stub = env.BOMB_ROOMS.getByName(roomCode);
      const res = await stub.fetch(
        new Request("https://room.internal/init", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            roomCode,
            hostToken,
            maxPlayers: body.maxPlayers,
            password: body.password,
          }),
        })
      );
      const data = await res.json<{
        roomCode: string;
        hostToken: string;
        hasPassword: boolean;
        maxPlayers: number;
      }>();
      return Response.json(data, { status: 201 });
    }

    // Room status lookup
    const infoMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)\/info$/);
    if (infoMatch && request.method === "GET") {
      const roomCode = infoMatch[1].toUpperCase();
      const stub = env.BOMB_ROOMS.getByName(roomCode);
      return stub.fetch(new Request("https://room.internal/info"));
    }

    // WebSocket upgrade route
    const wsMatch = pathname.match(/^\/ws\/room\/([A-Za-z0-9_-]+)$/);
    if (wsMatch) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 426 });
      }
      const roomCode = wsMatch[1].toUpperCase();
      const stub = env.BOMB_ROOMS.getByName(roomCode);
      return stub.fetch(request);
    }

    // Clean /host route for Host screen
    if (pathname === "/host" || pathname === "/host/") {
      const assetUrl = new URL("/host.html", request.url);
      return withNoIndex(await env.ASSETS.fetch(new Request(assetUrl.toString(), request)));
    }

    // Clean /play route for mobile controller
    if (pathname === "/play" || pathname === "/play/") {
      const assetUrl = new URL("/play.html", request.url);
      return withNoIndex(await env.ASSETS.fetch(new Request(assetUrl.toString(), request)));
    }

    return withNoIndex(await env.ASSETS.fetch(request));
  },
};
