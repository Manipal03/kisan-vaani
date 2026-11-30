"""Vercel serverless entry point: the same FastAPI app that docker compose runs, served at /api/*.

Vercel serves the built frontend (frontend/dist) as static files and routes /api/* here (see vercel.json).
Escalations need storage that survives between serverless calls: add an Upstash Redis integration
(sets KV_REST_API_URL and KV_REST_API_TOKEN) and database.py uses it automatically.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from main import app  # noqa: E402,F401  (Vercel looks for an ASGI object named `app`)
