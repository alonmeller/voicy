import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "./supabase";
import { player } from "./audio";
import { Aura, Avatar } from "./Aura";
import { useApp, usePlayer } from "./store";
import { shareUrl, ago, cx, displayName, fmtCount, fmtDur, handle, isMoment, rank, visibleTags, type Post } from "./lib";
import { I } from "./icons";

let unlocked = false;

export function useTick(on: boolean, fps = 20) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    let raf = 0, last = 0;
    const loop = (t: number) => {
      if (t - last > 1000 / fps) {
        last = t;
        set((n) => n + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [on, fps]);
}

export async function fetchFeed(kind: "foryou" | "following", following: Set<string>, blocked: Set<string>, heard: Record<string, number>) {
  let q = supabase
    .from("voice_posts")
    .select("*")
    .eq("kind", "post")
    .order("created_at", { ascending: false })
    .limit(kind === "foryou" ? 150 : 100);
  if (kind === "following") {
    const ids = [...following];
    if (!ids.length) return [];
    q = q.in("user_id", ids.slice(0, 300));
  }
  const { data, error } = await q;
  if (error) throw error;
  let posts = (data ?? []).filter((p) => !isMoment(p) && !blocked.has(p.user_id));
  if (kind === "foryou") {
    const seed = new Date().toDateString();
    posts = posts
      .map((p) => ({ p, s: rank(p, { heard: heard[p.id] === -1, affinity: following.has(p.user_id) ? 1 : 0, seed }) }))
      .sort((a, b) => b.s - a.s)
      .map((x) => x.p);
    // never two in a row from the same voice
    for (let i = 1; i < posts.length - 1; i++)
      if (posts[i].user_id === posts[i - 1].user_id) {
        const j = posts.findIndex((x, k) => k > i && x.user_id !== posts[i - 1].user_id);
        if (j > 0) [posts[i], posts[j]] = [posts[j], posts[i]];
      }
  }
  return posts;
}

/** Full-screen vertical voice feed. Used by Home and by every "play this list" overlay. */
export function VoiceStack({
  posts,
  startIndex = 0,
  empty,
  header,
  onReachEnd,
}: {
  posts: Post[];
  startIndex?: number;
  empty?: React.ReactNode;
  header?: React.ReactNode;
  onReachEnd?: () => void;
}) {
  const { loadProfiles, loadLikes, toggleLike } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(startIndex);
  const [started, setStarted] = useState(unlocked);

  useEffect(() => {
    loadProfiles(posts.map((p) => p.user_id));
    loadLikes(posts.map((p) => p.id));
  }, [posts, loadProfiles, loadLikes]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (startIndex) el.scrollTo({ top: startIndex * el.clientHeight });
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i));
      },
      { root: el, threshold: 0.62 },
    );
    el.querySelectorAll(".slide").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, [posts, startIndex]);

  useEffect(() => {
    if (active >= posts.length - 3) onReachEnd?.();
  }, [active, posts.length, onReachEnd]);

  // warm up the next voice so swiping feels instant
  useEffect(() => {
    const n = posts[active + 1];
    if (!n) return;
    const a = new Audio();
    a.preload = "auto";
    a.src = n.audio_url;
  }, [active, posts]);

  // keyboard: ↑/↓ or j/k to move, space to pause, L to love
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current;
      if (!el || el.closest("[inert]") || (e.target as HTMLElement)?.matches?.("input,textarea")) return;
      if (document.querySelector(".layer-sheet")) return;
      const go = (d: number) => {
        e.preventDefault();
        el.scrollTo({ top: Math.max(0, active + d) * el.clientHeight, behavior: "smooth" });
      };
      if (e.key === "ArrowDown" || e.key === "j") go(1);
      else if (e.key === "ArrowUp" || e.key === "k") go(-1);
      else if (e.key === " ") {
        e.preventDefault();
        player.unlock();
        unlocked = true;
        setStarted(true);
        const p = posts[active];
        if (p && player.id === p.id) player.toggle();
        else if (p) player.play(p.id, p.audio_url);
      } else if (e.key === "l" || e.key === "ל") {
        const p = posts[active];
        if (p) toggleLike(p);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [active, posts, toggleLike]);

  const next = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({ top: (active + 1) * el.clientHeight, behavior: "smooth" });
  }, [active]);

  useEffect(() => player.onEnded((id) => id === posts[active]?.id && next()), [posts, active, next]);

  useEffect(() => {
    // leaving the stack stops the sound
    return () => {
      if (posts.some((p) => p.id === player.id)) player.pause();
    };
  }, [posts]);

  const start = () => {
    unlocked = true;
    player.unlock();
    setStarted(true);
  };

  if (!posts.length) return <div className="stack-wrap"><div className="stack stack-empty">{empty}</div>{header}</div>;

  return (
    <div className="stack-wrap">
    <div className="stack" ref={ref}>
      {posts.map((p, i) => (
        <Slide key={p.id} post={p} i={i} active={i === active} near={Math.abs(i - active) <= 1} started={started} />
      ))}
      <section className="slide slide-end" data-i={posts.length}>
        <div>
          <h2>שמעתם הכול.</h2>
          <p>עכשיו תורכם להישמע.</p>
        </div>
      </section>
    </div>
      {header}
      {!started && (
        <button className="tapstart" onClick={start}>
          <span className="tapstart-orb">{I.play}</span>
          <b>הקישו כדי להתחיל לשמוע</b>
          <small>החליקו למעלה לקול הבא</small>
        </button>
      )}
    </div>
  );
}

