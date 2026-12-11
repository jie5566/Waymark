// App shell: language, navigation, the log conversation, drafts, and the weekly review.
(function () {
  const S = JV.store, st = S.state, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  let drafts = [], busy = false;

  // ---------- language & static text ----------
  function applyLang() {
    const t = JV.t();
    document.documentElement.lang = st.lang === "sv" ? "sv" : "en";
    $$("[data-i18n]").forEach(n => { const v = t[n.dataset.i18n]; if (typeof v === "string") n.textContent = v; });
    $$("[data-lang]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lang === st.lang)));
    $("#msg").placeholder = t.placeholder;
    $("#quiet").checked = st.quiet;
    renderAll();
  }
  $$("[data-lang]").forEach(b => b.addEventListener("click", () => { st.lang = b.dataset.lang; S.save(); applyLang(); }));
  $("#quiet").addEventListener("change", e => { st.quiet = e.target.checked; S.save(); });

  // ---------- navigation ----------
  function go(view) {
    document.body.dataset.view = view;
    const tip = document.getElementById("tip"); if (tip) tip.hidden = true;
    $$("[data-go]").forEach(b => b.setAttribute("aria-current", b.dataset.go === view || (view === "map" && b.closest(".side-tabs") && b.dataset.go === "log") ? "page" : "false"));
    if (view === "map") requestAnimationFrame(() => JV.renderMap($("#map")));
    if (view === "review") renderReview();
    if (view === "skills") renderSkills();
    if (location.hash !== "#" + view) history.replaceState(null, "", "#" + view);
  }
  $$("[data-go]").forEach(b => b.addEventListener("click", () => go(b.dataset.go)));
  window.addEventListener("resize", () => JV.renderMap($("#map")));

  // ---------- map pane ----------
  function renderMapPane() {
    const t = JV.t(), all = st.entries, n = k => all.filter(e => e.type === k).length;
    $("#map-sub").textContent = t.mapSub(S.weekNumber(), st.regions.length);
    renderProposal();
    // the same ink marks the map uses; only today is blue
    const ink = "#1E2329", ic = d => `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">${d}</svg>`;
    const items = [["apply", "legApply", ic(`<circle cx="6" cy="6" r="4" fill="${ink}"/>`)],
      ["connect", "legConnect", ic(`<circle cx="2.8" cy="6" r="2.1" fill="${ink}"/><circle cx="9.2" cy="6" r="2.1" fill="none" stroke="${ink}" stroke-width="1.2"/><path d="M4.6 6H7.4" stroke="${ink}" stroke-width="1.2"/>`)],
      ["make", "legMake", ic(`<rect x="2.5" y="2.5" width="7" height="7" fill="${ink}"/>`)],
      ["learn", "legLearn", ic(`<path d="M5.4 10.2L1 8.6V2.4L5.4 4Z M6.6 10.2L11 8.6V2.4L6.6 4Z" fill="${ink}"/>`)],
      ["rest", "legRest", ic(`<path d="M1.5 8.6H10.5" stroke="${ink}" stroke-width="1.4" stroke-linecap="round"/><circle cx="6" cy="4.6" r="1.6" fill="${ink}"/>`)]];
    $("#legend").innerHTML = items.map(([k, l, i]) => `<span>${i}${esc(t[l])} <b>${n(k)}</b></span>`).join("") + `<span>${ic('<circle cx="6" cy="6" r="4" fill="#2F7FBF"/>')}${esc(t.today)}</span>`;
    JV.renderMap($("#map"));
  }

  // ---------- conversation ----------
  function renderChat() {
    const box = $("#chat"), t = JV.t();
    const msgs = st.chat.length ? st.chat : [{ role: "ai", text: t.hello }, ...(JV.aiEnabled ? [] : [{ role: "ai", text: t.helloSimple }])];
    box.innerHTML = msgs.map(m => `<div class="msg ${m.role === "ai" ? "ai" : "me"}">${esc(m.text)}</div>`).join("") + (busy ? '<div class="msg ai typing">…</div>' : "");
    box.scrollTop = box.scrollHeight;
  }
  function setQuick(list) {
    $("#quick").innerHTML = (list || []).map(q => `<button class="btn" type="button">${esc(q)}</button>`).join("");
    $$("#quick button").forEach(b => b.addEventListener("click", () => send(b.textContent)));
  }
  // opts (used by job discovery): display = what shows in the chat, url / sourceText = the job post kept with the record.
  async function send(text, opts = {}) {
    text = text.trim(); if (!text || busy) return false;
    st.chat.push({ role: "me", text: opts.display || text }); busy = true; setQuick([]); renderChat(); S.save();
    try {
      const r = await JV.ask(text);
      // Without the AI the companion still logs it, using simple rules; say why once, quietly.
      if (r.degraded) {
        const note = { limit: JV.t().aiLimit, signin: JV.t().aiSignin, error: JV.t().aiError }[r.degraded];
        if (note && !st.chat.slice(-6).some(m => m.text === note)) st.chat.push({ role: "ai", text: note });
        // A job picked from Today's jobs already has its full profile: keep it rather than the simple guess.
        if (opts.fallback) r.entries = [opts.fallback];
      }
      if (r.reply) st.chat.push({ role: "ai", text: r.reply });
      if (r.entries?.length) {
        // Keep the job post as pasted (and its link) with the record, so it can be re-read and re-analysed later.
        const url = opts.url || text.match(/https?:\/\/\S+/)?.[0] || "";
        drafts = drafts.concat(r.entries.map(d => {
          // The AI names a direction only from the user's own list; anything else goes to the camp.
          const dir = S.findRegion(d.region);
          d = { ...d, regionId: dir && (dir.status || "active") === "active" ? dir.id : "" };
          return d.type === "apply" ? { ...d, source: { url, text: (opts.sourceText || text).slice(0, 12000) }, _meta: { model: r.model } } : d;
        }));
      }
      setQuick(r.quickReplies);
    } catch (err) {
      if (err.status === 401) {
        // Wrong or missing access code: ask for it, and put the message back so nothing is lost.
        st.chat.pop(); if (!opts.display) $("#msg").value = text; showToken(true);
      } else {
        // Only reached when the app must reload (426): keep the message so nothing is lost.
        st.chat.pop(); if (!opts.display) $("#msg").value = text;
      }
    }
    busy = false; S.save(); renderChat(); renderDrafts();
    return true;
  }
  JV.sendLog = send;
  $("#composer").addEventListener("submit", e => { e.preventDefault(); const m = $("#msg"); send(m.value); m.value = ""; m.style.height = ""; });
  $("#msg").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#composer").requestSubmit(); } });
  $("#msg").addEventListener("input", e => { e.target.style.height = "auto"; e.target.style.height = e.target.scrollHeight + "px"; });

  // ---------- access code ----------
  function showToken(wrong) {
    const t = JV.t(), f = $("#token-form");
    $("#token-label").textContent = wrong && JV.getToken() ? t.tokenWrong : t.tokenLabel;
    $("#token-save").textContent = t.tokenSave;
    f.hidden = false; $("#token-input").focus();
  }
  $("#token-form").addEventListener("submit", e => {
    e.preventDefault(); const v = $("#token-input").value.trim(); if (!v) return;
    JV.setToken(v); $("#token-input").value = ""; $("#token-form").hidden = true; JV.loadPicks && JV.loadPicks(true);
    JV.sync && JV.sync({ force: true }).then(r => r.received && renderAll()).catch(() => {});
    if ($("#msg").value.trim()) $("#composer").requestSubmit();
  });

  // ---------- drafts (the card that fills while you talk) ----------
  function renderDrafts() {
    const t = JV.t(), wrap = $("#drafts");
    wrap.hidden = !drafts.length; if (!drafts.length) return;
    $("#drafts-title").textContent = t.drafts(drafts.length);
    $("#drafts-list").innerHTML = drafts.map((d, i) => `
      <div class="draft">
        ${(() => { const dup = d.type === "apply" && S.findDuplicate(d); return dup ? `<p class="dup">${esc(t.dupWarn(t.dateFmt(new Date(dup.date))))}</p>` : ""; })()}
        <div class="draft-row"><span class="chip ${esc(d.type)}">${esc(t.types[d.type] || d.type)}</span>
          <span class="draft-title" contenteditable="true" data-i="${i}" data-k="title">${esc(d.title || [d.role, d.company].filter(Boolean).join(" · "))}</span></div>
        <div class="field"><span>${esc(t.fArea)}</span><span class="dir-pick">${dirSelect(d.regionId, `data-i="${i}"`)}
          ${d.regionId === "__new" ? `<input class="dir-new" data-i="${i}" placeholder="${esc(t.dirNewName)}" value="${esc(d.newRegion || "")}">` : ""}</span></div>
        ${d.insight ? `<div class="field"><span>${esc(t.fInsight)}</span><span contenteditable="true" data-i="${i}" data-k="insight">${esc(d.insight)}</span></div>` : ""}
        ${d.nextText ? `<div class="field"><span>${esc(t.fNext)}</span><span>${esc([d.nextDate, d.nextText].filter(Boolean).join(" · "))}</span></div>` : ""}
      </div>`).join("");
    $$("#drafts-list [contenteditable]").forEach(n => n.addEventListener("input", () => { drafts[n.dataset.i][n.dataset.k] = n.textContent; }));
    $$("#drafts-list select.dir").forEach(n => n.addEventListener("change", () => { drafts[n.dataset.i].regionId = n.value; renderDrafts(); if (n.value === "__new") $(`#drafts-list .dir-new[data-i="${n.dataset.i}"]`)?.focus(); }));
    $$("#drafts-list .dir-new").forEach(n => n.addEventListener("input", () => { drafts[n.dataset.i].newRegion = n.value; }));
  }
  // A direction picker: the camp, the open directions, and "new direction…".
  // `current` may be a paused or closed direction (an existing record), which is kept in the list.
  function dirSelect(current, attrs, { allowNew = true } = {}) {
    const t = JV.t(), list = S.activeRegions();
    const cur = st.regions.find(r => r.id === current);
    if (cur && !list.includes(cur)) list.push(cur);
    const o = (v, l) => `<option value="${esc(v)}"${(current || "") === v ? " selected" : ""}>${esc(l)}</option>`;
    return `<select class="dir" ${attrs} aria-label="${esc(t.fArea)}">${o("", t.camp)}${list.map(r => o(r.id, r.name)).join("")}${allowNew ? o("__new", t.dirNew) : ""}</select>`;
  }
  JV.dirSelect = dirSelect;
  $("#drafts-save").addEventListener("click", () => {
    for (const d of drafts) if (d.regionId === "__new") d.regionId = S.createRegion(d.newRegion)?.id || "";
    const n = drafts.length; S.addEntries(drafts); drafts = [];
    st.chat.push({ role: "ai", text: JV.t().saved(n) }); S.save();
    renderDrafts(); renderChat(); renderMapPane(); renderProposal();
  });

  // ---------- suggesting a new direction ----------
  // When 3 or more records in the camp share a theme, and at least one is an application or something
  // the user made, suggest opening that theme as a direction. At most one new suggestion a day;
  // "not yet" waits for 3 more such records, "not this" never asks about that theme again.
  const today = () => new Date().toISOString().slice(0, 10);
  const inCamp = e => !e.regionId || !st.regions.some(r => r.id === e.regionId);
  function candidate() {
    const P = st.proposals, groups = {};
    for (const e of st.entries) {
      if (!inCamp(e) || !e.topic) continue;
      const k = S.norm(e.topic); (groups[k] = groups[k] || { key: k, label: e.topic, list: [] }).list.push(e);
    }
    return Object.values(groups)
      .filter(g => g.list.length >= 3 && g.list.some(e => e.type === "apply" || e.type === "make"))
      .filter(g => !P.dismissed[g.key] && !(P.snoozed[g.key] && g.list.length < P.snoozed[g.key] + 3) && !S.findRegion(g.label))
      .sort((a, b) => b.list.length - a.list.length)[0] || null;
  }
  JV.proposalCandidate = candidate;
  function renderProposal() {
    const box = $("#proposal"), P = st.proposals, t = JV.t();
    let c = null;
    if (P.current?.day === today()) c = candidate(), c = c && c.key === P.current.key ? c : null;
    else if (P.lastShown !== today() && (c = candidate())) { P.current = { key: c.key, day: today() }; P.lastShown = today(); S.save(); }
    box.hidden = !c; if (!c) return;
    box.innerHTML = `<p>${esc(t.propose(c.list.length, c.label))}</p>
      <div class="token-row"><label class="sr-only" for="prop-name">${esc(t.dirNewName)}</label><input id="prop-name" value="${esc(c.label)}">
        <button class="btn primary" type="button" id="prop-open">${esc(t.proposeOpen)}</button></div>
      <div class="row"><button class="btn" type="button" id="prop-later">${esc(t.proposeLater)}</button><button class="btn" type="button" id="prop-no">${esc(t.proposeNo)}</button></div>`;
    const done = () => { P.current = null; S.save(); box.hidden = true; };
    $("#prop-open").addEventListener("click", () => openDirection($("#prop-name").value || c.label, c.list.map(e => e.id), done));
    $("#prop-later").addEventListener("click", () => { P.snoozed[c.key] = c.list.length; done(); });
    $("#prop-no").addEventListener("click", () => { P.dismissed[c.key] = true; done(); });
  }
  // Open a direction from records in the camp: a new road grows on the map and the records walk over to it.
  function openDirection(name, ids, done) {
    const from = JV.mapPositions ? JV.mapPositions() : {};
    const r = S.createRegion(name); if (!r) return;
    S.moveEntries(ids, r.id); done && done();
    st.chat.push({ role: "ai", text: JV.t().opened(r.name) }); S.save();
    renderAll();
    JV.mapAnimate = { regionId: r.id, from };
    if (window.matchMedia("(max-width: 899px)").matches) go("map"); else JV.renderMap($("#map"));
  }
  JV.openDirection = openDirection;
  $("#drafts-discard").addEventListener("click", () => { drafts = []; renderDrafts(); });

  // ---------- weekly review ----------
  function renderReview() {
    const t = JV.t(), since = Date.now() - 7 * 864e5;
    const week = st.entries.filter(e => new Date(e.date).getTime() >= since);
    const newRegion = st.regions.find(r => new Date(r.createdAt).getTime() >= since);
    const c = k => week.filter(e => e.type === k).length;
    const notes = week.filter(e => e.insight).slice(-4).reverse();
    const kw = {}, posts = st.entries.filter(e => e.type === "apply" && (e.skills?.length || e.keywords?.length));
    posts.forEach(e => new Set(e.skills?.length ? e.skills : e.keywords).forEach(k => kw[k] = (kw[k] || 0) + 1));
    const top = Object.entries(kw).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const waiting = st.entries.filter(e => e.status === "waiting").length, interviews = st.entries.filter(e => e.status === "interview").length;
    const a = new Date(since + 864e5), b = new Date();
    $("#view-review").innerHTML = `
      <div><span class="muted small">${esc(t.weekLabel(S.weekNumber(), t.dateFmt(a), t.dateFmt(b)))}</span>
        <h2>${esc(newRegion ? t.reviewH1New(newRegion.name) : t.reviewH1(week.length))}</h2></div>
      <div class="stats">
        <div class="stat"><b>${c("apply")}</b><span>${esc(t.sApply)}</span></div>
        <div class="stat"><b>${c("connect")}</b><span>${esc(t.sConnect)}</span></div>
        <div class="stat"><b>${c("make")}</b><span>${esc(t.sMake)}</span></div>
        <div class="stat"><b>${notes.length}</b><span>${esc(t.sInsight)}</span></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px"><h3>${esc(t.notes)}</h3>
        ${notes.length ? notes.map(e => `<div class="quote"><span>${esc(e.insight)}</span><span class="muted small">${esc(t.types[e.type])} · ${esc(t.dateFmt(new Date(e.date)))}</span></div>`).join("") : `<p class="empty">${esc(t.noNotes)}</p>`}
      </div>
      ${top.length ? `<div class="kw"><h3>${esc(t.jd)}</h3>${top.map(([k, n]) => `
        <div class="kw-row"><span>${esc(k)}</span><div class="bar" role="img" aria-label="${esc(t.jdLine(k, n, posts.length))}"><i style="width:${Math.round(100 * n / posts.length)}%"></i></div><span class="muted">${n}</span></div>`).join("")}</div>` : ""}
      <p class="status-line">${esc(t.status(waiting, interviews))}</p>
      ${directionsHtml()}
      <section class="records"><h3>${esc(t.allRecords(st.entries.length))}</h3>
        ${st.entries.length ? [...st.entries].sort((x, y) => y.date.localeCompare(x.date)).map(e => `
          <button class="rec" data-open="${esc(e.id)}"><span class="chip ${esc(e.type)}">${esc(t.types[e.type])}</span>
            <span class="rec-title">${esc(e.title || [e.role, e.company].filter(Boolean).join(" · ") || "—")}</span>
            <span class="muted small">${esc(t.dateFmt(new Date(e.date)))}${e.status && e.status !== "waiting" ? " · " + esc(t.statusL[e.status]) : ""}</span></button>`).join("") : `<p class="empty">${esc(t.noRecords)}</p>`}
      </section>
      <p class="byline"><svg viewBox="0 0 789 873" aria-hidden="true"><path d="M330,0 L789,0 L518,873 L360,873 L636,107 L288,107 Z M38,763 L366,763 L330,873 L0,873 Z"/></svg>a Jvision product</p>`;
    bindOpen($("#view-review"));
    bindDirections($("#view-review"));
  }

  // ---------- your directions (in Review) ----------
  let dirEdit = null; // { id, mode: "rename" | "merge" }
  function directionsHtml() {
    const t = JV.t(), count = id => st.entries.filter(e => e.regionId === id).length;
    const camp = st.entries.filter(inCamp).length;
    const order = { active: 0, paused: 1, closed: 2 };
    const rows = [...st.regions].sort((a, b) => (order[a.status || "active"] - order[b.status || "active"]) || a.slot - b.slot).map(r => {
      const status = r.status || "active", editing = dirEdit?.id === r.id;
      let body = `<span class="dir-name">${esc(r.name)}</span><span class="muted small">${esc(t.dirCount(count(r.id)))} · ${esc(t.dirStatus[status])}</span>`;
      if (editing && dirEdit.mode === "rename") body = `<input class="dir-rename" data-id="${esc(r.id)}" value="${esc(r.name)}" aria-label="${esc(t.dirRename)}"><button class="btn" data-act="rename-ok" data-id="${esc(r.id)}">${esc(t.save)}</button>`;
      if (editing && dirEdit.mode === "merge") body = `<span class="muted small">${esc(t.dirMergeInto(r.name))}</span><select class="dir-merge" data-id="${esc(r.id)}">${st.regions.filter(x => x.id !== r.id).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("")}</select><button class="btn" data-act="merge-ok" data-id="${esc(r.id)}">${esc(t.dirMerge)}</button>`;
      const acts = editing ? `<button class="btn" data-act="cancel">${esc(t.cancel)}</button>` : [
        ["rename", t.dirRename], st.regions.length > 1 && ["merge", t.dirMerge],
        status === "active" ? ["pause", t.dirPause] : status === "paused" ? ["resume", t.dirResume] : null,
        status === "closed" ? ["reopen", t.dirReopen] : ["close", t.dirClose],
      ].filter(Boolean).map(([a, l]) => `<button class="btn" data-act="${a}" data-id="${esc(r.id)}">${esc(l)}</button>`).join("");
      return `<div class="dir-row ${esc(status)}"><div class="dir-main">${body}</div><div class="dir-acts">${acts}</div></div>`;
    }).join("");
    return `<section class="dirs"><h3>${esc(t.dirsTitle)}</h3>
      ${rows || `<p class="empty">${esc(t.dirsEmpty)}</p>`}
      <div class="dir-row camp"><div class="dir-main"><span class="dir-name">${esc(t.camp)}</span><span class="muted small">${esc(t.campNote(camp))}</span></div></div>
      <form class="token-row" id="dir-add"><label class="sr-only" for="dir-add-in">${esc(t.dirNewName)}</label><input id="dir-add-in" placeholder="${esc(t.dirNewName)}"><button class="btn" type="submit">${esc(t.dirAdd)}</button></form>
    </section>`;
  }
  function bindDirections(root) {
    root.querySelectorAll(".dirs [data-act]").forEach(b => b.addEventListener("click", () => {
      const id = b.dataset.id, a = b.dataset.act;
      if (a === "rename" || a === "merge") dirEdit = { id, mode: a };
      else if (a === "cancel") dirEdit = null;
      else if (a === "rename-ok") { S.renameRegion(id, root.querySelector(`.dir-rename[data-id="${id}"]`).value); dirEdit = null; }
      else if (a === "merge-ok") { S.mergeRegion(id, root.querySelector(`.dir-merge[data-id="${id}"]`).value); dirEdit = null; }
      else S.setRegionStatus(id, { pause: "paused", resume: "active", close: "closed", reopen: "active" }[a]);
      renderAll();
      if (dirEdit) root.querySelector(".dir-rename, .dir-merge")?.focus();
    }));
    root.querySelector(".dir-rename")?.addEventListener("keydown", ev => { if (ev.key === "Enter") root.querySelector('[data-act="rename-ok"]').click(); });
    root.querySelector("#dir-add")?.addEventListener("submit", ev => { ev.preventDefault(); if (S.createRegion($("#dir-add-in").value)) renderAll(); });
  }

  function bindOpen(root) { root.querySelectorAll("[data-open]").forEach(b => b.addEventListener("click", () => JV.openEntry(b.dataset.open))); }

  // ---------- skills matrix ----------
  function renderSkills() {
    const t = JV.t(), D = JV.DIMS, box = $("#view-skills");
    const jobs = st.entries.filter(e => e.type === "apply" && e.focus).sort((a, b) => b.date.localeCompare(a.date));
    if (!jobs.length) { box.innerHTML = `<div><h2>${esc(t.skillsTitle)}</h2></div><p class="empty">${esc(t.skillsEmpty)}</p>`; return; }
    const avg = list => Object.fromEntries(D.map(d => [d, list.reduce((s, e) => s + (e.focus[d] || 0), 0) / list.length]));
    const all = avg(jobs), order = [...D].sort((a, b) => all[b] - all[a]);
    const bar = (d, v) => `<div class="fbar"><span>${esc(t.dims[d])}</span><span class="track"><i style="width:${Math.round(v / 3 * 100)}%"></i></span><span>${v.toFixed(1)}</span></div>`;
    const cut = Date.now() - 30 * 864e5;
    const recent = jobs.filter(e => new Date(e.date).getTime() >= cut), older = jobs.filter(e => new Date(e.date).getTime() < cut);
    let trend = `<p class="empty">${esc(t.trendNeed)}</p>`;
    if (recent.length >= 2 && older.length >= 2) {
      const a = avg(recent), b = avg(older);
      trend = order.map(d => { const dv = a[d] - b[d], cls = dv > 0.2 ? "delta-up" : dv < -0.2 ? "delta-down" : "muted";
        return `<div class="fbar"><span>${esc(t.dims[d])}</span><span class="track"><i style="width:${Math.round(a[d] / 3 * 100)}%"></i></span><span class="${cls}">${dv > 0 ? "+" : ""}${dv.toFixed(1)}</span></div>`; }).join("");
    }
    const shade = v => ["transparent", "#E3EBF4", "#A9C1DD", "#2F5D8C"][v || 0], ink = v => (v === 3 ? "#FFFFFF" : "#1E2329");
    const rows = jobs.map(e => `<tr data-open="${esc(e.id)}" tabindex="0"><td class="job" title="${esc(e.title)}">${esc(e.company || e.title)}<br><span class="muted small">${esc(e.roleType ? t.roles[e.roleType] : e.role || "")}</span></td>${D.map(d => `<td class="c" style="background:${shade(e.focus[d])};color:${ink(e.focus[d])}">${e.focus[d] || ""}</td>`).join("")}</tr>`).join("");
    const freq = {}; jobs.forEach(e => new Set(e.skills || []).forEach(k => freq[k] = (freq[k] || 0) + 1));
    const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 12);
    box.innerHTML = `
      <div><h2>${esc(t.skillsTitle)}</h2><span class="muted small">${esc(t.skillsLead(jobs.length))}</span></div>
      <section><h3>${esc(t.avgProfile)}</h3>${order.map(d => bar(d, all[d])).join("")}</section>
      <section><h3>${esc(t.trend)}</h3>${trend}</section>
      <section><h3>${esc(t.matrix)}</h3><div class="mx-wrap"><table class="mx"><thead><tr><th></th>${D.map(d => `<th title="${esc(t.dims[d])}">${esc(t.dimShort[d])}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div></section>
      ${top.length ? `<section><h3>${esc(t.topSkills)}</h3><div class="chips">${top.map(([k, n]) => `<span>${esc(k)} · ${n}</span>`).join("")}</div></section>` : ""}
      <div><button class="btn" id="csv">${esc(t.exportCsv)}</button></div>`;
    $("#csv").addEventListener("click", exportCsv);
    bindOpen(box);
    box.querySelectorAll("tr[data-open]").forEach(r => r.addEventListener("keydown", ev => { if (ev.key === "Enter") JV.openEntry(r.dataset.open); }));
  }
  function exportCsv() {
    const D = JV.DIMS, q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["id", "date", "logged", "company", "role", "title", "roleType", "seniority", "region", ...D, "skills", "status", "edited_by_hand", "ai_model", "source_url"];
    const lines = st.entries.filter(e => e.type === "apply").map(e => [e.id, e.date.slice(0, 10), (e.createdAt || "").slice(0, 10), e.company, e.role, e.title, e.roleType, e.seniority,
      S.regionName(e.regionId), ...D.map(d => e.focus?.[d] ?? ""), (e.skills || []).join("; "), e.status, (e.edited || []).join(" "), e.ai?.model || "", e.source?.url || ""].map(q).join(","));
    const blob = new Blob(["\ufeff" + [head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `wayrise-jobs-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // "Simple mode" when this device has no AI (not signed in); tapping it opens Settings to sign in.
  function renderBadge() { const b = $("#mode-badge"); b.hidden = JV.aiEnabled; b.textContent = JV.t().simple; }
  $("#mode-badge").addEventListener("click", () => JV.openSettings());
  function renderAll() { renderBadge(); renderMapPane(); renderChat(); renderDrafts(); JV.renderPicks && JV.renderPicks(); const v = document.body.dataset.view; if (v === "review") renderReview(); if (v === "skills") renderSkills(); }
  function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }

  JV.refresh = () => renderAll();
  $("#open-settings").addEventListener("click", () => JV.openSettings());
  S.migrate();
  applyLang();
  window.addEventListener("hashchange", () => { const h = location.hash.slice(1); if (["map", "log", "review", "skills"].includes(h) && h !== document.body.dataset.view) go(h); });
  go(["map", "log", "review", "skills"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "map");
})();
