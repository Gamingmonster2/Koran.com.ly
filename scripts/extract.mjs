/**
 * استخراج جرد الموقع القديم koran.com.ly
 * - المقالات والصفحات والتصنيفات من WP REST API
 * - فهرس السور الـ 114 وأسماؤها العربية والإنجليزية وعدد الآيات
 * - توليد old-urls.csv و redirects.json
 *
 * لا يبني الموقع. يعمل مرة واحدة (أو بـ --force) ويحفظ النتيجة في data/.
 */
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';

const ORIGIN = 'https://koran.com.ly';
const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const FORCE = process.argv.includes('--force');

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  raquo: '»', laquo: '«', hellip: '…', ndash: '–', mdash: '—',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', times: '×', middot: '·',
};

function decodeEntities(input) {
  return String(input ?? '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, ent) => {
    if (ent[0] === '#') {
      const isHex = ent[1] === 'x' || ent[1] === 'X';
      const code = parseInt(ent.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return NAMED[ent] ?? m;
  });
}

function stripTags(html) {
  return decodeEntities(String(html ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function toPath(link) {
  if (!link) return '/';
  let p;
  try {
    p = new URL(link, ORIGIN).pathname;
  } catch {
    p = link;
  }
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep encoded */
  }
  if (!p.startsWith('/')) p = '/' + p;
  if (!p.endsWith('/') && !p.includes('.')) p += '/';
  return p;
}

function csvCell(value) {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(url, { tries = 4, timeoutMs = 90000 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= tries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'user-agent': 'koran-migration/1.0 (+structure build)' },
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } catch (error) {
      lastError = error;
      if (attempt < tries) await sleep(700 * attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('فشل الطلب ' + url + ' :: ' + lastError?.message);
}

async function requestJson(url) {
  const text = await request(url);
  return JSON.parse(text);
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function fetchPosts() {
  const items = await requestJson(
    `${ORIGIN}/wp-json/wp/v2/posts?per_page=100&_fields=id,slug,link,title,date,categories`
  );
  return items.map((p) => ({
    id: p.id,
    path: toPath(p.link),
    title: stripTags(p.title?.rendered),
    date: p.date,
    categoryIds: p.categories ?? [],
  }));
}

async function fetchPages() {
  const items = await requestJson(
    `${ORIGIN}/wp-json/wp/v2/pages?per_page=100&_fields=id,slug,link,title,date,parent`
  );
  return items.map((p) => ({
    id: p.id,
    path: toPath(p.link),
    title: stripTags(p.title?.rendered),
    date: p.date,
    parent: p.parent ?? 0,
  }));
}

async function fetchCategories() {
  const items = await requestJson(
    `${ORIGIN}/wp-json/wp/v2/categories?per_page=100&_fields=id,slug,link,name,parent,count`
  );
  return items.map((c) => ({
    id: c.id,
    path: toPath(c.link),
    name: stripTags(c.name),
    parent: c.parent ?? 0,
    count: c.count ?? 0,
  }));
}

function parseSurahHeading(html) {
  const raw = (html.match(/<h2 class="sora_title">([\s\S]*?)<\/h2>/) || [])[1] || '';
  const text = stripTags(raw);
  const after = text.split('»').pop().trim();
  const splitAt = after.lastIndexOf(' - ');
  if (splitAt === -1) return { nameEn: after, nameAr: '' };
  return {
    nameEn: after.slice(0, splitAt).trim(),
    nameAr: after.slice(splitAt + 3).trim(),
  };
}

async function fetchSurahs() {
  const cacheFile = path.join(DATA_DIR, 'surahs.json');
  if (!FORCE) {
    try {
      const cached = JSON.parse(await readFile(cacheFile, 'utf8'));
      if (Array.isArray(cached.surahs) && cached.surahs.length === 114) {
        console.log('surahs: cached (' + cached.surahs.length + ')');
        return cached.surahs;
      }
    } catch {
      /* no cache */
    }
  }

  const home = await request(ORIGIN + '/');
  const linkRe = /<a href="https:\/\/koran\.com\.ly\/\?language_id=1(?:&amp;|&)sora_id=(\d+)"[^>]*>([^<]+)<\/a>/g;
  const list = new Map();
  for (const m of home.matchAll(linkRe)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 114) list.set(n, decodeEntities(m[2]).trim());
  }
  if (list.size !== 114) {
    throw new Error('عدد السور في الصفحة الرئيسية غير متوقع: ' + list.size);
  }

  const numbers = Array.from({ length: 114 }, (_, i) => i + 1);
  const surahs = await mapLimit(numbers, 5, async (n) => {
    const html = await request(`${ORIGIN}/?language_id=1&sora_id=${n}`);
    const heading = parseSurahHeading(html);
    // يظهر اسم السورة مرتين لكل آية (عربي + ترجمة) داخل الصفحة
    const spans = (html.match(/class="sora_name_by_sora"/g) || []).length;
    const ayat = spans ? Math.round(spans / 2) : 0;
    return {
      n,
      path: `/surah/${n}/`,
      nameAr: heading.nameAr || '',
      nameEn: heading.nameEn || list.get(n) || '',
      ayat,
    };
  });

  const missingArabic = surahs.filter((s) => !s.nameAr);
  const missingAyat = surahs.filter((s) => !s.ayat);
  if (missingArabic.length || missingAyat.length) {
    throw new Error(
      'بيانات سور ناقصة: أسماء=' + missingArabic.length + ' آيات=' + missingAyat.length
    );
  }

  const totalAyat = surahs.reduce((sum, s) => sum + s.ayat, 0);
  if (totalAyat !== 6236) {
    throw new Error('مجموع الآيات غير متوقع: ' + totalAyat + ' (المتوقع 6236)');
  }
  console.log('surahs: ' + surahs.length + ' | ayat total: ' + totalAyat);

  await writeFile(
    cacheFile,
    JSON.stringify({ extractedAt: new Date().toISOString(), totalAyat, surahs }, null, 2),
    'utf8'
  );
  return surahs;
}

async function main() {
  await mkdir(DATA_DIR, { recursive: true });

  console.log('fetching posts/pages/categories ...');
  const [posts, pages, categories] = await Promise.all([
    fetchPosts(),
    fetchPages(),
    fetchCategories(),
  ]);
  console.log('posts: ' + posts.length + ' | pages: ' + pages.length + ' | categories: ' + categories.length);

  console.log('fetching 114 surah headings (first run may take ~1 min) ...');
  const surahs = await fetchSurahs();

  const catById = new Map(categories.map((c) => [c.id, c]));
  for (const post of posts) {
    post.categoryPaths = post.categoryIds
      .map((id) => catById.get(id)?.path)
      .filter(Boolean);
  }
  for (const cat of categories) {
    cat.parentPath = cat.parent && catById.get(cat.parent) ? catById.get(cat.parent).path : null;
  }

  const inventory = {
    source: ORIGIN,
    extractedAt: new Date().toISOString(),
    counts: {
      posts: posts.length,
      pages: pages.length,
      categories: categories.length,
      surahs: surahs.length,
      ayat: surahs.reduce((sum, s) => sum + s.ayat, 0),
    },
    posts: posts.sort((a, b) => (a.date < b.date ? 1 : -1)),
    pages,
    categories: categories.sort((a, b) => a.path.localeCompare(b.path, 'ar')),
    surahs,
  };

  await writeFile(path.join(DATA_DIR, 'inventory.json'), JSON.stringify(inventory, null, 2), 'utf8');

  // ---- old-urls.csv ----
  const rows = [['type', 'id', 'old_path', 'new_path', 'status', 'note']];
  for (const p of inventory.posts) {
    rows.push(['post', p.id, p.path, p.path, 200, 'same path (preserved)']);
  }
  for (const p of inventory.pages) {
    const isHome = p.path === '/';
    rows.push(['page', p.id, isHome ? '/' : p.path, isHome ? '/' : p.path, 200, isHome ? 'home' : 'same path (preserved)']);
  }
  for (const c of inventory.categories) {
    rows.push(['category', c.id, c.path, c.path, 200, 'same path (preserved)']);
  }
  for (const s of inventory.surahs) {
    for (const lang of [1, 2, 3]) {
      rows.push([
        'surah',
        `${s.n}-lang${lang}`,
        `/?language_id=${lang}&sora_id=${s.n}`,
        `/surah/${s.n}/`,
        301,
        lang === 1 ? 'primary (english)' : lang === 2 ? 'french' : 'german',
      ]);
    }
  }
  const csv = '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  await writeFile(path.join(DATA_DIR, 'old-urls.csv'), csv, 'utf8');

  // ---- redirects.json ----
  const soraMap = {};
  for (const s of inventory.surahs) soraMap[s.n] = s.path;
  const redirects = {
    generatedAt: new Date().toISOString(),
    query: { sora_id: soraMap },
    notes: [
      'أي طلب على / مع sora_id بين 1 و114 يحوَّل 301 إلى /surah/{n}/',
      'language_id مقبول ومتجاهَل حالياً (1=en, 2=fr, 3=de)',
      'بقية المسارات محفوظة حرفياً ولا تحتاج تحويلاً',
    ],
  };
  await writeFile(path.join(DATA_DIR, 'redirects.json'), JSON.stringify(redirects, null, 2), 'utf8');

  console.log('wrote data/inventory.json, data/old-urls.csv, data/redirects.json');
}

main().catch((error) => {
  console.error('EXTRACT FAILED:', error.message);
  process.exitCode = 1;
});
