import os
import hashlib
import asyncio
import re
import subprocess
import edge_tts
import numpy as np
from scipy.signal import butter, lfilter
import soundfile as sf

CACHE_DIR = "audio_cache"
os.makedirs(CACHE_DIR, exist_ok=True)

def normalize_text_for_tts(text: str) -> str:
    without_code = re.sub(
        r'```[a-zA-Z0-9_-]*\n[\s\S]*?```',
        ' ปุยฝ้ายแนบโค้ดไว้ให้ในกล่องข้อความแล้วนะคะ ',
        text
    )
    clean = re.sub(r'[*_~`#>\[\]()]+', '', without_code)
    clean = re.sub(r'https?://\S+', 'ลิงก์เว็บไซต์', clean)
    clean = re.sub(r'\s+', ' ', clean).strip()
    return clean[:400]

def butter_highpass(cutoff, fs, order=5):
    nyq = 0.5 * fs
    normal_cutoff = cutoff / nyq
    b, a = butter(order, normal_cutoff, btype='high', analog=False)
    return b, a

def highpass_filter(data, cutoff=80, fs=24000, order=5):
    b, a = butter_highpass(cutoff, fs, order=order)
    y = lfilter(b, a, data)
    return y

def apply_puifai_01_dsp(input_wav_path: str, output_path: str):
    """
    Audio Pipeline ปุยฝ้าย 0.1 (3 ขั้นตอน):
    1. High-Pass Filter ที่ 80 Hz (ตัดเสียงทุ้มขุ่น)
    2. RMS Normalization ไปที่เป้าหมาย -18.2 dBFS
    3. Peak Limiter ไม่ให้เกิน -0.8 dBFS
    """
    try:
        data, samplerate = sf.read(input_wav_path)
        if len(data.shape) > 1:
            data = np.mean(data, axis=1)

        # 1. High-Pass Filter 80 Hz
        filtered = highpass_filter(data, cutoff=80, fs=samplerate)

        # 2. RMS Normalization (-18.2 dBFS target)
        rms = np.sqrt(np.mean(filtered**2))
        target_rms = 10 ** (-18.2 / 20)
        if rms > 0:
            gain = target_rms / rms
            normalized = filtered * gain
        else:
            normalized = filtered

        # 3. Peak Limiter (-0.8 dBFS max)
        peak_limit = 10 ** (-0.8 / 20)
        peak = np.max(np.abs(normalized))
        if peak > peak_limit:
            normalized = normalized * (peak_limit / peak)

        sf.write(output_path, normalized, samplerate, subtype='PCM_16')
    except Exception as e:
        print(f"DSP Warning: {e}")
        if os.path.exists(input_wav_path) and not os.path.exists(output_path):
            import shutil
            shutil.copy(input_wav_path, output_path)

def convert_mp3_to_wav(mp3_path: str, wav_path: str):
    """
    แปลงไฟล์ MP3 จาก edge-tts เป็น WAV (24 kHz Mono) ผ่าน ffmpeg
    """
    try:
        subprocess.run([
            "ffmpeg", "-y", "-i", mp3_path,
            "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", wav_path
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    except Exception:
        pass

class LocalTTSClient:
    def __init__(self, voice="th-TH-PremwadeeNeural"):
        self.voice = voice

    async def _generate_async(self, text: str, output_file: str, tone: str = "cheerful"):
        normalized_text = normalize_text_for_tts(text)
        temp_mp3 = output_file + ".tmp.mp3"
        temp_wav = output_file + ".tmp.wav"

        if tone == "cheerful":
            rate, pitch = "+4%", "+2Hz"
        elif tone == "warm":
            rate, pitch = "-5%", "-1Hz"
        else:
            rate, pitch = "+0%", "+0Hz"

        communicate = edge_tts.Communicate(normalized_text, self.voice, rate=rate, pitch=pitch)
        await communicate.save(temp_mp3)
        
        convert_mp3_to_wav(temp_mp3, temp_wav)
        if not os.path.exists(temp_wav) and os.path.exists(temp_mp3):
            import shutil
            shutil.copy(temp_mp3, temp_wav)

        apply_puifai_01_dsp(temp_wav, output_file)

        for f in [temp_mp3, temp_wav]:
            if os.path.exists(f):
                os.remove(f)

    def synthesize(self, text: str, tone: str = "cheerful") -> str:
        hash_input = f"{tone}:{text}"
        text_hash = hashlib.sha256(hash_input.encode('utf-8')).hexdigest()[:16]
        filename = f"puifai_{tone}_{text_hash}.wav"
        output_path = os.path.join(CACHE_DIR, filename)

        if os.path.exists(output_path):
            return output_path

        try:
            asyncio.run(self._generate_async(text, output_path, tone=tone))
        except RuntimeError:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            loop.run_until_complete(self._generate_async(text, output_path, tone=tone))

        return output_path

if __name__ == "__main__":
    tts = LocalTTSClient()
    path = tts.synthesize("สวัสดีค่ะ ทดสอบระบบเสียงปุยฝ้าย 0.1", tone="cheerful")
    print("Generated audio at:", path)
