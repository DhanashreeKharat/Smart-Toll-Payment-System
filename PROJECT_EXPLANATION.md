# Smart Toll Payment System — Complete Project Explanation

**Project Title:** Smart Toll Payment System – UPI-Like Payment System Integrated with Digital Wallet and FASTag  
**Workspace Location:** `c:\Users\Samsung\OneDrive\Desktop\toll`  
**Default Local URL:** `http://127.0.0.1:5050`

---

## 1. What This Project Solves

In traditional toll collection, if a toll gate waits for a bank or UPI server to confirm payment before opening the barrier, vehicles form long queues whenever bank APIs are slow or internet connectivity drops.

This application demonstrates how modern **FASTag** electronic toll plazas solve that problem using **asynchronous payment processing**:

1. The vehicle approaches the toll lane and the **RFID FASTag scanner** reads its tag.
2. The plaza verifies the tag is registered and checks the **Denylist** (from the live database when online, or the **local edge cache** when offline).
3. If valid and not blocked, the **toll barrier opens immediately**—**before** money is deducted from the wallet, UPI, or bank account.
4. A unique **Transaction ID** (idempotency key) is created and placed into an **in-memory message queue**.
5. A **background payment worker** processes the payment asynchronously, updates the balance, logs the transaction status, and triggers a simulated **SMS / Push notification**.

---

## 2. Technology Stack

| Layer | Technology Used | Purpose |
| :--- | :--- | :--- |
| **Backend Framework** | Python 3 + Flask (`app.py`) | REST API endpoints and serving the frontend SPA |
| **Database & ORM** | SQLite (`toll_system.db`) + Flask-SQLAlchemy | Persistent storage for users, vehicles, denylist, transactions, wallet ledger, and notifications |
| **Async Message Queue** | Python `queue.Queue` + `threading.Thread` | Decoupled background payment processing (`PaymentQueueWorker`) |
| **Edge Cache** | Thread-safe in-memory snapshot (`LocalDenylistCache`) | Offline denylist verification with 10-minute auto-refresh and staleness warnings |
| **Frontend UI** | HTML5, CSS3, Modular ES6 JavaScript (`static/`) | Zero-build fintech SPA with interactive Toll Plaza animation and custom SVG charts |
| **Testing** | Python `unittest` (`tests/test_scenarios.py`) | Automated end-to-end tests covering all 10 required scenarios |

---

## 3. Complete Folder & File Breakdown

```text
toll/
├── app.py                     # Flask app factory, REST API endpoints, serves static/index.html
├── config.py                  # App settings (SQLite path, 600s cache TTL, 2.2s simulated clearing delay, ₹250 low-balance threshold)
├── requirements.txt           # Python dependencies (Flask, Flask-Cors, Flask-SQLAlchemy, SQLAlchemy, requests)
├── README.md                  # Quick installation & run instructions
├── PROJECT_EXPLANATION.md     # This single-file complete project guide
├── toll_system.db             # Auto-created SQLite database with seeded demo data
├── backend/
│   ├── __init__.py            # Package marker
│   ├── models.py              # SQLAlchemy database tables & JSON serializers
│   ├── database.py            # Demo data seeder (seed_database)
│   ├── cache_manager.py       # LocalDenylistCache (offline support + 10-min auto-refresh)
│   ├── queue_worker.py        # PaymentQueueWorker (async message queue & background settlement)
│   └── toll_service.py        # Business logic: vehicle entry, idempotency, retries, wallet top-ups
├── static/
│   ├── index.html             # Single-page app layout (sidebar, topbar, warning banner, view container)
│   ├── css/styles.css         # Navy/Blue/White fintech theme, responsive layout, plaza & vehicle animations
│   └── js/
│       ├── api.js             # SmartTollAPI: fetch wrapper for all REST API calls
│       ├── charts.js          # SmartTollCharts: SVG donut & bar charts (zero external CDN needed)
│       ├── plaza.js           # SmartTollPlaza: interactive road, car, scanner beam, barrier & live pipeline
│       └── app.js             # Main SPA controller for all 7 views + live 10-scenario runner
└── tests/
    └── test_scenarios.py      # Automated test suite for all 10 scenarios
```

---

## 4. Database Design (`backend/models.py` & `backend/database.py`)

