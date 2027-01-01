# === PuiFai F5-TTS-TH-V2 Serverless Voice Server บน Modal.com (ปิดจอมือถือได้ 24 ชม.!) ===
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

REF_TEXT = "สวัสดีจ้า ปุยฝ้ายดีใจมากเลยที่ได้คุยกับเธอนะ วันนี้มีอะไรให้ช่วยบอกได้เลยค่ะ"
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
        out = re.sub(rf"\b{re.escape(eng)}\b", f" {th} ", out, flags=re.IGNORECASE)
    out = re.sub(r"\d+\.\d+", lambda m: "จุด".join(int_to_thai(int(p)) for p in m.group(0).split(".")), out)
    out = re.sub(r"\d+", lambda m: int_to_thai(int(m.group(0))), out)
    out = re.sub(r"[^ก-๙\s]", " ", out)
    return re.sub(r"\s+", " ", out).strip()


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
