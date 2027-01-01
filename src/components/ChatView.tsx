import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { AudioLines, Check, Copy, Mic, Send, Square, Volume2 } from "lucide-react";
import { MODEL_DISPLAY_NAME, STARTER_PROMPTS } from "../data/companion";
import type { ChatMessage, MascotMood } from "../types";
import { MascotAvatar } from "./MascotAvatar";
import { RichMessage } from "./RichMessage";

interface ChatViewProps {
  messages: ChatMessage[];
  mood: MascotMood;
  isSending: boolean;
  isRecording: boolean;
  recordingSeconds: number;
  speakingMessageId: string | null;
  loadingAudioMessageId: string | null;
  cachedAudioIds: Set<string>;
  canUseLocalFallback: boolean;
  errorMessage: string | null;
  onDismissError: () => void;
  onSendMessage: (text: string) => void;
  onToggleVoiceInput: () => void;
  onOpenVoiceMode: () => void;
  onPlayMessageAudio: (message: ChatMessage) => void;
  onPlayLocalFallback: () => void;
  onStopAudio: () => void;
}

function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

export function ChatView({
  messages,
  mood,
  isSending,
  isRecording,
  recordingSeconds,
  speakingMessageId,
  loadingAudioMessageId,
  cachedAudioIds,
  canUseLocalFallback,
  errorMessage,
  onDismissError,
  onSendMessage,
  onToggleVoiceInput,
  onOpenVoiceMode,
  onPlayMessageAudio,
  onPlayLocalFallback,
  onStopAudio,
}: ChatViewProps) {
  const [draft, setDraft] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, isSending]);

  const submitCurrent = () => {
    const trimmed = draft.trim();
    if (!trimmed || isSending || isRecording) return;
    onSendMessage(trimmed);
    setDraft("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    submitCurrent();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitCurrent();
    }
  };

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <section className="bg-white rounded-3xl border border-[#E2E8F0] flex flex-col min-h-[600px] lg:h-[calc(100vh-8rem)] overflow-hidden">
      <div className="flex-1 overflow-y-auto px-5 py-6 sm:px-7 space-y-6">
        {messages.map((msg) => {
          const isUser = msg.role === "user";
          const isSpeaking = speakingMessageId === msg.id;
          const isLoadingAudio = loadingAudioMessageId === msg.id;
          const hasCodeBlock = msg.content.includes("```");

          if (isUser) {
            return (
              <div key={msg.id} className="flex flex-col items-end gap-1.5">
                <div className="max-w-[85%] sm:max-w-[72%] bg-[#EFF6FF] text-[#1E293B] px-5 py-3.5 rounded-2xl rounded-br-md text-[15px] leading-relaxed whitespace-pre-wrap">
                  {msg.content}
                </div>
                <span className="text-xs text-[#94A3B8] tabular-nums pr-1">
                  {msg.viaVoice ? "ส่งด้วยเสียง · " : ""}
                  {formatTime(msg.timestamp)}
                </span>
              </div>
            );
          }

          return (
            <div key={msg.id} className="flex items-start gap-3.5">
              <div className="w-10 h-10 shrink-0 mt-0.5">
                <MascotAvatar
                  mood={isSpeaking ? "speaking" : "idle"}
                  sizeClass="w-10 h-10"
                  roundedClass="rounded-2xl"
                  animate={isSpeaking}
                />
              </div>

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-[#64748B]">
                  <span className="font-medium text-[#334155]">{MODEL_DISPLAY_NAME}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatTime(msg.timestamp)}</span>
                </div>

                <div
                  className={`${
                    hasCodeBlock ? "w-full" : "max-w-[94%] sm:max-w-[85%]"
                  } bg-[#F8FAFC] text-[#1E293B] px-5 py-3.5 rounded-2xl rounded-tl-md`}
                >
                  <RichMessage content={msg.content} />
                </div>

                <div className="flex items-center gap-3 pt-0.5 pl-1">
                  <button
                    type="button"
                    onClick={() => (isSpeaking ? onStopAudio() : onPlayMessageAudio(msg))}
                    disabled={isLoadingAudio}
                    className={`inline-flex items-center gap-1.5 text-xs font-medium min-h-[32px] px-2 -ml-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E15B64]/40 ${
                      isSpeaking
                        ? "text-[#E15B64] hover:text-[#CC4851]"
                        : "text-[#64748B] hover:text-[#1E293B]"
                    } disabled:opacity-50`}
                  >
                    {isSpeaking ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>หยุดเสียง</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>
                          {isLoadingAudio
                            ? "กำลังเตรียมเสียง..."
                            : cachedAudioIds.has(msg.id)
                              ? "เล่นเสียง"
                              : "ฟังเสียง"}
                        </span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopy(msg)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#1E293B] min-h-[32px] px-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E15B64]/40"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#15803D]" />
                        <span className="text-[#15803D]">คัดลอกแล้ว</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>คัดลอก</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {messages.length <= 1 && (
          <div className="pt-2 lg:hidden">
            <p className="text-xs font-medium text-[#64748B] mb-2">ลองถามหรือสั่งสร้างเว็บ</p>
            <div className="divide-y divide-[#F1F5F9]">
              {STARTER_PROMPTS.slice(0, 3).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isSending || isRecording}
                  onClick={() => onSendMessage(prompt)}
                  className="w-full text-left py-2.5 text-sm text-[#334155] hover:text-[#E15B64] transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {isSending && (
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 shrink-0">
              <MascotAvatar
                mood={mood === "listening" ? "listening" : "thinking"}
                sizeClass="w-10 h-10"
                roundedClass="rounded-2xl"
              />
            </div>
            <div className="bg-[#F8FAFC] px-5 py-3.5 rounded-2xl rounded-tl-md text-sm text-[#64748B]">
              {mood === "listening"
                ? "กำลังถอดเสียงพูดของเธอน้า..."
                : "น้องปุยฝ้ายกำลังเรียบเรียงคำตอบและโค้ดให้..."}
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {errorMessage && (
        <div className="mx-5 sm:mx-7 mb-3 px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex flex-wrap items-center justify-between gap-3 text-sm text-[#B91C1C]">
          <span className="flex-1 min-w-[200px]">{errorMessage}</span>
          <div className="flex items-center gap-3 shrink-0">
            {canUseLocalFallback && (
              <button
                type="button"
                onClick={onPlayLocalFallback}
                className="text-xs font-medium text-[#1D4ED8] underline whitespace-nowrap cursor-pointer"
              >
                ฟังด้วยเสียงสำรองในเครื่อง
              </button>
            )}
            <button
              type="button"
              onClick={onDismissError}
              className="text-xs font-medium underline whitespace-nowrap cursor-pointer"
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="border-t border-[#E2E8F0] px-4 py-3.5 sm:px-6 sm:py-4 bg-white"
      >
        <div className="flex items-end gap-2.5">
          <button
            type="button"
            onClick={onToggleVoiceInput}
            disabled={isSending}
            aria-label={isRecording ? "หยุดบันทึกเสียงและส่งข้อความ" : "บันทึกเสียงพูด"}
            className={`min-h-[44px] min-w-[44px] px-3 rounded-2xl transition-colors flex items-center justify-center gap-2 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E15B64]/40 ${
              isRecording
                ? "bg-[#FEE2E2] text-[#B91C1C] hover:bg-[#FECACA]"
                : "bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]"
            } disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            {isRecording ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                <span className="text-xs font-medium tabular-nums whitespace-nowrap">
                  {recordingSeconds} วิ
                </span>
              </>
            ) : (
              <Mic className="w-5 h-5" />
            )}
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            disabled={isRecording}
            onChange={(e) => {
              setDraft(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              isRecording
                ? "กำลังฟังอยู่ พูดจบแล้วกดหยุดน้า"
                : "พิมพ์คุย หรือสั่งสร้างเว็บได้เลย..."
            }
            className="flex-1 min-h-[44px] max-h-[120px] px-4 py-[10px] rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] text-[15px] leading-[22px] text-[#1E293B] placeholder:text-[#94A3B8] resize-none focus:outline-none focus:border-[#3B82F6] focus:bg-white transition-colors"
          />

          <button
            type="button"
            onClick={onOpenVoiceMode}
            disabled={isSending || isRecording}
            aria-label="เปิดโหมดคุยด้วยเสียง"
            title="คุยด้วยเสียงแบบต่อเนื่อง"
            className="min-h-[44px] min-w-[44px] px-3 rounded-2xl bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] transition-colors flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <AudioLines className="w-5 h-5" />
          </button>

          <button
            type="submit"
            disabled={!draft.trim() || isSending || isRecording}
            aria-label="ส่งข้อความ"
            className="min-h-[44px] min-w-[44px] px-4 rounded-2xl bg-[#E15B64] hover:bg-[#CC4851] text-white font-medium text-sm flex items-center justify-center gap-2 shrink-0 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E15B64]/50"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">ส่ง</span>
          </button>
        </div>
      </form>
    </section>
  );
}
