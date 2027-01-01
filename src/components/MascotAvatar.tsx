import { useState } from "react";
import { Cloud } from "lucide-react";
import { MASCOT_IMAGES, MODEL_DISPLAY_NAME } from "../data/companion";
import type { MascotMood } from "../types";

interface MascotAvatarProps {
  mood: MascotMood;
  sizeClass?: string;
  roundedClass?: string;
  animate?: boolean;
}

export function MascotAvatar({
  mood,
  sizeClass = "w-full aspect-square",
  roundedClass = "rounded-3xl",
  animate = true,
}: MascotAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = MASCOT_IMAGES[mood];

  const animationClass = !animate
    ? ""
    : mood === "speaking"
      ? "animate-puifai-speak"
      : mood === "thinking"
        ? "animate-puifai-think"
        : "animate-puifai-float";

  if (failedSrc === src) {
    return (
      <div
        className={`${sizeClass} ${roundedClass} bg-[#EFF4FA] flex flex-col items-center justify-center gap-2 text-[#475569]`}
        role="img"
        aria-label={MODEL_DISPLAY_NAME}
      >
        <Cloud className="w-10 h-10 text-[#60A5FA]" strokeWidth={1.75} />
        <span className="font-display text-sm font-medium">{MODEL_DISPLAY_NAME}</span>
      </div>
    );
  }

  return (
    <div className={`${sizeClass} ${roundedClass} overflow-hidden bg-[#EFF4FA] shrink-0`}>
      <img
        src={src}
        alt={`${MODEL_DISPLAY_NAME} (${mood})`}
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(src)}
        className={`w-full h-full object-cover transition-transform duration-200 ${animationClass}`}
      />
    </div>
  );
}
