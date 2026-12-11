// Draws the exploration map from the user's entries, as soft terrain on a canvas.
//
// Layout ("range"): every direction is its own mountain lying across the view from the base camp,
// spread around the camp in slot order. The ridge grows from its first week outward, one step per
// week, so the length of a ridge is time and its bumps are busy weeks: each week with records adds a
// rise as high as that week's records, and empty weeks stay as low saddles. The more kinds of
// records a direction holds, the broader its mountain. Neighbouring mountains are joined by low
// saddles into one range. A dotted footpath links each mountain to the camp.
//
// The land is shaded light (no contour rings): a hillshade lit from the top left, with three faint
// open contour hints. Fog covers everything you haven't walked; it clears around each record, along
// each ridge and along the footpaths.
//
// Zoom is semantic: the overview shows only the mountains, their names and today; closer in, each
// week becomes one dot; closer still, every record has its own mark and can be opened.
//
// Places are stable: a record's place depends on its direction, its week and its order within that
// week, so new records only add to the end of a ridge. A whole mountain moves outward only when a
// neighbour grows into it. On a tall narrow screen the whole map is turned a quarter so it stands up.
window.JV = window.JV || {};
(function () {
  const DAY = 864e5, WEEK = 7 * DAY, STEP = 34, START = { x: 0, y: 0 }, GR = 2.4;
  const P = {
    fog: [242, 244, 247], low: [228, 234, 239], high: [252, 253, 254], shade: [198, 209, 219],
    ink: "#1E2329", muted: "#5E6670", accent: "#2F7FBF", contour: "rgba(110,128,145,.20)", path: "rgba(30,35,41,.28)",
  };
  // Directions sit around the camp in slot order; a slot's angle never changes.
  const RANG = [-90, -152, -28, 148, 32, -122, -58];
  const hash = str => { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  const time = e => Date.parse(e.date) || 0;

  // ---------------- model ----------------
  function build(state, narrowTall) {
    const { regions, entries } = state;
    const t0 = Math.min(Date.parse(state.startedAt) || Infinity, ...entries.map(time));
    const weekOf = e => Math.max(0, Math.floor((time(e) - t0) / WEEK));
    const ids = new Set(regions.map(r => r.id));
    const pos = {}, weeks = [], bumps = [], reveal = [];
    const dirs = regions.map(r => {
      const list = entries.filter(e => e.regionId === r.id).sort((a, b) => time(a) - time(b) || String(a.id).localeCompare(String(b.id)));
      const wk = [...new Set(list.map(weekOf))].sort((a, b) => a - b), w0 = wk.length ? wk[0] : 0;
      const kinds = new Set(list.map(e => e.type)).size, wf = .7 + .13 * Math.max(1, kinds);
      const slot = r.slot ?? 0, ring = Math.floor(slot / RANG.length);
      const a = (RANG[slot % RANG.length] + ring * 14) * Math.PI / 180, sg = slot % 2 ? -1 : 1, tilt = (hash(r.id + "t") - .5) * .6;
      const D = { r, list, wk, w0, wf, a, sg, tilt, rr: 250 + ring * 260, len: (wk.length ? wk[wk.length - 1] - w0 : 0) * STEP + 40, cl: [], status: r.status || "active" };
      // the ridge starts at its anchor and runs across the view, bending gently back around the camp
      D.at0 = s => {
        const C = { x: START.x + Math.cos(D.a) * D.rr, y: START.y + Math.sin(D.a) * D.rr }, th = D.a + D.sg * Math.PI / 2 + D.tilt;
        const out = -.18 * s * s / 400;
        return { x: C.x + Math.cos(th) * s + Math.cos(D.a) * out, y: C.y + Math.sin(th) * s + Math.sin(D.a) * out, th };
      };
      D.at = D.at0;
      return D;
    });
    // push mountains outward until none comes too close to the camp or to another
    const samp = D => { const o = []; for (let s = 0; s <= D.len; s += 20) o.push(D.at(s)); return o; };
    for (let it = 0; it < 80; it++) {
      let moved = false;
      for (const D of dirs) if (Math.min(...samp(D).map(p => Math.hypot(p.x, p.y))) < 230) { D.rr += 25; moved = true; }
      for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) {
        const A = samp(dirs[i]), B = samp(dirs[j]), need = 70 * (dirs[i].wf + dirs[j].wf) + 30;
        let m = Infinity; for (const p of A) for (const q of B) m = Math.min(m, Math.hypot(p.x - q.x, p.y - q.y));
        if (m < need) { (dirs[i].len < dirs[j].len ? dirs[i] : dirs[j]).rr += 25; moved = true; }
      }
      if (!moved) break;
    }
    // on a tall narrow screen, a wide range is turned a quarter so it stands up
    let turned = false;
    if (narrowTall && dirs.length) {
      const sm = dirs.flatMap(samp), wX = Math.max(...sm.map(p => p.x)) - Math.min(...sm.map(p => p.x)), wY = Math.max(...sm.map(p => p.y)) - Math.min(...sm.map(p => p.y));
      if (wX > wY * 1.1) {
        turned = true;
        dirs.forEach(D => { D.at = s => { const p = D.at0(s); return { x: -p.y, y: p.x, th: p.th + Math.PI / 2 }; }; D.a += Math.PI / 2; });
      }
    }
    for (const D of dirs) {
      const k = D.status === "closed" ? .85 : 1, c = D.at(D.len / 2);
      D.lab = { x: c.x + Math.cos(D.a) * 95 * D.wf, y: c.y + Math.sin(D.a) * 95 * D.wf };
      for (let s = 0; s <= D.len; s += 24) { const p = D.at(s); bumps.push({ x: p.x, y: p.y, s: 62 * D.wf, a: .32 * k }); }
      for (let s = 0; s <= D.len; s += 30) { const p = D.at(s); reveal.push({ x: p.x, y: p.y, s: 75 * D.wf, w: D.status === "active" ? .25 : .45 }); }
      D.wk.forEach(w => {
        const s = (w - D.w0) * STEP + 20, cp = D.at(s), side = (hash(D.r.id + w) - .5) * 44 * D.wf;
        const cx = cp.x - Math.sin(cp.th) * side, cy = cp.y + Math.cos(cp.th) * side;
        const items = D.list.filter(e => weekOf(e) === w);
        items.forEach((e, i) => {
          const ang = i * 2.39996 + hash(e.id) * 6.28, rad = (7 + 12 * Math.sqrt(i)) * D.wf;
          pos[e.id] = { x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad };
          bumps.push({ x: pos[e.id].x, y: pos[e.id].y, s: 30 * D.wf, a: .42 * k });
        });
        bumps.push({ x: cx, y: cy, s: 46 * D.wf, a: .16 * items.length * k });
        const cl = { x: cx, y: cy, n: items.length, w, t: t0 + w * WEEK, dir: D, items };
        D.cl.push(cl); weeks.push(cl);
      });
      const p0 = D.at(0), n = Math.hypot(p0.x, p0.y) / 40;
      for (let i = 1; i < n; i++) reveal.push({ x: p0.x * i / n, y: p0.y * i / n, s: 40, w: .22 });
    }
    // low saddles join neighbouring mountains into one range
    const byA = [...dirs].sort((a, b) => a.a - b.a);
    if (byA.length > 1) for (let i = 0; i < byA.length; i++) {
      const A = byA[i], B = byA[(i + 1) % byA.length];
      let best = null;
      for (const p of [A.at(0), A.at(A.len)]) for (const q of [B.at(0), B.at(B.len)]) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (!best || d < best.d) best = { p, q, d }; }
      if (best.d < 420) for (let u = .15; u < .9; u += .12) bumps.push({ x: best.p.x + (best.q.x - best.p.x) * u, y: best.p.y + (best.q.y - best.p.y) * u, s: 55, a: .12 });
    }
    // the base camp: records not in a direction yet
    const camp = entries.filter(e => !e.regionId || !ids.has(e.regionId)).sort((a, b) => time(a) - time(b) || String(a.id).localeCompare(String(b.id)));
    camp.forEach((e, i) => { const ang = i * 2.39996, rad = 34 + 13 * Math.sqrt(i); pos[e.id] = { x: Math.cos(ang) * rad, y: Math.sin(ang) * rad * .8 }; });
    const campR = camp.length ? 34 + 13 * Math.sqrt(camp.length - 1) + 20 : 50;
    bumps.push({ x: 0, y: 0, s: 90, a: .35 });

    const all = Object.values(pos), ext = [...all, START, { x: -campR, y: campR }, { x: campR, y: -campR }, ...dirs.map(D => D.lab)];
    const F = { x0: Math.min(...ext.map(p => p.x)), x1: Math.max(...ext.map(p => p.x)), y0: Math.min(...ext.map(p => p.y)), y1: Math.max(...ext.map(p => p.y)) };
    const fit = all.length ? { x0: Math.min(0, ...all.map(p => p.x)), x1: Math.max(0, ...all.map(p => p.x)), y0: F.y0, y1: F.y1 } : F;
    const B = { x0: F.x0 - 420, x1: F.x1 + 420, y0: F.y0 - 420, y1: F.y1 + 420 };
    const TW = Math.ceil((B.x1 - B.x0) / GR), TH = Math.ceil((B.y1 - B.y0) / GR);
    const H = new Float32Array(TW * TH), Rv = new Float32Array(TW * TH);
    const splat = (x, y, s, a, arr) => {
      const rr = s * 3, i0 = Math.max(0, Math.floor((x - rr - B.x0) / GR)), i1 = Math.min(TW - 1, Math.ceil((x + rr - B.x0) / GR));
      const j0 = Math.max(0, Math.floor((y - rr - B.y0) / GR)), j1 = Math.min(TH - 1, Math.ceil((y + rr - B.y0) / GR)), q = 1 / (2 * s * s);
      for (let j = j0; j <= j1; j++) { const dy = B.y0 + j * GR - y; for (let i = i0; i <= i1; i++) { const dx = B.x0 + i * GR - x; arr[j * TW + i] += a * Math.exp(-(dx * dx + dy * dy) * q); } }
    };
    for (const b of bumps) splat(b.x, b.y, b.s, b.a, H);
    for (const p of [...all, START]) splat(p.x, p.y, 82, .55, Rv);
    for (const p of reveal) splat(p.x, p.y, p.s, p.w, Rv);
    // heights are measured against a fixed floor, so a young map stays low hills and grows taller over time
    let maxH = 3; for (const v of H) if (v > maxH) maxH = v;
    return { dirs, weeks, camp, campR, pos, all, F, fit, B, TW, TH, H, Rv, maxH, turned, img: paint(TW, TH, H, Rv, maxH), hints: contours(TW, TH, H, Rv, maxH, B) };
  }

  // hillshade lit from the top left; fog is the paper colour where nothing has been walked
  function paint(TW, TH, H, Rv, maxH) {
    const cv = document.createElement("canvas"); cv.width = TW; cv.height = TH;
    const c = cv.getContext("2d"), img = c.createImageData(TW, TH), d = img.data, L = [-.55, -.65, .52], ln = Math.hypot(...L), m = maxH || 1;
    for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
      const k = j * TW + i, h = H[k] / m;
      const hx = (H[j * TW + Math.min(i + 1, TW - 1)] - H[j * TW + Math.max(i - 1, 0)]) / m, hy = (H[Math.min(j + 1, TH - 1) * TW + i] - H[Math.max(j - 1, 0) * TW + i]) / m;
      const nx = -hx * 34, ny = -hy * 34, nl = Math.hypot(nx, ny, 1), sh = (nx * L[0] + ny * L[1] + L[2]) / (nl * ln);
      const e = Math.pow(Math.min(1, h), .75), shadow = Math.min(.8, Math.max(0, .78 - sh) * 1.15), light = Math.max(0, sh - .8) * .6;
      const rev = 1 - Math.exp(-Rv[k] * 1.8);
      for (let ch = 0; ch < 3; ch++) {
        let land = P.low[ch] + (P.high[ch] - P.low[ch]) * e;
        land += (P.shade[ch] - land) * shadow + (255 - land) * light;
        d[k * 4 + ch] = P.fog[ch] + (land - P.fog[ch]) * rev;
      }
      d[k * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    return cv;
  }

  // three faint, open contour hints (never closed rings), only where the fog has cleared
  function contours(TW, TH, H, Rv, maxH, B) {
    const out = [];
    for (const lv of [.17, .38, .66]) {
      const L = lv * maxH, seg = [];
      for (let j = 0; j < TH - 2; j += 2) for (let i = 0; i < TW - 2; i += 2) {
        if (Rv[j * TW + i] < .35) continue;
        const a = H[j * TW + i], b = H[j * TW + i + 2], c = H[(j + 2) * TW + i + 2], e = H[(j + 2) * TW + i];
        const x = B.x0 + i * GR, y = B.y0 + j * GR, s = 2 * GR, p = [], f = (u, v) => (L - u) / (v - u || 1e-9);
        if ((a < L) !== (b < L)) p.push([x + s * f(a, b), y]);
        if ((b < L) !== (c < L)) p.push([x + s, y + s * f(b, c)]);
        if ((e < L) !== (c < L)) p.push([x + s * f(e, c), y + s]);
        if ((a < L) !== (e < L)) p.push([x, y + s * f(a, e)]);
        if (p.length >= 2) seg.push(p[0], p[1]);
      }
      out.push(seg);
    }
    return out;
  }

  // ---------------- view state ----------------
  let cv = null, ctx = null, M = null, key = "", W = 0, Hh = 0, dpr = 1, narrow = false;
  let k = 1, tx = 0, ty = 0, kFit = 1, touched = false, raf = 0, anim = 0, opening = null, lastPos = {}, hover = null;
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const zoomLevel = () => k / kFit; // 1 = the whole map
  const clampK = v => Math.min(kFit * 10, Math.max(kFit * .7, v));
  const toS = p => ({ x: p.x * k + tx, y: p.y * k + ty });
  const toW = (x, y) => ({ x: (x - tx) / k, y: (y - ty) / k });
  const fade = (z, a, b) => Math.max(0, Math.min(1, (z - a) / (b - a)));
  // Where each record was drawn last time (used to animate records moving to a new direction).
  JV.mapPositions = () => ({ ...lastPos });

  function fitView() {
    const G = M.fit, bw = Math.max(G.x1 - G.x0, 260), bh = Math.max(G.y1 - G.y0, 220);
    // leave room for the zoom buttons (right) and the level switch (bottom)
    const aw = W - 64, ah = Hh - 64;
    kFit = Math.min((aw - (narrow ? 40 : 220)) / bw, (ah - (narrow ? 130 : 90)) / bh);
    return { k: kFit, tx: aw / 2 - kFit * (G.x0 + G.x1) / 2, ty: ah / 2 - kFit * (G.y0 + G.y1) / 2 + 20 };
  }
  function animateTo(nk, ntx, nty, ms = 420) {
    cancelAnimationFrame(anim); const k0 = k, x0 = tx, y0 = ty, t = performance.now();
    if (reduced()) { k = nk; tx = ntx; ty = nty; draw(); return; }
    const step = now => { const u = Math.min(1, (now - t) / ms), e = 1 - Math.pow(1 - u, 3); k = k0 + (nk - k0) * e; tx = x0 + (ntx - x0) * e; ty = y0 + (nty - y0) * e; draw(); if (u < 1) anim = requestAnimationFrame(step); };
    anim = requestAnimationFrame(step);
  }
  const focusOn = (wx, wy, z) => { const nk = clampK(kFit * z); animateTo(nk, W / 2 - wx * nk, Hh / 2 - wy * nk); };
  const focusPts = ps => {
    if (!ps.length) return;
    const x0 = Math.min(...ps.map(p => p.x)), x1 = Math.max(...ps.map(p => p.x)), y0 = Math.min(...ps.map(p => p.y)), y1 = Math.max(...ps.map(p => p.y));
    const nk = clampK(Math.min(W / (x1 - x0 + 160), Hh / (y1 - y0 + 160)));
    animateTo(nk, W / 2 - nk * (x0 + x1) / 2, Hh / 2 - nk * (y0 + y1) / 2);
  };
  const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };

  // ---------------- drawing ----------------
  const font = (w, s) => `${w} ${s}px "Nunito Sans", system-ui, sans-serif`;
  function label(text, x, y, size, weight, col, align = "center", a = 1) {
    ctx.font = font(weight, size); ctx.textAlign = align; ctx.textBaseline = "middle";
    ctx.lineJoin = "round"; ctx.lineWidth = 4; ctx.strokeStyle = `rgb(${P.fog.join(",")})`; ctx.globalAlpha = a * .8; ctx.strokeText(text, x, y);
    ctx.globalAlpha = a; ctx.fillStyle = col; ctx.fillText(text, x, y); ctx.globalAlpha = 1;
  }
  function mark(type, x, y, a, col) {
    ctx.globalAlpha = a; ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.beginPath();
    if (type === "apply") { ctx.arc(x, y, 4.4, 0, 7); ctx.fill(); }
    else if (type === "connect") { ctx.arc(x, y, 5.2, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 1.7, 0, 7); ctx.fill(); }
    else if (type === "make") { ctx.moveTo(x, y - 5.8); ctx.lineTo(x + 5.2, y + 3.6); ctx.lineTo(x - 5.2, y + 3.6); ctx.closePath(); ctx.fill(); }
    else if (type === "learn") { ctx.rect(x - 3.8, y - 3.8, 7.6, 7.6); ctx.fill(); }
    else { ctx.arc(x, y, 4.4, 0, 7); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  const isToday = e => new Date(e.date).toDateString() === new Date().toDateString();
  let pulse = 0;
  function posOf(id) {
    const to = M.pos[id];
    if (!opening || !opening.from[id]) return to;
    const u = Math.min(1, Math.max(0, (performance.now() - opening.t0 - 350) / 1200)), e = 1 - Math.pow(1 - u, 3), f = opening.from[id];
    return { x: f.x + (to.x - f.x) * e, y: f.y + (to.y - f.y) * e };
  }

  function draw() {
    if (!ctx || !M) return;
    const t = JV.t(), entries = JV.store.state.entries;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = `rgb(${P.fog.join(",")})`; ctx.fillRect(0, 0, W, Hh);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(M.img, M.B.x0 * k + tx, M.B.y0 * k + ty, M.TW * GR * k, M.TH * GR * k);
    const z = zoomLevel(), oA = 1 - fade(z, 1.7, 2.3), wA = fade(z, 1.5, 2) * (1 - fade(z, 3.4, 4.2)), mA = fade(z, 3.2, 4);

    ctx.strokeStyle = P.contour; ctx.lineWidth = 1; ctx.beginPath();
    for (const seg of M.hints) for (let i = 0; i < seg.length; i += 2) { ctx.moveTo(seg[i][0] * k + tx, seg[i][1] * k + ty); ctx.lineTo(seg[i + 1][0] * k + tx, seg[i + 1][1] * k + ty); }
    ctx.stroke();

    // footpaths: from the camp to each mountain, then along its ridge
    const openU = opening ? Math.min(1, (performance.now() - opening.t0) / 1000) : 1;
    ctx.setLineDash([1, 6]); ctx.lineCap = "round"; ctx.lineWidth = 1.3; ctx.strokeStyle = P.path;
    for (const D of M.dirs) {
      const part = opening && D.r.id === opening.regionId ? openU : 1;
      ctx.globalAlpha = D.status === "active" ? 1 : .5; ctx.beginPath();
      const s0 = toS(START), p0 = toS(D.at(0)); ctx.moveTo(s0.x, s0.y);
      ctx.lineTo(s0.x + (p0.x - s0.x) * Math.min(1, part * 2), s0.y + (p0.y - s0.y) * Math.min(1, part * 2));
      if (part > .5) for (let s = 12; s <= D.len * (part - .5) * 2; s += 12) { const p = toS(D.at(s)); ctx.lineTo(p.x, p.y); }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.setLineDash([]);

    // the camp
    const c = toS(START);
    ctx.strokeStyle = P.ink; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(c.x, c.y - 10); ctx.lineTo(c.x + 9, c.y + 7); ctx.lineTo(c.x - 9, c.y + 7); ctx.closePath(); ctx.stroke();
    const campY = c.y + M.campR * k + 14;
    label(M.camp.length ? t.camp : t.start, c.x, campY, 13, 600, P.muted);

    // weeks
    const wl = [];
    if (wA > 0) for (const w of M.weeks) {
      const p = toS(w), dim = w.dir.status === "active" ? 1 : .6, r = 2.5 + 2.4 * Math.sqrt(w.n);
      ctx.globalAlpha = wA * .7 * dim; ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
      const ly = p.y + 14 + r, bx = { x0: p.x - 26, x1: p.x + 26, y0: ly - 8, y1: ly + 8 };
      if (z > 1.9 && !wl.some(q => bx.x0 < q.x1 && bx.x1 > q.x0 && bx.y0 < q.y1 && bx.y1 > q.y0)) { wl.push(bx); label(t.dateFmt(new Date(w.t)), p.x, ly, 11.5, 600, P.muted, "center", wA * dim); }
    }
    // records: always individual in the camp, in the directions only when close
    const dirOf = new Map(M.dirs.map(D => [D.r.id, D]));
    for (const e of entries) {
      if (!M.pos[e.id]) continue;
      const D = dirOf.get(e.regionId), inCamp = !D;
      const a = inCamp ? (mA > .5 ? mA : .55 * Math.min(1, .4 + z / 3)) : mA * (D.status === "active" ? 1 : D.status === "paused" ? .6 : .45);
      if (a <= 0) continue;
      const p = toS(posOf(e.id));
      if (p.x < -20 || p.y < -20 || p.x > W + 20 || p.y > Hh + 20) continue;
      mark(e.type, p.x, p.y, a, inCamp && mA <= .5 ? P.muted : P.ink);
      if (hover === e.id) { ctx.strokeStyle = P.ink; ctx.globalAlpha = .35; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
    }
    // today: always visible, breathing slowly
    const today = entries.filter(e => M.pos[e.id] && isToday(e));
    for (const e of today) {
      const p = toS(posOf(e.id)), r = 9 + 3 * Math.sin(pulse);
      ctx.fillStyle = P.accent; ctx.globalAlpha = .16; ctx.beginPath(); ctx.arc(p.x, p.y, r + 6, 0, 7); ctx.fill();
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, 7); ctx.fill();
    }
    const lvB = cv.parentElement.querySelector(".map-levels").getBoundingClientRect(), wrB = cv.getBoundingClientRect();
    const placed = [{ x0: c.x - 50, x1: c.x + 50, y0: campY - 12, y1: campY + 12 },
      { x0: W - 68, x1: W, y0: 0, y1: 176 }, { x0: 0, x1: lvB.right - wrB.left + 8, y0: lvB.top - wrB.top - 8, y1: Hh }];
    if (today.length) {
      const p = today.map(e => toS(posOf(e.id))).reduce((a, b) => b.x > a.x ? b : a);
      label(t.today, p.x + 14, p.y + 16, 13, 700, P.accent, "left");
      placed.push({ x0: p.x - 12, x1: p.x + 64, y0: p.y - 12, y1: p.y + 26 });
    }
    // direction names, nudged so they never overlap
    const hit = b => placed.some(q => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0);
    for (const D of [...M.dirs].sort((a, b) => (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1))) {
      const dim = D.status === "active" ? 1 : .75, fs = (narrow ? 13.5 : 15) + 2 * oA;
      const nm = D.status === "active" ? D.r.name : `${D.r.name} · ${t.dirStatus[D.status]}`, sub = t.dirMeta(D.list.length, D.cl.length);
      ctx.font = font(600, fs); const w = Math.max(ctx.measureText(nm).width, 120) / 2 + 4;
      // outside the ridge, inside it, then beyond either end; then small steps up or down
      const mid = D.at(D.len / 2), ox = Math.cos(D.a), oy = Math.sin(D.a), r0 = 95 * D.wf;
      const e0 = D.at(-50), e1 = D.at(D.len + 50);
      const cands = [D.lab, { x: mid.x - ox * r0, y: mid.y - oy * r0 }, e1, e0].map(toS);
      const inView = q => q.x - w > 4 && q.x + w < W - 4 && q.y > 24 && q.y < Hh - 24;
      let x, y; const box = () => ({ x0: x - w, x1: x + w, y0: y - 20, y1: y + 22 });
      // in the overview a name may slide sideways to stay on screen
      const keep = q => oA > .5 ? { x: Math.min(Math.max(q.x, w + 6), W - w - (q.y < 190 ? 72 : 6)), y: q.y } : q; // stay left of the zoom buttons
      const first = cands.map(keep).find(q => { x = q.x; y = q.y; return inView(q) && !hit(box()); }) || keep(toS(mid)); // nothing free nearby: start on the mountain itself
      x = first.x; y = first.y;
      const y0 = y; for (let i = 1; i < 13 && hit(box()); i++) y = y0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 22;
      if (oA > .5) y = Math.min(Math.max(y, 30), Hh - 30);
      placed.push(box());
      const ap = opening && D.r.id === opening.regionId ? openU : 1;
      label(nm, x, y - 8, fs, 600, D.status === "active" ? P.ink : P.muted, "center", dim * ap);
      if (!narrow || D.status === "active") label(sub, x, y + 12, narrow ? 11.5 : 12.5, 400, P.muted, "center", dim * ap * (.4 + .6 * oA));
    }
    if (!entries.length) label(t.fog, W / 2, Math.max(40, c.y - 120), 14, 600, "#8A949D");

    const lvl = mA > .5 ? 2 : wA > .5 ? 1 : 0;
    cv.parentElement.querySelectorAll(".map-levels button").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.l === lvl)));
    if (opening && performance.now() - opening.t0 > 1700) opening = null;
    if (opening) redraw();
  }

  // ---------------- controls & gestures (set up once) ----------------
  function setup(canvas) {
    cv = canvas; ctx = cv.getContext("2d");
    const wrap = cv.parentElement;
    wrap.insertAdjacentHTML("beforeend",
      `<div class="map-hint" hidden></div>
       <div class="map-tools"><button type="button" data-z="in">+</button><button type="button" data-z="out">−</button>
       <button type="button" data-z="fit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div>
       <div class="map-levels" role="group"><button type="button" data-l="0"></button><button type="button" data-l="1"></button><button type="button" data-l="2"></button></div>`);
    const hint = wrap.querySelector(".map-hint");
    let seen = false; try { seen = localStorage.getItem("waymark.mapHint") === "1"; } catch (e) { /* storage may be off */ }
    if (!seen) { hint.hidden = false; setTimeout(() => hint.classList.add("off"), 6000); }
    const touch = () => { touched = true; hint.classList.add("off"); try { localStorage.setItem("waymark.mapHint", "1"); } catch (e) { /* ignore */ } };
    const tip = document.getElementById("tip");
    const hideTip = () => { tip.hidden = true; pinned = null; };
    const zoomAt = (f, sx, sy) => { const nk = clampK(k * f); tx = sx - (sx - tx) * nk / k; ty = sy - (sy - ty) * nk / k; k = nk; if (!tip.hidden) hideTip(); redraw(); };
    const center = () => toW(W / 2, Hh / 2);

    wrap.querySelector(".map-tools").addEventListener("click", ev => {
      const b = ev.target.closest("button"); if (!b) return; touch(); hideTip();
      if (b.dataset.z === "fit") { const f = fitView(); animateTo(f.k, f.tx, f.ty); return; }
      const c = center(); focusOn(c.x, c.y, zoomLevel() * (b.dataset.z === "in" ? 1.8 : 1 / 1.8));
    });
    wrap.querySelector(".map-levels").addEventListener("click", ev => {
      const b = ev.target.closest("button"); if (!b) return; touch(); hideTip();
      const l = +b.dataset.l;
      if (l === 0) { const f = fitView(); animateTo(f.k, f.tx, f.ty); return; }
      const today = JV.store.state.entries.find(e => M.pos[e.id] && isToday(e)), c = zoomLevel() < 1.5 && today ? M.pos[today.id] : center();
      focusOn(c.x, c.y, l === 1 ? 2.6 : 5);
    });

    const pts = new Map(); let moved = 0, lastTap = 0;
    cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); moved = 0; cv.classList.add("drag"); cancelAnimationFrame(anim); touch(); });
    cv.addEventListener("pointermove", e => {
      if (!pts.has(e.pointerId)) { if (e.pointerType === "mouse") hoverAt(e.offsetX, e.offsetY); return; }
      const prev = pts.get(e.pointerId), cur = { x: e.offsetX, y: e.offsetY };
      if (pts.size === 1) { tx += cur.x - prev.x; ty += cur.y - prev.y; moved += Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y); if (moved > 6 && !tip.hidden) hideTip(); }
      else if (pts.size === 2) {
        const [a, b] = [...pts.entries()].map(([id, p]) => id === e.pointerId ? cur : p), [pa, pb] = [...pts.values()];
        const d0 = Math.hypot(pa.x - pb.x, pa.y - pb.y), d1 = Math.hypot(a.x - b.x, a.y - b.y);
        tx += (a.x + b.x) / 2 - (pa.x + pb.x) / 2; ty += (a.y + b.y) / 2 - (pa.y + pb.y) / 2;
        if (d0 > 0) zoomAt(d1 / d0, (a.x + b.x) / 2, (a.y + b.y) / 2); moved += 99;
      }
      pts.set(e.pointerId, cur); redraw();
    });
    const up = e => {
      if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); if (!pts.size) cv.classList.remove("drag");
      if (moved < 6 && !pts.size && e.type === "pointerup") {
        const now = performance.now();
        if (now - lastTap < 300) { const w = toW(e.offsetX, e.offsetY); focusOn(w.x, w.y, Math.min(10, zoomLevel() * 2)); lastTap = 0; return; }
        lastTap = now; tap(e.offsetX, e.offsetY);
      }
    };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", () => { if (hover) { hover = null; if (!pinned) tip.hidden = true; redraw(); } });
    cv.addEventListener("wheel", e => { e.preventDefault(); touch(); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0018)), e.offsetX, e.offsetY); }, { passive: false });
    cv.addEventListener("keydown", e => {
      const s = 60, c = center();
      if (e.key === "+" || e.key === "=") focusOn(c.x, c.y, zoomLevel() * 1.8);
      else if (e.key === "-") focusOn(c.x, c.y, zoomLevel() / 1.8);
      else if (e.key === "0") { const f = fitView(); animateTo(f.k, f.tx, f.ty); }
      else if (e.key.startsWith("Arrow")) { tx += e.key === "ArrowLeft" ? s : e.key === "ArrowRight" ? -s : 0; ty += e.key === "ArrowUp" ? s : e.key === "ArrowDown" ? -s : 0; redraw(); }
      else if (e.key === "Escape") hideTip();
      else return;
      e.preventDefault(); touch();
    });
    // today's halo breathes slowly while the map is on screen
    if (!reduced()) setInterval(() => { if (cv.offsetParent && !document.hidden) { pulse += .12; redraw(); } }, 80);
  }

  // what a tap does depends on how close you are
  let pinned = null;
  function nearest(sx, sy, r) {
    let best = null, bd = r;
    for (const e of JV.store.state.entries) { const q = M.pos[e.id]; if (!q) continue; const s = toS(q), d = Math.hypot(s.x - sx, s.y - sy); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  function tap(sx, sy) {
    const z = zoomLevel(), near = (p, r) => { const s = toS(p); return Math.hypot(s.x - sx, s.y - sy) < r; };
    const campHit = z < 3.2 ? nearest(sx, sy, 14) : null;
    if (z >= 3.2 || (campHit && !campHit.regionId)) { const e = nearest(sx, sy, 18); if (e) return showTip(e, true); }
    else if (z >= 1.5) { const w = M.weeks.find(w => near(w, 22)); if (w) return focusPts(w.items.map(e => M.pos[e.id])); }
    for (const D of M.dirs) {
      if (near(D.lab, 60) || (z < 1.5 && D.cl.some(c => near(c, 40)))) return focusPts(D.list.map(e => M.pos[e.id]));
    }
    document.getElementById("tip").hidden = true; pinned = null;
  }
  function hoverAt(sx, sy) {
    const e = zoomLevel() >= 3.2 ? nearest(sx, sy, 16) : null, id = e ? e.id : null;
    cv.style.cursor = id ? "pointer" : "";
    if (id === hover) return;
    hover = id; redraw();
    if (pinned) return;
    if (e) showTip(e, false); else document.getElementById("tip").hidden = true;
  }
  function showTip(e, pin) {
    const tip = document.getElementById("tip"), p = toS(M.pos[e.id]);
    pinned = pin ? e.id : null;
    tip.innerHTML = JV.entryCard(e, pin); tip.hidden = false; tip.classList.toggle("pinned", !!pin);
    tip.querySelector("[data-edit]")?.addEventListener("click", ev => { ev.stopPropagation(); pinned = null; tip.hidden = true; JV.openEntry(e.id); });
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = p.x - tw / 2, y = p.y - th - 16;
    if (y < 8) y = p.y + 16;
    tip.style.left = Math.max(8, Math.min(x, W - tw - 8)) + "px"; tip.style.top = Math.max(8, Math.min(y, Hh - th - 8)) + "px";
  }

  // ---------------- entry point ----------------
  JV.renderMap = function (canvas) {
    if (!canvas || !canvas.getContext) return;
    if (canvas !== cv) setup(canvas);
    const t = JV.t(), wrap = cv.parentElement, st = JV.store.state;
    cv.setAttribute("aria-label", `${t.mapTitle}. ${t.mapHint}`);
    wrap.querySelector(".map-hint").textContent = t.mapHint;
    const [zi, zo, zf] = wrap.querySelectorAll(".map-tools button");
    zi.setAttribute("aria-label", t.zoomIn); zo.setAttribute("aria-label", t.zoomOut); zf.setAttribute("aria-label", t.zoomFit); zf.title = t.zoomFit;
    const lv = wrap.querySelector(".map-levels"); lv.setAttribute("aria-label", t.zoomLevel);
    lv.querySelectorAll("button").forEach(b => { b.textContent = [t.lvOverview, t.lvWeeks, t.lvMoves][+b.dataset.l]; });

    const r = wrap.getBoundingClientRect();
    if (!r.width || !r.height) return; // the map is hidden (phone, other tab); it is drawn when shown
    dpr = Math.min(window.devicePixelRatio || 1, 2); W = r.width; Hh = r.height; narrow = W < 600;
    cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr);
    const narrowTall = narrow && Hh > W;
    const nk = JSON.stringify([narrowTall, st.startedAt, st.regions.map(x => [x.id, x.slot, x.status, x.name]), st.entries.map(e => [e.id, e.regionId, e.date, e.type])]);
    const rebuilt = nk !== key;
    if (rebuilt) { key = nk; M = build(st, narrowTall); }
    const A = JV.mapAnimate; JV.mapAnimate = null;
    if (A && !reduced()) opening = { regionId: A.regionId, from: A.from || {}, t0: performance.now() };
    const f = fitView();
    if (!touched || A) { k = f.k; tx = f.tx; ty = f.ty; }
    lastPos = { ...M.pos };
    draw();
  };

  // ---- entry card (tooltip) ----
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  JV.entryCard = function (e, withEdit) {
    const t = JV.t(), date = t.dateFmt(new Date(e.date));
    const meta = [t.types[e.type], e.roleType && t.roles[e.roleType], e.seniority && t.seniorityL[e.seniority], date].filter(Boolean).join(" · ");
    let html = `<div class="tip-title">${esc(e.title || [e.role, e.company].filter(Boolean).join(" · "))}</div><div class="tip-meta">${esc(meta)}</div>`;
    if (e.type === "apply") {
      const f = e.focus ? JV.DIMS.filter(d => e.focus[d] > 0).sort((a, b) => e.focus[b] - e.focus[a]) : [];
      if (f.length) html += `<div><div class="tip-meta">${esc(t.focusLabel)}</div>` + f.map(d => `<div class="fbar"><span>${esc(t.dimShort[d])}</span><span class="track"><i style="width:${Math.round(e.focus[d] / 3 * 100)}%"></i></span><span>${e.focus[d]}</span></div>`).join("") + `</div>`;
      if (e.skills?.length) html += `<div><div class="tip-meta">${esc(t.skillsLabel)}</div><div class="chips">${e.skills.map(k => `<span>${esc(k)}</span>`).join("")}</div></div>`;
      if (!f.length && !e.skills?.length) html += `<div class="tip-meta">${esc(t.noProfile)}</div>`;
    }
    if (e.insight) html += `<div>${esc(e.insight)}</div>`;
    if (withEdit) html += `<div><button class="btn" type="button" data-edit="${esc(e.id)}">${esc(t.openRecord)}</button></div>`;
    return html;
  };
})();
