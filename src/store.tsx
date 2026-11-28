import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { toast } from "sonner";
import { supabase } from "./supabase";
import type { Post, Profile } from "./lib";
import type { RecTarget } from "./Recorder";
import { player } from "./audio";

export type Tab = "home" | "explore" | "inbox" | "me";

export type Overlay =
  | { kind: "record"; target: RecTarget }
  | { kind: "reply"; post: Post }
  | { kind: "profile"; userId: string }
  | { kind: "player"; posts: Post[]; index: number; title?: string }
  | { kind: "moments"; userIds: string[]; index: number }
  | { kind: "chat"; userId: string }
  | { kind: "edit"; welcome?: boolean }
  | { kind: "auth"; reason?: string };

interface Ctx {
  user: User | null;
  ready: boolean;
  me: Profile | null;
  refreshMe: () => Promise<void>;
  profiles: Record<string, Profile>;
  loadProfiles: (ids: string[]) => Promise<void>;
  liked: Set<string>;
  loadLikes: (postIds: string[]) => Promise<void>;
  toggleLike: (p: Post) => Promise<boolean | null>;
  following: Set<string>;
  toggleFollow: (userId: string) => Promise<void>;
  blocked: Set<string>;
  block: (userId: string) => Promise<void>;
  saved: Set<string>;
  toggleSave: (postId: string) => Promise<void>;
  heard: Record<string, number>;
  markHeard: (postId: string, pos: number, done: boolean) => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  stack: Overlay[];
  open: (o: Overlay) => void;
  close: () => void;
  requireAuth: (reason?: string) => boolean;
  bumped: number;
  bump: () => void;
  likeDelta: Record<string, number>;
}

