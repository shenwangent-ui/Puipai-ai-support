import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { Menu, Volume2, VolumeX } from "lucide-react";
import { ChatSidebar } from "./components/ChatSidebar";
import { ChatView } from "./components/ChatView";
import { CompanionPanel } from "./components/CompanionPanel";
import { DevToolsView } from "./components/DevToolsView";
import { MascotAvatar } from "./components/MascotAvatar";
import { SettingsView } from "./components/SettingsView";
import { VoiceModeView } from "./components/VoiceModeView";
import {
  ENCOURAGEMENT_QUOTES,
  MODEL_CODE_NAME,
  MODEL_DISPLAY_NAME,
  MOOD_LABELS,
  WELCOME_MESSAGE,
} from "./data/companion";
import { useAudioRecorder } from "./hooks/useAudioRecorder";
import {
  getCachedAudioBlob,
  makeAudioCacheKey,
  setCachedAudioBlob,
} from "./lib/audioCache";
import {
  auth,
  signInWithGoogle,
  signOutAccount,
  testFirestoreConnection,
} from "./lib/firebase";
import {
  deleteUserThread,
  ensureUserProfile,
  listUserThreads,
  loadThreadMessages,
  saveThreadMessage,
  saveTrainingSample,
  updateUserPrefs,
  upsertUserThread,
} from "./lib/firestoreService";
import type {
  AppPrefs,
  AppTab,
  ChatMessage,
  ChatThread,
  DailyUsage,
  EvalCaseResult,
  MascotMood,
} from "./types";

const LEGACY_MESSAGES_KEY = "puifai_cheer_messages_v2";
const THREADS_KEY = "puifai_cheer_threads_v1";
const PREFS_KEY = "puifai_cheer_prefs_v2";
const USAGE_KEY = "puifai_cheer_usage_v1";

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function loadDailyUsage(): DailyUsage {
  const today = todayKey();
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DailyUsage>;
      if (parsed.date === today) {
        return {
          date: today,
          chatCount: typeof parsed.chatCount === "number" ? parsed.chatCount : 0,
          codingCount: typeof parsed.codingCount === "number" ? parsed.codingCount : 0,
          voiceCount: typeof parsed.voiceCount === "number" ? parsed.voiceCount : 0,
        };
      }
    }
  } catch {
    // Fallback to zero counts
  }
  return { date: today, chatCount: 0, codingCount: 0, voiceCount: 0 };
}

