import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { DM_BUCKET, supabase } from "./supabase";
import { LENSES, Recorder, decode, peaks, player, renderLens, toWav, type Lens, OUT_SAMPLE_RATE } from "./audio";
import { useApp } from "./store";
import { cx, fmtDur, parseTags, voiceColors, type Post } from "./lib";
import { I } from "./icons";

export type RecTarget =
  | { kind: "post" }
  | { kind: "moment" }
  | { kind: "reply"; post: Post }
  | { kind: "dm"; conversationId: string };

type Phase = "ready" | "rec" | "decoding" | "review" | "sending";

export function RecorderScreen({ target: initial, onClose, onSent }: { target: RecTarget; onClose: () => void; onSent?: () => void }) {
  const app = useApp();
  const [target, setTarget] = useState<RecTarget>(initial);
  const [phase, setPhase] = useState<Phase>("ready");
  const [err, setErr] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const rec = useRef<Recorder | null>(null);
  const buf = useRef<AudioBuffer | null>(null);
  const [lens, setLens] = useState<Lens>("none");
  const [rendered, setRendered] = useState<{ lens: Lens; data: Float32Array; url: string; bars: number[] } | null>(null);
  const [rendering, setRendering] = useState(false);
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const speech = useRef<any>(null);
  const finalText = useRef("");
  const pressAt = useRef(0);
  const [pv, setPv] = useState(0);
  const prevEl = useRef<HTMLAudioElement | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const seed = app.user?.id ?? "me";
  const [h1, h2] = voiceColors(seed);
  const max = target.kind === "dm" ? 60 : 30;
  const isPostish = target.kind === "post" || target.kind === "moment";

  // live orb
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    let raf = 0, sm = 0;
    const draw = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const ctx = c.getContext("2d")!;
      const t = performance.now() / 1000;
      const lv = phase === "rec" && rec.current ? rec.current.level() : previewing ? 0.35 + 0.3 * Math.abs(Math.sin(t * 8)) : 0;
      sm += (lv - sm) * 0.2;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.26;
      ctx.globalCompositeOperation = "lighter";
      for (let k = 0; k < 4; k++) {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (1.7 + k * 0.35 + sm * 1.4));
        g.addColorStop(0, `hsl(${k % 2 ? h2 : h1} 95% 60% / ${0.22 + sm * 0.3})`);
        g.addColorStop(1, `hsl(${h1} 95% 50% / 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx + Math.sin(t * 0.7 + k) * R * 0.15, cy + Math.cos(t * 0.6 + k * 2) * R * 0.15, R * (1.7 + k * 0.35 + sm * 1.4), 0, 7);
        ctx.fill();
      }
      const wave = phase === "rec" ? rec.current?.waveform() : null;
      for (let pass = 0; pass < 3; pass++) {
        ctx.beginPath();
        const N = 160;
        for (let i = 0; i <= N; i++) {
          const a = (i / N) * Math.PI * 2;
          const v = wave ? (wave[Math.floor((i % N) / N * wave.length)] - 128) / 128 : Math.sin(a * 5 + t * (1 + pass * 0.4)) * 0.04;
          const rr = R * (1 + sm * 0.5 + pass * 0.08) + v * R * (1.2 - pass * 0.25);
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.strokeStyle = `hsl(${pass === 1 ? h2 : h1} 100% ${75 - pass * 8}% / ${0.75 - pass * 0.2})`;
        ctx.lineWidth = (3 - pass) * dpr;
        ctx.stroke();
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [phase, previewing, h1, h2]);

  useEffect(() => {
    if (phase !== "rec") return;
    const iv = setInterval(() => {
      const e = rec.current?.elapsed ?? 0;
      setElapsed(e);
      if (e >= max) stop();
    }, 80);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, max]);

  useEffect(
    () => () => {
      rec.current?.cancel();
      rec.current = null;
      try { speech.current?.stop(); } catch {}
      speech.current = null;
      prevEl.current?.pause();
    },
    [],
  );

  const start = async () => {
    setErr(null);
    player.pause();
    const r = new Recorder();
    try {
      await r.start();
      rec.current = r;
      setElapsed(0);
      setPhase("rec");
      navigator.vibrate?.(12);
      startCaptions();
    } catch {
      setErr("אין גישה למיקרופון. אשרו גישה בהגדרות הדפדפן ונסו שוב.");
    }
  };

  /* Live captions: the browser's own speech recognition runs beside the recorder.
     Where it is missing (or refuses), the review screen simply lets people type. */
  const startCaptions = () => {
    finalText.current = "";
    setTranscript("");
    setInterim("");
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    try {
      const s = new SR();
      s.lang = "he-IL";
      s.continuous = true;
      s.interimResults = true;
      s.onresult = (e: any) => {
        let fin = "", mid = "";
        for (let i = 0; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) fin += t + " ";
          else mid += t;
        }
        finalText.current = fin;
        setTranscript(fin.trim());
        setInterim(mid);
      };
      s.onerror = () => {};
      s.onend = () => {
        // mobile browsers stop after a pause; keep listening while we record
        if (speech.current === s && rec.current) try { s.start(); } catch {}
      };
      s.start();
      speech.current = s;
    } catch {
      speech.current = null;
    }
  };
  const stopCaptions = () => {
    const s = speech.current;
    speech.current = null;
    try { s?.stop(); } catch {}
    setTimeout(() => {
      setInterim((mid) => {
        if (mid) setTranscript((t) => (t + " " + mid).trim());
        return "";
      });
    }, 600);
  };

  const stop = async () => {
    const r = rec.current;
    if (!r) return;
    stopCaptions();
    const secs = r.elapsed;
    setPhase("decoding");
    const blob = await r.stop();
    rec.current = null;
    if (!blob || secs < 0.8) {
      setPhase("ready");
      setErr("קצר מדי. החזיקו לפחות שנייה.");
      return;
    }
    try {
      buf.current = await decode(blob);
      setPhase("review");
      await applyLens("none");
    } catch {
      setPhase("ready");
      setErr("לא הצלחנו לעבד את ההקלטה. נסו שוב.");
    }
  };

  const applyLens = async (l: Lens) => {
    if (!buf.current) return;
    setLens(l);
    stopPreview();
    setRendering(true);
    try {
      const b = buf.current;
      const end = Math.min(b.duration, max);
      const data = await renderLens(b, l, 0, end);
      const url = URL.createObjectURL(toWav(data));
      setRendered((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { lens: l, data, url, bars: peaks(data, 48) };
      });
    } finally {
      setRendering(false);
    }
  };

  const stopPreview = () => {
    prevEl.current?.pause();
    setPreviewing(false);
  };
  const preview = () => {
    if (!rendered) return;
    if (previewing) return stopPreview();
    const a = prevEl.current ?? (prevEl.current = new Audio());
    a.src = rendered.url;
    a.currentTime = 0;
    a.ontimeupdate = () => setPv(a.duration ? a.currentTime / a.duration : 0);
    a.onended = () => {
      setPreviewing(false);
      setPv(0);
    };
    a.play().then(() => setPreviewing(true)).catch(() => {});
  };

  const send = async () => {
    if (!rendered || !app.user) return;
    if (target.kind === "post" && !title.trim()) {
      setErr("תנו לקול כותרת קצרה, כדי שיהיה קל למצוא אותו.");
      return;
    }
    stopPreview();
    setPhase("sending");
    setErr(null);
    const uid = app.user.id;
    const dur = Math.max(1, Math.round(rendered.data.length / OUT_SAMPLE_RATE));
    try {
      let audio_url: string;
      if (target.kind === "dm") {
        // Voice messages are private: they go to the private "dm" bucket, and the
        // message keeps only the file's path. The chat plays it through a signed link.
        const path = `${target.conversationId}/${crypto.randomUUID()}.wav`;
        const up = await supabase.storage.from(DM_BUCKET).upload(path, toWav(rendered.data), { contentType: "audio/wav" });
        if (up.error) throw up.error;
        audio_url = path;
      } else {
        const folder = target.kind === "reply" ? "replies" : "posts";
        const path = `${uid}/${folder}/${Date.now()}.wav`;
        const up = await supabase.storage.from("voices").upload(path, toWav(rendered.data), { contentType: "audio/wav" });
        if (up.error) throw up.error;
        audio_url = supabase.storage.from("voices").getPublicUrl(path).data.publicUrl;
      }

      if (target.kind === "post" || target.kind === "moment") {
        const { data, error } = await supabase
          .from("voice_posts")
          .insert({ user_id: uid, kind: target.kind, audio_url, duration: dur, title: title.trim() || null, tags: parseTags(tags), transcript: transcript.trim() || null })
          .select("id")
          .single();
        if (error) throw error;
        toast.success(target.kind === "moment" ? "הרגע שלכם באוויר ל-24 שעות" : "הקול שלכם באוויר");
      } else if (target.kind === "reply") {
        const { data, error } = await supabase
          .from("voice_replies")
          .insert({ post_id: target.post.id, user_id: uid, audio_url, duration: dur, transcript: transcript.trim() || null })
          .select("id")
          .single();
        if (error) throw error;
        toast.success("התגובה נשלחה");
      } else {
        const { error } = await supabase
          .from("messages")
          .insert({ conversation_id: target.conversationId, sender_id: uid, type: "voice", audio_url, duration: dur });
        if (error) throw error;
      }
      app.bump();
      onSent?.();
      onClose();
    } catch (e) {
      console.error(e);
      setPhase("review");
      setErr("השליחה נכשלה. בדקו את החיבור ונסו שוב.");
    }
  };

  const frac = Math.min(1, elapsed / max);
  const C = 2 * Math.PI * 46;
  const heading =
    target.kind === "reply" ? "תגובה בקול" : target.kind === "dm" ? "הודעה קולית" : target.kind === "moment" ? "רגע · נעלם אחרי 24 שעות" : "קול חדש";

  return (
    <div className="rec" style={{ ["--h1" as any]: h1, ["--h2" as any]: h2 }}>
      <header className="rec-top">
        <button className="iconbtn" onClick={onClose} aria-label="סגירה">{I.close}</button>
        {isPostish && phase !== "review" && phase !== "sending" ? (
          <div className="modes small" role="tablist">
            <button role="tab" aria-selected={target.kind === "post"} onClick={() => setTarget({ kind: "post" })}>קול</button>
            <button role="tab" aria-selected={target.kind === "moment"} onClick={() => setTarget({ kind: "moment" })}>רגע 24ש׳</button>
          </div>
        ) : (
          <b className="rec-h">{heading}</b>
        )}
        <span style={{ width: 40 }} />
      </header>

      {target.kind === "reply" && (
        <p className="rec-ctx">עונים ל: <b>{target.post.title || "קול"}</b></p>
      )}

      <div className="rec-stage">
        <canvas ref={cv} className="rec-orb" aria-hidden="true" />
        {phase === "rec" && (transcript || interim) && (
          <p className="livecap" aria-live="polite">
            {transcript.split(" ").slice(-14).join(" ")} <span>{interim}</span>
          </p>
        )}
      </div>

      {(phase === "ready" || phase === "rec" || phase === "decoding") && (
        <div className="rec-ctl">
          <div className="rec-time">
            {phase === "rec" ? (
              <>
                <b>{fmtDur(elapsed)}</b>
                <span>/ {fmtDur(max)}</span>
              </>
            ) : (
              <span>{phase === "decoding" ? "מעבדים…" : `החזיקו ודברו, או הקישו פעם אחת. עד ${max} שניות.`}</span>
            )}
          </div>
          <button
            className={cx("recbtn", phase === "rec" && "on")}
            onPointerDown={(e) => {
              e.preventDefault();
              if (phase === "ready") { pressAt.current = performance.now(); start(); }
            }}
            onPointerUp={() => {
              // held for a while → releasing ends the take; a quick tap keeps recording until the next tap
              if (phase === "rec" && pressAt.current && performance.now() - pressAt.current > 600) stop();
              else if (phase === "rec" && !pressAt.current) stop();
              pressAt.current = 0;
            }}
            onKeyDown={(e) => {
              if (e.key === " " || e.key === "Enter") { e.preventDefault(); phase === "rec" ? stop() : phase === "ready" && start(); }
            }}
            disabled={phase === "decoding"}
            aria-label={phase === "rec" ? "סיום הקלטה" : "התחלת הקלטה"}
          >
            <svg viewBox="0 0 100 100" className="recring" aria-hidden="true">
              <circle cx="50" cy="50" r="46" />
              <circle cx="50" cy="50" r="46" className="prog" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - frac) }} />
            </svg>
            <span className="core">{phase === "rec" ? I.stop : I.mic}</span>
          </button>
          {err && <p className="err">{err}</p>}
        </div>
      )}

      {(phase === "review" || phase === "sending") && rendered && (
        <div className="review">
          <button className={cx("pv", previewing && "on")} onClick={preview} aria-label={previewing ? "עצירה" : "האזנה"}>
            <span className="pv-btn">{previewing ? I.pause : I.play}</span>
            <span className="pv-bars">
              {rendered.bars.map((b, i) => (
                <i key={i} style={{ height: `${10 + b * 90}%` }} className={i / rendered.bars.length < pv ? "on" : ""} />
              ))}
            </span>
            <span className="pv-t">{fmtDur(rendered.data.length / OUT_SAMPLE_RATE)}</span>
          </button>

          <div className="lenses" role="radiogroup" aria-label="פילטר קולי">
            {LENSES.map((l) => (
              <button key={l.id} role="radio" aria-checked={lens === l.id} className={cx("lens", lens === l.id && "on")} onClick={() => applyLens(l.id)} disabled={rendering || phase === "sending"}>
                <span className={`lens-dot lens-${l.id}`} />
                <b>{l.name}</b>
                <small>{l.hint}</small>
              </button>
            ))}
          </div>

          <label className="fld">
            <span>כתוביות {transcript ? "(זיהינו אוטומטית, אפשר לתקן)" : "(אופציונלי)"}</span>
            <textarea value={transcript} onChange={(e) => setTranscript(e.target.value)} rows={2} maxLength={1500} placeholder="מה אמרתם? הטקסט יופיע בגדול בזמן ההשמעה" />
          </label>
          {isPostish && (
            <div className="fields">
              {target.kind === "post" && (
                <label className="fld">
                  <span>כותרת</span>
                  <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="על מה הקול?" />
                </label>
              )}
              <label className="fld">
                <span>תגיות</span>
                <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="מוזיקה, בוקר, תל אביב" />
              </label>
            </div>
          )}
          {err && <p className="err">{err}</p>}
          <div className="review-actions">
            <button className="btn ghost" onClick={() => { stopPreview(); setRendered(null); buf.current = null; setPhase("ready"); }} disabled={phase === "sending"}>
              {I.redo} מחדש
            </button>
            <button className="btn hot grow" onClick={send} disabled={phase === "sending" || rendering}>
              {phase === "sending" ? <span className="loader sm" /> : I.send}
              {phase === "sending" ? "שולחים…" : target.kind === "post" ? "פרסום" : target.kind === "moment" ? "שיתוף הרגע" : "שליחה"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
