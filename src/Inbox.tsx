import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { signDmAudio, supabase } from "./supabase";
import { Avatar } from "./Aura";
import { PersonRow } from "./Explore";
import { VoiceRow } from "./Social";
import { useApp } from "./store";
import { ago, cx, displayName, type Conversation, type Message, type Notification, type Profile } from "./lib";
import { I } from "./icons";

export function useUnread() {
  const app = useApp();
  const [n, setN] = useState({ notes: 0, msgs: 0 });
  useEffect(() => {
    if (!app.user) return setN({ notes: 0, msgs: 0 });
    const uid = app.user.id;
    const load = async () => {
      const [a, b] = await Promise.all([
        supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("read", false),
        supabase.from("messages").select("id", { count: "exact", head: true }).eq("read", false).neq("sender_id", uid),
      ]);
      setN({ notes: a.count ?? 0, msgs: b.count ?? 0 });
    };
    load();
    const ch = supabase
      .channel("unread-" + uid)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [app.user, app.bumped]);
  return n;
}

export function Inbox() {
  const app = useApp();
  const [tab, setTab] = useState<"msgs" | "activity">("msgs");
  if (!app.user)
    return (
      <div className="page">
        <header className="page-h"><h1>הודעות</h1></header>
        <div className="void">
          <h2>שיחות בקול.</h2>
          <p>הודעות קוליות פרטיות, בלי להקליד מילה.</p>
          <button className="btn hot" onClick={() => app.requireAuth()}>התחברות</button>
        </div>
      </div>
    );
  return (
    <div className="page inbox">
      <header className="page-h">
        <h1>{tab === "msgs" ? "הודעות" : "פעילות"}</h1>
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={tab === "msgs"} onClick={() => setTab("msgs")}>הודעות</button>
          <button role="tab" aria-selected={tab === "activity"} onClick={() => setTab("activity")}>פעילות</button>
        </div>
      </header>
      {tab === "msgs" ? <Conversations /> : <Activity />}
    </div>
  );
}

function Conversations() {
  const app = useApp();
  const [convs, setConvs] = useState<Conversation[] | null>(null);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [picking, setPicking] = useState(false);
  const uid = app.user!.id;
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("conversations")
        .select("*")
        .or(`participant_1.eq.${uid},participant_2.eq.${uid}`)
        .order("last_message_at", { ascending: false })
        .limit(100);
      const list = (data ?? []).filter((c) => !app.blocked.has(other(c, uid)));
      setConvs(list);
      app.loadProfiles(list.map((c) => other(c, uid)));
      const { data: un } = await supabase.from("messages").select("conversation_id").eq("read", false).neq("sender_id", uid).limit(500);
      const m: Record<string, number> = {};
      for (const r of un ?? []) m[r.conversation_id] = (m[r.conversation_id] ?? 0) + 1;
      setUnread(m);
    };
    load();
    const ch = supabase.channel("convs-" + uid).on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, load).subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, app.bumped]);

  return (
    <>
      <button className="newchat" onClick={() => setPicking(true)}>
        <span className="newchat-ic">{I.plus}</span>
        <span><b>שיחה חדשה</b><small>שלחו קול למישהו</small></span>
      </button>
      {!convs ? (
        <span className="loader" />
      ) : convs.length === 0 ? (
        <div className="quiet"><b>עוד אין שיחות.</b><span>הודעה קולית אחת ושוברים את השקט.</span></div>
      ) : (
        <div className="convs">
          {convs.map((c) => {
            const o = other(c, uid);
            const p = app.profiles[o];
            const u = unread[c.id] ?? 0;
            return (
              <button key={c.id} className={cx("conv", u > 0 && "unread")} onClick={() => app.open({ kind: "chat", userId: o })}>
                <Avatar id={o} url={p?.avatar_url} name={displayName(p)} size={52} ring={u > 0} />
                <span className="conv-b">
                  <b>{displayName(p)}</b>
                  <small>{c.last_message_text || "הודעה קולית"} · {ago(c.last_message_at)}</small>
                </span>
                {u > 0 && <i className="dot">{u}</i>}
              </button>
            );
          })}
        </div>
      )}
      {picking && <PeoplePicker onClose={() => setPicking(false)} onPick={(id) => { setPicking(false); app.open({ kind: "chat", userId: id }); }} />}
    </>
  );
}

const other = (c: Conversation, me: string) => (c.participant_1 === me ? c.participant_2 : c.participant_1);

