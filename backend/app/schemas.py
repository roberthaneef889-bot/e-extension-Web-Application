from datetime import date, datetime
from pydantic import BaseModel, EmailStr, Field

class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=6, max_length=64)
    registration_number: str = Field(min_length=2, max_length=50)
    program: str = ""
    year: int = 2

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class TokenOut(BaseModel):
    token: str
    name: str
    role: str

class ReportIn(BaseModel):
    report_date: date
    location: str = ""
    activities: str = ""
    skills_gained: str = ""
    challenges: str = ""
    solutions: str = ""
    general_comments: str = ""

class ReviewIn(BaseModel):
    comment: str = ""

class FeedbackOut(BaseModel):
    comment: str
    created_at: datetime

class ReportOut(ReportIn):
    id: int
    status: str
    student_name: str
    feedback: list[FeedbackOut] = []
