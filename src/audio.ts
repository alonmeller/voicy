/* Voicy audio engine: one shared player for the whole app, a microphone recorder
   with a live level meter, and offline "voice lenses" that re-render a recording. */

type Listener = () => void;

const AC: typeof AudioContext | undefined =
  typeof window !== "undefined" ? window.AudioContext || (window as any).webkitAudioContext : undefined;

let ctx: AudioContext | null = null;
export function audioCtx() {
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/* ---------------- shared player ---------------- */

class Player {
  el: HTMLAudioElement | null = null;
  plain: HTMLAudioElement | null = null; // fallback element, not routed through Web Audio
  analyser: AnalyserNode | null = null;
  id: string | null = null;
  url: string | null = null;
  rate = 1;
  private usePlain = false;
  private listeners = new Set<Listener>();
  private endHandlers = new Set<(id: string) => void>();
  private data = new Uint8Array(256);
  private wave = new Uint8Array(256);

  private ensure() {
    if (this.el || typeof window === "undefined") return;
    const el = new Audio();
    el.crossOrigin = "anonymous";
    el.preload = "auto";
    (el as any).preservesPitch = true;
    const plain = new Audio();
    plain.preload = "auto";
    for (const a of [el, plain]) {
      a.addEventListener("play", () => this.emit());
      a.addEventListener("pause", () => this.emit());
      a.addEventListener("loadedmetadata", () => this.emit());
      a.addEventListener("ended", () => {
        const id = this.id;
        this.emit();
        if (id) this.endHandlers.forEach((f) => f(id));
      });
    }
    el.addEventListener("error", () => {
      // Most likely a CORS refusal: retry on the plain element without the visualiser.
      if (!this.usePlain && this.url) {
        this.usePlain = true;
        const t = el.currentTime;
        plain.src = this.url;
        plain.playbackRate = this.rate;
        plain.currentTime = t;
        plain.play().catch(() => {});
      }
    });
    this.el = el;
    this.plain = plain;
  }

  private graph() {
    if (this.analyser || !this.el) return;
    const c = audioCtx();
    if (!c) return;
    try {
      const src = c.createMediaElementSource(this.el);
      const an = c.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0.82;
      src.connect(an);
      an.connect(c.destination);
      this.analyser = an;
    } catch {
      this.usePlain = true;
    }
  }

  get media(): HTMLAudioElement | null {
    this.ensure();
    return this.usePlain ? this.plain : this.el;
  }

  /** Call from a user gesture before the first play so mobile browsers allow sound. */
  unlock() {
    this.ensure();
    this.graph();
    audioCtx();
  }

  play(id: string, url: string, at = 0) {
    this.unlock();
    const m = this.media;
    if (!m) return;
    if (this.id === id && this.url === url) {
      if (at) m.currentTime = at;
      m.play().catch(() => {});
      return;
    }
    this.el?.pause();
    this.plain?.pause();
    this.id = id;
    this.url = url;
    m.src = url;
    m.playbackRate = this.rate;
    const seek = () => {
      try {
        if (at) m.currentTime = at;
        m.playbackRate = this.rate;
      } catch {}
    };
    m.addEventListener("loadedmetadata", seek, { once: true });
    m.play().catch(() => this.emit());
    this.emit();
  }

  toggle() {
    const m = this.media;
    if (!m || !this.id) return;
    if (m.paused) m.play().catch(() => {});
    else m.pause();
  }

  pause() {
    this.media?.pause();
  }

  stop() {
    this.media?.pause();
    this.id = null;
    this.emit();
  }

  seek(frac: number) {
    const m = this.media;
    if (!m || !m.duration || !isFinite(m.duration)) return;
    m.currentTime = Math.max(0, Math.min(m.duration - 0.05, frac * m.duration));
  }

  setRate(r: number) {
    this.rate = r;
    if (this.media) this.media.playbackRate = r;
    this.emit();
  }

  get playing() {
    const m = this.media;
    return !!m && !!this.id && !m.paused;
  }
  get time() {
    return this.media?.currentTime ?? 0;
  }
  get duration() {
    const d = this.media?.duration ?? 0;
    return isFinite(d) ? d : 0;
  }

  /** 0..1 loudness for visuals. Falls back to a gentle synthetic pulse. */
  level() {
    if (!this.playing) return 0;
    if (this.analyser && !this.usePlain) {
      this.analyser.getByteFrequencyData(this.data);
      let s = 0;
      for (let i = 2; i < 90; i++) s += this.data[i];
      return Math.min(1, s / 88 / 170);
    }
    const t = this.time;
    return 0.35 + 0.25 * Math.abs(Math.sin(t * 7.3)) * Math.abs(Math.sin(t * 2.1));
  }

  spectrum(): Uint8Array | null {
    if (!this.playing || !this.analyser || this.usePlain) return null;
    this.analyser.getByteFrequencyData(this.data);
    return this.data;
  }

  waveform(): Uint8Array | null {
    if (!this.playing || !this.analyser || this.usePlain) return null;
    this.analyser.getByteTimeDomainData(this.wave);
    return this.wave;
  }

  subscribe(f: Listener) {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  }
  onEnded(f: (id: string) => void) {
    this.endHandlers.add(f);
    return () => {
      this.endHandlers.delete(f);
    };
  }
  private emit() {
    this.listeners.forEach((f) => f());
  }
}

export const player = new Player();

/* ---------------- recorder ---------------- */

export class Recorder {
  stream: MediaStream | null = null;
  rec: MediaRecorder | null = null;
  analyser: AnalyserNode | null = null;
  chunks: Blob[] = [];
  started = 0;
  private buf = new Uint8Array(512);

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const c = audioCtx();
    if (c) {
      const src = c.createMediaStreamSource(this.stream);
      const an = c.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
      this.analyser = an;
    }
    const types = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];
    const mimeType = types.find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t));
    this.rec = mimeType ? new MediaRecorder(this.stream, { mimeType }) : new MediaRecorder(this.stream);
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(100);
    this.started = performance.now();
  }

  get elapsed() {
    return this.started ? (performance.now() - this.started) / 1000 : 0;
  }

  level() {
    if (!this.analyser) return 0;
    this.analyser.getByteTimeDomainData(this.buf);
    let s = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const v = (this.buf[i] - 128) / 128;
      s += v * v;
    }
    return Math.min(1, Math.sqrt(s / this.buf.length) * 3.2);
  }

  waveform() {
    if (!this.analyser) return null;
    this.analyser.getByteTimeDomainData(this.buf);
    return this.buf;
  }

  stop(): Promise<Blob | null> {
    return new Promise((resolve) => {
      const r = this.rec;
      const done = () => {
        this.stream?.getTracks().forEach((t) => t.stop());
        this.analyser = null;
        const type = r?.mimeType || this.chunks[0]?.type || "audio/webm";
        resolve(this.chunks.length ? new Blob(this.chunks, { type }) : null);
      };
      if (!r || r.state === "inactive") return done();
      r.onstop = done;
      r.stop();
    });
  }

  cancel() {
    try {
      this.rec?.stop();
    } catch {}
    this.stream?.getTracks().forEach((t) => t.stop());
    this.analyser = null;
  }
}

