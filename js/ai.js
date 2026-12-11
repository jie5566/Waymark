// Talks to the Worker (Cloudflare) that holds the Gemini key.
// The app never depends on the AI: when this device is not signed in, or the AI is unreachable, slow, or
// today's allowance is used up, the companion falls back to simple built-in replies (keyword rules and
// fixed follow-up questions) and the record is still logged. The answer then carries `degraded`.
window.JV = window.JV || {};
(function () {
  const cfg = window.JV_CONFIG || {};
  // True when this device can use the AI (signed in, or the owner's old access code).
  Object.defineProperty(JV, "aiEnabled", { get: () => !!(JV.hasCloud && JV.hasCloud()), configurable: true });
  // The access code lives only in this browser, never in the code on GitHub.
  JV.getToken = () => { try { return localStorage.getItem("waymark.token") || ""; } catch { return ""; } };
  JV.setToken = v => { try { localStorage.setItem("waymark.token", v); } catch { /* storage off */ } };

  JV.ask = async function (message, opts = {}) {
    const s = JV.store.state;
    const payload = {
      message, lang: s.lang, quiet: opts.mode === "analyze" ? true : s.quiet, mode: opts.mode || "chat",
      history: opts.mode === "analyze" ? [] : s.chat.slice(-10).map(m => ({ role: m.role, text: m.text })),
      // Only directions open for new records; the AI may pick one of these or leave it for the camp.
      regions: JV.store.activeRegions().map(r => r.name),
      // Themes already in use, newest first, so the same theme keeps the same label.
      topics: [...new Set([...s.entries].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")).map(e => e.topic).filter(Boolean))].slice(0, 30),
      stats: JV.store.stats(7),
      today: new Date().toISOString().slice(0, 10),
    };
    if (!JV.aiEnabled) return demo(message);
    let res;
    try {
      res = await fetch(cfg.AI_URL, {
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json" }, JV.clientHeaders(), JV.authHeaders()),
        body: JSON.stringify(payload),
      });
    } catch { return fallback(message, "error"); } // offline or the Worker unreachable
    if (JV.checkUpgradeResponse(res)) { const e = new Error("update required"); e.status = 426; throw e; }
    if (res.status === 401) {
      // The old access code is wrong: let the app ask for it again. A signed-in session ran out: carry on without AI.
      if (!JV.signedIn()) { const e = new Error("AI 401"); e.status = 401; throw e; }
      JV.sessionExpired(); JV.refresh && JV.refresh();
      return fallback(message, "signin");
    }
    if (res.status === 429) return fallback(message, "limit");
    if (!res.ok) return fallback(message, "error");
    const data = await res.json().catch(() => null);
    if (!data) return fallback(message, "error");
    return { reply: data.reply || "", quickReplies: data.quickReplies || [], entries: data.entries || [], model: data.model || "" };
  };
  // Re-analysis has nothing to fall back to: it reports the error instead.
  async function fallback(message, why) {
    if (fallbackOff) { const e = new Error("AI " + why); e.status = why === "limit" ? 429 : 503; throw e; }
    return Object.assign(await demo(message), { degraded: why });
  }
  let fallbackOff = false;
  // Re-run the skill analysis on a job post that is already saved.
  JV.analyze = async text => { if (!JV.aiEnabled) throw Object.assign(new Error("no AI"), { status: 0 }); fallbackOff = true; try { return await JV.ask(text, { mode: "analyze" }); } finally { fallbackOff = false; } };

  // ---- simple mode: keyword rules, no AI ----
  const RULES = [
    { type: "connect", re: /(聊|认识|coffee|fika|meetup|event|活动|私信|联系|met|talked|chat|träff|pratade)/i },
    { type: "make", re: /(作品集|portfolio|\bapps?\b|做了|built|made|case study|byggde|skapade)/i },
    { type: "learn", re: /(学|复盘|面试|learn|course|interview|lärde|intervju)/i },
    { type: "rest", re: /(休息|rest|break|vila|ledig)/i },
  ];
  const Q = {
    zh: { apply: "记下了。这份你有改作品集或简历吗？", connect: "记下了。聊完有什么让你印象深的吗？", make: "记下了，这算一次创作。做的是什么？", learn: "记下了。一句话说说收获？", rest: "休息也是赶路的一部分，记下了。", qr: ["有改", "没改", "先跳过"] },
    en: { apply: "Logged. Did you tailor your portfolio or CV for this one?", connect: "Logged. Anything from that conversation that stuck with you?", make: "Logged as a build. What did you make?", learn: "Logged. One line on what you took away?", rest: "Rest is part of the trip. Logged.", qr: ["Yes", "No", "Skip"] },
    sv: { apply: "Noterat. Anpassade du portfolion eller CV:t för den här?", connect: "Noterat. Något från samtalet som fastnade?", make: "Noterat som ett bygge. Vad gjorde du?", learn: "Noterat. En rad om vad du tog med dig?", rest: "Vila är en del av resan. Noterat.", qr: ["Ja", "Nej", "Hoppa över"] },
  };
  function demo(message) {
    const s = JV.store.state, q = Q[s.lang] || Q.zh;
    const url = message.match(/https?:\/\/\S+/)?.[0];
    if (!url && q.qr.includes(message.trim())) {
      const ok = { zh: "好的，记住了。", en: "Got it.", sv: "Uppfattat." }[s.lang];
      return Promise.resolve({ reply: ok, quickReplies: [], entries: [] });
    }
    let type = url ? "apply" : (RULES.find(r => r.re.test(message))?.type || "apply");
    let title = message.replace(/https?:\/\/\S+/g, "").trim().slice(0, 60);
    if (url) { try { title = new URL(url).hostname.replace(/^www\./, ""); } catch { /* keep text */ } }
    const region = ""; // simple mode never guesses a direction: the record goes to the camp
    return new Promise(res => setTimeout(() => res({
      reply: q[type], quickReplies: type === "apply" && !s.quiet ? q.qr : [],
      entries: [{ type, title: title || q[type], region }],
    }), 350));
  }
})();
