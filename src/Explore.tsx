import { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabase";
import { Aura, Avatar } from "./Aura";
import { useApp } from "./store";
import { cx, displayName, fmtCount, fmtDur, handle, isMoment, rank, visibleTags, type Post, type Profile } from "./lib";
import { I } from "./icons";

export function Tile({ post, onOpen, big }: { post: Post; onOpen: () => void; big?: boolean }) {
  const { profiles } = useApp();
  const p = profiles[post.user_id];
  return (
    <button className={cx("tile", big && "tile-big")} onClick={onOpen}>
      <Aura seed={post.user_id} still ring={!!big} className="tile-aura" />
      <span className="tile-shade" />
      <span className="tile-dur">{fmtDur(post.duration)}</span>
      <span className="tile-body">
        <b>{post.title || (post.transcript ? post.transcript.slice(0, 60) : "קול")}</b>
        <small>
          {displayName(p)} · {I.heartFill} {fmtCount(post.likes_count)}
        </small>
      </span>
    </button>
  );
}

export function Explore() {
  const app = useApp();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [voices, setVoices] = useState<Profile[]>([]);
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [res, setRes] = useState<{ people: Profile[]; posts: Post[] } | null>(null);

  useEffect(() => {
    supabase
      .from("voice_posts")
      .select("*")
      .eq("kind", "post")
      .order("created_at", { ascending: false })
      .limit(300)
      .then(({ data }) => {
        const list = (data ?? []).filter((p) => !isMoment(p) && !app.blocked.has(p.user_id));
        setPosts(list);
        app.loadProfiles(list.map((p) => p.user_id));
      });
    supabase
      .from("profiles")
      .select("*")
      .order("followers_count", { ascending: false })
      .limit(30)
      .then(({ data }) => setVoices(data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.bumped]);

  useEffect(() => {
    const term = q.trim().replace(/[%,()]/g, "");
    if (term.length < 2) return setRes(null);
    const t = setTimeout(async () => {
      const like = `%${term.replace(/^[@#]/, "")}%`;
      const [pp, ps] = await Promise.all([
        supabase.from("profiles").select("*").or(`display_name.ilike.${like},username.ilike.${like}`).limit(12),
        supabase
          .from("voice_posts")
          .select("*")
          .eq("kind", "post")
          .or(`title.ilike.${like},transcript.ilike.${like}`)
          .order("likes_count", { ascending: false })
          .limit(40),
      ]);
      const found = (ps.data ?? []).filter((p) => !isMoment(p) && !app.blocked.has(p.user_id));
      app.loadProfiles(found.map((p) => p.user_id));
      setRes({ people: pp.data ?? [], posts: found });
    }, 280);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const tags = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of posts ?? []) for (const t of visibleTags(p)) c[t] = (c[t] ?? 0) + 1 + p.likes_count * 0.2;
    return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 16).map((x) => x[0]);
  }, [posts]);

  const hot = useMemo(() => {
    let l = posts ?? [];
    if (tag) l = l.filter((p) => visibleTags(p).includes(tag));
    const seed = new Date().toDateString();
    return [...l].sort((a, b) => rank(b, { seed }) - rank(a, { seed }));
  }, [posts, tag]);

  const suggest = voices.filter((v) => v.user_id !== app.user?.id && !app.following.has(v.user_id) && !app.blocked.has(v.user_id)).slice(0, 12);
  const play = (list: Post[], i: number, title?: string) => app.open({ kind: "player", posts: list, index: i, title });

  return (
    <div className="page explore">
      <header className="page-h">
        <h1>גלו</h1>
        <label className="search">
          {I.search}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="אנשים, נושאים, מילים שנאמרו" aria-label="חיפוש" />
          {q && <button onClick={() => setQ("")} aria-label="ניקוי">{I.close}</button>}
        </label>
      </header>

      {res ? (
        <>
          {res.people.length > 0 && (
            <section>
              <h2 className="sec">אנשים</h2>
              <div className="people">
                {res.people.map((p) => <PersonRow key={p.user_id} p={p} />)}
              </div>
            </section>
          )}
          <section>
            <h2 className="sec">קולות שאומרים „{q}”</h2>
            {res.posts.length ? (
              <div className="grid">{res.posts.map((p, i) => <Tile key={p.id} post={p} onOpen={() => play(res.posts, i, q)} />)}</div>
            ) : (
              <p className="quiet-line">אף אחד עוד לא אמר את זה. אולי אתם תהיו הראשונים.</p>
            )}
          </section>
        </>
      ) : !posts ? (
        <span className="loader" />
      ) : (
        <>
          {hot[0] && !tag && (
            <section>
              <h2 className="sec">הקול של היום</h2>
              <Tile big post={hot[0]} onOpen={() => play(hot, 0, "הקול של היום")} />
            </section>
          )}
          {tags.length > 0 && (
            <div className="chips" role="group" aria-label="נושאים">
              {tags.map((t) => (
                <button key={t} aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>#{t}</button>
              ))}
            </div>
          )}
          {suggest.length > 0 && !tag && (
            <section>
              <h2 className="sec">קולות שכדאי לשמוע</h2>
              <div className="voices">
                {suggest.map((v) => (
                  <div key={v.user_id} className="voice-card">
                    <button onClick={() => app.open({ kind: "profile", userId: v.user_id })} className="vc-top">
                      <Aura seed={v.user_id} still ring={false} className="vc-aura" />
                      <Avatar id={v.user_id} url={v.avatar_url} name={displayName(v)} size={58} ring />
                    </button>
                    <b>{displayName(v)}</b>
                    <small>{fmtCount(v.followers_count)} עוקבים</small>
                    <button className="btn sm" onClick={() => app.toggleFollow(v.user_id)}>מעקב</button>
                  </div>
                ))}
              </div>
            </section>
          )}
          <section>
            <h2 className="sec">{tag ? `#${tag}` : "בוער עכשיו"}</h2>
            {hot.length ? (
              <div className="grid">{hot.slice(tag ? 0 : 1, 60).map((p) => <Tile key={p.id} post={p} onOpen={() => play(hot, hot.indexOf(p), tag ? "#" + tag : "בוער עכשיו")} />)}</div>
            ) : (
              <p className="quiet-line">עוד אין כאן קולות.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export function PersonRow({ p, action }: { p: Profile; action?: React.ReactNode }) {
  const app = useApp();
  const me = p.user_id === app.user?.id;
  return (
    <div className="person">
      <button className="person-l" onClick={() => app.open({ kind: "profile", userId: p.user_id })}>
        <Avatar id={p.user_id} url={p.avatar_url} name={displayName(p)} size={44} />
        <span>
          <b>{displayName(p)}</b>
          <small>{handle(p)} · {fmtCount(p.followers_count)} עוקבים</small>
        </span>
      </button>
      {action ?? (!me && (
        <button className={cx("btn sm", app.following.has(p.user_id) && "ghost")} onClick={() => app.toggleFollow(p.user_id)}>
          {app.following.has(p.user_id) ? "עוקבים" : "מעקב"}
        </button>
      ))}
    </div>
  );
}
