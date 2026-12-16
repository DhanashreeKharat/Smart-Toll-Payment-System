window.SmartTollAPI = (() => {
  async function request(path, options = {}) {
    const config = {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    };
    const res = await fetch(path, config);
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (!res.ok && !data.message && !data.error) {
      throw new Error(`HTTP ${res.status}`);
    }
    return { ok: res.ok, status: res.status, data };
  }

  return {
    getDashboard: () => request("/api/dashboard"),
    setActiveFastag: (fastag_id) =>
      request("/api/user/active-fastag", {
        method: "PUT",
        body: JSON.stringify({ fastag_id }),
      }),
    simulateEntry: (payload) =>
      request("/api/toll/entry", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    getTransaction: (txnId) => request(`/api/transactions/${encodeURIComponent(txnId)}`),
    listTransactions: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return request(`/api/transactions${qs ? `?${qs}` : ""}`);
    },
    retryTransaction: (txnId) =>
      request(`/api/transactions/${encodeURIComponent(txnId)}/retry`, {
        method: "POST",
      }),
    getWallet: () => request("/api/wallet"),
    addMoney: (amount, source) =>
      request("/api/wallet/add-money", {
        method: "POST",
        body: JSON.stringify({ amount, source }),
      }),
    setWalletBalanceDemo: (wallet_balance) =>
      request("/api/wallet/set-balance", {
        method: "POST",
        body: JSON.stringify({ wallet_balance }),
      }),
    listFastags: () => request("/api/fastags"),
    createFastag: (payload) =>
      request("/api/fastags", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    toggleFastag: (fastagId) =>
      request(`/api/fastags/${encodeURIComponent(fastagId)}/toggle`, {
        method: "POST",
      }),
    getDenylist: () => request("/api/denylist"),
    addDenylist: (payload) =>
      request("/api/denylist", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    removeDenylist: (fastagId) =>
      request(`/api/denylist/${encodeURIComponent(fastagId)}`, {
        method: "DELETE",
      }),
    checkDenylist: (fastagId) =>
      request(`/api/denylist/check/${encodeURIComponent(fastagId)}`),
    getCacheStatus: () => request("/api/cache/status"),
    refreshCache: () => request("/api/cache/refresh", { method: "POST" }),
    setConnectivity: (online) =>
      request("/api/cache/connectivity", {
        method: "POST",
        body: JSON.stringify({ online }),
      }),
    simulateOutdatedCache: (minutes_ago = 18) =>
      request("/api/cache/simulate-outdated", {
        method: "POST",
        body: JSON.stringify({ minutes_ago }),
      }),
    setCacheConfig: (refresh_interval_seconds) =>
      request("/api/cache/config", {
        method: "POST",
        body: JSON.stringify({ refresh_interval_seconds }),
      }),
    getQueueStatus: () => request("/api/queue/status"),
    setQueueConfig: (payload) =>
      request("/api/queue/config", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    getAdminOverview: () => request("/api/admin/overview"),
  };
})();
