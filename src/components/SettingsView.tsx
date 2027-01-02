import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Trash2,
  Volume2,
  Wrench,
} from "lucide-react";
import { FIXED_VOICE_LABEL, MODEL_CODE_NAME, MODEL_DISPLAY_NAME } from "../data/companion";
import {
  createApiKey,
  isUserAdmin,
  listApiKeys,
  revokeApiKey,
  syncKeyWithGateway,
  type ApiKeyRecord,
} from "../lib/firestoreService";
import type { AppPrefs, DailyUsage } from "../types";

interface SettingsViewProps {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  syncNote: string | null;
  prefs: AppPrefs;
  usage: DailyUsage;
  messageCount: number;
  onSignIn: () => void;
  onSignOut: () => void;
  onUpdatePrefs: (patch: Partial<AppPrefs>) => void;
  onExportHistory: () => void;
  onClearHistory: () => void;
  onOpenDevTools: () => void;
}

function formatThaiDate(ms: number): string {
  return new Date(ms).toLocaleDateString("th-TH", {
    day: "numeric",
    month: "short",
    year: "2-digit",
  });
}

export function SettingsView({
  user,
  authReady,
  authBusy,
  authError,
  syncNote,
  prefs,
  usage,
  messageCount,
  onSignIn,
  onSignOut,
  onUpdatePrefs,
  onExportHistory,
  onClearHistory,
  onOpenDevTools,
}: SettingsViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [keyLabel, setKeyLabel] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [copiedNewKey, setCopiedNewKey] = useState(false);

  const userId = user?.uid ?? null;
  const userVerified = Boolean(user?.emailVerified);
  const admin = isUserAdmin(user);

  useEffect(() => {
    if (!authReady || !userId) {
      setKeys([]);
      setNewlyCreatedKey(null);
      return;
    }
    let cancelled = false;
    setKeysLoading(true);
    setKeyError(null);
    listApiKeys(userId)
      .then(async (items) => {
        if (cancelled) return;
        setKeys(items);
        const activeWithHash = items.filter((k) => k.status === "active" && Boolean(k.keyHash));
        if (activeWithHash.length > 0 && user) {
          try {
            const idToken = await user.getIdToken();
            await Promise.all(
              activeWithHash.map((k) =>
                syncKeyWithGateway(idToken, {
                  keyHash: k.keyHash!,
                  keyPrefix: k.keyPrefix,
                  label: k.label,
                  status: "active",
                })
              )
            );
          } catch {
            // Keep UI smooth if background sync skips.
          }
        }
      })
      .catch(() => {
        if (!cancelled) setKeyError("ไม่สามารถโหลดรายการคีย์ได้ในขณะนี้");
      })
      .finally(() => {
        if (!cancelled) setKeysLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, userId, user]);

  const handleCreateKey = async () => {
    if (!userId || creatingKey) return;
    const label = keyLabel.trim();
    if (!label) {
      setKeyError("กรุณาตั้งชื่อคีย์ก่อนกดสร้างค่ะ");
      return;
    }
    setCreatingKey(true);
    setKeyError(null);
    setNewlyCreatedKey(null);
    setCopiedNewKey(false);
    try {
      const idToken = user ? await user.getIdToken() : undefined;
      const { record, plaintextKey } = await createApiKey(userId, label, idToken);
      setKeys((prev) => [record, ...prev]);
      setNewlyCreatedKey(plaintextKey);
      setKeyLabel("");
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : "สร้างคีย์ไม่สำเร็จ");
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (key: ApiKeyRecord) => {
    if (!userId || revokingId) return;
    setRevokingId(key.id);
    setKeyError(null);
    try {
      const idToken = user ? await user.getIdToken() : undefined;
      await revokeApiKey(userId, key, idToken);
      setKeys((prev) =>
        prev.map((k) => (k.id === key.id ? { ...k, status: "revoked", updatedAtMs: Date.now() } : k))
      );
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : "ยกเลิกคีย์ไม่สำเร็จ");
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopyKey = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedNewKey(true);
      window.setTimeout(() => setCopiedNewKey(false), 2000);
    } catch {
      setKeyError("คัดลอกอัตโนมัติไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกด้วยตัวเองค่ะ");
    }
  };

  return (
    <section className="bg-white rounded-3xl border border-[#E2E8F0] p-6 sm:p-8 space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-medium text-[#1E293B]">
          ตั้งค่า{MODEL_DISPLAY_NAME}
        </h1>
        <p className="text-sm text-[#64748B]">
          จัดการบัญชีผู้ใช้งาน คีย์ PuiFai API เสียงตอบกลับอัตโนมัติ และประวัติการสนทนาของคุณ
        </p>
      </div>

      {/* Section 0: Account & Cloud Sync */}
      <div className="pt-6 border-t border-[#E2E8F0] space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1 min-w-0">
            <h2 className="font-display text-lg font-medium text-[#1E293B]">
              บัญชีผู้ใช้และการซิงก์คลาวด์
            </h2>
            {!authReady ? (
              <p className="text-sm text-[#64748B]">กำลังตรวจสอบสถานะการเข้าสู่ระบบ...</p>
            ) : user ? (
              <div className="space-y-0.5">
                <p className="text-sm text-[#1E293B] font-medium truncate">
                  {user.displayName || user.email}
                  {admin ? " · ผู้ดูแลระบบ" : ""}
                </p>
                <p className="text-xs text-[#64748B] truncate">
                  {user.email} · {syncNote || "ซิงก์ประวัติและการตั้งค่าบนคลาวด์แล้ว"}
                </p>
              </div>
            ) : (
              <p className="text-sm text-[#64748B] leading-relaxed max-w-xl">
                เข้าสู่ระบบด้วย Google เพื่อซิงก์ประวัติแชทข้ามอุปกรณ์ สร้างคีย์ PuiFai API ของคุณเอง และจัดการชุดข้อมูลเทรนโมเดล (ไม่เข้าสู่ระบบก็คุยได้ตามปกติโดยเก็บในเครื่องนี้ค่ะ)
              </p>
            )}
          </div>

          {authReady && (
            user ? (
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignOut}
                className="min-h-[42px] px-4 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-sm font-medium inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
                <span>ออกจากระบบ</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignIn}
                className="min-h-[42px] px-5 rounded-xl bg-[#1E293B] hover:bg-[#0F172A] text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {authBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>เข้าสู่ระบบด้วย VeloID</span>
              </button>
            )
          )}
        </div>

        {authError && (
          <div className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
            {authError}
          </div>
        )}
      </div>

      {/* Section 1: PuiFai API Keys */}
      <div className="pt-6 border-t border-[#E2E8F0] space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-medium text-[#1E293B] flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#E15B64]" />
            <span>คีย์ {MODEL_CODE_NAME} API ของคุณ</span>
          </h2>
          <p className="text-sm text-[#64748B] leading-relaxed">
            สร้างคีย์รูปแบบ <span className="font-mono text-xs text-[#334155]">pf_live_...</span> ของน้องปุยฝ้ายเอง ระบบเก็บเฉพาะค่าแฮช SHA-256 เพื่อความปลอดภัย และจะแสดงคีย์เต็มเพียงครั้งเดียวตอนสร้างเสร็จค่ะ
          </p>
        </div>

        {!user ? (
          <p className="text-sm text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl px-4 py-3">
            กรุณาเข้าสู่ระบบด้วย Google ด้านบนเพื่อสร้างและจัดการคีย์ API ส่วนตัวของคุณ
          </p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={keyLabel}
                maxLength={60}
                onChange={(e) => setKeyLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleCreateKey();
                }}
                placeholder="ตั้งชื่อคีย์ เช่น เว็บไซต์หลัก หรือ แอปทดสอบ"
                className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#E15B64]/30 focus:border-[#E15B64]"
              />
              <button
                type="button"
                disabled={creatingKey || !userVerified}
                onClick={() => void handleCreateKey()}
                className="min-h-[42px] px-5 rounded-xl bg-[#E15B64] hover:bg-[#CC4851] text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {creatingKey ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>กำลังสร้าง...</span>
                  </>
                ) : (
                  <span>สร้างคีย์ใหม่</span>
                )}
              </button>
            </div>

            {newlyCreatedKey && (
              <div className="rounded-2xl border border-[#FDBA74] bg-[#FFFBEB] p-4 space-y-2.5">
                <p className="text-xs font-medium text-[#92400E]">
                  คัดลอกคีย์นี้เก็บไว้ทันทีนะคะ ระบบจะไม่แสดงคีย์เต็มอีกครั้งเพื่อความปลอดภัย
                </p>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <code className="flex-1 px-3 py-2 rounded-lg bg-white border border-[#FDE68A] font-mono text-xs text-[#1E293B] break-all select-all">
                    {newlyCreatedKey}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyKey(newlyCreatedKey)}
                    className="min-h-[38px] px-3.5 rounded-lg bg-[#1E293B] hover:bg-[#0F172A] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedNewKey ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>คัดลอกแล้ว</span>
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
            )}

            {keyError && (
              <p className="text-xs text-[#B91C1C]">{keyError}</p>
            )}

            {keysLoading ? (
              <p className="text-xs text-[#64748B]">กำลังโหลดรายการคีย์...</p>
            ) : keys.length === 0 ? (
              <p className="text-xs text-[#64748B]">ยังไม่มีคีย์ที่สร้างไว้</p>
            ) : (
              <div className="divide-y divide-[#F1F5F9] border-t border-[#F1F5F9]">
                {keys.map((k) => {
                  const active = k.status === "active";
                  return (
                    <div
                      key={k.id}
                      className="py-3 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#1E293B] truncate">
                          {k.label}
                        </p>
                        <p className="text-xs text-[#64748B] font-mono">
                          {k.keyPrefix}•••• ·{" "}
                          <span className="font-sans">
                            {active ? "ใช้งานได้" : "ยกเลิกแล้ว"} · สร้างเมื่อ{" "}
                            {formatThaiDate(k.createdAtMs)}
                          </span>
                        </p>
                      </div>

                      {active ? (
                        <button
                          type="button"
                          disabled={revokingId === k.id}
                          onClick={() => void handleRevokeKey(k)}
                          className="min-h-[34px] px-3 rounded-lg bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                        >
                          {revokingId === k.id ? "กำลังยกเลิก..." : "ยกเลิกคีย์"}
                        </button>
                      ) : (
                        <span className="text-xs text-[#94A3B8] whitespace-nowrap shrink-0">
                          ปิดถาวร
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Section 2: Model selection & roadmap */}
      <div className="pt-6 border-t border-[#E2E8F0] space-y-4">
        <div>
          <h2 className="font-display text-lg font-medium text-[#1E293B]">โมเดลที่ใช้งาน</h2>
          <p className="text-sm text-[#64748B]">
            ตอนนี้เปิดให้ใช้รุ่นมาตรฐานฟรี ส่วนรุ่นพรีเมียมจะเปิดในอนาคตเพื่อสมทบทุนค่าเซิร์ฟเวอร์เปิดบริการตลอด 24 ชั่วโมง
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#E15B64] bg-[#FFF8F8] p-5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-base font-medium text-[#1E293B]">
                {MODEL_CODE_NAME}
              </span>
              <span className="text-xs font-medium text-[#E15B64]">ใช้งานอยู่ · ฟรี</span>
            </div>
            <p className="text-sm text-[#475569] leading-relaxed">
              ผู้ช่วยอัจฉริยะรอบด้าน สนทนาแชทและเสียงภาษาไทย เขียนโค้ด สร้างหน้าเว็บสดในแชท และให้กำลังใจอย่างสุภาพ
            </p>
          </div>

          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-base font-medium text-[#475569]">
                PuiFai-Pro
              </span>
              <span className="text-xs font-medium text-[#64748B]">แผนอนาคต · เร็วๆ นี้</span>
            </div>
            <p className="text-sm text-[#64748B] leading-relaxed">
              รุ่นประสิทธิภาพสูงสำหรับงานโค้ดขนาดใหญ่และการวิเคราะห์เชิงลึก รายได้จะนำไปดูแลเซิร์ฟเวอร์ให้น้องทำงานได้ตลอด 24 ชั่วโมง
            </p>
          </div>
        </div>

        <div className="pt-2 space-y-3">
          <div className="grid grid-cols-3 gap-4 border-y border-[#E2E8F0] py-4">
            <div>
              <p className="text-xs text-[#64748B]">คุยแชทวันนี้</p>
              <p className="font-display text-2xl font-medium text-[#1E293B] tabular-nums">
                {usage.chatCount}
              </p>
              <p className="text-xs text-[#94A3B8]">ไม่จำกัดฝั่งแอป</p>
            </div>
            <div>
              <p className="text-xs text-[#64748B]">โหมดโค้ด / สร้างเว็บวันนี้</p>
              <p className="font-display text-2xl font-medium text-[#1E293B] tabular-nums">
                {usage.codingCount}
              </p>
              <p className="text-xs text-[#94A3B8]">ตามโควตา API</p>
            </div>
            <div>
              <p className="text-xs text-[#64748B]">สร้างเสียงพูดวันนี้</p>
              <p className="font-display text-2xl font-medium text-[#1E293B] tabular-nums">
                {usage.voiceCount}
              </p>
              <p className="text-xs text-[#94A3B8]">ตามโควตา API</p>
            </div>
          </div>

          <p className="text-xs text-[#64748B] leading-relaxed">
            หมายเหตุเรื่องโควตา: แอปน้องปุยฝ้ายไม่ได้ล็อกจำนวนครั้งแชทไว้ที่ 20 ครั้งต่อวันนะคะ ตอนนี้ใช้รุ่นมาตรฐานความเร็วสูงซึ่งคุยได้ต่อเนื่องกว่ารุ่นก่อนมาก หากขึ้นแจ้งเตือนโควตาเต็ม จะเกิดจากข้อจำกัดชั่วคราวต่อนาทีหรือโควตาต่อวันของคีย์ระบบค่ะ
          </p>
        </div>
      </div>

      {/* Section 3: Voice Settings (Fixed signature voice) */}
      <div className="pt-6 border-t border-[#E2E8F0] space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-medium text-[#1E293B]">เสียงพูดของน้อง</h2>
            <p className="text-sm text-[#64748B] flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[#E15B64]" />
              <span>ล็อกไว้ที่ {FIXED_VOICE_LABEL} เพื่อคงเอกลักษณ์คาแรคเตอร์ที่น่ารักสดใส</span>
            </p>
          </div>

          <button
            type="button"
            onClick={() => onUpdatePrefs({ autoSpeak: !prefs.autoSpeak })}
            className={`min-h-[42px] px-5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              prefs.autoSpeak
                ? "bg-[#E15B64] text-white hover:bg-[#CC4851]"
                : "bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]"
            }`}
          >
            {prefs.autoSpeak ? "เปิดเสียงอัตโนมัติอยู่" : "ปิดเสียงอัตโนมัติอยู่"}
          </button>
        </div>

        <div className="pt-3 border-t border-[#F1F5F9] flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#1E293B]">
              โหมดเสียงในเครื่องไม่จำกัด (สำรองแทนชั่วคราว)
            </p>
            <p className="text-xs text-[#64748B]">
              เปิดไว้เมื่อต้องการฟังเสียงแบบไม่จำกัดโควตาและไม่ต้องรอเซิร์ฟเวอร์ (ถ้าปิดไว้ ระบบจะใช้เสียง {FIXED_VOICE_LABEL} เป็นหลักและสลับให้อัตโนมัติเฉพาะตอนโควตาเต็ม)
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdatePrefs({ preferLocalVoice: !prefs.preferLocalVoice })}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              prefs.preferLocalVoice
                ? "bg-[#EFF6FF] text-[#1D4ED8]"
                : "bg-[#F1F5F9] text-[#64748B]"
            }`}
          >
            {prefs.preferLocalVoice ? "เปิดใช้งาน" : "ปิดอยู่"}
          </button>
        </div>
      </div>

      {/* Section 4: History & Privacy */}
      <div className="pt-6 border-t border-[#E2E8F0] space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-medium text-[#1E293B]">
            ประวัติการสนทนาและความเป็นส่วนตัว
          </h2>
          <p className="text-sm text-[#64748B]">
            ปัจจุบันมีข้อความที่เก็บไว้ทั้งหมด{" "}
            <span className="font-medium text-[#334155] tabular-nums">{messageCount}</span>{" "}
            ข้อความ {user ? "(ซิงก์กับบัญชีของคุณ)" : "(เก็บในเบราว์เซอร์เครื่องนี้)"}
          </p>
        </div>

        <div className="divide-y divide-[#F1F5F9]">
          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-[#1E293B]">บันทึกประวัติการสนทนา</p>
              <p className="text-xs text-[#64748B]">
                เปิดไว้เพื่อให้กลับมาอ่านบทสนทนาเดิมได้เมื่อรีเฟรชหน้าเว็บหรือเปิดจากเครื่องอื่น (เมื่อเข้าสู่ระบบ)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUpdatePrefs({ saveHistory: !prefs.saveHistory })}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                prefs.saveHistory
                  ? "bg-[#EFF6FF] text-[#1D4ED8]"
                  : "bg-[#F1F5F9] text-[#64748B]"
              }`}
            >
              {prefs.saveHistory ? "เปิดใช้งาน" : "ปิดอยู่"}
            </button>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-[#1E293B]">
                ยินยอมเก็บตัวอย่างถาม–ตอบเพื่อพัฒนาโมเดลรุ่นถัดไป
              </p>
              <p className="text-xs text-[#64748B]">
                เมื่อเข้าสู่ระบบและเปิดสวิตช์นี้ คู่คำถาม–คำตอบใหม่จะถูกบันทึกเข้าคลังชุดข้อมูลเพื่อส่งออกเป็นไฟล์ <span className="font-mono">.jsonl</span> สำหรับนำไปเทรนโมเดลรุ่นใหม่บนเซิร์ฟเวอร์ GPU
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdatePrefs({ allowTrainingExport: !prefs.allowTrainingExport })
              }
              className={`min-h-[38px] px-4 rounded-xl text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                prefs.allowTrainingExport
                  ? "bg-[#EFF6FF] text-[#1D4ED8]"
                  : "bg-[#F1F5F9] text-[#64748B]"
              }`}
            >
              {prefs.allowTrainingExport ? "ยินยอม" : "ไม่ยินยอม"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={!prefs.allowTrainingExport && messageCount <= 1}
            onClick={onExportHistory}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>ส่งออกประวัติ (JSON)</span>
          </button>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              <span>ล้างประวัติทั้งหมด</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs sm:text-sm font-medium cursor-pointer"
              >
                ยืนยันลบทั้งหมด
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F1F5F9] text-[#334155] text-xs sm:text-sm font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Quiet link for Developer Tools */}
      <div className="pt-5 border-t border-[#E2E8F0] flex items-center justify-between gap-4">
        <p className="text-xs text-[#94A3B8]">
          {admin
            ? "สิทธิ์ผู้ดูแลระบบพร้อมใช้งานเครื่องมือผู้พัฒนาและส่งออกข้อมูลเทรน"
            : "เครื่องมือผู้พัฒนาแยกออกจากหน้าใช้งานทั่วไป"}
        </p>
        <button
          type="button"
          onClick={onOpenDevTools}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#1E293B] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[34px]"
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>สำหรับผู้พัฒนา</span>
        </button>
      </div>
    </section>
  );
}
