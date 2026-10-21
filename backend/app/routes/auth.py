from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas
from ..security import hash_password, verify_password, create_token, current_user

router = APIRouter(tags=["auth"])

@router.post("/register", response_model=schemas.TokenOut, status_code=201)
def register(data: schemas.RegisterIn, db: Session = Depends(get_db)):
    email = data.email.lower()
    if db.query(models.User).filter_by(email=email).first():
        raise HTTPException(400, "Email already registered")
    # Everyone who self-registers is a student. Supervisors/admins are set by an admin.
    user = models.User(name=data.name.strip(), email=email,
                       password_hash=hash_password(data.password), role="student")
    user.student = models.Student(registration_number=data.registration_number,
                                  program=data.program, year=data.year)
    db.add(user)
    db.commit()
    return schemas.TokenOut(token=create_token(user.id), name=user.name, role=user.role)

@router.post("/login", response_model=schemas.TokenOut)
def login(data: schemas.LoginIn, db: Session = Depends(get_db)):
    user = db.query(models.User).filter_by(email=data.email.lower()).first()
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(401, "Wrong email or password")
    return schemas.TokenOut(token=create_token(user.id), name=user.name, role=user.role)

@router.get("/me")
def me(user: models.User = Depends(current_user)):
    return {"id": user.id, "name": user.name, "email": user.email, "role": user.role}
