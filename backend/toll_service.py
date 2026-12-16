import uuid
from datetime import datetime, timezone
from flask import current_app
from .models import (
    db,
    UserAccount,
    FastagVehicle,
    DenylistEntry,
    Transaction,
    WalletLedger,
    NotificationLog,
)


def generate_transaction_id():
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    suffix = uuid.uuid4().hex[:4].upper()
    return f"TXN-{stamp}-{suffix}"


def process_vehicle_entry(payload, cache_manager, payment_worker):
    fastag_id = (payload.get("fastag_id") or "").strip().upper()
    plaza_name = (payload.get("plaza_name") or "Khalapur Toll Plaza").strip()
    lane_number = (payload.get("lane_number") or "Lane 03").strip()
    amount = float(payload.get("amount") or 145.0)
    payment_source = (payload.get("payment_source") or "Wallet").strip()
    requested_txn_id = (payload.get("transaction_id") or "").strip()
    force_fail = bool(payload.get("force_fail", False))

    if payment_source not in ("Wallet", "UPI", "Bank"):
        return {
            "accepted": False,
            "barrier_open": False,
            "error": f"Invalid payment source '{payment_source}'. Use Wallet, UPI, or Bank.",
        }, 400

    if amount <= 0:
        return {
            "accepted": False,
            "barrier_open": False,
            "error": "Toll amount must be greater than zero.",
        }, 400

    # 1. Idempotency check BEFORE barrier/payment mutation
    if requested_txn_id:
        existing = Transaction.query.filter_by(transaction_id=requested_txn_id).first()
        if existing is not None:
            return {
                "accepted": False,
                "duplicate": True,
                "barrier_open": False,
                "message": "Duplicate Transaction Detected – Payment Already Processed.",
                "transaction": existing.to_dict(),
                "steps": [
                    {"step": "FASTag Scanner", "status": "done", "detail": f"Scanned {fastag_id or existing.fastag_id}"},
                    {"step": "Idempotency Guard", "status": "blocked", "detail": f"Duplicate key {requested_txn_id} intercepted"},
                ],
            }, 200

    txn_id = requested_txn_id or generate_transaction_id()

    # 2. FASTag verification
    vehicle = FastagVehicle.query.filter_by(fastag_id=fastag_id).first()
    if vehicle is None:
        return {
            "accepted": False,
            "barrier_open": False,
            "blocked_reason": "Unregistered or invalid FASTag ID",
            "message": f"Barrier Closed: FASTag '{fastag_id}' is not registered.",
            "steps": [
                {"step": "FASTag Scanner", "status": "done", "detail": f"Read tag {fastag_id}"},
                {"step": "FASTag Verification", "status": "failed", "detail": "Tag not found in registry"},
                {"step": "Toll Barrier", "status": "blocked", "detail": "Barrier remains CLOSED"},
            ],
        }, 200

    if not vehicle.is_active:
        return {
            "accepted": False,
            "barrier_open": False,
            "blocked_reason": "FASTag deactivated by administrator",
            "message": f"Barrier Closed: FASTag '{fastag_id}' is inactive.",
            "vehicle": vehicle.to_dict(),
            "steps": [
                {"step": "FASTag Scanner", "status": "done", "detail": f"Read tag {fastag_id}"},
                {"step": "FASTag Verification", "status": "failed", "detail": "Tag status is Inactive"},
                {"step": "Toll Barrier", "status": "blocked", "detail": "Barrier remains CLOSED"},
            ],
        }, 200

    # 3. Denylist & Cache check
    denylist_result = cache_manager.check_fastag(fastag_id, current_app._get_current_object())
    if denylist_result["blocked"]:
        return {
            "accepted": False,
            "barrier_open": False,
            "denylisted": True,
            "blocked_reason": denylist_result["reason"],
            "verification_source": denylist_result["verification_source"],
            "offline_mode_used": denylist_result["offline_mode"],
            "cache_warning": denylist_result["warning"],
            "message": f"Barrier Closed: FASTag '{fastag_id}' is on the Denylist ({denylist_result['reason']}).",
            "vehicle": vehicle.to_dict({fastag_id}),
            "steps": [
                {"step": "FASTag Scanner", "status": "done", "detail": f"Read {fastag_id} ({vehicle.vehicle_number})"},
                {"step": "FASTag Verification", "status": "done", "detail": "Valid active tag"},
                {
                    "step": "Denylist & Cache Check",
                    "status": "failed",
                    "detail": f"DENYLISTED via {denylist_result['verification_source']}: {denylist_result['reason']}",
                },
                {"step": "Toll Barrier", "status": "blocked", "detail": "Barrier remains CLOSED"},
            ],
        }, 200

    # 4. Barrier opens immediately (before payment!) & Transaction is created and queued
    now = datetime.now(timezone.utc)
    txn = Transaction(
        transaction_id=txn_id,
        fastag_id=fastag_id,
        vehicle_number=vehicle.vehicle_number,
        plaza_name=plaza_name,
        lane_number=lane_number,
        amount=round(amount, 2),
        payment_source=payment_source,
        status="Added to Queue",
        barrier_opened_at=now,
        queued_at=now,
        offline_mode_used=denylist_result["offline_mode"],
        cache_status_at_entry=denylist_result["cache_status"],
    )
    db.session.add(txn)
    db.session.commit()

    # Hand off to asynchronous payment queue worker
    payment_worker.enqueue(txn.transaction_id, force_fail=force_fail)

    return {
        "accepted": True,
        "duplicate": False,
        "barrier_open": True,
        "message": (
            f"FASTag verified via {denylist_result['verification_source']}. "
            f"Barrier opened! Payment ({txn.transaction_id}) queued asynchronously."
        ),
        "verification_source": denylist_result["verification_source"],
        "offline_mode_used": denylist_result["offline_mode"],
        "cache_warning": denylist_result["warning"],
        "vehicle": vehicle.to_dict(),
        "transaction": txn.to_dict(),
        "steps": [
            {"step": "FASTag Scanner", "status": "done", "detail": f"Scanned {fastag_id} ({vehicle.vehicle_number})"},
            {"step": "FASTag Verification", "status": "done", "detail": f"Verified {vehicle.vehicle_type}"},
            {
                "step": "Denylist & Cache Check",
                "status": "warning" if denylist_result["warning"] else "done",
                "detail": f"Cleared via {denylist_result['verification_source']}",
            },
            {"step": "Toll Barrier Opens", "status": "done", "detail": "Barrier raised immediately — vehicle crossing"},
            {"step": "Transaction Created", "status": "done", "detail": f"Created {txn.transaction_id}"},
            {"step": "Message Queue", "status": "active", "detail": "Queued for async background payment"},
        ],
    }, 202


