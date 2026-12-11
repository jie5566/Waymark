// Side drawer: edit one record (fields, scores, skills, status), re-analyze it, delete it;
// and the settings panel (access code, cloud sync, backup).
window.JV = window.JV || {};
(function () {
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const dlg = () => $("#drawer");
  const opt = (val, label, cur) => `<option value="${esc(val)}"${val === cur ? " selected" : ""}>${esc(label)}</option>`;
  let afterClose = null;

  function open(html, onClose) {
    const d = dlg(); d.innerHTML = html; afterClose = onClose || null;
    if (!d.open) d.showModal();
    d.querySelector("[data-close]")?.addEventListener("click", close);
  }
  function close() { const d = dlg(); if (d.open) d.close(); }
  // The <dialog> is in index.html above the scripts, so it exists by now.
  const d0 = dlg();
  d0.addEventListener("close", () => { const f = afterClose; afterClose = null; if (f) f(); });
  d0.addEventListener("click", ev => { if (ev.target === d0) close(); }); // click on the backdrop

  // ---------- record editor ----------
  JV.openEntry = function (id) {
    const st = JV.store.state, t = JV.t(), e = st.entries.find(x => x.id === id); if (!e) return;
    const isApply = e.type === "apply", f = e.focus || {};
    const dateVal = (e.date || "").slice(0, 10);
    const ai = e.ai ? t.aiBy(e.ai.model || "Gemini", t.dateFmt(new Date(e.ai.at || e.date)), e.ai.version) : t.aiNone;
    const hist = (e.statusHistory || []).map(h => `${t.statusL[h.status] || h.status} · ${t.dateFmt(new Date(h.at))}`).join(" → ");
    open(`
      <form class="drawer-body" id="entry-form">
        <header class="drawer-head"><h2>${esc(t.editTitle)}</h2><button type="button" class="icon-btn" data-close aria-label="${esc(t.close)}">×</button></header>
        <div class="grid2">
          <label>${esc(t.fType)}<select name="type">${Object.entries(t.types).map(([k, v]) => opt(k, v, e.type)).join("")}</select></label>
          <label>${esc(t.fDate)}<input type="date" name="date" value="${esc(dateVal)}"></label>
        </div>
        <label>${esc(t.fTitle)}<input name="title" value="${esc(e.title)}"></label>
        <div class="grid2">
          <label>${esc(t.fCompany)}<input name="company" value="${esc(e.company)}"></label>
          <label>${esc(t.fRole)}<input name="role" value="${esc(e.role)}"></label>
        </div>
        <label>${esc(t.fArea)}${JV.dirSelect(e.regionId || "", 'name="regionId"', { allowNew: false })}</label>
        ${isApply ? `
        <div class="grid2">
          <label>${esc(t.fStatus)}<select name="status">${JV.STATUSES.map(s => opt(s, t.statusL[s], e.status)).join("")}</select></label>
          <label>${esc(t.fSeniority)}<select name="seniority">${opt("", "—", e.seniority)}${Object.entries(t.seniorityL).filter(([k]) => k !== "unknown").map(([k, v]) => opt(k, v, e.seniority)).join("")}</select></label>
        </div>
        ${hist ? `<p class="muted small">${esc(hist)}</p>` : ""}
        <label>${esc(t.fRoleType)}<select name="roleType">${opt("", "—", e.roleType)}${Object.entries(t.roles).map(([k, v]) => opt(k, v, e.roleType)).join("")}</select></label>
        <fieldset class="scores"><legend>${esc(t.focusLabel)} (0–3)</legend>
          ${JV.DIMS.map(d => `<label class="score"><span>${esc(t.dims[d])}</span><input type="range" min="0" max="3" step="1" name="f_${d}" value="${f[d] || 0}" aria-label="${esc(t.dims[d])}"><output>${f[d] || 0}</output></label>`).join("")}
        </fieldset>
        <label>${esc(t.skillsLabel)} <span class="muted small">${esc(t.skillsHint)}</span><input name="skills" value="${esc((e.skills || []).join(", "))}"></label>
        <p class="muted small">${esc(ai)}${e.edited?.length ? " · " + esc(t.editedNote) : ""}</p>` : ""}
        <label>${esc(t.fInsight)}<textarea name="insight" rows="2">${esc(e.insight)}</textarea></label>
        ${e.source?.url ? `<p class="small"><a href="${esc(e.source.url)}" target="_blank" rel="noopener">${esc(t.sourceLink)}</a></p>` : ""}
        ${e.source?.text ? `<details><summary>${esc(t.sourceText)}</summary><div class="source-text">${esc(e.source.text)}</div></details>` : ""}
        <p class="form-msg" id="entry-msg" role="status"></p>
        <footer class="drawer-foot">
          <button type="submit" class="btn primary">${esc(t.save)}</button>
          ${isApply && e.source?.text ? `<button type="button" class="btn" id="reanalyze">${esc(t.reanalyze)}</button>` : ""}
          <span class="spacer"></span>
          <button type="button" class="btn danger" id="del">${esc(t.del)}</button>
        </footer>
      </form>`, () => JV.refresh && JV.refresh());

    const form = $("#entry-form"), msg = $("#entry-msg");
    form.querySelectorAll('input[type="range"]').forEach(r => r.addEventListener("input", () => { r.nextElementSibling.textContent = r.value; }));
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      const v = Object.fromEntries(new FormData(form));
      const patch = { type: v.type, title: v.title.trim(), company: v.company.trim(), role: v.role.trim(), insight: v.insight.trim() };
      if (v.date) patch.date = new Date(v.date + "T12:00:00").toISOString();
      patch.regionId = v.regionId || null;
      if (isApply) {
        patch.status = v.status; patch.roleType = v.roleType; patch.seniority = v.seniority;
        patch.focus = Object.fromEntries(JV.DIMS.map(d => [d, Number(v["f_" + d]) || 0]));
        patch.skills = v.skills.split(/[,;\uFF0C\uFF1B]/) /* also full-width comma and semicolon */.map(s => s.trim()).filter(Boolean);
        // Only count the scores and skills as hand edits if they actually differ from the AI's.
        if (e.ai && JSON.stringify(patch.focus) === JSON.stringify(e.ai.focus)) delete patch.focus;
        if (e.ai && JSON.stringify(patch.skills.map(JV.canonSkill)) === JSON.stringify(e.skills)) delete patch.skills;
      }
      JV.store.updateEntry(e.id, patch); close();
    });
    $("#reanalyze")?.addEventListener("click", async () => {
      msg.textContent = t.analyzing;
      try {
        const r = await JV.analyze(e.source.text);
        const d = (r.entries || []).find(x => x.type === "apply") || r.entries?.[0];
        if (!d) throw new Error("no entry");
        JV.store.reanalyzed(e.id, d, { model: r.model });
        msg.textContent = t.analyzed; setTimeout(() => JV.openEntry(e.id), 400);
      } catch (err) { msg.textContent = err.status === 401 ? t.tokenWrong : t.aiError; }
    });
    const del = $("#del");
    del.addEventListener("click", () => {
      if (del.dataset.confirm) { JV.store.removeEntry(e.id); close(); return; }
      del.dataset.confirm = "1"; del.textContent = t.delConfirm;
    });
  };

  async function post(path, body = {}) {
    const cfg = window.JV_CONFIG || {};
    const res = await fetch(cfg.AI_URL.replace(/\/$/, "") + path, {
      method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, JV.authHeaders(), JV.clientHeaders()), body: JSON.stringify(body) });
    if (!res.ok) throw Object.assign(new Error(path + " " + res.status), { status: res.status });
    return res.json();
  }

  // ---------- settings: account, sync, backup ----------
  let pendingEmail = ""; // between "send code" and "sign in"
  function renderAccount(root) {
    const t = JV.t(), st = JV.store.state, cloud = JV.hasCloud();
    const last = st.lastSyncAt ? t.syncedAt(new Date(st.lastSyncAt).toLocaleString()) : t.neverSynced;
    const syncRow = cloud ? `<div class="row"><button class="btn" id="sync-now">${esc(t.syncNow)}</button><span class="muted small" id="sync-msg">${esc(last)}</span></div>` : "";
    let html = `<h3>${esc(t.accountTitle)}</h3>`;
    if (JV.signedIn()) {
      html += `<p class="small">${esc(t.signedInAs(JV.account?.email || ""))}</p>${syncRow}
        <p class="muted small">${esc(t.signOutLead)}</p><div class="row"><button class="btn" id="sign-out">${esc(t.signOut)}</button></div>`;
    } else if (pendingEmail) {
      html += `<p class="muted small">${esc(t.codeSent(pendingEmail))}</p>
        <form class="token-row" id="code-form"><label class="sr-only" for="code-in">${esc(t.codeLabel)}</label>
          <input id="code-in" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="${esc(t.codeLabel)}">
          <button class="btn primary" type="submit">${esc(t.verify)}</button></form>
        <div class="row"><button class="btn" type="button" id="change-email">${esc(t.changeEmail)}</button></div>`;
    } else {
      html += `<p class="muted small">${esc(t.accountLeadOut)}</p>
        <form class="token-row" id="email-form"><label class="sr-only" for="email-in">${esc(t.emailLabel)}</label>
          <input id="email-in" type="email" autocomplete="email" placeholder="${esc(t.emailPlaceholder)}">
          <button class="btn primary" type="submit">${esc(t.sendCode)}</button></form>`;
      if (JV.getToken()) html += syncRow;
    }
    html += `<p class="form-msg small" id="account-msg" role="status"></p>`;
    if (JV.getToken()) {
      html += `<details><summary class="small">${esc(t.legacyTitle)}</summary><p class="muted small">${esc(t.legacyLead)}</p>
        <div class="row"><button class="btn" type="button" id="legacy-remove">${esc(t.legacyRemove)}</button></div></details>`;
    }
    root.innerHTML = html;
    const msg = root.querySelector("#account-msg");
    const errText = e => ({ bad_email: t.badEmail, too_soon: t.tooSoon(e.data?.retryIn || 45), too_many: t.tooMany, email_unavailable: t.emailUnavailable,
      code_wrong: t.codeWrong(e.data?.triesLeft ?? 0), code_expired: t.codeExpired })[e.message] || t.authFailed;
    root.querySelector("#email-form")?.addEventListener("submit", async ev => {
      ev.preventDefault(); const email = root.querySelector("#email-in").value.trim(); if (!email) return;
      const b = ev.target.querySelector("button"); b.disabled = true; msg.textContent = t.sending;
      try { await JV.authStart(email); pendingEmail = email; renderAccount(root); root.querySelector("#code-in")?.focus(); }
      catch (e) { b.disabled = false; msg.textContent = errText(e); }
    });
    root.querySelector("#code-form")?.addEventListener("submit", async ev => {
      ev.preventDefault(); const code = root.querySelector("#code-in").value.trim(); if (!code) return;
      const b = ev.target.querySelector("button"); b.disabled = true; msg.textContent = t.verifying;
      try {
        await JV.authVerify(pendingEmail, code); pendingEmail = "";
        // Signed in: fetch everything in the account, then show the app with it.
        JV.sync && await JV.sync({ force: true }).catch(() => {});
        JV.loadPicks && JV.loadPicks(true);
        JV.openSettings();
      } catch (e) { b.disabled = false; msg.textContent = errText(e); }
    });
    root.querySelector("#change-email")?.addEventListener("click", () => { pendingEmail = ""; renderAccount(root); });
    root.querySelector("#sign-out")?.addEventListener("click", ev => { ev.target.disabled = true; JV.signOut(); });
    root.querySelector("#legacy-remove")?.addEventListener("click", () => { JV.setToken(""); JV.openSettings(); });
    root.querySelector("#sync-now")?.addEventListener("click", async () => {
      const m = root.querySelector("#sync-msg"); m.textContent = t.syncing;
      try { const r = await JV.sync({ force: true }); m.textContent = t.syncDone(r.sent, r.received); }
      catch (err) { m.textContent = err.status === 401 ? t.tokenWrong : t.syncFailed; }
    });
  }

  // ---------- settings: the waiting list (owner only) ----------
  // Everyone who joined from the public site, newest first, with a CSV export and a copy-all button.
  function renderWaitlist(root, people) {
    const t = JV.t(), day = iso => new Date(iso).toLocaleDateString();
    const week = people.filter(p => Date.now() - Date.parse(p.joined) < 7 * 864e5).length;
    root.innerHTML = `
      <h3>${esc(t.wlTitle)}</h3>
      <p class="muted small">${esc(t.wlCount(people.length, week))}</p>
      ${people.length ? `
      <ul class="wl-list">${people.map(p => `<li><span class="wl-email">${esc(p.email)}</span><span class="muted small">${esc(day(p.joined))} · ${esc((p.lang || "").toUpperCase())}${p.source && p.source !== "site" ? " · " + esc(p.source) : ""}</span></li>`).join("")}</ul>
      <div class="row">
        <button class="btn" id="wl-csv">${esc(t.wlExport)}</button>
        <button class="btn" id="wl-copy">${esc(t.wlCopy)}</button>
      </div>
      <p class="muted small" id="wl-msg" role="status"></p>` : `<p class="muted small">${esc(t.wlEmpty)}</p>`}`;
    root.querySelector("#wl-csv")?.addEventListener("click", () => {
      const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csv = ["email,language,source,joined", ...people.map(p => [p.email, p.lang, p.source, p.joined].map(q).join(","))].join("\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = `wayrise-waitlist-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    root.querySelector("#wl-copy")?.addEventListener("click", async () => {
      const m = root.querySelector("#wl-msg");
      try { await navigator.clipboard.writeText(people.map(p => p.email).join(", ")); m.textContent = t.wlCopied(people.length); }
      catch { m.textContent = t.wlCopyFailed; }
    });
  }

  JV.openSettings = function () {
    const t = JV.t(), st = JV.store.state, has = JV.hasCloud();
    open(`
      <div class="drawer-body">
        <header class="drawer-head"><h2>${esc(t.settings)}</h2><button type="button" class="icon-btn" data-close aria-label="${esc(t.close)}">×</button></header>
        <section class="set-sec" id="set-account"></section>
        <section class="set-sec" id="set-jobs"></section>
        ${JV.isOwner() && JV.syncEnabled && JV.syncEnabled() ? `<section class="set-sec" id="set-waitlist">
          <h3>${esc(t.wlTitle)}</h3>
          <p class="muted small" id="wl-msg" role="status">${esc(t.usageLoading)}</p>
        </section>` : ""}
        <section class="set-sec">
          <h3>${esc(t.backupTitle)}</h3>
          <p class="muted small">${esc(t.backupLead(st.entries.length))}</p>
          <div class="row">
            <button class="btn" id="bk-export">${esc(t.backupExport)}</button>
            <label class="btn file-btn">${esc(t.backupImport)}<input type="file" id="bk-import" accept="application/json,.json" hidden></label>
          </div>
          <p class="muted small" id="bk-msg" role="status"></p>
        </section>
        <section class="set-sec">
          <h3>${esc(t.usageTitle)}</h3>
          <p class="muted small" id="usage-msg" role="status">${esc(has ? t.usageLoading : t.usageSignIn)}</p>
        </section>
        <section class="set-sec">
          <h3>${esc(t.wipeTitle)}</h3>
          <p class="muted small">${esc(t.wipeLead)}</p>
          <div class="row"><button class="btn" id="wipe">${esc(t.wipeBtn)}</button></div>
          <p class="muted small" id="wipe-msg" role="status"></p>
        </section>
        ${JV.signedIn() ? `<section class="set-sec">
          <h3>${esc(t.delAccTitle)}</h3>
          <p class="muted small">${esc(t.delAccLead)}</p>
          <div class="row"><button class="btn danger" id="del-account">${esc(t.delAccBtn)}</button></div>
          <p class="muted small" id="del-account-msg" role="status"></p>
        </section>` : ""}
      </div>`, () => JV.refresh && JV.refresh());

    renderAccount($("#set-account"));
    if (JV.renderJobSettings) JV.renderJobSettings($("#set-jobs"));
    $("#bk-export").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(JV.store.exportJSON(), null, 2)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
      a.download = `wayrise-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    // Waiting list from the public site (owner only).
    const wl = $("#set-waitlist");
    if (wl) post("/waitlist/list").then(d => renderWaitlist(wl, d.people || []))
      .catch(() => { const m = $("#wl-msg"); if (m) m.textContent = t.wlFailed; });
    // AI usage, from the Worker's usage log.
    if (JV.syncEnabled && JV.syncEnabled()) post("/usage").then(u => {
      const n = v => Number(v || 0).toLocaleString(), el = $("#usage-msg"); if (!el) return;
      el.innerHTML = [t.usageToday(u.today.calls, u.limit), t.usageMonth(u.month.calls, n(u.month.total)),
        u.jobsMonth ? t.usageJobs(u.jobsMonth.calls, n(u.jobsMonth.total)) : ""].filter(Boolean).map(esc).join("<br>");
    }).catch(() => { const m = $("#usage-msg"); if (m) m.textContent = t.usageFailed; });

    // Delete all data: cloud first (when synced), then this device. Two taps.
    const wipe = $("#wipe");
    wipe.addEventListener("click", async () => {
      if (!wipe.dataset.confirm) { wipe.dataset.confirm = "1"; wipe.textContent = t.wipeConfirm; return; }
      const m = $("#wipe-msg"); wipe.disabled = true; m.textContent = t.wipeWorking;
      try {
        if (JV.syncEnabled && JV.syncEnabled()) await post("/account/delete", { confirm: "DELETE" });
        JV.store.wipeLocal(); location.reload();
      } catch { wipe.disabled = false; m.textContent = t.wipeFailed; }
    });
    // Delete the account: everything in the cloud, every session, then this device. Two taps.
    const delAcc = $("#del-account");
    delAcc?.addEventListener("click", async () => {
      if (!delAcc.dataset.confirm) { delAcc.dataset.confirm = "1"; delAcc.textContent = t.delAccConfirm; return; }
      const m = $("#del-account-msg"); delAcc.disabled = true; m.textContent = t.wipeWorking;
      try { await post("/account/delete", { confirm: "DELETE", account: true }); JV.sessionExpired(); JV.store.wipeLocal({ all: true }); location.reload(); }
      catch { delAcc.disabled = false; m.textContent = t.wipeFailed; }
    });
    $("#bk-import").addEventListener("change", async ev => {
      const file = ev.target.files[0]; if (!file) return; const m = $("#bk-msg");
      try { const n = JV.store.importJSON(JSON.parse(await file.text())); m.textContent = t.backupImported(n); JV.sync && JV.sync().catch(() => {}); }
      catch { m.textContent = t.backupBad; }
    });
  };
})();
