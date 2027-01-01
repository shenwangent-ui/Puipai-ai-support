import { useState } from "react";
import { Check, Code2, Copy, Download, Eye, Maximize2, X } from "lucide-react";

type Block =
  | { type: "text"; content: string }
  | { type: "code"; language: string; content: string };

function parseMessageBlocks(raw: string): Block[] {
  const blocks: Block[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      const textPart = raw.slice(lastIndex, match.index).trim();
      if (textPart) {
        blocks.push({ type: "text", content: textPart });
      }
    }
    blocks.push({
      type: "code",
      language: (match[1] || "text").toLowerCase(),
      content: match[2].replace(/\s+$/, ""),
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < raw.length) {
    const tail = raw.slice(lastIndex).trim();
    if (tail) {
      blocks.push({ type: "text", content: tail });
    }
  }

  if (blocks.length === 0) {
    blocks.push({ type: "text", content: raw });
  }
  return blocks;
}

function isRunnableHtml(language: string, code: string): boolean {
  const lang = language.toLowerCase();
  if (lang === "html" || lang === "htm") return true;
  const trimmed = code.trim().toLowerCase();
  return trimmed.startsWith("<!doctype html") || trimmed.startsWith("<html");
}

function getExtension(language: string): string {
  const map: Record<string, string> = {
    html: "html",
    htm: "html",
    python: "py",
    py: "py",
    javascript: "js",
    js: "js",
    typescript: "ts",
    ts: "ts",
    tsx: "tsx",
    jsx: "jsx",
    css: "css",
    json: "json",
    sql: "sql",
    bash: "sh",
    sh: "sh",
  };
  return map[language] || "txt";
}

function CodeBlockCard({ language, code }: { language: string; code: string }) {
  const runnable = isRunnableHtml(language, code);
  const [viewMode, setViewMode] = useState<"preview" | "code">(runnable ? "preview" : "code");
  const [copied, setCopied] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownload = () => {
    const ext = getExtension(language);
    const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `puifai-${Date.now()}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-2.5 rounded-2xl border border-[#CBD5E1] overflow-hidden bg-white">
      <div className="px-3.5 py-2 bg-[#F1F5F9] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-xs font-medium text-[#334155] uppercase">
            {runnable ? "HTML Web App" : language || "code"}
          </span>

          {runnable && (
            <div className="flex items-center gap-0.5 p-0.5 bg-white rounded-lg border border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setViewMode("preview")}
                className={`px-2.5 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                  viewMode === "preview"
                    ? "bg-[#E15B64] text-white"
                    : "text-[#64748B] hover:text-[#1E293B]"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>รันหน้าเว็บสด</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("code")}
                className={`px-2.5 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                  viewMode === "code"
                    ? "bg-[#1E293B] text-white"
                    : "text-[#64748B] hover:text-[#1E293B]"
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>ดูโค้ด</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {runnable && (
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              aria-label="ขยายหน้าเว็บเต็มจอ"
              className="min-h-[30px] px-2.5 rounded-lg text-xs font-medium text-[#475569] hover:text-[#1E293B] hover:bg-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">เต็มจอ</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[30px] px-2.5 rounded-lg text-xs font-medium text-[#475569] hover:text-[#1E293B] hover:bg-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
          >
            {copied ? (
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
          <button
            type="button"
            onClick={handleDownload}
            aria-label="ดาวน์โหลดโค้ด"
            className="min-h-[30px] px-2.5 rounded-lg text-xs font-medium text-[#475569] hover:text-[#1E293B] hover:bg-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">โหลด</span>
          </button>
        </div>
      </div>

      {viewMode === "preview" && runnable ? (
        <div className="bg-white">
          <iframe
            title="ตัวอย่างหน้าเว็บที่น้องปุยฝ้ายสร้าง"
            srcDoc={code}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            className="w-full h-[360px] border-0 bg-white block"
          />
        </div>
      ) : (
        <pre className="p-4 bg-[#0F172A] text-[#E2E8F0] font-mono text-[13px] leading-relaxed overflow-x-auto whitespace-pre">
          <code>{code}</code>
        </pre>
      )}

      {fullscreen && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/70 backdrop-blur-sm p-4 sm:p-8 flex items-center justify-center">
          <div className="bg-white rounded-3xl w-full max-w-5xl h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between gap-4">
              <span className="font-display text-base font-medium text-[#1E293B]">
                ตัวอย่างหน้าเว็บสดจากน้องปุยฝ้าย
              </span>
              <button
                type="button"
                onClick={() => setFullscreen(false)}
                className="min-h-[36px] px-3 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>ปิด</span>
              </button>
            </div>
            <iframe
              title="ตัวอย่างหน้าเว็บเต็มจอ"
              srcDoc={code}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              className="flex-1 w-full border-0 bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function RichMessage({ content }: { content: string }) {
  const blocks = parseMessageBlocks(content);

  return (
    <div className="space-y-2">
      {blocks.map((block, index) => {
        if (block.type === "code") {
          return <CodeBlockCard key={index} language={block.language} code={block.content} />;
        }
        return (
          <p key={index} className="text-[15px] leading-relaxed text-[#1E293B] whitespace-pre-wrap">
            {block.content}
          </p>
        );
      })}
    </div>
  );
}