def retry_failed_transaction(transaction_id: str, payment_worker):
    txn = Transaction.query.filter_by(transaction_id=transaction_id).first()
    if txn is None:
        return {"error": f"Transaction '{transaction_id}' not found."}, 404

    if txn.status != "Payment Failed":
        return {
            "error": f"Only failed transactions can be retried (current status: {txn.status}).",
            "transaction": txn.to_dict(),
        }, 400

    txn.status = "Added to Queue"
    txn.retry_count += 1
    txn.failure_reason = None
    txn.queued_at = datetime.now(timezone.utc)
    txn.completed_at = None
    db.session.commit()

    payment_worker.enqueue(txn.transaction_id, force_fail=False)
    return {
        "message": f"Retry queued for {txn.transaction_id} (Attempt #{txn.retry_count}).",
        "transaction": txn.to_dict(),
    }, 202


def add_money_to_wallet(amount: float, source: str = "UPI"):
    if amount <= 0:
        return {"error": "Top-up amount must be positive."}, 400
    if source not in ("UPI", "Bank"):
        return {"error": "Top-up source must be UPI or Bank."}, 400

    user = UserAccount.query.first()
    if user is None:
        return {"error": "User account not found."}, 404

    if user.bank_balance < amount:
        return {
            "error": f"Insufficient {user.bank_name} balance (₹{user.bank_balance:.2f}) for ₹{amount:.2f} top-up."
        }, 400

    user.bank_balance = round(user.bank_balance - amount, 2)
    user.wallet_balance = round(user.wallet_balance + amount, 2)
    ref_id = f"TOPUP-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:3].upper()}"

    ledger = WalletLedger(
        user_id=user.id,
        entry_type="CREDIT",
        source=source,
        amount=round(amount, 2),
        balance_after=user.wallet_balance,
        reference_id=ref_id,
        description=f"Added money via {source} ({user.upi_id if source == 'UPI' else user.bank_name})",
    )
    notif = NotificationLog(
        transaction_id=ref_id,
        channel="Push",
        recipient=user.phone,
        title="Wallet Top-Up Successful",
        message=f"₹{amount:.2f} added to your Paytm Wallet via {source}. Updated balance: ₹{user.wallet_balance:.2f}.",
    )
    db.session.add_all([ledger, notif])
    db.session.commit()

    return {
        "message": f"₹{amount:.2f} added to wallet via {source}.",
        "user": user.to_dict(),
        "ledger_entry": ledger.to_dict(),
    }, 200
