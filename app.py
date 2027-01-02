import os
import shutil
from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel
from typing import Optional

from llm_local import LocalLLMClient
from tts_local import LocalTTSClient, CACHE_DIR
from stt_local import LocalSTTClient

app = FastAPI(title="ปุยฝ้าย AI - Python Standalone 100%", version="2.1.0")

llm_client = LocalLLMClient()
tts_client = LocalTTSClient()
stt_client = LocalSTTClient()

os.makedirs("static", exist_ok=True)
os.makedirs(CACHE_DIR, exist_ok=True)
os.makedirs("uploads", exist_ok=True)

app.mount("/audio_cache", StaticFiles(directory=CACHE_DIR), name="audio_cache")

# Mount built frontend dist if available, else static
if os.path.exists("dist"):
    app.mount("/assets", StaticFiles(directory="dist/assets"), name="dist_assets")

class ChatRequest(BaseModel):
    message: str
    tone: Optional[str] = "cheerful"
    use_search: Optional[bool] = False
    speak: Optional[bool] = True

@app.get("/")
def read_root():
    if os.path.exists("dist/index.html"):
        return FileResponse("dist/index.html")
    if os.path.exists("static/index.html"):
        return FileResponse("static/index.html")
    return {"message": "PuiFai AI Backend Running"}

@app.post("/api/chat")
def chat_endpoint(req: ChatRequest):
    try:
        reply_text = llm_client.chat(req.message, tone=req.tone or "cheerful", use_search=req.use_search or False)
        audio_url = None
        
        if req.speak and reply_text:
            audio_path = tts_client.synthesize(reply_text, tone=req.tone or "cheerful")
            filename = os.path.basename(audio_path)
            audio_url = f"/audio_cache/{filename}"

        return {
            "reply": reply_text,
            "audio_url": audio_url
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/stt")
async def stt_endpoint(file: UploadFile = File(...)):
    try:
        temp_path = os.path.join("uploads", file.filename or "voice_input.webm")
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        
        transcript = stt_client.transcribe(temp_path)
        if os.path.exists(temp_path):
            os.remove(temp_path)

        return {"transcript": transcript}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 3000))
    uvicorn.run("app:app", host="0.0.0.0", port=port)