The SQLite database uses 6 tables defined with SQLAlchemy:

1. **`user_accounts` (`UserAccount`)**
   - Stores commuter details (`Aarav Sharma`, email, phone, UPI ID `aarav.sharma@okpaytm`), simulated `wallet_balance` (starts at `₹1,450.00`), simulated `bank_name` (`HDFC Bank`), `bank_balance` (`₹28,750.00`), and `active_fastag_id` (`FASTAG-MH12-8841`).
2. **`fastag_vehicles` (`FastagVehicle`)**
   - Stores registered FASTag IDs, vehicle numbers, vehicle types, owner names, and `is_active` flags.
   - Pre-seeded with 5 vehicles:
     - `FASTAG-MH12-8841` (`MH-12-AB-4821` — Active)
     - `FASTAG-MH14-3392` (`MH-14-CD-9104` — Active)
     - `FASTAG-DL04-7710` (`DL-04-EF-2039` — Active)
     - `FASTAG-KA01-9904` (`KA-01-XY-7712` — Denylisted)
     - `FASTAG-GJ05-5520` (`GJ-05-MN-1180` — Denylisted)
3. **`denylist_entries` (`DenylistEntry`)**
   - Stores blocked FASTag IDs, the block `reason`, and who added them (`added_by`).
4. **`transactions` (`Transaction`)**
   - Stores every toll crossing with a **unique** `transaction_id` (enforcing idempotency at the database level), `fastag_id`, `plaza_name`, `lane_number`, `amount`, `payment_source` (`Wallet`, `UPI`, or `Bank`), `status`, timestamps (`barrier_opened_at`, `queued_at`, `processing_started_at`, `completed_at`), `offline_mode_used`, `cache_status_at_entry`, `failure_reason`, and `retry_count`.
   - Automatically calculates `async_clearing_ms` (time elapsed between barrier opening and background payment completion).
5. **`wallet_ledger` (`WalletLedger`)**
   - Records every `CREDIT` (wallet top-up) and `DEBIT` (toll deduction) with `balance_after` and `reference_id`.
6. **`notification_logs` (`NotificationLog`)**
   - Stores simulated `SMS` and `Push` messages generated after payments succeed, fail, or wallet top-ups occur.

---

## 5. End-to-End Architecture & Request Lifecycle

```text
FASTag Scanner (UI / Simulator)
       ↓
FASTag Verification (Registered & Active check in toll_service.py)
       ↓
Denylist & Cache Check (Live DB if online, LocalDenylistCache if offline)
       ↓
Toll Barrier Opens Immediately (HTTP 202 returned in milliseconds)
       ↓
Transaction Created (Unique transaction_id + Idempotency Check)
       ↓
Message Queue (Python queue.Queue)
       ↓
Background Payment Processor (PaymentQueueWorker thread)
       ↓
Bank / UPI / Wallet Simulator (Balance validation & deduction)
       ↓
Payment Confirmation (Status updated to Successful or Failed)
       ↓
SMS / Notification Simulator (Saved to notification_logs + UI toast)
```

### How Each Backend File Works

#### A. `backend/toll_service.py`
- **`process_vehicle_entry(payload, cache_manager, payment_worker)`**:
  1. **Idempotency Check:** If `transaction_id` is supplied and already exists in `transactions`, it immediately stops and returns `duplicate: True`, `barrier_open: False`, and `"Duplicate Transaction Detected – Payment Already Processed."` without charging again.
  2. **FASTag Validation:** Looks up `fastag_id` in `FastagVehicle`. If missing or inactive, keeps the barrier closed.
  3. **Denylist & Cache Check:** Calls `cache_manager.check_fastag(...)`. If denylisted, keeps the barrier closed (`barrier_open: False`).
  4. **Open Barrier & Queue:** Creates the `Transaction` with `barrier_opened_at = now` and `status = "Added to Queue"`, commits it, pushes the job into `payment_worker.enqueue(...)`, and returns HTTP `202` immediately so the vehicle drives through before payment finishes.
- **`retry_failed_transaction(transaction_id, payment_worker)`**:
  - Resets a `Payment Failed` transaction to `Added to Queue`, increments `retry_count`, and re-queues it.
- **`add_money_to_wallet(amount, source)`**:
  - Transfers funds from simulated `bank_balance` to `wallet_balance`, writes a `WalletLedger` `CREDIT` row, and logs a notification.

