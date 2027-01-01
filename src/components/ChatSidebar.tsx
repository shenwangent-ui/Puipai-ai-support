import { useState } from "react";
import { MessageSquare, Plus, Settings, Trash2, X } from "lucide-react";
import { MODEL_DISPLAY_NAME } from "../data/companion";
import type { ChatThread } from "../types";

interface ChatSidebarProps {
  open: boolean;
  threads: ChatThread[];
  activeThreadId: string;
  isSignedIn: boolean;
  onClose: () => void;
  onNewChat: () => void;
  onSelectThread: (threadId: string) => void;
  onDeleteThread: (threadId: string) => void;
  onOpenSettings: () => void;
}

function formatThreadDate(ms: number): string {
  const diffMs = Date.now() - ms;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "เมื่อสักครู่";
  if (diffMin < 60) return `${diffMin} นาทีก่อน`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ชม. ก่อน`;
  return new Date(ms).toLocaleDateString("th-TH", {
    day: "numeric",
    month: "short",
  });
}

export function ChatSidebar({
  open,
  threads,
  activeThreadId,
  isSignedIn,
  onClose,
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onOpenSettings,
}: ChatSidebarProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="ประวัติแชท">
      <div
        className="fixed inset-0 bg-[#0F172A]/30 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 w-[300px] sm:w-[320px] max-w-[88vw] bg-white h-full border-r border-[#E2E8F0] flex flex-col shadow-xl">
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#E2E8F0] shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-medium text-[#1E293B] truncate">
              ประวัติแชท
            </h2>
            <p className="text-[11px] text-[#64748B] truncate">{MODEL_DISPLAY_NAME}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดแถบประวัติ"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#64748B] hover:text-[#1E293B] hover:bg-[#F1F5F9] cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 border-b border-[#F1F5F9] shrink-0">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onClose();
            }}
            className="w-full min-h-[42px] px-4 rounded-xl bg-[#E15B64] hover:bg-[#CC4851] text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>สร้างแชทใหม่</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {threads.length === 0 ? (
            <p className="px-3 py-6 text-xs text-[#64748B] text-center">
              ยังไม่มีประวัติแชทก่อนหน้า
            </p>
          ) : (
            threads.map((thread) => {
              const isActive = thread.id === activeThreadId;
              const userMsgCount = thread.messages.filter(
                (m) => !m.id.startsWith("welcome-")
              ).length;
              const isConfirming = confirmDeleteId === thread.id;

              return (
                <div
                  key={thread.id}
                  className={`group rounded-xl transition-colors ${
                    isActive ? "bg-[#FFF1F2]" : "hover:bg-[#F8FAFC]"
                  }`}
                >
                  {isConfirming ? (
                    <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-xs text-[#B91C1C] font-medium truncate">
                        ลบแชทนี้ไหม?
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteThread(thread.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[28px] px-2.5 rounded-lg bg-[#B91C1C] text-white text-xs font-medium cursor-pointer"
                        >
                          ลบ
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[28px] px-2 rounded-lg bg-[#F1F5F9] text-[#334155] text-xs cursor-pointer"
                        >
                          ไม่
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-1 pr-1">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectThread(thread.id);
                          onClose();
                        }}
                        className="flex-1 min-w-0 text-left px-3 py-2.5 flex items-start gap-2.5 cursor-pointer"
                      >
                        <MessageSquare
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            isActive ? "text-[#E15B64]" : "text-[#94A3B8]"
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm truncate ${
                              isActive
                                ? "font-medium text-[#1E293B]"
                                : "font-normal text-[#334155]"
                            }`}
                          >
                            {thread.title}
                          </p>
                          <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                            {userMsgCount} ข้อความ · {formatThreadDate(thread.updatedAt)}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        aria-label={`ลบแชท ${thread.title}`}
                        onClick={() => setConfirmDeleteId(thread.id)}
                        className="mt-2 w-7 h-7 rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-[#B91C1C] hover:bg-[#FEF2F2] opacity-70 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="p-2 border-t border-[#E2E8F0] shrink-0 space-y-2">
          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              onClose();
            }}
            className="w-full min-h-[42px] px-3 rounded-xl text-sm font-medium text-[#334155] hover:bg-[#F1F5F9] hover:text-[#1E293B] inline-flex items-center gap-2.5 cursor-pointer transition-colors"
          >
            <Settings className="w-4 h-4 text-[#64748B]" />
            <span>ตั้งค่า</span>
          </button>

          <p className="px-2 pb-1 text-[11px] text-[#64748B] leading-relaxed">
            {isSignedIn
              ? "ประวัติแชทซิงก์บนคลาวด์ เปิดดูย้อนหลังได้ตลอดเวลาเมื่อมีอินเทอร์เน็ต"
              : "ประวัติแชทเก็บไว้ในเบราว์เซอร์เครื่องนี้ กลับมาเปิดดูย้อนหลังได้ทันที"}
          </p>
        </div>
      </aside>
    </div>
  );
}
