"""Environment-driven settings. Loaded once; import `settings` everywhere."""
import os

from dotenv import load_dotenv

load_dotenv()


def _flag(name: str, default: bool = False) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


class Settings:
    database_url: str = os.getenv("DATABASE_URL", "postgresql://cohort:cohort@localhost:5433/cohort")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
    auth0_domain: str = os.getenv("AUTH0_DOMAIN", "")
    auth0_audience: str = os.getenv("AUTH0_AUDIENCE", "https://cohort-api")
    # Auth0 Action adds roles under this claim.
    roles_claim: str = os.getenv("AUTH0_ROLES_CLAIM", "https://cohort-api/roles")
    # Dev switch: skip JWT verification, act as a researcher.
    auth_disabled: bool = _flag("AUTH_DISABLED")
    cors_origins: list[str] = [o for o in os.getenv("CORS_ORIGINS", "*").split(",") if o]
    worker_interval_s: float = float(os.getenv("WORKER_INTERVAL_S", "5"))


settings = Settings()
