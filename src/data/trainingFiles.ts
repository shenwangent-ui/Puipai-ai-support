export interface TrainingScriptFile {
  filename: string;
  label: string;
  content: string;
}

const BT = "```";

export const COLAB_ONE_CELL_SCRIPT = `# === 1) รันโค้ดช่องนี้ใน Google Colab (เปิด Runtime > Change runtime type > T4 GPU ก่อนนะคะ) ===
!pip -q install peft bitsandbytes fastapi uvicorn edge-tts gTTS faster-whisper nest-asyncio
!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared && chmod +x /usr/local/bin/cloudflared

import os, subprocess, time, re, urllib.request

PORT = 8899  # ใช้พอร์ตเฉพาะ 8899 (เลี่ยงพอร์ต 8080 ของระบบ Colab เอง)

# ปิดโปรเซสเก่าบนพอร์ต 8899 เพื่อคืน VRAM และกันพอร์ตชน
os.system("pkill -f 'serve_puifai_api:app' >/dev/null 2>&1 || true")
os.system("pkill -f cloudflared >/dev/null 2>&1 || true")
os.system(f"fuser -k {PORT}/tcp >/dev/null 2>&1 || true")
time.sleep(1)

# ตั้งคีย์ภายในให้ตรงกับ PUIFAI_SELF_HOSTED_API_KEY ใน Render (เปลี่ยนได้ตามใจเลยค่ะ)
os.environ["PUIFAI_SELF_HOSTED_API_KEY"] = "pf_live_COLAB_SECRET_KEY"
os.environ["PUIFAI_BASE_MODEL"] = "Qwen/Qwen2.5-7B-Instruct"  # 4-bit ใช้ ~5.5GB VRAM รันลื่นบน T4 15GB และภาษาไทยเก่งกว่า 3B มาก

# เขียนไฟล์เซิร์ฟเวอร์ serve_puifai_api.py (ตัด Gemini ออก 100%: ใช้ Qwen 7B + edge-tts/gTTS + Whisper)
with open("serve_puifai_api.py", "w", encoding="utf-8") as f:
    f.write('''import base64, io, os, subprocess, tempfile, wave
import edge_tts
import numpy as np
from gtts import gTTS
from fastapi import FastAPI, Header, HTTPException
from faster_whisper import WhisperModel
from peft import PeftModel
from pydantic import BaseModel
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

BASE_MODEL = os.environ.get("PUIFAI_BASE_MODEL", "Qwen/Qwen2.5-7B-Instruct")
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

print("Loading Whisper STT model (CPU int8, zero cuDNN issues) ...")
whisper = WhisperModel("small", device="cpu", compute_type="int8")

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
    return {"ok": True, "model": BASE_MODEL, "loraLoaded": os.path.exists(os.path.join(LORA_PATH, "adapter_config.json"))}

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
    buf = io.BytesIO()
    try:
        comm = edge_tts.Communicate(payload.text, voice="th-TH-PremwadeeNeural")
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                buf.write(chunk["data"])
    except Exception:
        buf = io.BytesIO()

    if buf.tell() == 0:
        try:
            tts = gTTS(text=payload.text, lang="th", slow=False)
            tts.write_to_fp(buf)
        except Exception as err:
            raise HTTPException(status_code=503, detail=f"TTS unavailable: {err}")

    return {"audioBase64": base64.b64encode(buf.getvalue()).decode("ascii"), "audioMimeType": "audio/mpeg"}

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

proc = subprocess.Popen(
    ["/usr/local/bin/cloudflared", "tunnel", "--url", f"http://127.0.0.1:{PORT}"],
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
)
for line in proc.stdout:
    m = re.search(r"https://[a-z0-9-]+\\.trycloudflare\\.com", line)
    if m:
        url = m.group(0)
        print("\\n=== คัดลอกค่า 4 บรรทัดนี้ไปใส่ใน Render > Environment ได้เลยค่ะ ===")
        print(f"PUIFAI_SELF_HOSTED_URL={url}/api/v1/chat")
        print(f"PUIFAI_SELF_HOSTED_TTS_URL={url}/api/v1/tts")
        print(f"PUIFAI_SELF_HOSTED_STT_URL={url}/api/v1/stt")
        print(f"PUIFAI_SELF_HOSTED_API_KEY={os.environ['PUIFAI_SELF_HOSTED_API_KEY']}")
        print("==============================================================\\n")
    if proc.poll() is not None:
        break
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
    label: "เซิร์ฟเวอร์ FastAPI ครบ แชท + เสียงไทย + ถอดเสียง (Qwen + edge-tts/gTTS + Whisper)",
    content: `import base64
