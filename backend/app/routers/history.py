from datetime import datetime, time, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..helpers import today_local
from ..models import Scan, Staff, Student
from ..security import require_roles

router = APIRouter(prefix="/api/history", tags=["history"])

PERIOD_DAYS = {"today": 1, "7d": 7, "30d": 30}


def outcome_of(scan: Scan) -> str:
    """One word for what happened, used by the website for the badge."""
    if scan.status == "entered":
        return "let_in" if (scan.missingCor or scan.missingPhoto) else "verified"
    if scan.studentID is None:
        return "unrecognized"
    if scan.reason and scan.reason.startswith("Denied by guard"):
        return "guard_denied"
    return "denied"


@router.get("")
def scan_history(
    period: str = Query("today", pattern="^(today|7d|30d|all)$"),
    status: str = Query("all", pattern="^(all|entered|denied|incomplete)$"),
    q: str = Query("", max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100, alias="pageSize"),
    db: Session = Depends(get_db),
    _staff=Depends(require_roles("Admin", "Security")),
):
    """Every scan, newest first. Searching, filtering and paging all happen here, so the list can grow large."""
    # Name and section come from the scan itself. Older scans fall back to the student's current record.
    joins = [(Student, Student.studentID == Scan.studentID), (Staff, Staff.staffID == Scan.staffID)]

    conditions = []
    if period != "all":
        start = datetime.combine(today_local() - timedelta(days=PERIOD_DAYS[period] - 1), time.min)
        conditions.append(Scan.scannedAt >= start)
    text = q.strip()
    if text:
        conditions.append(
            or_(
                Scan.studentID.contains(text, autoescape=True),
                Scan.studentName.contains(text, autoescape=True),
                Student.name.contains(text, autoescape=True),
                Scan.course.contains(text, autoescape=True),
                Scan.section.contains(text, autoescape=True),
                Student.section.contains(text, autoescape=True),
                Scan.year.contains(text, autoescape=True),
            )
        )

    incomplete = or_(Scan.missingCor.is_(True), Scan.missingPhoto.is_(True))

    # The numbers on the filter buttons follow the period and the search, but not the status filter
    counts_query = select(
        func.count(),
        func.coalesce(func.sum(case((Scan.status == "entered", 1), else_=0)), 0),
        func.coalesce(func.sum(case((Scan.status == "denied", 1), else_=0)), 0),
        func.coalesce(func.sum(case((incomplete, 1), else_=0)), 0),
    ).select_from(Scan)
    for table, on in joins:
        counts_query = counts_query.outerjoin(table, on)
    total_all, total_entered, total_denied, total_incomplete = db.execute(counts_query.where(*conditions)).one()
    counts = {
        "all": int(total_all),
        "entered": int(total_entered),
        "denied": int(total_denied),
        "incomplete": int(total_incomplete),
    }

    status_conditions = {
        "all": [],
        "entered": [Scan.status == "entered"],
        "denied": [Scan.status == "denied"],
        "incomplete": [incomplete],
    }[status]
    total = counts[status]
    pages = max(1, -(-total // page_size))

    rows_query = select(Scan, Student.name, Student.section, Staff.staffName).select_from(Scan)
    for table, on in joins:
        rows_query = rows_query.outerjoin(table, on)
    rows = db.execute(
        rows_query.where(*conditions, *status_conditions)
        .order_by(Scan.scannedAt.desc(), Scan.scanID.desc())
        .limit(page_size)
        .offset((page - 1) * page_size)
    ).all()

    items = [
        {
            "scanID": scan.scanID,
            "scannedAt": scan.scannedAt.isoformat(timespec="seconds"),
            "status": scan.status,
            "outcome": outcome_of(scan),
            "studentID": scan.studentID,
            "name": scan.studentName or current_name,
            "section": scan.section or current_section,
            "course": scan.course,
            "year": scan.year,
            "missingCor": bool(scan.missingCor),
            "missingPhoto": bool(scan.missingPhoto),
            "reason": scan.reason,
            "scannedBy": staff_name,
        }
        for scan, current_name, current_section, staff_name in rows
    ]
    return {"total": total, "page": page, "pageSize": page_size, "pages": pages, "counts": counts, "items": items}
