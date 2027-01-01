import { RefreshCw, RotateCcw, Volume2 } from "lucide-react";
import {
  ENCOURAGEMENT_QUOTES,
  FIXED_VOICE_LABEL,
  MODEL_CODE_NAME,
  MODEL_DISPLAY_NAME,
  MOOD_LABELS,
  STARTER_PROMPTS,
  TONE_OPTIONS,
} from "../data/companion";
import type { MascotMood, ToneKey } from "../types";
import { MascotAvatar } from "./MascotAvatar";

interface CompanionPanelProps {
  mood: MascotMood;
  tone: ToneKey;
  onToneChange: (tone: ToneKey) => void;
  quoteIndex: number;
  onNextQuote: () => void;
  onPickPrompt: (prompt: string) => void;
  onResetChat: () => void;
  isBusy: boolean;
}

export function CompanionPanel({
  mood,
  tone,
  onToneChange,
  quoteIndex,
  onNextQuote,
  onPickPrompt,
  onResetChat,
  isBusy,
}: CompanionPanelProps) {
  const quote = ENCOURAGEMENT_QUOTES[quoteIndex % ENCOURAGEMENT_QUOTES.length];
  const currentTone = TONE_OPTIONS.find((item) => item.key === tone);

  return (
    <aside className="bg-white rounded-3xl border border-[#E2E8F0] p-6 flex flex-col gap-5 h-fit lg:sticky lg:top-24">
      <div className="flex flex-col items-center text-center gap-3.5">
        <div className="w-44 sm:w-48">
          <MascotAvatar mood={mood} roundedClass="rounded-3xl" />
        </div>

        <div className="space-y-1">
          <h2 className="font-display text-2xl font-medium text-[#1E293B] tracking-tight">
            {MODEL_DISPLAY_NAME}
          </h2>
          <p className="text-xs text-[#64748B]">
            <span>{MODEL_CODE_NAME}</span>
            <span className="mx-1.5" aria-hidden="true">
              ·
            </span>
            <span>{MOOD_LABELS[mood]}</span>
          </p>
          <p className="text-xs text-[#94A3B8]">
            เอไอผู้ช่วยรอบด้านจากไอเดียมนุษย์และพลังเอไอ
          </p>
        </div>
      </div>

      <div className="pt-4 border-t border-[#E2E8F0] space-y-2.5">
        <p className="text-sm leading-relaxed text-[#334155]">{quote}</p>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onNextQuote}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E15B64] hover:text-[#CC4851] transition-colors cursor-pointer min-h-[34px] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>สุ่มกำลังใจ</span>
          </button>

          <button
            type="button"
            onClick={onResetChat}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#1E293B] transition-colors cursor-pointer min-h-[34px] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>เริ่มแชทใหม่</span>
          </button>
        </div>
      </div>

      <div className="pt-4 border-t border-[#E2E8F0] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#64748B]">โหมดผู้ช่วย</span>
          <span className="text-xs text-[#94A3B8] truncate">{currentTone?.hint}</span>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-[#F1F5F9] rounded-xl">
          {TONE_OPTIONS.map((option) => {
            const active = tone === option.key;
            return (
              <button
                key={option.key}
                type="button"
                onClick={() => onToneChange(option.key)}
                className={`min-h-[36px] px-2 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E15B64]/40 ${
                  active
                    ? "bg-white text-[#1E293B] shadow-sm"
                    : "text-[#64748B] hover:text-[#1E293B]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-[#64748B] flex items-center gap-2 pt-0.5">
          <Volume2 className="w-3.5 h-3.5 text-[#E15B64] shrink-0" />
          <span className="truncate">{FIXED_VOICE_LABEL}</span>
        </p>
      </div>

      <div className="pt-4 border-t border-[#E2E8F0] space-y-1.5">
        <span className="text-xs font-medium text-[#64748B] block">ลองถามหรือสั่งสร้างเว็บ</span>
        <div className="divide-y divide-[#F1F5F9]">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={isBusy}
              onClick={() => onPickPrompt(prompt)}
              className="w-full text-left py-2.5 text-sm text-[#334155] hover:text-[#E15B64] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed leading-snug"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
