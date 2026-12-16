# Smart Toll Payment System — UPI, Paytm Wallet & FASTag Integration

A full-stack web application demonstrating how modern FASTag electronic toll collection processes payments **asynchronously** so vehicles pass through toll plazas immediately without waiting for bank or UPI settlement.

---

## Key Features

1. **User Dashboard** — Displays commuter profile, active FASTag ID, Paytm-like digital wallet balance, simulated bank balance, total transactions, total toll spend, interactive SVG charts, and SMS/push notification feed.
2. **Interactive Toll Plaza Simulator** — Animated highway lane, overhead RFID scanner beam, motorized toll barrier, entry/exit sensors, vehicle animation crossing *before* payment completes, and 1-click demo presets.
3. **Asynchronous Payment Queue** — Thread-safe in-memory message queue (`queue.Queue`) and background worker (`PaymentQueueWorker`) transitioning transactions through:
   - `Transaction Created` → `Added to Queue` → `Payment Processing` → `Payment Successful` / `Payment Failed`
4. **Idempotency Guard** — Every crossing uses a unique `transaction_id`. Resubmitting the same transaction ID is intercepted without duplicate deductions (`"Duplicate Transaction Detected – Payment Already Processed."`).
5. **Denylist Management** — Add, remove, and check FASTag IDs. Denylisted tags keep the barrier **CLOSED**.
6. **Offline Local Denylist Cache** — Simulated edge cache refreshed every **10 minutes** (configurable) with an Online/Offline toggle and outdated-cache warning banner.
7. **Wallet & UPI Management** — Add money from UPI or Bank, low-balance warning alerts, and complete credit/debit wallet ledger.
8. **Transaction History** — Search, filter by status/payment source, sort, retry failed payments, and test idempotency.
9. **Admin Control Center** — Total revenue & plaza analytics, FASTag registry management, queue depth & worker latency controls, gateway outage fault injection, and failed payment recovery.
10. **System Design & Live 10-Scenario Test Suite** — Interactive 10-step architecture diagram, detailed explanations of the 5 core distributed system concepts, and a 1-click live scenario runner.

---

## Project Structure

```text
toll/
├── app.py                  # Flask entry point, REST API routes & SPA serving
├── config.py               # Configuration (SQLite URI, 10-min cache TTL, worker delay)
├── requirements.txt        # Python dependencies
├── backend/
│   ├── __init__.py
│   ├── models.py           # SQLAlchemy ORM models
│   ├── database.py         # Database initialization & realistic demo data seeder
│   ├── cache_manager.py    # Local denylist cache, offline mode & 10-min auto-refresh
│   ├── queue_worker.py     # In-memory message queue & background payment processor
│   └── toll_service.py     # FASTag verification, idempotency, retry & wallet services
├── static/
│   ├── index.html          # Responsive SPA shell
│   ├── css/styles.css      # Navy/Blue/White fintech theme & plaza animations
│   └── js/
│       ├── api.js          # REST API client
│       ├── charts.js       # SVG donut & bar charts
│       ├── plaza.js        # Interactive toll plaza animation & pipeline tracker
│       └── app.js          # Dashboard, Wallet, Transactions, Denylist/Cache, Admin & Architecture views
└── tests/
    └── test_scenarios.py   # Automated unit/integration tests for all 10 scenarios
```

---

## Installation & Running Locally

### Prerequisites
- Python 3.10+

### 1. Install Dependencies
```bash
pip install -r requirements.txt
```

### 2. Run Automated Tests (All 10 Scenarios)
```bash
python -m unittest tests/test_scenarios.py -v
```

### 3. Start the Application
```bash
python app.py
```
Then open your browser at:
`http://127.0.0.1:5050`
