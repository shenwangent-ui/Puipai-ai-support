import type { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import {
  ADMIN_EMAIL,
  db,
  generatePuiFaiApiKey,
  handleFirestoreError,
  OperationType,
} from "./firebase";
import type { AppPrefs, ChatMessage, ChatThread, ToneKey } from "../types";

export interface UserProfileRecord extends AppPrefs {
  uid: string;
  displayName: string;
  email: string;
}

export interface ApiKeyRecord {
  id: string;
  ownerId: string;
  label: string;
  keyPrefix: string;
  keyHash?: string;
  status: "active" | "revoked";
  createdAtMs: number;
  updatedAtMs: number;
}

export interface TrainingSampleRecord {
  id: string;
  ownerId: string;
  userPrompt: string;
  assistantReply: string;
  tone: ToneKey;
  createdAtMs: number;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const SAFE_PREFIX_RE = /^pf_live_[a-zA-Z0-9]+$/;

function toMillis(value: unknown): number {
  if (value && typeof value === "object" && "toMillis" in value) {
    const fn = (value as Timestamp).toMillis;
    if (typeof fn === "function") return fn.call(value);
  }
  return Date.now();
}

function clampText(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return trimmed.slice(0, maxLen);
}

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "");
  if (cleaned.length >= 1 && cleaned.length <= 128 && VALID_ID_RE.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeTone(raw: unknown): ToneKey {
  if (raw === "coding" || raw === "warm") return raw;
  return "cheerful";
}

export function isUserAdmin(user: User | null): boolean {
  return Boolean(user?.emailVerified && user.email === ADMIN_EMAIL);
}

export async function ensureUserProfile(
  user: User,
  fallbackPrefs: AppPrefs
): Promise<UserProfileRecord> {
  const path = `users/${user.uid}`;
  const ref = doc(db, "users", user.uid);
  const safeName = clampText(user.displayName || user.email?.split("@")[0] || "ผู้ใช้งาน", 80);
  const safeEmail = clampText(user.email || "", 160);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: user.uid,
        displayName: typeof data.displayName === "string" ? data.displayName : safeName,
        email: typeof data.email === "string" ? data.email : safeEmail,
        tone: normalizeTone(data.tone),
        autoSpeak: Boolean(data.autoSpeak),
        saveHistory: data.saveHistory !== false,
        allowTrainingExport: Boolean(data.allowTrainingExport),
      };
    }

    await setDoc(ref, {
      uid: user.uid,
      displayName: safeName,
      email: safeEmail,
      tone: normalizeTone(fallbackPrefs.tone),
      autoSpeak: Boolean(fallbackPrefs.autoSpeak),
      saveHistory: fallbackPrefs.saveHistory !== false,
      allowTrainingExport: Boolean(fallbackPrefs.allowTrainingExport),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: user.uid,
      displayName: safeName,
      email: safeEmail,
      ...fallbackPrefs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPrefs(
  user: User,
  prefs: AppPrefs
): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, "users", user.uid);
  try {
    await updateDoc(ref, {
      displayName: clampText(user.displayName || user.email?.split("@")[0] || "ผู้ใช้งาน", 80),
      tone: normalizeTone(prefs.tone),
      autoSpeak: Boolean(prefs.autoSpeak),
      saveHistory: Boolean(prefs.saveHistory),
      allowTrainingExport: Boolean(prefs.allowTrainingExport),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadUserMessages(uid: string): Promise<ChatMessage[]> {
  const path = `users/${uid}/messages`;
  try {
    const q = query(
      collection(db, "users", uid, "messages"),
      orderBy("createdAt", "asc"),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        role: data.role === "user" ? "user" : "assistant",
        content: typeof data.content === "string" ? data.content : "",
        timestamp: toMillis(data.createdAt),
        viaVoice: Boolean(data.viaVoice),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveChatMessage(
  uid: string,
  message: ChatMessage
): Promise<void> {
  const docId = sanitizeId(message.id, message.role);
  const path = `users/${uid}/messages/${docId}`;
  const content = clampText(message.content, 20000);
  if (!content) return;

  try {
    await setDoc(doc(db, "users", uid, "messages", docId), {
      ownerId: uid,
      role: message.role,
      content,
      viaVoice: Boolean(message.viaVoice),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearUserMessages(uid: string): Promise<void> {
  const path = `users/${uid}/messages`;
  try {
    const q = query(collection(db, "users", uid, "messages"), limit(100));
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listApiKeys(uid: string): Promise<ApiKeyRecord[]> {
  const path = `users/${uid}/apiKeys`;
  try {
    const q = query(
      collection(db, "users", uid, "apiKeys"),
      orderBy("createdAt", "desc"),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: typeof data.ownerId === "string" ? data.ownerId : uid,
        label: typeof data.label === "string" ? data.label : "API Key",
        keyPrefix: typeof data.keyPrefix === "string" ? data.keyPrefix : "pf_live_",
        keyHash: typeof data.keyHash === "string" ? data.keyHash : undefined,
        status: data.status === "revoked" ? "revoked" : "active",
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function syncKeyWithGateway(
  idToken: string,
  payload: {
    keyHash: string;
    keyPrefix: string;
    label: string;
    status: "active" | "revoked";
  }
): Promise<boolean> {
  try {
    const res = await fetch("/api/v1/keys/sync", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function createApiKey(
  uid: string,
  rawLabel: string,
  idToken?: string
): Promise<{ record: ApiKeyRecord; plaintextKey: string; gatewaySynced: boolean }> {
  const label = clampText(rawLabel, 60);
  if (!label) {
    throw new Error("กรุณาตั้งชื่อคีย์ก่อนสร้าง");
  }

  const { plaintextKey, keyPrefix, keyHash } = await generatePuiFaiApiKey();
  if (!SAFE_PREFIX_RE.test(keyPrefix) || keyHash.length !== 64) {
    throw new Error("สร้างรหัสคีย์ไม่สำเร็จ กรุณาลองอีกครั้ง");
  }

  const keyId = sanitizeId(`pfkey-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, "pfkey");
  const path = `users/${uid}/apiKeys/${keyId}`;
  try {
    await setDoc(doc(db, "users", uid, "apiKeys", keyId), {
      ownerId: uid,
      label,
      keyPrefix,
      keyHash,
      status: "active",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    let gatewaySynced = false;
    if (idToken) {
      gatewaySynced = await syncKeyWithGateway(idToken, {
        keyHash,
        keyPrefix,
        label,
        status: "active",
      });
    }

    const now = Date.now();
    return {
      plaintextKey,
      gatewaySynced,
      record: {
        id: keyId,
        ownerId: uid,
        label,
        keyPrefix,
        keyHash,
        status: "active",
        createdAtMs: now,
        updatedAtMs: now,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeApiKey(
  uid: string,
  key: Pick<ApiKeyRecord, "id" | "keyHash" | "keyPrefix" | "label">,
  idToken?: string
): Promise<void> {
  const path = `users/${uid}/apiKeys/${key.id}`;
  try {
    await updateDoc(doc(db, "users", uid, "apiKeys", key.id), {
      status: "revoked",
      updatedAt: serverTimestamp(),
    });
    if (idToken && key.keyHash) {
      await syncKeyWithGateway(idToken, {
        keyHash: key.keyHash,
        keyPrefix: key.keyPrefix,
        label: key.label,
        status: "revoked",
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listUserThreads(uid: string): Promise<ChatThread[]> {
  const path = `users/${uid}/threads`;
  try {
    const q = query(
      collection(db, "users", uid, "threads"),
      orderBy("updatedAt", "desc"),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: typeof data.title === "string" ? data.title : "แชทใหม่",
        preview: typeof data.preview === "string" ? data.preview : "",
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
        messages: [],
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertUserThread(
  uid: string,
  threadId: string,
  meta: { title: string; preview: string; messageCount: number }
): Promise<void> {
  const safeId = sanitizeId(threadId, "thread");
  const path = `users/${uid}/threads/${safeId}`;
  const ref = doc(db, "users", uid, "threads", safeId);
  const cleanTitle = clampText(meta.title || "แชทใหม่", 80) || "แชทใหม่";
  const cleanPreview = clampText(meta.preview || "", 160);
  const safeCount = Math.max(0, Math.min(1000, Math.floor(meta.messageCount)));

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        title: cleanTitle,
        preview: cleanPreview,
        messageCount: safeCount,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        title: cleanTitle,
        preview: cleanPreview,
        messageCount: safeCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadThreadMessages(
  uid: string,
  threadId: string
): Promise<ChatMessage[]> {
  const safeId = sanitizeId(threadId, "thread");
  const path = `users/${uid}/threads/${safeId}/messages`;
  try {
    const q = query(
      collection(db, "users", uid, "threads", safeId, "messages"),
      orderBy("createdAt", "asc"),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        role: data.role === "user" ? "user" : "assistant",
        content: typeof data.content === "string" ? data.content : "",
        timestamp: toMillis(data.createdAt),
        viaVoice: Boolean(data.viaVoice),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveThreadMessage(
  uid: string,
  threadId: string,
  message: ChatMessage
): Promise<void> {
  const safeThreadId = sanitizeId(threadId, "thread");
  const safeMsgId = sanitizeId(message.id, message.role);
  const path = `users/${uid}/threads/${safeThreadId}/messages/${safeMsgId}`;
  const content = clampText(message.content, 20000);
  if (!content) return;

  try {
    await setDoc(doc(db, "users", uid, "threads", safeThreadId, "messages", safeMsgId), {
      ownerId: uid,
      role: message.role,
      content,
      viaVoice: Boolean(message.viaVoice),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUserThread(
  uid: string,
  threadId: string
): Promise<void> {
  const safeThreadId = sanitizeId(threadId, "thread");
  const path = `users/${uid}/threads/${safeThreadId}`;
  try {
    const msgsQuery = query(
      collection(db, "users", uid, "threads", safeThreadId, "messages"),
      limit(100)
    );
    const snap = await getDocs(msgsQuery);
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, "users", uid, "threads", safeThreadId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveTrainingSample(
  uid: string,
  userPrompt: string,
  assistantReply: string,
  tone: ToneKey
): Promise<void> {
  const cleanPrompt = clampText(userPrompt, 4000);
  const cleanReply = clampText(assistantReply, 8000);
  if (!cleanPrompt || !cleanReply) return;

  const sampleId = sanitizeId(`sample-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, "sample");
  const path = `trainingSamples/${sampleId}`;
  try {
    await setDoc(doc(db, "trainingSamples", sampleId), {
      ownerId: uid,
      userPrompt: cleanPrompt,
      assistantReply: cleanReply,
      tone: normalizeTone(tone),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listTrainingSamples(
  user: User
): Promise<TrainingSampleRecord[]> {
  const path = "trainingSamples";
  try {
    const col = collection(db, "trainingSamples");
    const q = isUserAdmin(user)
      ? query(col, orderBy("createdAt", "desc"), limit(200))
      : query(col, where("ownerId", "==", user.uid), limit(200));

    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: typeof data.ownerId === "string" ? data.ownerId : user.uid,
        userPrompt: typeof data.userPrompt === "string" ? data.userPrompt : "",
        assistantReply: typeof data.assistantReply === "string" ? data.assistantReply : "",
        tone: normalizeTone(data.tone),
        createdAtMs: toMillis(data.createdAt),
      };
    });
    return items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteTrainingSample(sampleId: string): Promise<void> {
  const path = `trainingSamples/${sampleId}`;
  try {
    await deleteDoc(doc(db, "trainingSamples", sampleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function buildTrainingJsonl(samples: TrainingSampleRecord[]): string {
  const systemPrompt =
    "คุณคือน้องปุยฝ้าย (PuiFai-Cheer) เอไอผู้ช่วยอัจฉริยะที่น่ารัก สดใส สุภาพ อบอุ่น ไม่ใช้คำหยาบ เก่งเขียนโค้ดและสร้างเว็บในแชท พร้อมให้กำลังใจผู้ใช้เสมอ";
  return samples
    .map((s) =>
      JSON.stringify({
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: s.userPrompt },
          { role: "assistant", content: s.assistantReply },
        ],
        tone: s.tone,
        createdAt: new Date(s.createdAtMs).toISOString(),
      })
    )
    .join("\n");
}