function karaoke(text: string, frac: number) {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const total = words.reduce((s, w) => s + w.length + 1, 0);
  let acc = 0, cur = 0;
  for (let i = 0; i < words.length; i++) {
    acc += words[i].length + 1;
    if (acc / total >= frac) {
      cur = i;
      break;
    }
    cur = i;
  }
  const from = Math.max(0, cur - 7);
  const to = Math.min(words.length, from + 16);
  return { words: words.slice(from, to), cur: cur - from, lead: from > 0, tail: to < words.length };
}

function Slide({ post, i, active, near, started }: { post: Post; i: number; active: boolean; near: boolean; started: boolean }) {
  const app = useApp();
  const { profiles, liked, likeDelta, following, user, heard, markHeard, open } = app;
  const pl = usePlayer();
  const prof = profiles[post.user_id];
  const mine = user?.id === post.user_id;
  const isCur = pl.id === post.id;
  const playing = isCur && pl.playing;
  useTick(active && playing);
  const [burst, setBurst] = useState(0);
  const [menu, setMenu] = useState(false);
  const tapT = useRef<number>(0);

  useEffect(() => {
    if (active && started) {
      const h = heard[post.id];
      player.play(post.id, post.audio_url, h > 1 && h < post.duration - 2 ? h : 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, started, post.id]);

  const dur = (isCur && pl.duration) || post.duration || 1;
  const t = isCur ? pl.time : 0;
  const frac = Math.min(1, t / dur);

  useEffect(() => {
    if (!isCur) return;
    if (frac > 0.92) markHeard(post.id, t, true);
    else if (t > 1) markHeard(post.id, t, false);
  }, [isCur, Math.floor(t), frac > 0.92]); // eslint-disable-line react-hooks/exhaustive-deps

  const k = post.transcript ? karaoke(post.transcript, frac) : null;
  const likes = Math.max(0, post.likes_count + (likeDelta[post.id] ?? 0));
  const isLiked = liked.has(post.id);
  const tags = visibleTags(post);

  const tap = () => {
    if (tapT.current) {
      clearTimeout(tapT.current);
      tapT.current = 0;
      setBurst((b) => b + 1);
      if (!isLiked) app.toggleLike(post);
      return;
    }
    tapT.current = window.setTimeout(() => {
      tapT.current = 0;
      player.unlock();
      if (isCur) player.toggle();
      else player.play(post.id, post.audio_url);
    }, 240);
  };

  const share = async () => {
    const url = shareUrl({ p: post.id });
    try {
      if (navigator.share) await navigator.share({ title: post.title || "קול ב-Voicy", url });
      else {
        await navigator.clipboard.writeText(url);
        toast("הקישור הועתק");
      }
    } catch {}
  };

  const seek = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = (r.right - e.clientX) / r.width; // RTL: time flows from the right
    if (isCur) player.seek(f);
    else player.play(post.id, post.audio_url, f * post.duration);
  };

  return (
    <section className={cx("slide", playing && "is-playing")} data-i={i} aria-label={post.title || "קול"}>
      {near ? <Aura seed={post.user_id} active={active && isCur} still={!active} className="slide-aura" /> : <div className="slide-aura" />}
      <div className="slide-shade" />
      <button className="slide-tap" onClick={tap} aria-label={playing ? "עצירה" : "ניגון"} />

      <div className="cap" aria-live="off">
        {k ? (
          <p className="kara">
            {k.lead && <span className="k-dim">…</span>}
            {k.words.map((w, j) => (
              <span key={j} className={j < k.cur ? "k-past" : j === k.cur && isCur ? "k-now" : "k-next"}>
                {w}{" "}
              </span>
            ))}
            {k.tail && <span className="k-dim">…</span>}
          </p>
        ) : (
          <p className="kara kara-title">{post.title || "קול ללא מילים"}</p>
        )}
        {!playing && isCur && <span className="paused">{I.play}</span>}
      </div>
      {burst > 0 && <span key={burst} className="heartburst">{I.heartFill}</span>}

      <aside className="rail">
        <button className="rail-av" onClick={() => open({ kind: "profile", userId: post.user_id })} aria-label={`הפרופיל של ${displayName(prof)}`}>
          <Avatar id={post.user_id} url={prof?.avatar_url} name={displayName(prof)} size={48} ring />
          {!mine && !following.has(post.user_id) && (
            <span
              className="rail-plus"
              role="button"
              aria-label="מעקב"
              onClick={(e) => {
                e.stopPropagation();
                app.toggleFollow(post.user_id);
              }}
            >
              +
            </span>
          )}
        </button>
        <button className={cx("rail-btn", isLiked && "on")} onClick={() => app.toggleLike(post)} aria-pressed={isLiked} aria-label="אהבתי">
          {isLiked ? I.heartFill : I.heart}
          <span>{fmtCount(likes)}</span>
        </button>
        <button className="rail-btn" onClick={() => open({ kind: "reply", post })} aria-label="תגובות קוליות">
          {I.bubble}
          <span>{fmtCount(post.replies_count)}</span>
        </button>
        <button className={cx("rail-btn", app.saved.has(post.id) && "on")} onClick={() => app.toggleSave(post.id)} aria-label="שמירה">
          {app.saved.has(post.id) ? I.saveFill : I.save}
        </button>
        <button className="rail-btn" onClick={share} aria-label="שיתוף">
          {I.share}
        </button>
        <button className="rail-btn" onClick={() => setMenu(true)} aria-label="עוד">
          {I.more}
        </button>
      </aside>

      <footer className="meta">
        <button className="meta-who" onClick={() => open({ kind: "profile", userId: post.user_id })}>
          <b>{displayName(prof)}</b>
          <span>{handle(prof)} · {ago(post.created_at)}</span>
        </button>
        {post.title && k && <h3 className="meta-title">{post.title}</h3>}
        {tags.length > 0 && (
          <div className="meta-tags">
            {tags.map((t) => (
              <span key={t}>#{t}</span>
            ))}
          </div>
        )}
        <div className="scrub" onPointerDown={seek} role="slider" aria-label="מיקום בהקלטה" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(t)}>
          <i style={{ width: `${frac * 100}%` }} />
        </div>
        <div className="scrub-time">
          <span>{fmtDur(t)}</span>
          <button
            className="rate"
            onClick={() => player.setRate(player.rate >= 2 ? 1 : player.rate === 1 ? 1.5 : 2)}
            aria-label="מהירות ניגון"
          >
            ×{player.rate}
          </button>
          <span>{fmtDur(dur)}</span>
        </div>
      </footer>

      {menu && <PostMenu post={post} onClose={() => setMenu(false)} />}
    </section>
  );
}

