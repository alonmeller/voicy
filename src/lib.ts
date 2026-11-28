import type { Post, Profile } from "./types";
export type { Post, Profile, Reply, Message, Conversation, Notification } from "./types";

export const isMoment = (p: Pick<Post, "kind">) => p.kind === "moment";
export const visibleTags = (p: Pick<Post, "tags">) => (p.tags ?? []).filter((t) => !t.startsWith("__"));

export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seed: string) {
  let x = hash(seed) || 7;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

/** Every voice gets its own duotone, derived from the user id. */
export function voiceColors(id: string): [number, number] {
  const h = hash(id);
  const a = h % 360;
  const b = (a + 70 + ((h >>> 9) % 110)) % 360;
  return [a, b];
}

export const fmtDur = (s: number) => {
  s = Math.max(0, Math.round(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export const fmtCount = (n: number) =>
  n >= 1_000_000 ? (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M" : n >= 10_000 ? Math.round(n / 1000) + "K" : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(n);

export function ago(iso: string) {
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 60) return "עכשיו";
  if (d < 3600) return `${Math.floor(d / 60)} דק׳`;
  if (d < 86400) return `${Math.floor(d / 3600)} שע׳`;
  if (d < 604800) return `${Math.floor(d / 86400)} ימ׳`;
  return new Date(iso).toLocaleDateString("he-IL", { day: "numeric", month: "short" });
}

export const displayName = (p?: Profile | null) => p?.display_name?.trim() || p?.username || "קול אלמוני";
export const handle = (p?: Profile | null) => (p?.username ? "@" + p.username : "");

export function parseTags(s: string) {
  return [...new Set(s.split(/[\s,،]+/).map((t) => t.replace(/^#+/, "").trim()).filter(Boolean))]
    .filter((t) => !t.startsWith("__"))
    .slice(0, 5)
    .map((t) => t.slice(0, 24));
}

/** Score used by the "For you" feed: engagement with time decay, plus novelty. */
export function rank(p: Post, opts: { heard?: boolean; affinity?: number; seed?: string }) {
  const hrs = (Date.now() - new Date(p.created_at).getTime()) / 3.6e6;
  const eng = p.likes_count + 3 * p.replies_count + 1;
  let s = eng / Math.pow(hrs + 2, 1.25);
  s *= 1 + (opts.affinity ?? 0) * 0.5;
  if (opts.heard) s *= 0.25;
  s *= 0.85 + rng((opts.seed ?? "") + p.id)() * 0.3;
  return s;
}

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** Public link that opens the app straight on a voice or a profile. */
export function shareUrl(q: { p?: string; u?: string }) {
  const u = new URL(location.origin + location.pathname);
  if (q.p) u.searchParams.set("p", q.p);
  if (q.u) u.searchParams.set("u", q.u);
  return u.toString();
}
