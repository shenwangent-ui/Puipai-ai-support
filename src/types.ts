export type ToneKey = "cheerful" | "coding" | "warm";
export type MascotMood = "idle" | "listening" | "thinking" | "speaking";
export type AppTab = "chat" | "voice" | "settings" | "devtools";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  viaVoice?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  preview: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface AppPrefs {
  tone: ToneKey;
  autoSpeak: boolean;
  saveHistory: boolean;
  allowTrainingExport: boolean;
  preferLocalVoice?: boolean;
}

export interface EvalCaseSummary {
  id: string;
  category: string;
  title: string;
  prompt: string;
}

export interface EvalCaseResult extends EvalCaseSummary {
  reply: string;
  status: "pass" | "warn" | "fail";
  score: number;
  reason: string;
  latencyMs: number;
}

export interface DailyUsage {
  date: string;
  chatCount: number;
  codingCount: number;
  voiceCount: number;
}
