export interface TrainingScriptFile {
  filename: string;
  label: string;
  content: string;
}

const BT = "```";

export const DEFAULT_REF_VOICE_TEXT =
  "สวัสดีจ้า ปุยฝ้ายดีใจมากเลยที่ได้คุยกับเธอนะ วันนี้มีอะไรให้ช่วยบอกได้เลยค่ะ";

export const MODAL_F5_TTS_SCRIPT = `# === PuiFai F5-TTS-TH-V2 Serverless Voice Server บน Modal.com (ปิดจอมือถือได้ 24 ชม.!) ===
# ติดตั้งครั้งเดียว (ใช้คอมพิวเตอร์หรือ Google Cloud Shell ฟรี):
#   pip install modal && modal setup
#   modal volume create puifai-f5-cache
#   modal volume put puifai-f5-cache puifai_ref.wav /puifai_ref.wav
#   modal secret create puifai-secret PUIFAI_SELF_HOSTED_API_KEY=pf_live_COLAB_SECRET_KEY
#   modal deploy modal_f5_tts.py
#
# เสร็จแล้วนำ URL ที่ได้ (https://...modal.run) ไปใส่ใน Render > Environment:
#   PUIFAI_SELF_HOSTED_TTS_URL=https://...modal.run
#   PUIFAI_SELF_HOSTED_API_KEY=pf_live_COLAB_SECRET_KEY
# แล้วปิดหน้าจอ/คอมพิวเตอร์ได้เลย ระบบจะปลุก GPU เฉพาะตอนกดฟังเสียงและพักตัวเองอัตโนมัติค่ะ

import os
import re
import subprocess
import tempfile
import modal

REF_TEXT = "${DEFAULT_REF_VOICE_TEXT}"
CACHE_DIR = "/cache"
REF_SRC = f"{CACHE_DIR}/puifai_ref.wav"
REF_24K = "/tmp/puifai_ref_24k.wav"

app = modal.App("puifai-f5-tts")
volume = modal.Volume.from_name("puifai-f5-cache", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "git")
    .pip_install(
        "torch==2.4.0",
        "torchaudio==2.4.0",
        extra_index_url="https://download.pytorch.org/whl/cu124",
    )
    .pip_install("f5-tts-th", "soundfile", "fastapi[standard]")
    .env({"HF_HOME": f"{CACHE_DIR}/hf"})
)

THAI_DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"]
TECH_MAP = {
    "puifai-cheer": "ปุยฝ้าย เชียร์",
    "puifai": "ปุยฝ้าย",
    "zephyr": "เซเฟอร์",
    "python": "ไพธอน",
    "html": "เอชทีเอ็มแอล",
    "css": "ซีเอสเอส",
    "javascript": "จาวาสคริปต์",
    "typescript": "ไทป์สคริปต์",
    "react": "รีแอค",
    "render": "เรนเดอร์",
    "modal": "โมดัล",
    "colab": "โคแล็บ",
    "github": "กิตฮับ",
    "api": "เอพีไอ",
    "ai": "เอไอ",
    "gpu": "จีพียู",
    "app": "แอป",
    "ok": "โอเค",
}


def int_to_thai(n: int) -> str:
    if n == 0:
        return "ศูนย์"
    if n < 0:
        return "ลบ" + int_to_thai(-n)
    units = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"]
    if n >= 1_000_000:
        return int_to_thai(n // 1_000_000) + "ล้าน" + (int_to_thai(n % 1_000_000) if n % 1_000_000 else "")
    s = str(n)
    out = []
    for i, ch in enumerate(s):
        d, pos = int(ch), len(s) - i - 1
        if d == 0:
            continue
        if pos == 0 and d == 1 and len(s) > 1:
            out.append("เอ็ด")
        elif pos == 1 and d == 2:
            out.append("ยี่สิบ")
        elif pos == 1 and d == 1:
            out.append("สิบ")
        else:
            out.append(THAI_DIGITS[d] + units[pos])
    return "".join(out)


def normalize_thai(text: str) -> str:
    out = text
    for eng, th in TECH_MAP.items():
        out = re.sub(rf"\\b{re.escape(eng)}\\b", f" {th} ", out, flags=re.IGNORECASE)
    out = re.sub(r"\\d+\\.\\d+", lambda m: "จุด".join(int_to_thai(int(p)) for p in m.group(0).split(".")), out)
    out = re.sub(r"\\d+", lambda m: int_to_thai(int(m.group(0))), out)
    out = re.sub(r"[^ก-๙\\s]", " ", out)
    return re.sub(r"\\s+", " ", out).strip()


@app.cls(
    image=image,
    gpu="T4",
    volumes={CACHE_DIR: volume},
    secrets=[modal.Secret.from_name("puifai-secret")],
    scaledown_window=180,
    min_containers=0,
)
class PuiFaiVoiceApi:
    @modal.enter()
    def load_model(self):
        volume.reload()
        if not os.path.exists(REF_SRC):
            raise RuntimeError(
                "ไม่พบ /cache/puifai_ref.wav — กรุณาอัปโหลดก่อนด้วยคำสั่ง: "
                "modal volume put puifai-f5-cache puifai_ref.wav /puifai_ref.wav"
            )
        subprocess.run(
            [
                "ffmpeg", "-y", "-i", REF_SRC,
                "-ac", "1", "-ar", "24000",
                "-af", "silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_threshold=-45dB",
                REF_24K,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        from f5_tts_th.tts import TTS

        self.tts = TTS(model="v2")
        volume.commit()

    @modal.asgi_app()
    def web(self):
        from fastapi import FastAPI, Header, HTTPException
        from fastapi.responses import Response
        from pydantic import BaseModel
        import soundfile as sf

        api = FastAPI(title="PuiFai F5-TTS-TH-V2 (Modal)")

        class TtsBody(BaseModel):
            text: str

        @api.get("/health")
        def health():
            return {"ok": True, "mode": "tts_only", "ttsGpuModel": "VIZINTZOR/F5-TTS-TH-V2"}

        @api.post("/")
        @api.post("/api/v1/tts")
        def tts_route(body: TtsBody, authorization: str | None = Header(default=None)):
            expected = os.environ.get("PUIFAI_SELF_HOSTED_API_KEY", "").strip()
            if expected and authorization != f"Bearer {expected}":
                raise HTTPException(status_code=401, detail="Invalid API key")

            raw_text = body.text.strip()
            if not raw_text:
                raise HTTPException(status_code=400, detail="Missing text")

            clean_text = normalize_thai(raw_text) or "ปุยฝ้ายพร้อมช่วยแล้วค่ะ"
            wav = self.tts.infer(
                ref_audio=REF_24K,
                ref_text=REF_TEXT,
                gen_text=clean_text,
                step=32,
                cfg=2.0,
                speed=1.0,
            )

            fd, out_wav = tempfile.mkstemp(suffix=".wav")
            os.close(fd)
            try:
                sf.write(out_wav, wav, 24000)
                with open(out_wav, "rb") as f:
                    audio_bytes = f.read()
            finally:
                if os.path.exists(out_wav):
                    os.remove(out_wav)

            return Response(content=audio_bytes, media_type="audio/wav")

        return api
`;

