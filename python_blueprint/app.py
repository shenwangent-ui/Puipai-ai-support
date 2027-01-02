import os
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel
from typing import List, Dict

from llm_local import LocalLLMClient
from tts_local import LocalTTSClient, CACHE_DIR

app = FastAPI(title="ปุยฝ้าย AI - Local Standalone", version="1.0.0")

llm_client = LocalLLMClient()
tts_client = LocalTTSClient()

# Mount static folder for web UI
os.makedirs("static", exist_ok=True)
os.makedirs(CACHE_DIR, exist_ok=True)

app.mount("/static", StaticFiles(directory="static"), name="static")
app.mount("/audio_cache", StaticFiles(directory=CACHE_DIR), name="audio_cache")

class ChatRequest(BaseModel):
    messages: List[Dict[str, str]]
    speak: bool = True

@app.get("/")
def read_root():
    return FileResponse("static/index.html")

@app.post("/api/chat")
def chat_endpoint(req: ChatRequest):
    try:
        reply_text = llm_client.chat(req.messages)
        audio_url = None
        
        if req.speak and reply_text:
            audio_path = tts_client.synthesize(reply_text)
            filename = os.path.basename(audio_path)
            audio_url = f"/audio_cache/{filename}"

        return {
            "reply": reply_text,
            "audio_url": audio_url
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    print("🚀 กำลังเริ่มเซิร์ฟเวอร์ปุยฝ้าย AI (Local Standalone 100%)...")
    print("🌐 เปิดเว็บเบราว์เซอร์ไปที่: http://localhost:8000")
    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=True)
