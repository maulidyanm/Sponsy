from fastapi import FastAPI

app = FastAPI(title="Sponsy API")

@app.get("/")
def root():
    return {"status": "ok", "app": "Sponsy API ready"}
