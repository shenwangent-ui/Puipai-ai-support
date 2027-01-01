import fs from "fs";
import path from "path";
import * as ort from "onnxruntime-node";

const MODEL_ONNX_URL =
  "https://huggingface.co/tranhuyluyen/piper-voices-thai/resolve/main/th_TH-mms_female-medium.onnx";
const MODEL_JSON_URL =
  "https://huggingface.co/tranhuyluyen/piper-voices-thai/resolve/main/th_TH-mms_female-medium.onnx.json";

interface PiperConfig {
  audio?: { sample_rate?: number };
  inference?: { noise_scale?: number; length_scale?: number; noise_w?: number };
  phoneme_id_map?: Record<string, number[]>;
}

const THAI_DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];

const TECH_WORD_MAP: Record<string, string> = {
  "puifai-cheer": "ปุยฝ้าย เชียร์",
  puifai: "ปุยฝ้าย",
  cheer: "เชียร์",
  python: "ไพธอน",
  html: "เอชทีเอ็มแอล",
  css: "ซีเอสเอส",
  javascript: "จาวาสคริปต์",
  typescript: "ไทป์สคริปต์",
  react: "รีแอค",
  node: "โหนด",
  nodejs: "โหนดเจเอส",
  render: "เรนเดอร์",
  colab: "โคแล็บ",
  github: "กิตฮับ",
  groq: "กร็อก",
  llama: "ลามะ",
  whisper: "วิสเปอร์",
  gemini: "เจมินาย",
  chatgpt: "แชทจีพีที",
  openai: "โอเพนเอไอ",
  api: "เอพีไอ",
  ai: "เอไอ",
  gpu: "จีพียู",
  cpu: "ซีพียู",
  tts: "ทีทีเอส",
  stt: "เอสทีที",
  http: "เอชทีทีพี",
  https: "เอชทีทีพีเอส",
  json: "เจสัน",
  jsonl: "เจสันแอล",
  sql: "เอสคิวแอล",
  app: "แอป",
  web: "เว็บ",
  code: "โค้ด",
  server: "เซิร์ฟเวอร์",
  error: "เออร์เรอร์",
  file: "ไฟล์",
  line: "ไลน์",
  youtube: "ยูทูบ",
  ok: "โอเค",
  okay: "โอเค",
  hello: "เฮลโล",
  hi: "ไฮ",
};

function intToThai(n: number): string {
  if (!Number.isFinite(n)) return "";
  n = Math.trunc(n);
  if (n === 0) return "ศูนย์";
  if (n < 0) return "ลบ" + intToThai(-n);
  if (n >= 1_000_000) {
    const millions = Math.floor(n / 1_000_000);
    const rem = n % 1_000_000;
    return intToThai(millions) + "ล้าน" + (rem > 0 ? intToThai(rem) : "");
  }
  const units = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];
  const s = String(n);
  let out = "";
  for (let i = 0; i < s.length; i += 1) {
    const d = Number(s[i]);
    const pos = s.length - i - 1;
    if (d === 0) continue;
    if (pos === 0 && d === 1 && s.length > 1) {
      out += "เอ็ด";
    } else if (pos === 1 && d === 2) {
      out += "ยี่สิบ";
    } else if (pos === 1 && d === 1) {
      out += "สิบ";
    } else {
      out += THAI_DIGITS[d] + (units[pos] || "");
    }
  }
  return out;
}

