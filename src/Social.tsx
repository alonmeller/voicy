import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./supabase";
import { player } from "./audio";
import { Aura, Avatar } from "./Aura";
import { useApp, usePlayer } from "./store";
import { useTick } from "./Feed";
import { ago, cx, displayName, fmtDur, type Post, type Reply } from "./lib";
import { I } from "./icons";

/* ---------------- one playable voice row (replies, chat, lists) ---------------- */
export function VoiceRow({ id, url, duration, mine, compact }: { id: string; url: string; duration: number; mine?: boolean; compact?: boolean }) {
  const pl = usePlayer();
  const cur = pl.id === id;
  const playing = cur && pl.playing;
  useTick(playing, 15);
  const d = (cur && pl.duration) || duration || 1;
  const f = cur ? Math.min(1, pl.time / d) : 0;
  return (
    <div className={cx("vrow", mine && "mine", compact && "compact")}>
      <button
        className="vrow-btn"
        onClick={() => {
          player.unlock();
          cur ? player.toggle() : player.play(id, url);
        }}
        aria-label={playing ? "עצירה" : "ניגון"}
      >
        {playing ? I.pause : I.play}
      </button>
      <span className="vrow-bar" onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const fr = (r.right - e.clientX) / r.width;
        cur ? player.seek(fr) : player.play(id, url, fr * duration);
      }}>
        <i style={{ width: `${f * 100}%` }} />
      </span>
      <span className="vrow-t">{fmtDur(cur ? pl.time || d : d)}</span>
    </div>
  );
}