export const COLAB_F5_TTS_SCRIPT = `# === สร้างเสียงพูดปุยฝ้ายสไตล์ Zephyr ด้วย F5-TTS-TH-V2 (Zero-Shot Reference Cloning) ===
# เปิด Google Colab > Runtime > Change runtime type > T4 GPU ก่อนกดรันนะคะ
!pip -q install f5-tts-th soundfile fastapi uvicorn nest-asyncio pydantic
!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared && chmod +x /usr/local/bin/cloudflared

import os, re, subprocess, tempfile, threading, time, urllib.request, json
import soundfile as sf
from IPython.display import Audio, display

# 1) ข้อความต้นฉบับต้องตรงกับไฟล์เสียงอ้างอิง puifai_ref.wav แบบคำต่อคำ
REF_TEXT = "${DEFAULT_REF_VOICE_TEXT}"
REF_RAW = "puifai_ref_raw.wav"
REF_WAV = "puifai_ref_24k.wav"

# ตั้งค่าเชื่อมเข้าเว็บ Render อัตโนมัติ (โหมด voice-only: แชท/STT ใช้ระบบ 24 ชม. เดิม)
PUIFAI_APP_URL = "https://puipai-ai-support.onrender.com"
PUIFAI_SELF_HOSTED_API_KEY = "pf_live_COLAB_SECRET_KEY"
PORT = 8899

# 2) อัปโหลดไฟล์เสียงต้นแบบ puifai_ref.wav ที่ดาวน์โหลดจากหน้าแอป
if not os.path.exists("puifai_ref.wav"):
    try:
        from google.colab import files
        print("กรุณาเลือกไฟล์เสียงต้นแบบ puifai_ref.wav (ความยาวแนะนำ 2-8 วินาที)")
        uploaded = files.upload()
        first_name = next(iter(uploaded.keys()))
        os.rename(first_name, REF_RAW)
    except Exception as e:
        raise RuntimeError(f"ไม่พบไฟล์เสียงต้นแบบ puifai_ref.wav: {e}")
else:
    REF_RAW = "puifai_ref.wav"

# แปลงเป็น WAV mono 24kHz และตัดเงียบหัว-ท้ายเล็กน้อยเพื่อให้โคลนน้ำเสียงได้แม่นที่สุด
subprocess.run(
    [
        "ffmpeg", "-y", "-i", REF_RAW,
        "-ac", "1", "-ar", "24000",
        "-af", "silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_threshold=-45dB",
        REF_WAV,
    ],
    check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
)

# 3) โหลดโมเดล VIZINTZOR/F5-TTS-TH-V2
from f5_tts_th.tts import TTS
print("กำลังโหลดโมเดล F5-TTS-TH-V2 ...")
tts = TTS(model="v2")

THAI_DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"]
TECH_MAP = {
    "puifai-cheer": "ปุยฝ้าย เชียร์",
    "puifai": "ปุยฝ้าย",
    "zephyr": "เซเฟอร์",
    "python": "ไพธอน",
    "html": "เอชทีเอ็มแอล",
    "css": "ซีเอสเอส",
    "javascript": "จาวาสคริปต์",
    "typescript": "ไทป์สคริปต์",
    "react": "รีแอค",
    "render": "เรนเดอร์",
    "colab": "โคแล็บ",
    "api": "เอพีไอ",
    "ai": "เอไอ",
    "gpu": "จีพียู",
    "app": "แอป",
    "ok": "โอเค",
}

def int_to_thai(n: int) -> str:
    if n == 0: return "ศูนย์"
    if n < 0: return "ลบ" + int_to_thai(-n)
    units = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"]
    if n >= 1000000:
        return int_to_thai(n // 1000000) + "ล้าน" + (int_to_thai(n % 1000000) if n % 1000000 else "")
    s = str(n)
    out = []
    for i, ch in enumerate(s):
        d, pos = int(ch), len(s) - i - 1
        if d == 0: continue
        if pos == 0 and d == 1 and len(s) > 1: out.append("เอ็ด")
        elif pos == 1 and d == 2: out.append("ยี่สิบ")
        elif pos == 1 and d == 1: out.append("สิบ")
        else: out.append(THAI_DIGITS[d] + units[pos])
    return "".join(out)

def normalize_thai(text: str) -> str:
    out = text
    for eng, th in TECH_MAP.items():
        out = re.sub(rf"\\b{re.escape(eng)}\\b", f" {th} ", out, flags=re.IGNORECASE)
    out = re.sub(r"\\d+\\.\\d+", lambda m: "จุด".join(int_to_thai(int(p)) for p in m.group(0).split(".")), out)
    out = re.sub(r"\\d+", lambda m: int_to_thai(int(m.group(0))), out)
    out = re.sub(r"[^ก-๙\\s]", " ", out)
    return re.sub(r"\\s+", " ", out).strip()

def synthesize_f5(text: str, speed: float = 1.0) -> bytes:
    clean_text = normalize_thai(text) or "ปุยฝ้ายพร้อมช่วยแล้วค่ะ"
    wav = tts.infer(
        ref_audio=REF_WAV,
        ref_text=REF_TEXT,
        gen_text=clean_text,
        step=32,
        cfg=2.0,
        speed=speed,
    )
    fd, out_wav = tempfile.mkstemp(suffix=".wav")
    os.close(fd)
    try:
        sf.write(out_wav, wav, 24000)
        with open(out_wav, "rb") as f:
            return f.read()
    finally:
        if os.path.exists(out_wav):
            os.remove(out_wav)

# 4) ทดสอบสร้างเสียงจริงทันที 1 ประโยคให้ฟังก่อน!
test_bytes = synthesize_f5("สวัสดีค่ะ นี่คือเสียงสังเคราะห์ของน้องปุยฝ้ายที่ใช้เสียงต้นแบบเซเฟอร์เลยนะคะ ลองฟังดูว่าน่ารักถูกใจไหม")
with open("puifai_f5_test.wav", "wb") as f:
    f.write(test_bytes)
print("ตัวอย่างเสียงปุยฝ้าย (F5-TTS-TH-V2):")
display(Audio("puifai_f5_test.wav"))

# 5) เปิดเป็นเซิร์ฟเวอร์ TTS-Only เชื่อมเข้าเว็บ Render อัตโนมัติ
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel
import nest_asyncio, uvicorn

os.system("pkill -f cloudflared >/dev/null 2>&1 || true")
nest_asyncio.apply()
app = FastAPI(title="PuiFai F5-TTS-TH-V2 Voice Worker")

class TtsReq(BaseModel):
    text: str

@app.get("/health")
def health():
    return {
        "ok": True,
        "mode": "tts_only",
        "ttsGpuModel": "VIZINTZOR/F5-TTS-TH-V2",
    }

@app.post("/api/v1/tts")
def tts_api(payload: TtsReq, authorization: str | None = Header(default=None)):
    if PUIFAI_SELF_HOSTED_API_KEY and authorization != f"Bearer {PUIFAI_SELF_HOSTED_API_KEY}":
        raise HTTPException(status_code=401, detail="Invalid API key")
    audio = synthesize_f5(payload.text)
    return Response(content=audio, media_type="audio/wav")

def run_server():
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="warning")

threading.Thread(target=run_server, daemon=True).start()
time.sleep(2)

tunnel_proc = subprocess.Popen(
    ["cloudflared", "tunnel", "--url", f"http://127.0.0.1:{PORT}"],
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
)
public_url = None
for line in tunnel_proc.stdout:
    m = re.search(r"https://[a-z0-9-]+\\.trycloudflare\\.com", line)
    if m:
        public_url = m.group(0)
        break

if public_url:
    print(f"F5-TTS Tunnel URL: {public_url}")
    req = urllib.request.Request(
        f"{PUIFAI_APP_URL}/api/v1/internal/register-worker",
        data=json.dumps({"baseUrl": public_url}).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {PUIFAI_SELF_HOSTED_API_KEY}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            print("เชื่อมต่อเสียง F5-TTS-TH-V2 เข้าเว็บสำเร็จ:", r.read().decode("utf-8"))
    except Exception as reg_err:
        print("เชื่อมต่ออัตโนมัติไม่สำเร็จ:", reg_err)
        print(f"PUIFAI_SELF_HOSTED_TTS_URL={public_url}/api/v1/tts")
`;

