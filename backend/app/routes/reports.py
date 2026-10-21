from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas
from ..security import current_user, require_role

router = APIRouter(tags=["reports"])

def to_out(r: models.DailyReport) -> schemas.ReportOut:
    return schemas.ReportOut(
        id=r.id, report_date=r.report_date, location=r.location,
        activities=r.activities, skills_gained=r.skills_gained,
        challenges=r.challenges, solutions=r.solutions,
        general_comments=r.general_comments, status=r.status,
        student_name=r.student.user.name,
        feedback=[schemas.FeedbackOut(comment=f.comment, created_at=f.created_at)
                  for f in r.feedback])

def own_report(report_id: int, user: models.User, db: Session) -> models.DailyReport:
    r = db.get(models.DailyReport, report_id)
    if r is None or r.student.user_id != user.id:
        raise HTTPException(404, "Report not found")
    return r

# ---------------- STUDENT ----------------
@router.post("/reports", response_model=schemas.ReportOut, status_code=201)
def create_report(data: schemas.ReportIn,
                  user: models.User = Depends(require_role("student")),
                  db: Session = Depends(get_db)):
    if db.query(models.DailyReport).filter_by(
            student_id=user.student.id, report_date=data.report_date).first():
        raise HTTPException(400, "You already have a report for that date")
    r = models.DailyReport(student_id=user.student.id, **data.model_dump())
    db.add(r)
    db.commit()
    db.refresh(r)
    return to_out(r)

@router.get("/reports", response_model=list[schemas.ReportOut])
def my_reports(user: models.User = Depends(require_role("student")),
               db: Session = Depends(get_db)):
    rows = (db.query(models.DailyReport).filter_by(student_id=user.student.id)
            .order_by(models.DailyReport.report_date.desc()).all())
    return [to_out(r) for r in rows]

@router.get("/reports/{report_id}", response_model=schemas.ReportOut)
def get_report(report_id: int, user: models.User = Depends(current_user),
               db: Session = Depends(get_db)):
    if user.role in ("supervisor", "admin"):
        r = db.get(models.DailyReport, report_id)
        if r is None:
            raise HTTPException(404, "Report not found")
        return to_out(r)
    return to_out(own_report(report_id, user, db))

@router.put("/reports/{report_id}", response_model=schemas.ReportOut)
def update_report(report_id: int, data: schemas.ReportIn,
                  user: models.User = Depends(require_role("student")),
                  db: Session = Depends(get_db)):
    r = own_report(report_id, user, db)
    if r.status not in ("draft", "rejected"):
        raise HTTPException(400, "Only drafts or reports needing correction can be edited")
    for key, value in data.model_dump(exclude={"report_date"}).items():
        setattr(r, key, value)
    r.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(r)
    return to_out(r)

@router.post("/reports/{report_id}/submit", response_model=schemas.ReportOut)
def submit_report(report_id: int,
                  user: models.User = Depends(require_role("student")),
                  db: Session = Depends(get_db)):
    r = own_report(report_id, user, db)
    if r.status not in ("draft", "rejected"):
        raise HTTPException(400, "This report was already submitted")
    if not r.activities.strip():
        raise HTTPException(400, "Write your activities before submitting")
    r.status = "submitted"
    r.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(r)
    return to_out(r)

# ---------------- SUPERVISOR ----------------
@router.get("/supervisor/reports", response_model=list[schemas.ReportOut])
def supervisor_reports(status: str = "submitted",
                       user: models.User = Depends(require_role("supervisor", "admin")),
                       db: Session = Depends(get_db)):
    rows = (db.query(models.DailyReport).filter_by(status=status)
            .order_by(models.DailyReport.report_date.desc()).all())
    return [to_out(r) for r in rows]

def review(report_id: int, new_status: str, comment: str,
           user: models.User, db: Session) -> schemas.ReportOut:
    r = db.get(models.DailyReport, report_id)
    if r is None:
        raise HTTPException(404, "Report not found")
    if r.status != "submitted":
        raise HTTPException(400, "Only submitted reports can be reviewed")
    r.status = new_status
    if comment.strip():
        db.add(models.ReportFeedback(report_id=r.id, supervisor_id=user.id,
                                     comment=comment.strip()))
    db.commit()
    db.refresh(r)
    return to_out(r)

@router.post("/reports/{report_id}/approve", response_model=schemas.ReportOut)
def approve(report_id: int, data: schemas.ReviewIn,
            user: models.User = Depends(require_role("supervisor", "admin")),
            db: Session = Depends(get_db)):
    return review(report_id, "approved", data.comment, user, db)

@router.post("/reports/{report_id}/reject", response_model=schemas.ReportOut)
def reject(report_id: int, data: schemas.ReviewIn,
           user: models.User = Depends(require_role("supervisor", "admin")),
           db: Session = Depends(get_db)):
    if not data.comment.strip():
        raise HTTPException(400, "Explain what must be corrected")
    return review(report_id, "rejected", data.comment, user, db)