export function normalizeThaiForVits(text: string): string {
  let out = text.replace(/%/g, " เปอร์เซ็นต์ ");
  for (const [eng, th] of Object.entries(TECH_WORD_MAP)) {
    const escaped = eng.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`\\b${escaped}\\b`, "gi"), ` ${th} `);
  }
  out = out.replace(/(\d+)\.(\d+)/g, (_m, a: string, b: string) => {
    const dec = b
      .split("")
      .map((d) => THAI_DIGITS[Number(d)] ?? "")
      .join("");
    return ` ${intToThai(Number(a))}จุด${dec} `;
  });
  out = out.replace(/\d+/g, (m) => ` ${intToThai(Number(m.slice(0, 12)))} `);
  // Expand Thai repetition mark ๆ conservatively when stuck to a word by pausing slightly
  out = out.replace(/ๆ/g, " ");
  // Keep Thai characters and spaces; turn sentence punctuation into pauses
  out = out.replace(/[^\u0E00-\u0E7F\s]/g, " ");
  return out.replace(/\s+/g, " ").trim();
}

const THAI_COMBINING = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/;

function splitLongThaiToken(token: string, maxLen = 28): string[] {
  if (token.length <= maxLen) return [token];
  const parts: string[] = [];
  let start = 0;
  while (start < token.length) {
    let end = Math.min(start + maxLen, token.length);
    if (end < token.length) {
      // Advance slightly so we never split before a combining tone/vowel mark
      while (end < token.length && end < start + maxLen + 6 && THAI_COMBINING.test(token[end])) {
        end += 1;
      }
    }
    parts.push(token.slice(start, end));
    start = end;
  }
  return parts;
}

function chunkThaiText(normalized: string, maxChunkChars = 28): string[] {
  const words = normalized.split(" ").filter(Boolean).flatMap((w) => splitLongThaiToken(w, maxChunkChars));
  const chunks: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChunkChars) {
      current += " " + w;
    } else {
      chunks.push(current);
      current = w;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : ["ปุยฝ้ายพร้อมช่วยแล้วค่ะ"];
}

function encodePcm16Wav(samples: Float32Array, sampleRate: number): Buffer {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  const gain = peak > 0.001 ? Math.min(3.0, 0.9 / peak) : 1.0;

  const dataByteLength = samples.length * 2;
  const buf = Buffer.allocUnsafe(44 + dataByteLength);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataByteLength, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16); // PCM fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // Byte rate
  buf.writeUInt16LE(2, 32); // Block align
  buf.writeUInt16LE(16, 34); // Bits per sample
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataByteLength, 40);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] * gain));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buf;
}

async function downloadFileIfMissing(url: string, destPath: string): Promise<void> {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) return;
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${Date.now()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`ดาวน์โหลดไฟล์เสียงไม่สำเร็จ (HTTP ${res.status})`);
    }
    const arrayBuf = await res.arrayBuffer();
    fs.writeFileSync(tmpPath, Buffer.from(arrayBuf));
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

let cachedSession: ort.InferenceSession | null = null;
let cachedConfig: PiperConfig | null = null;
let loadPromise: Promise<{ session: ort.InferenceSession; config: PiperConfig }> | null = null;
let inferQueue: Promise<unknown> = Promise.resolve();

async function ensureSession(
  dataDir: string
): Promise<{ session: ort.InferenceSession; config: PiperConfig }> {
  if (cachedSession && cachedConfig) {
    return { session: cachedSession, config: cachedConfig };
  }
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const modelDir = path.join(dataDir, "models");
    const onnxPath = path.join(modelDir, "th_TH-mms_female-medium.onnx");
    const jsonPath = path.join(modelDir, "th_TH-mms_female-medium.onnx.json");

    await Promise.all([
      downloadFileIfMissing(MODEL_JSON_URL, jsonPath),
      downloadFileIfMissing(MODEL_ONNX_URL, onnxPath),
    ]);

    const config = JSON.parse(fs.readFileSync(jsonPath, "utf-8")) as PiperConfig;
    const session = await ort.InferenceSession.create(onnxPath, {
      executionProviders: ["cpu"],
      intraOpNumThreads: 1,
      interOpNumThreads: 1,
      enableCpuMemArena: false,
      enableMemPattern: false,
      graphOptimizationLevel: "basic",
    });

    cachedConfig = config;
    cachedSession = session;
    return { session, config };
  })().finally(() => {
    loadPromise = null;
  });

  return loadPromise;
}

