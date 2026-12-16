import os
import tempfile
import time
import unittest

from app import create_app


class SmartTollScenarioTests(unittest.TestCase):
    def setUp(self):
        self.db_fd, self.db_path = tempfile.mkstemp(suffix=".db")
        self.app = create_app(
            {
                "TESTING": True,
                "SQLALCHEMY_DATABASE_URI": f"sqlite:///{self.db_path}",
                "DEFAULT_PAYMENT_DELAY_SECONDS": 0.15,
                "DEFAULT_CACHE_REFRESH_SECONDS": 600,
                "TESTING_DISABLE_THREADS": True,
            }
        )
        self.client = self.app.test_client()

    def tearDown(self):
        worker = self.app.extensions["payment_worker"]
        cache = self.app.extensions["cache_manager"]
        worker.stop()
        cache.stop()
        with self.app.app_context():
            from backend.models import db

            db.session.remove()
            db.engine.dispose()
        os.close(self.db_fd)
        if os.path.exists(self.db_path):
            os.remove(self.db_path)

    def wait_for_txn_completion(self, txn_id, timeout=5.0):
        deadline = time.time() + timeout
        while time.time() < deadline:
            res = self.client.get(f"/api/transactions/{txn_id}")
            data = res.get_json()
            status = data["transaction"]["status"]
            if status in ("Payment Successful", "Payment Failed"):
                return data["transaction"], data["notifications"]
            time.sleep(0.05)
        self.fail(f"Transaction {txn_id} did not settle within {timeout}s")

    def test_01_and_02_successful_fastag_async_crossing_before_payment(self):
        """Scenario 1 & 2: Successful FASTag scan and vehicle crossing BEFORE payment finishes."""
        before_bal = self.client.get("/api/dashboard").get_json()["user"]["wallet_balance"]

        res = self.client.post(
            "/api/toll/entry",
            json={
                "fastag_id": "FASTAG-MH12-8841",
                "plaza_name": "Khalapur Toll Plaza",
                "lane_number": "Lane 03",
                "amount": 145.0,
                "payment_source": "Wallet",
            },
        )
        self.assertEqual(res.status_code, 202)
        body = res.get_json()
        self.assertTrue(body["barrier_open"])
        # Immediately after barrier opens, payment is still queued/processing (not yet completed)
        self.assertIn(
            body["transaction"]["status"],
            ("Transaction Created", "Added to Queue", "Payment Processing"),
        )

        txn, notifs = self.wait_for_txn_completion(body["transaction"]["transaction_id"])
        self.assertEqual(txn["status"], "Payment Successful")
        self.assertGreaterEqual(txn["async_clearing_ms"], 100)
        self.assertTrue(any("Toll Payment Successful" in n["title"] for n in notifs))

        after_bal = self.client.get("/api/dashboard").get_json()["user"]["wallet_balance"]
        self.assertAlmostEqual(after_bal, before_bal - 145.0, places=2)

    def test_03_idempotency_duplicate_transaction_request(self):
        """Scenario 3: Duplicate transaction request must not deduct twice."""
        txn_id = "TXN-IDEMPOTENCY-TEST-001"
        first = self.client.post(
            "/api/toll/entry",
            json={
                "transaction_id": txn_id,
                "fastag_id": "FASTAG-MH12-8841",
                "amount": 100.0,
                "payment_source": "Wallet",
            },
        )
        self.assertEqual(first.status_code, 202)
        self.wait_for_txn_completion(txn_id)
        bal_after_first = self.client.get("/api/dashboard").get_json()["user"]["wallet_balance"]

        dup = self.client.post(
            "/api/toll/entry",
            json={
                "transaction_id": txn_id,
                "fastag_id": "FASTAG-MH12-8841",
                "amount": 100.0,
                "payment_source": "Wallet",
            },
        )
        dup_body = dup.get_json()
        self.assertTrue(dup_body["duplicate"])
        self.assertFalse(dup_body["barrier_open"])
        self.assertIn("Duplicate Transaction Detected", dup_body["message"])

        bal_after_dup = self.client.get("/api/dashboard").get_json()["user"]["wallet_balance"]
        self.assertAlmostEqual(bal_after_dup, bal_after_first, places=2)

    def test_04_denylisted_fastag_keeps_barrier_closed(self):
        """Scenario 4: Denylisted FASTag cannot pass barrier."""
        res = self.client.post(
            "/api/toll/entry",
            json={
                "fastag_id": "FASTAG-KA01-9904",
                "amount": 145.0,
                "payment_source": "Wallet",
            },
        )
        body = res.get_json()
        self.assertFalse(body["barrier_open"])
        self.assertTrue(body["denylisted"])
        self.assertIn("Denylist", body["message"])

    def test_05_insufficient_wallet_balance_fails_gracefully(self):
        """Scenario 5: Insufficient wallet balance leads to Payment Failed status."""
        self.client.post("/api/wallet/set-balance", json={"wallet_balance": 35.0})
        res = self.client.post(
            "/api/toll/entry",
            json={
                "fastag_id": "FASTAG-MH12-8841",
                "amount": 150.0,
                "payment_source": "Wallet",
            },
        )
        body = res.get_json()
        self.assertTrue(body["barrier_open"])
        txn, _ = self.wait_for_txn_completion(body["transaction"]["transaction_id"])
        self.assertEqual(txn["status"], "Payment Failed")
        self.assertIn("Insufficient", txn["failure_reason"])

    def test_06_payment_failure_and_retry(self):
        """Scenario 6: Simulated bank failure followed by successful retry."""
        res = self.client.post(
            "/api/toll/entry",
            json={
                "fastag_id": "FASTAG-MH12-8841",
                "amount": 120.0,
                "payment_source": "Bank",
                "force_fail": True,
            },
        )
        txn_id = res.get_json()["transaction"]["transaction_id"]
        failed_txn, _ = self.wait_for_txn_completion(txn_id)
        self.assertEqual(failed_txn["status"], "Payment Failed")

        retry_res = self.client.post(f"/api/transactions/{txn_id}/retry")
        self.assertEqual(retry_res.status_code, 202)
        retried_txn, _ = self.wait_for_txn_completion(txn_id)
        self.assertEqual(retried_txn["status"], "Payment Successful")
        self.assertEqual(retried_txn["retry_count"], 1)

    def test_07_offline_mode_uses_local_denylist_cache(self):
        """Scenario 7: Internet unavailable uses local cached denylist."""
        self.client.post("/api/cache/connectivity", json={"online": False})

        # Blocked tag in local cache still gets blocked offline
        blocked = self.client.post(
            "/api/toll/entry",
            json={"fastag_id": "FASTAG-KA01-9904", "amount": 145.0, "payment_source": "Wallet"},
        ).get_json()
        self.assertFalse(blocked["barrier_open"])
        self.assertTrue(blocked["offline_mode_used"])

        # Permitted tag passes via local cache
        allowed = self.client.post(
            "/api/toll/entry",
            json={"fastag_id": "FASTAG-MH14-3392", "amount": 120.0, "payment_source": "Wallet"},
        ).get_json()
        self.assertTrue(allowed["barrier_open"])
        self.assertTrue(allowed["offline_mode_used"])
        self.assertIn("Local Plaza Denylist Cache", allowed["verification_source"])
        self.wait_for_txn_completion(allowed["transaction"]["transaction_id"])

    def test_08_outdated_local_cache_displays_warning(self):
        """Scenario 8: Outdated cache (>10 min) while offline triggers clear warning."""
        self.client.post("/api/cache/connectivity", json={"online": False})
        self.client.post("/api/cache/simulate-outdated", json={"minutes_ago": 20})

        res = self.client.post(
            "/api/toll/entry",
            json={"fastag_id": "FASTAG-MH12-8841", "amount": 85.0, "payment_source": "UPI"},
        ).get_json()
        self.assertTrue(res["barrier_open"])
        self.assertIsNotNone(res["cache_warning"])
        self.assertIn("outdated", res["cache_warning"].lower())
        self.wait_for_txn_completion(res["transaction"]["transaction_id"])

    def test_09_and_10_upi_and_wallet_payment_simulations(self):
        """Scenario 9 & 10: Successful UPI-like and Paytm-wallet payments + top-up."""
        dash = self.client.get("/api/dashboard").get_json()["user"]
        bank_before = dash["bank_balance"]
        wallet_before = dash["wallet_balance"]

        # Scenario 9: UPI payment deducts linked bank balance
        upi_res = self.client.post(
            "/api/toll/entry",
            json={"fastag_id": "FASTAG-MH12-8841", "amount": 110.0, "payment_source": "UPI"},
        ).get_json()
        upi_txn, _ = self.wait_for_txn_completion(upi_res["transaction"]["transaction_id"])
        self.assertEqual(upi_txn["status"], "Payment Successful")

        # Scenario 10: Wallet payment deducts wallet balance
        wal_res = self.client.post(
            "/api/toll/entry",
            json={"fastag_id": "FASTAG-MH12-8841", "amount": 95.0, "payment_source": "Wallet"},
        ).get_json()
        wal_txn, _ = self.wait_for_txn_completion(wal_res["transaction"]["transaction_id"])
        self.assertEqual(wal_txn["status"], "Payment Successful")

        dash_after = self.client.get("/api/dashboard").get_json()["user"]
        self.assertAlmostEqual(dash_after["bank_balance"], bank_before - 110.0, places=2)
        self.assertAlmostEqual(dash_after["wallet_balance"], wallet_before - 95.0, places=2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
