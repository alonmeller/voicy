/* Shown only while the site is not yet connected to a Supabase project. */
export function Setup() {
  return (
    <div className="world" dir="rtl">
      <div className="setup">
        <div className="mf-word">Voicy</div>
        <h1>כמעט באוויר.</h1>
        <p>האתר עלה, אבל עוד לא מחובר למסד נתונים. שלושה צעדים, פעם אחת:</p>
        <ol>
          <li>ב-Supabase: SQL Editor ← מדביקים את <code>supabase/schema.sql</code> ← Run.</li>
          <li>ב-GitHub: Settings ← Secrets and variables ← Actions ← מוסיפים <code>VITE_SUPABASE_URL</code> ו-<code>VITE_SUPABASE_ANON_KEY</code>.</li>
          <li>ב-GitHub: Actions ← Deploy ← Run workflow.</li>
        </ol>
        <p className="setup-fine">הפירוט המלא נמצא בקובץ README במאגר.</p>
      </div>
    </div>
  );
}
