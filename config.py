import os


BASE_DIR = os.path.abspath(os.path.dirname(__file__))


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY", "smart-toll-dev-secret-key")
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "DATABASE_URL", f"sqlite:///{os.path.join(BASE_DIR, 'toll_system.db')}"
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    # Cache & background worker defaults (configurable at runtime via Admin/Cache API)
    DEFAULT_CACHE_REFRESH_SECONDS = 600  # 10 minutes
    DEFAULT_PAYMENT_DELAY_SECONDS = 2.2  # Simulated bank/UPI clearing latency
    LOW_BALANCE_THRESHOLD = 250.0
