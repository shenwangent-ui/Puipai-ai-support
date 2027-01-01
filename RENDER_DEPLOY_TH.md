# คู่มือขึ้นระบบ Render (เปิดใช้งาน 24 ชม. ไม่ต้องเปิดจอมือถือค้าง)

## ขั้นที่ 1: Deploy บน Render จาก GitHub
1. เข้า [Render Dashboard](https://dashboard.render.com) → กด **New + > Blueprint** (หรือ **Web Service**)
2. เลือก Repository ของโปรเจกต์น้องปุยฝ้าย (`render.yaml` จะตั้งค่า Build/Start, Node 22 และ Region Singapore ให้อัตโนมัติ)
3. กด Deploy แล้วรอจน Health Check (`GET /api/health`) ขึ้นสีเขียว **Live**

> หมายเหตุ: หากใช้แผน Paid และติด Persistent Disk ให้ชี้ `PUIFAI_DATA_DIR=/var/data` เพื่อให้แคชเสียงและคีย์ API Gateway อยู่ถาวรข้ามการรีสตาร์ท (หรือใส่ค่า SHA-256 hash ลง `PUIFAI_API_KEY_HASHES`)

## ขั้นที่ 2: เปิดโหมด 24 ชั่วโมง 100% แบบไม่ต้องเปิดมือถือและไม่ใช้ Gemini
เลือกอย่างใดอย่างหนึ่ง (ตั้งครั้งเดียวใน **Render > Environment** แล้วจบเลยค่ะ):

### วิธี A: ง่ายที่สุด — ใส่แค่คีย์ Groq ฟรี 1 บรรทัด (แนะนำ)
1. สมัครคีย์ฟรีที่ [Groq Console](https://console.groq.com/keys) (ไม่ต้องผูกบัตร)
2. ใน **Render > Environment** เพิ่ม:
   - `GROQ_API_KEY` = `gsk_...` (คีย์ฟรีจาก Groq)
3. ระบบจะทำงาน 24 ชั่วโมงทันที แม้ปิดจอมือถือ:
   - **แชท / เขียนโค้ด:** โมเดลโอเพนซอร์ส `Llama 3.3 70B` (ตอบไว ~0.3 วินาที, ไม่ใช่ Gemini)
   - **ถอดเสียงไมค์ (STT):** `Whisper Large v3 Turbo`
   - **เสียงพูดของปุยฝ้าย (TTS):** เสียง Neural หญิงไทยโทนใสในตัวเซิร์ฟเวอร์ Render เอง (ไม่ต้องใช้ Colab)

> ถ้ามีค่า `PUIFAI_SELF_HOSTED_URL` ของเก่าที่เป็นลิงก์ `.trycloudflare.com` ค้างอยู่ใน Render แนะนำลบออก เพื่อให้เรียก Groq ตรงได้ทันทีโดยไม่เสียเวลารอลิงก์ที่ปิดไปแล้วค่ะ

### วิธี B: โฮสต์โมเดลเสียงของตัวเองฟรี 24 ชม. บน Hugging Face Spaces
1. สร้าง Space ฟรีแบบ **Docker** บน [Hugging Face Spaces](https://huggingface.co/spaces)
2. อัปโหลดไฟล์ `Dockerfile`, `serve_puifai_api.py`, `train_requirements.txt` (คัดลอกจากหน้าตั้งค่าผู้พัฒนา > แท็บ **เทรนโมเดล (.jsonl)**)
3. ตั้งค่า Secrets ใน Space: `PUIFAI_SELF_HOSTED_API_KEY=pf_live_COLAB_SECRET_KEY` และ `PUIFAI_ENABLE_LLM=0` (เพื่อให้ Space รันเสียงสังเคราะห์ `MMS-TTS-THAI-FEMALEV2` + Whisper ฟรีตลอด 24 ชม. โดย RAM ไม่เต็ม)
4. ใส่ใน Render > Environment:
   - `PUIFAI_SELF_HOSTED_TTS_URL` = `https://<user>-<space>.hf.space/api/v1/tts`
   - `PUIFAI_SELF_HOSTED_STT_URL` = `https://<user>-<space>.hf.space/api/v1/stt`
   - `PUIFAI_SELF_HOSTED_API_KEY` = `pf_live_COLAB_SECRET_KEY`
   - (และใส่ `GROQ_API_KEY` เพื่อดูแลส่วนแชท 24 ชม. คู่กัน)

## ขั้นที่ 3: เพิ่มโดเมน Render ใน Firebase
1. คัดลอกโดเมนที่ได้จาก Render (เช่น `puipai-ai-support.onrender.com`)
2. ไปที่ **Firebase Console** (โปรเจกต์ `connector-506813`) → **Authentication > Settings > Authorized domains**
3. กด **Add domain** แล้วใส่ชื่อโดเมน Render ของพี่ลงไป

## ขั้นที่ 4: เสริมพลัง GPU เฉพาะตอนอยากใช้โมเดลเทรนเองบน Colab (ไม่บังคับ)
- เมื่อตั้งค่า `PUIFAI_SELF_HOSTED_API_KEY` ไว้แล้ว หากเปิด Colab รันเมื่อไหร่ ระบบจะดึง Colab มาใช้ชั่วคราวให้อัตโนมัติ
- เมื่อปิด Colab หรือพักจอมือถือ Render จะสลับกลับไปใช้โหมด 24 ชม. (Groq + เสียงในตัว / HF Space) ให้อัตโนมัติทันทีค่ะ