#### B. `backend/queue_worker.py`
- **`PaymentQueueWorker`** maintains a thread-safe `queue.Queue()` and a background daemon thread (`_worker_loop`).
- When a job arrives:
  1. Sets status to `Payment Processing` and stamps `processing_started_at`.
  2. Sleeps for `payment_delay_seconds` (default `2.2` seconds) to simulate bank/NPCI latency while the car has already cleared the gate.
  3. Checks `force_fail` or `simulate_gateway_failure`.
  4. Validates and deducts from `wallet_balance` (for `Wallet`) or `bank_balance` (for `UPI` / `Bank`).
  5. Updates status to `Payment Successful` or `Payment Failed` (with `failure_reason`), writes a `WalletLedger` debit if `Wallet` was used, and inserts an `SMS` entry into `NotificationLog`.

#### C. `backend/cache_manager.py`
- **`LocalDenylistCache`** keeps a local snapshot of `DenylistEntry` records in memory.
- Runs a background `DenylistCacheRefresher` daemon thread that automatically refreshes from the database every `refresh_interval_seconds` (default `600` seconds = **10 minutes**) whenever `internet_online` is `True`.
- When `internet_online` is `False`:
  - `check_fastag()` checks **only** the local cached snapshot.
  - If the cache age exceeds `refresh_interval_seconds`, it marks the cache as `Outdated` and attaches a clear warning message.
- Includes `simulate_outdated(minutes_ago)` so presenters can instantly demonstrate an outdated cache without waiting 10 minutes.

---

## 6. REST API Endpoints (`app.py`)

| Method & Route | Description |
| :--- | :--- |
| `GET /` | Serves the frontend Single-Page Application (`static/index.html`) |
| `GET /api/health` | Health check endpoint |
| `GET /api/dashboard` | Returns user profile, vehicles, summary KPIs, recent transactions, notifications, cache & queue status |
| `PUT /api/user/active-fastag` | Switches the user's primary active FASTag ID |
| `POST /api/toll/entry` | Processes a vehicle entry (idempotency, FASTag validation, denylist/cache check, barrier open, async queue) |
| `GET /api/transactions` | Lists transactions with `search`, `status`, `source`, `sort_by`, and `sort_dir` query parameters |
| `GET /api/transactions/<id>` | Fetches single transaction details and its notifications (used for live polling) |
| `POST /api/transactions/<id>/retry` | Retries a `Payment Failed` transaction |
| `GET /api/wallet` | Returns wallet balance, low-balance warning flag, and full wallet ledger |
| `POST /api/wallet/add-money` | Adds money to the wallet via simulated `UPI` or `Bank` |
| `POST /api/wallet/set-balance` | Demo helper to test low/insufficient wallet balance |
| `GET /api/fastags` & `POST /api/fastags` | Lists all FASTag vehicles or registers a new FASTag vehicle |
| `POST /api/fastags/<id>/toggle` | Activates or deactivates a FASTag |
| `GET /api/denylist`, `POST /api/denylist`, `DELETE /api/denylist/<id>` | Views, blocks, or unblocks FASTag IDs |
| `GET /api/denylist/check/<id>` | Checks whether a FASTag is active or denylisted (via live DB or offline cache) |
| `GET /api/cache/status` | Returns internet state, cache freshness, age, and cached entries |
| `POST /api/cache/refresh` | Manually refreshes the local denylist cache (returns `503` if offline) |
| `POST /api/cache/connectivity` | Toggles simulated internet connectivity (`online: true/false`) |
| `POST /api/cache/simulate-outdated` | Backdates the cache timestamp to test stale-cache warnings |
| `POST /api/cache/config` | Changes the cache auto-refresh interval |
| `GET /api/queue/status` & `POST /api/queue/config` | Views queue depth/events, sets simulated clearing delay, or toggles gateway failure simulation |
| `GET /api/admin/overview` | Returns admin KPIs, revenue by plaza, failed payments, FASTags, denylist, queue, and cache state |

---

## 7. Frontend Views (`static/js/` & `static/css/styles.css`)

