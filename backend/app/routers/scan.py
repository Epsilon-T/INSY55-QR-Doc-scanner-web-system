from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert
from sqlalchemy.orm import Session

from ..database import get_db
from ..helpers import STUDENT_COLUMNS, normalize_year, now_local, student_dict
from ..models import Log, Scan, Student
from ..security import require_roles

router = APIRouter(prefix="/api", tags=["scan"])


class ScanRequest(BaseModel):
    code: str


class DecisionRequest(BaseModel):
    code: str
    decision: str  # "entered" or "denied"


def record_scan(db: Session, entered: bool, staff, row=None, reason: str | None = None) -> None:
    """Saves the scan in two places: the daily totals (logs) and the detailed history (scans)."""
    now = now_local()

    stmt = insert(Log).values(
        date=now.date(),
        studentEntered=1 if entered else 0,
        studentDenied=0 if entered else 1,
    )
    stmt = stmt.on_duplicate_key_update(
        studentEntered=Log.studentEntered + stmt.inserted.studentEntered,
        studentDenied=Log.studentDenied + stmt.inserted.studentDenied,
    )
    db.execute(stmt)

    db.add(
        Scan(
            scannedAt=now,
            status="entered" if entered else "denied",
            studentID=row.studentID if row else None,
            studentName=row.name if row else None,
            course=row.course.strip().upper() if row else None,
            section=str(row.section) if row else None,
            year=normalize_year(row.year) if row else None,
            missingCor=row is not None and not row.hasImage,
            missingPhoto=row is not None and not row.hasPhoto,
            staffID=staff.staffID,
            reason=reason,
        )
    )
    db.commit()


def missing_items(row) -> list[str]:
    """What the student's record is missing: "COR", "Photo", both, or nothing."""
    items = []
    if not row.hasImage:
        items.append("COR")
    if not row.hasPhoto:
        items.append("Photo")
    return items


def find_student(db: Session, code: str):
    return db.execute(select(*STUDENT_COLUMNS).where(Student.hashedID == code.strip())).first()


@router.post("/scan")
def scan(data: ScanRequest, db: Session = Depends(get_db), staff=Depends(require_roles("Security"))):
    row = find_student(db, data.code)

    if row is None:
        record_scan(db, False, staff, reason="QR code not recognized")
        return {"status": "denied", "reason": "This QR code is not recognized.", "student": None}

    missing = missing_items(row)
    if missing:
        # Registered, but the COR and/or photo is not in the system. Nothing is recorded yet:
        # the guard looks at the student and decides, then /api/scan/decision saves the result.
        return {
            "status": "incomplete",
            "reason": f"Registered but missing {' and '.join(missing)} in the system.",
            "missing": missing,
            "student": student_dict(row),
        }

    record_scan(db, True, staff, row)
    return {"status": "entered", "student": student_dict(row)}


@router.post("/scan/decision")
def decide(data: DecisionRequest, db: Session = Depends(get_db), staff=Depends(require_roles("Security"))):
    """The guard's choice for a registered student whose record is incomplete."""
    if data.decision not in ("entered", "denied"):
        raise HTTPException(status_code=400, detail="Choose whether to let the student in or deny entry.")

    row = find_student(db, data.code)
    if row is None:
        raise HTTPException(status_code=404, detail="This QR code is not recognized.")

    missing = missing_items(row)
    if not missing:
        raise HTTPException(status_code=400, detail="This student's record is complete, so no decision is needed.")

    entered = data.decision == "entered"
    who = "Let in by guard" if entered else "Denied by guard"
    record_scan(db, entered, staff, row, reason=f"{who}: missing {' and '.join(missing)}")
    return {"status": data.decision}
