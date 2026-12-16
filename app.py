import os
from datetime import datetime, timezone
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from sqlalchemy import or_

from config import Config
from backend.models import (
    db,
    UserAccount,
    FastagVehicle,
    DenylistEntry,
    Transaction,
    WalletLedger,
    NotificationLog,
)
from backend.database import seed_database
from backend.cache_manager import LocalDenylistCache
from backend.queue_worker import PaymentQueueWorker
from backend.toll_service import (
    process_vehicle_entry,
    retry_failed_transaction,
    add_money_to_wallet,
)


def create_app(test_config=None):
    app = Flask(__name__, static_folder="static", static_url_path="")
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    CORS(app)
    db.init_app(app)

    cache_manager = LocalDenylistCache(
        refresh_interval_seconds=app.config.get("DEFAULT_CACHE_REFRESH_SECONDS", 600)
    )
    payment_worker = PaymentQueueWorker(
        payment_delay_seconds=app.config.get("DEFAULT_PAYMENT_DELAY_SECONDS", 2.2)
    )

    app.extensions["cache_manager"] = cache_manager
    app.extensions["payment_worker"] = payment_worker

    with app.app_context():
        db.create_all()
        seed_database()

    if not app.config.get("TESTING_DISABLE_THREADS", False):
        cache_manager.start(app)
        payment_worker.start(app)
    else:
        cache_manager.sync_from_db(app, reason="Test startup sync")
        payment_worker.start(app)

    # ---------------- Static SPA ----------------
    @app.route("/")
    def serve_index():
        return send_from_directory(app.static_folder, "index.html")

    # ---------------- Dashboard & User ----------------
    @app.route("/api/health", methods=["GET"])
    def health():
        return jsonify({"status": "ok", "timestamp": datetime.now(timezone.utc).isoformat()})

    @app.route("/api/dashboard", methods=["GET"])
    def get_dashboard():
        user = UserAccount.query.first()
        denylist_ids = {d.fastag_id for d in DenylistEntry.query.all()}
        vehicles = [v.to_dict(denylist_ids) for v in FastagVehicle.query.all()]
        all_txns = Transaction.query.order_by(Transaction.created_at.desc()).all()

        total_txns = len(all_txns)
        successful_txns = [t for t in all_txns if t.status == "Payment Successful"]
        failed_txns = [t for t in all_txns if t.status == "Payment Failed"]
        pending_txns = [
            t
            for t in all_txns
            if t.status in ("Transaction Created", "Added to Queue", "Payment Processing")
        ]
        total_spent = round(sum(t.amount for t in successful_txns), 2)

        # Breakdown by payment source for charts
        source_totals = {"Wallet": 0.0, "UPI": 0.0, "Bank": 0.0}
        source_counts = {"Wallet": 0, "UPI": 0, "Bank": 0}
        for t in successful_txns:
            if t.payment_source in source_totals:
                source_totals[t.payment_source] = round(
                    source_totals[t.payment_source] + t.amount, 2
                )
                source_counts[t.payment_source] += 1

        notifications = [
            n.to_dict()
            for n in NotificationLog.query.order_by(NotificationLog.created_at.desc())
            .limit(15)
            .all()
        ]

        low_balance_threshold = app.config.get("LOW_BALANCE_THRESHOLD", 250.0)
        low_balance_warning = user is not None and user.wallet_balance < low_balance_threshold

        return jsonify(
            {
                "user": user.to_dict() if user else None,
                "vehicles": vehicles,
                "stats": {
                    "total_transactions": total_txns,
                    "successful_transactions": len(successful_txns),
                    "failed_transactions": len(failed_txns),
                    "pending_transactions": len(pending_txns),
                    "total_amount_spent": total_spent,
                    "denylist_count": len(denylist_ids),
                    "low_balance_threshold": low_balance_threshold,
                    "low_balance_warning": low_balance_warning,
                    "source_totals": source_totals,
                    "source_counts": source_counts,
                },
                "recent_transactions": [t.to_dict() for t in all_txns[:8]],
                "notifications": notifications,
                "cache_status": cache_manager.get_status(),
                "queue_status": payment_worker.get_status(),
            }
        )

    @app.route("/api/user/active-fastag", methods=["PUT"])
    def set_active_fastag():
        data = request.get_json(silent=True) or {}
        fastag_id = (data.get("fastag_id") or "").strip().upper()
        user = UserAccount.query.first()
        vehicle = FastagVehicle.query.filter_by(fastag_id=fastag_id).first()
        if not user or not vehicle:
            return jsonify({"error": "Vehicle or user not found"}), 404
        user.active_fastag_id = fastag_id
        db.session.commit()
        return jsonify({"user": user.to_dict()})

    # ---------------- Toll Plaza Simulation ----------------
    @app.route("/api/toll/entry", methods=["POST"])
    def toll_entry():
        payload = request.get_json(silent=True) or {}
        result, status_code = process_vehicle_entry(payload, cache_manager, payment_worker)
        return jsonify(result), status_code

    @app.route("/api/transactions/<string:transaction_id>", methods=["GET"])
    def get_transaction(transaction_id):
        txn = Transaction.query.filter_by(transaction_id=transaction_id).first()
        if txn is None:
            return jsonify({"error": "Transaction not found"}), 404
        notifs = [
            n.to_dict()
            for n in NotificationLog.query.filter_by(transaction_id=transaction_id).all()
        ]
        return jsonify({"transaction": txn.to_dict(), "notifications": notifs})

    @app.route("/api/transactions/<string:transaction_id>/retry", methods=["POST"])
    def retry_transaction(transaction_id):
        result, code = retry_failed_transaction(transaction_id, payment_worker)
        return jsonify(result), code

    # ---------------- Transactions History ----------------
    @app.route("/api/transactions", methods=["GET"])
    def list_transactions():
        search = (request.args.get("search") or "").strip()
        status = (request.args.get("status") or "").strip()
        source = (request.args.get("source") or "").strip()
        sort_by = (request.args.get("sort_by") or "created_at").strip()
        sort_dir = (request.args.get("sort_dir") or "desc").strip().lower()

        query = Transaction.query
        if search:
            like = f"%{search}%"
            query = query.filter(
                or_(
                    Transaction.transaction_id.ilike(like),
                    Transaction.fastag_id.ilike(like),
                    Transaction.vehicle_number.ilike(like),
                    Transaction.plaza_name.ilike(like),
                )
            )
        if status and status != "All":
            query = query.filter(Transaction.status == status)
        if source and source != "All":
            query = query.filter(Transaction.payment_source == source)

        sort_col = {
            "created_at": Transaction.created_at,
            "amount": Transaction.amount,
            "status": Transaction.status,
            "plaza_name": Transaction.plaza_name,
        }.get(sort_by, Transaction.created_at)

        query = query.order_by(sort_col.asc() if sort_dir == "asc" else sort_col.desc())
        txns = [t.to_dict() for t in query.all()]
        return jsonify({"transactions": txns, "count": len(txns)})

    # ---------------- Wallet Management ----------------
    @app.route("/api/wallet", methods=["GET"])
    def get_wallet():
        user = UserAccount.query.first()
        ledger = [
            entry.to_dict()
            for entry in WalletLedger.query.order_by(WalletLedger.created_at.desc()).all()
        ]
        threshold = app.config.get("LOW_BALANCE_THRESHOLD", 250.0)
        return jsonify(
            {
                "user": user.to_dict() if user else None,
                "low_balance_threshold": threshold,
                "low_balance_warning": user is not None and user.wallet_balance < threshold,
                "ledger": ledger,
            }
        )

    @app.route("/api/wallet/add-money", methods=["POST"])
    def wallet_add_money():
        data = request.get_json(silent=True) or {}
        amount = float(data.get("amount") or 0)
        source = (data.get("source") or "UPI").strip()
        result, code = add_money_to_wallet(amount, source)
        return jsonify(result), code

    @app.route("/api/wallet/set-balance", methods=["POST"])
    def wallet_set_balance_demo():
        """Demo helper to set wallet balance (e.g. for testing low/insufficient wallet balance)."""
        data = request.get_json(silent=True) or {}
        if "wallet_balance" not in data:
            return jsonify({"error": "wallet_balance is required"}), 400
        user = UserAccount.query.first()
        if not user:
            return jsonify({"error": "User not found"}), 404
        new_bal = max(0.0, round(float(data["wallet_balance"]), 2))
        user.wallet_balance = new_bal
        db.session.commit()
        return jsonify({"message": f"Wallet balance set to ₹{new_bal:.2f}", "user": user.to_dict()})

    # ---------------- FASTag Registry ----------------
    @app.route("/api/fastags", methods=["GET"])
    def list_fastags():
        denylist_ids = {d.fastag_id for d in DenylistEntry.query.all()}
        vehicles = [
            v.to_dict(denylist_ids)
            for v in FastagVehicle.query.order_by(FastagVehicle.created_at.desc()).all()
        ]
        return jsonify({"fastags": vehicles})

    @app.route("/api/fastags", methods=["POST"])
    def create_fastag():
        data = request.get_json(silent=True) or {}
        fastag_id = (data.get("fastag_id") or "").strip().upper()
        vehicle_number = (data.get("vehicle_number") or "").strip().upper()
        vehicle_type = (data.get("vehicle_type") or "Car / Jeep / Van").strip()
        owner_name = (data.get("owner_name") or "Aarav Sharma").strip()

        if not fastag_id or not vehicle_number:
            return jsonify({"error": "FASTag ID and Vehicle Number are required."}), 400
        if FastagVehicle.query.filter_by(fastag_id=fastag_id).first():
            return jsonify({"error": f"FASTag '{fastag_id}' already exists."}), 409

        user = UserAccount.query.first()
        v = FastagVehicle(
            fastag_id=fastag_id,
            vehicle_number=vehicle_number,
            vehicle_type=vehicle_type,
            owner_name=owner_name,
            user_id=user.id if user else 1,
            is_active=True,
        )
        db.session.add(v)
        db.session.commit()
        return jsonify({"fastag": v.to_dict()}), 201

    @app.route("/api/fastags/<string:fastag_id>/toggle", methods=["POST"])
    def toggle_fastag(fastag_id):
        v = FastagVehicle.query.filter_by(fastag_id=fastag_id.upper()).first()
        if not v:
            return jsonify({"error": "FASTag not found"}), 404
        v.is_active = not v.is_active
        db.session.commit()
        denylist_ids = {d.fastag_id for d in DenylistEntry.query.all()}
        return jsonify({"fastag": v.to_dict(denylist_ids)})

    # ---------------- Denylist Management ----------------
    @app.route("/api/denylist", methods=["GET"])
    def get_denylist():
        entries = [
            d.to_dict()
            for d in DenylistEntry.query.order_by(DenylistEntry.created_at.desc()).all()
        ]
        denylist_ids = {e["fastag_id"] for e in entries}
        vehicles = [v.to_dict(denylist_ids) for v in FastagVehicle.query.all()]
        return jsonify(
            {
                "denylist": entries,
                "blocked_fastags": [v for v in vehicles if v["is_denylisted"]],
                "active_fastags": [v for v in vehicles if not v["is_denylisted"] and v["is_active"]],
            }
        )

    @app.route("/api/denylist", methods=["POST"])
    def add_to_denylist():
        data = request.get_json(silent=True) or {}
        fastag_id = (data.get("fastag_id") or "").strip().upper()
        reason = (data.get("reason") or "Blocked by Toll Administrator").strip()
        added_by = (data.get("added_by") or "Admin Console").strip()

        if not fastag_id:
            return jsonify({"error": "fastag_id is required"}), 400

        existing = DenylistEntry.query.filter_by(fastag_id=fastag_id).first()
        if existing:
            return jsonify({"error": f"{fastag_id} is already on the denylist."}), 409

        entry = DenylistEntry(fastag_id=fastag_id, reason=reason, added_by=added_by)
        db.session.add(entry)
        db.session.commit()

        # Auto-sync local cache only if internet is online
        if cache_manager.internet_online:
            cache_manager.sync_from_db(app, reason=f"Synced after blocking {fastag_id}")

        return jsonify({"entry": entry.to_dict(), "cache_status": cache_manager.get_status()}), 201

    @app.route("/api/denylist/<string:fastag_id>", methods=["DELETE"])
    def remove_from_denylist(fastag_id):
        fid = fastag_id.strip().upper()
        entry = DenylistEntry.query.filter_by(fastag_id=fid).first()
        if not entry:
            return jsonify({"error": f"{fid} is not on the denylist."}), 404

        db.session.delete(entry)
        db.session.commit()

        if cache_manager.internet_online:
            cache_manager.sync_from_db(app, reason=f"Synced after unblocking {fid}")

        return jsonify({"message": f"Removed {fid} from denylist.", "cache_status": cache_manager.get_status()})

    @app.route("/api/denylist/check/<string:fastag_id>", methods=["GET"])
    def check_fastag_status(fastag_id):
        fid = fastag_id.strip().upper()
        vehicle = FastagVehicle.query.filter_by(fastag_id=fid).first()
        result = cache_manager.check_fastag(fid, app)
        return jsonify(
            {
                "fastag_id": fid,
                "registered": vehicle is not None,
                "vehicle": vehicle.to_dict({fid} if result["blocked"] else set()) if vehicle else None,
                **result,
            }
        )

    # ---------------- Cache & Connectivity Management ----------------
    @app.route("/api/cache/status", methods=["GET"])
    def cache_status():
        return jsonify(cache_manager.get_status())

    @app.route("/api/cache/refresh", methods=["POST"])
    def cache_refresh():
        res = cache_manager.sync_from_db(app, reason="Manual cache refresh")
        code = 200 if res["synced"] else 503
        return jsonify(res), code

    @app.route("/api/cache/connectivity", methods=["POST"])
    def cache_connectivity():
        data = request.get_json(silent=True) or {}
        online = bool(data.get("online", True))
        status = cache_manager.set_internet_status(online, app)
        return jsonify({"cache_status": status})

    @app.route("/api/cache/simulate-outdated", methods=["POST"])
    def cache_simulate_outdated():
        data = request.get_json(silent=True) or {}
        minutes_ago = int(data.get("minutes_ago") or 18)
        status = cache_manager.simulate_outdated(minutes_ago=minutes_ago)
        return jsonify({"cache_status": status})

    @app.route("/api/cache/config", methods=["POST"])
    def cache_config():
        data = request.get_json(silent=True) or {}
        interval = int(data.get("refresh_interval_seconds") or 600)
        status = cache_manager.set_refresh_interval(interval)
        return jsonify({"cache_status": status})

    # ---------------- Queue & Admin ----------------
    @app.route("/api/queue/status", methods=["GET"])
    def queue_status():
        return jsonify(payment_worker.get_status())

    @app.route("/api/queue/config", methods=["POST"])
    def queue_config():
        data = request.get_json(silent=True) or {}
        status = payment_worker.set_config(
            payment_delay_seconds=data.get("payment_delay_seconds"),
            simulate_gateway_failure=data.get("simulate_gateway_failure"),
        )
        return jsonify({"queue_status": status})

    @app.route("/api/admin/overview", methods=["GET"])
    def admin_overview():
        all_txns = Transaction.query.order_by(Transaction.created_at.desc()).all()
        successful = [t for t in all_txns if t.status == "Payment Successful"]
        failed = [t for t in all_txns if t.status == "Payment Failed"]
        queued = [
            t
            for t in all_txns
            if t.status in ("Transaction Created", "Added to Queue", "Payment Processing")
        ]
        total_revenue = round(sum(t.amount for t in successful), 2)
        avg_clearing_ms = 0
        clearing_samples = [
            t.to_dict()["async_clearing_ms"]
            for t in successful
            if t.to_dict()["async_clearing_ms"] is not None
        ]
        if clearing_samples:
            avg_clearing_ms = int(sum(clearing_samples) / len(clearing_samples))

        success_rate = (
            round((len(successful) / (len(successful) + len(failed))) * 100, 1)
            if (successful or failed)
            else 100.0
        )

        # Revenue by plaza
        plaza_revenue = {}
        for t in successful:
            plaza_revenue[t.plaza_name] = round(
                plaza_revenue.get(t.plaza_name, 0.0) + t.amount, 2
            )

        denylist_ids = {d.fastag_id for d in DenylistEntry.query.all()}
        vehicles = [v.to_dict(denylist_ids) for v in FastagVehicle.query.all()]

        return jsonify(
            {
                "kpis": {
                    "total_revenue": total_revenue,
                    "total_transactions": len(all_txns),
                    "successful_count": len(successful),
                    "failed_count": len(failed),
                    "queued_count": len(queued),
                    "success_rate": success_rate,
                    "avg_async_clearing_ms": avg_clearing_ms,
                    "denylist_count": len(denylist_ids),
                    "registered_fastags": len(vehicles),
                },
                "plaza_revenue": plaza_revenue,
                "failed_transactions": [t.to_dict() for t in failed],
                "all_transactions": [t.to_dict() for t in all_txns],
                "fastags": vehicles,
                "denylist": [d.to_dict() for d in DenylistEntry.query.all()],
                "queue_status": payment_worker.get_status(),
                "cache_status": cache_manager.get_status(),
                "notifications": [
                    n.to_dict()
                    for n in NotificationLog.query.order_by(NotificationLog.created_at.desc())
                    .limit(20)
                    .all()
                ],
            }
        )

    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5050))
    app.run(host="127.0.0.1", port=port, debug=False, use_reloader=False)
