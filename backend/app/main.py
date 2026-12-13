from pathlib import Path
from fastapi.middleware.cors import CORSMiddleware

from fastapi import Depends, FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .routers import auth, history, logs, scan, staff, stats, students

app = FastAPI(title="School University Academy QR System")
# CORS Configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "https://gorgeous-sunshine-9ff6af.netlify.app",
    ],
    allow_credentials=True,
    allow_methods=[
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS",
    ],
    allow_headers=[
        "Authorization",
        "Content-Type",
        "Accept",
    ],
)
app.include_router(auth.router)
app.include_router(students.router)
app.include_router(staff.router)
app.include_router(scan.router)
app.include_router(logs.router)
app.include_router(stats.router)
app.include_router(history.router)


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    """Open /api/health to check that the server can reach MySQL."""
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        raise HTTPException(status_code=503, detail="Cannot reach the database. Check your .env settings.")
    return {"status": "ok"}

