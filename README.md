# القران الكريم مكتوب — نسخة ثابتة (Static)

نسخة ثابتة كاملة من موقع **koran.com.ly** تحفظ كل الروابط الأصلية، تعمل على أي استضاق ثابت (Cloudflare Pages / Netlify / Vercel / أي مجلد).

**154 صفحة:** الرئيسية + فهرس السور + **114 سورة** + **23 مقال** + **5 صفحات** + **10 تصنيفات** + 404.

---

## المحتوى
- **المصحف:** 114 سورة / **6236 آية** — نص عثماني + ترجمة إنجليزية (Sahih International).
- **المقالات/الصفحات:** نفس المسارات الأصلية، نص كامل، صورة بارزة، تاريخ، تصنيفات.
- **الصور:** محلية في `src/media/` → `dist/media/`.
- **الصوت:** مشغل تلاوة مشاري العفاسي للسور + المشغلات الأصلية داخل المقالات.
- **المشاركة:** واتساب / تيليجرام / X / نسخ الرابط (لكل صفحة وآية).

## التشغيل
```bash
npm run build   # بناء dist/
npm run serve   # معاينة محلية http://localhost:4173
npm run check   # تدقيق 154 رابط + الصور + التحويلات + 404
npm run extract # إعادة الاستخراج من الموقع القديم (wp-json)
npm run content # إعادة جلب المحتوى الكامل
```
> البناء لا يتصل بالشبكة. كل البيانات محفوظة في `data/`.

## سياسة الروابط
- مسارات المقالات/الصفحات/التصنيفات **محفوظة حرفياً** (عربية/مشفّرة).
- السور القديمة `/?sora_id=N` (+`language_id`) → **301** إلى `/surah/N/`.
- النشر على Cloudflare Pages يحتاج `dist/` + مجلد `functions/` للتحويل الخادمي.

## البنية
```
data/            inventory.json, content.json, quran/ar.json, quran/en.json, old-urls.csv, redirects.json
scripts/         extract.mjs, fetch-content.mjs, build.mjs, check.mjs, serve.mjs
src/             style.css, app.js, cf-function.js, media/
dist/            المخرجات الثابتة
functions/       Cloudflare Pages functions
```

## المصادر والحقوق
- النص القرآني العثماني: من `api.alquran.cloud`.
- الترجمة الإنجليزية: **Sahih International** (حقوقها لجهة إصدارها) — معروضة للعرض القرائي.
- التلاوة: `cdn.islamic.network`.
- المحتوى المنقول من koran.com.ly يبقى من حق مالكيه.