/* ---------------- replies sheet ---------------- */
export function RepliesSheet({ post, onClose }: { post: Post; onClose: () => void }) {
  const app = useApp();
  const [items, setItems] = useState<Reply[] | null>(null);
  useEffect(() => {
    supabase
      .from("voice_replies")
      .select("*")
      .eq("post_id", post.id)
      .order("created_at", { ascending: true })
      .limit(200)
      .then(({ data }) => {
        const list = (data ?? []).filter((r) => !app.blocked.has(r.user_id));
        setItems(list);
        app.loadProfiles(list.map((r) => r.user_id));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id, app.bumped]);

  const del = async (r: Reply) => {
    await supabase.from("voice_replies").delete().eq("id", r.id);
    setItems((x) => x?.filter((y) => y.id !== r.id) ?? null);
  };

  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet tall" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="תגובות קוליות">
        <span className="grab" />
        <header className="sheet-h">
          <div>
            <h2>תגובות</h2>
            <p>{post.title || "קול"}</p>
          </div>
          <button className="iconbtn" onClick={onClose} aria-label="סגירה">{I.close}</button>
        </header>
        <div className="replies">
          {!items ? (
            <span className="loader" />
          ) : items.length === 0 ? (
            <div className="quiet">
              <b>עוד אין תגובות.</b>
              <span>התגובה הראשונה תישמע ראשונה.</span>
            </div>
          ) : (
            items.map((r) => {
              const p = app.profiles[r.user_id];
              return (
                <article key={r.id} className="reply">
                  <button onClick={() => app.open({ kind: "profile", userId: r.user_id })} aria-label={displayName(p)}>
                    <Avatar id={r.user_id} url={p?.avatar_url} name={displayName(p)} size={38} />
                  </button>
                  <div className="reply-b">
                    <div className="reply-h">
                      <b>{displayName(p)}</b>
                      <span>{ago(r.created_at)}</span>
                      {r.user_id === app.user?.id && (
                        <button className="tiny" onClick={() => del(r)} aria-label="מחיקת התגובה">{I.trash}</button>
                      )}
                    </div>
                    <VoiceRow id={"r:" + r.id} url={r.audio_url} duration={r.duration} />
                    {r.transcript && <p className="reply-tx">{r.transcript}</p>}
                  </div>
                </article>
              );
            })
          )}
        </div>
        <button
          className="btn hot wide"
          onClick={() => app.requireAuth("כדי להגיב צריך חשבון") && app.open({ kind: "record", target: { kind: "reply", post } })}
        >
          {I.mic} תגובה בקול
        </button>
      </div>
    </div>
  );
}

/* ---------------- moments (24h stories) ---------------- */
export function useMoments() {
  const app = useApp();
  const [byUser, setByUser] = useState<Record<string, Post[]>>({});
  useEffect(() => {
    const since = new Date(Date.now() - 864e5).toISOString();
    supabase
      .from("voice_posts")
      .select("*")
      .eq("kind", "moment")
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .limit(300)
      .then(({ data }) => {
        const m: Record<string, Post[]> = {};
        for (const p of data ?? []) if (!app.blocked.has(p.user_id)) (m[p.user_id] ??= []).push(p);
        setByUser(m);
        app.loadProfiles(Object.keys(m));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.bumped, app.blocked.size]);
  return byUser;
}

export function MomentsRing({ byUser }: { byUser: Record<string, Post[]> }) {
  const app = useApp();
  const me = app.user?.id;
  const order = useMemo(() => {
    const ids = Object.keys(byUser).filter((i) => i !== me);
    const unseen = (i: string) => byUser[i].some((p) => app.heard[p.id] !== -1);
    return ids.sort((a, b) => Number(unseen(b)) - Number(unseen(a)) || Number(app.following.has(b)) - Number(app.following.has(a)));
  }, [byUser, me, app.heard, app.following]);
  const all = me && byUser[me] ? [me, ...order] : order;
  return (
    <div className="ring" role="list" aria-label="רגעים">
      <button
        className="ring-me"
        role="listitem"
        onClick={() => {
          if (me && byUser[me]) app.open({ kind: "moments", userIds: all, index: 0 });
          else if (app.requireAuth("כדי לשתף רגע צריך חשבון")) app.open({ kind: "record", target: { kind: "moment" } });
        }}
      >
        <span className="ring-face">
          <Avatar id={me ?? "guest"} url={app.me?.avatar_url} name={app.me?.display_name ?? "+"} size={46} ring={!!(me && byUser[me])} />
          {!(me && byUser[me]) && <i className="ring-add">{I.plus}</i>}
        </span>
        <small>הרגע שלי</small>
      </button>
      {order.map((uid) => {
        const p = app.profiles[uid];
        const seen = byUser[uid].every((x) => app.heard[x.id] === -1);
        return (
          <button key={uid} role="listitem" className={cx("ring-u", seen && "seen")} onClick={() => app.open({ kind: "moments", userIds: all, index: all.indexOf(uid) })}>
            <span className="ring-face"><Avatar id={uid} url={p?.avatar_url} name={displayName(p)} size={46} ring /></span>
            <small>{displayName(p)}</small>
          </button>
        );
      })}
    </div>
  );
}

export function MomentsViewer({ byUser, userIds, index, onClose }: { byUser: Record<string, Post[]>; userIds: string[]; index: number; onClose: () => void }) {
  const app = useApp();
  const pl = usePlayer();
  const [u, setU] = useState(index);
  const [k, setK] = useState(0);
  const uid = userIds[u];
  const list = byUser[uid] ?? [];
  const cur = list[k];
  useTick(true, 20);
  const nextRef = useRef<() => void>(() => {});

  const next = useCallback(() => {
    if (k < list.length - 1) setK(k + 1);
    else if (u < userIds.length - 1) {
      setU(u + 1);
      setK(0);
    } else onClose();
  }, [k, list.length, u, userIds.length, onClose]);
  const prev = () => {
    if (k > 0) setK(k - 1);
    else if (u > 0) {
      setU(u - 1);
      setK(0);
    }
  };
  nextRef.current = next;

  useEffect(() => {
    if (!cur) return;
    player.unlock();
    player.play(cur.id, cur.audio_url, 0);
    app.markHeard(cur.id, 0, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id]);
  useEffect(() => player.onEnded((id) => id === cur?.id && nextRef.current()), [cur?.id]);
  useEffect(() => () => player.pause(), []);

  if (!cur) return null;
  const p = app.profiles[uid];
  const f = pl.id === cur.id && pl.duration ? pl.time / pl.duration : 0;
  return (
    <div className="moments" role="dialog" aria-label={`רגעים של ${displayName(p)}`}>
      <Aura seed={uid} active className="slide-aura" />
      <div className="slide-shade" />
      <div className="mo-bars">
        {list.map((x, i) => (
          <span key={x.id}><i style={{ width: `${i < k ? 100 : i === k ? f * 100 : 0}%` }} /></span>
        ))}
      </div>
      <header className="mo-h">
        <button className="mo-who" onClick={() => app.open({ kind: "profile", userId: uid })}>
          <Avatar id={uid} url={p?.avatar_url} name={displayName(p)} size={36} />
          <b>{displayName(p)}</b>
          <span>{ago(cur.created_at)}</span>
        </button>
        <button className="iconbtn" onClick={onClose} aria-label="סגירה">{I.close}</button>
      </header>
      <div className="mo-cap">
        {cur.title && <h2>{cur.title}</h2>}
        {cur.transcript && <p>{cur.transcript}</p>}
      </div>
      {/* RTL: the right half goes back, the left half moves on */}
      <button className="mo-tap mo-prev" onClick={prev} aria-label="הקודם" />
      <button className="mo-tap mo-next" onClick={next} aria-label="הבא" />
      {uid !== app.user?.id && (
        <button className="mo-reply" onClick={() => app.requireAuth() && app.open({ kind: "chat", userId: uid })}>
          {I.mic} תשובה בקול ל{displayName(p)}
        </button>
      )}
    </div>
  );
}
