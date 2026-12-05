/**
 * جلب محتوى المقالات والصفحات الكامل من WP REST API وحفظه في data/content.json
 * يشمل: المحتوى HTML الأصلي، الصورة البارزة، SEO، الوصف، التاريخ.
 * لا يحمل الصور (فقط يسجل روابطها).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ORIGIN = 'https://koran.com.ly';
const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function requestJson(url, tries = 4) {
  let last;
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'koran-migration/1.0' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      last = e;
      if (i < tries) await sleep(700 * i);
    }
  }
  throw new Error(url + ' :: ' + last?.message);
}

function decodeEntities(input) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', raquo: '»', laquo: '«' };
  return String(input ?? '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, ent) => {
    if (ent[0] === '#') {
      const hex = ent[1] === 'x' || ent[1] === 'X';
      const code = parseInt(ent.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return named[ent] ?? m;
  });
}
function stripTags(html) {
  return decodeEntities(String(html ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}
function toPath(link) {
  let p;
  try { p = decodeURIComponent(new URL(link, ORIGIN).pathname); } catch { p = link; }
  if (!p.startsWith('/')) p = '/' + p;
  if (!p.endsWith('/') && !p.includes('.')) p += '/';
  return p;
}

function cleanContent(html) {
  if (!html) return '';
  let s = String(html);
  // إزالة تعليقات ووردبريس/إليمنتور
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  // إزالة سكربتات وأحداث
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '');
  s = s.replace(/\son\w+="[^"]*"/gi, '');
  s = s.replace(/\son\w+='[^']*'/gi, '');
  // إزالة data-* الخاصة بالمحرر بلا فائدة (نحافظ على الباقي)
  // إزالة روابط تحميل/عرض صور ثقيلة من روابط المقال فقط عندما تكون مجرد التفاف (نحافظ على المحتوى)
  // إزالة iframes غير يوتيوب؟ لا يوجد. نحافظ على iframes.
  // تطبيع المسافات الزائدة
  s = s.replace(/(\s*\n\s*){3,}/g, '\n\n');
  return s.trim();
}

function pickSeo(p) {
  const yoast = p.yoast_head_json || {};
  const ogImage = (yoast.og_image && yoast.og_image[0] && yoast.og_image[0].url) || null;
  return {
    description: stripTags(yoast.description || p.excerpt?.rendered || ''),
    ogTitle: stripTags(yoast.og_title || p.title?.rendered || ''),
    ogImage,
    canonical: yoast.canonical || p.link,
  };
}

function normalizePost(p) {
  const featured = p._embedded?.['wp:featuredmedia']?.[0]?.source_url || null;
  const seo = pickSeo(p);
  return {
    id: p.id,
    type: p.type,
    path: toPath(p.link),
    slug: decodeURIComponent(p.slug || ''),
    title: stripTags(p.title?.rendered),
    date: p.date,
    modified: p.modified,
    excerpt: stripTags(p.excerpt?.rendered),
    content: cleanContent(p.content?.rendered || ''),
    featured: featured || seo.ogImage,
    categoryIds: p.categories || [],
    seo: { description: seo.description, ogImage: seo.ogImage },
  };
}

async function fetchAll(endpoint) {
  // 100 كافية لهذا الموقع (24 مقال + 6 صفحات)
  const url = `${ORIGIN}/wp-json/wp/v2/${endpoint}?per_page=100&_embed`;
  const items = await requestJson(url);
  return items.map(normalizePost);
}

async function main() {
  await mkdir(DATA_DIR, { recursive: true });
  console.log('fetching posts...');
  const posts = await fetchAll('posts');
  console.log('  posts:', posts.length);

  console.log('fetching pages...');
  const pages = await fetchAll('pages');
  console.log('  pages:', pages.length);

  // اجمع الصور المميزة الفريدة
  const images = new Set();
  for (const item of [...posts, ...pages]) {
    if (item.featured) images.add(item.featured);
    // صور داخل المحتوى
    for (const m of String(item.content).matchAll(/<img[^>]+src="([^"]+)"/gi)) {
      images.add(m[1]);
    }
  }

  const out = {
    source: ORIGIN,
    extractedAt: new Date().toISOString(),
    counts: { posts: posts.length, pages: pages.length, images: images.size },
    posts,
    pages,
    images: [...images].sort(),
  };

  await writeFile(path.join(DATA_DIR, 'content.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log('wrote data/content.json');
  console.log('unique image urls:', images.size);
}

main().catch((e) => {
  console.error('FETCH CONTENT FAILED:', e.message);
  process.exitCode = 1;
});
