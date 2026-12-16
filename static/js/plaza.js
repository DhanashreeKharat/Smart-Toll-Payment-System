window.SmartTollPlaza = (() => {
  let activePollTimer = null;
  let lastTxnId = null;
  let lastPayload = null;

  function render(state) {
    const vehicles = state.dashboard?.vehicles || [];
    const activeFastag = state.dashboard?.user?.active_fastag_id || (vehicles[0]?.fastag_id ?? "FASTAG-MH12-8841");
    const cache = state.dashboard?.cache_status || {};
    const queue = state.dashboard?.queue_status || {};

    return `
      <div class="card mb-12" style="margin-bottom:18px;">
        <div class="flex-between">
          <div>
            <h2 class="card-title">Quick Presentation Scenarios (1-Click Demo)</h2>
            <p class="card-subtitle">Launch any end-to-end scenario directly in the toll plaza simulator</p>
          </div>
          <span class="badge badge-info">Queue Worker: ${queue.worker_running ? "Online" : "Stopped"} • Delay: ${queue.payment_delay_seconds || 2.2}s</span>
        </div>
        <div class="scenario-pills mt-16">
          <button class="scenario-btn" data-preset="wallet_ok">1. Wallet Crossing (Async)</button>
          <button class="scenario-btn" data-preset="upi_ok">2. UPI Auto-Pay Crossing</button>
          <button class="scenario-btn" data-preset="denylisted">3. Blocked FASTag (Denylist)</button>
          <button class="scenario-btn" data-preset="duplicate">4. Duplicate Txn (Idempotency)</button>
          <button class="scenario-btn" data-preset="offline_fresh">5. Offline Mode (Local Cache)</button>
          <button class="scenario-btn" data-preset="offline_stale">6. Offline + Outdated Cache</button>
          <button class="scenario-btn" data-preset="insufficient_wallet">7. Insufficient Wallet Balance</button>
          <button class="scenario-btn" data-preset="gateway_fail">8. Payment Failure &amp; Retry</button>
        </div>
      </div>

      <!-- Visual Interactive Toll Plaza Stage -->
      <div class="plaza-stage">
        <div class="plaza-sky-hud">
          <div class="plaza-sign">
            <strong id="stage-plaza-name">Khalapur Toll Plaza</strong> •
            <span id="stage-lane-name">Lane 03 (FASTag)</span> •
            Charge: <strong id="stage-charge">₹145.00</strong>
          </div>
          <div class="plaza-indicators">
            <div id="entry-indicator" class="signal-pill">Entry Sensor: Standby</div>
            <div id="barrier-indicator" class="signal-pill closed">Barrier: CLOSED</div>
            <div id="exit-indicator" class="signal-pill">Exit Loop: Clear</div>
          </div>
        </div>

        <div class="plaza-scene">
          <!-- Overhead RFID Gantry -->
          <div class="rfid-gantry">
            <div class="rfid-box">RFID SCANNER</div>
            <div id="rfid-beam" class="rfid-beam"></div>
          </div>

          <!-- Toll Booth & Barrier -->
          <div class="toll-booth">
            <div id="booth-light" class="booth-light"></div>
            <div class="booth-window"></div>
          </div>
          <div class="barrier-arm-pivot">
            <div id="barrier-arm" class="barrier-arm"></div>
          </div>

          <!-- Highway Road -->
          <div class="road-surface">
            <div class="road-dashes"></div>
          </div>

          <!-- Animated Vehicle SVG -->
          <div id="vehicle-sprite" class="vehicle-sprite">
            <div id="vehicle-tag-badge" class="vehicle-tag-badge">${activeFastag}</div>
            <svg viewBox="0 0 140 58" width="128" height="54" aria-hidden="true">
              <rect x="10" y="24" width="118" height="22" rx="8" fill="#38bdf8"/>
              <path d="M32 24 L48 9 L92 9 L110 24 Z" fill="#0284c7"/>
              <path d="M38 22 L50 12 L68 12 L68 22 Z" fill="#e0f2fe"/>
              <path d="M73 12 L90 12 L103 22 L73 22 Z" fill="#e0f2fe"/>
              <circle cx="34" cy="47" r="9" fill="#0f172a" stroke="#cbd5e1" stroke-width="3"/>
              <circle cx="104" cy="47" r="9" fill="#0f172a" stroke="#cbd5e1" stroke-width="3"/>
              <rect x="121" y="29" width="6" height="6" rx="2" fill="#fde047"/>
              <rect x="11" y="29" width="5" height="6" rx="2" fill="#ef4444"/>
            </svg>
          </div>
        </div>

        <div id="stage-live-banner" style="margin-top:10px;padding:10px 14px;border-radius:10px;background:rgba(15,23,42,0.82);border:1px solid rgba(148,163,184,0.28);font-size:13px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <span id="stage-status-msg">Ready. Click <strong>Simulate Vehicle Entry</strong> to test asynchronous toll clearing.</span>
          <span id="stage-async-badge" class="badge badge-info">Async Mode: Barrier First, Payment Later</span>
        </div>
      </div>

      <!-- Controls + Live Pipeline -->
      <div class="grid grid-2-1 mt-20">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Vehicle &amp; Toll Plaza Controls</h3>
              <p class="card-subtitle">Configure vehicle FASTag, plaza lane, payment source &amp; idempotency key</p>
            </div>
            <span class="badge ${cache.internet_online ? "badge-success" : "badge-danger"}">
              ${cache.internet_online ? "Online (Live DB)" : "Offline (Local Cache)"}
            </span>
          </div>

          <form id="plaza-sim-form" class="form-grid">
            <div class="form-row">
              <div class="field">
                <label for="sim-fastag">Select Vehicle / FASTag ID</label>
                <select id="sim-fastag" class="select">
                  ${vehicles
                    .map(
                      (v) =>
                        `<option value="${v.fastag_id}" ${v.fastag_id === activeFastag ? "selected" : ""}>
                          ${v.fastag_id} — ${v.vehicle_number} (${v.status})
                        </option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="field">
                <label for="sim-source">Payment Source</label>
                <select id="sim-source" class="select">
                  <option value="Wallet">Paytm Digital Wallet</option>
                  <option value="UPI">UPI Auto-Pay (${state.dashboard?.user?.upi_id || "upi"})</option>
                  <option value="Bank">Linked Bank Account (${state.dashboard?.user?.bank_name || "Bank"})</option>
                </select>
              </div>
            </div>

            <div class="form-row">
              <div class="field">
                <label for="sim-plaza">Toll Plaza Name</label>
                <select id="sim-plaza" class="select">
                  <option value="Khalapur Toll Plaza">Khalapur Toll Plaza (Mumbai-Pune)</option>
                  <option value="Talegaon Toll Plaza">Talegaon Toll Plaza</option>
                  <option value="Khed Shivapur Plaza">Khed Shivapur Plaza</option>
                  <option value="Vashi Creek Bridge Plaza">Vashi Creek Bridge Plaza</option>
                  <option value="Kherki Daula Plaza">Kherki Daula Plaza (NH-48)</option>
                </select>
              </div>
              <div class="field">
                <label for="sim-lane">Lane &amp; Toll Charge (₹)</label>
                <div style="display:flex;gap:8px;">
                  <select id="sim-lane" class="select">
                    <option value="Lane 01">Lane 01</option>
                    <option value="Lane 02">Lane 02</option>
                    <option value="Lane 03" selected>Lane 03</option>
                    <option value="Lane 04">Lane 04</option>
                  </select>
                  <input id="sim-amount" class="input" type="number" min="10" step="5" value="145" style="max-width:110px;" />
                </div>
              </div>
            </div>

            <div class="form-row">
              <div class="field">
                <label for="sim-txn-id">Idempotency Transaction ID (Optional)</label>
                <input id="sim-txn-id" class="input mono" type="text" placeholder="Auto-generated unique ID per crossing" />
              </div>
              <div class="field" style="display:flex;align-items:flex-end;gap:8px;">
                <label style="display:flex;align-items:center;gap:8px;margin-bottom:10px;cursor:pointer;">
                  <input id="sim-force-fail" type="checkbox" />
                  <span>Simulate Gateway Failure</span>
                </label>
              </div>
            </div>

            <div class="flex-gap">
              <button type="submit" id="simulate-entry-btn" class="btn btn-primary">
                Simulate Vehicle Entry
              </button>
              <button type="button" id="duplicate-test-btn" class="btn btn-outline" ${lastTxnId ? "" : "disabled"}>
                Re-submit Last Txn ID (Idempotency)
              </button>
              <button type="button" id="reset-stage-btn" class="btn btn-outline">
                Reset Lane
              </button>
            </div>
          </form>
        </div>

        <!-- Live Transaction Pipeline -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Live Crossing &amp; Queue Status</h3>
              <p class="card-subtitle">Watch vehicle pass before payment completes</p>
            </div>
            <span id="live-txn-pill" class="badge badge-neutral">Idle</span>
          </div>

          <div id="live-txn-details" class="notice notice-info" style="margin-bottom:12px;">
            <div>
              <strong>No active crossing yet.</strong><br/>
              Trigger <em>Simulate Vehicle Entry</em> to inspect real-time async processing.
            </div>
          </div>

          <div id="live-pipeline-steps" class="pipeline-steps">
            <div class="pipe-step"><div class="pipe-step-title">1. FASTag Scanner</div><div class="pipe-step-detail">Waiting for vehicle</div></div>
            <div class="pipe-step"><div class="pipe-step-title">2. Denylist &amp; Cache</div><div class="pipe-step-detail">Online/Offline check</div></div>
            <div class="pipe-step"><div class="pipe-step-title">3. Barrier Opens</div><div class="pipe-step-detail">Zero wait for bank</div></div>
            <div class="pipe-step"><div class="pipe-step-title">4. Queue &amp; Pay</div><div class="pipe-step-detail">Background worker</div></div>
          </div>

          <div id="plaza-retry-area" class="mt-16"></div>
        </div>
      </div>
    `;
  }

  function bindEvents(appActions) {
    const fastagSelect = document.getElementById("sim-fastag");
    const plazaSelect = document.getElementById("sim-plaza");
    const laneSelect = document.getElementById("sim-lane");
    const amountInput = document.getElementById("sim-amount");

    const syncStageLabels = () => {
      const badge = document.getElementById("vehicle-tag-badge");
      if (badge && fastagSelect) badge.textContent = fastagSelect.value;
      const pn = document.getElementById("stage-plaza-name");
      if (pn && plazaSelect) pn.textContent = plazaSelect.value;
      const ln = document.getElementById("stage-lane-name");
      if (ln && laneSelect) ln.textContent = `${laneSelect.value} (FASTag)`;
      const ch = document.getElementById("stage-charge");
      if (ch && amountInput) ch.textContent = `₹${Number(amountInput.value || 0).toFixed(2)}`;
    };

    fastagSelect?.addEventListener("change", syncStageLabels);
    plazaSelect?.addEventListener("change", syncStageLabels);
    laneSelect?.addEventListener("change", syncStageLabels);
    amountInput?.addEventListener("input", syncStageLabels);

    document.getElementById("reset-stage-btn")?.addEventListener("click", resetVisualStage);

    document.getElementById("plaza-sim-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await runEntrySimulation(
        {
          fastag_id: fastagSelect.value,
          payment_source: document.getElementById("sim-source").value,
          plaza_name: plazaSelect.value,
          lane_number: laneSelect.value,
          amount: Number(amountInput.value || 145),
          transaction_id: document.getElementById("sim-txn-id").value.trim() || undefined,
          force_fail: document.getElementById("sim-force-fail").checked,
        },
        appActions
      );
    });

    document.getElementById("duplicate-test-btn")?.addEventListener("click", async () => {
      if (!lastTxnId || !lastPayload) return;
      await runEntrySimulation({ ...lastPayload, transaction_id: lastTxnId }, appActions);
    });

    document.querySelectorAll(".scenario-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const preset = btn.dataset.preset;
        await runPreset(preset, appActions);
      });
    });
  }

  function resetVisualStage() {
    if (activePollTimer) {
      clearInterval(activePollTimer);
      activePollTimer = null;
    }
    const car = document.getElementById("vehicle-sprite");
    const beam = document.getElementById("rfid-beam");
    const arm = document.getElementById("barrier-arm");
    const light = document.getElementById("booth-light");
    const entryInd = document.getElementById("entry-indicator");
    const barInd = document.getElementById("barrier-indicator");
    const exitInd = document.getElementById("exit-indicator");
    if (!car) return;

    car.className = "vehicle-sprite";
    beam.classList.remove("active");
    arm.classList.remove("open");
    light.classList.remove("green");
    entryInd.className = "signal-pill";
    entryInd.textContent = "Entry Sensor: Standby";
    barInd.className = "signal-pill closed";
    barInd.textContent = "Barrier: CLOSED";
    exitInd.className = "signal-pill";
    exitInd.textContent = "Exit Loop: Clear";
  }

  async function runEntrySimulation(payload, appActions) {
    resetVisualStage();
    const car = document.getElementById("vehicle-sprite");
    const beam = document.getElementById("rfid-beam");
    const arm = document.getElementById("barrier-arm");
    const light = document.getElementById("booth-light");
    const entryInd = document.getElementById("entry-indicator");
    const barInd = document.getElementById("barrier-indicator");
    const exitInd = document.getElementById("exit-indicator");
    const statusMsg = document.getElementById("stage-status-msg");
    const badge = document.getElementById("vehicle-tag-badge");

    if (badge) badge.textContent = payload.fastag_id;
    if (entryInd) {
      entryInd.className = "signal-pill scanning";
      entryInd.textContent = "Entry Sensor: Vehicle Approaching";
    }
    if (statusMsg) statusMsg.textContent = `Vehicle ${payload.fastag_id} approaching toll plaza — scanning RFID...`;

    // Animate vehicle to RFID scanner
    car?.classList.add("at-scanner");
    beam?.classList.add("active");
    await new Promise((r) => setTimeout(r, 650));

    const { data } = await window.SmartTollAPI.simulateEntry(payload);
    beam?.classList.remove("active");

    if (data.duplicate) {
      car?.classList.remove("at-scanner");
      car?.classList.add("blocked");
      if (barInd) {
        barInd.className = "signal-pill closed";
        barInd.textContent = "Idempotency Guard: BLOCKED";
      }
      if (statusMsg) statusMsg.innerHTML = `<strong>${data.message}</strong>`;
      renderLiveDetails(data, "Duplicate");
      appActions.showToast("Idempotency Triggered", data.message, "warning");
      return;
    }

    if (!data.barrier_open) {
      car?.classList.remove("at-scanner");
      car?.classList.add("blocked");
      if (barInd) {
        barInd.className = "signal-pill closed";
        barInd.textContent = "Barrier: REMAINS CLOSED";
      }
      if (statusMsg) statusMsg.innerHTML = `<span style="color:#fca5a5;">${data.message}</span>`;
      renderLiveDetails(data, "Blocked");
      appActions.showToast("Barrier Closed", data.message, "error");
      await appActions.refreshAll(false);
      return;
    }

    // Barrier opens immediately while payment is still in queue!
    lastTxnId = data.transaction.transaction_id;
    lastPayload = payload;
    const dupBtn = document.getElementById("duplicate-test-btn");
    if (dupBtn) dupBtn.disabled = false;

    arm?.classList.add("open");
    light?.classList.add("green");
    if (barInd) {
      barInd.className = "signal-pill open";
      barInd.textContent = "Barrier: OPEN (Pre-Payment)";
    }
    if (statusMsg) {
      statusMsg.innerHTML = `✅ <strong>Barrier Opened!</strong> Vehicle crossing now while <code>${lastTxnId}</code> processes in background queue...`;
    }

    setTimeout(() => {
      car?.classList.remove("at-scanner");
      car?.classList.add("crossed");
      if (exitInd) {
        exitInd.className = "signal-pill open";
        exitInd.textContent = "Exit Loop: Vehicle Passed!";
      }
    }, 280);

    setTimeout(() => {
      arm?.classList.remove("open");
      light?.classList.remove("green");
    }, 2000);

    renderLiveDetails(data, data.transaction.status);
    if (data.cache_warning) {
      appActions.showToast("Offline Cache Warning", data.cache_warning, "warning");
    }

    startPollingTransaction(lastTxnId, appActions);
  }

  function startPollingTransaction(txnId, appActions) {
    if (activePollTimer) clearInterval(activePollTimer);
    activePollTimer = setInterval(async () => {
      try {
        const { data } = await window.SmartTollAPI.getTransaction(txnId);
        const txn = data.transaction;
        if (!txn) return;
        updateLivePipelineFromTxn(txn, data.notifications || []);

        if (txn.status === "Payment Successful" || txn.status === "Payment Failed") {
          clearInterval(activePollTimer);
          activePollTimer = null;
          const statusMsg = document.getElementById("stage-status-msg");
          if (statusMsg) {
            statusMsg.innerHTML =
              txn.status === "Payment Successful"
                ? `🎉 <strong>${txn.transaction_id} Settled!</strong> Vehicle already exited; payment completed in ${txn.async_clearing_ms || 0} ms.`
                : `❌ <strong>${txn.transaction_id} Failed:</strong> ${txn.failure_reason}`;
          }
          const latestNotif = data.notifications?.[0];
          if (latestNotif) {
            appActions.showToast(
              `SMS Simulator: ${latestNotif.title}`,
              latestNotif.message,
              txn.status === "Payment Successful" ? "success" : "error"
            );
          }
          await appActions.refreshAll(false);
        }
      } catch {
        // ignore transient poll error
      }
    }, 350);
  }

  function renderLiveDetails(entryRes, badgeStatus) {
    const pill = document.getElementById("live-txn-pill");
    const box = document.getElementById("live-txn-details");
    const stepsEl = document.getElementById("live-pipeline-steps");
    const retryArea = document.getElementById("plaza-retry-area");
    if (!box || !stepsEl) return;

    if (retryArea) retryArea.innerHTML = "";
    if (pill) {
      pill.textContent = badgeStatus;
      pill.className = `badge ${
        entryRes.duplicate || !entryRes.barrier_open ? "badge-danger" : "badge-info"
      }`;
    }

    if (entryRes.duplicate) {
      box.className = "notice notice-warning";
      box.innerHTML = `<div><strong>${entryRes.message}</strong><br/>Existing Transaction: <span class="mono">${entryRes.transaction.transaction_id}</span> (Status: ${entryRes.transaction.status}). No duplicate deduction occurred.</div>`;
    } else if (!entryRes.barrier_open) {
      box.className = "notice notice-danger";
      box.innerHTML = `<div><strong>${entryRes.message}</strong>${entryRes.cache_warning ? `<br/>${entryRes.cache_warning}` : ""}</div>`;
    } else {
      const txn = entryRes.transaction;
      box.className = entryRes.cache_warning ? "notice notice-warning" : "notice notice-info";
      box.innerHTML = `<div>
        <strong>Transaction:</strong> <span class="mono">${txn.transaction_id}</span> • <strong>₹${txn.amount.toFixed(2)}</strong> via ${txn.payment_source}<br/>
        <strong>Verification:</strong> ${entryRes.verification_source}${entryRes.cache_warning ? `<br/>⚠️ ${entryRes.cache_warning}` : ""}
      </div>`;
    }

    if (entryRes.steps) {
      stepsEl.innerHTML = entryRes.steps
        .map(
          (s) => `
          <div class="pipe-step ${s.status}">
            <div class="pipe-step-title">${s.step}</div>
            <div class="pipe-step-detail">${s.detail}</div>
          </div>
        `
        )
        .join("");
    }
  }

  function updateLivePipelineFromTxn(txn) {
    const pill = document.getElementById("live-txn-pill");
    const stepsEl = document.getElementById("live-pipeline-steps");
    const box = document.getElementById("live-txn-details");
    const retryArea = document.getElementById("plaza-retry-area");
    if (!stepsEl || !pill) return;

    const isSuccess = txn.status === "Payment Successful";
    const isFailed = txn.status === "Payment Failed";
    pill.textContent = txn.status;
    pill.className = `badge ${isSuccess ? "badge-success" : isFailed ? "badge-danger" : "badge-info"}`;

    if (box) {
      box.className = `notice ${isSuccess ? "notice-success" : isFailed ? "notice-danger" : "notice-info"}`;
      box.innerHTML = `<div>
        <strong>${txn.transaction_id}</strong> • ₹${txn.amount.toFixed(2)} via ${txn.payment_source} • <strong>${txn.status}</strong><br/>
        ${isSuccess ? `Vehicle cleared barrier BEFORE payment finished (Async clearing: <strong>${txn.async_clearing_ms || 0} ms</strong>).` : isFailed ? `Reason: ${txn.failure_reason}` : `Vehicle already passed barrier. Background queue processing payment...`}
      </div>`;
    }

    stepsEl.innerHTML = `
      <div class="pipe-step done">
        <div class="pipe-step-title">1. Barrier Opened</div>
        <div class="pipe-step-detail">Opened immediately at crossing</div>
      </div>
      <div class="pipe-step done">
        <div class="pipe-step-title">2. Added to Queue</div>
        <div class="pipe-step-detail">Job ${txn.transaction_id}</div>
      </div>
      <div class="pipe-step ${isSuccess || isFailed ? "done" : txn.status === "Payment Processing" ? "active" : ""}">
        <div class="pipe-step-title">3. Payment Processing</div>
        <div class="pipe-step-detail">${txn.payment_source} gateway settlement</div>
      </div>
      <div class="pipe-step ${isSuccess ? "done" : isFailed ? "failed" : ""}">
        <div class="pipe-step-title">4. ${isSuccess ? "Payment Successful" : isFailed ? "Payment Failed" : "Awaiting Result"}</div>
        <div class="pipe-step-detail">${isSuccess ? "Balance updated & SMS sent" : isFailed ? txn.failure_reason : "In progress..."}</div>
      </div>
    `;

    if (retryArea) {
      retryArea.innerHTML = isFailed
        ? `<button id="plaza-retry-btn" class="btn btn-primary btn-sm">Retry Failed Payment</button>`
        : "";
      document.getElementById("plaza-retry-btn")?.addEventListener("click", async () => {
        const { data } = await window.SmartTollAPI.retryTransaction(txn.transaction_id);
        if (data.transaction) {
          startPollingTransaction(txn.transaction_id, window.SmartTollAppActions);
        }
      });
    }
  }

  async function runPreset(preset, appActions) {
    const fastagSelect = document.getElementById("sim-fastag");
    const sourceSelect = document.getElementById("sim-source");
    const amountInput = document.getElementById("sim-amount");
    const txnInput = document.getElementById("sim-txn-id");
    const failCheck = document.getElementById("sim-force-fail");

    if (txnInput) txnInput.value = "";
    if (failCheck) failCheck.checked = false;

    if (preset === "wallet_ok") {
      await window.SmartTollAPI.setConnectivity(true);
      await window.SmartTollAPI.refreshCache();
      fastagSelect.value = "FASTAG-MH12-8841";
      sourceSelect.value = "Wallet";
      amountInput.value = 145;
    } else if (preset === "upi_ok") {
      await window.SmartTollAPI.setConnectivity(true);
      fastagSelect.value = "FASTAG-MH12-8841";
      sourceSelect.value = "UPI";
      amountInput.value = 115;
    } else if (preset === "denylisted") {
      await window.SmartTollAPI.setConnectivity(true);
      fastagSelect.value = "FASTAG-KA01-9904";
      sourceSelect.value = "Wallet";
      amountInput.value = 145;
    } else if (preset === "duplicate") {
      if (!lastTxnId) {
        await runEntrySimulation(
          {
            fastag_id: "FASTAG-MH12-8841",
            payment_source: "Wallet",
            plaza_name: "Khalapur Toll Plaza",
            lane_number: "Lane 03",
            amount: 95,
          },
          appActions
        );
        await new Promise((r) => setTimeout(r, 900));
      }
      await runEntrySimulation({ ...(lastPayload || { fastag_id: "FASTAG-MH12-8841", payment_source: "Wallet", plaza_name: "Khalapur Toll Plaza", lane_number: "Lane 03", amount: 95 }), transaction_id: lastTxnId }, appActions);
      return;
    } else if (preset === "offline_fresh") {
      await window.SmartTollAPI.setConnectivity(true);
      await window.SmartTollAPI.refreshCache();
      await window.SmartTollAPI.setConnectivity(false);
      fastagSelect.value = "FASTAG-MH14-3392";
      sourceSelect.value = "Wallet";
      amountInput.value = 120;
    } else if (preset === "offline_stale") {
      await window.SmartTollAPI.setConnectivity(false);
      await window.SmartTollAPI.simulateOutdatedCache(18);
      fastagSelect.value = "FASTAG-MH12-8841";
      sourceSelect.value = "UPI";
      amountInput.value = 130;
    } else if (preset === "insufficient_wallet") {
      await window.SmartTollAPI.setConnectivity(true);
      await window.SmartTollAPI.setWalletBalanceDemo(40);
      fastagSelect.value = "FASTAG-MH12-8841";
      sourceSelect.value = "Wallet";
      amountInput.value = 180;
    } else if (preset === "gateway_fail") {
      await window.SmartTollAPI.setConnectivity(true);
      fastagSelect.value = "FASTAG-MH12-8841";
      sourceSelect.value = "Bank";
      amountInput.value = 165;
      if (failCheck) failCheck.checked = true;
    }

    await appActions.refreshAll(false);
    document.getElementById("plaza-sim-form")?.dispatchEvent(new Event("submit", { cancelable: true }));
  }

  return { render, bindEvents };
})();