function createWelcomeMessage(): ChatMessage {
  return {
    id: `welcome-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    role: "assistant",
    content: WELCOME_MESSAGE,
    timestamp: Date.now(),
  };
}

function createEmptyThread(): ChatThread {
  const now = Date.now();
  return {
    id: `thread-${now}-${Math.random().toString(36).slice(2, 6)}`,
    title: "แชทใหม่",
    preview: "",
    createdAt: now,
    updatedAt: now,
    messages: [createWelcomeMessage()],
  };
}

function deriveThreadTitle(messages: ChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === "user" && m.content.trim());
  if (!firstUser) return "แชทใหม่";
  const clean = firstUser.content.replace(/\s+/g, " ").trim();
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
}

function deriveThreadPreview(messages: ChatMessage[]): string {
  const last = [...messages].reverse().find((m) => !m.id.startsWith("welcome-"));
  if (!last) return "";
  return last.content.replace(/```[\s\S]*?```/g, "[โค้ด]").replace(/\s+/g, " ").trim().slice(0, 120);
}

function loadPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppPrefs>;
      const tone =
        parsed.tone === "coding" || parsed.tone === "warm" ? parsed.tone : "cheerful";
      return {
        tone,
        autoSpeak: Boolean(parsed.autoSpeak),
        saveHistory: parsed.saveHistory !== false,
        allowTrainingExport: Boolean(parsed.allowTrainingExport),
        preferLocalVoice: Boolean(parsed.preferLocalVoice),
      };
    }
  } catch {
    // Fallback to defaults
  }
  return {
    tone: "cheerful",
    autoSpeak: false,
    saveHistory: true,
    allowTrainingExport: false,
    preferLocalVoice: false,
  };
}

function loadInitialThreads(saveHistory: boolean): ChatThread[] {
  if (!saveHistory) return [createEmptyThread()];
  try {
    const rawThreads = localStorage.getItem(THREADS_KEY);
    if (rawThreads) {
      const parsed = JSON.parse(rawThreads) as ChatThread[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
    // Migrate legacy single-stream chat history if present
    const legacyRaw = localStorage.getItem(LEGACY_MESSAGES_KEY);
    if (legacyRaw) {
      const legacyMsgs = JSON.parse(legacyRaw) as ChatMessage[];
      if (Array.isArray(legacyMsgs) && legacyMsgs.length > 0) {
        const now = Date.now();
        return [
          {
            id: `thread-legacy-${now}`,
            title: deriveThreadTitle(legacyMsgs),
            preview: deriveThreadPreview(legacyMsgs),
            createdAt: legacyMsgs[0]?.timestamp || now,
            updatedAt: legacyMsgs[legacyMsgs.length - 1]?.timestamp || now,
            messages: legacyMsgs,
          },
        ];
      }
    }
  } catch {
    // Fallback to fresh thread
  }
  return [createEmptyThread()];
}

function stripForLocalSpeech(raw: string): string {
  return raw
    .replace(/```([a-zA-Z0-9_-]*)\n[\s\S]*?```/g, (_m, lang: string) =>
      lang && lang.toLowerCase().includes("html")
        ? " ปุยฝ้ายสร้างโค้ดและหน้าเว็บตัวอย่างไว้ให้ในกล่องด้านล่างแล้วนะ ลองกดรันดูได้เลยจ้า "
        : " ปุยฝ้ายแนบโค้ดไว้ให้ในกล่องด้านล่างแล้วนะคะ "
    )
    .replace(/[*_~`#>]+/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 450);
}

const THAI_COMBINING_RE = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/;

const thaiPhraseSegmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter("th", { granularity: "word" })
    : null;

function splitSpeechPhrases(raw: string, maxChars = 26): string[] {
  const cleaned = raw
    .replace(/```([a-zA-Z0-9_-]*)\n[\s\S]*?```/g, (_m, lang: string) =>
      lang && lang.toLowerCase().includes("html")
        ? " ปุยฝ้ายสร้างโค้ดและหน้าเว็บตัวอย่างไว้ให้ในกล่องด้านล่างแล้วนะ ลองกดรันดูได้เลยจ้า "
        : " ปุยฝ้ายแนบโค้ดไว้ให้ในกล่องด้านล่างแล้วนะคะ "
    )
    .replace(/[*_~`#>]+/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 360);

  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const rawWords = cleaned.split(" ").filter(Boolean);
  const tokens: string[] = [];
  for (const w of rawWords) {
    if (w.length <= maxChars || !thaiPhraseSegmenter) {
      tokens.push(w);
    } else {
      for (const seg of thaiPhraseSegmenter.segment(w)) {
        if (seg.segment) tokens.push(seg.segment);
      }
    }
    tokens.push(" ");
  }

  const phrases: string[] = [];
  let current = "";

  const pushOversized = (piece: string) => {
    let start = 0;
    while (start < piece.length) {
      let end = Math.min(start + maxChars, piece.length);
      if (end < piece.length) {
        while (end < piece.length && end < start + maxChars + 6 && THAI_COMBINING_RE.test(piece[end])) {
          end += 1;
        }
      }
      const slice = piece.slice(start, end).trim();
      if (slice) phrases.push(slice);
      start = end;
    }
  };

  for (const tok of tokens) {
    if (tok === " ") {
      if (current && !current.endsWith(" ")) {
        current += " ";
      }
      continue;
    }
    if (tok.length > maxChars) {
      if (current.trim()) {
        phrases.push(current.trim());
        current = "";
      }
      pushOversized(tok);
    } else if (!current || current.length + tok.length <= maxChars) {
      current += tok;
    } else {
      if (current.trim()) phrases.push(current.trim());
      current = tok;
    }
  }
  if (current.trim()) phrases.push(current.trim());
  return phrases.slice(0, 12);
}

function friendlyFetchError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : "";
  if (
    msg.includes("Load failed") ||
    msg.includes("Failed to fetch") ||
    msg.includes("NetworkError")
  ) {
    return "การเชื่อมต่อสะดุดชั่วคราว ลองส่งข้อความใหม่อีกครั้งน้า";
  }
  return msg || fallback;
}

async function fetchJsonWithRetry<T>(
  url: string,
  options: RequestInit,
  timeoutMs = 35000
): Promise<{ ok: boolean; status: number; data: T }> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      const data = (await res.json()) as T;
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((r) => window.setTimeout(r, 450));
      }
    } finally {
      window.clearTimeout(timer);
    }
  }
  throw lastError;
}

export default function App() {
  const [prefs, setPrefs] = useState<AppPrefs>(() => loadPrefs());
  const [usage, setUsage] = useState<DailyUsage>(() => loadDailyUsage());
  const [activeTab, setActiveTab] = useState<AppTab>("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [threads, setThreads] = useState<ChatThread[]>(() =>
    loadInitialThreads(prefs.saveHistory)
  );
  const [activeThreadId, setActiveThreadId] = useState<string>(
    () => threads[0]?.id || ""
  );
  const [quoteIndex, setQuoteIndex] = useState<number>(0);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || threads[0],
    [threads, activeThreadId]
  );
  const messages = useMemo(() => activeThread?.messages || [], [activeThread]);

  const bumpUsage = useCallback((field: "chatCount" | "codingCount" | "voiceCount") => {
    setUsage((prev) => {
      const today = todayKey();
      const base: DailyUsage =
        prev.date === today
          ? prev
          : { date: today, chatCount: 0, codingCount: 0, voiceCount: 0 };
      const next = { ...base, [field]: base[field] + 1 };
      try {
        localStorage.setItem(USAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [loadingAudioMessageId, setLoadingAudioMessageId] = useState<string | null>(null);
  const [cachedAudioIds, setCachedAudioIds] = useState<Set<string>>(() => new Set());
  const [fallbackSpeech, setFallbackSpeech] = useState<{
    messageId: string;
    text: string;
  } | null>(null);

  const [lastVoiceUserText, setLastVoiceUserText] = useState("");
  const [lastVoiceReplyText, setLastVoiceReplyText] = useState("");
  const [lastVoiceAudioUrl, setLastVoiceAudioUrl] = useState<string | null>(null);

  const [evalResults, setEvalResults] = useState<EvalCaseResult[]>([]);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const playbackSessionRef = useRef(0);
  const activeObjectUrlRef = useRef<string | null>(null);
  // Dual cache: in-memory object URLs + IndexedDB persisted blobs + in-flight dedupe map
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const inFlightTtsRef = useRef<Map<string, Promise<string>>>(new Map());
  const ttsBackendRef = useRef<"gemini_zephyr" | "self_hosted" | "builtin_neural">("gemini_zephyr");
  const prefsRef = useRef<AppPrefs>(prefs);

  useEffect(() => {
    let active = true;
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ttsBackend?: string } | null) => {
        if (!active || !data?.ttsBackend) return;
        if (
          data.ttsBackend === "gemini_zephyr" ||
          data.ttsBackend === "self_hosted" ||
          data.ttsBackend === "builtin_neural"
        ) {
          ttsBackendRef.current = data.ttsBackend;
        }
      })
      .catch(() => {
        // Keep default smooth mode
      });
    return () => {
      active = false;
    };
  }, []);
  const recorder = useAudioRecorder();

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  // One-time Firestore connectivity check + Auth readiness gate
  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);
      if (!nextUser) {
        setSyncNote(null);
        setAuthReady(true);
        return;
      }

      setAuthReady(true);
      setSyncNote("กำลังซิงก์ข้อมูล...");
      try {
        const profile = await ensureUserProfile(nextUser, prefsRef.current);
        setPrefs({
          tone: profile.tone,
          autoSpeak: profile.autoSpeak,
          saveHistory: profile.saveHistory,
          allowTrainingExport: profile.allowTrainingExport,
        });
        if (profile.saveHistory) {
          const remoteThreads = await listUserThreads(nextUser.uid);
          if (remoteThreads.length > 0) {
            const firstMsgs = await loadThreadMessages(nextUser.uid, remoteThreads[0].id);
            const hydrated = remoteThreads.map((t, idx) =>
              idx === 0
                ? { ...t, messages: firstMsgs.length > 0 ? firstMsgs : [createWelcomeMessage()] }
                : t
            );
            setThreads(hydrated);
            setActiveThreadId(hydrated[0].id);
          }
        }
        setSyncNote("ซิงก์ประวัติและการตั้งค่าบนคลาวด์แล้ว");
      } catch {
        setSyncNote("ใช้งานในเครื่องชั่วคราว (ซิงก์คลาวด์ยังไม่พร้อม)");
      }
    });
    return () => unsub();
  }, []);

  // Persist threads locally for instant reopen & guest support
  useEffect(() => {
    try {
      if (prefs.saveHistory) {
        const compact = threads.slice(0, 30).map((t) => ({
          ...t,
          messages: t.messages.slice(-50),
        }));
        localStorage.setItem(THREADS_KEY, JSON.stringify(compact));
      } else {
        localStorage.removeItem(THREADS_KEY);
        localStorage.removeItem(LEGACY_MESSAGES_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [threads, prefs.saveHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage error
    }
  }, [prefs]);

  const handleSignIn = useCallback(async () => {
    const state = crypto.randomUUID();
    const url = new URL('https://omniauth-connect.ai.studio/authorize');
    url.searchParams.set('client_id', 'vid_3105fa49cc4c11f9');
    url.searchParams.set('redirect_uri', 'https://omniauth-connect.ai.studio/simulator/callback');
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid profile email phone');
    url.searchParams.set('state', state);
    window.location.href = url.toString();
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOutAccount();
      setSyncNote(null);
    } catch {
      setAuthError("ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้งค่ะ");
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const updatePrefs = useCallback(
    (patch: Partial<AppPrefs>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        if (user?.emailVerified) {
          void updateUserPrefs(user, next).catch(() => {
            setSyncNote("บันทึกการตั้งค่าบนคลาวด์ไม่สำเร็จ");
          });
        }
        return next;
      });
    },
    [user]
  );

  const stopAudio = useCallback(() => {
    playbackSessionRef.current += 1;
    if (audioPlayerRef.current) {
      audioPlayerRef.current.onended = null;
      audioPlayerRef.current.onerror = null;
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
      audioCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
      audioCacheRef.current.clear();
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
    };
  }, [stopAudio]);

  const markCachedId = useCallback((messageId: string) => {
    setCachedAudioIds((prev) => {
      if (prev.has(messageId)) return prev;
      const next = new Set(prev);
      next.add(messageId);
      return next;
    });
  }, []);

  const playObjectUrl = useCallback(
    (url: string, messageId: string) => {
      stopAudio();
      const audio = new Audio(url);
      audioPlayerRef.current = audio;
      setSpeakingMessageId(messageId);

      audio.onended = () => {
        setSpeakingMessageId((prev) => (prev === messageId ? null : prev));
        if (audioPlayerRef.current === audio) {
          audioPlayerRef.current = null;
        }
      };
      audio.onerror = () => {
        setSpeakingMessageId((prev) => (prev === messageId ? null : prev));
        if (audioPlayerRef.current === audio) {
          audioPlayerRef.current = null;
        }
      };

      audio.play().catch(() => {
        // Autoplay policy blocked automatic playback; cached audio is ready on button tap.
        setSpeakingMessageId(null);
      });
    },
    [stopAudio]
  );

  const speakLocalText = useCallback(
    (text: string, messageId: string, clearError = true) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        return false;
      }
      stopAudio();
      const cleaned = stripForLocalSpeech(text);
      if (!cleaned) return false;
      const utter = new SpeechSynthesisUtterance(cleaned);
      utter.lang = "th-TH";
      utter.rate = 1.02;
      utter.pitch = 1.08;
      const voices = window.speechSynthesis.getVoices();
      const thaiVoice = voices.find((v) => v.lang.toLowerCase().startsWith("th"));
      if (thaiVoice) utter.voice = thaiVoice;
      utter.onend = () => setSpeakingMessageId((prev) => (prev === messageId ? null : prev));
      utter.onerror = () => setSpeakingMessageId((prev) => (prev === messageId ? null : prev));
      setSpeakingMessageId(messageId);
      if (clearError) setErrorMessage(null);
      window.speechSynthesis.speak(utter);
      return true;
    },
    [stopAudio]
  );

  const playLocalFallback = useCallback(() => {
    if (!fallbackSpeech) return;
    speakLocalText(fallbackSpeech.text, fallbackSpeech.messageId, true);
  }, [fallbackSpeech, speakLocalText]);

  const fetchTtsPhraseUrl = useCallback(
    async (phraseText: string, countUsage: boolean): Promise<string> => {
      const cacheKey = await makeAudioCacheKey(phraseText);

      const memUrl = audioCacheRef.current.get(cacheKey);
      if (memUrl) return memUrl;

      const savedBlob = await getCachedAudioBlob(cacheKey);
      if (savedBlob) {
        const objectUrl = URL.createObjectURL(savedBlob);
        audioCacheRef.current.set(cacheKey, objectUrl);
        return objectUrl;
      }

      let pending = inFlightTtsRef.current.get(cacheKey);
      if (!pending) {
        pending = (async () => {
          let lastErr: Error | null = null;
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const controller = new AbortController();
            const timer = window.setTimeout(() => controller.abort(), 48_000);
            try {
              const res = await fetch("/api/tts?format=binary", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: phraseText, format: "binary" }),
                signal: controller.signal,
              });
              if (!res.ok) {
                const errData = (await res.json().catch(() => ({}))) as {
                  error?: string;
                  code?: string;
                };
                const retryable = res.status === 502 || res.status === 503 || res.status === 504;
                if (retryable && attempt < 2) {
                  await new Promise((r) => window.setTimeout(r, 2500));
                  continue;
                }
                const fallbackMsg = retryable
                  ? `เซิร์ฟเวอร์กำลังเตรียมระบบเสียง (HTTP ${res.status}) ลองกดฟังอีกครั้งนะคะ`
                  : `สร้างเสียงพูดไม่สำเร็จ (HTTP ${res.status}) ลองกดใหม่อีกครั้งน้า`;
                const err = new Error(errData.error || fallbackMsg) as Error & { code?: string };
                err.code = errData.code || "tts_error";
                throw err;
              }
              const engineHeader = res.headers.get("X-PuiFai-TTS-Engine");
              if (
                engineHeader === "gemini_zephyr" ||
                engineHeader === "self_hosted" ||
                engineHeader === "builtin_neural"
              ) {
                ttsBackendRef.current = engineHeader;
              }
              const blob = await res.blob();
              await setCachedAudioBlob(cacheKey, blob);
              const objectUrl = URL.createObjectURL(blob);
              audioCacheRef.current.set(cacheKey, objectUrl);
              if (countUsage) bumpUsage("voiceCount");
              return objectUrl;
            } catch (err) {
              if (err instanceof DOMException && err.name === "AbortError") {
                const timeoutErr = new Error(
                  "สร้างเสียงพูดใช้เวลานานเกินกำหนด ลองกดฟังใหม่อีกครั้งนะคะ"
                ) as Error & { code?: string };
                timeoutErr.code = "tts_error";
                lastErr = timeoutErr;
              } else {
                lastErr = err as Error;
              }
              if (attempt < 2 && !(err as { code?: string })?.code) {
                await new Promise((r) => window.setTimeout(r, 1500));
                continue;
              }
              throw lastErr;
            } finally {
              window.clearTimeout(timer);
            }
          }
          throw lastErr || new Error("สร้างเสียงพูดไม่สำเร็จ ลองกดใหม่อีกครั้งน้า");
        })();
        inFlightTtsRef.current.set(cacheKey, pending);
      }

      try {
        return await pending;
      } finally {
        inFlightTtsRef.current.delete(cacheKey);
      }
    },
    [bumpUsage]
  );

  const fetchAndPlayTts = useCallback(
    async (text: string, messageId: string, saveForVoiceReplay = false) => {
      setFallbackSpeech(null);

      // Unlimited instant local Thai voice mode when user enables it in Settings.
      if (prefsRef.current.preferLocalVoice) {
        const started = speakLocalText(text, messageId, true);
        if (!started) {
          setErrorMessage("เบราว์เซอร์นี้ไม่รองรับเสียงอ่านในเครื่อง ลองสลับกลับไปใช้เสียงปุยฝ้ายนะคะ");
        }
        return;
      }

      const useSmoothSingleClip = ttsBackendRef.current !== "builtin_neural";
      const phrases = useSmoothSingleClip
        ? [stripForLocalSpeech(text)].filter(Boolean)
        : splitSpeechPhrases(text, 34);
      if (phrases.length === 0) return;

      stopAudio();
      const sessionId = playbackSessionRef.current;
      setLoadingAudioMessageId(messageId);

      try {
        const firstUrl = await fetchTtsPhraseUrl(phrases[0], true);
        if (playbackSessionRef.current !== sessionId) return;

        markCachedId(messageId);
        if (saveForVoiceReplay) {
          setLastVoiceAudioUrl(firstUrl);
          activeObjectUrlRef.current = firstUrl;
        }

        const audio = new Audio(firstUrl);
        audioPlayerRef.current = audio;
        setSpeakingMessageId(messageId);
        setLoadingAudioMessageId(null);

        let phraseIndex = 0;
        let nextPromise: Promise<string> | null =
          phrases.length > 1 ? fetchTtsPhraseUrl(phrases[1], false) : null;

        const playNextOrFinish = async () => {
          if (playbackSessionRef.current !== sessionId) return;
          phraseIndex += 1;
          if (phraseIndex >= phrases.length) {
            setSpeakingMessageId((prev) => (prev === messageId ? null : prev));
            if (audioPlayerRef.current === audio) {
              audioPlayerRef.current = null;
            }
            return;
          }

          try {
            const url = nextPromise
              ? await nextPromise
              : await fetchTtsPhraseUrl(phrases[phraseIndex], false);
            if (playbackSessionRef.current !== sessionId) return;

            nextPromise =
              phraseIndex + 1 < phrases.length
                ? fetchTtsPhraseUrl(phrases[phraseIndex + 1], false)
                : null;

            // Reuse the exact same HTMLAudioElement so iOS Safari allows seamless continuation.
            audio.src = url;
            await audio.play();
          } catch {
            if (playbackSessionRef.current === sessionId) {
              setSpeakingMessageId((prev) => (prev === messageId ? null : prev));
              if (audioPlayerRef.current === audio) {
                audioPlayerRef.current = null;
              }
            }
          }
        };

        audio.onended = () => {
          void playNextOrFinish();
        };
        audio.onerror = () => {
          void playNextOrFinish();
        };

        audio.play().catch(() => {
          if (playbackSessionRef.current === sessionId) {
            setSpeakingMessageId(null);
          }
        });
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (
          (code === "tts_quota_exceeded" || code === "tts_unavailable" || code === "tts_error") &&
          typeof window !== "undefined" &&
          "speechSynthesis" in window
        ) {
          setFallbackSpeech({ messageId, text });
        }
        setErrorMessage(
          friendlyFetchError(err, "เล่นเสียงปุยฝ้ายไม่สำเร็จ ลองเช็กการเชื่อมต่อเซิร์ฟเวอร์เสียงอีกครั้งนะคะ")
        );
      } finally {
        setLoadingAudioMessageId((prev) => (prev === messageId ? null : prev));
      }
    },
    [fetchTtsPhraseUrl, markCachedId, speakLocalText, stopAudio]
  );

  const playMessageAudio = useCallback(
    (message: ChatMessage) => {
      setErrorMessage(null);
      void fetchAndPlayTts(message.content, message.id);
    },
    [fetchAndPlayTts]
  );

  const appendPairToThread = useCallback(
    (threadId: string, pair: ChatMessage[]) => {
      let updatedThread: ChatThread | null = null;
      setThreads((prev) => {
        const next = prev.map((t) => {
          if (t.id !== threadId) return t;
          const nextMessages = [...t.messages, ...pair];
          const updated: ChatThread = {
            ...t,
            messages: nextMessages,
            title: deriveThreadTitle(nextMessages),
            preview: deriveThreadPreview(nextMessages),
            updatedAt: Date.now(),
          };
          updatedThread = updated;
          return updated;
        });
        return next.sort((a, b) => b.updatedAt - a.updatedAt);
      });

      if (user?.emailVerified && prefs.saveHistory && updatedThread) {
        const snapshot = updatedThread as ChatThread;
        void upsertUserThread(user.uid, snapshot.id, {
          title: snapshot.title,
          preview: snapshot.preview,
          messageCount: snapshot.messages.length,
        })
          .then(async () => {
            for (const msg of pair) {
              await saveThreadMessage(user.uid, snapshot.id, msg);
            }
          })
          .catch(() => undefined);
      }
    },
    [prefs.saveHistory, user]
  );

  const sendMessage = useCallback(
    async (rawText: string, viaVoice = false) => {
      const text = rawText.trim();
      if (!text || isSending || !activeThread) return;
      setErrorMessage(null);
      setFallbackSpeech(null);
      stopAudio();

      const targetThreadId = activeThread.id;
      const userMsg: ChatMessage = {
        id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: "user",
        content: text,
        timestamp: Date.now(),
        viaVoice,
      };

      const historySnapshot = activeThread.messages
        .filter((m) => !m.id.startsWith("welcome-"))
        .map((m) => ({ role: m.role, content: m.content }));

      appendPairToThread(targetThreadId, [userMsg]);
      setIsSending(true);
      setActiveTab("chat");

      try {
        const { ok, data } = await fetchJsonWithRetry<{ reply?: string; error?: string }>(
          "/api/chat",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              message: text,
              history: historySnapshot,
              tone: prefs.tone,
            }),
          },
          35000
        );
        if (!ok || !data.reply) {
          throw new Error(data.error || "น้องปุยฝ้ายตอบกลับไม่ได้ ลองส่งใหม่อีกทีน้า");
        }

        const assistantMsg: ChatMessage = {
          id: `assistant-${Date.now() + 1}-${Math.random().toString(36).slice(2, 6)}`,
          role: "assistant",
          content: data.reply,
          timestamp: Date.now() + 1,
        };
        appendPairToThread(targetThreadId, [assistantMsg]);
        bumpUsage(
          prefs.tone === "coding" || data.reply.includes("```") ? "codingCount" : "chatCount"
        );
        setIsSending(false);

        if (user?.emailVerified && prefs.allowTrainingExport) {
          void saveTrainingSample(user.uid, text, data.reply, prefs.tone).catch(() => undefined);
        }

        if (prefs.autoSpeak) {
          void fetchAndPlayTts(data.reply, assistantMsg.id);
        }
      } catch (err) {
        setErrorMessage(
          friendlyFetchError(err, "ติดต่อน้องปุยฝ้ายไม่ได้ชั่วคราว ลองอีกครั้งน้า")
        );
        setIsSending(false);
      }
    },
    [
      activeThread,
      appendPairToThread,
      bumpUsage,
      fetchAndPlayTts,
      isSending,
      prefs.allowTrainingExport,
      prefs.autoSpeak,
      prefs.tone,
      stopAudio,
      user,
    ]
  );

  const handleChatVoiceToggle = useCallback(async () => {
    setErrorMessage(null);
    if (!recorder.isRecording) {
      stopAudio();
      await recorder.startRecording();
      return;
    }

    const recorded = await recorder.stopRecording();
    if (!recorded) {
      setErrorMessage("เสียงสั้นไปนิดนึง ลองกดพูดใหม่ให้ชัดขึ้นอีกหน่อยน้า");
      return;
    }

    setIsSending(true);
    try {
      const { ok, data } = await fetchJsonWithRetry<{ transcript?: string; error?: string }>(
        "/api/transcribe",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(recorded),
        },
        30000
      );
      if (!ok || !data.transcript) {
        throw new Error(data.error || "ถอดเสียงพูดไม่สำเร็จ ลองพูดใหม่อีกครั้งน้า");
      }
      setIsSending(false);
      await sendMessage(data.transcript, true);
    } catch (err) {
      setErrorMessage(friendlyFetchError(err, "ถอดเสียงไม่สำเร็จ"));
      setIsSending(false);
    }
  }, [recorder, sendMessage, stopAudio]);

  const handleVoiceModeToggle = useCallback(async () => {
    setErrorMessage(null);
    if (!recorder.isRecording) {
      stopAudio();
      await recorder.startRecording();
      return;
    }

    const recorded = await recorder.stopRecording();
    if (!recorded) {
      setErrorMessage("ปุยฝ้ายยังไม่ได้ยินเสียงเลย ลองแตะพูดใหม่อีกครั้งน้า");
      return;
    }
    if (!activeThread) return;

    const targetThreadId = activeThread.id;
    const historySnapshot = activeThread.messages
      .filter((m) => !m.id.startsWith("welcome-"))
      .map((m) => ({ role: m.role, content: m.content }));

    setIsSending(true);
    try {
      const { ok, data } = await fetchJsonWithRetry<{
        transcript?: string;
        reply?: string;
        error?: string;
      }>(
        "/api/voice-turn",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audioBase64: recorded.audioBase64,
            mimeType: recorded.mimeType,
            history: historySnapshot,
            tone: prefs.tone,
          }),
        },
        35000
      );
      if (!ok || !data.transcript || !data.reply) {
        throw new Error(data.error || "คุยด้วยเสียงไม่สำเร็จในรอบนี้ ลองอีกครั้งน้า");
      }

      const userMsg: ChatMessage = {
        id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: "user",
        content: data.transcript,
        timestamp: Date.now(),
        viaVoice: true,
      };
      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now() + 1}-${Math.random().toString(36).slice(2, 6)}`,
        role: "assistant",
        content: data.reply,
        timestamp: Date.now() + 1,
      };

      setLastVoiceUserText(data.transcript);
      setLastVoiceReplyText(data.reply);
      appendPairToThread(targetThreadId, [userMsg, assistantMsg]);
      setIsSending(false);

      if (user?.emailVerified && prefs.allowTrainingExport) {
        void saveTrainingSample(user.uid, data.transcript, data.reply, prefs.tone).catch(
          () => undefined
        );
      }

      await fetchAndPlayTts(data.reply, assistantMsg.id, true);
    } catch (err) {
      setErrorMessage(friendlyFetchError(err, "เกิดข้อผิดพลาดในการคุยด้วยเสียง"));
      setIsSending(false);
    }
  }, [
    activeThread,
    appendPairToThread,
    fetchAndPlayTts,
    prefs.allowTrainingExport,
    prefs.tone,
    recorder,
    stopAudio,
    user,
  ]);

  const handleNewChat = useCallback(() => {
    stopAudio();
    recorder.cancelRecording();
    setErrorMessage(null);
    setFallbackSpeech(null);
    setLastVoiceUserText("");
    setLastVoiceReplyText("");
    setLastVoiceAudioUrl(null);
    const fresh = createEmptyThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setActiveTab("chat");
  }, [recorder, stopAudio]);

  const handleSelectThread = useCallback(
    async (threadId: string) => {
      stopAudio();
      recorder.cancelRecording();
      setErrorMessage(null);
      setFallbackSpeech(null);
      setActiveThreadId(threadId);
      setActiveTab("chat");

      const target = threads.find((t) => t.id === threadId);
      if (user?.emailVerified && target && target.messages.length === 0) {
        try {
          const remoteMsgs = await loadThreadMessages(user.uid, threadId);
          setThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? { ...t, messages: remoteMsgs.length > 0 ? remoteMsgs : [createWelcomeMessage()] }
                : t
            )
          );
        } catch {
          setThreads((prev) =>
            prev.map((t) =>
              t.id === threadId ? { ...t, messages: [createWelcomeMessage()] } : t
            )
          );
        }
      }
    },
    [recorder, stopAudio, threads, user]
  );

  const handleDeleteThread = useCallback(
    (threadId: string) => {
      setThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== threadId);
        if (remaining.length === 0) {
          const fresh = createEmptyThread();
          setActiveThreadId(fresh.id);
          return [fresh];
        }
        if (activeThreadId === threadId) {
          setActiveThreadId(remaining[0].id);
        }
        return remaining;
      });
      if (user?.emailVerified) {
        void deleteUserThread(user.uid, threadId).catch(() => undefined);
      }
    },
    [activeThreadId, user]
  );

  const handleClearAllHistory = () => {
    stopAudio();
    recorder.cancelRecording();
    setErrorMessage(null);
    setFallbackSpeech(null);
    setLastVoiceUserText("");
    setLastVoiceReplyText("");
    setLastVoiceAudioUrl(null);
    const oldThreads = [...threads];
    const fresh = createEmptyThread();
    setThreads([fresh]);
    setActiveThreadId(fresh.id);
    if (user?.emailVerified) {
      oldThreads.forEach((t) => {
        void deleteUserThread(user.uid, t.id).catch(() => undefined);
      });
    }
  };

  const handleExportHistory = () => {
    const payload = {
      model: MODEL_CODE_NAME,
      exportedAt: new Date().toISOString(),
      allowTrainingExport: prefs.allowTrainingExport,
      threadCount: threads.length,
      threads: threads.map((t) => ({
        id: t.id,
        title: t.title,
        updatedAt: new Date(t.updatedAt).toISOString(),
        messages: t.messages.map((m) => ({
          role: m.role,
          content: m.content,
          timestamp: new Date(m.timestamp).toISOString(),
          viaVoice: Boolean(m.viaVoice),
        })),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `puifai-history-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleToggleAutoSpeak = () => {
    const next = !prefs.autoSpeak;
    updatePrefs({ autoSpeak: next });
    if (!next) {
      stopAudio();
    }
  };

  const mascotMood: MascotMood = recorder.isRecording
    ? "listening"
    : speakingMessageId !== null
      ? "speaking"
      : isSending
        ? "thinking"
        : "idle";

  const combinedError = errorMessage || recorder.micError;
  const totalMessages = threads.reduce((sum, t) => sum + t.messages.length, 0);

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-[#1E293B] flex flex-col">
      <ChatSidebar
        open={sidebarOpen}
        threads={threads}
        activeThreadId={activeThread?.id || ""}
        isSignedIn={Boolean(user)}
        onClose={() => setSidebarOpen(false)}
        onNewChat={handleNewChat}
        onSelectThread={(id) => void handleSelectThread(id)}
        onDeleteThread={handleDeleteThread}
        onOpenSettings={() => setActiveTab("settings")}
      />

      {/* Clean Header: Hamburger + Brand | Auto-Speak Toggle */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="เปิดแถบประวัติแชทและตั้งค่า"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#475569] hover:text-[#1E293B] hover:bg-[#F1F5F9] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E15B64]/40"
            >
              <Menu className="w-5 h-5" />
            </button>

            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab("chat");
              }}
              className="font-display text-lg sm:text-xl font-medium text-[#1E293B] tracking-tight whitespace-nowrap shrink-0"
            >
              {MODEL_DISPLAY_NAME}
            </a>
          </div>

          <button
            type="button"
            onClick={handleToggleAutoSpeak}
            aria-pressed={prefs.autoSpeak}
            className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E15B64]/50 ${
              prefs.autoSpeak
                ? "bg-[#E15B64] hover:bg-[#CC4851] text-white"
                : "bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155]"
            }`}
          >
            {prefs.autoSpeak ? (
              <>
                <Volume2 className="w-4 h-4" />
                <span>เปิดเสียง</span>
              </>
            ) : (
              <>
                <VolumeX className="w-4 h-4" />
                <span>ปิดเสียง</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main id="top" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
        {/* Compact mobile companion header */}
        {activeTab === "chat" && (
          <div className="lg:hidden mb-4 bg-white rounded-2xl border border-[#E2E8F0] px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <MascotAvatar mood={mascotMood} sizeClass="w-12 h-12" roundedClass="rounded-2xl" />
              <div className="min-w-0">
                <p className="font-display text-base font-medium text-[#1E293B] truncate">
                  {MODEL_DISPLAY_NAME}
                </p>
                <p className="text-xs text-[#64748B] truncate">
                  {MODEL_CODE_NAME} · {MOOD_LABELS[mascotMood]}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleNewChat}
              className="min-h-[38px] px-3 rounded-xl bg-[#F1F5F9] text-[#334155] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              แชทใหม่
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] xl:grid-cols-[360px_1fr] gap-6 items-start">
          <div className="hidden lg:block">
            <CompanionPanel
              mood={mascotMood}
              tone={prefs.tone}
              onToneChange={(tone) => updatePrefs({ tone })}
              quoteIndex={quoteIndex}
              onNextQuote={() =>
                setQuoteIndex((prev) => (prev + 1) % ENCOURAGEMENT_QUOTES.length)
              }
              onPickPrompt={(prompt) => sendMessage(prompt)}
              onResetChat={handleNewChat}
              isBusy={isSending || recorder.isRecording}
            />
          </div>

          <div className="min-w-0">
            {activeTab === "chat" && (
              <ChatView
                messages={messages}
                mood={mascotMood}
                isSending={isSending}
                isRecording={recorder.isRecording}
                recordingSeconds={recorder.durationSec}
                speakingMessageId={speakingMessageId}
                loadingAudioMessageId={loadingAudioMessageId}
                cachedAudioIds={cachedAudioIds}
                canUseLocalFallback={Boolean(fallbackSpeech)}
                errorMessage={combinedError}
                onDismissError={() => {
                  setErrorMessage(null);
                  setFallbackSpeech(null);
                  recorder.setMicError(null);
                }}
                onSendMessage={(text) => sendMessage(text)}
                onToggleVoiceInput={handleChatVoiceToggle}
                onOpenVoiceMode={() => {
                  stopAudio();
                  recorder.cancelRecording();
                  setErrorMessage(null);
                  setActiveTab("voice");
                }}
                onPlayMessageAudio={playMessageAudio}
                onPlayLocalFallback={playLocalFallback}
                onStopAudio={stopAudio}
              />
            )}

            {activeTab === "voice" && (
              <VoiceModeView
                mood={mascotMood}
                isRecording={recorder.isRecording}
                isProcessing={isSending}
                isSpeaking={speakingMessageId !== null}
                recordingSeconds={recorder.durationSec}
                micLevel={recorder.level}
                lastUserTranscript={lastVoiceUserText}
                lastReplyText={lastVoiceReplyText}
                hasReplayAudio={Boolean(lastVoiceAudioUrl)}
                errorMessage={combinedError}
                onDismissError={() => {
                  setErrorMessage(null);
                  setFallbackSpeech(null);
                  recorder.setMicError(null);
                }}
                onToggleTalk={handleVoiceModeToggle}
                onCancelRecording={recorder.cancelRecording}
                onReplayLast={() => {
                  if (lastVoiceReplyText) {
                    void fetchAndPlayTts(lastVoiceReplyText, "voice-replay", false);
                  } else if (lastVoiceAudioUrl) {
                    playObjectUrl(lastVoiceAudioUrl, "voice-replay");
                  }
                }}
                onStopSpeaking={stopAudio}
                onBackToChat={() => {
                  stopAudio();
                  recorder.cancelRecording();
                  setActiveTab("chat");
                }}
              />
            )}

            {activeTab === "settings" && (
              <SettingsView
                user={user}
                authReady={authReady}
                authBusy={authBusy}
                authError={authError}
                syncNote={syncNote}
                prefs={prefs}
                usage={usage}
                messageCount={totalMessages}
                onSignIn={() => void handleSignIn()}
                onSignOut={() => void handleSignOut()}
                onUpdatePrefs={updatePrefs}
                onExportHistory={handleExportHistory}
                onClearHistory={handleClearAllHistory}
                onOpenDevTools={() => setActiveTab("devtools")}
              />
            )}

            {activeTab === "devtools" && (
              <DevToolsView
                user={user}
                authReady={authReady}
                evalResults={evalResults}
                onSetEvalResults={setEvalResults}
                onBack={() => setActiveTab("settings")}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
