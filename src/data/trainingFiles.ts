export interface DownloadableFile {
  filename: string;
  label: string;
  language: string;
  content: string;
}

export const TRAINING_FILES: DownloadableFile[] = [
  {
    filename: "train_puifai_lora.py",
    label: "สคริปต์เทรน QLoRA (Python)",
    language: "python",
    content: `"""
train_puifai_lora.py — สคริปต์ fine-tune โมเดลน้องปุยฝ้าย (PuiFai-Cheer) ด้วย QLoRA
รองรับไฟล์ข้อมูล puifai-training.jsonl ที่ส่งออกจากหน้า "สำหรับผู้พัฒนา > ข้อมูลเทรน (.jsonl)"

ตัวอย่างการใช้งานบน RunPod / Modal / Google Colab (GPU >= 12 GB VRAM):
    pip install -r train_requirements.txt
    python train_puifai_lora.py \\
      --data puifai-training.jsonl \\
      --base_model Qwen/Qwen2.5-3B-Instruct \\
      --output_dir ./puifai-cheer-lora \\
      --epochs 3
"""

import argparse
import json
from pathlib import Path

import torch
from datasets import Dataset
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    BitsAndBytesConfig,
    TrainingArguments,
)
from trl import SFTTrainer


def load_jsonl_dataset(path: str, tokenizer) -> Dataset:
    records = []
    with Path(path).open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            item = json.loads(line)
            messages = item.get("messages", [])
            if len(messages) >= 2:
                text = tokenizer.apply_chat_template(
                    messages,
                    tokenize=False,
                    add_generation_prompt=False,
                )
                records.append({"text": text})
    if not records:
        raise ValueError(f"ไม่พบข้อมูลสนทนาในไฟล์ {path}")
    return Dataset.from_list(records)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True, help="Path to puifai-training.jsonl")
    parser.add_argument(
        "--base_model",
        default="Qwen/Qwen2.5-3B-Instruct",
        help="Open-source base model (e.g. Qwen/Qwen2.5-3B-Instruct or scb10x/typhoon2-3b-instruct)",
    )
    parser.add_argument("--output_dir", default="./puifai-cheer-lora")
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch_size", type=int, default=2)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--merge", action="store_true", help="Merge LoRA weights into standalone model")
    args = parser.parse_args()

    print(f"Loading tokenizer & base model: {args.base_model}")
    tokenizer = AutoTokenizer.from_pretrained(args.base_model, trust_remote_code=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    bnb_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_use_double_quant=True,
        bnb_4bit_compute_dtype=torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16,
    )

    model = AutoModelForCausalLM.from_pretrained(
        args.base_model,
        quantization_config=bnb_config,
        device_map="auto",
        trust_remote_code=True,
    )
    model = prepare_model_for_kbit_training(model)

    lora_config = LoraConfig(
        r=16,
        lora_alpha=32,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )
    model = get_peft_model(model, lora_config)
    model.print_trainable_parameters()

    dataset = load_jsonl_dataset(args.data, tokenizer)
    print(f"Loaded {len(dataset)} training conversations.")

    training_args = TrainingArguments(
        output_dir=args.output_dir,
        num_train_epochs=args.epochs,
        per_device_train_batch_size=args.batch_size,
        gradient_accumulation_steps=4,
        learning_rate=args.lr,
        fp16=not torch.cuda.is_bf16_supported(),
        bf16=torch.cuda.is_bf16_supported(),
        logging_steps=10,
        save_strategy="epoch",
        optim="paged_adamw_8bit",
        warmup_ratio=0.05,
        report_to="none",
    )

    trainer = SFTTrainer(
        model=model,
        train_dataset=dataset,
        dataset_text_field="text",
        tokenizer=tokenizer,
        max_seq_length=2048,
        args=training_args,
    )

    trainer.train()
    trainer.save_model(args.output_dir)
    tokenizer.save_pretrained(args.output_dir)
    print(f"Saved LoRA adapter to {args.output_dir}")

    if args.merge:
        merged_dir = f"{args.output_dir}-merged"
        print(f"Merging weights into {merged_dir}...")
        merged = model.merge_and_unload()
        merged.save_pretrained(merged_dir, safe_serialization=True)
        tokenizer.save_pretrained(merged_dir)
        print("Done! Ready for serve_puifai_api.py or vLLM.")


if __name__ == "__main__":
    main()
`,
  },
  {
    filename: "serve_puifai_api.py",
    label: "เซิร์ฟเวอร์โมเดลของตัวเอง (FastAPI)",
    language: "python",
    content: `"""
serve_puifai_api.py — รันโมเดลน้องปุยฝ้ายที่เทรนเองเป็น API Gateway ส่วนตัว 24 ชั่วโมง
รองรับการตรวจคีย์ pf_live_... ด้วย SHA-256 (ไม่เก็บคีย์จริงในโค้ด)

รันด้วยคำสั่ง:
    export PUIFAI_MODEL_PATH=./puifai-cheer-lora-merged
    export PUIFAI_API_KEY_HASHES="<sha256_hex_1>,<sha256_hex_2>"
    uvicorn serve_puifai_api:app --host 0.0.0.0 --port 8000
"""

import hashlib
import os
from typing import List, Optional

import torch
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL_PATH = os.environ.get("PUIFAI_MODEL_PATH", "Qwen/Qwen2.5-3B-Instruct")
ALLOWED_HASHES = {
    h.strip().lower()
    for h in os.environ.get("PUIFAI_API_KEY_HASHES", "").split(",")
    if h.strip()
}

SYSTEM_PROMPT = (
    "คุณคือน้องปุยฝ้าย (PuiFai-Cheer) เอไอผู้ช่วยอัจฉริยะที่น่ารัก สดใส สุภาพ "
    "ไม่ใช้คำหยาบ เก่งเขียนโค้ดและสร้างหน้าเว็บในไฟล์ HTML เดียว พร้อมให้กำลังใจเสมอ"
)

app = FastAPI(title="PuiFai-Cheer Self-Hosted API", version="1.0.0")

tokenizer = AutoTokenizer.from_pretrained(MODEL_PATH, trust_remote_code=True)
model = AutoModelForCausalLM.from_pretrained(
    MODEL_PATH,
    torch_dtype=torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16,
    device_map="auto",
    trust_remote_code=True,
)


def verify_api_key(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer pf_live_"):
        raise HTTPException(status_code=401, detail="Missing or invalid PuiFai API key")
    raw_key = authorization.replace("Bearer ", "", 1).strip()
    key_hash = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
    if ALLOWED_HASHES and key_hash not in ALLOWED_HASHES:
        raise HTTPException(status_code=401, detail="API key revoked or not registered")
    return key_hash


class ChatMsg(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    message: Optional[str] = None
    messages: Optional[List[ChatMsg]] = None
    max_new_tokens: int = 768
    temperature: float = 0.7


@app.get("/api/v1/models")
def list_models():
    return {
        "object": "list",
        "data": [{"id": "PuiFai-Cheer", "object": "model", "source": MODEL_PATH}],
    }


@app.post("/api/v1/chat")
def chat(req: ChatRequest, _key_hash: str = Depends(verify_api_key)):
    convo = [{"role": "system", "content": SYSTEM_PROMPT}]
    if req.messages:
        convo.extend([{"role": m.role, "content": m.content} for m in req.messages[-14:]])
    elif req.message:
        convo.append({"role": "user", "content": req.message})
    else:
        raise HTTPException(status_code=400, detail="Provide 'message' or 'messages'")

    prompt = tokenizer.apply_chat_template(convo, tokenize=False, add_generation_prompt=True)
    inputs = tokenizer(prompt, return_tensors="pt").to(model.device)
    with torch.no_grad():
        outputs = model.generate(
            **inputs,
            max_new_tokens=min(max(req.max_new_tokens, 64), 2048),
            temperature=req.temperature,
            do_sample=req.temperature > 0,
            pad_token_id=tokenizer.eos_token_id,
        )
    new_tokens = outputs[0][inputs["input_ids"].shape[1] :]
    reply = tokenizer.decode(new_tokens, skip_special_tokens=True).strip()
    return {
        "model": "PuiFai-Cheer",
        "reply": reply,
        "choices": [{"index": 0, "message": {"role": "assistant", "content": reply}}],
    }


# --- Optional Unlimited Self-Hosted Audio Endpoints ---
# 1) Set PUIFAI_SELF_HOSTED_STT_URL=http://<server>:8000/api/v1/stt (Faster-Whisper)
# 2) Set PUIFAI_SELF_HOSTED_TTS_URL=http://<server>:8000/api/v1/tts (F5-TTS Thai / XTTS)
class SttRequest(BaseModel):
    audioBase64: str
    mimeType: str = "audio/webm"
    language: str = "th"


class TtsRequest(BaseModel):
    text: str
    voice: str = "Zephyr"
    language: str = "th-TH"


@app.post("/api/v1/stt")
def stt(req: SttRequest, _key_hash: str = Depends(verify_api_key)):
    """Placeholder hook: wire faster-whisper here to transcribe base64 audio to Thai text."""
    raise HTTPException(
        status_code=501,
        detail="Connect faster-whisper (WhisperModel) in /api/v1/stt to enable unlimited self-hosted STT.",
    )


@app.post("/api/v1/tts")
def tts(req: TtsRequest, _key_hash: str = Depends(verify_api_key)):
    """Placeholder hook: wire your Thai TTS engine (F5-TTS/XTTS) and return audio/wav bytes."""
    raise HTTPException(
        status_code=501,
        detail="Connect your Thai TTS model in /api/v1/tts and return raw WAV bytes for unlimited voice.",
    )
`,
  },
  {
    filename: "train_requirements.txt",
    label: "รายการไลบรารีสำหรับเทรน",
    language: "text",
    content: `torch>=2.3.0
transformers>=4.46.0
datasets>=3.0.0
peft>=0.13.0
trl>=0.12.0
accelerate>=1.0.0
bitsandbytes>=0.44.0
fastapi>=0.115.0
uvicorn>=0.32.0
pydantic>=2.9.0
`,
  },
  {
    filename: "TRAIN_GUIDE_TH.md",
    label: "คู่มือการเทรนโมเดล (ภาษาไทย)",
    language: "markdown",
    content: `# คู่มือเทรนโมเดลน้องปุยฝ้าย (PuiFai-Cheer) ด้วยตัวเอง

## 1. เตรียมข้อมูล (.jsonl)
1. เปิดสวิตช์ **"ยินยอมเก็บตัวอย่างถาม–ตอบเพื่อพัฒนาโมเดลรุ่นถัดไป"** ในหน้าตั้งค่า
2. คุยตัวอย่างคุณภาพดีๆ กับน้องปุยฝ้าย (แนะนำอย่างน้อย 50–200 คู่สำหรับเริ่มต้น และ 1,000+ คู่เพื่อคุณภาพที่นิ่งขึ้น)
3. ไปที่ **สำหรับผู้พัฒนา > ข้อมูลเทรน (.jsonl)** แล้วกด **ส่งออก .jsonl**

## 2. เลือกเครื่อง GPU
- **Google Colab (T4 ฟรี / L4)** — เหมาะสำหรับเริ่มทดลองเทรนครั้งแรก
- **RunPod / Modal** — เหมาะสำหรับเทรนจริงและเปิดเซิร์ฟเวอร์ 24 ชั่วโมง

## 3. รันคำสั่งเทรน (QLoRA 4-bit)
\`\`\`bash
pip install -r train_requirements.txt
python train_puifai_lora.py \\
  --data puifai-training.jsonl \\
  --base_model Qwen/Qwen2.5-3B-Instruct \\
  --output_dir ./puifai-cheer-lora \\
  --epochs 3 \\
  --merge
\`\`\`
(สามารถเปลี่ยน \`--base_model\` เป็น \`scb10x/typhoon2-3b-instruct\` เพื่อเน้นภาษาไทยมากขึ้นได้ค่ะ)

## 4. เปิด API Server ของตัวเอง 24 ชั่วโมง
\`\`\`bash
export PUIFAI_MODEL_PATH=./puifai-cheer-lora-merged
export PUIFAI_API_KEY_HASHES="<ค่า SHA-256 ของคีย์ pf_live_...>"
uvicorn serve_puifai_api:app --host 0.0.0.0 --port 8000
\`\`\`
จากนั้นเชื่อม Endpoint \`https://<domain>/api/v1/chat\` เข้ากับแอปนี้ได้ทันทีค่ะ
`,
  },
];
