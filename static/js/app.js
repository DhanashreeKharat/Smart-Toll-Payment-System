(() => {
  const state = {
    currentView: "dashboard",
    dashboard: null,
    wallet: null,
    transactions: [],
    denylist: null,
    admin: null,
    txFilters: { search: "", status: "All", source: "All", sort_by: "created_at", sort_dir: "desc" },
    scenarioResults: null,
  };

  const VIEW_META = {
    dashboard: {
      title: "User Dashboard",
      subtitle: "Real-time FASTag wallet, linked bank account & asynchronous toll activity",
    },
    plaza: {
      title: "Toll Plaza Simulator",
      subtitle: "Interactive FASTag scanner, barrier control & asynchronous payment queue demo",
    },
    wallet: {
      title: "Wallet & UPI Management",
      subtitle: "Paytm-like digital wallet top-up, balance alerts & ledger history",
    },
    transactions: {
      title: "Transaction History",
      subtitle: "Search, filter, sort & retry asynchronous toll transactions",
    },
    "denylist-cache": {
      title: "Denylist & Cache Management",
      subtitle: "Blocked FASTag registry, offline edge cache & 10-minute auto-sync",
    },
    admin: {
      title: "Admin Control Center",
      subtitle: "Revenue analytics, FASTag registry, queue monitor & failed payment recovery",
    },
    architecture: {
      title: "System Design & Test Scenarios",
      subtitle: "Architecture diagram, 5 core distributed concepts & automated 10-scenario suite",
    },
  };

  function statusBadge(status) {
    if (status === "Payment Successful" || status === "Active" || status === "Fresh") {
      return `<span class="badge badge-success">${status}</span>`;
    }
    if (status === "Payment Failed" || status === "Blocked" || status === "Outdated") {
      return `<span class="badge badge-danger">${status}</span>`;
    }
    if (status === "Payment Processing" || status === "Added to Queue" || status === "Transaction Created") {
      return `<span class="badge badge-info">${status}</span>`;
    }
    return `<span class="badge badge-neutral">${status}</span>`;
  }

  function formatDateTime(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      return iso;
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(title, message, level = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = `toast ${level}`;
    toast.innerHTML = `<div class="toast-title">${escapeHtml(title)}</div><div class="toast-body">${escapeHtml(message)}</div>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.25s ease";
      setTimeout(() => toast.remove(), 260);
    }, 5200);
  }

  async function refreshAll(rerender = true) {
    const dashRes = await window.SmartTollAPI.getDashboard();
    state.dashboard = dashRes.data;

    if (state.currentView === "wallet") {
      state.wallet = (await window.SmartTollAPI.getWallet()).data;
    } else if (state.currentView === "transactions") {
      state.transactions = (await window.SmartTollAPI.listTransactions(state.txFilters)).data.transactions || [];
    } else if (state.currentView === "denylist-cache") {
      state.denylist = (await window.SmartTollAPI.getDenylist()).data;
    } else if (state.currentView === "admin") {
      state.admin = (await window.SmartTollAPI.getAdminOverview()).data;
    }

    updateGlobalChrome();
    if (rerender) renderCurrentView();
  }

  function updateGlobalChrome() {
    const d = state.dashboard;
    if (!d) return;
    const cache = d.cache_status || {};
    const queue = d.queue_status || {};
    const user = d.user || {};

    document.getElementById("topbar-user-name").textContent = user.name || "Aarav Sharma";
    document.getElementById("topbar-fastag-id").textContent = user.active_fastag_id || "FASTAG-MH12-8841";

    const connBtn = document.getElementById("topbar-connectivity-toggle");
    const connText = document.getElementById("topbar-connectivity-text");
    if (cache.internet_online) {
      connBtn.className = "status-chip online";
      connText.textContent = "Internet: Online";
    } else {
      connBtn.className = "status-chip offline";
      connText.textContent = "Internet: Offline";
    }

    const cacheChip = document.getElementById("topbar-cache-chip");
    const cacheText = document.getElementById("topbar-cache-text");
    if (cache.is_outdated) {
      cacheChip.className = "status-chip outdated";
      cacheText.textContent = "Cache: Outdated";
    } else {
      cacheChip.className = "status-chip fresh";
      cacheText.textContent = "Cache: Fresh";
    }

    const workerEl = document.getElementById("sidebar-worker-status");
    if (workerEl) {
      workerEl.innerHTML = `<span class="dot ${queue.worker_running ? "dot-green" : "dot-red"}"></span><span>${queue.worker_running ? "Active" : "Stopped"} • ${queue.queue_size || 0} queued</span>`;
    }

    const netEl = document.getElementById("sidebar-net-status");
    if (netEl) {
      netEl.innerHTML = `<span class="dot ${cache.internet_online ? "dot-green" : "dot-amber"}"></span><span>${cache.internet_online ? "Online" : "Offline"} • Cache ${cache.cache_status || "Fresh"}</span>`;
    }

    const banner = document.getElementById("global-warning-banner");
    const bannerText = document.getElementById("global-warning-text");
    if (cache.is_outdated || !cache.internet_online) {
      banner.classList.remove("hidden");
      bannerText.textContent = cache.is_outdated
        ? cache.warning_message || "Warning: Local denylist cache may be outdated."
        : "Internet connection unavailable — Toll plaza is verifying tags using the local denylist cache.";
    } else {
      banner.classList.add("hidden");
    }
  }

  function renderCurrentView() {
    const container = document.getElementById("view-container");
    const meta = VIEW_META[state.currentView];
    document.getElementById("page-title").textContent = meta.title;
    document.getElementById("page-subtitle").textContent = meta.subtitle;

    if (state.currentView === "dashboard") {
      container.innerHTML = renderDashboard();
      bindDashboardEvents();
    } else if (state.currentView === "plaza") {
      container.innerHTML = window.SmartTollPlaza.render(state);
      window.SmartTollPlaza.bindEvents(window.SmartTollAppActions);
    } else if (state.currentView === "wallet") {
      container.innerHTML = renderWallet();
      bindWalletEvents();
    } else if (state.currentView === "transactions") {
      container.innerHTML = renderTransactions();
      bindTransactionsEvents();
    } else if (state.currentView === "denylist-cache") {
      container.innerHTML = renderDenylistCache();
      bindDenylistCacheEvents();
    } else if (state.currentView === "admin") {
      container.innerHTML = renderAdmin();
      bindAdminEvents();
    } else if (state.currentView === "architecture") {
      container.innerHTML = renderArchitecture();
      bindArchitectureEvents();
    }
  }

  /* =========================================================
     VIEW 1: USER DASHBOARD
     ========================================================= */
  function renderDashboard() {
    const d = state.dashboard;
    if (!d) return `<div class="card">Loading dashboard...</div>`;
    const user = d.user || {};
    const stats = d.stats || {};
    const vehicles = d.vehicles || [];
    const recent = d.recent_transactions || [];
    const notifs = d.notifications || [];

    return `
      ${
        stats.low_balance_warning
          ? `<div class="notice notice-warning">
               <div><strong>Low Wallet Balance Alert:</strong> Your Paytm Wallet balance (₹${user.wallet_balance.toFixed(2)}) is below ₹${stats.low_balance_threshold}. Please top up to avoid wallet payment failures.</div>
               <button class="btn btn-sm btn-primary" data-jump="wallet" style="margin-left:auto;">Add Money</button>
             </div>`
          : ""
      }

      <div class="grid grid-4">
        <div class="card card-navy kpi-card">
          <div class="kpi-label">Paytm Digital Wallet</div>
          <div class="kpi-value">₹${Number(user.wallet_balance || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
          <div class="kpi-meta">FASTag Linked • ${user.upi_id}</div>
        </div>

        <div class="card kpi-card">
          <div class="kpi-label">Simulated Bank Balance</div>
          <div class="kpi-value">₹${Number(user.bank_balance || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
          <div class="kpi-meta">${user.bank_name} (${user.bank_account_masked})</div>
        </div>

        <div class="card kpi-card">
          <div class="kpi-label">Total Toll Transactions</div>
          <div class="kpi-value">${stats.total_transactions || 0}</div>
          <div class="kpi-meta">${stats.successful_transactions || 0} settled • ${stats.failed_transactions || 0} failed</div>
        </div>

        <div class="card kpi-card">
          <div class="kpi-label">Total Toll Spent</div>
          <div class="kpi-value">₹${Number(stats.total_amount_spent || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
          <div class="kpi-meta">Across ${vehicles.length} registered FASTag vehicles</div>
        </div>
      </div>

      <div class="grid grid-2-1 mt-20">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Recent Payment History</h3>
              <p class="card-subtitle">Live status including asynchronous clearing time</p>
            </div>
            <div class="flex-gap">
              <button class="btn btn-sm btn-primary" data-jump="plaza">Simulate Toll Crossing</button>
              <button class="btn btn-sm btn-outline" data-jump="transactions">View All</button>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Transaction ID</th>
                  <th>FASTag / Plaza</th>
                  <th>Source</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${recent
                  .map(
                    (t) => `
                  <tr>
                    <td class="mono">${escapeHtml(t.transaction_id)}</td>
                    <td>
                      <div style="font-weight:600;color:#0f172a;">${escapeHtml(t.plaza_name)}</div>
                      <div class="text-muted">${escapeHtml(t.fastag_id)} • ${escapeHtml(t.lane_number)}</div>
                    </td>
                    <td><span class="badge badge-neutral">${escapeHtml(t.payment_source)}</span></td>
                    <td style="font-weight:700;">₹${t.amount.toFixed(2)}</td>
                    <td>${statusBadge(t.status)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="grid" style="gap:18px;">
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Commuter Profile &amp; Active FASTag</h3>
                <p class="card-subtitle">${escapeHtml(user.email)} • ${escapeHtml(user.phone)}</p>
              </div>
            </div>
            <div class="field">
              <label for="dash-active-fastag">Primary Active FASTag ID</label>
              <select id="dash-active-fastag" class="select">
                ${vehicles
                  .map(
                    (v) =>
                      `<option value="${v.fastag_id}" ${v.fastag_id === user.active_fastag_id ? "selected" : ""}>
                        ${v.fastag_id} (${v.vehicle_number}) — ${v.status}
                      </option>`
                  )
                  .join("")}
              </select>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Spend by Payment Source</h3>
                <p class="card-subtitle">Paytm Wallet vs UPI vs Bank Account</p>
              </div>
            </div>
            <div id="dash-source-chart"></div>
          </div>
        </div>
      </div>

      <div class="card mt-20">
        <div class="card-header">
          <div>
            <h3 class="card-title">SMS / Push Notification Simulator Log</h3>
            <p class="card-subtitle">Delivered asynchronously after background payment confirmation</p>
          </div>
        </div>
        <div class="grid grid-2">
          ${notifs
            .slice(0, 4)
            .map(
              (n) => `
            <div style="border:1px solid var(--border);border-radius:12px;padding:12px 14px;background:#f8fafc;">
              <div class="flex-between" style="margin-bottom:5px;">
                <span style="font-weight:700;font-size:13px;color:var(--navy-900);">${escapeHtml(n.title)}</span>
                <span class="badge badge-info">${escapeHtml(n.channel)} • ${formatDateTime(n.created_at)}</span>
              </div>
              <div style="font-size:12.5px;color:var(--text-700);">${escapeHtml(n.message)}</div>
            </div>
          `
            )
            .join("")}
        </div>
      </div>
    `;
  }

  function bindDashboardEvents() {
    const stats = state.dashboard?.stats || {};
    window.SmartTollCharts.renderSourceDonut(
      "dash-source-chart",
      stats.source_totals || {},
      stats.source_counts || {}
    );

    document.getElementById("dash-active-fastag")?.addEventListener("change", async (e) => {
      await window.SmartTollAPI.setActiveFastag(e.target.value);
      showToast("Active FASTag Updated", `Primary tag switched to ${e.target.value}`, "success");
      await refreshAll();
    });

    document.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => navigateTo(btn.dataset.jump));
    });
  }

  /* =========================================================
     VIEW 3: WALLET MANAGEMENT
     ========================================================= */
  function renderWallet() {
    const w = state.wallet || { user: state.dashboard?.user || {}, ledger: [], low_balance_threshold: 250 };
    const user = w.user || {};
    const ledger = w.ledger || [];

    return `
      ${
        w.low_balance_warning
          ? `<div class="notice notice-warning">
               <div><strong>Low Wallet Balance Warning!</strong> Available balance is ₹${Number(user.wallet_balance || 0).toFixed(2)} (below ₹${w.low_balance_threshold}). Top up now so wallet toll crossings succeed.</div>
             </div>`
          : ""
      }

      <div class="grid grid-2">
        <div class="card card-navy">
          <div class="kpi-label">Paytm-Like Digital Wallet</div>
          <div class="kpi-value" style="margin:8px 0;">₹${Number(user.wallet_balance || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
          <div class="kpi-meta">Linked FASTag: ${escapeHtml(user.active_fastag_id)} • UPI ID: ${escapeHtml(user.upi_id)}</div>
          <div class="flex-gap mt-20">
            <button class="btn btn-sm btn-outline-light" id="demo-low-bal-btn">Simulate Low Balance (₹40)</button>
            <button class="btn btn-sm btn-outline-light" id="demo-reset-bal-btn">Restore Demo Balance (₹1,500)</button>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Add Money to Wallet</h3>
              <p class="card-subtitle">Simulated transfer from UPI or Linked Bank (${escapeHtml(user.bank_name)} • Available: ₹${Number(user.bank_balance || 0).toFixed(2)})</p>
            </div>
          </div>
          <form id="wallet-topup-form" class="form-grid">
            <div class="flex-gap">
              <button type="button" class="scenario-btn quick-topup" data-amt="500">+ ₹500</button>
              <button type="button" class="scenario-btn quick-topup" data-amt="1000">+ ₹1,000</button>
              <button type="button" class="scenario-btn quick-topup" data-amt="2000">+ ₹2,000</button>
            </div>
            <div class="form-row">
              <div class="field">
                <label for="wallet-amount">Amount (₹)</label>
                <input id="wallet-amount" class="input" type="number" min="10" step="10" value="500" required />
              </div>
              <div class="field">
                <label for="wallet-source">Funding Source</label>
                <select id="wallet-source" class="select">
                  <option value="UPI">UPI (${escapeHtml(user.upi_id)})</option>
                  <option value="Bank">${escapeHtml(user.bank_name)} (${escapeHtml(user.bank_account_masked)})</option>
                </select>
              </div>
            </div>
            <div>
              <button type="submit" class="btn btn-primary">Add Money Now</button>
            </div>
          </form>
        </div>
      </div>

      <div class="card mt-20">
        <div class="card-header">
          <div>
            <h3 class="card-title">Wallet Ledger &amp; Deduction History</h3>
            <p class="card-subtitle">All wallet top-ups and asynchronous toll deductions</p>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date &amp; Time</th>
                <th>Reference</th>
                <th>Type</th>
                <th>Source</th>
                <th>Description</th>
                <th>Amount</th>
                <th>Balance After</th>
              </tr>
            </thead>
            <tbody>
              ${ledger
                .map(
                  (l) => `
                <tr>
                  <td>${formatDateTime(l.created_at)}</td>
                  <td class="mono">${escapeHtml(l.reference_id)}</td>
                  <td><span class="badge ${l.entry_type === "CREDIT" ? "badge-success" : "badge-info"}">${l.entry_type}</span></td>
                  <td>${escapeHtml(l.source)}</td>
                  <td>${escapeHtml(l.description)}</td>
                  <td style="font-weight:700;color:${l.entry_type === "CREDIT" ? "var(--green-600)" : "var(--navy-900)"};">
                    ${l.entry_type === "CREDIT" ? "+" : "-"}₹${l.amount.toFixed(2)}
                  </td>
                  <td style="font-weight:600;">₹${l.balance_after.toFixed(2)}</td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function bindWalletEvents() {
    document.querySelectorAll(".quick-topup").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById("wallet-amount").value = btn.dataset.amt;
      });
    });

    document.getElementById("wallet-topup-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = Number(document.getElementById("wallet-amount").value);
      const source = document.getElementById("wallet-source").value;
      const { ok, data } = await window.SmartTollAPI.addMoney(amount, source);
      if (!ok) {
        showToast("Top-Up Failed", data.error || "Unable to add money", "error");
        return;
      }
      showToast("Wallet Top-Up Successful", data.message, "success");
      await refreshAll();
    });

    document.getElementById("demo-low-bal-btn")?.addEventListener("click", async () => {
      await window.SmartTollAPI.setWalletBalanceDemo(40);
      showToast("Demo Balance Updated", "Wallet set to ₹40.00 to demonstrate low/insufficient balance.", "warning");
      await refreshAll();
    });

    document.getElementById("demo-reset-bal-btn")?.addEventListener("click", async () => {
      await window.SmartTollAPI.setWalletBalanceDemo(1500);
      showToast("Demo Balance Restored", "Wallet set to ₹1,500.00.", "success");
      await refreshAll();
    });
  }

  /* =========================================================
     VIEW 4: TRANSACTION HISTORY
     ========================================================= */
  function renderTransactions() {
    const txns = state.transactions || [];
    const f = state.txFilters;

    return `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Search, Filter &amp; Sort Toll Transactions</h3>
            <p class="card-subtitle">Showing ${txns.length} transactions</p>
          </div>
          <button id="tx-refresh-btn" class="btn btn-sm btn-outline">Refresh</button>
        </div>

        <div class="grid grid-4" style="margin-bottom:16px;">
          <input id="tx-search" class="input" type="text" placeholder="Search Txn ID, FASTag, Plaza..." value="${escapeHtml(f.search)}" />
          <select id="tx-status" class="select">
            <option value="All" ${f.status === "All" ? "selected" : ""}>All Statuses</option>
            <option value="Transaction Created" ${f.status === "Transaction Created" ? "selected" : ""}>Transaction Created</option>
            <option value="Added to Queue" ${f.status === "Added to Queue" ? "selected" : ""}>Added to Queue</option>
            <option value="Payment Processing" ${f.status === "Payment Processing" ? "selected" : ""}>Payment Processing</option>
            <option value="Payment Successful" ${f.status === "Payment Successful" ? "selected" : ""}>Payment Successful</option>
            <option value="Payment Failed" ${f.status === "Payment Failed" ? "selected" : ""}>Payment Failed</option>
          </select>
          <select id="tx-source" class="select">
            <option value="All" ${f.source === "All" ? "selected" : ""}>All Sources</option>
            <option value="Wallet" ${f.source === "Wallet" ? "selected" : ""}>Paytm Wallet</option>
            <option value="UPI" ${f.source === "UPI" ? "selected" : ""}>UPI</option>
            <option value="Bank" ${f.source === "Bank" ? "selected" : ""}>Bank</option>
          </select>
          <div style="display:flex;gap:8px;">
            <select id="tx-sort-by" class="select">
              <option value="created_at" ${f.sort_by === "created_at" ? "selected" : ""}>Sort: Date</option>
              <option value="amount" ${f.sort_by === "amount" ? "selected" : ""}>Sort: Amount</option>
              <option value="status" ${f.sort_by === "status" ? "selected" : ""}>Sort: Status</option>
              <option value="plaza_name" ${f.sort_by === "plaza_name" ? "selected" : ""}>Sort: Plaza</option>
            </select>
            <select id="tx-sort-dir" class="select" style="max-width:95px;">
              <option value="desc" ${f.sort_dir === "desc" ? "selected" : ""}>Desc</option>
              <option value="asc" ${f.sort_dir === "asc" ? "selected" : ""}>Asc</option>
            </select>
          </div>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Transaction ID</th>
                <th>FASTag ID</th>
                <th>Toll Plaza</th>
                <th>Lane</th>
                <th>Date &amp; Time</th>
                <th>Amount</th>
                <th>Source</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${txns
                .map(
                  (t) => `
                <tr>
                  <td class="mono">${escapeHtml(t.transaction_id)}</td>
                  <td>
                    <div style="font-weight:600;">${escapeHtml(t.fastag_id)}</div>
                    <div class="text-muted">${escapeHtml(t.vehicle_number)}</div>
                  </td>
                  <td>${escapeHtml(t.plaza_name)}</td>
                  <td>${escapeHtml(t.lane_number)}</td>
                  <td>
                    <div>${formatDateTime(t.created_at)}</div>
                    ${t.async_clearing_ms !== null ? `<div class="text-muted">Async: ${t.async_clearing_ms} ms${t.offline_mode_used ? " • Offline" : ""}</div>` : ""}
                  </td>
                  <td style="font-weight:700;">₹${t.amount.toFixed(2)}</td>
                  <td><span class="badge badge-neutral">${escapeHtml(t.payment_source)}</span></td>
                  <td>
                    ${statusBadge(t.status)}
                    ${t.failure_reason ? `<div class="text-muted" style="color:var(--red-600);max-width:210px;">${escapeHtml(t.failure_reason)}</div>` : ""}
                  </td>
                  <td>
                    <div class="flex-gap">
                      ${t.status === "Payment Failed" ? `<button class="btn btn-sm btn-primary retry-tx-btn" data-id="${escapeHtml(t.transaction_id)}">Retry</button>` : ""}
                      <button class="btn btn-sm btn-outline dup-tx-btn" data-id="${escapeHtml(t.transaction_id)}" data-fastag="${escapeHtml(t.fastag_id)}" data-amount="${t.amount}" data-source="${escapeHtml(t.payment_source)}">Test Duplicate</button>
                    </div>
                  </td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function bindTransactionsEvents() {
    const applyFilters = async () => {
      state.txFilters.search = document.getElementById("tx-search").value.trim();
      state.txFilters.status = document.getElementById("tx-status").value;
      state.txFilters.source = document.getElementById("tx-source").value;
      state.txFilters.sort_by = document.getElementById("tx-sort-by").value;
      state.txFilters.sort_dir = document.getElementById("tx-sort-dir").value;
      await refreshAll();
    };

    document.getElementById("tx-search")?.addEventListener("input", applyFilters);
    document.getElementById("tx-status")?.addEventListener("change", applyFilters);
    document.getElementById("tx-source")?.addEventListener("change", applyFilters);
    document.getElementById("tx-sort-by")?.addEventListener("change", applyFilters);
    document.getElementById("tx-sort-dir")?.addEventListener("change", applyFilters);
    document.getElementById("tx-refresh-btn")?.addEventListener("click", () => refreshAll());

    document.querySelectorAll(".retry-tx-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const { ok, data } = await window.SmartTollAPI.retryTransaction(btn.dataset.id);
        if (!ok) {
          showToast("Retry Error", data.error || "Could not retry", "error");
          return;
        }
        showToast("Payment Retry Queued", data.message, "info");
        setTimeout(() => refreshAll(), 2400);
        await refreshAll();
      });
    });

    document.querySelectorAll(".dup-tx-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const { data } = await window.SmartTollAPI.simulateEntry({
          transaction_id: btn.dataset.id,
          fastag_id: btn.dataset.fastag,
          amount: Number(btn.dataset.amount),
          payment_source: btn.dataset.source,
        });
        showToast("Idempotency Check", data.message || "Duplicate intercepted", "warning");
      });
    });
  }

  /* =========================================================
     VIEW 5: DENYLIST & CACHE MANAGEMENT
     ========================================================= */
  function renderDenylistCache() {
    const dl = state.denylist || { denylist: [], blocked_fastags: [], active_fastags: [] };
    const cache = state.dashboard?.cache_status || {};
    const vehicles = state.dashboard?.vehicles || [];

    return `
      <div class="grid grid-2">
        <!-- Denylist Management -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Denylist Management</h3>
              <p class="card-subtitle">Blocked FASTag IDs are denied barrier entry immediately</p>
            </div>
            <span class="badge badge-danger">${dl.denylist.length} Blocked</span>
          </div>

          <form id="denylist-add-form" class="form-grid" style="margin-bottom:18px;">
            <div class="form-row">
              <div class="field">
                <label for="dl-fastag">FASTag ID to Block</label>
                <input id="dl-fastag" class="input mono" list="all-fastag-options" placeholder="e.g. FASTAG-MH12-8841" required />
                <datalist id="all-fastag-options">
                  ${vehicles.map((v) => `<option value="${v.fastag_id}">${v.vehicle_number}</option>`).join("")}
                </datalist>
              </div>
              <div class="field">
                <label for="dl-reason">Block Reason</label>
                <input id="dl-reason" class="input" type="text" value="Suspended / Security Hold" required />
              </div>
            </div>
            <div class="flex-gap">
              <button type="submit" class="btn btn-danger btn-sm">Add FASTag to Denylist</button>
              <button type="button" id="dl-check-btn" class="btn btn-outline btn-sm">Check FASTag Status</button>
            </div>
          </form>

          <div id="dl-check-result"></div>

          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Blocked FASTag ID</th>
                  <th>Reason</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${
                  dl.denylist.length
                    ? dl.denylist
                        .map(
                          (e) => `
                        <tr>
                          <td class="mono" style="font-weight:700;color:var(--red-600);">${escapeHtml(e.fastag_id)}</td>
                          <td>${escapeHtml(e.reason)}<div class="text-muted">By ${escapeHtml(e.added_by)}</div></td>
                          <td><button class="btn btn-sm btn-outline dl-remove-btn" data-id="${escapeHtml(e.fastag_id)}">Unblock</button></td>
                        </tr>
                      `
                        )
                        .join("")
                    : `<tr><td colspan="3" class="text-muted">No FASTag IDs currently blocked.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <!-- Local Cache & Connectivity -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Local Denylist Cache &amp; Connectivity</h3>
              <p class="card-subtitle">Allows toll plaza operation even when internet connectivity drops</p>
            </div>
            ${statusBadge(cache.cache_status || "Fresh")}
          </div>

          ${
            cache.is_outdated
              ? `<div class="notice notice-warning"><div><strong>Cache Outdated Warning:</strong> ${escapeHtml(cache.warning_message)}</div></div>`
              : `<div class="notice notice-success"><div><strong>Cache Healthy:</strong> Edge node snapshot is up to date (${cache.cached_entries_count || 0} blocked tags cached).</div></div>`
          }

          <div class="grid grid-2" style="gap:10px;margin-bottom:16px;">
            <div style="padding:12px;border-radius:10px;background:#f8fafc;border:1px solid var(--border);">
              <div class="text-muted">Internet Connectivity</div>
              <div style="font-weight:700;margin-top:3px;color:${cache.internet_online ? "var(--green-600)" : "var(--red-600)"};">
                ${cache.internet_online ? "Online (Live DB)" : "Offline (Local Cache Mode)"}
              </div>
            </div>
            <div style="padding:12px;border-radius:10px;background:#f8fafc;border:1px solid var(--border);">
              <div class="text-muted">Last Cache Refresh</div>
              <div style="font-weight:700;margin-top:3px;">${formatDateTime(cache.last_updated_at)}</div>
            </div>
            <div style="padding:12px;border-radius:10px;background:#f8fafc;border:1px solid var(--border);">
              <div class="text-muted">Cache Age / TTL</div>
              <div style="font-weight:700;margin-top:3px;">${cache.cache_age_seconds ?? 0}s / ${cache.refresh_interval_seconds || 600}s (10 min default)</div>
            </div>
            <div style="padding:12px;border-radius:10px;background:#f8fafc;border:1px solid var(--border);">
              <div class="text-muted">Auto-Refresh Runs</div>
              <div style="font-weight:700;margin-top:3px;">${cache.auto_refresh_count || 0} • ${escapeHtml(cache.last_sync_note || "")}</div>
            </div>
          </div>

          <div class="flex-gap" style="margin-bottom:16px;">
            <button id="cache-toggle-net-btn" class="btn btn-sm ${cache.internet_online ? "btn-danger" : "btn-success"}">
              ${cache.internet_online ? "Simulate Internet Offline" : "Restore Internet Online"}
            </button>
            <button id="cache-sync-btn" class="btn btn-sm btn-primary">Refresh Cache Now</button>
            <button id="cache-stale-btn" class="btn btn-sm btn-outline">Simulate Outdated Cache (&gt;10m)</button>
          </div>

          <div class="field">
            <label for="cache-ttl-select">Auto-Refresh Interval</label>
            <div style="display:flex;gap:8px;">
              <select id="cache-ttl-select" class="select">
                <option value="600" ${cache.refresh_interval_seconds === 600 ? "selected" : ""}>Every 10 minutes (Production Default)</option>
                <option value="60" ${cache.refresh_interval_seconds === 60 ? "selected" : ""}>Every 1 minute (Fast Demo)</option>
                <option value="15" ${cache.refresh_interval_seconds === 15 ? "selected" : ""}>Every 15 seconds (Live Demo)</option>
              </select>
              <button id="cache-ttl-save-btn" class="btn btn-sm btn-navy">Apply</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Blocked vs Active FASTag IDs -->
      <div class="grid grid-2 mt-20">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Active (Permitted) FASTag IDs</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>FASTag ID</th><th>Vehicle</th><th>Owner</th><th>Status</th></tr></thead>
              <tbody>
                ${dl.active_fastags
                  .map(
                    (v) => `<tr><td class="mono">${escapeHtml(v.fastag_id)}</td><td>${escapeHtml(v.vehicle_number)}</td><td>${escapeHtml(v.owner_name)}</td><td>${statusBadge(v.status)}</td></tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">Blocked FASTag IDs (Local Cache Snapshot)</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>FASTag ID</th><th>Cached Reason</th><th>Cached Status</th></tr></thead>
              <tbody>
                ${
                  (cache.cached_entries || []).length
                    ? (cache.cached_entries || [])
                        .map(
                          (c) => `<tr><td class="mono">${escapeHtml(c.fastag_id)}</td><td>${escapeHtml(c.reason)}</td><td>${statusBadge("Blocked")}</td></tr>`
                        )
                        .join("")
                    : `<tr><td colspan="3" class="text-muted">Local cache has no blocked FASTag entries.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  function bindDenylistCacheEvents() {
    document.getElementById("denylist-add-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fastag_id = document.getElementById("dl-fastag").value.trim();
      const reason = document.getElementById("dl-reason").value.trim();
      const { ok, data } = await window.SmartTollAPI.addDenylist({ fastag_id, reason });
      if (!ok) {
        showToast("Denylist Error", data.error || "Could not add tag", "error");
        return;
      }
      showToast("FASTag Blocked", `${fastag_id.toUpperCase()} added to denylist.`, "warning");
      await refreshAll();
    });

    document.getElementById("dl-check-btn")?.addEventListener("click", async () => {
      const fid = document.getElementById("dl-fastag").value.trim();
      if (!fid) return;
      const { data } = await window.SmartTollAPI.checkDenylist(fid);
      const box = document.getElementById("dl-check-result");
      box.innerHTML = `<div class="notice ${data.blocked ? "notice-danger" : "notice-success"}">
        <div><strong>${escapeHtml(data.fastag_id)}:</strong> ${data.blocked ? `BLOCKED (${escapeHtml(data.reason)})` : "ACTIVE / PERMITTED"} • Checked via ${escapeHtml(data.verification_source)}</div>
      </div>`;
    });

    document.querySelectorAll(".dl-remove-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await window.SmartTollAPI.removeDenylist(btn.dataset.id);
        showToast("FASTag Unblocked", `${btn.dataset.id} removed from denylist.`, "success");
        await refreshAll();
      });
    });

    document.getElementById("cache-toggle-net-btn")?.addEventListener("click", async () => {
      const online = !state.dashboard.cache_status.internet_online;
      await window.SmartTollAPI.setConnectivity(online);
      showToast("Connectivity Changed", online ? "Internet Online" : "Internet Offline — Using local cache", online ? "success" : "warning");
      await refreshAll();
    });

    document.getElementById("cache-sync-btn")?.addEventListener("click", async () => {
      const { ok, data } = await window.SmartTollAPI.refreshCache();
      showToast(ok ? "Cache Refreshed" : "Sync Blocked", data.message, ok ? "success" : "error");
      await refreshAll();
    });

    document.getElementById("cache-stale-btn")?.addEventListener("click", async () => {
      await window.SmartTollAPI.simulateOutdatedCache(18);
      showToast("Stale Cache Simulated", "Cache timestamp backdated by 18 minutes (> 10 min TTL).", "warning");
      await refreshAll();
    });

    document.getElementById("cache-ttl-save-btn")?.addEventListener("click", async () => {
      const sec = Number(document.getElementById("cache-ttl-select").value);
      await window.SmartTollAPI.setCacheConfig(sec);
      showToast("Cache TTL Updated", `Auto-refresh interval set to ${sec} seconds.`, "info");
      await refreshAll();
    });
  }

  /* =========================================================
     VIEW 6: ADMIN CONTROL CENTER
     ========================================================= */
  function renderAdmin() {
    const a = state.admin;
    if (!a) return `<div class="card">Loading Admin Control Center...</div>`;
    const k = a.kpis || {};
    const q = a.queue_status || {};
    const failed = a.failed_transactions || [];
    const fastags = a.fastags || [];

    return `
      <div class="grid grid-4">
        <div class="card card-navy kpi-card">
          <div class="kpi-label">Total Toll Revenue</div>
          <div class="kpi-value">₹${Number(k.total_revenue || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
          <div class="kpi-meta">${k.successful_count || 0} settled crossings</div>
        </div>
        <div class="card kpi-card">
          <div class="kpi-label">Payment Success Rate</div>
          <div class="kpi-value">${k.success_rate ?? 100}%</div>
          <div class="kpi-meta">${k.failed_count || 0} failed • ${k.queued_count || 0} in queue</div>
        </div>
        <div class="card kpi-card">
          <div class="kpi-label">Avg Async Clearing Time</div>
          <div class="kpi-value">${k.avg_async_clearing_ms || 0} ms</div>
          <div class="kpi-meta">Barrier opened in &lt; 25 ms</div>
        </div>
        <div class="card kpi-card">
          <div class="kpi-label">FASTag &amp; Denylist</div>
          <div class="kpi-value">${k.registered_fastags || 0} Tags</div>
          <div class="kpi-meta">${k.denylist_count || 0} currently denylisted</div>
        </div>
      </div>

      <div class="grid grid-2 mt-20">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Revenue by Toll Plaza</h3>
              <p class="card-subtitle">Settled toll collections across expressway plazas</p>
            </div>
          </div>
          <div id="admin-plaza-chart"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Message Queue &amp; Worker Monitor</h3>
              <p class="card-subtitle">Background settlement queue &amp; gateway fault injection</p>
            </div>
            <span class="badge ${q.worker_running ? "badge-success" : "badge-danger"}">${q.worker_running ? "Worker Running" : "Stopped"}</span>
          </div>
          <div class="grid grid-3" style="gap:10px;margin-bottom:14px;">
            <div style="padding:10px;background:#f8fafc;border-radius:10px;border:1px solid var(--border);">
              <div class="text-muted">Queue Depth</div>
              <div style="font-size:18px;font-weight:800;">${q.queue_size || 0}</div>
            </div>
            <div style="padding:10px;background:#f8fafc;border-radius:10px;border:1px solid var(--border);">
              <div class="text-muted">Processed Jobs</div>
              <div style="font-size:18px;font-weight:800;">${q.processed_count || 0}</div>
            </div>
            <div style="padding:10px;background:#f8fafc;border-radius:10px;border:1px solid var(--border);">
              <div class="text-muted">Clearing Delay</div>
              <div style="font-size:18px;font-weight:800;">${q.payment_delay_seconds || 2.2}s</div>
            </div>
          </div>

          <div class="flex-gap" style="margin-bottom:14px;">
            <button id="admin-toggle-fail-btn" class="btn btn-sm ${q.simulate_gateway_failure ? "btn-danger" : "btn-outline"}">
              ${q.simulate_gateway_failure ? "Gateway Outage Mode: ON" : "Simulate Bank Gateway Failure: OFF"}
            </button>
            <select id="admin-delay-select" class="select" style="max-width:190px;">
              <option value="2.2" ${q.payment_delay_seconds == 2.2 ? "selected" : ""}>Clearing Delay: 2.2s (Demo)</option>
              <option value="4.0" ${q.payment_delay_seconds == 4.0 ? "selected" : ""}>Clearing Delay: 4.0s (Slow Bank)</option>
              <option value="0.5" ${q.payment_delay_seconds == 0.5 ? "selected" : ""}>Clearing Delay: 0.5s (Fast)</option>
            </select>
          </div>

          <div style="max-height:150px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:10px;background:#0f172a;color:#e2e8f0;font-size:12px;" class="mono">
            ${(q.recent_events || []).length ? q.recent_events.slice(0, 8).map((ev) => `<div style="margin-bottom:5px;">[${formatDateTime(ev.timestamp)}] ${escapeHtml(ev.message)}</div>`).join("") : "No worker events yet in this session."}
          </div>
        </div>
      </div>

      <!-- Failed Payments Recovery -->
      <div class="card mt-20">
        <div class="card-header">
          <div>
            <h3 class="card-title">Failed Payments &amp; Retry Queue</h3>
            <p class="card-subtitle">Vehicles already exited — recover failed settlements asynchronously</p>
          </div>
          <span class="badge badge-danger">${failed.length} Failed</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Transaction ID</th><th>FASTag</th><th>Amount</th><th>Source</th><th>Failure Reason</th><th>Retries</th><th>Action</th></tr>
            </thead>
            <tbody>
              ${
                failed.length
                  ? failed
                      .map(
                        (f) => `
                      <tr>
                        <td class="mono">${escapeHtml(f.transaction_id)}</td>
                        <td>${escapeHtml(f.fastag_id)}</td>
                        <td style="font-weight:700;">₹${f.amount.toFixed(2)}</td>
                        <td>${escapeHtml(f.payment_source)}</td>
                        <td style="color:var(--red-600);">${escapeHtml(f.failure_reason)}</td>
                        <td>${f.retry_count}</td>
                        <td><button class="btn btn-sm btn-primary admin-retry-btn" data-id="${escapeHtml(f.transaction_id)}">Retry Payment</button></td>
                      </tr>
                    `
                      )
                      .join("")
                  : `<tr><td colspan="7" class="text-muted">No failed payments pending recovery.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- Manage FASTag IDs -->
      <div class="card mt-20">
        <div class="card-header">
          <div>
            <h3 class="card-title">Manage FASTag IDs</h3>
            <p class="card-subtitle">Register new vehicles or toggle FASTag active state</p>
          </div>
        </div>
        <form id="admin-add-fastag-form" class="form-row" style="margin-bottom:16px;grid-template-columns:1fr 1fr 1fr 1fr auto;align-items:end;">
          <div class="field"><label>FASTag ID</label><input id="new-ft-id" class="input mono" placeholder="FASTAG-TN09-1122" required /></div>
          <div class="field"><label>Vehicle No.</label><input id="new-ft-num" class="input" placeholder="TN-09-ZZ-1122" required /></div>
          <div class="field"><label>Type</label><input id="new-ft-type" class="input" value="Car / Jeep / Van" required /></div>
          <div class="field"><label>Owner</label><input id="new-ft-owner" class="input" value="Aarav Sharma" required /></div>
          <button type="submit" class="btn btn-primary">Register FASTag</button>
        </form>

        <div class="table-wrap">
          <table>
            <thead><tr><th>FASTag ID</th><th>Vehicle No.</th><th>Type</th><th>Owner</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${fastags
                .map(
                  (v) => `
                <tr>
                  <td class="mono">${escapeHtml(v.fastag_id)}</td>
                  <td>${escapeHtml(v.vehicle_number)}</td>
                  <td>${escapeHtml(v.vehicle_type)}</td>
                  <td>${escapeHtml(v.owner_name)}</td>
                  <td>${statusBadge(v.status)}</td>
                  <td><button class="btn btn-sm btn-outline toggle-ft-btn" data-id="${escapeHtml(v.fastag_id)}">${v.is_active ? "Deactivate" : "Activate"}</button></td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function bindAdminEvents() {
    const rev = state.admin?.plaza_revenue || {};
    const items = Object.entries(rev).map(([label, value]) => ({ label, value }));
    window.SmartTollCharts.renderBarChart("admin-plaza-chart", items);

    document.getElementById("admin-toggle-fail-btn")?.addEventListener("click", async () => {
      const next = !state.admin.queue_status.simulate_gateway_failure;
      await window.SmartTollAPI.setQueueConfig({ simulate_gateway_failure: next });
      showToast("Gateway Mode Updated", next ? "Bank gateway failure simulation enabled." : "Gateway restored to healthy mode.", next ? "warning" : "success");
      await refreshAll();
    });

    document.getElementById("admin-delay-select")?.addEventListener("change", async (e) => {
      await window.SmartTollAPI.setQueueConfig({ payment_delay_seconds: Number(e.target.value) });
      showToast("Worker Latency Updated", `Background processing delay set to ${e.target.value}s.`, "info");
      await refreshAll();
    });

    document.querySelectorAll(".admin-retry-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await window.SmartTollAPI.setQueueConfig({ simulate_gateway_failure: false });
        const { ok, data } = await window.SmartTollAPI.retryTransaction(btn.dataset.id);
        showToast(ok ? "Retry Queued" : "Retry Error", data.message || data.error, ok ? "info" : "error");
        setTimeout(() => refreshAll(), 2400);
        await refreshAll();
      });
    });

    document.getElementById("admin-add-fastag-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { ok, data } = await window.SmartTollAPI.createFastag({
        fastag_id: document.getElementById("new-ft-id").value.trim(),
        vehicle_number: document.getElementById("new-ft-num").value.trim(),
        vehicle_type: document.getElementById("new-ft-type").value.trim(),
        owner_name: document.getElementById("new-ft-owner").value.trim(),
      });
      if (!ok) {
        showToast("Registration Error", data.error || "Failed", "error");
        return;
      }
      showToast("FASTag Registered", `${data.fastag.fastag_id} is now active.`, "success");
      await refreshAll();
    });

    document.querySelectorAll(".toggle-ft-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await window.SmartTollAPI.toggleFastag(btn.dataset.id);
        await refreshAll();
      });
    });
  }

  /* =========================================================
     VIEW 7: SYSTEM ARCHITECTURE & 10-SCENARIO SUITE
     ========================================================= */
  function renderArchitecture() {
    const steps = [
      ["1. FASTag Scanner", "Reads RFID tag from approaching vehicle windshield."],
      ["2. FASTag Verification", "Validates tag registration and active status."],
      ["3. Denylist & Cache Check", "Checks live denylist or local edge cache when offline."],
      ["4. Toll Barrier Opens", "Barrier opens immediately — zero wait for bank confirmation."],
      ["5. Transaction Created", "Generates unique idempotency transaction ID."],
      ["6. Message Queue", "Pushes payment job into asynchronous background queue."],
      ["7. Background Processor", "Worker picks up queued transaction asynchronously."],
      ["8. Bank / UPI / Wallet", "Settles toll amount from selected payment rail."],
      ["9. Payment Confirmation", "Updates transaction ledger to Successful or Failed."],
      ["10. SMS / Notification", "Sends instant SMS/Push alert to commuter."],
    ];

    const concepts = [
      {
        title: "1. Asynchronous Processing",
        desc: "Vehicle verification and barrier operation complete in milliseconds using local validation, while payment settlement happens asynchronously in the background. Vehicles never queue at toll booths waiting for bank gateways.",
      },
      {
        title: "2. Idempotency",
        desc: "Every toll crossing carries a unique Transaction ID. If an RFID scanner or network retry submits the same request twice, the backend detects the existing key and returns 'Duplicate Transaction Detected – Payment Already Processed.' without double-charging.",
      },
      {
        title: "3. Denylist",
        desc: "Suspicious, stolen, or suspended FASTag IDs are stored in the Denylist. If a scanned tag matches the denylist, the barrier remains closed and no payment job is queued.",
      },
      {
        title: "4. Caching (Offline Resilience)",
        desc: "Each toll plaza keeps a local denylist cache refreshed automatically every 10 minutes. During internet outages, the plaza verifies tags against the local cache and surfaces a staleness warning if the cache exceeds its TTL.",
      },
      {
        title: "5. Message Queue",
        desc: "Decouples high-throughput vehicle crossings from slower NPCI/UPI/Bank settlement APIs. Failed payments remain safely tracked for retry without losing crossing records.",
      },
    ];

    return `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Logical System Architecture Flow</h3>
            <p class="card-subtitle">End-to-end pipeline from RFID gantry scan to asynchronous SMS confirmation</p>
          </div>
          <span class="badge badge-info">Decoupled Event-Driven Pipeline</span>
        </div>
        <div class="arch-flow">
          ${steps
            .map(
              ([title, desc], idx) => `
            <div class="arch-node ${idx >= 5 ? "async-node" : ""}">
              <div class="arch-num">Step ${idx + 1} ${idx >= 5 ? "• Async" : "• Real-time"}</div>
              <div class="arch-title">${title.replace(/^\d+\.\s*/, "")}</div>
              <div class="arch-desc">${desc}</div>
            </div>
          `
            )
            .join("")}
        </div>
      </div>

      <div class="grid grid-3 mt-20">
        ${concepts
          .map(
            (c) => `
          <div class="card">
            <h3 class="card-title" style="color:var(--blue-600);margin-bottom:8px;">${c.title}</h3>
            <p style="margin:0;font-size:13px;line-height:1.55;color:var(--text-700);">${c.desc}</p>
          </div>
        `
          )
          .join("")}
      </div>

      <div class="card mt-20">
        <div class="card-header">
          <div>
            <h3 class="card-title">Interactive 10-Scenario Live Verification Suite</h3>
            <p class="card-subtitle">Execute all 10 required system scenarios against the live backend API &amp; database</p>
          </div>
          <button id="run-all-scenarios-btn" class="btn btn-primary">Run All 10 Live Scenarios</button>
        </div>
        <div id="scenario-results-box">
          ${
            state.scenarioResults
              ? renderScenarioResultsTable(state.scenarioResults)
              : `<div class="notice notice-info">Click <strong>Run All 10 Live Scenarios</strong> to verify async crossing, idempotency, denylist blocking, offline cache, stale cache warning, insufficient wallet balance, gateway failure &amp; retry, UPI &amp; Wallet payments.</div>`
          }
        </div>
      </div>
    `;
  }

  function renderScenarioResultsTable(results) {
    return `
      <div class="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Scenario</th><th>Result</th><th>Observed Output</th></tr></thead>
          <tbody>
            ${results
              .map(
                (r, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td style="font-weight:600;">${escapeHtml(r.name)}</td>
                <td><span class="badge ${r.passed ? "badge-success" : "badge-danger"}">${r.passed ? "PASSED" : "FAILED"}</span></td>
                <td>${escapeHtml(r.detail)}</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  function bindArchitectureEvents() {
    document.getElementById("run-all-scenarios-btn")?.addEventListener("click", runLiveTenScenarios);
  }

  async function waitForFinalTxn(txnId) {
    for (let i = 0; i < 30; i++) {
      const { data } = await window.SmartTollAPI.getTransaction(txnId);
      const s = data.transaction?.status;
      if (s === "Payment Successful" || s === "Payment Failed") return data.transaction;
      await new Promise((r) => setTimeout(r, 300));
    }
    return null;
  }

  async function runLiveTenScenarios() {
    const btn = document.getElementById("run-all-scenarios-btn");
    const box = document.getElementById("scenario-results-box");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Running 10 Scenarios...";
    }
    box.innerHTML = `<div class="notice notice-info">Executing live end-to-end checks... please wait ~8 seconds.</div>`;

    const results = [];
    const api = window.SmartTollAPI;
    await api.setQueueConfig({ payment_delay_seconds: 0.6, simulate_gateway_failure: false });
    await api.setConnectivity(true);
    await api.refreshCache();
    await api.setWalletBalanceDemo(1500);

    // 1 & 2: Successful FASTag scan + vehicle crosses before payment confirmation
    const r1 = await api.simulateEntry({ fastag_id: "FASTAG-MH12-8841", payment_source: "Wallet", amount: 100 });
    const immediateStatus = r1.data.transaction?.status;
    const settled1 = await waitForFinalTxn(r1.data.transaction.transaction_id);
    results.push({
      name: "Successful FASTag scanning & payment",
      passed: r1.data.barrier_open && settled1?.status === "Payment Successful",
      detail: `Barrier opened; ${settled1?.transaction_id} settled (${settled1?.status}).`,
    });
    results.push({
      name: "Vehicle crossing before payment confirmation",
      passed: r1.data.barrier_open && immediateStatus !== "Payment Successful",
      detail: `Barrier opened while status was '${immediateStatus}'; settled ${settled1?.async_clearing_ms} ms later.`,
    });

    // 3: Duplicate transaction request
    const rDup = await api.simulateEntry({
      transaction_id: r1.data.transaction.transaction_id,
      fastag_id: "FASTAG-MH12-8841",
      payment_source: "Wallet",
      amount: 100,
    });
    results.push({
      name: "Duplicate transaction request (Idempotency)",
      passed: Boolean(rDup.data.duplicate) && rDup.data.message.includes("Duplicate Transaction Detected"),
      detail: rDup.data.message,
    });

    // 4: Denylist blocked
    const rDeny = await api.simulateEntry({ fastag_id: "FASTAG-KA01-9904", payment_source: "Wallet", amount: 100 });
    results.push({
      name: "FASTag present in denylist",
      passed: rDeny.data.barrier_open === false && rDeny.data.denylisted === true,
      detail: rDeny.data.message,
    });

    // 5: Insufficient wallet balance
    await api.setWalletBalanceDemo(25);
    const rLow = await api.simulateEntry({ fastag_id: "FASTAG-MH12-8841", payment_source: "Wallet", amount: 150 });
    const settledLow = await waitForFinalTxn(rLow.data.transaction.transaction_id);
    results.push({
      name: "Insufficient wallet balance",
      passed: settledLow?.status === "Payment Failed" && settledLow.failure_reason.includes("Insufficient"),
      detail: settledLow?.failure_reason || "Failed as expected",
    });
    await api.setWalletBalanceDemo(1500);

    // 6: Payment failure and retry
    const rFail = await api.simulateEntry({ fastag_id: "FASTAG-MH12-8841", payment_source: "Bank", amount: 120, force_fail: true });
    const settledFail = await waitForFinalTxn(rFail.data.transaction.transaction_id);
    const rRetry = await api.retryTransaction(rFail.data.transaction.transaction_id);
    const settledRetry = await waitForFinalTxn(rFail.data.transaction.transaction_id);
    results.push({
      name: "Payment failure and retry",
      passed: settledFail?.status === "Payment Failed" && rRetry.ok && settledRetry?.status === "Payment Successful",
      detail: `Initial failed -> Retry #${settledRetry?.retry_count} succeeded.`,
    });

    // 7: Internet connection unavailable
    await api.setConnectivity(false);
    const rOffline = await api.simulateEntry({ fastag_id: "FASTAG-MH14-3392", payment_source: "Wallet", amount: 90 });
    const settledOff = await waitForFinalTxn(rOffline.data.transaction.transaction_id);
    results.push({
      name: "Internet connection unavailable (Offline cache)",
      passed: rOffline.data.offline_mode_used === true && rOffline.data.barrier_open === true && settledOff?.status === "Payment Successful",
      detail: `Verified via '${rOffline.data.verification_source}'.`,
    });

    // 8: Outdated local cache
    await api.simulateOutdatedCache(18);
    const rStale = await api.simulateEntry({ fastag_id: "FASTAG-MH12-8841", payment_source: "UPI", amount: 80 });
    await waitForFinalTxn(rStale.data.transaction.transaction_id);
    results.push({
      name: "Outdated local cache warning",
      passed: Boolean(rStale.data.cache_warning) && rStale.data.cache_warning.includes("outdated"),
      detail: rStale.data.cache_warning,
    });

    // Restore online & fresh cache & demo delay
    await api.setConnectivity(true);
    await api.refreshCache();

    // 9: Successful UPI-like payment simulation
    const rUpi = await api.simulateEntry({ fastag_id: "FASTAG-MH12-8841", payment_source: "UPI", amount: 110 });
    const settledUpi = await waitForFinalTxn(rUpi.data.transaction.transaction_id);
    results.push({
      name: "Successful UPI-like payment simulation",
      passed: settledUpi?.status === "Payment Successful" && settledUpi.payment_source === "UPI",
      detail: `${settledUpi?.transaction_id} settled via UPI.`,
    });

    // 10: Successful wallet payment simulation
    const rWal = await api.simulateEntry({ fastag_id: "FASTAG-MH14-3392", payment_source: "Wallet", amount: 95 });
    const settledWal = await waitForFinalTxn(rWal.data.transaction.transaction_id);
    results.push({
      name: "Successful wallet payment simulation",
      passed: settledWal?.status === "Payment Successful" && settledWal.payment_source === "Wallet",
      detail: `${settledWal?.transaction_id} settled via Paytm Wallet.`,
    });

    await api.setQueueConfig({ payment_delay_seconds: 2.2 });
    state.scenarioResults = results;
    await refreshAll();
    const passedCount = results.filter((r) => r.passed).length;
    showToast("Scenario Suite Complete", `${passedCount}/10 scenarios passed.`, passedCount === 10 ? "success" : "warning");
  }

  /* =========================================================
     NAVIGATION & BOOTSTRAP
     ========================================================= */
  function navigateTo(view) {
    state.currentView = view;
    document.querySelectorAll(".nav-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.view === view);
    });
    document.getElementById("sidebar")?.classList.remove("open");
    document.getElementById("sidebar-backdrop")?.classList.remove("open");
    refreshAll();
  }

  function init() {
    window.SmartTollAppActions = { refreshAll, showToast, navigateTo };

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => navigateTo(btn.dataset.view));
    });

    document.getElementById("mobile-menu-btn")?.addEventListener("click", () => {
      document.getElementById("sidebar")?.classList.add("open");
      document.getElementById("sidebar-backdrop")?.classList.add("open");
    });

    document.getElementById("sidebar-backdrop")?.addEventListener("click", () => {
      document.getElementById("sidebar")?.classList.remove("open");
      document.getElementById("sidebar-backdrop")?.classList.remove("open");
    });

    document.getElementById("topbar-connectivity-toggle")?.addEventListener("click", async () => {
      const online = !(state.dashboard?.cache_status?.internet_online ?? true);
      await window.SmartTollAPI.setConnectivity(online);
      showToast("Connectivity Toggled", online ? "Internet Restored (Online)" : "Internet Offline (Using Edge Cache)", online ? "success" : "warning");
      await refreshAll();
    });

    document.getElementById("banner-sync-btn")?.addEventListener("click", async () => {
      const { ok, data } = await window.SmartTollAPI.refreshCache();
      showToast(ok ? "Cache Refreshed" : "Cannot Refresh", data.message, ok ? "success" : "error");
      await refreshAll();
    });

    refreshAll();
    // Periodic lightweight status sync for queue/cache indicators
    setInterval(async () => {
      try {
        const dashRes = await window.SmartTollAPI.getDashboard();
        state.dashboard = dashRes.data;
        updateGlobalChrome();
      } catch {
        // ignore background poll errors
      }
    }, 5000);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
