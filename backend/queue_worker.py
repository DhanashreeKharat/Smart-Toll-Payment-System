import queue
import threading
import time
from datetime import datetime, timezone
from .models import (
    db,
    UserAccount,
    FastagVehicle,
    Transaction,
    WalletLedger,
    NotificationLog,
)


class PaymentQueueWorker:
    """In-memory Message Queue + Background Payment Processor thread."""

    def __init__(self, payment_delay_seconds=2.2):
        self._queue = queue.Queue()
        self._lock = threading.Lock()
        self._db_write_lock = threading.Lock()
        self._app = None
        self._stop_event = threading.Event()
        self._thread = None

        self.payment_delay_seconds = float(payment_delay_seconds)
        self.simulate_gateway_failure = False
        self.currently_processing_txn = None
        self.processed_count = 0
        self.succeeded_count = 0
        self.failed_count = 0
        self.recent_events = []

    def start(self, app):
        self._app = app
        if self._thread is None or not self._thread.is_alive():
            self._stop_event.clear()
            self._thread = threading.Thread(
                target=self._worker_loop, daemon=True, name="AsyncPaymentProcessor"
            )
            self._thread.start()

    def stop(self):
        self._stop_event.set()
        self._queue.put(None)

    def _record_event(self, message, level="info", transaction_id=None):
        with self._lock:
            self.recent_events.insert(
                0,
                {
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "level": level,
                    "transaction_id": transaction_id,
                    "message": message,
                },
            )
            self.recent_events = self.recent_events[:40]

    def enqueue(self, transaction_id: str, force_fail: bool = False):
        self._record_event(
            f"Queued {transaction_id} for asynchronous settlement",
            level="info",
            transaction_id=transaction_id,
        )
        self._queue.put({"transaction_id": transaction_id, "force_fail": bool(force_fail)})

    def set_config(self, payment_delay_seconds=None, simulate_gateway_failure=None):
        with self._lock:
            if payment_delay_seconds is not None:
                self.payment_delay_seconds = max(0.05, min(10.0, float(payment_delay_seconds)))
            if simulate_gateway_failure is not None:
                self.simulate_gateway_failure = bool(simulate_gateway_failure)
        return self.get_status()

    def get_status(self):
        with self._lock:
            return {
                "worker_running": self._thread is not None and self._thread.is_alive(),
                "queue_size": self._queue.qsize(),
                "currently_processing_txn": self.currently_processing_txn,
                "payment_delay_seconds": self.payment_delay_seconds,
                "simulate_gateway_failure": self.simulate_gateway_failure,
                "processed_count": self.processed_count,
                "succeeded_count": self.succeeded_count,
                "failed_count": self.failed_count,
                "recent_events": list(self.recent_events),
            }

    def _worker_loop(self):
        while not self._stop_event.is_set():
            try:
                job = self._queue.get(timeout=0.5)
            except queue.Empty:
                continue

            if job is None:
                self._queue.task_done()
                break

            try:
                self._process_job(job["transaction_id"], job.get("force_fail", False))
            except Exception as exc:
                self._record_event(
                    f"Unhandled error processing {job.get('transaction_id')}: {exc}",
                    level="error",
                    transaction_id=job.get("transaction_id"),
                )
            finally:
                with self._lock:
                    self.currently_processing_txn = None
                self._queue.task_done()

    def _process_job(self, transaction_id: str, force_fail: bool):
        if self._app is None:
            return

        with self._lock:
            self.currently_processing_txn = transaction_id
            delay = self.payment_delay_seconds
            global_fail = self.simulate_gateway_failure

        # Step 1: Transition to Payment Processing
        with self._app.app_context():
            with self._db_write_lock:
                txn = Transaction.query.filter_by(transaction_id=transaction_id).first()
                if txn is None:
                    return
                txn.status = "Payment Processing"
                txn.processing_started_at = datetime.now(timezone.utc)
                db.session.commit()

        self._record_event(
            f"Processing payment for {transaction_id} in background worker",
            level="info",
            transaction_id=transaction_id,
        )

        # Simulated bank / NPCI UPI clearing latency (vehicle already crossed!)
        time.sleep(delay)

        # Step 2: Execute simulated Bank / UPI / Wallet settlement
        with self._app.app_context():
            with self._db_write_lock:
                txn = Transaction.query.filter_by(transaction_id=transaction_id).first()
                if txn is None:
                    return

                vehicle = FastagVehicle.query.filter_by(fastag_id=txn.fastag_id).first()
                user = (
                    db.session.get(UserAccount, vehicle.user_id)
                    if vehicle
                    else UserAccount.query.first()
                )

                failure_reason = None
                if force_fail or global_fail:
                    failure_reason = (
                        "Simulated NPCI / Bank payment gateway failure (timeout)"
                    )
                elif user is None:
                    failure_reason = "No linked user account found for FASTag"
                elif txn.payment_source == "Wallet":
                    if user.wallet_balance < txn.amount:
                        failure_reason = (
                            f"Insufficient Paytm Wallet balance "
                            f"(Available: ₹{user.wallet_balance:.2f}, Required: ₹{txn.amount:.2f})"
                        )
                    else:
                        user.wallet_balance = round(user.wallet_balance - txn.amount, 2)
                        ledger = WalletLedger(
                            user_id=user.id,
                            entry_type="DEBIT",
                            source="Toll Deduction",
                            amount=txn.amount,
                            balance_after=user.wallet_balance,
                            reference_id=txn.transaction_id,
                            description=f"Toll at {txn.plaza_name} ({txn.lane_number})",
                        )
                        db.session.add(ledger)
                elif txn.payment_source in ("UPI", "Bank"):
                    if user.bank_balance < txn.amount:
                        failure_reason = (
                            f"Insufficient {txn.payment_source} balance in {user.bank_name} "
                            f"(Available: ₹{user.bank_balance:.2f}, Required: ₹{txn.amount:.2f})"
                        )
                    else:
                        user.bank_balance = round(user.bank_balance - txn.amount, 2)
                else:
                    failure_reason = f"Unsupported payment source: {txn.payment_source}"

                now = datetime.now(timezone.utc)
                if failure_reason:
                    txn.status = "Payment Failed"
                    txn.completed_at = now
                    txn.failure_reason = failure_reason
                    notif = NotificationLog(
                        transaction_id=txn.transaction_id,
                        channel="SMS",
                        recipient=user.phone if user else "+91 98204 51290",
                        title="Toll Payment Failed",
                        message=(
                            f"Payment of ₹{txn.amount:.2f} via {txn.payment_source} failed at "
                            f"{txn.plaza_name} ({txn.transaction_id}): {failure_reason}"
                        ),
                    )
                    db.session.add(notif)
                    db.session.commit()

                    with self._lock:
                        self.processed_count += 1
                        self.failed_count += 1
                    self._record_event(
                        f"Payment failed for {transaction_id}: {failure_reason}",
                        level="error",
                        transaction_id=transaction_id,
                    )
                else:
                    txn.status = "Payment Successful"
                    txn.completed_at = now
                    txn.failure_reason = None
                    source_label = (
                        "Paytm Wallet"
                        if txn.payment_source == "Wallet"
                        else f"UPI ({user.upi_id})"
                        if txn.payment_source == "UPI"
                        else f"{user.bank_name} ({user.bank_account_masked})"
                    )
                    notif = NotificationLog(
                        transaction_id=txn.transaction_id,
                        channel="SMS",
                        recipient=user.phone,
                        title="Toll Payment Successful",
                        message=(
                            f"₹{txn.amount:.2f} paid via {source_label} for {txn.fastag_id} "
                            f"at {txn.plaza_name} ({txn.lane_number}). Ref: {txn.transaction_id}."
                        ),
                    )
                    db.session.add(notif)
                    db.session.commit()

                    with self._lock:
                        self.processed_count += 1
                        self.succeeded_count += 1
                    self._record_event(
                        f"Payment successful for {transaction_id} (₹{txn.amount:.2f} via {txn.payment_source})",
                        level="success",
                        transaction_id=transaction_id,
                    )
