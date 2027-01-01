import { useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { MODEL_CODE_NAME, MODEL_DISPLAY_NAME } from "../data/companion";
import { PYTHON_SOURCE_FILES } from "../data/pythonFiles";

export function PythonCodeView() {
  const [selectedId, setSelectedId] = useState(PYTHON_SOURCE_FILES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeFile =
    PYTHON_SOURCE_FILES.find((file) => file.id === selectedId) || PYTHON_SOURCE_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.code);
      setCopiedId(activeFile.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === activeFile.id ? null : prev)), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownload = () => {
    const blob = new Blob([activeFile.code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = activeFile.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-white rounded-3xl border border-[#E2E8F0] min-h-[600px] lg:h-[calc(100vh-8rem)] flex flex-col overflow-hidden">
      <div className="px-6 py-5 border-b border-[#E2E8F0] space-y-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-medium text-[#1E293B]">
            ซอร์สโค้ดภาษา Python ({MODEL_CODE_NAME})
          </h1>
          <p className="text-sm text-[#64748B] leading-relaxed">
            หน้าเว็บตัวอย่างนี้ทำงานแบบเรียลไทม์เพื่อให้คุยแชทและเสียงกับ{MODEL_DISPLAY_NAME}ได้ทันที ส่วนโค้ดด้านล่างคือฉบับภาษา Python เต็มรูปแบบที่นำไปรันเป็น API Server หรือคุยผ่านไมค์บนเทอร์มินัลได้เลย
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl overflow-x-auto max-w-full">
            {PYTHON_SOURCE_FILES.map((file) => {
              const active = file.id === activeFile.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setSelectedId(file.id)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E15B64]/40 ${
                    active
                      ? "bg-white text-[#1E293B] shadow-sm"
                      : "text-[#64748B] hover:text-[#1E293B]"
                  }`}
                >
                  {file.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedId === activeFile.id ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#15803D]" />
                  <span className="text-[#15803D]">คัดลอกแล้ว</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>คัดลอกโค้ด</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#E15B64] hover:bg-[#CC4851] text-white text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ดาวน์โหลด {activeFile.filename}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="px-6 py-2.5 bg-[#0F172A] border-b border-[#1E293B] flex items-center justify-between gap-4 text-xs text-[#94A3B8]">
        <span className="font-mono truncate">{activeFile.filename}</span>
        <span className="hidden sm:inline truncate">{activeFile.description}</span>
      </div>

      <div className="flex-1 overflow-auto bg-[#0F172A] p-5 sm:p-6">
        <pre className="font-mono text-[13px] leading-relaxed text-[#E2E8F0] whitespace-pre">
          <code>{activeFile.code}</code>
        </pre>
      </div>
    </section>
  );
}