import io
import os
import subprocess
import tempfile
import wave
import edge_tts
import numpy as np
from gtts import gTTS
from fastapi import FastAPI, Header, HTTPException
from faster_whisper import WhisperModel
from peft import PeftModel
from pydantic import BaseModel
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

BASE_MODEL = os.environ.get("PUIFAI_BASE_MODEL", "Qwen/Qwen2.5-7B-Instruct")
LORA_PATH = os.environ.get("PUIFAI_MODEL_PATH", "./puifai-cheer-lora")
INTERNAL_API_KEY = os.environ.get("PUIFAI_SELF_HOSTED_API_KEY", "").strip()

app = FastAPI(title="PuiFai Self-Hosted GPU Server")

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
    device_map="auto",
    trust_remote_code=True,
)
if os.path.exists(os.path.join(LORA_PATH, "adapter_config.json")):
    model = PeftModel.from_pretrained(base_model, LORA_PATH)
else:
    model = base_model
model.eval()

whisper = WhisperModel("small", device="cpu", compute_type="int8")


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
        "loraLoaded": os.path.exists(os.path.join(LORA_PATH, "adapter_config.json")),
    }


@app.post("/api/v1/chat")
def chat_endpoint(payload: ChatPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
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
    buf = io.BytesIO()
    try:
        comm = edge_tts.Communicate(payload.text, voice="th-TH-PremwadeeNeural")
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                buf.write(chunk["data"])
    except Exception:
        buf = io.BytesIO()

    if buf.tell() == 0:
        try:
            tts = gTTS(text=payload.text, lang="th", slow=False)
            tts.write_to_fp(buf)
        except Exception as err:
            raise HTTPException(status_code=503, detail=f"TTS unavailable: {err}")

    return {
        "audioBase64": base64.b64encode(buf.getvalue()).decode("ascii"),
        "audioMimeType": "audio/mpeg",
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
edge-tts>=6.1.12
gTTS>=2.5.0
faster-whisper>=1.1.0
fastapi>=0.115.0
uvicorn[standard]>=0.34.0
pydantic>=2.10.0
`,
  },
  {
    filename: "TRAIN_GUIDE_TH.md",
    label: "คู่มือรันบน Google Colab + เทรน .jsonl + เชื่อม Render",
    content: `# คู่มือใช้โมเดลโอเพนซอร์สบน Google Colab (ตัด Gemini ออก 100%)

## วิธีที่เร็วที่สุด (เริ่มใช้ได้ทันทีใน 3 นาทีบน Colab ฟรี)
1. เปิด https://colab.research.google.com แล้วสร้าง Notebook ใหม่
2. ไปที่เมนู **Runtime > Change runtime type > T4 GPU** (สำคัญมาก)
3. วางโค้ดจากไฟล์ \`colab_puifai_launcher.py\` ลงในช่องแรกแล้วกด **Run (▶)**
4. รอโหลดโมเดล ~2–3 นาที จะขึ้นลิงก์ \`https://xxxx.trycloudflare.com\`
5. นำ 4 บรรทัดที่ได้ไปใส่ใน **Render > Environment** ของ \`Puipai-ai-support\` (ไม่ต้องใส่ \`GEMINI_API_KEY\` เลยก็ได้!)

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
