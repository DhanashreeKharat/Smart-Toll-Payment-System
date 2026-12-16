from datetime import datetime, timezone
from flask_sqlalchemy import SQLAlchemy


db = SQLAlchemy()


def utcnow():
    return datetime.now(timezone.utc)


def iso_or_none(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


class UserAccount(db.Model):
    __tablename__ = "user_accounts"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(120), nullable=False)
    phone = db.Column(db.String(32), nullable=False)
    upi_id = db.Column(db.String(80), nullable=False)
    wallet_balance = db.Column(db.Float, nullable=False, default=1500.0)
    bank_name = db.Column(db.String(80), nullable=False, default="HDFC Bank")
    bank_account_masked = db.Column(db.String(32), nullable=False, default="•••• 4829")
    bank_balance = db.Column(db.Float, nullable=False, default=24500.0)
    active_fastag_id = db.Column(db.String(40), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "email": self.email,
            "phone": self.phone,
            "upi_id": self.upi_id,
            "wallet_balance": round(self.wallet_balance, 2),
            "bank_name": self.bank_name,
            "bank_account_masked": self.bank_account_masked,
            "bank_balance": round(self.bank_balance, 2),
            "active_fastag_id": self.active_fastag_id,
            "created_at": iso_or_none(self.created_at),
        }


class FastagVehicle(db.Model):
    __tablename__ = "fastag_vehicles"

    id = db.Column(db.Integer, primary_key=True)
    fastag_id = db.Column(db.String(40), unique=True, nullable=False, index=True)
    vehicle_number = db.Column(db.String(32), nullable=False)
    vehicle_type = db.Column(db.String(40), nullable=False)
    owner_name = db.Column(db.String(120), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey("user_accounts.id"), nullable=False)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow)

    def to_dict(self, denylisted_ids=None):
        blocked = self.fastag_id in (denylisted_ids or set())
        return {
            "id": self.id,
            "fastag_id": self.fastag_id,
            "vehicle_number": self.vehicle_number,
            "vehicle_type": self.vehicle_type,
            "owner_name": self.owner_name,
            "user_id": self.user_id,
            "is_active": self.is_active,
            "is_denylisted": blocked,
            "status": "Blocked" if blocked else ("Active" if self.is_active else "Inactive"),
            "created_at": iso_or_none(self.created_at),
        }


class DenylistEntry(db.Model):
    __tablename__ = "denylist_entries"

    id = db.Column(db.Integer, primary_key=True)
    fastag_id = db.Column(db.String(40), unique=True, nullable=False, index=True)
    reason = db.Column(db.String(200), nullable=False)
    added_by = db.Column(db.String(80), nullable=False, default="System Admin")
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "fastag_id": self.fastag_id,
            "reason": self.reason,
            "added_by": self.added_by,
            "created_at": iso_or_none(self.created_at),
        }


class Transaction(db.Model):
    __tablename__ = "transactions"

    id = db.Column(db.Integer, primary_key=True)
    transaction_id = db.Column(db.String(64), unique=True, nullable=False, index=True)
    fastag_id = db.Column(db.String(40), nullable=False, index=True)
    vehicle_number = db.Column(db.String(32), nullable=False)
    plaza_name = db.Column(db.String(120), nullable=False)
    lane_number = db.Column(db.String(24), nullable=False)
    amount = db.Column(db.Float, nullable=False)
    payment_source = db.Column(db.String(32), nullable=False)  # Wallet | UPI | Bank
    status = db.Column(db.String(40), nullable=False, default="Transaction Created")
    barrier_opened_at = db.Column(db.DateTime(timezone=True))
    queued_at = db.Column(db.DateTime(timezone=True))
    processing_started_at = db.Column(db.DateTime(timezone=True))
    completed_at = db.Column(db.DateTime(timezone=True))
    offline_mode_used = db.Column(db.Boolean, nullable=False, default=False)
    cache_status_at_entry = db.Column(db.String(32), nullable=False, default="Fresh")
    failure_reason = db.Column(db.String(240))
    retry_count = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, index=True)

    def to_dict(self):
        clearing_ms = None
        if self.barrier_opened_at and self.completed_at:
            b = self.barrier_opened_at
            c = self.completed_at
            if b.tzinfo is None:
                b = b.replace(tzinfo=timezone.utc)
            if c.tzinfo is None:
                c = c.replace(tzinfo=timezone.utc)
            clearing_ms = max(0, int((c - b).total_seconds() * 1000))

        return {
            "id": self.id,
            "transaction_id": self.transaction_id,
            "fastag_id": self.fastag_id,
            "vehicle_number": self.vehicle_number,
            "plaza_name": self.plaza_name,
            "lane_number": self.lane_number,
            "amount": round(self.amount, 2),
            "payment_source": self.payment_source,
            "status": self.status,
            "barrier_opened_at": iso_or_none(self.barrier_opened_at),
            "queued_at": iso_or_none(self.queued_at),
            "processing_started_at": iso_or_none(self.processing_started_at),
            "completed_at": iso_or_none(self.completed_at),
            "async_clearing_ms": clearing_ms,
            "offline_mode_used": self.offline_mode_used,
            "cache_status_at_entry": self.cache_status_at_entry,
            "failure_reason": self.failure_reason,
            "retry_count": self.retry_count,
            "created_at": iso_or_none(self.created_at),
        }


class WalletLedger(db.Model):
    __tablename__ = "wallet_ledger"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user_accounts.id"), nullable=False)
    entry_type = db.Column(db.String(16), nullable=False)  # CREDIT | DEBIT
    source = db.Column(db.String(40), nullable=False)
    amount = db.Column(db.Float, nullable=False)
    balance_after = db.Column(db.Float, nullable=False)
    reference_id = db.Column(db.String(64), nullable=False)
    description = db.Column(db.String(200), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "user_id": self.user_id,
            "entry_type": self.entry_type,
            "source": self.source,
            "amount": round(self.amount, 2),
            "balance_after": round(self.balance_after, 2),
            "reference_id": self.reference_id,
            "description": self.description,
            "created_at": iso_or_none(self.created_at),
        }


class NotificationLog(db.Model):
    __tablename__ = "notification_logs"

    id = db.Column(db.Integer, primary_key=True)
    transaction_id = db.Column(db.String(64), nullable=False, index=True)
    channel = db.Column(db.String(24), nullable=False, default="SMS")
    recipient = db.Column(db.String(64), nullable=False)
    title = db.Column(db.String(120), nullable=False)
    message = db.Column(db.String(300), nullable=False)
    status = db.Column(db.String(32), nullable=False, default="Delivered")
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "transaction_id": self.transaction_id,
            "channel": self.channel,
            "recipient": self.recipient,
            "title": self.title,
            "message": self.message,
            "status": self.status,
            "created_at": iso_or_none(self.created_at),
        }
