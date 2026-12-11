// Accounts: sign in with a 6-digit code sent by email (see worker/auth.js).
// Without an account the app still works on this device: records stay here, the companion uses its
// simple built-in replies instead of AI, and nothing is synced.
// The old access code (waymark.token) still works for the owner's devices until they sign in.
window.JV = window.JV || {};
(function () {
  const cfg = window.JV_CONFIG || {};
  const SESSION = "waymark.session", ACCOUNT = "waymark.account";
  const get = k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
  const set = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* storage off */ } };

  JV.getSession = () => get(SESSION);
  JV.account = (() => { try { return JSON.parse(get(ACCOUNT) || "null"); } catch { return null; } })();
  JV.signedIn = () => !!JV.getSession();
  // Can this device talk to the Worker at all (AI, sync, usage)?
  JV.hasCloud = () => !!cfg.AI_URL && (JV.signedIn() || !!(JV.getToken && JV.getToken()));
  JV.isOwner = () => !!(JV.getToken && JV.getToken()) || !!JV.account?.owner;
  // Headers that say who is asking: the session if signed in, else the old access code.
  JV.authHeaders = () => JV.getSession() ? { Authorization: "Bearer " + JV.getSession() }
    : (JV.getToken && JV.getToken() ? { "x-waymark-token": JV.getToken() } : {});

  async function post(path, body, withAuth) {
    const res = await fetch(cfg.AI_URL.replace(/\/$/, "") + path, {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, JV.clientHeaders(), withAuth ? JV.authHeaders() : {}),
      body: JSON.stringify(body || {}),
    });
    JV.checkUpgradeResponse(res);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || "auth " + res.status), { status: res.status, data });
    return data;
  }
  function remember(account) {
    JV.account = account || null;
    set(ACCOUNT, account ? JSON.stringify(account) : "");
  }

  JV.authStart = email => post("/auth/start", { email, lang: JV.store.state.lang });

  // Signing in: keep what is on this device (it uploads on the first sync) and fetch everything from the account.
  JV.authVerify = async (email, code) => {
    const d = await post("/auth/verify", { email, code });
    set(SESSION, d.token); remember(d.account);
    const st = JV.store.state;
    st.lastSync = 0;
    for (const e of st.entries) st.dirty[e.id] = "entry";
    for (const r of st.regions) st.dirty[r.id] = "region";
    JV.store.save();
    return d.account;
  };

  // Signing out: send anything unsynced, end the session, then clear this device's copy.
  JV.signOut = async () => {
    try { if (JV.sync) await JV.sync({ force: true }); } catch { /* offline: the copy stays in the account as last synced */ }
    try { await post("/auth/logout", {}, true); } catch { /* the session expires on its own */ }
    set(SESSION, ""); remember(null);
    JV.store.wipeLocal({ all: true });
    location.reload();
  };

  // The server no longer knows this session (expired, or signed out elsewhere).
  JV.sessionExpired = () => { set(SESSION, ""); remember(null); };

  // Refresh the account details quietly on start.
  if (cfg.AI_URL && JV.signedIn()) {
    post("/auth/me", {}, true).then(d => remember(d.account)).catch(e => { if (e.status === 401) { JV.sessionExpired(); JV.refresh && JV.refresh(); } });
  }
})();
