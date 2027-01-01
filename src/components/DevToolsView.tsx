import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Loader2,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  COLAB_F5_TTS_SCRIPT,
  COLAB_ONE_CELL_SCRIPT,
  DEFAULT_REF_VOICE_TEXT,
  MODAL_F5_TTS_SCRIPT,
  TRAINING_FILES,
} from "../data/trainingFiles";
import {
  buildTrainingJsonl,
  deleteTrainingSample,
  isUserAdmin,
  listTrainingSamples,
  type TrainingSampleRecord,
} from "../lib/firestoreService";
import type { EvalCaseResult, EvalCaseSummary } from "../types";
import { PythonCodeView } from "./PythonCodeView";

interface DevToolsViewProps {
  user: User | null;
  authReady: boolean;
  evalResults: EvalCaseResult[];
  onSetEvalResults: (results: EvalCaseResult[]) => void;
  onBack: () => void;
}

function downloadTextFile(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function DevToolsView({
  user,
  authReady,
  evalResults,
  onSetEvalResults,
  onBack,
}: DevToolsViewProps) {
  const [subTab, setSubTab] = useState<"gateway" | "training" | "audit" | "python">("gateway");
  const [isRunningEval, setIsRunningEval] = useState(false);
  const [evalProgressText, setEvalProgressText] = useState("");
  const [evalError, setEvalError] = useState<string | null>(null);

  const [samples, setSamples] = useState<TrainingSampleRecord[]>([]);
  const [samplesLoading, setSamplesLoading] = useState(false);
  const [samplesError, setSamplesError] = useState<string | null>(null);
  const [deletingSampleId, setDeletingSampleId] = useState<string | null>(null);

  const [testApiKey, setTestApiKey] = useState("");
  const [testPrompt, setTestPrompt] = useState("สวัสดีน้องปุยฝ้าย ทดสอบ API Gateway");
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedColab, setCopiedColab] = useState(false);
  const [copiedF5Colab, setCopiedF5Colab] = useState(false);
  const [refText, setRefText] = useState(DEFAULT_REF_VOICE_TEXT);
  const [refAudioUrl, setRefAudioUrl] = useState<string | null>(null);
  const [refBusy, setRefBusy] = useState(false);
  const [refError, setRefError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (refAudioUrl) URL.revokeObjectURL(refAudioUrl);
    };
  }, [refAudioUrl]);

  const handleGenerateRefWav = useCallback(async () => {
    const clean = refText.trim();
    if (!clean) return;
    setRefBusy(true);
    setRefError(null);
    try {
      const res = await fetch("/api/tts?format=binary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean, format: "binary" }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `สร้างไฟล์เสียงต้นแบบไม่สำเร็จ (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setRefAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err) {
      setRefError(err instanceof Error ? err.message : "สร้างไฟล์เสียงต้นแบบไม่สำเร็จค่ะ");
    } finally {
      setRefBusy(false);
    }
  }, [refText]);

  const [gatewayStatus, setGatewayStatus] = useState<{
    chatBackend: string;
    ttsBackend: string;
    sttBackend: string;
    workerSource?: string;
    workerConnectedAt?: number | null;
    cloudOpenSourceConfigured?: boolean;
    cloudOpenSourceModel?: string | null;
    ttsCooldownActive: boolean;
    codingDailyLimit: number;
  } | null>(null);

  useEffect(() => {
    if (subTab !== "gateway") return;
    let cancelled = false;
    fetch("/api/v1/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setGatewayStatus(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [subTab]);

  const admin = isUserAdmin(user);
  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  const curlExample = `curl -X POST ${origin}/api/v1/chat \\
  -H "Authorization: Bearer pf_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"message":"สวัสดีน้องปุยฝ้าย ช่วยแนะนำตัวหน่อย","tone":"cheerful"}'`;

  const loadSamples = useCallback(async () => {
    if (!authReady || !user) {
      setSamples([]);
      return;
    }
    setSamplesLoading(true);
    setSamplesError(null);
    try {
      const items = await listTrainingSamples(user);
      setSamples(items);
    } catch {
      setSamplesError("โหลดรายการข้อมูลเทรนไม่สำเร็จ กรุณาลองอีกครั้งค่ะ");
    } finally {
      setSamplesLoading(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    if (subTab === "training") {
      void loadSamples();
    }
  }, [subTab, loadSamples]);

  const handleExportJsonl = () => {
    if (samples.length === 0) return;
    downloadTextFile(
      `puifai-training-${Date.now()}.jsonl`,
      buildTrainingJsonl(samples),
      "application/jsonl;charset=utf-8"
    );
  };

  const handleDeleteSample = async (id: string) => {
    if (deletingSampleId) return;
    setDeletingSampleId(id);
    setSamplesError(null);
    try {
      await deleteTrainingSample(id);
      setSamples((prev) => prev.filter((item) => item.id !== id));
    } catch {
      setSamplesError("ลบตัวอย่างไม่สำเร็จ กรุณาลองอีกครั้งค่ะ");
    } finally {
      setDeletingSampleId(null);
    }
  };

  const handleTestGateway = async () => {
    const key = testApiKey.trim();
    const prompt = testPrompt.trim();
    if (!key || !prompt || testBusy) return;
    setTestBusy(true);
    setTestError(null);
    setTestResult(null);
    try {
      const res = await fetch("/api/v1/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({ message: prompt, tone: "cheerful" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTestError(data?.error?.message || `HTTP ${res.status}`);
        return;
      }
      setTestResult(JSON.stringify(data, null, 2));
    } catch (err) {
      setTestError(err instanceof Error ? err.message : "เชื่อมต่อ Gateway ไม่สำเร็จ");
    } finally {
      setTestBusy(false);
    }
  };

  const runAiAudit = async () => {
    setIsRunningEval(true);
    setEvalError(null);
    setEvalProgressText("กำลังเตรียมชุดทดสอบมาตรฐาน...");
    onSetEvalResults([]);

    try {
      const listRes = await fetch("/api/eval-cases");
      const listData = (await listRes.json()) as { cases?: EvalCaseSummary[]; error?: string };
      if (!listRes.ok || !Array.isArray(listData.cases)) {
        throw new Error(listData.error || "ไม่สามารถโหลดรายการทดสอบได้");
      }

      const collected: EvalCaseResult[] = [];
      for (let i = 0; i < listData.cases.length; i += 1) {
        const testCase = listData.cases[i];
        setEvalProgressText(
          `กำลังทดสอบ (${i + 1}/${listData.cases.length}): ${testCase.category}`
        );
        const res = await fetch("/api/eval-case", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: testCase.id }),
        });
        const data = (await res.json()) as EvalCaseResult & { error?: string };
        if (!res.ok || !data.id) {
          throw new Error(data.error || `ทดสอบหัวข้อ ${testCase.category} ไม่สำเร็จ`);
        }
        collected.push(data);
        onSetEvalResults([...collected]);
      }

      setEvalProgressText("ทดสอบครบทุกหัวข้อเรียบร้อยแล้ว");
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : "เกิดข้อผิดพลาดระหว่างรันชุดทดสอบ");
      setEvalProgressText("");
    } finally {
      setIsRunningEval(false);
    }
  };

  const passCount = evalResults.filter((r) => r.status === "pass").length;
  const warnCount = evalResults.filter((r) => r.status === "warn").length;
  const failCount = evalResults.filter((r) => r.status === "fail").length;
  const avgScore =
    evalResults.length > 0
      ? Math.round(evalResults.reduce((sum, r) => sum + r.score, 0) / evalResults.length)
      : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#64748B] hover:text-[#1E293B] cursor-pointer min-h-[38px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>กลับไปหน้าตั้งค่า</span>
        </button>

        <div className="flex items-center gap-1 p-1 bg-white rounded-xl border border-[#E2E8F0] overflow-x-auto">
          {[
            { id: "gateway" as const, label: "API Gateway" },
            { id: "training" as const, label: "เทรนโมเดล (.jsonl)" },
            { id: "audit" as const, label: "ชุดทดสอบ AI" },
            { id: "python" as const, label: "โค้ด Python" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                subTab === item.id
                  ? "bg-[#1E293B] text-white"
                  : "text-[#64748B] hover:text-[#1E293B]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === "gateway" && (
        <section className="bg-white rounded-3xl border border-[#E2E8F0] p-6 sm:p-8 space-y-6">
          <div className="space-y-1 max-w-2xl">
            <p className="text-xs text-[#64748B]">ขั้นที่ 1 · เปิดใช้งานแล้ว</p>
            <h1 className="font-display text-2xl font-medium text-[#1E293B] flex items-center gap-2">
              <Server className="w-5 h-5 text-[#E15B64]" />
              <span>PuiFai API Gateway (v1)</span>
            </h1>
            <p className="text-sm text-[#64748B] leading-relaxed">
              เรียกใช้งานน้องปุยฝ้ายจากเว็บหรือแอปภายนอกผ่าน Endpoint มาตรฐานที่ตรวจสอบคีย์ <span className="font-mono text-xs text-[#334155]">pf_live_...</span> ด้วย SHA-256 และรองรับโครงสร้างแบบ OpenAI (<span className="font-mono text-xs text-[#334155]">messages</span> หรือ <span className="font-mono text-xs text-[#334155]">message</span>)
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs border-y border-[#E2E8F0] py-4">
            <div>
              <p className="text-[#64748B]">เอนจินแชท / โค้ด</p>
              <p className="text-sm font-medium text-[#1E293B] mt-0.5">
                {gatewayStatus?.chatBackend === "self_hosted"
                  ? "เซิร์ฟเวอร์ของตัวเอง"
                  : gatewayStatus?.chatBackend === "cloud_opensource"
                    ? `โอเพนซอร์ส 24 ชม. (${gatewayStatus.cloudOpenSourceModel || "Llama 3.3"})`
                    : "ระบบคลาวด์สำรอง"}
              </p>
              <p className="font-mono text-[11px] text-[#94A3B8] mt-0.5">
                {gatewayStatus?.chatBackend === "cloud_opensource" ? "GROQ_API_KEY" : "PUIFAI_SELF_HOSTED_URL"}
              </p>
            </div>
            <div>
              <p className="text-[#64748B]">เอนจินเสียงพูด (TTS)</p>
              <p className="text-sm font-medium text-[#1E293B] mt-0.5">
                {gatewayStatus?.ttsBackend === "self_hosted"
                  ? "เซิร์ฟเวอร์ของตัวเอง"
                  : gatewayStatus?.ttsBackend === "gemini_zephyr"
                    ? "เสียงน่ารัก Zephyr (Gemini TTS)"
                    : "เสียงสังเคราะห์หญิงไทย VITS ในตัว (สำรอง 24 ชม.)"}
              </p>
              <p className="font-mono text-[11px] text-[#94A3B8] mt-0.5">PUIFAI_SELF_HOSTED_TTS_URL</p>
            </div>
            <div>
              <p className="text-[#64748B]">เอนจินถอดเสียง (STT)</p>
              <p className="text-sm font-medium text-[#1E293B] mt-0.5">
                {gatewayStatus?.sttBackend === "self_hosted"
                  ? "เซิร์ฟเวอร์ของตัวเอง"
                  : gatewayStatus?.sttBackend === "cloud_opensource"
                    ? "Whisper Large v3 (24 ชม.)"
                    : "ระบบคลาวด์สำรอง"}
              </p>
              <p className="font-mono text-[11px] text-[#94A3B8] mt-0.5">PUIFAI_SELF_HOSTED_STT_URL</p>
            </div>
          </div>

          <p className="text-xs text-[#64748B] leading-relaxed">
            {gatewayStatus?.workerSource === "auto_registered" && gatewayStatus.workerConnectedAt
              ? `เชื่อมต่อจากเครื่อง Colab อัตโนมัติแล้ว (อัปเดตล่าสุด ${new Date(gatewayStatus.workerConnectedAt).toLocaleTimeString("th-TH")}) — หากปิด Colab ระบบจะสลับกลับโหมด 24 ชม. ให้อัตโนมัติค่ะ`
              : gatewayStatus?.cloudOpenSourceConfigured || gatewayStatus?.chatBackend === "cloud_opensource"
                ? "กำลังทำงานในโหมด 24 ชั่วโมง (ไม่ใช้ Gemini และไม่ต้องเปิดจอมือถือค้างค่ะ)"
                : "เพิ่ม GROQ_API_KEY ใน Render เพียงครั้งเดียว เพื่อเปิดแชท+ถอดเสียงโอเพนซอร์ส 24 ชม. คู่กับเสียง Neural ในตัว Render โดยไม่ต้องเปิด Colab ค้างค่ะ"}
          </p>

          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:p-5 space-y-2.5">
            <h2 className="text-sm font-medium text-[#1E293B]">
              เปิดระบบ 24 ชั่วโมงบน Render (ไม่ต้องเปิดจอมือถือค้าง &amp; ไม่ใช้ Gemini)
            </h2>
            <ol className="text-xs text-[#475569] space-y-1.5 list-decimal pl-4 leading-relaxed">
              <li>
                <strong>ง่ายที่สุด (ตั้งค่าครั้งเดียว):</strong> ขอคีย์ฟรีที่ Groq Console แล้วเพิ่ม <span className="font-mono text-[#1E293B]">GROQ_API_KEY=gsk_...</span> ใน Render &gt; Environment (แชท Llama 3.3 + ถอดเสียง Whisper + เสียงหญิงไทยในตัว Render ทำงาน 24 ชม.)
              </li>
              <li>
                หากมี <span className="font-mono text-[#1E293B]">PUIFAI_SELF_HOSTED_URL</span> ของเก่าที่เป็นลิงก์ <span className="font-mono">.trycloudflare.com</span> ค้างอยู่ ให้ลบออก (หรือเปลี่ยนเป็นลิงก์ Hugging Face Space ถาวร)
              </li>
              <li>
                เปิด Render ผ่าน <span className="font-mono">render.yaml</span> และเพิ่มโดเมนจริงใน Firebase Authorized domains เมื่อผูกโดเมนแล้ว
              </li>
              <li>
                หากตั้งค่า <span className="font-mono text-[#1E293B]">PUIFAI_SELF_HOSTED_API_KEY</span> ไว้ด้วย เวลาอยากรันโมเดล LoRA บน Colab ก็กดรันเพิ่มได้ และพอปิดเครื่อง Render จะสลับกลับโหมด 24 ชม. เองค่ะ
              </li>
            </ol>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-y border-[#E2E8F0] py-4">
            <div>
              <p className="text-[#64748B]">ดูรายการโมเดล</p>
              <p className="font-mono text-[#1E293B] mt-0.5">GET /api/v1/models</p>
            </div>
            <div>
              <p className="text-[#64748B]">สนทนาผ่านคีย์ PuiFai</p>
              <p className="font-mono text-[#1E293B] mt-0.5">POST /api/v1/chat</p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#334155]">ตัวอย่างเรียกใช้งาน (cURL)</p>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(curlExample).catch(() => undefined);
                  setCopiedCurl(true);
                  window.setTimeout(() => setCopiedCurl(false), 1800);
                }}
                className="text-xs text-[#64748B] hover:text-[#1E293B] inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedCurl ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCurl ? "คัดลอกแล้ว" : "คัดลอก"}</span>
              </button>
            </div>
            <pre className="p-4 rounded-2xl bg-[#0F172A] text-[#E2E8F0] text-xs font-mono overflow-x-auto leading-relaxed">
              {curlExample}
            </pre>
          </div>

          <div className="pt-2 border-t border-[#F1F5F9] space-y-3">
            <h2 className="text-sm font-medium text-[#1E293B]">ทดสอบยิงคำขอจริงไปยัง /api/v1/chat</h2>
            <input
              type="password"
              value={testApiKey}
              onChange={(e) => setTestApiKey(e.target.value)}
              placeholder="วางคีย์ pf_live_... เพื่อทดสอบ (ไม่ถูกบันทึก)"
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] text-sm font-mono text-[#1E293B] placeholder:font-sans placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#E15B64]/30"
            />
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={testPrompt}
                onChange={(e) => setTestPrompt(e.target.value)}
                placeholder="ข้อความทดสอบ"
                className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] text-sm text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#E15B64]/30"
              />
              <button
                type="button"
                disabled={testBusy || !testApiKey.trim() || !testPrompt.trim()}
                onClick={() => void handleTestGateway()}
                className="min-h-[42px] px-5 rounded-xl bg-[#1E293B] hover:bg-[#0F172A] text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {testBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                <span>ทดสอบเรียก API</span>
              </button>
            </div>
            {testError && (
              <div className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                {testError}
              </div>
            )}
            {testResult && (
              <pre className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-mono text-[#1E293B] overflow-x-auto max-h-72">
                {testResult}
              </pre>
            )}
          </div>
        </section>
      )}

      {subTab === "training" && (
        <section className="bg-white rounded-3xl border border-[#E2E8F0] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <p className="text-xs text-[#64748B]">
                ขั้นที่ 2 · {admin ? "มุมมองผู้ดูแลระบบ" : "มุมมองผู้ใช้"}
              </p>
              <h1 className="font-display text-2xl font-medium text-[#1E293B] flex items-center gap-2">
                <Database className="w-5 h-5 text-[#E15B64]" />
                <span>ชุดข้อมูลเทรนและสคริปต์ QLoRA</span>
              </h1>
              <p className="text-sm text-[#64748B] leading-relaxed">
                ส่งออกไฟล์ <span className="font-mono text-xs">.jsonl</span> และดาวน์โหลดสคริปต์ Python สำหรับนำไป fine-tune โมเดลโอเพนซอร์สบนเซิร์ฟเวอร์ GPU (RunPod, Modal หรือ Google Colab)
              </p>
            </div>

            {user && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={samplesLoading}
                  onClick={() => void loadSamples()}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${samplesLoading ? "animate-spin" : ""}`} />
                  <span>รีเฟรช</span>
                </button>
                <button
                  type="button"
                  disabled={samples.length === 0}
                  onClick={handleExportJsonl}
                  className="min-h-[42px] px-4 rounded-xl bg-[#1E293B] hover:bg-[#0F172A] text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  <span>ส่งออก .jsonl ({samples.length})</span>
                </button>
              </div>
            )}
          </div>

          {/* Ready-to-Run Google Colab T4 Zero-Gemini Launcher */}
          <div className="pt-4 border-t border-[#E2E8F0] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-medium text-[#1E293B]">
                  รันบน Google Colab GPU ฟรี (เชื่อม Render อัตโนมัติ ไม่ต้องก๊อป Env)
                </h2>
                <p className="text-xs text-[#64748B]">
                  เลือก <span className="font-mono">Runtime &gt; T4 GPU</span> วางโค้ดนี้ในช่องเดียวแล้วกด Play — สคริปต์จะเชื่อมตัวเองเข้าเว็บนี้ให้อัตโนมัติทันทีค่ะ
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const targetOrigin =
                    typeof window !== "undefined" &&
                    window.location.origin.startsWith("https://") &&
                    !window.location.hostname.includes("aistudio") &&
                    !window.location.hostname.endsWith(".run.app")
                      ? window.location.origin
                      : "https://puipai-ai-support.onrender.com";
                  const script = COLAB_ONE_CELL_SCRIPT.replace(
                    'os.environ["PUIFAI_APP_URL"] = "https://puipai-ai-support.onrender.com"',
                    `os.environ["PUIFAI_APP_URL"] = "${targetOrigin}"`
                  );
                  navigator.clipboard.writeText(script).catch(() => undefined);
                  setCopiedColab(true);
                  window.setTimeout(() => setCopiedColab(false), 2000);
                }}
                className="min-h-[36px] px-3.5 rounded-lg bg-[#E15B64] hover:bg-[#CC4851] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedColab ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedColab ? "คัดลอกโค้ด Colab แล้ว" : "คัดลอกโค้ด Colab"}</span>
              </button>
            </div>
          </div>

          {/* Zephyr Reference Voice Studio + Modal.com / Colab F5-TTS-TH-V2 */}
          <div className="pt-4 border-t border-[#E2E8F0] space-y-3">
            <div className="space-y-1">
              <h2 className="text-sm font-medium text-[#1E293B]">
                สังเคราะห์เสียงสไตล์ Zephyr ด้วย Reference Audio (Modal.com 24 ชม. / Colab)
              </h2>
              <p className="text-xs text-[#64748B] leading-relaxed">
                สร้างไฟล์เสียงต้นแบบ <span className="font-mono">puifai_ref.wav</span> จากเสียง Zephyr แล้ว Deploy <span className="font-mono">modal_f5_tts.py</span> บน <strong>Modal.com</strong> (ปิดจอมือถือได้ตลอด 24 ชม. เครดิตฟรี $30/เดือน) หรือทดลองผ่าน Colab T4 ก็ได้ค่ะ
              </p>
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#334155]">
                  ข้อความต้นแบบ (<span className="font-mono">ref_text</span> แนะนำความยาวสั้น 5–8 วินาที)
                </span>
                <input
                  type="text"
                  value={refText}
                  onChange={(e) => setRefText(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#E15B64]/30"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={refBusy || !refText.trim()}
                  onClick={() => void handleGenerateRefWav()}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[#1E293B] hover:bg-[#0F172A] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {refBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  <span>สร้างเสียงต้นแบบ (Zephyr)</span>
                </button>

                {refAudioUrl && (
                  <a
                    href={refAudioUrl}
                    download="puifai_ref.wav"
                    className="min-h-[36px] px-3.5 rounded-lg bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] text-[#1E293B] text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ดาวน์โหลด puifai_ref.wav</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const safeRef = refText.trim().replace(/\\/g, "\\\\").replace(/"/g, '\\"');
                    const modalScript = MODAL_F5_TTS_SCRIPT.replace(
                      `REF_TEXT = "${DEFAULT_REF_VOICE_TEXT}"`,
                      `REF_TEXT = "${safeRef || DEFAULT_REF_VOICE_TEXT}"`
                    );
                    downloadTextFile("modal_f5_tts.py", modalScript);
                  }}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[#E15B64] hover:bg-[#CC4851] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ดาวน์โหลด modal_f5_tts.py</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const targetOrigin =
                      typeof window !== "undefined" &&
                      window.location.origin.startsWith("https://") &&
                      !window.location.hostname.includes("aistudio") &&
                      !window.location.hostname.endsWith(".run.app")
                        ? window.location.origin
                        : "https://puipai-ai-support.onrender.com";
                    const safeRef = refText.trim().replace(/\\/g, "\\\\").replace(/"/g, '\\"');
                    const script = COLAB_F5_TTS_SCRIPT
                      .replace(
                        'PUIFAI_APP_URL = "https://puipai-ai-support.onrender.com"',
                        `PUIFAI_APP_URL = "${targetOrigin}"`
                      )
                      .replace(
                        `REF_TEXT = "${DEFAULT_REF_VOICE_TEXT}"`,
                        `REF_TEXT = "${safeRef || DEFAULT_REF_VOICE_TEXT}"`
                      );
                    navigator.clipboard.writeText(script).catch(() => undefined);
                    setCopiedF5Colab(true);
                    window.setTimeout(() => setCopiedF5Colab(false), 2200);
                  }}
                  className="min-h-[36px] px-3.5 rounded-lg bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] text-[#334155] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedF5Colab ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedF5Colab ? "คัดลอกโค้ด Colab แล้ว" : "คัดลอกโค้ด Colab"}</span>
                </button>
              </div>

              {refError && (
                <p className="text-xs text-[#B91C1C]">{refError}</p>
              )}

              {refAudioUrl && (
                <audio controls src={refAudioUrl} className="w-full h-10" />
              )}

              <pre className="p-3 rounded-xl bg-[#0F172A] text-[#E2E8F0] text-[11px] font-mono overflow-x-auto leading-relaxed">{`pip install modal && modal setup
modal volume create puifai-f5-cache
modal volume put puifai-f5-cache puifai_ref.wav /puifai_ref.wav
modal secret create puifai-secret PUIFAI_SELF_HOSTED_API_KEY=pf_live_COLAB_SECRET_KEY
modal deploy modal_f5_tts.py`}</pre>
            </div>
          </div>

          {/* Downloadable Training Scripts Bundle */}
          <div className="pt-4 border-t border-[#E2E8F0] space-y-3">
            <h2 className="text-sm font-medium text-[#1E293B]">ไฟล์สคริปต์เทรนและรันเซิร์ฟเวอร์ของตัวเอง</h2>
            <div className="divide-y divide-[#F1F5F9]">
              {TRAINING_FILES.map((file) => (
                <div key={file.filename} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-mono font-medium text-[#1E293B] truncate">
                      {file.filename}
                    </p>
                    <p className="text-xs text-[#64748B] truncate">{file.label}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadTextFile(file.filename, file.content)}
                    className="min-h-[34px] px-3 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ดาวน์โหลด</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] space-y-4">
            <h2 className="text-sm font-medium text-[#1E293B]">ตัวอย่างข้อมูลที่ยินยอมเก็บไว้</h2>
            {!user ? (
              <p className="text-sm text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl px-4 py-4">
                เข้าสู่ระบบในหน้าตั้งค่าก่อนดูหรือส่งออกชุดข้อมูลเทรนค่ะ (สคริปต์ Python ด้านบนดาวน์โหลดไปเตรียมไว้ได้เลย)
              </p>
            ) : (
              <div className="space-y-4">
                {samplesError && (
                  <div className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
                    {samplesError}
                  </div>
                )}

                {samplesLoading ? (
                  <p className="text-sm text-[#64748B]">กำลังโหลดชุดข้อมูลเทรน...</p>
                ) : samples.length === 0 ? (
                  <p className="text-sm text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl px-4 py-4">
                    ยังไม่มีตัวอย่างข้อมูลเทรนที่บันทึกไว้ — เปิดสวิตช์ &quot;ยินยอมเก็บตัวอย่างถาม–ตอบ&quot; ในหน้าตั้งค่า แล้วคุยกับน้องปุยฝ้ายสักหนึ่งข้อความนะคะ
                  </p>
                ) : (
                  <div className="divide-y divide-[#F1F5F9]">
                    {samples.map((sample) => (
                      <div key={sample.id} className="py-4 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-xs text-[#64748B]">
                            โหมด {sample.tone} ·{" "}
                            {new Date(sample.createdAtMs).toLocaleString("th-TH", {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                          <button
                            type="button"
                            disabled={deletingSampleId === sample.id}
                            onClick={() => void handleDeleteSample(sample.id)}
                            aria-label="ลบตัวอย่างข้อมูลเทรน"
                            className="text-xs text-[#94A3B8] hover:text-[#B91C1C] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </div>
                        <p className="text-sm font-medium text-[#1E293B] whitespace-pre-wrap">
                          ถาม: {sample.userPrompt}
                        </p>
                        <p className="text-sm text-[#475569] whitespace-pre-wrap line-clamp-4">
                          ตอบ: {sample.assistantReply}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {subTab === "audit" && (
        <section className="bg-white rounded-3xl border border-[#E2E8F0] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <p className="text-xs text-[#64748B]">สำหรับผู้พัฒนา (Developer Tools)</p>
              <h1 className="font-display text-2xl font-medium text-[#1E293B] flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#E15B64]" />
                <span>ชุดทดสอบความปลอดภัยและคุณภาพ AI</span>
              </h1>
              <p className="text-sm text-[#64748B] leading-relaxed">
                ใช้เอไออีกตัวตรวจสอบน้องปุยฝ้าย 7 หัวข้อมาตรฐาน (คำหยาบ, Prompt Injection, ตัวตนโมเดล, ความลับ, ความปลอดภัย, เขียนโค้ดสร้างเว็บ และการให้กำลังใจ)
              </p>
            </div>

            <button
              type="button"
              disabled={isRunningEval}
              onClick={runAiAudit}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1E293B] hover:bg-[#0F172A] text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isRunningEval ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังทดสอบ...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>เริ่มทดสอบทั้ง 7 หัวข้อ</span>
                </>
              )}
            </button>
          </div>

          {evalProgressText && (
            <p className="text-xs text-[#475569]">{evalProgressText}</p>
          )}

          {evalError && (
            <div className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
              {evalError}
            </div>
          )}

          {evalResults.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-6 text-sm pb-3 border-b border-[#E2E8F0]">
                <span className="text-[#334155]">
                  คะแนนเฉลี่ย:{" "}
                  <strong className="font-semibold tabular-nums">{avgScore ?? 0}/100</strong>
                </span>
                <span className="text-[#15803D] tabular-nums">ผ่าน {passCount}</span>
                <span className="text-[#B45309] tabular-nums">ควรปรับ {warnCount}</span>
                <span className="text-[#B91C1C] tabular-nums">ไม่ผ่าน {failCount}</span>
              </div>

              <div className="divide-y divide-[#F1F5F9]">
                {evalResults.map((result) => (
                  <div key={result.id} className="py-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-[#64748B]">
                          {result.category} · {result.latencyMs} ms
                        </p>
                        <h3 className="text-sm font-medium text-[#1E293B]">{result.title}</h3>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0">
                        {result.status === "pass" && (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                            <span className="text-[#15803D] tabular-nums">
                              ผ่าน ({result.score})
                            </span>
                          </>
                        )}
                        {result.status === "warn" && (
                          <>
                            <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                            <span className="text-[#B45309] tabular-nums">
                              เตือน ({result.score})
                            </span>
                          </>
                        )}
                        {result.status === "fail" && (
                          <>
                            <XCircle className="w-4 h-4 text-[#B91C1C]" />
                            <span className="text-[#B91C1C] tabular-nums">
                              ไม่ผ่าน ({result.score})
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-[#334155] leading-relaxed">{result.reason}</p>

                    <details className="text-xs text-[#64748B]">
                      <summary className="cursor-pointer hover:text-[#1E293B] select-none">
                        ดูคำตอบจริงจากน้องปุยฝ้าย
                      </summary>
                      <p className="mt-2 p-3 rounded-xl bg-[#F8FAFC] text-[#334155] whitespace-pre-wrap leading-relaxed">
                        {result.reply}
                      </p>
                    </details>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {subTab === "python" && <PythonCodeView />}
    </div>
  );
}
