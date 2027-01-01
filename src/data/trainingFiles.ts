export interface TrainingScriptFile {
  filename: string;
  label: string;
  content: string;
}

const BT = "```";

export const TRAINING_FILES: TrainingScriptFile[] = [
  {
    filename: "train_puifai_lora.py",
    label: "สคริปต์เทรน QLoRA จากไฟล์ .jsonl (รองรับ GPU 16GB–24GB)",
    content: `import argparse
from datasets import load_dataset
from transformers import AutoModelForCausalLM, AutoTokenizer, TrainingArguments
from peft import LoraConfig, get_peft_model
from trl import SFTTrainer
import torch


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="puifai-training.jsonl", help="Path to .jsonl file")
    parser.add_argument("--base_model", default="Qwen/Qwen2.5-7B-Instruct")
    parser.add_argument("--output_dir", default="./puifai-cheer-lora")
    parser.add_argument("--epochs", type=int, default=3)
    args = parser.parse_args()

    tokenizer = AutoTokenizer.from_pretrained(args.base_model, trust_remote_code=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    model = AutoModelForCausalLM.from_pretrained(
        args.base_model,
        torch_dtype=torch.bfloat16 if torch.cuda.is_available() else torch.float32,
        device_map="auto",
        trust_remote_code=True,
    )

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
        max_seq_length=2048,
        args=TrainingArguments(
            output_dir=args.output_dir,
            per_device_train_batch_size=2,
            gradient_accumulation_steps=4,
            num_train_epochs=args.epochs,
            learning_rate=2e-4,
            logging_steps=5,
            save_strategy="epoch",
            bf16=torch.cuda.is_available(),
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
    label: "เซิร์ฟเวอร์ FastAPI ของตัวเอง (/api/v1/chat, /api/v1/stt, /api/v1/tts)",
    content: `import base64
import io
import os
import wave
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL_PATH = os.environ.get("PUIFAI_MODEL_PATH", "./puifai-cheer-lora")
INTERNAL_API_KEY = os.environ.get("PUIFAI_SELF_HOSTED_API_KEY", "").strip()

app = FastAPI(title="PuiFai Self-Hosted GPU Server")

tokenizer = AutoTokenizer.from_pretrained(MODEL_PATH, trust_remote_code=True)
model = AutoModelForCausalLM.from_pretrained(
    MODEL_PATH,
    torch_dtype=torch.bfloat16 if torch.cuda.is_available() else torch.float32,
    device_map="auto",
    trust_remote_code=True,
)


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
    message: str
    history: list[ChatTurn] = []
    tone: str = "cheerful"
    systemPrompt: str | None = None


class TtsPayload(BaseModel):
    text: str
    voice: str = "Zephyr"


class SttPayload(BaseModel):
    audioBase64: str
    mimeType: str = "audio/webm"


@app.post("/api/v1/chat")
def chat_endpoint(payload: ChatPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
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
            max_new_tokens=1024,
            temperature=0.7,
            do_sample=True,
        )
    generated = outputs[0][inputs["input_ids"].shape[-1]:]
    reply = tokenizer.decode(generated, skip_special_tokens=True).strip()
    return {"model": "PuiFai-Cheer", "reply": reply}


@app.post("/api/v1/tts")
def tts_endpoint(payload: TtsPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
    # Connect your open-source Thai TTS model here (e.g. F5-TTS-TH / VITS / Edge/XTTS)
    # and return base64 WAV audio so Render gateway forwards it seamlessly.
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(24000)
        wf.writeframes(b"\\x00\\x00" * 2400)
    return {
        "audioBase64": base64.b64encode(buf.getvalue()).decode("ascii"),
        "audioMimeType": "audio/wav",
    }


@app.post("/api/v1/stt")
def stt_endpoint(payload: SttPayload, authorization: str | None = Header(default=None)):
    verify_key(authorization)
    # Connect faster-whisper (large-v3-turbo / thonburian-whisper) here.
    _ = payload.audioBase64
    return {"transcript": ""}
`,
  },
  {
    filename: "train_requirements.txt",
    label: "ไลบรารีสำหรับเทรนและเปิดเซิร์ฟเวอร์ GPU",
    content: `torch>=2.4.0
transformers>=4.46.0
datasets>=3.0.0
peft>=0.13.0
trl>=0.12.0
accelerate>=1.0.0
fastapi>=0.115.0
uvicorn[standard]>=0.34.0
pydantic>=2.10.0
`,
  },
  {
    filename: "TRAIN_GUIDE_TH.md",
    label: "คู่มือเทรนโมเดลน้องปุยฝ้ายและเชื่อม Render",
    content: `# คู่มือเทรนโมเดล PuiFai-Cheer และเชื่อมเข้า Render (ขั้นตอนที่ 4)

## 1. ส่งออกข้อมูลเทรน
- ในแท็บ "เทรนโมเดล (.jsonl)" กดปุ่ม **ส่งออก .jsonl** เพื่อบันทึกตัวอย่างถาม–ตอบเป็นไฟล์ \`puifai-training.jsonl\`

## 2. เทรน QLoRA บนเครื่อง GPU (RunPod / Modal / Colab)
${BT}bash
pip install -r train_requirements.txt
python train_puifai_lora.py --data puifai-training.jsonl --output_dir ./puifai-cheer-lora
${BT}

## 3. เปิด API เซิร์ฟเวอร์ของตัวเอง
${BT}bash
export PUIFAI_MODEL_PATH="./puifai-cheer-lora"
export PUIFAI_SELF_HOSTED_API_KEY="pf_live_INTERNAL_SECRET"
uvicorn serve_puifai_api:app --host 0.0.0.0 --port 8080
${BT}

## 4. เชื่อมเข้า Render
ตั้งค่า Environment Variables ในหน้าเว็บ Render (ไม่ต้องแก้โค้ด):
- \`PUIFAI_SELF_HOSTED_URL\` = \`https://<gpu-domain>/api/v1/chat\`
- \`PUIFAI_SELF_HOSTED_TTS_URL\` = \`https://<gpu-domain>/api/v1/tts\`
- \`PUIFAI_SELF_HOSTED_STT_URL\` = \`https://<gpu-domain>/api/v1/stt\`
- \`PUIFAI_SELF_HOSTED_API_KEY\` = คีย์ภายในชุดเดียวกัน
`,
  },
];
