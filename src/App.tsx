import { useEffect, useRef } from "react";
import { Toaster } from "sonner";
import { AppProvider, useApp, type Overlay } from "./store";
import { Home, VoiceStack } from "./Feed";
import { Explore } from "./Explore";
import { ProfileView, EditProfile } from "./Profile";
import { Inbox, Chat, useUnread } from "./Inbox";
import { RecorderScreen } from "./Recorder";
import { MomentsRing, MomentsViewer, RepliesSheet, useMoments } from "./Social";
import { AuthSheet } from "./Auth";
import { cx } from "./lib";
import { I } from "./icons";
import { configured, supabase } from "./supabase";
import { Setup } from "./Setup";
import "./voicy.css";

export function VoicyApp() {
  if (!configured) return <Setup />;
  return (
    <AppProvider>
      <Shell />
      <Toaster position="top-center" dir="rtl" theme="dark" toastOptions={{ className: "vtoast" }} />
    </AppProvider>
  );
}

function Shell() {
  const app = useApp();
  const moments = useMoments();
  const unread = useUnread();

  // Deep links: ?p=<voice id> opens a voice, ?u=<username> opens a profile.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const p = q.get("p"), u = q.get("u");
    if (!p && !u) return;
    try { history.replaceState(null, "", location.pathname); } catch {}
    (async () => {
      if (p && /^[0-9a-f-]{36}$/i.test(p)) {
        const { data } = await supabase.from("voice_posts").select("*").eq("id", p).maybeSingle();
        if (data) app.open({ kind: "player", posts: [data], index: 0 });
      } else if (u) {
        const { data } = await supabase.from("profiles").select("user_id").eq(/^[0-9a-f-]{36}$/i.test(u) ? "user_id" : "username", u).maybeSingle();
        if (data) app.open({ kind: "profile", userId: data.user_id });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // First sign-in: pick a name and a username before anything else.
  const welcomed = useRef(false);
  useEffect(() => {
    if (app.me && !app.me.onboarded && !welcomed.current) {
      welcomed.current = true;
      app.open({ kind: "edit", welcome: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.me]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && app.stack.length && app.close();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [app]);

  const record = () => app.requireAuth("כדי להקליט צריך חשבון") && app.open({ kind: "record", target: { kind: "post" } });
  const tab = app.tab;
  const top = app.stack[app.stack.length - 1];
  const covering = app.stack.some((o) => o.kind !== "auth" && o.kind !== "reply" && o.kind !== "edit");

  return (
    <div className="world" dir="rtl">
      <aside className="manifest" aria-hidden="true">
        <div className="mf-word">Voicy</div>
        <p>רשת חברתית בלי תמונות.<br />רק קולות.</p>
        <ul>
          <li><b>30</b> שניות לכל קול</li>
          <li><b>7</b> פילטרים קוליים</li>
          <li><b>24</b> שעות לכל רגע</li>
        </ul>
      </aside>
      <div className="frame">
        <main className={cx("view", `view-${tab}`)} inert={covering ? true : undefined}>
          {tab === "home" && <Home ring={<MomentsRing byUser={moments} />} />}
          {tab === "explore" && <Explore />}
          {tab === "inbox" && <Inbox />}
          {tab === "me" && <ProfileView />}
        </main>

        <nav className={cx("dock", tab === "home" && "dock-glass")} aria-label="ניווט">
          <NavBtn on={tab === "home"} onClick={() => (tab === "home" ? app.bump() : app.setTab("home"))} icon={I.home} label="בית" />
          <NavBtn on={tab === "explore"} onClick={() => app.setTab("explore")} icon={I.explore} label="גלו" />
          <button className="dock-rec" onClick={record} aria-label="הקלטת קול חדש">
            <span>{I.mic}</span>
          </button>
          <NavBtn on={tab === "inbox"} onClick={() => (app.user ? app.setTab("inbox") : app.requireAuth("כדי לשלוח הודעות צריך חשבון"))} icon={I.inbox} label="הודעות" badge={unread.notes + unread.msgs} />
          <NavBtn on={tab === "me"} onClick={() => app.setTab("me")} icon={I.me} label="אני" />
        </nav>

        {app.stack.map((o, i) => (
          <Layer key={i} o={o} top={o === top} moments={moments} />
        ))}
      </div>
    </div>
  );
}

function NavBtn({ on, onClick, icon, label, badge }: { on: boolean; onClick: () => void; icon: React.ReactNode; label: string; badge?: number }) {
  return (
    <button className={cx("navb", on && "on")} onClick={onClick} aria-current={on ? "page" : undefined}>
      <span className="navb-i">
        {icon}
        {!!badge && <i className="badge">{badge > 9 ? "9+" : badge}</i>}
      </span>
      <small>{label}</small>
    </button>
  );
}

function Layer({ o, top, moments }: { o: Overlay; top: boolean; moments: ReturnType<typeof useMoments> }) {
  const app = useApp();
  const close = app.close;
  const body = (() => {
    switch (o.kind) {
      case "record":
        return <RecorderScreen target={o.target} onClose={close} />;
      case "reply":
        return <RepliesSheet post={o.post} onClose={close} />;
      case "profile":
        return <ProfileView userId={o.userId} onBack={close} />;
      case "player":
        return (
          <div className="player-ov">
            <VoiceStack
              posts={o.posts}
              startIndex={o.index}
              header={
                <div className="home-top">
                  <div className="ov-bar">
                    <button className="iconbtn glass" onClick={close} aria-label="חזרה">{I.back}</button>
                    {o.title && <b>{o.title}</b>}
                    <span style={{ width: 40 }} />
                  </div>
                </div>
              }
            />
          </div>
        );
      case "moments":
        return <MomentsViewer byUser={moments} userIds={o.userIds} index={o.index} onClose={close} />;
      case "chat":
        return app.user ? <Chat userId={o.userId} onClose={close} /> : null;
      case "edit":
        return <EditProfile onClose={close} welcome={o.welcome} />;
      case "auth":
        return <AuthSheet reason={o.reason} onClose={close} />;
    }
  })();
  const sheet = o.kind === "auth" || o.kind === "reply" || o.kind === "edit";
  return (
    <div className={cx("layer", sheet ? "layer-sheet" : "layer-full", o.kind === "profile" && "layer-page")} inert={top ? undefined : true}>
      {body}
    </div>
  );
}
