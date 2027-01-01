export interface PythonSourceFile {
  id: string;
  label: string;
  filename: string;
  description: string;
  code: string;
}

const BT = "```";

export const PYTHON_SOURCE_FILES: PythonSourceFile[] = [
  {
    id: "server",
    label: "API Server (FastAPI)",
    filename: "puifai_api_server.py",
    description: "เซิร์ฟเวอร์ FastAPI สำหรับคุยแชทและสังเคราะห์เสียงน้องปุยฝ้าย",
    code: `import os
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from google import genai
from google.genai import types

MODEL_NAME = "PuiFai-Cheer"
CHAT_MODEL = "gemini-3.5-flash-lite"
TTS_MODEL = "gemini-3.8-flash-lite-tts"
FIXED_VOICE = "Zephyr"

app = FastAPI(title="PuiFai-Cheer API", version="1.0.0")
client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY", ""))

SYSTEM_PROMPT = (
    "คุณคือ น้องปุยฝ้าย (PuiFai-Cheer) เอไอผู้ช่วยที่น่ารัก สดใส สุภาพ อบอุ่น "
    "เก่งทั้งการเขียนโค้ด (HTML/CSS/JS/Python) และให้กำลังใจผู้ใช้เสมอ ห้ามใช้คำหยาบคาย"
)


class ChatTurn(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    message: str
    history: list[ChatTurn] = []
    tone: str = "cheerful"


@app.get("/health")
def health():
    return {"ok": True, "model": MODEL_NAME, "voice": FIXED_VOICE}


@app.post("/chat")
def chat(req: ChatRequest):
    text = req.message.strip()
    if not text:
        raise HTTPException(status_code=400, detail="กรุณาระบุข้อความ")

    history_lines = [
        f"{'ผู้ใช้' if t.role == 'user' else MODEL_NAME}: {t.content}"
        for t in req.history[-10:]
    ]
    prompt = "\\n".join(history_lines + [f"ผู้ใช้: {text}", f"{MODEL_NAME}:"])

    res = client.models.generate_content(
        model=CHAT_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            temperature=0.7,
        ),
    )
    return {"model": MODEL_NAME, "reply": (res.text or "").strip()}
`,
  },
  {
    id: "voice_cli",
    label: "คุยเสียง CLI",
    filename: "puifai_voice_cli.py",
    description: "สคริปต์คุยแชทและบันทึกเสียงพูดเป็นไฟล์ WAV บนเครื่อง",
    code: `import base64
import os
from google import genai
from google.genai import types

client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY", ""))

def ask_and_speak(prompt: str, out_wav: str = "puifai_reply.wav") -> str:
    chat = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=(
                "คุณคือน้องปุยฝ้าย (PuiFai-Cheer) พูดจาสุภาพ น่ารัก สดใส ให้กำลังใจเก่ง"
            )
        ),
    )
    reply = (chat.text or "").strip()
    print(f"น้องปุยฝ้าย: {reply}")

    tts = client.models.generate_content(
        model="gemini-3.8-flash-lite-tts",
        contents=f"Read aloud warmly in Thai: {reply}",
        config=types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name="Zephyr")
                )
            ),
        ),
    )
    part = tts.candidates[0].content.parts[0]
    audio_bytes = part.inline_data.data
    if isinstance(audio_bytes, str):
        audio_bytes = base64.b64decode(audio_bytes)
    with open(out_wav, "wb") as f:
        f.write(audio_bytes)
    return reply

if __name__ == "__main__":
    user_text = input("พิมพ์คุยกับน้องปุยฝ้าย: ")
    ask_and_speak(user_text)
`,
  },
  {
    id: "requirements",
    label: "requirements.txt",
    filename: "requirements.txt",
    description: "แพ็กเกจ Python ที่ต้องติดตั้งก่อนรันสคริปต์",
    code: `fastapi>=0.115.0
uvicorn[standard]>=0.34.0
pydantic>=2.10.0
google-genai>=1.10.0
`,
  },
  {
    id: "readme",
    label: "วิธีรัน Python",
    filename: "README_PYTHON.md",
    description: "คำสั่งติดตั้งและเปิดใช้งานโค้ด Python น้องปุยฝ้าย",
    code: `# วิธีรันน้องปุยฝ้าย (PuiFai-Cheer) ด้วย Python

1. ติดตั้งแพ็กเกจ:
${BT}bash
pip install -r requirements.txt
${BT}

2. ตั้งค่า API Key:
${BT}bash
export GEMINI_API_KEY="YOUR_KEY"
${BT}

3. เปิดเซิร์ฟเวอร์ FastAPI:
${BT}bash
uvicorn puifai_api_server:app --host 0.0.0.0 --port 8000 --reload
${BT}
`,
  },
];
