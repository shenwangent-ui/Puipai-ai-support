import type { MascotMood, ToneKey } from "../types";

export const MODEL_DISPLAY_NAME = "น้องปุยฝ้าย";
export const MODEL_CODE_NAME = "PuiFai-Cheer";
export const FIXED_VOICE_LABEL = "เสียงประจำตัวน้องปุยฝ้าย (Zephyr)";

export const MASCOT_IMAGES: Record<MascotMood, string> = {
  idle: "/src/assets/images/puifai_idle_1798732131034.jpg",
  thinking: "/src/assets/images/puifai_thinking_1798732131082.jpg",
  listening: "/src/assets/images/puifai_listening_1798732131248.jpg",
  speaking: "/src/assets/images/puifai_speaking_1798732131312.jpg",
};

export const MOOD_LABELS: Record<MascotMood, string> = {
  idle: "พร้อมช่วยงานและรับฟังเสมอ",
  listening: "กำลังตั้งใจฟังอยู่น้า",
  thinking: "กำลังคิดคำตอบและโค้ดให้",
  speaking: "กำลังคุยกับเธออยู่จ้า",
};

export const TONE_OPTIONS: Array<{
  key: ToneKey;
  label: string;
  hint: string;
}> = [
  { key: "cheerful", label: "ทั่วไป", hint: "รอบด้าน สดใส เป็นกันเอง" },
  { key: "coding", label: "สายโค้ด", hint: "เน้นเขียนโค้ดและสร้างเว็บ" },
  { key: "warm", label: "รับฟัง", hint: "อบอุ่น ปลอบโยน ให้กำลังใจ" },
];

export const ENCOURAGEMENT_QUOTES: string[] = [
  "วันนี้เธอเก่งมากเลยนะ จะลุยงานเขียนโค้ดหรือพักหายใจสักนิด ปุยฝ้ายพร้อมช่วยอยู่ข้างๆ เสมอเลย",
  "ไม่ว่าจะโจทย์โค้ดยากๆ หรือวันที่ใจล้า เราค่อยๆ แกะทีละขั้นตอนไปด้วยกันได้น้า",
  "ความพยายามเล็กๆ ที่เธอทำวันนี้ กำลังกลายเป็นผลงานสวยๆ ในวันข้างหน้านะจ๊ะ",
  "อยากสร้างหน้าเว็บใหม่ แก้บั๊ก หรือแค่อยากหาคนรับฟัง ส่งมาให้ปุยฝ้ายได้เลยไม่ต้องเกรงใจนะ",
  "ผิดพลาดนิดหน่อยไม่เป็นไรเลยนะ ทุกครั้งที่แก้บั๊กได้คือเธอเก่งขึ้นอีกขั้นแล้ว",
  "รอยยิ้มของเธอมีค่ามากๆ เลย ขอให้วันนี้เป็นวันที่ใจดีกับเธอนะคะ",
];

export const STARTER_PROMPTS: string[] = [
  "ช่วยสร้างหน้าเว็บนาฬิกาจับเวลาน่ารักๆ พร้อมปุ่มเริ่มและรีเซ็ต",
  "เขียนฟังก์ชัน Python เช็กจำนวนเฉพาะพร้อมอธิบายง่ายๆ",
  "วันนี้เหนื่อยจากงาน ขอคำปรึกษาและกำลังใจหน่อย",
  "ชื่อโมเดลน้องคืออะไร และน้องช่วยทำอะไรได้บ้าง",
];

export const WELCOME_MESSAGE =
  "สวัสดีจ้า! เราชื่อน้องปุยฝ้าย (โมเดล PuiFai-Cheer) เอไอผู้ช่วยรอบด้านที่เกิดจากไอเดียของมนุษย์ผู้สร้างและพลังของเอไอด้วยกันเลยนะ ปุยฝ้ายช่วยได้ทั้งเขียนโค้ด สร้างหน้าเว็บที่รันสดในแชทนี้ได้เลย วิเคราะห์งาน วางแผน รวมถึงรับฟังและให้กำลังใจเธอเสมอ วันนี้ให้ปุยฝ้ายช่วยอะไรดีน้า";
