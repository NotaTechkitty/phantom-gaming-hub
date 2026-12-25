(function () {
  var STORAGE_KEY = "ptb_site_access_v1";
  try {
    if (sessionStorage.getItem(STORAGE_KEY) === "1") return;
  } catch (e) {
    // Ignore storage errors and show gate
  }

  var style = document.createElement("style");
  style.id = "ptb-access-gate-style";
  style.textContent =
    "#ptbAccessGate{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;background:radial-gradient(circle at 50% 40%,#fffdf5 0%,#fbf4e4 72%,#f4e6cc 100%);font-family:'Nunito',system-ui,-apple-system,sans-serif;}" +
    "#ptbAccessGateCard{width:100%;max-width:380px;background:#fffdf7;border:2px solid #eadbc0;border-radius:22px;box-shadow:0 16px 40px rgba(120,90,40,0.18);padding:28px 24px;display:flex;flex-direction:column;gap:14px;text-align:center;color:#1f242b;}" +
    "#ptbAccessGateCard h2{font-family:'Fredoka',system-ui,sans-serif;font-size:24px;margin:0;color:#1f242b;}" +
    "#ptbAccessGateCard p{font-size:13.5px;font-weight:700;color:#5a6069;margin:0;line-height:1.4;}" +
    "#ptbAccessGateForm{display:flex;flex-direction:column;gap:10px;}" +
    "#ptbAccessGateInput{width:100%;padding:12px 14px;border-radius:12px;border:2px solid #d5c3a3;background:#fff;font-family:inherit;font-size:18px;font-weight:800;letter-spacing:2px;text-align:center;color:#1f242b;box-sizing:border-box;}" +
    "#ptbAccessGateInput:focus{outline:none;border-color:#ff6b35;}" +
    "#ptbAccessGateBtn{width:100%;padding:12px 16px;border-radius:12px;border:2px solid #c2392e;background:linear-gradient(180deg,#ff894f 0%,#e9493d 100%);color:#fff;font-family:'Fredoka',system-ui,sans-serif;font-size:17px;font-weight:700;cursor:pointer;}" +
    "#ptbAccessGateBtn:disabled{opacity:0.6;cursor:not-allowed;}" +
    "#ptbAccessGateErr{font-size:12.5px;font-weight:800;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:7px 10px;display:none;}" +
    "#ptbAccessGateNote{font-size:11px;font-weight:700;color:#8c7a5c;line-height:1.35;}";
  document.head.appendChild(style);

  function mountGate() {
    if (document.getElementById("ptbAccessGate")) return;
    var overlay = document.createElement("div");
    overlay.id = "ptbAccessGate";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Private Access");
    overlay.innerHTML =
      '<div id="ptbAccessGateCard">' +
      "<h2>Private Access</h2>" +
      "<p>This demo is restricted for private testing. Enter the access code to continue.</p>" +
      '<form id="ptbAccessGateForm" autocomplete="off">' +
      '<input id="ptbAccessGateInput" type="password" inputmode="numeric" maxlength="32" placeholder="Access code" required />' +
      '<div id="ptbAccessGateErr"></div>' +
      '<button id="ptbAccessGateBtn" type="submit">Unlock</button>' +
      "</form>" +
      '<div id="ptbAccessGateNote">Non-commercial demo &bull; No real money &bull; No prizes &bull; No betting</div>' +
      "</div>";
    document.body.appendChild(overlay);

    var form = document.getElementById("ptbAccessGateForm");
    var input = document.getElementById("ptbAccessGateInput");
    var err = document.getElementById("ptbAccessGateErr");
    var btn = document.getElementById("ptbAccessGateBtn");

    setTimeout(function () {
      try {
        input.focus();
      } catch (e) {}
    }, 50);

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var code = (input.value || "").trim();
      if (!code) return;
      btn.disabled = true;
      btn.textContent = "Checking...";
      err.style.display = "none";

      fetch("/api/access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ passcode: code }),
      })
        .then(function (res) {
          return res.json().then(function (data) {
            return { ok: res.ok, data: data };
          });
        })
        .then(function (result) {
          if (result.ok && result.data && result.data.ok) {
            try {
              sessionStorage.setItem(STORAGE_KEY, "1");
            } catch (e) {}
            overlay.remove();
            var s = document.getElementById("ptb-access-gate-style");
            if (s) s.remove();
          } else {
            err.textContent = (result.data && result.data.error) || "Incorrect access code.";
            err.style.display = "block";
            input.value = "";
            input.focus();
            btn.disabled = false;
            btn.textContent = "Unlock";
          }
        })
        .catch(function () {
          err.textContent = "Connection error. Please try again.";
          err.style.display = "block";
          btn.disabled = false;
          btn.textContent = "Unlock";
        });
    });
  }

  if (document.body) {
    mountGate();
  } else {
    document.addEventListener("DOMContentLoaded", mountGate);
  }
})();
