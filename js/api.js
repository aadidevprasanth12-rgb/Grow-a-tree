/* =========================================================
   Grow a Tree — backend API client
   ========================================================= */
window.API = (function () {
  "use strict";

  const TOKEN_KEY = "growatree_token";
  let token = localStorage.getItem(TOKEN_KEY) || null;
  let available = null;

  function setToken(t) {
    token = t;
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  }

  async function request(method, path, body) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = "Bearer " + token;
    const res = await fetch(path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const err = new Error((data && data.error) || ("Request failed (" + res.status + ")"));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function health() {
    try {
      const res = await fetch("/api/health");
      const data = await res.json();
      available = !!(data && data.ok);
    } catch (e) {
      available = false;
    }
    return available;
  }

  return {
    get token() { return token; },
    setToken,
    get available() { return available; },

    async health() { return health(); },

    async register(username, password) {
      const data = await request("POST", "/api/register", { username, password });
      setToken(data.token);
      return data;
    },
    async login(username, password) {
      const data = await request("POST", "/api/login", { username, password });
      setToken(data.token);
      return data;
    },
    async logout() {
      try { await request("POST", "/api/logout"); } catch (e) { /* ignore */ }
      setToken(null);
    },
    async me() {
      const data = await request("GET", "/api/me");
      return data.user;
    },
    async load(slot) {
      return request("GET", "/api/load?slot=" + (slot || 0));
    },
    async save(state, slot) {
      return request("POST", "/api/save", { state, slot: slot || 0 });
    },
    async slots() {
      const data = await request("GET", "/api/slots");
      return (data && data.slots) || [];
    },
    async deleteSlot(slot) {
      return request("POST", "/api/slot-delete", { slot });
    },
  };
})();
