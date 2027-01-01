import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = "เกิดข้อผิดพลาดที่ไม่คาดคิด กรุณารีเฟรชหน้าเว็บเพื่อใช้งานต่อ";
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
      };
      if (parsed.operationType && parsed.error) {
        if (parsed.error.includes("Quota exceeded")) {
          readable = "โควตาฐานข้อมูลวันนี้เต็มแล้ว ระบบจะรีเซ็ตใหม่ในวันถัดไปค่ะ";
        } else if (parsed.error.includes("Missing or insufficient permissions")) {
          readable = "ไม่มีสิทธิ์เข้าถึงข้อมูลส่วนนี้ กรุณาเข้าสู่ระบบใหม่อีกครั้งค่ะ";
        } else {
          readable = `ไม่สามารถซิงก์ข้อมูลได้ (${parsed.operationType})`;
        }
      }
    } catch {
      if (error.message) {
        readable = error.message;
      }
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("App ErrorBoundary caught:", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F4F7FB] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl border border-[#E2E8F0] p-8 space-y-4 text-center">
            <h1 className="font-display text-xl font-medium text-[#1E293B]">
              ระบบสะดุดชั่วคราว
            </h1>
            <p className="text-sm text-[#64748B] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[42px] px-5 rounded-xl bg-[#E15B64] hover:bg-[#CC4851] text-white text-sm font-medium cursor-pointer transition-colors"
            >
              โหลดหน้าเว็บใหม่
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
