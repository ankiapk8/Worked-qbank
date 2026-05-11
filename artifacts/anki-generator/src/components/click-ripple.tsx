import { useEffect } from "react";

const COLORS = [
  "hsl(150 60% 55%)",
  "hsl(140 70% 50%)",
  "hsl(160 55% 50%)",
  "hsl(95 65% 50%)",
];

function isInteractive(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !!target.closest(
    'button, a, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="switch"], input[type="button"], input[type="submit"], input[type="checkbox"], input[type="radio"], label, summary, [data-ripple]'
  );
}

let _counter = 0;

/**
 * Pure-DOM ripple — no React state, no Framer Motion.
 * Each tap creates a <span> directly in the container and removes it after
 * the CSS animation finishes. Zero React re-renders per tap.
 */
export function ClickRipple() {
  useEffect(() => {
    const container = document.getElementById("_click-ripple");
    if (!container) return;

    const handler = (e: PointerEvent) => {
      if (!isInteractive(e.target)) return;

      const color = COLORS[++_counter % COLORS.length];
      const size = 110 + Math.random() * 50;

      const el = document.createElement("span");
      el.style.cssText = [
        "position:absolute",
        `left:${e.clientX - size / 2}px`,
        `top:${e.clientY - size / 2}px`,
        `width:${size}px`,
        `height:${size}px`,
        "border-radius:9999px",
        `background:radial-gradient(circle,${color}55 0%,${color}22 45%,transparent 70%)`,
        "mix-blend-mode:multiply",
        "animation:_ripple-pop 0.65s cubic-bezier(0.22,1,0.36,1) forwards",
        "pointer-events:none",
      ].join(";");

      container.appendChild(el);
      setTimeout(() => el.remove(), 700);
    };

    document.addEventListener("pointerdown", handler, { passive: true });
    return () => document.removeEventListener("pointerdown", handler);
  }, []);

  return (
    <div
      id="_click-ripple"
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[9998] overflow-hidden"
    />
  );
}
