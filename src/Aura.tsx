import { useEffect, useRef } from "react";
import { player } from "./audio";
import { rng, voiceColors, hash } from "./lib";

const RM = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function fit(cv: HTMLCanvasElement, scale = 1) {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1) * scale;
  const w = Math.max(1, Math.round(r.width * dpr));
  const h = Math.max(1, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  return { w, h, dpr };
}

/**
 * The living backdrop of every voice: soft colour fields in the speaker's duotone that
 * breathe with the sound, plus a ring drawn from the live waveform.
 */
export function Aura({
  seed,
  active,
  level,
  ring = true,
  still = false,
  className,
}: {
  seed: string;
  active?: boolean;
  level?: () => number;
  ring?: boolean;
  still?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const [h1, h2] = voiceColors(seed);
    const r = rng(seed);
    const blobs = Array.from({ length: 5 }, (_, i) => ({
      x: r(), y: r(), s: 0.35 + r() * 0.45, sp: 0.05 + r() * 0.12, ph: r() * 6.28, h: i % 2 ? h2 : h1,
    }));
    const sym = 3 + (hash(seed) % 5);
    let raf = 0;
    let smooth = 0;
    const t0 = performance.now() - r() * 20000;
    const draw = () => {
      const { w, h, dpr } = fit(cv, still ? 0.6 : 0.5);
      const ctx = cv.getContext("2d")!;
      const t = (performance.now() - t0) / 1000;
      const lv = active ? (level ? level() : player.level()) : 0;
      smooth += (lv - smooth) * 0.18;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = `hsl(${h1} 45% 6%)`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (const b of blobs) {
        const x = (b.x + Math.sin(t * b.sp + b.ph) * 0.18) * w;
        const y = (b.y + Math.cos(t * b.sp * 0.8 + b.ph) * 0.15) * h;
        const rad = Math.max(w, h) * b.s * (1 + smooth * 0.45);
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, `hsl(${b.h} 90% ${42 + smooth * 18}% / ${0.42 + smooth * 0.25})`);
        g.addColorStop(1, `hsl(${b.h} 90% 30% / 0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      if (ring) {
        const cx = w / 2, cy = h * 0.42, R = Math.min(w, h) * 0.24;
        const wave = active ? player.waveform() : null;
        const N = 120;
        ctx.globalCompositeOperation = "lighter";
        for (let pass = 0; pass < 2; pass++) {
          ctx.beginPath();
          for (let i = 0; i <= N; i++) {
            const a = (i / N) * Math.PI * 2;
            let v = 0;
            if (wave) v = (wave[Math.floor((i % N) / N * wave.length)] - 128) / 128;
            else v = Math.sin(a * sym + t * (0.6 + pass * 0.3)) * 0.06 + Math.sin(a * 2 - t) * 0.03;
            const rr = R * (1 + smooth * 0.35) + v * R * (0.55 + pass * 0.2);
            const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.strokeStyle = pass ? `hsl(${h2} 100% 75% / ${0.18 + smooth * 0.5})` : `hsl(${h1} 100% 80% / ${0.12 + smooth * 0.4})`;
          ctx.lineWidth = (pass ? 1.5 : 3) * dpr * 0.5;
          ctx.stroke();
        }
      }
      // grain
      ctx.globalCompositeOperation = "source-over";
      if (!still) {
        ctx.fillStyle = "rgba(255,255,255,0.025)";
        for (let i = 0; i < 60; i++) ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1);
      }
      if (!still && !RM) raf = requestAnimationFrame(draw);
    };
    draw();
    const ro = new ResizeObserver(() => still && draw());
    ro.observe(cv);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [seed, active, still, ring, level]);
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

/** Round voice avatar: the photo if there is one, otherwise a tiny still aura with an initial. */
export function Avatar({ id, url, name, size = 40, ring }: { id: string; url?: string | null; name?: string; size?: number; ring?: boolean }) {
  const [h1, h2] = voiceColors(id);
  const style = {
    width: size,
    height: size,
    background: `conic-gradient(from ${hash(id) % 360}deg, hsl(${h1} 90% 55%), hsl(${h2} 90% 55%), hsl(${h1} 90% 55%))`,
  };
  return (
    <span className={"av" + (ring ? " av-ring" : "")} style={style}>
      {url ? (
        <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <b style={{ fontSize: size * 0.42 }}>{(name || "?").trim().charAt(0)}</b>
      )}
    </span>
  );
}

/** Static waveform bars from a seed (used where we don't have the audio peaks). */
export function SeedBars({ seed, n = 28, progress = 0 }: { seed: string; n?: number; progress?: number }) {
  const r = rng("bars" + seed);
  return (
    <span className="seedbars" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} style={{ height: `${18 + r() * 82}%` }} className={i / n < progress ? "on" : ""} />
      ))}
    </span>
  );
}
