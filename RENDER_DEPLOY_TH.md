# คู่มือขึ้นระบบ Render (4 ขั้นตอน)

## ขั้นที่ 1: Deploy บน Render จาก GitHub
1. เข้า [Render Dashboard](https://dashboard.render.com) → กด **New + > Blueprint** (หรือ **Web Service**)
2. เลือก Repository ของโปรเจกต์น้องปุยฝ้าย (`render.yaml` จะตั้งค่า Build/Start, Node 22 และ Region Singapore ให้อัตโนมัติ)
3. ใส่ Environment Variable:
   - `GEMINI_API_KEY` = คีย์ระบบสำหรับโหมดสำรอง (แนะนำ Pay-as-you-go หากต้องการรองรับผู้ใช้จำนวนมาก)
   - `NODE_ENV` = `production`
4. กด Deploy แล้วรอจน Health Check (`GET /api/health`) ขึ้นสีเขียว **Live**

> หมายเหตุ: หากใช้แผน Paid และติด Persistent Disk ให้ชี้ `PUIFAI_DATA_DIR=/var/data` เพื่อให้แคชเสียงและคีย์ API Gateway อยู่ถาวรข้ามการรีสตาร์ท (หรือใส่ค่า SHA-256 hash ลง `PUIFAI_API_KEY_HASHES`)

## ขั้นที่ 2: เพิ่มโดเมน Render ใน Firebase
1. คัดลอกโดเมนที่ได้จาก Render (เช่น `puifai-cheer.onrender.com`)
2. ไปที่ **Firebase Console** (โปรเจกต์ `connector-506813`) → **Authentication > Settings > Authorized domains**
3. กด **Add domain** แล้วใส่ชื่อโดเมน Render ของพี่ลงไป
4. ตรวจสอบและปรับกฎความปลอดภัยใน `firestore.rules` เพิ่มเติมก่อนเปิดใช้งานจริงในวงกว้าง

## ขั้นที่ 3: เชื่อมระบบล็อกอินเดิมของพี่ (เมื่อพร้อม)
- ส่งรายละเอียด API / OAuth หรือรูปแบบ Token ของระบบล็อกอินเดิมมาให้เชื่อมแทนปุ่มชั่วคราวได้เลย

## ขั้นที่ 4: สลับไปใช้โมเดลและเสียง GPU ของตัวเอง (ไม่จำกัด 100%)
1. นำไฟล์ `.jsonl` และสคริปต์ใน `src/data/trainingFiles.ts` (`train_puifai_lora.py`, `serve_puifai_api.py`) ไปเทรนและเปิดรันบน RunPod / Modal
2. เพิ่ม Environment Variables ใน Render:
   - `PUIFAI_SELF_HOSTED_URL` = `https://<gpu-server>/api/v1/chat`
   - `PUIFAI_SELF_HOSTED_TTS_URL` = `https://<gpu-server>/api/v1/tts`
   - `PUIFAI_SELF_HOSTED_STT_URL` = `https://<gpu-server>/api/v1/stt`
   - `PUIFAI_SELF_HOSTED_API_KEY` = คีย์ภายในสำหรับคุยกับเซิร์ฟเวอร์ GPU
3. Render จะรีสตาร์ทและสลับไปใช้โมเดลของพี่ทันทีโดยไม่ต้องแก้โค้ดค่ะ
