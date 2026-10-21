import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from .database import Base, engine
from . import models
from .routes import auth, reports

Base.metadata.create_all(engine)

app = FastAPI(title="e-Extension API")

# Open for development. Restrict to your real domain before going live.
app.add_middleware(CORSMiddleware, allow_origins=["*"],
                   allow_methods=["*"], allow_headers=["*"])

app.include_router(auth.router)
app.include_router(reports.router)

WEB_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "web")

@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse("/app/")

app.mount("/app", StaticFiles(directory=WEB_DIR, html=True), name="web")
