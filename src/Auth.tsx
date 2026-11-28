import { useState } from "react";
import { toast } from "sonner";
import { googleEnabled, supabase } from "./supabase";
import { Aura } from "./Aura";
import { I } from "./icons";

export function AuthSheet({ reason, onClose }: { reason?: string; onClose: () => void }) {
  const [mode, setMode] = useState<"up" | "in">("up");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const google = async () => {
    setBusy(true);
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
    if (error) {
      setBusy(false);
      toast.error("ההתחברות עם Google נכשלה.");
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const em = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(em)) return setErr("כתובת המייל לא נראית תקינה.");
    if (pass.length < 6) return setErr("סיסמה של 6 תווים לפחות.");
    setBusy(true);
    if (mode === "up") {
      const { data, error } = await supabase.auth.signUp({ email: em, password: pass, options: { emailRedirectTo: location.origin + location.pathname } });
      setBusy(false);
      if (error) return setErr(/registered|exists/i.test(error.message) ? "כבר יש חשבון עם המייל הזה. נסו להתחבר." : "ההרשמה נכשלה. נסו שוב.");
      if (!data.session) return setSent(true);
      onClose();
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: em, password: pass });
      setBusy(false);
      if (error) return setErr(/confirm/i.test(error.message) ? "צריך קודם לאשר את המייל ששלחנו לכם." : "המייל או הסיסמה לא נכונים.");
      onClose();
    }
  };

  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div className="sheet auth" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="התחברות">
        <div className="auth-art">
          <Aura seed="voicy-welcome" className="auth-aura" />
          <div className="auth-word">Voicy</div>
        </div>
        {sent ? (
          <>
            <h2>בדקו את המייל.</h2>
            <p className="auth-sub">שלחנו קישור אישור ל-{email}. לחצו עליו, וחזרו לכאן כדי להתחבר.</p>
            <button className="btn ghost wide" onClick={() => { setSent(false); setMode("in"); }}>להתחברות</button>
          </>
        ) : (
          <>
            <h2>{reason ?? "תנו לעולם לשמוע אתכם."}</h2>
            <p className="auth-sub">רשת חברתית שכולה קול. בלי תמונות ובלי וידאו, רק מה שיש לכם להגיד.</p>
            {googleEnabled && (
              <button className="btn light wide" onClick={google} disabled={busy}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h6a5 5 0 0 1-2.2 3.3v2.8h3.6c2-1.9 3.2-4.7 3.2-8.1z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.4-2.7l-3.6-2.8c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2v2.9A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.7 14a6.6 6.6 0 0 1 0-4.2V7H2a11 11 0 0 0 0 10z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2 7l3.7 2.8C6.6 7.3 9.1 5.4 12 5.4z"/></svg>
                המשך עם Google
              </button>
            )}
            <form className="auth-btns" onSubmit={submit}>
              <label className="fld"><span>מייל</span><input type="email" dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
              <label className="fld"><span>סיסמה</span><input type="password" dir="ltr" autoComplete={mode === "up" ? "new-password" : "current-password"} value={pass} onChange={(e) => setPass(e.target.value)} placeholder="לפחות 6 תווים" /></label>
              {err && <p className="err">{err}</p>}
              <button className="btn hot wide" type="submit" disabled={busy}>{busy ? <span className="loader sm" /> : I.check} {mode === "up" ? "יצירת חשבון" : "כניסה"}</button>
              <button type="button" className="linkbtn" onClick={() => { setMode(mode === "up" ? "in" : "up"); setErr(null); }}>
                {mode === "up" ? "כבר יש לכם חשבון? התחברו" : "אין לכם חשבון? הירשמו"}
              </button>
            </form>
          </>
        )}
        <p className="fine">ההרשמה פירושה הסכמה לכללי הקהילה: מכבדים, לא מטרידים, לא מעלים קולות של אחרים בלי רשות.</p>
      </div>
    </div>
  );
}
