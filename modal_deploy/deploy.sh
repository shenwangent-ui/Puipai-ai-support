#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
API_KEY="${PUIFAI_SELF_HOSTED_API_KEY:-pf_live_COLAB_SECRET_KEY}"
APP_URL="${PUIFAI_APP_URL:-https://puipai-ai-support.onrender.com}"

echo "=== 1/5 ติดตั้ง Modal CLI ==="
python3 -m pip install -q -U modal

if [ ! -s "${HOME}/.modal.toml" ]; then
  echo "=== 2/5 กรุณากดลิงก์ที่ขึ้นมาเพื่อล็อกอิน Modal.com ==="
  python3 -m modal setup
else
  echo "=== 2/5 ล็อกอิน Modal.com อยู่แล้ว ==="
fi

echo "=== 3/5 สร้างพื้นที่เก็บไฟล์เสียงและอัปโหลด puifai_0.1.wav ==="
python3 -m modal volume create puifai-f5-cache >/dev/null 2>&1 || true
python3 -m modal volume put --force puifai-f5-cache "${SCRIPT_DIR}/puifai_0.1.wav" /puifai_0.1.wav

echo "=== 4/5 ตั้งค่าคีย์ความปลอดภัย ==="
python3 -m modal secret create --force puifai-secret "PUIFAI_SELF_HOSTED_API_KEY=${API_KEY}"

echo "=== 5/5 กำลัง Deploy เสียงปุยฝ้าย (F5-TTS-TH-V2) บน Modal.com ==="
DEPLOY_OUT="$(python3 -m modal deploy "${SCRIPT_DIR}/modal_f5_tts.py" 2>&1 | tee /dev/stderr)"

MODAL_URL="$(echo "${DEPLOY_OUT}" | grep -Eo 'https://[a-zA-Z0-9.-]+\.modal\.run' | head -n 1 || true)"

echo ""
echo "=========================================================="
echo "เสร็จแล้ว! ปิดหน้าจอ/เทอร์มินัลได้เลยค่ะ"
if [ -n "${MODAL_URL}" ]; then
  echo "กำลังเชื่อมต่อเข้าเว็บ Render ให้อัตโนมัติ..."
  curl -sS -X POST "${APP_URL}/api/v1/internal/register-worker" \
    -H "Authorization: Bearer ${API_KEY}" \
    -H "Content-Type: application/json" \
    -d "{\"baseUrl\":\"${MODAL_URL}\"}" >/dev/null 2>&1 || true
  echo ""
  echo "ค่าสำหรับวางถาวรใน Render > Environment (ทำครั้งเดียวจบ):"
  echo "PUIFAI_SELF_HOSTED_TTS_URL=${MODAL_URL}"
  echo "PUIFAI_SELF_HOSTED_API_KEY=${API_KEY}"
else
  echo "คัดลอกลิงก์ https://...modal.run ด้านบนไปวางใน Render > Environment:"
  echo "PUIFAI_SELF_HOSTED_TTS_URL=<ลิงก์ที่ขึ้นด้านบน>"
  echo "PUIFAI_SELF_HOSTED_API_KEY=${API_KEY}"
fi
echo "=========================================================="