export const COLAB_ONE_CELL_SCRIPT = `# === 1) รันโค้ดช่องนี้ใน Google Colab (เปิด Runtime > Change runtime type > T4 GPU ก่อนนะคะ) ===
!pip -q install -U "edge-tts>=7.3.0"
!pip -q install peft bitsandbytes fastapi uvicorn faster-whisper nest-asyncio
!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared && chmod +x /usr/local/bin/cloudflared

import json, os, re, subprocess, threading, time, urllib.request

PORT = 8899  # ใช้พอร์ตเฉพาะ 8899 (เลี่ยงพอร์ต 8080 ของระบบ Colab เอง)

# ปิดโปรเซสเก่าบนพอร์ต 8899 เพื่อคืน VRAM และกันพอร์ตชน
os.system("pkill -f 'serve_puifai_api:app' >/dev/null 2>&1 || true")
os.system("pkill -f cloudflared >/dev/null 2>&1 || true")
os.system(f"fuser -k {PORT}/tcp >/dev/null 2>&1 || true")
time.sleep(1)

# ตั้งคีย์และ URL ของเว็บ Render (ตั้งคีย์ PUIFAI_SELF_HOSTED_API_KEY ใน Render แค่ครั้งเดียว ไม่ต้องก๊อป Env ใหม่อีกเลย!)
os.environ["PUIFAI_APP_URL"] = "https://puipai-ai-support.onrender.com"
os.environ["PUIFAI_SELF_HOSTED_API_KEY"] = "pf_live_COLAB_SECRET_KEY"
os.environ["PUIFAI_BASE_MODEL"] = "Qwen/Qwen2.5-7B-Instruct"  # 4-bit ใช้ ~5.5GB VRAM รันลื่นบน T4 15GB และภาษาไทยเก่งกว่า 3B มาก
os.environ["PUIFAI_TTS_ENGINE"] = "auto"  # auto = Neural Bright + Local GPU VITS Backup (ไม่ใช้ gTTS หุ่นยนต์เด็ดขาด)

# เขียนไฟล์เซิร์ฟเวอร์ serve_puifai_api.py (ตัด Gemini ออก 100%: Qwen 7B + PuiFai Neural Voice + Whisper)
with open("serve_puifai_api.py", "w", encoding="utf-8") as f:
    f.write(r'''import base64, os, re, subprocess, tempfile, wave
import edge_tts
import numpy as np
from fastapi import FastAPI, Header, HTTPException
from faster_whisper import WhisperModel
from peft import PeftModel
from pydantic import BaseModel
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, VitsModel

BASE_MODEL = os.environ.get("PUIFAI_BASE_MODEL", "Qwen/Qwen2.5-7B-Instruct")
TTS_GPU_MODEL = os.environ.get("PUIFAI_TTS_GPU_MODEL", "VIZINTZOR/MMS-TTS-THAI-FEMALEV2")
TTS_ENGINE = os.environ.get("PUIFAI_TTS_ENGINE", "auto").strip().lower()
LORA_PATH = os.environ.get("PUIFAI_MODEL_PATH", "./puifai-cheer-lora")
INTERNAL_API_KEY = os.environ.get("PUIFAI_SELF_HOSTED_API_KEY", "").strip()

app = FastAPI(title="PuiFai Self-Hosted GPU Server")

print(f"Loading open-source LLM: {BASE_MODEL} ...")
tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL, trust_remote_code=True)
bnb_config = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_compute_dtype=torch.float16) if torch.cuda.is_available() else None
base_model = AutoModelForCausalLM.from_pretrained(
    BASE_MODEL,
    quantization_config=bnb_config,
    dtype=torch.float16 if torch.cuda.is_available() else torch.float32,
    device_map="auto",
    trust_remote_code=True,
)
if os.path.exists(os.path.join(LORA_PATH, "adapter_config.json")):
    print(f"Applying PuiFai QLoRA adapter from {LORA_PATH}")
    model = PeftModel.from_pretrained(base_model, LORA_PATH)
else:
    model = base_model
model.eval()

tts_tokenizer = None
tts_model = None
try:
    print(f"Loading local GPU Thai Neural Female TTS: {TTS_GPU_MODEL} ...")
    tts_tokenizer = AutoTokenizer.from_pretrained(TTS_GPU_MODEL)
    tts_model = VitsModel.from_pretrained(TTS_GPU_MODEL)
    if torch.cuda.is_available():
        tts_model = tts_model.to("cuda")
    tts_model.eval()
except Exception as tts_load_err:
    print(f"Warning: Local GPU TTS failed to preload: {tts_load_err}")

print("Loading Whisper STT model (CPU int8, zero cuDNN issues) ...")
whisper = WhisperModel("small", device="cpu", compute_type="int8")

THAI_DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"]
TECH_WORD_MAP = {
    "puifai-cheer": "ปุยฝ้าย เชียร์",
    "puifai": "ปุยฝ้าย",
    "cheer": "เชียร์",
    "python": "ไพธอน",
    "html": "เอชทีเอ็มแอล",
    "css": "ซีเอสเอส",
    "javascript": "จาวาสคริปต์",
    "typescript": "ไทป์สคริปต์",
    "react": "รีแอค",
    "render": "เรนเดอร์",
    "colab": "โคแล็บ",
    "github": "กิตฮับ",
    "api": "เอพีไอ",
    "ai": "เอไอ",
    "gpu": "จีพียู",
    "app": "แอป",
    "ok": "โอเค",
}

def int_to_thai(n: int) -> str:
    if n == 0:
        return "ศูนย์"
    if n < 0:
        return "ลบ" + int_to_thai(-n)
    units = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน", "ล้าน"]
    if n >= 1000000:
        return int_to_thai(n // 1000000) + "ล้าน" + (int_to_thai(n % 1000000) if n % 1000000 else "")
    s = str(n)
    out = []
    length = len(s)
    for i, ch in enumerate(s):
        d = int(ch)
        pos = length - i - 1
        if d == 0:
            continue
        if pos == 0 and d == 1 and length > 1:
            out.append("เอ็ด")
        elif pos == 1 and d == 2:
            out.append("ยี่สิบ")
        elif pos == 1 and d == 1:
            out.append("สิบ")
        else:
            out.append(THAI_DIGITS[d] + units[pos])
    return "".join(out)

def normalize_thai_for_vits(text: str) -> str:
    out = text
    for eng, th in TECH_WORD_MAP.items():
        out = re.sub(rf"\\b{re.escape(eng)}\\b", f" {th} ", out, flags=re.IGNORECASE)
    out = re.sub(r"\\d+\\.\\d+", lambda m: "จุด".join(int_to_thai(int(p)) for p in m.group(0).split(".")), out)
    out = re.sub(r"\\d+", lambda m: int_to_thai(int(m.group(0))), out)
    out = re.sub(r"[^ก-๙\\s]", " ", out)
    return re.sub(r"\\s+", " ", out).strip()

def shape_puifai_audio(in_path: str, pitch_factor: float = 1.045) -> bytes:
    fd_out, out_path = tempfile.mkstemp(suffix=".mp3")
    os.close(fd_out)
    try:
        tempo = round(1.0 / pitch_factor, 4)
        af = (
            f"aresample=24000,asetrate=24000*{pitch_factor},aresample=24000,atempo={tempo},"
            "highpass=f=85,equalizer=f=3200:width_type=o:width=1.4:g=2.2,dynaudnorm"
        )
        subprocess.run(
            ["ffmpeg", "-y", "-i", in_path, "-af", af, "-ar", "24000", "-ac", "1", "-b:a", "128k", out_path],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        with open(out_path, "rb") as f:
            return f.read()
    finally:
        if os.path.exists(out_path):
            os.remove(out_path)

def synthesize_local_gpu_vits(text: str) -> bytes:
    if tts_model is None or tts_tokenizer is None:
        raise RuntimeError("Local GPU VITS model is not loaded")
    clean_thai = normalize_thai_for_vits(text)
    if not clean_thai:
        clean_thai = "ปุยฝ้ายพร้อมช่วยแล้วค่ะ"
    inputs = tts_tokenizer(clean_thai, return_tensors="pt")
    if torch.cuda.is_available():
        inputs = {k: v.to("cuda") for k, v in inputs.items()}
    with torch.no_grad():
        waveform = tts_model(**inputs).waveform[0].detach().cpu().numpy()
    pcm16 = (np.clip(waveform, -1.0, 1.0) * 32767.0).astype(np.int16)
    fd_wav, raw_wav = tempfile.mkstemp(suffix=".wav")
    os.close(fd_wav)
    try:
        with wave.open(raw_wav, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(int(tts_model.config.sampling_rate))
            wf.writeframes(pcm16.tobytes())
        return shape_puifai_audio(raw_wav, pitch_factor=1.055)
    finally:
        if os.path.exists(raw_wav):
            os.remove(raw_wav)

def verify_key(authorization: str | None):
    if not INTERNAL_API_KEY:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer key")
    if authorization[7:].strip() != INTERNAL_API_KEY:
        raise HTTPException(status_code=403, detail="Invalid internal key")

class ChatTurn(BaseModel):
    role: str
    content: str

class ChatPayload(BaseModel):
    message: str = ""
    history: list[ChatTurn] = []
    messages: list[ChatTurn] | None = None
    tone: str = "cheerful"
    systemPrompt: str | None = None

class TtsPayload(BaseModel):
    text: str
    voice: str = "Zephyr"

class SttPayload(BaseModel):
    audioBase64: str
    mimeType: str = "audio/webm"

@app.get("/health")
def health():
    return {
        "ok": True,
        "model": BASE_MODEL,
        "ttsGpuModel": TTS_GPU_MODEL if tts_model is not None else None,
        "loraLoaded": os.path.exists(os.path.join(LORA_PATH, "adapter_config.json")),
    }

@app.post("/api/v1/chat")
def chat_endpoint(payload: ChatPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
    if payload.messages:
        msgs = [{"role": m.role, "content": m.content} for m in payload.messages]
    else:
        msgs = []
        if payload.systemPrompt:
            msgs.append({"role": "system", "content": payload.systemPrompt})
        for t in payload.history[-12:]:
            msgs.append({"role": t.role, "content": t.content})
        msgs.append({"role": "user", "content": payload.message})

    prompt = tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
    inputs = tokenizer(prompt, return_tensors="pt").to(model.device)
    with torch.no_grad():
        out = model.generate(**inputs, max_new_tokens=900, temperature=0.7, repetition_penalty=1.08, do_sample=True)
    reply = tokenizer.decode(out[0][inputs["input_ids"].shape[-1]:], skip_special_tokens=True).strip()
    return {"model": "PuiFai-Cheer", "reply": reply}

@app.post("/api/v1/tts")
async def tts_endpoint(payload: TtsPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
    audio_bytes = b""
    engine_used = ""

    if TTS_ENGINE != "local_gpu":
        fd_raw, raw_mp3 = tempfile.mkstemp(suffix=".mp3")
        os.close(fd_raw)
        try:
            comm = edge_tts.Communicate(
                payload.text,
                voice="th-TH-PremwadeeNeural",
                pitch="+18Hz",
                rate="+6%",
            )
            await comm.save(raw_mp3)
            if os.path.getsize(raw_mp3) > 0:
                audio_bytes = shape_puifai_audio(raw_mp3, pitch_factor=1.04)
                engine_used = "puifai-neural-bright"
        except Exception as edge_err:
            print(f"Edge neural TTS skipped ({edge_err}); switching to local GPU VITS")
            audio_bytes = b""
        finally:
            if os.path.exists(raw_mp3):
                os.remove(raw_mp3)

    if not audio_bytes:
        try:
            audio_bytes = synthesize_local_gpu_vits(payload.text)
            engine_used = "puifai-vits-gpu"
        except Exception as err:
            raise HTTPException(status_code=503, detail=f"TTS unavailable: {err}")

    return {
        "audioBase64": base64.b64encode(audio_bytes).decode("ascii"),
        "audioMimeType": "audio/mpeg",
        "engine": engine_used,
    }

@app.post("/api/v1/stt")
def stt_endpoint(payload: SttPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
    raw = base64.b64decode(payload.audioBase64)
    mime = (payload.mimeType or "").lower()
    suffix = ".mp4" if "mp4" in mime or "m4a" in mime else ".wav" if "wav" in mime else ".ogg" if "ogg" in mime else ".webm"
    fd_in, in_path = tempfile.mkstemp(suffix=suffix)
    fd_wav, wav_path = tempfile.mkstemp(suffix=".wav")
    os.close(fd_in)
    os.close(fd_wav)
    try:
        with open(in_path, "wb") as f:
            f.write(raw)
        subprocess.run(
            ["ffmpeg", "-y", "-i", in_path, "-ar", "16000", "-ac", "1", "-f", "wav", wav_path],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        with wave.open(wav_path, "rb") as wf:
            pcm = wf.readframes(wf.getnframes())
        audio_np = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
        if audio_np.size == 0:
            return {"transcript": ""}
        segments, _ = whisper.transcribe(audio_np, language="th", vad_filter=False)
        text = "".join(s.text for s in segments).strip()
        return {"transcript": text}
    except Exception as err:
        raise HTTPException(status_code=500, detail=f"STT error: {err}")
    finally:
        for p in (in_path, wav_path):
            if os.path.exists(p):
                os.remove(p)
''')

api_proc = subprocess.Popen(
    ["uvicorn", "serve_puifai_api:app", "--host", "127.0.0.1", "--port", str(PORT), "--log-level", "info"]
)

# รอจนโมเดลและเซิร์ฟเวอร์บนพอร์ต 8899 พร้อมใช้งานจริงก่อนเปิดอุโมงค์
print("Waiting for PuiFai GPU server to become ready ...")
for _ in range(180):
    if api_proc.poll() is not None:
        raise RuntimeError("uvicorn stopped unexpectedly — check logs above")
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=2) as r:
            if r.status == 200:
                print("Server ready!")
                break
    except Exception:
        time.sleep(2)
else:
    raise RuntimeError("Server did not start in time")

def register_worker(tunnel_url, retries=12):
    app_url = os.environ["PUIFAI_APP_URL"].rstrip("/")
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(
                f"{app_url}/api/v1/internal/register-worker",
                data=json.dumps({"baseUrl": tunnel_url}).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {os.environ['PUIFAI_SELF_HOSTED_API_KEY']}",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as err:
            last_err = err
            if attempt < retries - 1:
                time.sleep(4)
    raise last_err

def start_heartbeat(tunnel_url, tunnel_proc):
    def _loop():
        while tunnel_proc.poll() is None and api_proc.poll() is None:
            time.sleep(45)
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=3).read()
            except Exception:
                pass
            try:
                register_worker(tunnel_url, retries=2)
            except Exception:
                pass
    threading.Thread(target=_loop, daemon=True).start()

while api_proc.poll() is None:
    proc = subprocess.Popen(
        ["/usr/local/bin/cloudflared", "tunnel", "--url", f"http://127.0.0.1:{PORT}"],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
    )
    registered = False
    for line in proc.stdout:
        m = re.search(r"https://[a-z0-9-]+\\.trycloudflare\\.com", line)
        if m and not registered:
            url = m.group(0)
            registered = True
            start_heartbeat(url, proc)
            try:
                res = register_worker(url)
                print(f"\\n✅ เชื่อมต่อ Colab เข้า {os.environ['PUIFAI_APP_URL']} อัตโนมัติสำเร็จแล้วค่ะ! ({url})")
                print("🎉 เปิดหน้าเว็บคุยกับน้องปุยฝ้ายได้เลย (เปิดหน้า Colab นี้ทิ้งไว้ระหว่างใช้งานนะคะ)\\n")
            except Exception as err:
                print(f"\\n⚠️ เชื่อมต่ออัตโนมัติรอบแรกไม่สำเร็จ ({err}) — ระบบจะลองเชื่อมใหม่อัตโนมัติทุก 45 วิ หรือตรวจ PUIFAI_SELF_HOSTED_API_KEY ใน Render")
                print(f"ลิงก์สำรอง: {url}\\n")
        if proc.poll() is not None:
            break
    print("Cloudflare tunnel closed — reconnecting automatically in 3s ...")
    time.sleep(3)
`;

