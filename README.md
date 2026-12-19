# Voicy

רשת חברתית שכולה קול. בלי תמונות ובלי וידאו, רק הקלטות קוליות.

האפליקציה היא אתר (PWA) שאפשר להתקין על מסך הבית בטלפון. היא רצה ב-GitHub Pages, והנתונים שמורים ב-Supabase. שני השירותים חינמיים.

## הפעלה בפעם הראשונה

**1. מסד הנתונים (Supabase)**
1. נכנסים ל-[supabase.com](https://supabase.com) ← New project.
2. בפרויקט: **SQL Editor** ← New query ← מדביקים את כל התוכן של [`supabase/schema.sql`](supabase/schema.sql) ← **Run**.
3. **Authentication ← Sign In / Providers ← Email**: מומלץ לכבות את **Confirm email**. בלי זה כל נרשם יקבל מייל אישור, ושירות המייל החינמי של Supabase מוגבל לכמה מיילים בשעה.
4. **Authentication ← URL Configuration**: ב-Site URL מכניסים `https://alonmeller.github.io/voicy/`.
5. **Project Settings ← API**: מעתיקים את **Project URL** ואת המפתח **anon / publishable**.

**עדכון אבטחה (דצמבר 2026):** אם מסד הנתונים הוקם לפני כן, מריצים פעם אחת ב-SQL Editor את [`supabase/fix-2026-12-private-messages.sql`](supabase/fix-2026-12-private-messages.sql). הוא מעביר את ההודעות הקוליות לאחסון פרטי, ומונע שינוי של הודעות של אחרים.

**2. החיבור (GitHub)**
1. במאגר: **Settings ← Secrets and variables ← Actions ← New repository secret**, ומוסיפים שניים:
   - `VITE_SUPABASE_URL` עם ה-Project URL
   - `VITE_SUPABASE_ANON_KEY` עם המפתח
2. **Settings ← Pages**: תחת Source בוחרים **GitHub Actions**.
3. **Actions ← Deploy ← Run workflow**.

אחרי כדקה האתר באוויר: `https://alonmeller.github.io/voicy/`

כל שינוי שנדחף ל-`main` עולה לאוויר לבד.

## כניסה עם Google (אופציונלי)
1. ב-Supabase: Authentication ← Providers ← Google, ומדביקים Client ID ו-Secret מ-Google Cloud.
2. ב-GitHub: Settings ← Secrets and variables ← Actions ← **Variables** ← `VITE_GOOGLE_AUTH` = `1`.

## פיתוח מקומי
```bash
npm install
echo "VITE_SUPABASE_URL=...\nVITE_SUPABASE_ANON_KEY=..." > .env.local
npm run dev
```

## מבנה
| קובץ | תפקיד |
|---|---|
| `src/App.tsx` | מעטפת, ניווט, שכבות, קישורים ישירים |
| `src/Feed.tsx` | פיד אנכי במסך מלא, כתוביות קריוקי, לייק בהקשה כפולה |
| `src/Recorder.tsx` | הקלטה (החזקה או הקשה), כתוביות חיות, 7 פילטרים קוליים |
| `src/Social.tsx` | תגובות קוליות ורגעים של 24 שעות |
| `src/Explore.tsx` | גילוי, חיפוש בתוך מה שנאמר, תגיות |
| `src/Profile.tsx` | פרופיל, עריכה, קבלת פנים לנרשמים חדשים |
| `src/Inbox.tsx` | הודעות קוליות פרטיות ופעילות |
| `src/audio.ts` | נגן, מקליט, פילטרים, קידוד WAV |
| `supabase/schema.sql` | כל מסד הנתונים: טבלאות, הרשאות, אחסון והתראות |
