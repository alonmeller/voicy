import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "./supabase";
import { Aura, Avatar } from "./Aura";
import { Tile } from "./Explore";
import { useApp } from "./store";
import { cx, displayName, fmtCount, handle, isMoment, type Post, type Profile } from "./lib";
import { I } from "./icons";
import { player } from "./audio";
import { shareUrl } from "./lib";

export function ProfileView({ userId, onBack }: { userId?: string; onBack?: () => void }) {
  const app = useApp();
  const uid = userId ?? app.user?.id;
  const mine = !!uid && uid === app.user?.id;
  const [prof, setProf] = useState<Profile | null>(uid ? app.profiles[uid] ?? null : null);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [savedPosts, setSavedPosts] = useState<Post[] | null>(null);
  const [tab, setTab] = useState<"voices" | "saved">("voices");
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (!uid) return;
    supabase.from("profiles").select("*").eq("user_id", uid).maybeSingle().then(({ data }) => data && setProf(data));
    supabase
      .from("voice_posts")
      .select("*")
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .limit(120)
      .then(({ data }) => setPosts((data ?? []).filter((p) => !isMoment(p))));
  }, [uid, mine, app.bumped, app.me]);

  useEffect(() => {
    if (!mine || tab !== "saved") return;
    const ids = [...app.saved];
    if (!ids.length) return setSavedPosts([]);
    supabase.from("voice_posts").select("*").in("id", ids.slice(0, 200)).then(({ data }) => {
      setSavedPosts(data ?? []);
      app.loadProfiles((data ?? []).map((p) => p.user_id));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, tab, app.saved.size]);

  if (!uid)
    return (
      <div className="page">
        <div className="void">
          <h2>הקול שלכם מחכה.</h2>
          <p>פתחו חשבון כדי להקליט, לעקוב ולהגיב.</p>
          <button className="btn hot" onClick={() => app.requireAuth()}>התחברות</button>
        </div>
      </div>
    );

  const total = posts?.reduce((s, p) => s + p.likes_count, 0) ?? 0;
  const list = tab === "voices" ? posts : savedPosts;
  return (
    <div className="page profile">
      <div className="pf-banner">
        <Aura seed={uid} active={posts?.some((p) => p.id === player.id) ?? false} className="pf-aura" />
        <div className="pf-bar">
          {onBack ? <button className="iconbtn glass" onClick={onBack} aria-label="חזרה">{I.back}</button> : <span />}
          {mine ? (
            <button className="iconbtn glass" onClick={() => setMenu(true)} aria-label="הגדרות">{I.gear}</button>
          ) : (
            <button className="iconbtn glass" onClick={() => setMenu(true)} aria-label="עוד">{I.more}</button>
          )}
        </div>
      </div>
      <div className="pf-id">
        <Avatar id={uid} url={prof?.avatar_url} name={displayName(prof)} size={96} ring />
        <h1>{displayName(prof)}</h1>
        <span className="pf-handle">{handle(prof)}</span>
        {prof?.bio && <p className="pf-bio">{prof.bio}</p>}
        <div className="pf-stats">
          <div><b>{fmtCount(posts?.length ?? 0)}</b><span>קולות</span></div>
          <div><b>{fmtCount(prof?.followers_count ?? 0)}</b><span>עוקבים</span></div>
          <div><b>{fmtCount(prof?.following_count ?? 0)}</b><span>במעקב</span></div>
          <div><b>{fmtCount(total)}</b><span>לבבות</span></div>
        </div>
        <div className="pf-actions">
          {mine ? (
            <button className="btn ghost grow" onClick={() => app.open({ kind: "edit" })}>{I.edit} עריכת פרופיל</button>
          ) : (
            <>
              <button className={cx("btn grow", app.following.has(uid) ? "ghost" : "hot")} onClick={() => app.toggleFollow(uid)}>
                {app.following.has(uid) ? "במעקב" : "מעקב"}
              </button>
              <button className="btn ghost grow" onClick={() => app.requireAuth("כדי לשלוח הודעה צריך חשבון") && app.open({ kind: "chat", userId: uid })}>{I.mic} הודעה</button>
            </>
          )}
          {posts && posts.length > 0 && (
            <button className="btn ghost" onClick={() => app.open({ kind: "player", posts, index: 0, title: displayName(prof) })} aria-label="ניגון הכול">{I.play}</button>
          )}
        </div>
      </div>

      {mine && (
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={tab === "voices"} onClick={() => setTab("voices")}>הקולות שלי</button>
          <button role="tab" aria-selected={tab === "saved"} onClick={() => setTab("saved")}>שמורים</button>
        </div>
      )}
      {!list ? (
        <span className="loader" />
      ) : list.length === 0 ? (
        <div className="quiet">
          <b>{tab === "saved" ? "עוד לא שמרתם קולות." : mine ? "עוד לא הקלטתם." : "עוד שקט כאן."}</b>
          {mine && tab === "voices" && (
            <button className="btn hot" onClick={() => app.open({ kind: "record", target: { kind: "post" } })}>{I.mic} הקול הראשון שלי</button>
          )}
        </div>
      ) : (
        <div className="grid">
          {list.map((p, i) => (
            <Tile key={p.id} post={p} onOpen={() => app.open({ kind: "player", posts: list, index: i, title: displayName(prof) })} />
          ))}
        </div>
      )}

      {menu && (
        <div className="sheet-scrim" onClick={() => setMenu(false)}>
          <div className="sheet small" onClick={(e) => e.stopPropagation()}>
            <span className="grab" />
            <div className="menu">
              {mine ? (
                <>
                  <button onClick={() => { setMenu(false); app.open({ kind: "edit" }); }}>{I.edit} עריכת פרופיל</button>
                  <button onClick={async () => { setMenu(false); try { await navigator.clipboard.writeText(shareUrl({ u: prof?.username ?? uid })); toast("הקישור לפרופיל שלכם הועתק"); } catch {} }}>{I.share} שיתוף הפרופיל שלי</button>
                  <button onClick={async () => {
                    setMenu(false);
                    const ev = (window as any).__voicyInstall;
                    if (ev) { ev.prompt(); (window as any).__voicyInstall = null; }
                    else if (/iphone|ipad/i.test(navigator.userAgent)) toast("באייפון: כפתור השיתוף בספארי ← הוספה למסך הבית", { duration: 6000 });
                    else toast("אפשר להתקין מתפריט הדפדפן: התקנת אפליקציה / הוספה למסך הבית", { duration: 6000 });
                  }}>{I.plus} התקנה כאפליקציה</button>
                  <button className="danger" onClick={async () => { setMenu(false); player.stop(); await supabase.auth.signOut(); app.setTab("home"); }}>התנתקות</button>
                </>
              ) : (
                <>
                  <button onClick={async () => { setMenu(false); try { await navigator.clipboard.writeText(shareUrl({ u: prof?.username ?? uid })); toast("הקישור לפרופיל הועתק"); } catch {} }}>{I.share} העתקת קישור</button>
                  <button className="danger" onClick={() => { setMenu(false); app.block(uid); onBack?.(); }}>{I.block} חסימה</button>
                </>
              )}
              <button onClick={() => setMenu(false)}>ביטול</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function EditProfile({ onClose, welcome }: { onClose: () => void; welcome?: boolean }) {
  const app = useApp();
  const me = app.me;
  const [name, setName] = useState(me?.display_name ?? "");
  const [user, setUser] = useState(me?.username?.startsWith("voice_") ? "" : me?.username ?? "");
  const [bio, setBio] = useState(me?.bio ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const preview = file ? URL.createObjectURL(file) : me?.avatar_url;

  const save = async () => {
    if (!app.user) return;
    const u = user.trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_.]{3,24}$/.test(u)) return setErr("שם משתמש: 3–24 תווים באנגלית, ספרות, נקודה או קו תחתון.");
    if (!name.trim()) return setErr("איך לקרוא לכם?");
    setBusy(true);
    setErr(null);
    try {
      const taken = await supabase.from("profiles").select("user_id").eq("username", u).neq("user_id", app.user.id).limit(1);
      if (taken.data?.length) throw new Error("taken");
      let avatar_url = me?.avatar_url ?? null;
      if (file) {
        const path = `${app.user.id}/avatar-${Date.now()}.${(file.name.split(".").pop() || "jpg").toLowerCase()}`;
        const up = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: true });
        if (up.error) throw up.error;
        avatar_url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      }
      const { error } = await supabase
        .from("profiles")
        .update({ display_name: name.trim().slice(0, 40), username: u, bio: bio.trim().slice(0, 160) || null, avatar_url, onboarded: true })
        .eq("user_id", app.user.id);
      if (error) throw error;
      await app.refreshMe();
      app.bump();
      toast.success(welcome ? "אתם באוויר. הקליטו את הקול הראשון שלכם!" : "הפרופיל עודכן");
      onClose();
    } catch (e) {
      setErr((e as Error).message === "taken" ? "שם המשתמש הזה כבר תפוס." : "השמירה נכשלה. נסו שוב.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-scrim" onClick={welcome ? undefined : onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="עריכת פרופיל">
        <span className="grab" />
        <header className="sheet-h">
          <div>
            <h2>{welcome ? "ברוכים הבאים ל-Voicy" : "הפרופיל שלי"}</h2>
            {welcome && <p>עוד רגע אתם באוויר. איך יקראו לכם?</p>}
          </div>
          {!welcome && <button className="iconbtn" onClick={onClose} aria-label="סגירה">{I.close}</button>}
        </header>
        <label className="avpick">
          <Avatar id={app.user?.id ?? "me"} url={preview} name={name} size={84} ring />
          <span>החלפת תמונה</span>
          <input type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <div className="fields">
          <label className="fld"><span>שם</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
          <label className="fld"><span>שם משתמש</span><input value={user} onChange={(e) => setUser(e.target.value.toLowerCase())} dir="ltr" maxLength={25} placeholder="your.name" autoCapitalize="off" autoCorrect="off" /></label>
          <label className="fld"><span>ביו</span><textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={160} rows={3} placeholder="מה שומעים אצלכם?" /></label>
        </div>
        {err && <p className="err">{err}</p>}
        <button className="btn hot wide" onClick={save} disabled={busy}>{busy ? <span className="loader sm" /> : I.check} שמירה</button>
      </div>
    </div>
  );
}