/* ---------------- decoding, lenses, WAV ---------------- */

export async function decode(blob: Blob): Promise<AudioBuffer> {
  const c = audioCtx();
  if (!c) throw new Error("no audio");
  const ab = await blob.arrayBuffer();
  return await new Promise<AudioBuffer>((res, rej) => {
    const p = c.decodeAudioData(ab, res, rej);
    if (p && (p as any).then) (p as Promise<AudioBuffer>).then(res, rej);
  });
}

export type Lens = "none" | "helium" | "deep" | "robot" | "cave" | "radio" | "whisper";
export const LENSES: { id: Lens; name: string; hint: string }[] = [
  { id: "none", name: "טבעי", hint: "הקול שלכם, נקי ומאוזן" },
  { id: "helium", name: "הליום", hint: "גבוה ומהיר" },
  { id: "deep", name: "עומק", hint: "נמוך ואיטי" },
  { id: "robot", name: "רובוט", hint: "מתכתי ומאופנן" },
  { id: "cave", name: "מערה", hint: "הד ענק" },
  { id: "radio", name: "רדיו ישן", hint: "צר ומחוספס" },
  { id: "whisper", name: "חלום", hint: "רך עם הד מרחף" },
];

const OUT_SR = 22050;

function impulse(c: BaseAudioContext, secs: number, decay: number) {
  const len = Math.floor(c.sampleRate * secs);
  const b = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return b;
}

