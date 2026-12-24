// Modular FreezeFX Overlay Controller (Web Animations API, zero external libs)
(function (global) {
  const ASSET_BASE = "assets/freeze/";
  const reducedMotion = () => false; // Always run full choreography in test-user preview

  let root = null;
  let fogEl = null;
  let edgesGroup = null;
  let cornerEls = [];
  let edgeEls = [];
  let decalEls = [];
  let mistEls = [];
  let flakeEls = [];
  let sparkleEls = [];

  let activeAnims = [];
  let isFrozen = false;
  let intensity = 1;
  let finishTimer = null;

  function makeImg(src, cls, styleObj) {
    const img = document.createElement("img");
    img.src = ASSET_BASE + src;
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.className = cls;
    if (styleObj) Object.assign(img.style, styleObj);
    return img;
  }

  function ensureDom() {
    if (root) return root;
    root = document.createElement("div");
    root.id = "freezeFxLayer";
    root.className = "freeze-fx-layer";
    root.setAttribute("aria-hidden", "true");
    root.style.setProperty("--fx-intensity", String(intensity));

    // Radial icy fog
    fogEl = document.createElement("div");
    fogEl.className = "freeze-fx-fog";
    root.appendChild(fogEl);

    // Edges & Corners group (for unified idle breathing)
    edgesGroup = document.createElement("div");
    edgesGroup.className = "freeze-fx-edges-group";
    edgesGroup.style.position = "absolute";
    edgesGroup.style.inset = "0";
    root.appendChild(edgesGroup);

    // 4 tiling edges
    const edgeNames = ["top", "bottom", "left", "right"];
    edgeEls = edgeNames.map((side) => {
      const el = document.createElement("div");
      el.className = `freeze-fx-edge freeze-fx-edge-${side}`;
      edgesGroup.appendChild(el);
      return el;
    });

    // 4 viewport corners
    cornerEls = [
      makeImg("corner-tl.png", "freeze-fx-corner freeze-fx-corner-tl"),
      makeImg("corner-tr.png", "freeze-fx-corner freeze-fx-corner-tr"),
      makeImg("corner-bl.png", "freeze-fx-corner freeze-fx-corner-bl"),
      makeImg("corner-br.png", "freeze-fx-corner freeze-fx-corner-br"),
    ];
    cornerEls.forEach((el) => edgesGroup.appendChild(el));

    // Decals (cracks & fern around outer edges)
    decalEls = [
      makeImg("crack-01.png", "freeze-fx-decal freeze-fx-decal-crack-1"),
      makeImg("crack-02.png", "freeze-fx-decal freeze-fx-decal-crack-2"),
      makeImg("fern.png", "freeze-fx-decal freeze-fx-decal-fern-1"),
      makeImg("fern.png", "freeze-fx-decal freeze-fx-decal-fern-2"),
    ];
    decalEls.forEach((el) => root.appendChild(el));

    // Mist clouds hugging outer left/right edges
    mistEls = [
      makeImg("mist-1.png", "freeze-fx-mist freeze-fx-mist-1"),
      makeImg("mist-2.png", "freeze-fx-mist freeze-fx-mist-2"),
      makeImg("mist-1.png", "freeze-fx-mist freeze-fx-mist-3"),
    ];
    mistEls.forEach((el) => root.appendChild(el));

    // Snowflakes strictly distributed along outer edges (never center)
    const flakePositions = [
      { file: "snowflake-1.png", top: "9%", left: "5%", w: "clamp(20px, 4.2vmin, 38px)" },
      { file: "snowflake-2.png", top: "14%", right: "6%", w: "clamp(18px, 3.8vmin, 34px)" },
      { file: "snowflake-3.png", bottom: "16%", left: "6%", w: "clamp(20px, 4.2vmin, 36px)" },
      { file: "snowflake-1.png", bottom: "12%", right: "5%", w: "clamp(18px, 3.8vmin, 34px)" },
      { file: "snowflake-2.png", top: "48%", left: "2.2%", w: "clamp(16px, 3.2vmin, 28px)" },
      { file: "snowflake-3.png", top: "42%", right: "2.5%", w: "clamp(16px, 3.2vmin, 28px)" },
    ];
    flakeEls = flakePositions.map((p) => {
      const st = { width: p.w };
      if (p.top) st.top = p.top;
      if (p.bottom) st.bottom = p.bottom;
      if (p.left) st.left = p.left;
      if (p.right) st.right = p.right;
      const el = makeImg(p.file, "freeze-fx-particle freeze-fx-flake", st);
      root.appendChild(el);
      return el;
    });

    // Sparkles strictly along outer border edges
    const sparklePositions = [
      { file: "sparkle-1.png", top: "6%", left: "22%", w: "clamp(14px, 3vmin, 26px)" },
      { file: "sparkle-2.png", top: "7%", right: "20%", w: "clamp(12px, 2.4vmin, 22px)" },
      { file: "sparkle-3.png", top: "28%", left: "3%", w: "clamp(10px, 2vmin, 18px)" },
      { file: "sparkle-1.png", bottom: "28%", right: "3.2%", w: "clamp(13px, 2.6vmin, 24px)" },
      { file: "sparkle-2.png", bottom: "6%", left: "26%", w: "clamp(12px, 2.4vmin, 20px)" },
      { file: "sparkle-3.png", bottom: "7%", right: "24%", w: "clamp(10px, 2vmin, 18px)" },
    ];
    sparkleEls = sparklePositions.map((p) => {
      const st = { width: p.w };
      if (p.top) st.top = p.top;
      if (p.bottom) st.bottom = p.bottom;
      if (p.left) st.left = p.left;
      if (p.right) st.right = p.right;
      const el = makeImg(p.file, "freeze-fx-particle freeze-fx-sparkle", st);
      root.appendChild(el);
      return el;
    });

    document.body.appendChild(root);
    return root;
  }

  function clearAnims() {
    if (finishTimer) {
      clearTimeout(finishTimer);
      finishTimer = null;
    }
    for (const a of activeAnims) {
      try {
        a.cancel();
      } catch {
        // ignore
      }
    }
    activeAnims = [];
  }

  function track(anim) {
    activeAnims.push(anim);
    return anim;
  }

  function setIntensity(level) {
    intensity = Math.max(0, Math.min(1, Number(level) || 0));
    if (root) {
      root.style.setProperty("--fx-intensity", String(intensity));
    }
  }

  function freeze(durationMs = 800) {
    ensureDom();
    clearAnims();
    isFrozen = true;
    root.classList.remove("is-idle");
    root.classList.add("is-active");
    root.style.setProperty("--fx-intensity", String(intensity));

    const dur = Math.max(120, Number(durationMs) || 800);

    // Simple fade for prefers-reduced-motion
    if (reducedMotion()) {
      const all = [fogEl, ...cornerEls, ...edgeEls, ...decalEls, ...mistEls, ...flakeEls, ...sparkleEls];
      all.forEach((el) => {
        track(
          el.animate([{ opacity: 0 }, { opacity: el.classList.contains("freeze-fx-mist") ? 0.72 : 1 }], {
            duration: Math.min(350, dur),
            fill: "forwards",
            easing: "ease-out",
          })
        );
      });
      return;
    }

    // 1. 0% - 25%: Fog fade-in + 4 corners slide/scale from edge (1.15 -> 1)
    track(
      fogEl.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: dur * 0.45,
        fill: "forwards",
        easing: "ease-out",
      })
    );

    cornerEls.forEach((el, i) => {
      track(
        el.animate(
          [
            { opacity: 0, transform: "scale(1.15)" },
            { opacity: 1, transform: "scale(1)" },
          ],
          {
            duration: dur * 0.35,
            delay: i * 18,
            fill: "forwards",
            easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          }
        )
      );
    });

    // 2. 20% - 70%: 4 border strips reveal from corners toward center
    const edgeClipFrom = [
      "inset(0 50% 0 50%)",
      "inset(0 50% 0 50%)",
      "inset(50% 0 50% 0)",
      "inset(50% 0 50% 0)",
    ];
    edgeEls.forEach((el, i) => {
      const baseTransform = i === 3 ? "scaleX(-1)" : "none";
      track(
        el.animate(
          [
            { opacity: 0, clipPath: edgeClipFrom[i], transform: baseTransform },
            { opacity: 1, clipPath: "inset(0 0 0 0)", transform: baseTransform },
          ],
          {
            duration: dur * 0.5,
            delay: dur * 0.2,
            fill: "forwards",
            easing: "ease-out",
          }
        )
      );
    });

    // 3. 50% - 100%: Decals stagger in, mist drifts, snowflakes/sparkles pop in
    decalEls.forEach((el, i) => {
      track(
        el.animate(
          [{ opacity: 0 }, { opacity: 0.92 }],
          {
            duration: dur * 0.38,
            delay: dur * 0.48 + i * 35,
            fill: "forwards",
            easing: "ease-out",
          }
        )
      );
    });

    mistEls.forEach((el, i) => {
      track(
        el.animate(
          [
            { opacity: 0, transform: `translateX(${i % 2 === 0 ? -18 : 18}px)` },
            { opacity: 0.72, transform: "translateX(0px)" },
          ],
          {
            duration: dur * 0.5,
            delay: dur * 0.46,
            fill: "forwards",
            easing: "ease-out",
          }
        )
      );
    });

    [...flakeEls, ...sparkleEls].forEach((el, i) => {
      track(
        el.animate(
          [
            { opacity: 0, transform: "scale(0.55)" },
            { opacity: 1, transform: "scale(1.08)" },
            { opacity: 0.95, transform: "scale(1)" },
          ],
          {
            duration: dur * 0.42,
            delay: dur * 0.52 + (i % 6) * 28,
            fill: "forwards",
            easing: "ease-out",
          }
        )
      );
    });

    // 4. Transition to gentle Idle Freeze breathing once entrance finishes
    finishTimer = setTimeout(() => {
      if (isFrozen && root) {
        root.classList.add("is-idle");
      }
    }, dur + 120);
  }

  function unfreeze(durationMs = 600) {
    if (!root || !root.classList.contains("is-active")) return;
    clearAnims();
    isFrozen = false;
    root.classList.remove("is-idle");

    const dur = Math.max(120, Number(durationMs) || 600);

    if (reducedMotion()) {
      const all = [fogEl, ...cornerEls, ...edgeEls, ...decalEls, ...mistEls, ...flakeEls, ...sparkleEls];
      all.forEach((el) => {
        track(
          el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], {
            duration: Math.min(280, dur),
            fill: "forwards",
            easing: "ease-in",
          })
        );
      });
      finishTimer = setTimeout(() => {
        if (!isFrozen && root) {
          root.classList.remove("is-active");
          clearAnims();
        }
      }, Math.min(280, dur) + 30);
      return;
    }

    // 1. 0% - 35%: Snowflakes/sparkles drift down & fade; decals melt first
    [...flakeEls, ...sparkleEls].forEach((el) => {
      track(
        el.animate(
          [
            { opacity: 0.95, transform: "translateY(0px) scale(1)" },
            { opacity: 0, transform: "translateY(18px) scale(0.85)" },
          ],
          {
            duration: dur * 0.38,
            fill: "forwards",
            easing: "ease-in",
          }
        )
      );
    });

    decalEls.forEach((el) => {
      track(
        el.animate([{ opacity: 0.92 }, { opacity: 0 }], {
          duration: dur * 0.35,
          fill: "forwards",
          easing: "ease-in",
        })
      );
    });

    mistEls.forEach((el) => {
      track(
        el.animate([{ opacity: 0.72 }, { opacity: 0 }], {
          duration: dur * 0.45,
          delay: dur * 0.1,
          fill: "forwards",
          easing: "ease-in",
        })
      );
    });

    // 2. 25% - 80%: Edges retract & fade (top icicle edge drops slightly as if melting)
    edgeEls.forEach((el, i) => {
      const baseTransform = i === 3 ? "scaleX(-1)" : "none";
      const endTransform =
        i === 0 ? "translateY(6px)" : i === 3 ? "scaleX(-1)" : "none";
      track(
        el.animate(
          [
            { opacity: 1, transform: baseTransform },
            { opacity: 0, transform: endTransform },
          ],
          {
            duration: dur * 0.55,
            delay: dur * 0.25,
            fill: "forwards",
            easing: "ease-in",
          }
        )
      );
    });

    // 3. 50% - 100%: Corners pull back slightly outward (1 -> 1.1) & fade; fog fades
    cornerEls.forEach((el) => {
      track(
        el.animate(
          [
            { opacity: 1, transform: "scale(1)" },
            { opacity: 0, transform: "scale(1.1)" },
          ],
          {
            duration: dur * 0.5,
            delay: dur * 0.48,
            fill: "forwards",
            easing: "ease-in",
          }
        )
      );
    });

    track(
      fogEl.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: dur * 0.55,
        delay: dur * 0.45,
        fill: "forwards",
        easing: "ease-in",
      })
    );

    // 4. Clean hide & stop all animations after completion
    finishTimer = setTimeout(() => {
      if (!isFrozen && root) {
        root.classList.remove("is-active", "is-idle");
        clearAnims();
      }
    }, dur + 40);
  }

  global.FreezeFX = {
    freeze,
    unfreeze,
    setIntensity,
  };
})(window);