function PeoplePicker({ onClose, onPick }: { onClose: () => void; onPick: (id: string) => void }) {
  const app = useApp();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Profile[]>([]);
  useEffect(() => {
    const term = q.trim().replace(/[%,()]/g, "");
    const t = setTimeout(async () => {
      let req = supabase.from("profiles").select("*").neq("user_id", app.user!.id).limit(20);
      if (term) req = req.or(`display_name.ilike.%${term}%,username.ilike.%${term}%`);
      else if (app.following.size) req = req.in("user_id", [...app.following].slice(0, 50));
      const { data } = await req;
      setRes((data ?? []).filter((p) => !app.blocked.has(p.user_id)));
    }, 220);
    return () => clearTimeout(t);
  }, [q, app.user, app.following, app.blocked]);
  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet tall" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="שיחה חדשה">
        <span className="grab" />
        <header className="sheet-h"><h2>למי לשלוח?</h2><button className="iconbtn" onClick={onClose} aria-label="סגירה">{I.close}</button></header>
        <label className="search">{I.search}<input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="חיפוש לפי שם" aria-label="חיפוש אנשים" /></label>
        <div className="people">
          {res.map((p) => (
            <PersonRow key={p.user_id} p={p} action={<button className="btn sm" onClick={() => onPick(p.user_id)}>{I.mic}</button>} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Activity() {
  const app = useApp();
  const [items, setItems] = useState<Notification[] | null>(null);
  const uid = app.user!.id;
  useEffect(() => {
    supabase
      .from("notifications")
      .select("*")
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data }) => {
        setItems(data ?? []);
        app.loadProfiles((data ?? []).map((n) => n.actor_id));
        if (data?.some((n) => !n.read)) supabase.from("notifications").update({ read: true }).eq("user_id", uid).eq("read", false).then(() => app.bump());
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);
  const label = (t: string) =>
    t === "like" ? "אהב/ה את הקול שלך" : t === "follow" ? "התחיל/ה לעקוב אחריך" : t === "reply" ? "הגיב/ה בקול לקול שלך" : t === "reply_thread" ? "ענה/תה בשרשור שלך" : "פעילות חדשה";
  const ic = (t: string) => (t === "like" ? I.heartFill : t === "follow" ? I.me : I.bubble);
  const openN = async (n: Notification) => {
    if (n.post_id) {
      const { data } = await supabase.from("voice_posts").select("*").eq("id", n.post_id).maybeSingle();
      if (data) return app.open({ kind: "player", posts: [data], index: 0 });
      return void toast("הקול הזה כבר לא קיים");
    }
    app.open({ kind: "profile", userId: n.actor_id });
  };
  if (!items) return <span className="loader" />;
  if (!items.length) return <div className="quiet"><b>עוד שקט.</b><span>כשמישהו יאהב, יגיב או יעקוב, תראו את זה כאן.</span></div>;
  return (
    <div className="acts">
      {items.map((n) => {
        const p = app.profiles[n.actor_id];
        return (
          <button key={n.id} className={cx("act", !n.read && "unread")} onClick={() => openN(n)}>
            <span className="act-av">
              <Avatar id={n.actor_id} url={p?.avatar_url} name={displayName(p)} size={44} />
              <i className={`act-ic t-${n.type}`}>{ic(n.type)}</i>
            </span>
            <span className="act-b"><b>{displayName(p)}</b> {label(n.type)}</span>
            <small>{ago(n.created_at)}</small>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- chat ---------------- */
export function Chat({ userId, onClose }: { userId: string; onClose: () => void }) {
  const app = useApp();
  const uid = app.user!.id;
  const [conv, setConv] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const p = app.profiles[userId];

  useEffect(() => {
    app.loadProfiles([userId]);
    (async () => {
      const [p1, p2] = [uid, userId].sort();
      let { data } = await supabase.from("conversations").select("id").eq("participant_1", p1).eq("participant_2", p2).maybeSingle();
      if (!data) {
        const r = await supabase.from("conversations").insert({ participant_1: p1, participant_2: p2 }).select("id").single();
        data = r.data;
      }
      if (!data) {
        toast.error("לא הצלחנו לפתוח שיחה.");
        return onClose();
      }
      setConv(data.id);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    if (!conv) return;
    const load = async () => {
      const { data } = await supabase.from("messages").select("*").eq("conversation_id", conv).order("created_at", { ascending: true }).limit(300);
      setMsgs(await signDmAudio(data ?? []));
      if (data?.some((m) => !m.read && m.sender_id !== uid))
        supabase.from("messages").update({ read: true }).eq("conversation_id", conv).neq("sender_id", uid).eq("read", false).then(() => {});
    };
    load();
    const ch = supabase
      .channel("chat-" + conv)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conv}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [conv, uid, app.bumped]);

  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [msgs?.length]);

  const sendText = async () => {
    const t = text.trim();
    if (!t || !conv) return;
    setText("");
    const { error } = await supabase.from("messages").insert({ conversation_id: conv, sender_id: uid, type: "text", content: t.slice(0, 1000) });
    if (error) toast.error("ההודעה לא נשלחה.");
  };

  return (
    <div className="chat" role="dialog" aria-label={`שיחה עם ${displayName(p)}`}>
      <header className="chat-h">
        <button className="iconbtn" onClick={onClose} aria-label="חזרה">{I.back}</button>
        <button className="chat-who" onClick={() => app.open({ kind: "profile", userId })}>
          <Avatar id={userId} url={p?.avatar_url} name={displayName(p)} size={38} />
          <b>{displayName(p)}</b>
        </button>
      </header>
      <div className="chat-body">
        {!msgs ? (
          <span className="loader" />
        ) : msgs.length === 0 ? (
          <div className="quiet"><b>תגידו שלום.</b><span>בקול, כמובן.</span></div>
        ) : (
          msgs.map((m) => {
            const mine = m.sender_id === uid;
            return (
              <div key={m.id} className={cx("bubble", mine && "mine")}>
                {m.type === "voice" && m.audio_url ? (
                  <VoiceRow id={"m:" + m.id} url={m.audio_url} duration={m.duration ?? 0} mine={mine} compact />
                ) : (
                  <p>{m.content}</p>
                )}
                <small>{ago(m.created_at)}{mine && m.read ? " · נשמע" : ""}</small>
              </div>
            );
          })
        )}
        <div ref={end} />
      </div>
      <footer className="chat-in">
        <button className="chat-mic" onClick={() => conv && app.open({ kind: "record", target: { kind: "dm", conversationId: conv } })} aria-label="הקלטת הודעה קולית" disabled={!conv}>
          {I.mic}
        </button>
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendText()} placeholder="או כתבו משהו קצר…" aria-label="הודעה" />
        {text.trim() && <button className="iconbtn" onClick={sendText} aria-label="שליחה">{I.send}</button>}
      </footer>
    </div>
  );
}
