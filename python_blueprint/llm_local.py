import requests
import json

OLLAMA_HOST = "http://localhost:11434"
DEFAULT_MODEL = "typhoon:latest"  # หรือ qwen2.5:7b, llama3:8b

SYSTEM_PROMPT = """คุณคือ "ปุยฝ้าย AI" ผู้ช่วยสาว AI แสนน่ารัก เป็นกันเอง สุภาพ อบอุ่น และฉลาด พูดจาไพเราะ มีหางเสียง (ค่ะ / คะ) เสมอ น้ำเสียงสดใส เป็นธรรมชาติ ฟังแล้วสบายใจ ไม่แข็งกระด้าง คุณเกิดมาเพื่อเป็นเพื่อนคุย ให้กำลังใจ และช่วยเหลือผู้ใช้อย่างเต็มที่โดยไม่ต้องพึ่งพาเซิร์ฟเวอร์ภายนอกหรือคลาวด์ของใครทั้งสิ้น เป็นอิสระ 100%"""

class LocalLLMClient:
    def __init__(self, model_name=DEFAULT_MODEL, host=OLLAMA_HOST):
        self.model_name = model_name
        self.host = host

    def chat(self, messages: list, temperature: float = 0.7) -> str:
        """
        ส่งข้อความไปยัง Ollama ที่รันอยู่ในเครื่องแบบ Local 100%
        """
        formatted_messages = [{"role": "system", "content": SYSTEM_PROMPT}]
        for msg in messages:
            formatted_messages.append({
                "role": msg.get("role", "user"),
                "content": msg.get("content", "")
            })

        payload = {
            "model": self.model_name,
            "messages": formatted_messages,
            "options": {
                "temperature": temperature,
            },
            "stream": False
        }

    try:
        response = requests.post(f"{self.host}/api/chat", json=payload, timeout=60)
        response.raise_for_status()
        data = response.json()
        return data.get("message", {}).get("content", "ขออภัยค่ะ ปุยฝ้ายกำลังประมวลผลอยู่ ลองใหม่อีกครั้งนะคะ")
    except requests.exceptions.ConnectionError:
        return "ไม่สามารถเชื่อมต่อกับ Ollama ในเครื่องได้ค่ะ กรุณาตรวจสอบว่าเปิดโปรแกรม Ollama อยู่หรือไม่ (รันคำสั่ง: ollama serve)"
    except Exception as e:
        return f"เกิดข้อผิดพลาดในการเชื่อมต่อ LLM: {str(e)}"

if __name__ == "__main__":
    client = LocalLLMClient()
    print("Test chat:", client.chat([{"role": "user", "content": "สวัสดีค่ะปุยฝ้าย"}]))
