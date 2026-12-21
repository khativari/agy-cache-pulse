/*
 * Session & hub-restart guard for self-hosted `agy --hub`.
 *
 * 1) Watches `/__agy_health` on tab wake/focus/online:
 *    - If `agy --hub` restarted and rotated its local sessionToken (`token_id`),
 *      reloads the page cleanly so the tab picks up the fresh `/__agy_csrf.js`.
 *    - If an external SSO reverse proxy (e.g. Authelia/Authentik) returns 401
 *      or an opaque redirect, sends the browser to login with a loop guard.
 */
(function () {
  if (window.__agyAuthGuard) return;
  window.__agyAuthGuard = true;

  var LOGIN_KEY = "__agyAuthGuardMoves";
  var RELOAD_KEY = "__agyAuthGuardReloads";
  var busy = false;

  function recent(key) {
    try {
      var now = Date.now();
      return JSON.parse(sessionStorage.getItem(key) || "[]").filter(function (t) {
        return now - t < 120000;
      });
    } catch (e) {
      return [];
    }
  }

  function remember(key) {
    try {
      var list = recent(key);
      list.push(Date.now());
      sessionStorage.setItem(key, JSON.stringify(list));
    } catch (e) {}
  }

  function goLogin() {
    if (busy) return;
    if (recent(LOGIN_KEY).length >= 2) return;
    busy = true;
    remember(LOGIN_KEY);
    // Optional SSO portal override via window.__AGY_AUTH_PORTAL__ (e.g. "https://example.com/")
    if (window.__AGY_AUTH_PORTAL__) {
      location.assign(window.__AGY_AUTH_PORTAL__ + "?rd=" + encodeURIComponent(location.href));
    } else {
      location.reload();
    }
  }

  function safeReload() {
    if (busy) return;
    if (recent(RELOAD_KEY).length >= 2) return;
    busy = true;
    remember(RELOAD_KEY);
    location.reload();
  }

  function probe() {
    if (busy) return;
    var ctl = new AbortController();
    var timer = setTimeout(function () {
      ctl.abort();
    }, 10000);
    fetch("/__agy_health", {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      credentials: "same-origin",
      signal: ctl.signal,
    })
      .then(function (res) {
        clearTimeout(timer);
        if (res.type === "opaqueredirect" || res.status === 401 || res.status === 0) {
          goLogin();
          return null;
        }
        if (!res.ok) return null;
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.token_ready || !data.token_id) return;
        var current = window.__AGY_HUB_TOKEN_ID__ || "";
        if (data.token_id !== current) safeReload();
      })
      .catch(function () {
        clearTimeout(timer);
      });
  }

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) probe();
  });
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) probe();
  });
  window.addEventListener("focus", probe);
  window.addEventListener("online", probe);
  setTimeout(probe, 2500);
})();