const C = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(C);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [likeDelta, setLikeDelta] = useState<Record<string, number>>({});
  const [following, setFollowing] = useState<Set<string>>(new Set());
  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [heard, setHeard] = useState<Record<string, number>>({});
  const [tab, setTab] = useState<Tab>("home");
  const [stack, setStack] = useState<Overlay[]>([]);
  const [bumped, setBumped] = useState(0);
  const pending = useRef(new Set<string>());
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_e, s) => {
      setUser(s?.user ?? null);
      setReady(true);
    });
    const t = setTimeout(() => setReady(true), 1500);
    return () => {
      clearTimeout(t);
      data.subscription.unsubscribe();
    };
  }, []);

  const refreshMe = useCallback(async () => {
    if (!user) return setMe(null);
    const { data } = await supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle();
    setMe(data ?? null);
    if (data) setProfiles((p) => ({ ...p, [data.user_id]: data }));
  }, [user]);

  useEffect(() => {
    if (!user) {
      setMe(null);
      setFollowing(new Set());
      setBlocked(new Set());
      setSaved(new Set());
      setLiked(new Set());
      setHeard({});
      return;
    }
    refreshMe();
    (async () => {
      const [f, b, s, h] = await Promise.all([
        supabase.from("followers").select("following_id").eq("follower_id", user.id).limit(2000),
        supabase.from("user_blocks").select("blocked_id").eq("blocker_id", user.id),
        supabase.from("bookmarks").select("post_id").eq("user_id", user.id).limit(1000),
        supabase.from("post_plays").select("post_id, position_seconds, completed_at").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(800),
      ]);
      setFollowing(new Set((f.data ?? []).map((r) => r.following_id)));
      setBlocked(new Set((b.data ?? []).map((r) => r.blocked_id)));
      setSaved(new Set((s.data ?? []).map((r) => r.post_id)));
      const H: Record<string, number> = {};
      for (const r of h.data ?? []) H[r.post_id] = r.completed_at ? -1 : r.position_seconds;
      setHeard(H);
    })();
  }, [user, refreshMe]);

  const loadProfiles = useCallback(async (ids: string[]) => {
    const need = [...new Set(ids)].filter((i) => i && !profilesRef.current[i] && !pending.current.has(i));
    if (!need.length) return;
    need.forEach((i) => pending.current.add(i));
    const { data } = await supabase.from("profiles").select("*").in("user_id", need);
    if (data?.length) setProfiles((p) => ({ ...p, ...Object.fromEntries(data.map((d) => [d.user_id, d])) }));
  }, []);

  const loadLikes = useCallback(
    async (postIds: string[]) => {
      if (!user || !postIds.length) return;
      const { data } = await supabase.from("post_likes").select("post_id").eq("user_id", user.id).in("post_id", postIds.slice(0, 200));
      if (data?.length) setLiked((s) => new Set([...s, ...data.map((d) => d.post_id)]));
    },
    [user],
  );

  /* Overlays live in browser history, so the phone's back button closes them. */
  const depth = useRef(0);
  const open = useCallback((o: Overlay) => {
    setStack((s) => [...s, o]);
    depth.current++;
    try {
      history.pushState({ voicy: depth.current }, "");
    } catch {}
  }, []);
  const close = useCallback(() => {
    if (depth.current > 0) history.back();
    else setStack((s) => s.slice(0, -1));
  }, []);
  useEffect(() => {
    const onPop = () => {
      if (depth.current > 0) {
        depth.current--;
        setStack((s) => s.slice(0, -1));
      }
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  const requireAuth = useCallback(
    (reason?: string) => {
      if (user) return true;
      open({ kind: "auth", reason });
      return false;
    },
    [user, open],
  );

  const toggleLike = useCallback(
    async (p: Post) => {
      if (!requireAuth("כדי לאהוב קולות צריך חשבון")) return null;
      const on = liked.has(p.id);
      setLiked((s) => {
        const n = new Set(s);
        on ? n.delete(p.id) : n.add(p.id);
        return n;
      });
      setLikeDelta((d) => ({ ...d, [p.id]: (d[p.id] ?? 0) + (on ? -1 : 1) }));
      const r = on
        ? await supabase.from("post_likes").delete().eq("post_id", p.id).eq("user_id", user!.id)
        : await supabase.from("post_likes").insert({ post_id: p.id, user_id: user!.id });
      if (r.error) {
        setLiked((s) => {
          const n = new Set(s);
          on ? n.add(p.id) : n.delete(p.id);
          return n;
        });
        setLikeDelta((d) => ({ ...d, [p.id]: (d[p.id] ?? 0) + (on ? 1 : -1) }));
        toast.error("הלייק לא נשמר. נסו שוב.");
      }
      return !on;
    },
    [liked, user, requireAuth],
  );

  const toggleFollow = useCallback(
    async (uid: string) => {
      if (!requireAuth("כדי לעקוב צריך חשבון") || uid === user!.id) return;
      const on = following.has(uid);
      setFollowing((s) => {
        const n = new Set(s);
        on ? n.delete(uid) : n.add(uid);
        return n;
      });
      const r = on
        ? await supabase.from("followers").delete().eq("follower_id", user!.id).eq("following_id", uid)
        : await supabase.from("followers").insert({ follower_id: user!.id, following_id: uid });
      if (r.error) {
        toast.error("המעקב לא נשמר.");
        setFollowing((s) => {
          const n = new Set(s);
          on ? n.add(uid) : n.delete(uid);
          return n;
        });
      }
    },
    [following, user, requireAuth],
  );

  const block = useCallback(
    async (uid: string) => {
      if (!requireAuth() || uid === user!.id) return;
      const { error } = await supabase.from("user_blocks").insert({ blocker_id: user!.id, blocked_id: uid });
      if (error) return void toast.error("החסימה לא נשמרה.");
      setBlocked((s) => new Set([...s, uid]));
      toast.success("חסמתם את הקול הזה. לא תשמעו אותו יותר.");
    },
    [user, requireAuth],
  );

  const toggleSave = useCallback(
    async (postId: string) => {
      if (!requireAuth("כדי לשמור צריך חשבון")) return;
      const on = saved.has(postId);
      setSaved((s) => {
        const n = new Set(s);
        on ? n.delete(postId) : n.add(postId);
        return n;
      });
      const r = on
        ? await supabase.from("bookmarks").delete().eq("post_id", postId).eq("user_id", user!.id)
        : await supabase.from("bookmarks").insert({ post_id: postId, user_id: user!.id });
      if (r.error) toast.error("השמירה נכשלה.");
      else if (!on) toast("נשמר לאוסף שלכם");
    },
    [saved, user, requireAuth],
  );

  const lastWrite = useRef<Record<string, number>>({});
  const markHeard = useCallback(
    (postId: string, pos: number, done: boolean) => {
      setHeard((h) => (h[postId] === -1 ? h : { ...h, [postId]: done ? -1 : pos }));
      if (!user) return;
      const now = Date.now();
      if (!done && now - (lastWrite.current[postId] ?? 0) < 5000) return;
      lastWrite.current[postId] = now;
      supabase
        .from("post_plays")
        .upsert(
          { user_id: user.id, post_id: postId, position_seconds: Math.round(pos), completed_at: done ? new Date().toISOString() : null },
          { onConflict: "user_id,post_id" },
        )
        .then(() => {});
    },
    [user],
  );

  const bump = useCallback(() => setBumped((b) => b + 1), []);

  const value = useMemo<Ctx>(
    () => ({
      user, ready, me, refreshMe, profiles, loadProfiles, liked, loadLikes, toggleLike, following, toggleFollow,
      blocked, block, saved, toggleSave, heard, markHeard, tab, setTab, stack, open, close, requireAuth, bumped, bump, likeDelta,
    }),
    [user, ready, me, refreshMe, profiles, loadProfiles, liked, loadLikes, toggleLike, following, toggleFollow, blocked, block, saved, toggleSave, heard, markHeard, tab, stack, open, close, requireAuth, bumped, bump, likeDelta],
  );
  return <C.Provider value={value}>{children}</C.Provider>;
}

/** Re-render on every player event. */
export function usePlayer() {
  const [, set] = useState(0);
  useEffect(() => player.subscribe(() => set((n) => n + 1)), []);
  return player;
}
