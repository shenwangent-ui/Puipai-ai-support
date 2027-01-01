import type { MascotMood, ToneKey } from "../types";

export const MODEL_DISPLAY_NAME = "น้องปุยฝ้าย";
export const MODEL_CODE_NAME = "PuiFai-Cheer";
export const FIXED_VOICE_LABEL = "Zephyr · นุ่มใส สดใสสุภาพ";

export const MASCOT_IMAGES: Record<MascotMood, string> = {
  idle: "/src/assets/images/puifai_idle_1798732131034.jpg",
  listening: "/src/assets/images/puifai_listening_1798732131248.jpg",
  thinking: "/src/assets/images/puifai_thinking_1798732131082.jpg",
  speaking: "/src/assets/images/puifai_speaking_1798732131312.jpg",
};

export const MOOD_LABELS: Record<MascotMood, string> = {
  idle: "พร้อมคุยและช่วยงานเสมอ",
  listening: "กำลังตั้งใจฟังอยู่น้า",
  thinking: "กำลังคิดคำตอบให้อยู่จ้า",
  speaking: "กำลังพูดคุยกับเธอ",
};

export const TONE_OPTIONS: Array<{
  key: ToneKey;
  label: string;
  hint: string;
}> = [
  {
    key: "cheerful",
    label: "สดใส",
    hint: "คุยสนุก ให้กำลังใจ",
  },
  {
    key: "coding",
    label: "สายโค้ด",
    hint: "เขียนเว็บ แก้บั๊ก",
  },
  {
    key: "warm",
    label: "รับฟัง",
    hint: "อบอุ่น อ่อนโยน",
  },
];

export const WELCOME_MESSAGE =
  "สวัสดีจ้า! ปุยฝ้าย (PuiFai-Cheer) พร้อมเป็นทั้งเพื่อนคุยและผู้ช่วยเขียนโค้ดสร้างเว็บให้เธอน้า วันนี้อยากชวนคุยเรื่องอะไร หรือให้ช่วยเขียนอะไรบอกได้เลยค่ะ";

export const ENCOURAGEMENT_QUOTES: string[] = [
  "ไม่ว่าวันนี้จะเจอเรื่องยากแค่ไหน เธอไม่ได้สู้คนเดียวน้า ปุยฝ้ายอยู่ตรงนี้คอยช่วยเสมอค่ะ",
  "ก้าวเล็กๆ ที่เธอลงมือทำวันนี้ คือก้าวสำคัญที่พาไปสู่ความสำเร็จในวันหน้าเลยนะ เก่งมากแล้วจ้า",
  "ถ้าโค้ดพังหรือติดบั๊ก อย่าเพิ่งท้อน้า พักจิบน้ำสักนิดแล้วค่อยๆ ไล่แก้ไปทีละบรรทัดกับปุยฝ้ายได้เลย",
  "ความพยายามของเธอมีค่าเสมอ ถึงวันนี้จะยังมองไม่เห็นผล แต่ทุกอย่างกำลังเติบโตอยู่เงียบๆ นะคะ",
  "เหนื่อยก็พักได้ ไม่ต้องกดดันตัวเองตลอดเวลาก็ได้น้า ชาร์จพลังแล้วค่อยลุยต่อไปด้วยกันค่ะ",
];

export const STARTER_PROMPTS: string[] = [
  "ช่วยสร้างหน้าเว็บนาฬิกาจับเวลาสไตล์น่ารักๆ ให้หน่อย",
  "วันนี้รู้สึกเหนื่อยกับงานมาก ขอกำลังใจหน่อยได้ไหม",
  "ช่วยเขียนฟังก์ชัน Python สรุปยอดขายแบบอ่านง่ายๆ หน่อย",
  "ปุยฝ้ายช่วยวางแผนเรียนรู้การเขียนเว็บจากศูนย์ทีละขั้นหน่อย",
];
