import { ArrowLeft, Mic, RotateCcw, Square, Volume2 } from "lucide-react";
import { MODEL_CODE_NAME, MODEL_DISPLAY_NAME, MOOD_LABELS } from "../data/companion";
import type { MascotMood } from "../types";
import { MascotAvatar } from "./MascotAvatar";

interface VoiceModeViewProps {
  mood: MascotMood;
  isRecording: boolean;
  isProcessing: boolean;
  isSpeaking: boolean;
  recordingSeconds: number;
  micLevel: number;
  lastUserTranscript: string;
  lastReplyText: string;
  hasReplayAudio: boolean;
  errorMessage: string | null;
  onDismissError: () => void;
  onToggleTalk: () => void;
  onCancelRecording: () => void;
  onReplayLast: () => void;
  onStopSpeaking: () => void;
  onBackToChat: () => void;
}

const BAR_FACTORS = [0.45, 0.72, 1.0, 0.85, 0.6, 0.92, 0.5];

export function VoiceModeView({
  mood,
  isRecording,
  isProcessing,
  isSpeaking,
  recordingSeconds,
  micLevel,
  lastUserTranscript,
  lastReplyText,
  hasReplayAudio,
  errorMessage,
  onDismissError,
  onToggleTalk,
  onCancelRecording,
  onReplayLast,
  onStopSpeaking,
  onBackToChat,
}: VoiceModeViewProps) {
  const statusHeadline = isRecording
    ? `กำลังฟังเสียงของเธอ... (${recordingSeconds} วินาที)`
    : isProcessing
      ? "ปุยฝ้ายกำลังฟังและเตรียมคำตอบให้น้า"
      : isSpeaking
        ? "น้องปุยฝ้ายกำลังพูดคุยกับเธอ"
        : MOOD_LABELS[mood];

  return (
    <section className="bg-white rounded-3xl border border-[#E2E8F0] min-h-[600px] lg:h-[calc(100vh-8rem)] p-6 sm:p-10 flex flex-col items-center justify-between gap-8">
      <div className="w-full flex flex-col items-center gap-2">
        <div className="w-full flex items-center justify-start">
          <button
            type="button"
            onClick={onBackToChat}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#64748B] hover:text-[#1E293B] cursor-pointer min-h-[36px] px-2 -ml-2 rounded-lg transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>กลับไปหน้าแชท</span>
          </button>
        </div>

        <div className="text-center space-y-1.5">
          <p className="text-xs text-[#64748B]">
            <span>โหมดคุยด้วยเสียง</span>
            <span className="mx-1.5" aria-hidden="true">
              ·
            </span>
            <span>{MODEL_CODE_NAME}</span>
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#1E293B] text-balance">
            {statusHeadline}
          </h1>
        </div>
      </div>

      <div className="flex flex-col items-center gap-6 w-full max-w-xl">
        <div className="w-56 sm:w-64">
          <MascotAvatar mood={mood} roundedClass="rounded-[32px]" />
        </div>

        {/* Live Audio Waveform Bars (real AnalyserNode level when recording) */}
        <div className="h-10 flex items-center justify-center gap-2" aria-hidden="true">
          {BAR_FACTORS.map((factor, index) => {
            const activeScale = isRecording
              ? Math.max(0.22, Math.min(1, micLevel * factor * 1.3 + 0.15))
              : isSpeaking
                ? 0.35 + ((index % 3) * 0.25)
                : 0.16;

            return (
              <span
                key={index}
                className={`w-1.5 rounded-full transition-transform duration-100 ${
                  isRecording
                    ? "bg-[#E15B64]"
                    : isSpeaking
                      ? "bg-[#3B82F6]"
                      : "bg-[#CBD5E1]"
                }`}
                style={{
                  height: "36px",
                  transform: `scaleY(${activeScale})`,
                }}
              />
            );
          })}
        </div>

        <div className="w-full space-y-3 text-center">
          {lastUserTranscript && (
            <p className="text-sm text-[#64748B]">
              <span className="font-medium text-[#475569]">เธอพูดว่า: </span>
              <span>“{lastUserTranscript}”</span>
            </p>
          )}
          {lastReplyText && (
            <p className="text-base sm:text-lg leading-relaxed text-[#1E293B] text-balance">
              {lastReplyText}
            </p>
          )}
          {!lastUserTranscript && !lastReplyText && (
            <p className="text-sm sm:text-base text-[#64748B] leading-relaxed">
              แตะปุ่มไมโครโฟนด้านล่าง แล้วเล่าเรื่องในใจให้ {MODEL_DISPLAY_NAME} ฟังได้เลย พอพูดจบให้แตะอีกครั้งเพื่อส่งเสียงน้า
            </p>
          )}
        </div>
      </div>

      <div className="w-full flex flex-col items-center gap-4">
        {errorMessage && (
          <div className="w-full max-w-md px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between gap-3 text-sm text-[#B91C1C]">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="text-xs font-medium underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              ปิด
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3">
          {isRecording && (
            <button
              type="button"
              onClick={onCancelRecording}
              className="min-h-[48px] px-5 py-2.5 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              ยกเลิก
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTalk}
            disabled={isProcessing}
            className={`min-h-[56px] px-8 py-3 rounded-full font-medium text-base flex items-center justify-center gap-3 transition-all cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#E15B64]/30 ${
              isRecording
                ? "bg-[#1E293B] hover:bg-[#0F172A] text-white"
                : "bg-[#E15B64] hover:bg-[#CC4851] text-white shadow-sm"
            }`}
          >
            {isRecording ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                <span>หยุดและส่งเสียง</span>
              </>
            ) : (
              <>
                <Mic className="w-5 h-5" />
                <span>{isProcessing ? "กำลังประมวลผล..." : "แตะเพื่อเริ่มพูด"}</span>
              </>
            )}
          </button>

          {isSpeaking ? (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="min-h-[48px] px-5 py-2.5 rounded-full bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Square className="w-4 h-4 fill-current" />
              <span>หยุดพูด</span>
            </button>
          ) : (
            hasReplayAudio && (
              <button
                type="button"
                onClick={onReplayLast}
                className="min-h-[48px] px-5 py-2.5 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
                <span>ฟังซ้ำ</span>
              </button>
            )
          )}
        </div>

        <p className="text-xs text-[#94A3B8] flex items-center gap-1.5">
          <Volume2 className="w-3.5 h-3.5" />
          <span>ตอบกลับเป็นเสียงภาษาไทยอัตโนมัติ</span>
        </p>
      </div>
    </section>
  );
}
