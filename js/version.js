// Version management: lets every future version retire or update older ones safely.
//
// Three numbers, three jobs:
//   APP_VERSION    this copy of the front-end code. Bump on every release (scripts/release.sh does it).
//   DATA_SCHEMA    the shape of the saved records (see store.js). Bump only when that shape changes,
//                  and add a migration in store.js at the same time.
//   API_VERSION    the contract with the Worker. Bump only when a request or response changes in a way
//                  an older Worker or app could not handle.
//
// How an old copy finds out it is old:
//   1. version.json, next to index.html, always holds the newest release ({version, minVersion}).
//      The app reads it on start, when it comes back to the screen, and every 30 minutes.
//        newer version  -> a quiet "new version, reload" bar
//        below minVersion -> a blocking "please reload" screen; cloud sync pauses so nothing old is written
//   2. Every request to the Worker carries x-waymark-client and x-waymark-api. The Worker answers 426
//      when the app is older than its MIN_CLIENT, and the app shows the same blocking screen.
//   3. A synced record or backup with a newer data schema than this code understands is not merged;
//      the blocking screen asks for a reload instead of silently dropping fields.
window.JV = window.JV || {};
(function () {
  JV.APP_VERSION = "0.3.0";
  JV.DATA_SCHEMA = 2;
  JV.API_VERSION = 1;

  // "0.10.1" > "0.9.3"
  JV.cmpVersion = (a, b) => {
    const pa = String(a || "0").split(".").map(Number), pb = String(b || "0").split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  };

  // Headers every Worker request carries.
  JV.clientHeaders = () => ({ "x-waymark-client": JV.APP_VERSION, "x-waymark-api": String(JV.API_VERSION) });

  // Blocking state: true once this copy must not write to the cloud any more.
  JV.updateRequired = false;
  let latest = null, bar = null;

  const STR = {
    zh: { soft: v => `有新版本（${v}）。`, hard: "Wayrise 更新了，这个版本需要刷新后才能继续使用。你的记录都还在。", reload: "刷新", later: "稍后" },
    en: { soft: v => `A new version (${v}) is ready.`, hard: "Wayrise has been updated. Reload to keep using it. Your records are safe.", reload: "Reload", later: "Later" },
    sv: { soft: v => `En ny version (${v}) finns.`, hard: "Wayrise har uppdaterats. Ladda om för att fortsätta. Dina anteckningar finns kvar.", reload: "Ladda om", later: "Senare" },
  };
  const str = () => STR[JV.store?.state?.lang] || STR.zh;

  // Reload past the browser cache: a new query string forces a fresh index.html.
  JV.reloadFresh = () => {
    const u = new URL(location.href);
    u.searchParams.set("r", Date.now().toString(36));
    location.replace(u.toString());
  };

  function show(kind) {
    if (bar && bar.dataset.kind === "hard") return; // hard always wins
    bar?.remove();
    const s = str();
    bar = document.createElement("div");
    bar.className = "update-bar " + kind;
    bar.dataset.kind = kind;
    bar.setAttribute("role", kind === "hard" ? "alertdialog" : "status");
    bar.innerHTML = `<p></p><div class="update-actions"><button class="btn primary" type="button" data-act="reload"></button>${kind === "soft" ? '<button class="btn" type="button" data-act="later"></button>' : ""}</div>`;
    bar.querySelector("p").textContent = kind === "hard" ? s.hard : s.soft(latest?.version || "");
    bar.querySelector('[data-act="reload"]').textContent = s.reload;
    const later = bar.querySelector('[data-act="later"]');
    if (later) { later.textContent = s.later; later.addEventListener("click", () => { bar.remove(); bar = null; dismissed = latest?.version; }); }
    bar.querySelector('[data-act="reload"]').addEventListener("click", JV.reloadFresh);
    document.body.appendChild(bar);
    if (kind === "hard") bar.querySelector("button").focus();
  }
  let dismissed = null;

  // Called by any part of the app that learns this copy is too old (426 from the Worker, newer data schema).
  JV.requireUpdate = function (reason) {
    if (!JV.updateRequired) console.warn("Waymark: update required", reason || "");
    JV.updateRequired = true;
    if (document.body) show("hard"); else document.addEventListener("DOMContentLoaded", () => show("hard"));
  };

  // Turn a Worker 426 into the blocking screen. Returns true when it handled the response.
  JV.checkUpgradeResponse = function (res) {
    if (res && res.status === 426) { JV.requireUpdate("worker"); return true; }
    return false;
  };

  JV.checkVersion = async function () {
    try {
      const res = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      latest = await res.json();
      if (latest.minVersion && JV.cmpVersion(JV.APP_VERSION, latest.minVersion) < 0) return JV.requireUpdate("minVersion");
      if (latest.version && JV.cmpVersion(latest.version, JV.APP_VERSION) > 0 && dismissed !== latest.version) show("soft");
    } catch { /* offline: try again later */ }
  };

  // Check on start, when the app comes back to the screen (phones keep home-screen apps open for days), and every 30 min.
  let lastCheck = 0;
  const maybeCheck = () => { if (Date.now() - lastCheck > 60000) { lastCheck = Date.now(); JV.checkVersion(); } };
  window.addEventListener("load", maybeCheck);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") maybeCheck(); });
  setInterval(() => { if (document.visibilityState === "visible") maybeCheck(); }, 30 * 60000);
})();
