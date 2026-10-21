import sys
from app.database import SessionLocal
from app import models

email, role = sys.argv[1].lower(), sys.argv[2]
db = SessionLocal()
user = db.query(models.User).filter_by(email=email).first()
if user is None:
    print("No user with that email. Register it first.")
else:
    user.role = role
    db.commit()
    print("Done:", user.name, "is now", user.role)