1. **User Dashboard (`dashboard`)**: Shows Paytm Wallet balance, simulated Bank balance, total transactions, total toll spend, active FASTag switcher, SVG donut chart by payment source, low-balance alert banner, recent transactions, and SMS notifications.
2. **Toll Plaza Simulator (`plaza` in `plaza.js`)**: Visual highway lane with overhead RFID scanner beam, motorized barrier arm, entry/exit sensors, animated car crossing *before* background payment completes, live step-by-step pipeline status, duplicate transaction test button, and 8 quick-launch demo presets.
3. **Wallet & UPI (`wallet`)**: Add money via quick presets (`+₹500`, `+₹1000`, `+₹2000`) or custom amount, simulate low balance (`₹40`), and inspect the full credit/debit ledger.
4. **Transactions (`transactions`)**: Full transaction table with live search, status/source filters, sorting, async clearing time (`ms`), **Retry**, and **Test Duplicate** buttons.
5. **Denylist & Cache (`denylist-cache`)**: Add/remove/check FASTags, view Active vs. Blocked tags, toggle Internet Online/Offline, refresh cache, configure TTL, and simulate outdated cache.
6. **Admin Control (`admin`)**: Revenue KPIs, revenue-by-plaza bar chart, live Message Queue monitor, Gateway Outage toggle, Failed Payments retry table, and FASTag vehicle registration.
7. **System Design & Tests (`architecture`)**: Visual 10-step architecture diagram, clear explanations of the 5 core system design concepts (**Asynchronous Processing**, **Idempotency**, **Denylist**, **Caching**, **Message Queue**), and a **Run All 10 Live Scenarios** button that executes all 10 scenarios against the live backend and displays a pass/fail table.

---

## 8. The 10 Verified Testing Scenarios (`tests/test_scenarios.py`)

You can run all automated tests from the project root with:

```bash
python -m unittest tests/test_scenarios.py -v
```

| # | Scenario | What Is Verified |
| :--- | :--- | :--- |
| 1 | Successful FASTag scanning & payment | Barrier opens, transaction settles to `Payment Successful`, wallet balance deducts, SMS logged |
| 2 | Vehicle crossing before payment confirmation | HTTP `202` returns `barrier_open: True` while status is still `Added to Queue` / `Payment Processing` |
| 3 | Duplicate transaction request | Resubmitting the same `transaction_id` returns `"Duplicate Transaction Detected – Payment Already Processed."` with zero extra deduction |
| 4 | FASTag present in denylist | `FASTAG-KA01-9904` is blocked; `barrier_open: False` and no transaction is created |
| 5 | Insufficient wallet balance | Crossing with low wallet balance transitions asynchronously to `Payment Failed` with clear reason |
| 6 | Payment failure & retry | Forced gateway failure sets `Payment Failed`, and `POST /api/transactions/<id>/retry` settles it on retry |
| 7 | Internet connection unavailable | Offline mode verifies both allowed and blocked FASTags strictly from `Local Plaza Denylist Cache` |
| 8 | Outdated local cache | Backdating cache beyond 10 minutes while offline displays the outdated-cache warning |
| 9 | Successful UPI-like payment simulation | `UPI` payment settles asynchronously and deducts from linked `bank_balance` |
| 10 | Successful wallet payment simulation | `Wallet` payment settles asynchronously, deducts from `wallet_balance`, and records a `WalletLedger` debit |

---

## 9. How to Run for a Demo / Presentation

1. **Install dependencies (one-time):**
   ```bash
   pip install -r requirements.txt
   ```
2. **Start the server:**
   ```bash
   python app.py
   ```
3. **Open in browser:**
   Visit `http://127.0.0.1:5050`
4. **Recommended Presentation Flow:**
   - Start on **User Dashboard** to show wallet/bank balances and recent activity.
   - Open **Toll Plaza Simulator** and click **Simulate Vehicle Entry** (or use the 8 quick-scenario buttons) to show the car passing *before* the background payment toast arrives.
   - Click **Re-submit Last Txn ID (Idempotency)** to demonstrate duplicate protection.
   - Open **Denylist & Cache** to toggle **Internet Offline** and **Simulate Outdated Cache**.
   - Open **Admin Control** to demonstrate **Gateway Outage Mode**, failed payment **Retry**, and revenue charts.
   - Finish on **System Design & Tests** and click **Run All 10 Live Scenarios** to prove all 10 requirements pass live.
