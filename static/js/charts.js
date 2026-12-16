window.SmartTollCharts = (() => {
  function renderBarChart(containerId, items, options = {}) {
    const el = document.getElementById(containerId);
    if (!el) return;

    if (!items || items.length === 0) {
      el.innerHTML = `<div class="text-muted" style="padding:24px 0;text-align:center;">No chart data available yet.</div>`;
      return;
    }

    const maxVal = Math.max(...items.map((i) => i.value), 1);
    const barColor = options.color || "#2563eb";

    el.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${items
          .map((item) => {
            const pct = Math.max(4, Math.round((item.value / maxVal) * 100));
            return `
              <div>
                <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px;">
                  <span style="font-weight:600;color:#1e293b;">${item.label}</span>
                  <span style="font-weight:700;color:#0f172a;">${options.prefix || "₹"}${Number(item.value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div style="height:10px;background:#e2e8f0;border-radius:999px;overflow:hidden;">
                  <div style="width:${pct}%;height:100%;background:${item.color || barColor};border-radius:999px;transition:width 0.35s ease;"></div>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function renderSourceDonut(containerId, sourceTotals, sourceCounts) {
    const el = document.getElementById(containerId);
    if (!el) return;

    const entries = [
      { key: "Wallet", label: "Paytm Wallet", color: "#2563eb", val: sourceTotals.Wallet || 0, count: sourceCounts.Wallet || 0 },
      { key: "UPI", label: "UPI Auto-Pay", color: "#0ea5e9", val: sourceTotals.UPI || 0, count: sourceCounts.UPI || 0 },
      { key: "Bank", label: "Bank Account", color: "#0b1936", val: sourceTotals.Bank || 0, count: sourceCounts.Bank || 0 },
    ];
    const total = entries.reduce((acc, e) => acc + e.val, 0);

    const radius = 52;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const circles = total > 0
      ? entries
          .map((e) => {
            const len = (e.val / total) * circumference;
            const seg = `<circle cx="70" cy="70" r="${radius}" fill="transparent" stroke="${e.color}" stroke-width="18" stroke-dasharray="${len} ${circumference}" stroke-dashoffset="${-offset}" />`;
            offset += len;
            return seg;
          })
          .join("")
      : `<circle cx="70" cy="70" r="${radius}" fill="transparent" stroke="#e2e8f0" stroke-width="18" />`;

    el.innerHTML = `
      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">
        <svg width="140" height="140" viewBox="0 0 140 140" style="transform:rotate(-90deg);flex-shrink:0;">
          <circle cx="70" cy="70" r="${radius}" fill="transparent" stroke="#f1f5f9" stroke-width="18" />
          ${circles}
          <text x="70" y="74" text-anchor="middle" transform="rotate(90 70 70)" style="font-size:13px;font-weight:800;fill:#0f172a;">
            ₹${Math.round(total).toLocaleString("en-IN")}
          </text>
        </svg>
        <div style="flex:1;min-width:160px;display:flex;flex-direction:column;gap:10px;">
          ${entries
            .map(
              (e) => `
              <div style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;">
                <span style="display:flex;align-items:center;gap:7px;font-weight:600;color:#334155;">
                  <span style="width:10px;height:10px;border-radius:3px;background:${e.color};display:inline-block;"></span>
                  ${e.label} (${e.count})
                </span>
                <span style="font-weight:700;color:#0f172a;">₹${e.val.toFixed(2)}</span>
              </div>
            `
            )
            .join("")}
        </div>
      </div>
    `;
  }

  return { renderBarChart, renderSourceDonut };
})();
