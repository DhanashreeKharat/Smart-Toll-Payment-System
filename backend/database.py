from datetime import datetime, timedelta, timezone
from .models import (
    db,
    UserAccount,
    FastagVehicle,
    DenylistEntry,
    Transaction,
    WalletLedger,
    NotificationLog,
)


def seed_database():
    """Populate realistic initial demo data if the database is empty."""
    if UserAccount.query.first() is not None:
        return

    now = datetime.now(timezone.utc)

    user = UserAccount(
        name="Aarav Sharma",
        email="aarav.sharma@smarttoll.in",
        phone="+91 98204 51290",
        upi_id="aarav.sharma@okpaytm",
        wallet_balance=1450.00,
        bank_name="HDFC Bank",
        bank_account_masked="•••• 4829",
        bank_balance=28750.00,
        active_fastag_id="FASTAG-MH12-8841",
    )
    db.session.add(user)
    db.session.flush()

    vehicles = [
        FastagVehicle(
            fastag_id="FASTAG-MH12-8841",
            vehicle_number="MH-12-AB-4821",
            vehicle_type="Car / Jeep / Van",
            owner_name="Aarav Sharma",
            user_id=user.id,
            is_active=True,
        ),
        FastagVehicle(
            fastag_id="FASTAG-MH14-3392",
            vehicle_number="MH-14-CD-9104",
            vehicle_type="SUV / MUV",
            owner_name="Aarav Sharma",
            user_id=user.id,
            is_active=True,
        ),
        FastagVehicle(
            fastag_id="FASTAG-DL04-7710",
            vehicle_number="DL-04-EF-2039",
            vehicle_type="Light Commercial Vehicle",
            owner_name="Priya Nair",
            user_id=user.id,
            is_active=True,
        ),
        FastagVehicle(
            fastag_id="FASTAG-KA01-9904",
            vehicle_number="KA-01-XY-7712",
            vehicle_type="Car / Jeep / Van",
            owner_name="Rohan Deshmukh",
            user_id=user.id,
            is_active=True,
        ),
        FastagVehicle(
            fastag_id="FASTAG-GJ05-5520",
            vehicle_number="GJ-05-MN-1180",
            vehicle_type="Multi-Axle Truck",
            owner_name="Vikram Patel",
            user_id=user.id,
            is_active=True,
        ),
    ]
    db.session.add_all(vehicles)

    denylist = [
        DenylistEntry(
            fastag_id="FASTAG-KA01-9904",
            reason="Reported Stolen Vehicle — Police Hold",
            added_by="NHAI Central Fraud Desk",
        ),
        DenylistEntry(
            fastag_id="FASTAG-GJ05-5520",
            reason="Repeated Chargeback / Suspended Tag",
            added_by="Risk Operations",
        ),
    ]
    db.session.add_all(denylist)

    sample_txns = [
        Transaction(
            transaction_id="TXN-20261215-1001",
            fastag_id="FASTAG-MH12-8841",
            vehicle_number="MH-12-AB-4821",
            plaza_name="Khalapur Toll Plaza",
            lane_number="Lane 03",
            amount=145.00,
            payment_source="Wallet",
            status="Payment Successful",
            barrier_opened_at=now - timedelta(hours=36, seconds=2),
            queued_at=now - timedelta(hours=36, seconds=2),
            processing_started_at=now - timedelta(hours=36, seconds=1),
            completed_at=now - timedelta(hours=36),
            offline_mode_used=False,
            cache_status_at_entry="Fresh",
        ),
        Transaction(
            transaction_id="TXN-20261215-1002",
            fastag_id="FASTAG-MH12-8841",
            vehicle_number="MH-12-AB-4821",
            plaza_name="Talegaon Toll Plaza",
            lane_number="Lane 02",
            amount=110.00,
            payment_source="UPI",
            status="Payment Successful",
            barrier_opened_at=now - timedelta(hours=24, seconds=2),
            queued_at=now - timedelta(hours=24, seconds=2),
            processing_started_at=now - timedelta(hours=24, seconds=1),
            completed_at=now - timedelta(hours=24),
            offline_mode_used=False,
            cache_status_at_entry="Fresh",
        ),
        Transaction(
            transaction_id="TXN-20261215-1003",
            fastag_id="FASTAG-MH14-3392",
            vehicle_number="MH-14-CD-9104",
            plaza_name="Khed Shivapur Plaza",
            lane_number="Lane 01",
            amount=120.00,
            payment_source="Wallet",
            status="Payment Successful",
            barrier_opened_at=now - timedelta(hours=14, seconds=3),
            queued_at=now - timedelta(hours=14, seconds=3),
            processing_started_at=now - timedelta(hours=14, seconds=2),
            completed_at=now - timedelta(hours=14),
            offline_mode_used=True,
            cache_status_at_entry="Fresh",
        ),
        Transaction(
            transaction_id="TXN-20261215-1004",
            fastag_id="FASTAG-DL04-7710",
            vehicle_number="DL-04-EF-2039",
            plaza_name="Kherki Daula Plaza",
            lane_number="Lane 05",
            amount=225.00,
            payment_source="Bank",
            status="Payment Failed",
            barrier_opened_at=now - timedelta(hours=6, seconds=2),
            queued_at=now - timedelta(hours=6, seconds=2),
            processing_started_at=now - timedelta(hours=6, seconds=1),
            completed_at=now - timedelta(hours=6),
            offline_mode_used=False,
            cache_status_at_entry="Fresh",
            failure_reason="Simulated NPCI bank gateway timeout — ready for retry",
            retry_count=0,
        ),
        Transaction(
            transaction_id="TXN-20261215-1005",
            fastag_id="FASTAG-MH12-8841",
            vehicle_number="MH-12-AB-4821",
            plaza_name="Vashi Creek Bridge Plaza",
            lane_number="Lane 04",
            amount=85.00,
            payment_source="UPI",
            status="Payment Successful",
            barrier_opened_at=now - timedelta(hours=2, seconds=2),
            queued_at=now - timedelta(hours=2, seconds=2),
            processing_started_at=now - timedelta(hours=2, seconds=1),
            completed_at=now - timedelta(hours=2),
            offline_mode_used=False,
            cache_status_at_entry="Fresh",
        ),
    ]
    db.session.add_all(sample_txns)

    ledger_entries = [
        WalletLedger(
            user_id=user.id,
            entry_type="CREDIT",
            source="UPI",
            amount=2000.00,
            balance_after=2000.00,
            reference_id="TOPUP-20261213-01",
            description="Wallet top-up via aarav.sharma@okpaytm",
            created_at=now - timedelta(hours=48),
        ),
        WalletLedger(
            user_id=user.id,
            entry_type="DEBIT",
            source="Toll Deduction",
            amount=145.00,
            balance_after=1855.00,
            reference_id="TXN-20261215-1001",
            description="Toll at Khalapur Toll Plaza (Lane 03)",
            created_at=now - timedelta(hours=36),
        ),
        WalletLedger(
            user_id=user.id,
            entry_type="DEBIT",
            source="Toll Deduction",
            amount=120.00,
            balance_after=1735.00,
            reference_id="TXN-20261215-1003",
            description="Toll at Khed Shivapur Plaza (Lane 01)",
            created_at=now - timedelta(hours=14),
        ),
        WalletLedger(
            user_id=user.id,
            entry_type="DEBIT",
            source="Toll Deduction",
            amount=285.00,
            balance_after=1450.00,
            reference_id="TXN-20261214-0998",
            description="Monthly Expressway Pass Top-up",
            created_at=now - timedelta(hours=10),
        ),
    ]
    db.session.add_all(ledger_entries)

    notifications = [
        NotificationLog(
            transaction_id="TXN-20261215-1005",
            channel="SMS",
            recipient="+91 98204 51290",
            title="Toll Payment Successful",
            message="₹85.00 debited via UPI for FASTAG-MH12-8841 at Vashi Creek Bridge Plaza (Lane 04). Ref: TXN-20261215-1005.",
            created_at=now - timedelta(hours=2),
        ),
        NotificationLog(
            transaction_id="TXN-20261215-1004",
            channel="SMS",
            recipient="+91 98204 51290",
            title="Toll Payment Failed",
            message="Payment of ₹225.00 failed at Kherki Daula Plaza (TXN-20261215-1004). Retry initiated in settlement queue.",
            created_at=now - timedelta(hours=6),
        ),
    ]
    db.session.add_all(notifications)
    db.session.commit()