export function warmupLocalThaiTts(dataDir: string): void {
  void ensureSession(dataDir).catch((err) => {
    console.warn("Background local Thai TTS warmup skipped:", err instanceof Error ? err.message : err);
  });
}

function textToMmsIds(chunk: string, phonemeIdMap: Record<string, number[]>): number[] {
  const ids: number[] = [0];
  for (const ch of chunk) {
    const mapped = phonemeIdMap[ch];
    if (Array.isArray(mapped) && mapped.length > 0) {
      // Piper's phoneme_id_map multi-id entries (e.g. "ำ": [38, 0, 0]) already embed internal PAD zeros.
      ids.push(...mapped, 0);
    }
  }
  return ids;
}

function trimEdgeSilence(samples: Float32Array, threshold = 0.004): Float32Array {
  let start = 0;
  while (start < samples.length && Math.abs(samples[start]) < threshold) start += 1;
  let end = samples.length;
  while (end > start && Math.abs(samples[end - 1]) < threshold) end -= 1;
  const padStart = Math.max(0, start - 350);
  const padEnd = Math.min(samples.length, end + 450);
  return samples.subarray(padStart, padEnd);
}

export async function synthesizeLocalThaiTts(rawText: string, dataDir: string): Promise<Buffer> {
  const task = inferQueue.then(async () => {
    const { session, config } = await ensureSession(dataDir);
    const phonemeIdMap = config.phoneme_id_map || {};
    const baseSampleRate = config.audio?.sample_rate || 22050;
    const noiseScale = config.inference?.noise_scale ?? 0.667;
    const lengthScale = 0.94;
    const noiseW = config.inference?.noise_w ?? 0.8;

    const normalized = normalizeThaiForVits(rawText) || "ปุยฝ้ายพร้อมช่วยแล้วค่ะ";
    const chunks = chunkThaiText(normalized, 45);
    const segments: Float32Array[] = [];
    const gapSamples = Math.round(baseSampleRate * 0.1);
    let totalSamples = 0;

    for (let i = 0; i < chunks.length; i += 1) {
      const ids = textToMmsIds(chunks[i], phonemeIdMap);
      if (ids.length <= 1) continue;

      const inputTensor = new ort.Tensor(
        "int64",
        BigInt64Array.from(ids.map((n) => BigInt(n))),
        [1, ids.length]
      );
      const lengthsTensor = new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]);
      const scalesTensor = new ort.Tensor(
        "float32",
        Float32Array.from([noiseScale, lengthScale, noiseW]),
        [3]
      );

      const outputs = await session.run({
        input: inputTensor,
        input_lengths: lengthsTensor,
        scales: scalesTensor,
      });

      const outTensor = outputs[session.outputNames[0]];
      const rawData = outTensor?.data;
      if (rawData instanceof Float32Array && rawData.length > 0) {
        const trimmed = trimEdgeSilence(rawData);
        if (trimmed.length > 0) {
          if (segments.length > 0) {
            totalSamples += gapSamples;
          }
          segments.push(trimmed);
          totalSamples += trimmed.length;
        }
      }
    }

    if (segments.length === 0 || totalSamples === 0) {
      throw new Error("ไม่สามารถสร้างคลื่นเสียงภาษาไทยได้");
    }

    const merged = new Float32Array(totalSamples);
    let offset = 0;
    for (let i = 0; i < segments.length; i += 1) {
      if (i > 0) offset += gapSamples;
      merged.set(segments[i], offset);
      offset += segments[i].length;
    }

    // Slight +3% sample-rate brightness lift matches PuiFai's cheerful young female character cleanly.
    const cheerfulSampleRate = Math.round(baseSampleRate * 1.03);
    return encodePcm16Wav(merged, cheerfulSampleRate);
  });

  inferQueue = task.catch(() => undefined);
  return task;
}
