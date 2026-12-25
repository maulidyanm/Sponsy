import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from tools.audience_tool import router as audience_router
from tools.brand_tool import router as brand_router
from tools.agent_tool import router as agent_router
from tools.document_tool import router as document_router

app = FastAPI(title="Sponsy API")

raw_origins = os.getenv(
    "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
)
allow_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(audience_router)
app.include_router(brand_router)
app.include_router(agent_router)
app.include_router(document_router)

@app.get("/")
def root():
    return {"status": "ok", "app": "Sponsy API ready"}