import { useEffect, useRef, useState } from "react";
import type { VoicePresenceState } from "./voicePresence.js";

const size = 224;
const frameInterval = 80;
const motion: Partial<Record<VoicePresenceState, { period: number; drift: number }>> = {
  waiting: { period: 16_000, drift: 7 },
  listening: { period: 8_000, drift: 13 },
  transcribing: { period: 6_000, drift: 8 },
  thinking: { period: 12_000, drift: 11 },
  working: { period: 9_000, drift: 14 },
  speaking: { period: 4_800, drift: 12 },
};

let texture: HTMLCanvasElement | undefined;

function flowTexture() {
  if (texture) return texture;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * 1.5;
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;

  function wash(
    context: CanvasRenderingContext2D, x: number, y: number, width: number,
    height: number, angle: number, color: string,
  ) {
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.scale(width, height);
    const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "transparent");
    context.fillStyle = gradient;
    context.fillRect(-1, -1, 2, 2);
    context.restore();
  }

  wash(ctx, 124, 127, 105, 23, -.38, "#67f5ad9e");
  wash(ctx, 172, 196, 112, 38, -.4, "#0cd56fed");
  wash(ctx, 159, 211, 91, 20, -.52, "#3de7a597");
  wash(ctx, 221, 141, 85, 16, -.28, "#23bf8c9a");
  wash(ctx, 110, 230, 60, 11, -.45, "#fdbe9a5e");
  wash(ctx, 237, 133, 38, 4, -.26, "#fdbe9aa4");
  texture = canvas;
  return texture;
}

function canAnimate() {
  return !document.hidden && document.hasFocus() &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function VoiceOrb({ state, active }: { state: VoicePresenceState; active: boolean }) {
  const surface = useRef<HTMLCanvasElement>(null);
  const phase = useRef(0);
  const [visible, setVisible] = useState(canAnimate);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setVisible(canAnimate());
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    preference.addEventListener("change", update);
    update();
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      preference.removeEventListener("change", update);
    };
  }, []);

  const profile = motion[state];
  const animated = Boolean(active && visible && profile);

  useEffect(() => {
    if (!profile || !animated) return;
    const canvas = surface.current;
    const ctx = canvas?.getContext("2d");
    const bitmap = flowTexture();
    if (!canvas || !ctx || !bitmap) return;

    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(bitmap, 0, 0, size, size);

    const draw = () => {
      const x = Math.sin(phase.current) * profile.drift;
      const y = Math.cos(phase.current) * profile.drift * .45;
      canvas.style.transform = `translate(${x}px, ${y}px)`;
    };
    draw();
    const timer = window.setInterval(() => {
      phase.current = (phase.current + (frameInterval / profile.period) * Math.PI * 2) % (Math.PI * 2);
      draw();
    }, frameInterval);

    return () => window.clearInterval(timer);
  }, [profile, animated]);

  return (
    <div className="voice-orb" data-state={state} data-motion={animated} aria-hidden="true">
      <div className="voice-orb-core">
        <canvas ref={surface} width={size} height={size} />
      </div>
    </div>
  );
}
