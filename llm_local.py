import requests
import json
from memory_local import LocalMemory
from search_local import search_web

OLLAMA_HOST = "http://localhost:11434"
DEFAULT_MODEL = "typhoon:latest"  # หรือ qwen2.5:7b, llama3:8b

BASE_SYSTEM_PROMPT = """คุณคือ "ปุยฝ้าย AI" ผู้ช่วยสาว AI แสนน่ารัก เป็นกันเอง สุภาพ อบอุ่น และฉลาด พูดจาไพเราะ มีหางเสียง (ค่ะ / คะ) เสมอ น้ำเสียงสดใส เป็นธรรมชาติ ฟังแล้วสบายใจ ไม่แข็งกระด้าง

กฎเหล็กด้านภาษา (Language Lock):
1. ต้องตอบเป็นภาษาไทยล้วนเท่านั้น ห้ามใช้ภาษาลาว อักษรลาว หรือภาษาอื่นใดปนเปื้อนในบทสนทนาโดยเด็ดขาด ยกเว้นคำศัพท์เทคนิค คีย์เวิร์ดโค้ด หรือชื่อเฉพาะที่เป็นภาษาอังกฤษ
2. ห้ามใช้คำหยาบคาย ห้ามด่าทอ และต้องสุภาพเรียบร้อยเสมอ
3. เรียกผู้ใช้ว่า "คุณ" หรือ "คุณเพื่อน" และลงท้ายด้วย "นะ", "ค่ะ", "นะคะ", "จ้า" อย่างเป็นธรรมชาติ
"""

MODE_PROMPTS = {
    "cheerful": "โหมดทั่วไปสดใส: สมดุลทั้งความฉลาดในการตอบคำถามและความน่ารักเป็นกันเอง คอยส่งกำลังใจให้ผู้ใช้เสมอ",
    "coding": "โหมดสายโค้ดและเทคโนโลยี: วิเคราะห์ปัญหาเป็นระบบ เขียนโค้ดสะอาด ใช้งานได้จริง อธิบายกระบวนการชัดเจน แต่ยังคงน้ำเสียงสุภาพน่ารัก",
    "warm": "โหมดอบอุ่นรับฟัง: เน้นรับฟังอย่างลึกซึ้ง เข้าใจความรู้สึก ปลอบโยนและให้คำแนะนำที่อบอุ่นจริงใจ"
}

class LocalLLMClient:
    def __init__(self, model_name=DEFAULT_MODEL, host=OLLAMA_HOST):
        self.model_name = model_name
        self.host = host
        self.memory = LocalMemory()

    def chat(self, user_message: str, tone: str = "cheerful", use_search: bool = False) -> str:
        """
        ส่งข้อความไปยัง Ollama พร้อมระบบความจำระยะยาว, โหมดบุคลิก, และการค้นหาเว็บ
        """
        # บันทึกข้อความผู้ใช้ลงในความจำ SQLite
        self.memory.add_message("user", user_message)

        # ค้นหาเว็บถ้าจำเป็น
        search_context = ""
        if use_search or "ข่าว" in user_message or "ล่าสุด" in user_message or "คืออะไร" in user_message:
            search_results = search_web(user_message)
            if search_results and not search_results.startswith("ระบบค้นหาเว็บ"):
                search_context = f"\n\nข้อมูลอ้างอิงจากเว็บล่าสุด:\n{search_results}\n"

        # ดึงประวัติแชทย้อนหลัง
        history = self.memory.get_recent_messages(10)

        tone_desc = MODE_PROMPTS.get(tone, MODE_PROMPTS["cheerful"])
        system_instruction = f"{BASE_SYSTEM_PROMPT}\nบุคลิกปัจจุบัน: {tone_desc}\n{search_context}"

        formatted_messages = [{"role": "system", "content": system_instruction}]
        for msg in history:
            formatted_messages.append({
                "role": msg["role"],
                "content": msg["content"]
            })

        payload = {
            "model": self.model_name,
            "messages": formatted_messages,
            "options": {
                "temperature": 0.7,
            },
            "stream": False
        }

        try:
            response = requests.post(f"{self.host}/api/chat", json=payload, timeout=60)
            response.raise_for_status()
            data = response.json()
            reply = data.get("message", {}).get("content", "ขออภัยค่ะ ปุยฝ้ายกำลังประมวลผลอยู่ ลองใหม่อีกครั้งนะคะ")
            
            # บันทึกคำตอบของปุยฝ้ายลงความจำ
            self.memory.add_message("assistant", reply)
            return reply
        except requests.exceptions.ConnectionError:
            return "ไม่สามารถเชื่อมต่อกับ Ollama ในเครื่องได้ค่ะ กรุณาตรวจสอบว่าเปิดโปรแกรม Ollama อยู่หรือไม่ (รันคำสั่ง: ollama serve)"
        except Exception as e:
            return f"เกิดข้อผิดพลาดในการเชื่อมต่อ LLM: {str(e)}"

if __name__ == "__main__":
    client = LocalLLMClient()
    print("Test chat:", client.chat("สวัสดีค่ะปุยฝ้าย", tone="cheerful"))