function shaper(c: BaseAudioContext, k: number) {
  const ws = c.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  ws.curve = curve;
  return ws;
}

/** Render a recording through a lens into a mono Float32 signal at OUT_SR. */
export async function renderLens(buf: AudioBuffer, lens: Lens, start = 0, end = buf.duration): Promise<Float32Array> {
  const OAC: typeof OfflineAudioContext = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  const rate = lens === "helium" ? 1.32 : lens === "deep" ? 0.8 : 1;
  const tail = lens === "cave" ? 2.2 : lens === "whisper" ? 1.4 : 0.05;
  const dur = (end - start) / rate + tail;
  const oc = new OAC(1, Math.ceil(dur * OUT_SR), OUT_SR);
  const src = oc.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;

  const hp = oc.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 80;
  const comp = oc.createDynamicsCompressor();
  comp.threshold.value = -24;
  comp.ratio.value = 3.5;
  comp.knee.value = 10;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  src.connect(hp);
  let head: AudioNode = hp;

  if (lens === "robot") {
    const mod = oc.createGain();
    mod.gain.value = 0;
    const osc = oc.createOscillator();
    osc.frequency.value = 55;
    osc.connect(mod.gain);
    osc.start();
    head.connect(mod);
    const ws = shaper(oc, 6);
    mod.connect(ws);
    head = ws;
  } else if (lens === "radio") {
    const a = oc.createBiquadFilter();
    a.type = "highpass";
    a.frequency.value = 550;
    const b = oc.createBiquadFilter();
    b.type = "lowpass";
    b.frequency.value = 3000;
    const ws = shaper(oc, 12);
    head.connect(a);
    a.connect(b);
    b.connect(ws);
    head = ws;
  } else if (lens === "cave" || lens === "whisper") {
    const conv = oc.createConvolver();
    conv.buffer = impulse(oc, lens === "cave" ? 2.6 : 1.6, lens === "cave" ? 2.2 : 3);
    const dry = oc.createGain();
    const wet = oc.createGain();
    dry.gain.value = lens === "cave" ? 0.55 : 0.7;
    wet.gain.value = lens === "cave" ? 0.75 : 0.5;
    const mix = oc.createGain();
    if (lens === "whisper") {
      const lp = oc.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 4200;
      head.connect(lp);
      head = lp;
    }
    head.connect(dry);
    head.connect(conv);
    conv.connect(wet);
    dry.connect(mix);
    wet.connect(mix);
    head = mix;
  }
  head.connect(comp);
  comp.connect(oc.destination);
  src.start(0, start, end - start);
  const out = await oc.startRendering();
  const d = out.getChannelData(0);
  let pk = 0;
  for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
  const g = pk > 0 ? Math.min(5, 0.95 / pk) : 1;
  const fade = Math.floor(OUT_SR * 0.015);
  for (let i = 0; i < d.length; i++) {
    let v = d[i] * g;
    if (i < fade) v *= i / fade;
    if (i > d.length - fade) v *= (d.length - i) / fade;
    d[i] = v;
  }
  return d;
}

export function toWav(d: Float32Array, sr = OUT_SR): Blob {
  const b = new ArrayBuffer(44 + d.length * 2);
  const v = new DataView(b);
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  w(0, "RIFF");
  v.setUint32(4, 36 + d.length * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, d.length * 2, true);
  let o = 44;
  for (let i = 0; i < d.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, d[i])) * 0x7fff, true);
  return new Blob([b], { type: "audio/wav" });
}

export function peaks(d: Float32Array, n: number) {
  const out: number[] = [];
  const step = d.length / n;
  for (let i = 0; i < n; i++) {
    let m = 0;
    const a = Math.floor(i * step);
    const e = Math.max(a + 1, Math.floor((i + 1) * step));
    for (let j = a; j < e; j += 4) m = Math.max(m, Math.abs(d[j] || 0));
    out.push(m);
  }
  const mx = Math.max(...out, 1e-4);
  return out.map((v) => Math.pow(v / mx, 0.7));
}

export const OUT_SAMPLE_RATE = OUT_SR;
