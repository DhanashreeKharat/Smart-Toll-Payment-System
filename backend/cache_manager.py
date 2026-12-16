import threading
import time
from datetime import datetime, timedelta, timezone
from .models import DenylistEntry


class LocalDenylistCache:
    """Simulated edge-node denylist cache at the toll plaza for offline resilience."""

    def __init__(self, refresh_interval_seconds=600):
        self._lock = threading.Lock()
        self._entries = {}  # fastag_id -> dict
        self.internet_online = True
        self.refresh_interval_seconds = refresh_interval_seconds
        self.last_updated_at = None
        self.auto_refresh_count = 0
        self.last_sync_note = "Not synced yet"
        self._app = None
        self._stop_event = threading.Event()
        self._thread = None

    def start(self, app):
        self._app = app
        self.sync_from_db(app, reason="Initial startup sync")
        if self._thread is None or not self._thread.is_alive():
            self._stop_event.clear()
            self._thread = threading.Thread(
                target=self._auto_refresh_loop, daemon=True, name="DenylistCacheRefresher"
            )
            self._thread.start()

    def stop(self):
        self._stop_event.set()

    def _auto_refresh_loop(self):
        while not self._stop_event.is_set():
            time.sleep(2)
            with self._lock:
                online = self.internet_online
                interval = self.refresh_interval_seconds
                last_updated = self.last_updated_at
            if not online or last_updated is None:
                continue
            age = (datetime.now(timezone.utc) - last_updated).total_seconds()
            if age >= interval and self._app is not None:
                self.sync_from_db(self._app, reason="Automatic scheduled refresh", is_auto=True)

    def sync_from_db(self, app, reason="Manual sync", is_auto=False):
        with self._lock:
            if not self.internet_online:
                self.last_sync_note = "Sync skipped: Internet connection unavailable"
                return {
                    "synced": False,
                    "message": "Cannot refresh cache while internet connection is offline.",
                    "status": self.get_status(),
                }

        with app.app_context():
            rows = DenylistEntry.query.all()
            snapshot = {row.fastag_id: row.to_dict() for row in rows}

        with self._lock:
            self._entries = snapshot
            self.last_updated_at = datetime.now(timezone.utc)
            if is_auto:
                self.auto_refresh_count += 1
            self.last_sync_note = reason

        return {
            "synced": True,
            "message": f"Denylist cache refreshed ({len(snapshot)} blocked tags).",
            "status": self.get_status(),
        }

    def set_internet_status(self, online: bool, app=None):
        with self._lock:
            self.internet_online = bool(online)
            self.last_sync_note = (
                "Internet connection restored"
                if self.internet_online
                else "Internet connection lost — switched to local edge cache"
            )
        # Note: Do not immediately force-sync on restore unless triggered or timer expires,
        # OR sync cleanly if requested. Keeping current cache timestamp preserves testability.
        return self.get_status()

    def set_refresh_interval(self, seconds: int):
        seconds = max(10, int(seconds))
        with self._lock:
            self.refresh_interval_seconds = seconds
        return self.get_status()

    def simulate_outdated(self, minutes_ago: int = 18):
        with self._lock:
            self.last_updated_at = datetime.now(timezone.utc) - timedelta(minutes=int(minutes_ago))
            self.last_sync_note = f"Simulated stale cache ({minutes_ago} min old)"
        return self.get_status()

    def check_fastag(self, fastag_id: str, app):
        """
        Verify whether a FASTag ID is denylisted.
        - Online: checks live database (authoritative) and reflects live state.
        - Offline: checks local cached snapshot; flags warning if cache age exceeds TTL.
        """
        with self._lock:
            online = self.internet_online
            last_updated = self.last_updated_at
            interval = self.refresh_interval_seconds
            cached_entry = self._entries.get(fastag_id)

        age_seconds = (
            int((datetime.now(timezone.utc) - last_updated).total_seconds())
            if last_updated
            else interval + 1
        )
        is_outdated = age_seconds > interval

        if online:
            with app.app_context():
                entry = DenylistEntry.query.filter_by(fastag_id=fastag_id).first()
                blocked = entry is not None
                reason = entry.reason if entry else None
            return {
                "blocked": blocked,
                "reason": reason,
                "verification_source": "Live Central Denylist DB",
                "offline_mode": False,
                "cache_outdated": is_outdated,
                "cache_status": "Fresh" if not is_outdated else "Outdated",
                "warning": (
                    f"Local backup cache is {age_seconds // 60}m old (live DB was used)."
                    if is_outdated
                    else None
                ),
            }

        # Offline path: rely strictly on local cache
        warning = None
        cache_status = "Fresh (Offline Cache)"
        if is_outdated:
            cache_status = "Outdated"
            warning = (
                f"Warning: Internet unavailable & local cache is outdated "
                f"(last updated {age_seconds // 60}m {age_seconds % 60}s ago; TTL is {interval // 60}m)."
            )

        return {
            "blocked": cached_entry is not None,
            "reason": cached_entry["reason"] if cached_entry else None,
            "verification_source": "Local Plaza Denylist Cache (Offline)",
            "offline_mode": True,
            "cache_outdated": is_outdated,
            "cache_status": cache_status,
            "warning": warning,
        }

    def get_status(self):
        with self._lock:
            now = datetime.now(timezone.utc)
            age_seconds = (
                int((now - self.last_updated_at).total_seconds())
                if self.last_updated_at
                else None
            )
            is_outdated = (
                age_seconds is None or age_seconds > self.refresh_interval_seconds
            )
            entries = list(self._entries.values())

            return {
                "internet_online": self.internet_online,
                "cache_status": "Outdated" if is_outdated else "Fresh",
                "is_outdated": is_outdated,
                "last_updated_at": self.last_updated_at.isoformat() if self.last_updated_at else None,
                "cache_age_seconds": age_seconds,
                "refresh_interval_seconds": self.refresh_interval_seconds,
                "cached_entries_count": len(entries),
                "cached_entries": entries,
                "auto_refresh_count": self.auto_refresh_count,
                "last_sync_note": self.last_sync_note,
                "warning_message": (
                    "Local denylist cache may be outdated. Please restore internet and refresh cache."
                    if is_outdated
                    else None
                ),
            }