export function PostMenu({ post, onClose }: { post: Post; onClose: () => void }) {
  const app = useApp();
  const mine = app.user?.id === post.user_id;
  const [step, setStep] = useState<"main" | "report">("main");
  const report = async (reason: string) => {
    if (!app.requireAuth()) return;
    const { error } = await supabase.from("reports").insert({
      reporter_id: app.user!.id, post_id: post.id, reported_user_id: post.user_id, reason,
    });
    onClose();
    error ? toast.error(error.code === "23505" ? "כבר דיווחתם על הקול הזה." : "הדיווח לא נשלח.") : toast.success("תודה. אחרי שלושה דיווחים הקול מוסתר עד לבדיקה.");
  };
  const del = async () => {
    const { error } = await supabase.from("voice_posts").delete().eq("id", post.id);
    onClose();
    if (error) return void toast.error("המחיקה נכשלה.");
    if (player.id === post.id) player.stop();
    toast("הקול נמחק");
    app.bump();
  };
  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet small" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="אפשרויות">
        <span className="grab" />
        {step === "main" ? (
          <div className="menu">
            {mine ? (
              <button className="danger" onClick={del}>{I.trash} מחיקת הקול</button>
            ) : (
              <>
                <button onClick={() => { onClose(); app.open({ kind: "chat", userId: post.user_id }); }}>{I.send} הודעה קולית ל{displayName(app.profiles[post.user_id])}</button>
                <button onClick={() => setStep("report")}>{I.flag} דיווח</button>
                <button className="danger" onClick={() => { onClose(); app.block(post.user_id); }}>{I.block} חסימה</button>
              </>
            )}
            <button onClick={onClose}>ביטול</button>
          </div>
        ) : (
          <div className="menu">
            <p className="menu-h">מה הבעיה בקול הזה?</p>
            {["הטרדה או בריונות", "שנאה או אלימות", "תוכן מיני", "ספאם", "מידע כוזב", "משהו אחר"].map((r) => (
              <button key={r} onClick={() => report(r)}>{r}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Home: "for you" / "following" stacks with the moments ring on top. */
export function Home({ ring }: { ring: React.ReactNode }) {
  const app = useApp();
  const [mode, setMode] = useState<"foryou" | "following">("foryou");
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [err, setErr] = useState(false);
  const key = useMemo(() => `${mode}:${app.user?.id}:${app.following.size}:${app.blocked.size}:${app.bumped}`, [mode, app.user, app.following.size, app.blocked.size, app.bumped]);
  useEffect(() => {
    let live = true;
    setErr(false);
    fetchFeed(mode, app.following, app.blocked, app.heard)
      .then((p) => live && setPosts(p))
      .catch(() => live && setErr(true));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const header = (
    <div className="home-top">
      <div className="modes" role="tablist">
        <button role="tab" aria-selected={mode === "following"} onClick={() => (app.user ? setMode("following") : app.requireAuth("כדי לראות את מי שאתם עוקבים צריך חשבון"))}>עוקבים</button>
        <button role="tab" aria-selected={mode === "foryou"} onClick={() => setMode("foryou")}>בשבילך</button>
      </div>
      {ring}
    </div>
  );

  if (err) return <div className="stack-wrap"><div className="stack stack-empty"><div className="void"><h2>אין קליטה.</h2><p>לא הצלחנו לטעון את הקולות. בדקו את החיבור ונסו שוב.</p><button className="btn" onClick={() => app.bump()}>נסו שוב</button></div></div>{header}</div>;
  if (!posts) return <div className="stack-wrap"><div className="stack stack-empty"><div className="void"><span className="loader" /></div></div>{header}</div>;
  return (
    <VoiceStack
      key={mode}
      posts={posts}
      header={header}
      empty={
        <div className="void">
          <h2>{mode === "following" ? "עוד שקט כאן." : "הקול הראשון יכול להיות שלכם."}</h2>
          <p>{mode === "following" ? "עקבו אחרי קולות שאהבתם, והם יגיעו לכאן." : "אף אחד עוד לא שידר. הקליטו 30 שניות ותפתחו את הרשת."}</p>
          <button className="btn hot" onClick={() => (mode === "following" ? app.setTab("explore") : app.requireAuth("כדי להקליט צריך חשבון") && app.open({ kind: "record", target: { kind: "post" } }))}>
            {mode === "following" ? "גלו קולות" : "הקליטו עכשיו"}
          </button>
        </div>
      }
    />
  );
}
