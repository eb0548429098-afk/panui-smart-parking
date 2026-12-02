# פנוי · Panui — אתר הפרויקט

אתר סטטי בן 4 עמודים לפרויקט "פנוי": חיישן מצלמה בתחתית כל חניה + אפליקציה שמראה חניות פנויות בזמן אמת.

## עמודים
| קובץ | תוכן |
|---|---|
| `index.html` | בית – הבעיה, הנתונים, הפתרון, 4 שלבים, ערך לעירייה |
| `technology.html` | אנטומיית החיישן (אינטראקטיבי), זרימת נתונים, פרטיות, השוואת חלופות, אתגרים, אבטחת IoT |
| `app.html` | סימולציה חיה של האפליקציה, יכולות, הדמיית מסך, סטאק טכנולוגי |
| `plan.html` | מפת דרכים, הערכת עלויות, מודל עסקי, שאלות נפוצות, טופס יצירת קשר |

## הרצה מקומית
```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```
ואז לפתוח http://localhost:8080 . השרת המקומי שולח את אותן כותרות אבטחה כמו בייצור.

## אבטחה – מה כבר בנוי
- **CSP קשוח** (גם כ־meta בכל עמוד וגם בכותרות השרת): רק קבצים מאותו דומיין, בלי סקריפטים/סגנונות inline, בלי eval, `object-src 'none'`, `frame-ancestors 'none'`.
- **אפס תלויות צד שלישי** – אין CDN, אין גופנים חיצוניים, אין אנליטיקס. אין מה לחטוף בשרשרת האספקה.
- **כותרות אבטחה** מוכנות ל־Netlify/Cloudflare (`_headers`), Apache (`.htaccess`), IIS/Azure (`web.config`), Vercel (`vercel.json`): HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP/CORP/COEP.
- **JavaScript בטוח**: `'use strict'`, כל הפלט דרך `textContent` / `createElementNS` – אף פעם לא `innerHTML`, כך שאין XSS מבוסס DOM.
- **טופס יצירת קשר**: ולידציה עם רשימות היתר, הגבלות אורך, ניקוי תווי בקרה ותווי bidi, הסרת `<>`, Honeypot נגד בוטים, מלכודת זמן, הגבלת קצב, ושליחה רק לאותו origin (`fetch` עם `redirect: 'error'` ו־timeout).
- **פרטיות**: הטופס במצב הדגמה – שום מידע לא נשלח. `security.txt` ו־`robots.txt` כלולים.

## לפני עלייה לאוויר
1. להחליף את כתובת ה־Contact ב־`.well-known/security.txt` לכתובת אמיתית.
2. אם מחברים שרת לטופס – להגדיר `data-endpoint="/api/contact"` על ה־`<form>` ב־`plan.html`, ו**בצד השרת** לבצע שוב את כל הבדיקות: ולידציה, הגבלת קצב לפי IP, CAPTCHA ידידותי (למשל Turnstile – יחייב עדכון CSP), שמירה מוצפנת ומדיניות מחיקה.
3. להפעיל HTTPS (Let's Encrypt / הפלטפורמה) ולבדוק ב־https://securityheaders.com וב־https://observatory.mozilla.org .

## תמונות
כל התמונות ב־`assets/img` נוצרו ב־Magnific (הדמיות AI). יצירת וידאו ב־Magnific דורשת מנוי בתשלום, ולכן ה־Hero מונפש ב־CSS (תנועת Ken Burns + סריקה) במקום סרטון.