export const TRAINING_FILES: TrainingScriptFile[] = [
  {
    filename: "colab_puifai_launcher.py",
    label: "สคริปต์รันบน Google Colab T4 ทันทีในช่องเดียว (ตัด Gemini ออก 100% + ได้ลิงก์เชื่อม Render)",
    content: COLAB_ONE_CELL_SCRIPT,
  },
  {
    filename: "train_puifai_lora.py",
    label: "สคริปต์เทรน QLoRA 4-bit จากไฟล์ .jsonl (รองรับ Google Colab T4 15GB ฟรี)",
    content: `import argparse
from datasets import load_dataset
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, TrainingArguments
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
from trl import SFTTrainer
import torch


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="puifai-training.jsonl", help="Path to .jsonl file")
    parser.add_argument("--base_model", default="Qwen/Qwen2.5-3B-Instruct")
    parser.add_argument("--output_dir", default="./puifai-cheer-lora")
    parser.add_argument("--epochs", type=int, default=3)
    args = parser.parse_args()

    tokenizer = AutoTokenizer.from_pretrained(args.base_model, trust_remote_code=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    bnb_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.float16,
    )
    model = AutoModelForCausalLM.from_pretrained(
        args.base_model,
        quantization_config=bnb_config,
        device_map="auto",
        trust_remote_code=True,
    )
    model = prepare_model_for_kbit_training(model)

    lora = LoraConfig(
        r=16,
        lora_alpha=32,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
    )
    model = get_peft_model(model, lora)

    dataset = load_dataset("json", data_files=args.data, split="train")

    def format_row(example):
        return {
            "text": tokenizer.apply_chat_template(
                example["messages"], tokenize=False, add_generation_prompt=False
            )
        }

    formatted = dataset.map(format_row)

    trainer = SFTTrainer(
        model=model,
        train_dataset=formatted,
        dataset_text_field="text",
        max_seq_length=1536,
        args=TrainingArguments(
            output_dir=args.output_dir,
            per_device_train_batch_size=2,
            gradient_accumulation_steps=4,
            num_train_epochs=args.epochs,
            learning_rate=2e-4,
            logging_steps=5,
            save_strategy="epoch",
            fp16=torch.cuda.is_available(),
        ),
    )
    trainer.train()
    model.save_pretrained(args.output_dir)
    tokenizer.save_pretrained(args.output_dir)
    print(f"Saved PuiFai LoRA adapter to {args.output_dir}")


if __name__ == "__main__":
    main()
`,
  },
  {
    filename: "serve_puifai_api.py",
    label: "เซิร์ฟเวอร์ FastAPI ครบ แชท + เสียงไทยปุยฝ้าย + ถอดเสียง (Qwen + VITS GPU + Whisper)",
    content: `import base64
import os
import re
import subprocess
import tempfile
import wave
import edge_tts
import numpy as np
from fastapi import FastAPI, Header, HTTPException
from faster_whisper import WhisperModel
from peft import PeftModel
from pydantic import BaseModel
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, VitsModel

BASE_MODEL = os.environ.get("PUIFAI_BASE_MODEL", "Qwen/Qwen2.5-7B-Instruct")
ENABLE_LLM = os.environ.get("PUIFAI_ENABLE_LLM", "1").strip().lower() not in ("0", "false", "no")
TTS_GPU_MODEL = os.environ.get("PUIFAI_TTS_GPU_MODEL", "VIZINTZOR/MMS-TTS-THAI-FEMALEV2")
TTS_ENGINE = os.environ.get("PUIFAI_TTS_ENGINE", "auto").strip().lower()
WHISPER_SIZE = os.environ.get("PUIFAI_WHISPER_SIZE", "small").strip() or "small"
LORA_PATH = os.environ.get("PUIFAI_MODEL_PATH", "./puifai-cheer-lora")
INTERNAL_API_KEY = os.environ.get("PUIFAI_SELF_HOSTED_API_KEY", "").strip()

app = FastAPI(title="PuiFai Self-Hosted Server")

tokenizer = None
model = None
if ENABLE_LLM:
    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL, trust_remote_code=True)
    bnb_config = (
        BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_compute_dtype=torch.float16)
        if torch.cuda.is_available()
        else None
    )
    base_model = AutoModelForCausalLM.from_pretrained(
        BASE_MODEL,
        quantization_config=bnb_config,
        dtype=torch.float16 if torch.cuda.is_available() else torch.float32,
        device_map="auto" if torch.cuda.is_available() else None,
        trust_remote_code=True,
    )
    if os.path.exists(os.path.join(LORA_PATH, "adapter_config.json")):
        model = PeftModel.from_pretrained(base_model, LORA_PATH)
    else:
        model = base_model
    model.eval()
else:
    print("PUIFAI_ENABLE_LLM=0: Running in lightweight 24/7 Voice (TTS) + Whisper (STT) mode.")

tts_tokenizer = None
tts_model = None
try:
    tts_tokenizer = AutoTokenizer.from_pretrained(TTS_GPU_MODEL)
    tts_model = VitsModel.from_pretrained(TTS_GPU_MODEL)
    if torch.cuda.is_available():
        tts_model = tts_model.to("cuda")
    tts_model.eval()
except Exception as tts_load_err:
    print(f"Warning: Local VITS TTS failed to preload: {tts_load_err}")

whisper = WhisperModel(WHISPER_SIZE, device="cpu", compute_type="int8")

THAI_DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"]
TECH_WORD_MAP = {
    "puifai-cheer": "ปุยฝ้าย เชียร์",
    "puifai": "ปุยฝ้าย",
    "cheer": "เชียร์",
    "python": "ไพธอน",
    "html": "เอชทีเอ็มแอล",
    "css": "ซีเอสเอส",
    "javascript": "จาวาสคริปต์",
    "typescript": "ไทป์สคริปต์",
    "react": "รีแอค",
    "render": "เรนเดอร์",
    "colab": "โคแล็บ",
    "github": "กิตฮับ",
    "api": "เอพีไอ",
    "ai": "เอไอ",
    "gpu": "จีพียู",
    "app": "แอป",
    "ok": "โอเค",
}


def int_to_thai(n: int) -> str:
    if n == 0:
        return "ศูนย์"
    if n < 0:
        return "ลบ" + int_to_thai(-n)
    units = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน", "ล้าน"]
    if n >= 1000000:
        return int_to_thai(n // 1000000) + "ล้าน" + (int_to_thai(n % 1000000) if n % 1000000 else "")
    s = str(n)
    out = []
    length = len(s)
    for i, ch in enumerate(s):
        d = int(ch)
        pos = length - i - 1
        if d == 0:
            continue
        if pos == 0 and d == 1 and length > 1:
            out.append("เอ็ด")
        elif pos == 1 and d == 2:
            out.append("ยี่สิบ")
        elif pos == 1 and d == 1:
            out.append("สิบ")
        else:
            out.append(THAI_DIGITS[d] + units[pos])
    return "".join(out)


def normalize_thai_for_vits(text: str) -> str:
    out = text
    for eng, th in TECH_WORD_MAP.items():
        out = re.sub(rf"\\b{re.escape(eng)}\\b", f" {th} ", out, flags=re.IGNORECASE)
    out = re.sub(r"\\d+\\.\\d+", lambda m: "จุด".join(int_to_thai(int(p)) for p in m.group(0).split(".")), out)
    out = re.sub(r"\\d+", lambda m: int_to_thai(int(m.group(0))), out)
    out = re.sub(r"[^ก-๙\\s]", " ", out)
    return re.sub(r"\\s+", " ", out).strip()


def shape_puifai_audio(in_path: str, pitch_factor: float = 1.045) -> bytes:
    fd_out, out_path = tempfile.mkstemp(suffix=".mp3")
    os.close(fd_out)
    try:
        tempo = round(1.0 / pitch_factor, 4)
        af = (
            f"aresample=24000,asetrate=24000*{pitch_factor},aresample=24000,atempo={tempo},"
            "highpass=f=85,equalizer=f=3200:width_type=o:width=1.4:g=2.2,dynaudnorm"
        )
        subprocess.run(
            ["ffmpeg", "-y", "-i", in_path, "-af", af, "-ar", "24000", "-ac", "1", "-b:a", "128k", out_path],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        with open(out_path, "rb") as f:
            return f.read()
    finally:
        if os.path.exists(out_path):
            os.remove(out_path)


def synthesize_local_gpu_vits(text: str) -> bytes:
    if tts_model is None or tts_tokenizer is None:
        raise RuntimeError("Local GPU VITS model is not loaded")
    clean_thai = normalize_thai_for_vits(text) or "ปุยฝ้ายพร้อมช่วยแล้วค่ะ"
    inputs = tts_tokenizer(clean_thai, return_tensors="pt")
    if torch.cuda.is_available():
        inputs = {k: v.to("cuda") for k, v in inputs.items()}
    with torch.no_grad():
        waveform = tts_model(**inputs).waveform[0].detach().cpu().numpy()
    pcm16 = (np.clip(waveform, -1.0, 1.0) * 32767.0).astype(np.int16)
    fd_wav, raw_wav = tempfile.mkstemp(suffix=".wav")
    os.close(fd_wav)
    try:
        with wave.open(raw_wav, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(int(tts_model.config.sampling_rate))
            wf.writeframes(pcm16.tobytes())
        return shape_puifai_audio(raw_wav, pitch_factor=1.055)
    finally:
        if os.path.exists(raw_wav):
            os.remove(raw_wav)


def verify_key(authorization: str | None):
    if not INTERNAL_API_KEY:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer key")
    if authorization[7:].strip() != INTERNAL_API_KEY:
        raise HTTPException(status_code=403, detail="Invalid internal key")


class ChatTurn(BaseModel):
    role: str
    content: str


class ChatPayload(BaseModel):
    message: str = ""
    history: list[ChatTurn] = []
    messages: list[ChatTurn] | None = None
    tone: str = "cheerful"
    systemPrompt: str | None = None


class TtsPayload(BaseModel):
    text: str
    voice: str = "Zephyr"


class SttPayload(BaseModel):
    audioBase64: str
    mimeType: str = "audio/webm"


@app.get("/health")
def health():
    return {
        "ok": True,
        "model": BASE_MODEL if model is not None else "voice-only",
        "llmEnabled": model is not None,
        "ttsGpuModel": TTS_GPU_MODEL if tts_model is not None else None,
        "loraLoaded": os.path.exists(os.path.join(LORA_PATH, "adapter_config.json")),
    }


@app.post("/api/v1/chat")
def chat_endpoint(payload: ChatPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
    if model is None or tokenizer is None:
        raise HTTPException(status_code=503, detail="LLM disabled on this voice-only Space (PUIFAI_ENABLE_LLM=0)")
    if payload.messages:
        messages = [{"role": m.role, "content": m.content} for m in payload.messages]
    else:
        messages = []
        if payload.systemPrompt:
            messages.append({"role": "system", "content": payload.systemPrompt})
        for turn in payload.history[-12:]:
            messages.append({"role": turn.role, "content": turn.content})
        messages.append({"role": "user", "content": payload.message})

    prompt_text = tokenizer.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=True
    )
    inputs = tokenizer(prompt_text, return_tensors="pt").to(model.device)
    with torch.no_grad():
        outputs = model.generate(
            **inputs,
            max_new_tokens=900,
            temperature=0.7,
            repetition_penalty=1.08,
            do_sample=True,
        )
    generated = outputs[0][inputs["input_ids"].shape[-1]:]
    reply = tokenizer.decode(generated, skip_special_tokens=True).strip()
    return {"model": "PuiFai-Cheer", "reply": reply}


@app.post("/api/v1/tts")
async def tts_endpoint(payload: TtsPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
    audio_bytes = b""
    engine_used = ""

    if TTS_ENGINE != "local_gpu":
        fd_raw, raw_mp3 = tempfile.mkstemp(suffix=".mp3")
        os.close(fd_raw)
        try:
            comm = edge_tts.Communicate(
                payload.text,
                voice="th-TH-PremwadeeNeural",
                pitch="+18Hz",
                rate="+6%",
            )
            await comm.save(raw_mp3)
            if os.path.getsize(raw_mp3) > 0:
                audio_bytes = shape_puifai_audio(raw_mp3, pitch_factor=1.04)
                engine_used = "puifai-neural-bright"
        except Exception as edge_err:
            print(f"Edge neural TTS skipped ({edge_err}); switching to local GPU VITS")
            audio_bytes = b""
        finally:
            if os.path.exists(raw_mp3):
                os.remove(raw_mp3)

    if not audio_bytes:
        try:
            audio_bytes = synthesize_local_gpu_vits(payload.text)
            engine_used = "puifai-vits-gpu"
        except Exception as err:
            raise HTTPException(status_code=503, detail=f"TTS unavailable: {err}")

    return {
        "audioBase64": base64.b64encode(audio_bytes).decode("ascii"),
        "audioMimeType": "audio/mpeg",
        "engine": engine_used,
    }


@app.post("/api/v1/stt")
def stt_endpoint(payload: SttPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
    raw = base64.b64decode(payload.audioBase64)
    mime = (payload.mimeType or "").lower()
    suffix = ".mp4" if "mp4" in mime or "m4a" in mime else ".wav" if "wav" in mime else ".ogg" if "ogg" in mime else ".webm"
    fd_in, in_path = tempfile.mkstemp(suffix=suffix)
    fd_wav, wav_path = tempfile.mkstemp(suffix=".wav")
    os.close(fd_in)
    os.close(fd_wav)
    try:
        with open(in_path, "wb") as f:
            f.write(raw)
        subprocess.run(
            ["ffmpeg", "-y", "-i", in_path, "-ar", "16000", "-ac", "1", "-f", "wav", wav_path],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        with wave.open(wav_path, "rb") as wf:
            pcm = wf.readframes(wf.getnframes())
        audio_np = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
        if audio_np.size == 0:
            return {"transcript": ""}
        segments, _ = whisper.transcribe(audio_np, language="th", vad_filter=False)
        text = "".join(s.text for s in segments).strip()
        return {"transcript": text}
    except Exception as err:
        raise HTTPException(status_code=500, detail=f"STT error: {err}")
    finally:
        for p in (in_path, wav_path):
            if os.path.exists(p):
                os.remove(p)
`,
  },
  {
    filename: "train_requirements.txt",
    label: "ไลบรารีสำหรับเทรนและเปิดเซิร์ฟเวอร์ GPU (Colab / RunPod / Modal)",
    content: `torch>=2.4.0
transformers>=4.46.0
datasets>=3.0.0
peft>=0.13.0
trl>=0.12.0
accelerate>=1.0.0
bitsandbytes>=0.44.0
edge-tts>=7.3.0
faster-whisper>=1.1.0
fastapi>=0.115.0
uvicorn[standard]>=0.34.0
pydantic>=2.10.0
`,
  },
  {
    filename: "Dockerfile",
    label: "Dockerfile สำหรับขึ้น Hugging Face Spaces ฟรี 24 ชม. (ไม่ต้องเปิดมือถือค้าง!)",
    content: `FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY train_requirements.txt .
RUN pip install --no-cache-dir -r train_requirements.txt

COPY serve_puifai_api.py .

ENV PUIFAI_ENABLE_LLM=0
ENV PUIFAI_TTS_ENGINE=auto
ENV PUIFAI_WHISPER_SIZE=small
ENV HF_HOME=/tmp/hf-cache

EXPOSE 7860
CMD ["uvicorn", "serve_puifai_api:app", "--host", "0.0.0.0", "--port", "7860"]
`,
  },
  {
    filename: "modal_f5_tts.py",
    label: "สคริปต์ Deploy เสียง F5-TTS-TH-V2 บน Modal.com (ปิดจอมือถือได้ 24 ชม. เครดิตฟรี $30/เดือน)",
    content: MODAL_F5_TTS_SCRIPT,
  },
  {
    filename: "f5_tts_puifai_colab.py",
    label: "สคริปต์โคลน/สังเคราะห์เสียงไทยสไตล์ Zephyr ด้วย F5-TTS-TH-V2 (Zero-Shot บน Colab GPU)",
    content: COLAB_F5_TTS_SCRIPT,
  },
  {
    filename: "TRAIN_GUIDE_TH.md",
    label: "คู่มือเปิดระบบ 24 ชม. (ไม่ต้องเปิดมือถือ) + Modal.com + Hugging Face + Google Colab",
    content: `# คู่มือเปิดน้องปุยฝ้าย 24 ชั่วโมง (ไม่ต้องเปิดจอมือถือค้าง และไม่ใช้ Gemini)

## วิธีที่ 1: เร็วที่สุด 1 บรรทัด (Groq ฟรี + เสียงในตัว Render 24 ชม.)
1. ขอ API Key ฟรีจาก **https://console.groq.com/keys**
2. ใน **Render > Environment** เพิ่ม \`GROQ_API_KEY=gsk_...\` แล้วบันทึก (ลบ \`PUIFAI_SELF_HOSTED_URL\` เก่าที่เป็น \`.trycloudflare.com\` ออกถ้ามี)
3. ใช้งานได้ 24 ชม. แม้ปิดจอมือถือ (แชทด้วย Llama 3.3 70B + ถอดเสียง Whisper Large v3 + เสียงหญิงไทย Neural ในตัว Render)

## วิธีที่ 2 (แนะนำสำหรับเสียงสไตล์ Zephyr 24 ชม.): Modal.com + F5-TTS-TH-V2
ไม่ต้องเปิดจอมือถือค้าง จ่ายเฉพาะวินาทีที่กดฟังเสียง (มีเครดิตฟรี **$30/เดือน** และตั้งลิมิตงบไม่ให้เกินได้):
1. ในหน้า **ผู้พัฒนา > ชุดข้อมูลเทรนและสคริปต์** ดาวน์โหลดไฟล์ \`puifai_ref.wav\` และ \`modal_f5_tts.py\`
2. เปิด Terminal (คอมพิวเตอร์ หรือ Google Cloud Shell ฟรี) แล้วรัน:
${BT}bash
pip install modal && modal setup
modal volume create puifai-f5-cache
modal volume put puifai-f5-cache puifai_ref.wav /puifai_ref.wav
modal secret create puifai-secret PUIFAI_SELF_HOSTED_API_KEY=pf_live_COLAB_SECRET_KEY
modal deploy modal_f5_tts.py
${BT}
3. นำ URL ที่แสดงหลัง Deploy (\`https://...modal.run\`) ไปวางใน **Render > Environment**:
   - \`PUIFAI_SELF_HOSTED_TTS_URL=https://...modal.run\`
   - \`PUIFAI_SELF_HOSTED_API_KEY=pf_live_COLAB_SECRET_KEY\`
4. เสร็จแล้วปิดคอมพิวเตอร์/พักจอมือถือได้เลยค่ะ ระบบจะปลุก GPU เฉพาะตอนกดฟังเสียง และพักตัวเองอัตโนมัติ

## วิธีที่ 3: โฮสต์เสียงสังเคราะห์ VITS + Whisper เอง 24 ชม. (Hugging Face Spaces ฟรี)
1. สร้าง Space แบบ **Docker** (ฟรี CPU 16GB RAM) บน Hugging Face Spaces
2. อัปโหลด \`Dockerfile\`, \`serve_puifai_api.py\`, \`train_requirements.txt\` จากชุดไฟล์นี้
3. ตั้งค่า Secrets ใน Space: \`PUIFAI_SELF_HOSTED_API_KEY=pf_live_COLAB_SECRET_KEY\`
4. นำลิงก์ถาวร \`https://<user>-<space>.hf.space/api/v1/tts\` และ \`/stt\` ไปใส่ใน Render Env (คู่กับ \`GROQ_API_KEY\`)

## วิธีที่ 4: ทดลองชั่วคราวบน Google Colab T4
1. ตั้ง \`PUIFAI_SELF_HOSTED_API_KEY=pf_live_COLAB_SECRET_KEY\` ใน Render ครั้งเดียว
2. รัน \`f5_tts_puifai_colab.py\` หรือ \`colab_puifai_launcher.py\` ใน Colab เมื่อเปิดใช้งาน

## เมื่ออยากปรับนิสัยเฉพาะตัวเพิ่ม (Fine-tune ด้วย .jsonl)
1. กด **ส่งออก .jsonl** จากหน้าตั้งค่า/ผู้พัฒนา อัปโหลดไฟล์ \`puifai-training.jsonl\` เข้า Colab
2. รัน:
${BT}bash
pip install -r train_requirements.txt
python train_puifai_lora.py --data puifai-training.jsonl --output_dir ./puifai-cheer-lora
${BT}
3. รัน \`serve_puifai_api.py\` อีกครั้ง ระบบจะดึงไฟล์ \`./puifai-cheer-lora\` ที่เทรนไว้มาสวมทับให้อัตโนมัติค่ะ
`,
  },
];
