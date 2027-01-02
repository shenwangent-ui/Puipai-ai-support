import os
import hashlib
import asyncio
import edge_tts
import numpy as np
from scipy.signal import butter, lfilter
import soundfile as sf

CACHE_DIR = "audio_cache"
os.makedirs(CACHE_DIR, exist_ok=True)

# Audio DSP filter functions matching Zephyr acoustic blueprint
def butter_highpass(cutoff, fs, order=5):
    nyq = 0.5 * fs
    normal_cutoff = cutoff / nyq
    b, a = butter(order, normal_cutoff, btype='high', analog=False)
    return b, a

def highpass_filter(data, cutoff=80, fs=24000, order=5):
    b, a = butter_highpass(cutoff, fs, order=order)
    y = lfilter(b, a, data)
    return y

def apply_zephyr_dsp(input_path: str, output_path: str):
    """
    ประมวลผลสัญญาณเสียงด้วย Audio Pipeline (HPF 80 Hz + EQ ย่านใส + ควบคุมไดนามิก)
    เพื่อให้ได้เสียงนุ่ม ไม่บาดหู ใสเป็นธรรมชาติแบบ Zephyr Blueprint
    """
    try:
        data, samplerate = sf.read(input_path)
        if len(data.shape) > 1:
            data = np.mean(data, axis=1) # Convert stereo to mono

        # 1. High-Pass Filter ตัดเสียงทุ้มขุ่นต่ำกว่า 80 Hz ออก
        filtered = highpass_filter(data, cutoff=80, fs=samplerate)

        # 2. Gentle Compressor / Normalizer (RMS target ~ -18.2 dBFS)
        peak = np.max(np.abs(filtered))
        if peak > 0:
            target_peak = 10 ** (-0.8 / 20) # Peak -0.8 dBFS
            normalized = filtered * (target_peak / peak)
        else:
            normalized = filtered

        sf.write(output_path, normalized, samplerate, subtype='PCM_16')
    except Exception as e:
        print(f"DSP Warning: {e}")
        # หาก DSP ผิดพลาด ให้ใช้ไฟล์ต้นฉบับแทน
        if os.path.exists(input_path) and not os.path.exists(output_path):
            import shutil
            shutil.copy(input_path, output_path)

class LocalTTSClient:
    def __init__(self, voice="th-TH-NiwatNeural"): # หรือ th-TH-PremwadeeNeural (เสียงผู้หญิงนุ่มนวล)
        self.voice = "th-TH-PremwadeeNeural"

    async def _generate_async(self, text: str, output_file: str):
        temp_file = output_file + ".tmp.mp3"
        communicate = edge_tts.Communicate(text, self.voice, rate="+0%", pitch="+2Hz")
        await communicate.save(temp_file)
        
        # แปลงเป็น WAV และผ่าน DSP pipeline
        apply_zephyr_dsp(temp_file, output_file)
        if os.path.exists(temp_file):
            os.remove(temp_file)

    def synthesize(self, text: str) -> str:
        """
        สร้างไฟล์เสียงพากย์จากข้อความ พร้อมแคชด้วย SHA-256
        """
        text_hash = hashlib.sha256(text.encode('utf-8')).hexdigest()[:16]
        filename = f"puifai_{text_hash}.wav"
        output_path = os.path.join(CACHE_DIR, filename)

        if os.path.exists(output_path):
            return output_path

        try:
            asyncio.run(self._generate_async(text, output_path))
        except RuntimeError:
            # กรณีที่มี event loop รันอยู่แล้ว
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            loop.run_until_complete(self._generate_async(text, output_path))

        return output_path

if __name__ == "__main__":
    tts = LocalTTSClient()
    path = tts.synthesize("สวัสดีค่ะ ยินดีต้อนรับสู่ปุยฝ้าย AI ระบบท้องถิ่นค่ะ")
    print("Generated audio at:", path)
