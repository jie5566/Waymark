// Cloud sync with the Worker (Cloudflare D1): each signed-in account has its own records.
// Each record carries updatedAt; the newer copy wins, on this device and in the cloud.
// Deletions travel as tombstones so they reach your other devices too.
window.JV = window.JV || {};
(function () {
  const cfg = window.JV_CONFIG || {};
  const S = JV.store, st = S.state;
  let running = null, timer = null;

  function collect() {
    const items = [];
    for (const [id, kind] of Object.entries(st.dirty)) {
      const obj = (kind === "region" ? st.regions : st.entries).find(x => x.id === id);
      if (obj) { items.push({ kind, id, updatedAt: obj.updatedAt || Date.now(), data: obj }); continue; }
      const tomb = st.tombstones.find(x => x.id === id);
      if (tomb) items.push({ kind, id, updatedAt: tomb.updatedAt, deleted: true });
    }
    return items;
  }

  // Paused while this copy is too old: an old copy must never write records a newer one depends on.
  JV.syncEnabled = () => JV.hasCloud() && !JV.updateRequired;
  const BATCH = 400; // the Worker takes at most 500 records per request

  JV.sync = function ({ force = false } = {}) {
    if (!JV.syncEnabled()) return Promise.reject(Object.assign(new Error("no token"), { status: 0 }));
    if (running) return running;
    running = (async () => {
      let sent = 0, received = 0;
      // Large first uploads (e.g. right after signing in) go in several requests.
      for (let round = 0; round < 20; round++) {
        const r = await once(force || round > 0);
        sent += r.sent; received += r.received;
        if (!r.more) break;
      }
      return { sent, received };
    })();
    running.finally(() => { running = null; }).catch(() => {});
    return running;
  };

  async function once(force) {
      const all = collect(), items = all.slice(0, BATCH);
      if (!force && !items.length && Date.now() - (st.lastSyncAt || 0) < 60000) return { sent: 0, received: 0 };
      const res = await fetch(cfg.AI_URL.replace(/\/$/, "") + "/sync", {
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json" }, JV.authHeaders(), JV.clientHeaders()),
        body: JSON.stringify({ since: st.lastSync || 0, schema: JV.DATA_SCHEMA, items }),
      });
      if (JV.checkUpgradeResponse(res)) throw Object.assign(new Error("update required"), { status: 426 });
      if (res.status === 401 && JV.signedIn()) { JV.sessionExpired(); JV.refresh && JV.refresh(); }
      if (!res.ok) throw Object.assign(new Error("sync " + res.status), { status: res.status });
      const data = await res.json();
      // Clear what we sent, unless it changed again while we were waiting.
      for (const it of items) {
        const obj = (it.kind === "region" ? st.regions : st.entries).find(x => x.id === it.id);
        if (!obj || (obj.updatedAt || 0) <= it.updatedAt) delete st.dirty[it.id];
      }
      const received = S.merge(data.items || []);
      // If something was too new to merge, keep the old cursor so the reloaded app fetches it again.
      if (!JV.updateRequired) st.lastSync = data.cursor || st.lastSync; st.lastSyncAt = Date.now(); S.save();
      return { sent: items.length, received, more: all.length > items.length };
  }

  // Quietly keep things in sync: shortly after a change, when the app comes back, and every few minutes.
  function soon() { clearTimeout(timer); timer = setTimeout(() => JV.syncEnabled() && JV.sync().then(r => r.received && JV.refresh && JV.refresh()).catch(() => {}), 3000); }
  S.onChange(() => { if (Object.keys(st.dirty).length) soon(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") soon(); });
  setInterval(() => { if (document.visibilityState === "visible") soon(); }, 180000);
  if (JV.syncEnabled()) soon();
})();
