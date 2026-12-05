/**
 * Cloudflare Pages Function — تعمل على الجذر "/" فقط (انظر _routes.json)
 * تحوّل /?sora_id=N (مع أو بدون language_id) إلى /surah/N/ بحالة 301.
 * بديل خادمي احترافي للتحويل الذي يقوم به assets/app.js على الاستضافات الثابتة.
 */
export async function onRequest(context) {
  const url = new URL(context.request.url);

  if (url.pathname !== '/') return context.next();

  const raw = url.searchParams.get('sora_id');
  if (raw && /^\d{1,3}$/.test(raw)) {
    const n = Number(raw);
    if (n >= 1 && n <= 114) {
      const target = new URL('/surah/' + n + '/', url.origin);
      return Response.redirect(target.toString(), 301);
    }
  }

  return context.next();
}
