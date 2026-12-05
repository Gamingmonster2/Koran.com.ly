/**
 * تدقيق الموقع المبني محلياً أو على معاينة.
 * الاستخدام: node scripts/check.mjs [baseUrl]   (افتراضي http://localhost:4173)
 *
 * يفحص:
 *  - كل روابط sitemap تعطي 200
 *  - title + h1 واحد + canonical ذاتي
 *  - الصور المحلية /media/* موجودة (ولا صور مكسورة حرجة)
 *  - عدد الآيات في صفحات السور
 *  - تحويلات ?sora_id= إلى /surah/N/
 *  - 404 حقيقي + noindex
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = (process.argv[2] || 'http://localhost:4173').replace(/\/+$/, '');
const SITE_ORIGIN = 'https://koran.com.ly';
const ROOT = path.resolve(import.meta.dirname, '..');

let failures = 0;
const fail = (message) => { failures += 1; console.error('FAIL: ' + message); };

async function get(url, options = {}) {
  const res = await fetch(url, { redirect: 'manual', ...options });
  const body = await res.text();
  return { res, body };
}

function canonicalOf(html) {
  return (html.match(/rel="canonical" href="([^"]+)"/) || [])[1] || '';
}
function h1Count(html) {
  return (html.match(/<h1[\s>]/g) || []).length;
}

const inventory = JSON.parse(await readFile(path.join(ROOT, 'data', 'inventory.json'), 'utf8'));
const ayatByN = new Map(inventory.surahs.map((s) => [s.n, s.ayat]));

async function checkPage(loc, base) {
  const parsed = new URL(loc);
  const route = parsed.pathname;
  const local = base + route;
  const { res, body } = await get(local);

  if (res.status !== 200) return fail(`status ${res.status} :: ${decodeURIComponent(route)}`);
  if (!/<title>[^<]+<\/title>/.test(body)) fail(`empty title :: ${decodeURIComponent(route)}`);
  if (h1Count(body) !== 1) fail(`h1 count ${h1Count(body)} :: ${decodeURIComponent(route)}`);

  const expectedCanon = SITE_ORIGIN + route;
  if (canonicalOf(body) !== expectedCanon) {
    fail(`canonical mismatch :: ${decodeURIComponent(route)} -> ${canonicalOf(body)}`);
  }
  if (!/assets\/app\.js/.test(body)) fail(`missing app.js :: ${decodeURIComponent(route)}`);

  // الصور المحلية
  const media = new Set();
  for (const m of body.matchAll(/(?:src|srcset|href)="(\/media\/[^"\s,]+)/g)) {
    media.add(m[1]);
  }
  for (const src of media) {
    const { res: imgRes } = await get(base + src);
    if (imgRes.status !== 200) fail(`broken image ${src} :: ${decodeURIComponent(route)}`);
  }

  // عدد الآيات في صفحات السور
  const surahMatch = route.match(/^\/surah\/(\d+)\/$/);
  if (surahMatch) {
    const n = Number(surahMatch[1]);
    const ayat = (body.match(/class="ayah"/g) || []).length;
    const expectedAyat = ayatByN.get(n);
    if (ayat !== expectedAyat) fail(`surah ${n} ayat=${ayat} expected=${expectedAyat}`);
    if (!/class="quran-audio"/.test(body)) fail(`surah ${n} missing audio`);
    if (!/data-share/.test(body)) fail(`surah ${n} missing share`);
  }
}

async function main() {
  console.log('checking ' + BASE);

  const { res, body: sitemap } = await get(BASE + '/sitemap.xml');
  if (res.status !== 200) throw new Error('sitemap.xml not reachable (' + res.status + ')');
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  console.log('sitemap urls: ' + locs.length);

  const queue = [...locs];
  await Promise.all(
    Array.from({ length: Math.min(8, queue.length) }, async () => {
      while (queue.length) await checkPage(queue.shift(), BASE);
    })
  );

  // تحويلات query للسور
  for (const n of [1, 2, 9, 36, 57, 112, 114]) {
    for (const lang of [1, 2, 3]) {
      const url = `${BASE}/?language_id=${lang}&sora_id=${n}`;
      const { res: r } = await get(url);
      const location = r.headers.get('location') || '';
      if (r.status !== 301) fail(`query redirect status ${r.status} :: lang=${lang} sora=${n}`);
      else if (new URL(location, BASE).pathname !== `/surah/${n}/`) {
        fail(`query redirect target ${location} :: lang=${lang} sora=${n}`);
      }
    }
  }

  // 404
  const { res: r404, body: b404 } = await get(BASE + '/__definitely_missing__/');
  if (r404.status !== 404) fail('custom 404 status is ' + r404.status);
  if (!/name="robots" content="noindex/.test(b404)) fail('404 page missing noindex');

  // الرئيسية
  const { body: home } = await get(BASE + '/');
  if ((home.match(/class="surah-card"/g) || []).length !== 114) fail('home surah cards != 114');
  if (!/<img[^>]+src="\/media\//.test(home)) fail('home has no local images');
  if (!/name="twitter:card"/.test(home)) fail('home missing twitter card');

  if (failures) {
    console.error('\nRESULT: ' + failures + ' failure(s)');
    process.exitCode = 1;
  } else {
    console.log(`RESULT: OK — ${locs.length} pages, images, ${inventory.surahs.length} surahs, redirects, 404 all pass`);
  }
}

main().catch((error) => {
  console.error('CHECK CRASHED:', error.message);
  process.exitCode = 1;
});
