import os
try:
    from faster_whisper import WhisperModel
except ImportError:
    WhisperModel = None

class LocalSTTClient:
    def __init__(self, model_size="tiny"):
        self.model_size = model_size
        self.model = None

    def _load_model(self):
        if self.model is None and WhisperModel is not None:
            # ใช้ tiny หรือ base สำหรับรันในเครื่องได้เร็ว
            self.model = WhisperModel(self.model_size, device="cpu", compute_type="int8")

    def transcribe(self, audio_path: str) -> str:
        """
        ถอดเสียงพูดจากไฟล์เสียงเป็นข้อความภาษาไทยด้วย Faster-Whisper
        """
        if WhisperModel is None:
            return "ไลบรารี faster-whisper ยังไม่ได้ติดตั้งในเครื่อง"
        
        try:
            self._load_model()
            segments, _ = self.model.transcribe(audio_path, language="th")
            text = " ".join([segment.text for segment in segments])
            return text.strip()
        except Exception as e:
            return f"เกิดข้อผิดพลาดในการถอดเสียง: {str(e)}"

if __name__ == "__main__":
    stt = LocalSTTClient()
    print("STT client initialized.")
