/**
 * بناء الموقع الكامل (نسخة ثابتة) — روابط أصلية + نص قرآني + مقالات + صور + مشاركة.
 */
import { mkdir, writeFile, readFile, rm, cp } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SRC = path.join(ROOT, 'src');
const DATA = path.join(ROOT, 'data');

const inventory = JSON.parse(await readFile(path.join(DATA, 'inventory.json'), 'utf8'));
const content = JSON.parse(await readFile(path.join(DATA, 'content.json'), 'utf8'));
const quranAr = JSON.parse(await readFile(path.join(DATA, 'quran', 'ar.json'), 'utf8'));
const quranEn = JSON.parse(await readFile(path.join(DATA, 'quran', 'en.json'), 'utf8'));

const { posts: invPosts, pages: invPages, categories, surahs } = inventory;
const contentPosts = new Map(content.posts.map((p) => [p.path, p]));
const contentPages = new Map(content.pages.map((p) => [p.path, p]));
const surahByN = new Map(surahs.map((s) => [s.n, s]));
const arByN = new Map(quranAr.map((s) => [s.n, s]));
const enByN = new Map(quranEn.map((s) => [s.n, s]));

const SITE = {
  name: 'القران الكريم مكتوب',
  nameEn: "The Noble Qur'an",
  base: 'https://koran.com.ly',
};
const TODAY = new Date().toISOString().slice(0, 10);
const PREVIEW = process.env.PREVIEW === '1' || process.argv.includes('--preview');
const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const attr = (v) => esc(v).replace(/\n/g, ' ');
const href = (routePath) => encodeURI(routePath);
const canonical = (routePath) => SITE.base + encodeURI(routePath);
const totalAyat = surahs.reduce((sum, s) => sum + s.ayat, 0);

function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

const mediaFiles = new Set();
const mediaDir = path.join(SRC, 'media');
if (existsSync(mediaDir)) {
  for (const f of await (await import('node:fs/promises')).readdir(mediaDir)) mediaFiles.add(f);
}

function localMedia(url) {
  if (!url) return null;
  try {
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    if (name && mediaFiles.has(name)) return '/media/' + name;
  } catch {}
  return url;
}

function rewriteInternalLinks(html) {
  return String(html ?? '')
    .replace(/https?:\/\/(?:www\.)?koran\.com\.ly(?=\/|"|'|\s|<|$)/gi, '')
    .replace(/href="\/wp-content\/uploads\/[^"]*?([^/"]+)"/gi, (m, file) => {
      const name = decodeURIComponent(file);
      return mediaFiles.has(name) ? `href="/media/${encodeURIComponent(name)}"` : m;
    })
    .replace(/src="(https?:\/\/koran\.com\.ly\/wp-content\/uploads\/[^"]+)"/gi, (m, url) => {
      const loc = localMedia(url);
      return loc ? `src="${attr(loc)}"` : m;
    })
    .replace(/srcset="([^"]+)"/gi, (m, srcset) => {
      const next = srcset.split(',').map((part) => {
        const trimmed = part.trim();
        const [url, size] = trimmed.split(/\s+/, 2);
        const loc = localMedia(url);
        return loc ? (size ? `${loc} ${size}` : loc) : trimmed;
      }).join(', ');
      return `srcset="${attr(next)}"`;
    });
}

function cleanContent(html) {
  if (!html) return '';
  let s = String(html);
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '');
  // منع تكرار h1 داخل المحتوى (الصفحة توفّر h1 واحداً) — نحوّلها إلى h2
  s = s.replace(/<h1(\s[^>]*)?>/gi, '<h2 class="content-h2">').replace(/<\/h1\s*>/gi, '</h2>');
  s = s.replace(/\son\w+\s*=\s*"[^"]*"/gi, '');
  s = s.replace(/\son\w+\s*=\s*'[^']*'/gi, '');
  s = s.replace(/\sstyle="([^"]*)"/gi, (m, style) => {
    const cleaned = style
      .replace(/(^|;)\s*position\s*:\s*fixed[^;]*/gi, '')
      .replace(/(^|;)\s*z-index\s*:\s*9999[^;]*/gi, '');
    return cleaned.trim() ? ` style="${cleaned}"` : '';
  });
  // إزالة خطوط Google المكررة داخل المحتوى
  s = s.replace(/<style[^>]*>[\s\S]*?@import url\([^)]*fonts\.googleapis[^)]*\)[^<]*<\/style>/gi, (m) => {
    // أبقِ القواعد لكن احذف @import الخارجي (نستخدم خطوط النظام)
    const noImport = m.replace(/@import url\([^;]+;\s*/gi, '');
    return noImport;
  });
  s = rewriteInternalLinks(s);
  s = s.replace(/<a\s+([^>]*?)href=""([^>]*)>/gi, '<a $1href="https://koran.com.ly/"$2>');
  // بريد بدون href
  s = s.replace(/<a>(contact@koran\.com\.ly)<\/a>/gi, '<a href="mailto:$1">$1</a>');
  // صور: loading lazy
  s = s.replace(/<img(?![^>]*loading=)/gi, '<img loading="lazy"');
  s = s.replace(/<img(?![^>]*decoding=)/gi, '<img decoding="async"');
  // إزالة فواصل زخرفية ثقيلة مكررة داخل المقال
  s = s.replace(/(<hr\s*[^>]*>\s*){3,}/gi, '<hr>');
  s = s.replace(/(\s*\n\s*){3,}/g, '\n\n');
  return s.trim();
}

const NAV = [
  { path: '/', label: 'الرئيسية' },
  { path: '/surah/', label: 'فهرس السور' },
  { path: '/المقالات/', label: 'المقالات' },
  { path: '/المكتبه-الاسلاميه-الرقمية/', label: 'المكتبة' },
  { path: '/مركز-قراء-القرآن-الكريم/', label: 'القراء' },
  { path: '/من-نحن/', label: 'من نحن' },
  { path: '/اتصل-بنا/', label: 'اتصل بنا' },
];

function isActive(route, current) {
  if (route === '/') return current === '/';
  if (route === '/surah/') return current.startsWith('/surah/');
  return route === current;
}

function siteHeader(current) {
  const links = NAV.map((item) => {
    const active = isActive(item.path, current);
    return `<a href="${href(item.path)}"${active ? ' aria-current="page"' : ''}>${esc(item.label)}</a>`;
  }).join('\n        ');
  return `<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/" aria-label="${esc(SITE.name)} — الرئيسية">
      <span class="brand-mark" aria-hidden="true">۞</span>
      <span class="brand-text"><strong>${esc(SITE.name)}</strong><small>${esc(SITE.nameEn)}</small></span>
    </a>
    <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="site-nav" data-menu-toggle>
      <span></span><span></span><span></span><span class="sr-only">القائمة</span>
    </button>
    <nav id="site-nav" class="site-nav" aria-label="التنقل الرئيسي" data-nav>
      ${links}
    </nav>
  </div>
</header>`;
}

function siteFooter() {
  return `<footer class="site-footer">
  <div class="wrap footer-grid">
    <div>
      <h2 class="footer-title">${esc(SITE.name)}</h2>
      <p class="muted">مصحف مرتب وروابط ثابتة لكل سورة ومقال — للقراءة والمشاركة.</p>
      <p class="muted footer-note">النسخة الثابتة تحفظ الروابط الأصلية للمقالات والصفحات، وتحوّل روابط السور القديمة إلى المسار الجديد.</p>
    </div>
    <nav aria-label="أقسام الموقع">
      <h3>أقسام</h3>
      ${NAV.slice(1).map((item) => `<a href="${href(item.path)}">${esc(item.label)}</a>`).join('\n      ')}
    </nav>
    <div>
      <h3>المصحف</h3>
      <a href="${href('/surah/1/')}">سورة الفاتحة</a>
      <a href="${href('/surah/36/')}">سورة يس</a>
      <a href="${href('/surah/55/')}">سورة الرحمن</a>
      <a href="${href('/surah/67/')}">سورة الملك</a>
      <a href="${href('/surah/112/')}">سورة الإخلاص</a>
    </div>
  </div>
  <div class="wrap footer-bottom">
    <p>© ${new Date().getFullYear()} ${esc(SITE.name)} · محتوى قرآني ونصوص عامة</p>
    <p class="muted">الترجمة الإنجليزية: Sahih International (مصدر البيانات: alquran.cloud)</p>
  </div>
</footer>`;
}

function pageShell({ title, description, route, body, image = null, noindex = false, jsonld = null, type = 'website', bodyClass = '' }) {
  const fullTitle = title ? `${title} | ${SITE.name}` : `${SITE.name} | ${SITE.nameEn}`;
  const desc = String(description || SITE.name).replace(/\s+/g, ' ').trim().slice(0, 220);
  const img = image ? (image.startsWith('http') ? image : SITE.base + image) : SITE.base + '/media/surah-1-featured.png';
  const canon = canonical(route);
  const robots = noindex || PREVIEW ? 'noindex,follow' : 'index,follow,max-image-preview:large';
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${attr(desc)}">
<meta name="robots" content="${robots}">
<link rel="canonical" href="${canon}">
<meta property="og:type" content="${esc(type)}">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta property="og:title" content="${attr(fullTitle)}">
<meta property="og:description" content="${attr(desc)}">
<meta property="og:url" content="${canon}">
<meta property="og:image" content="${attr(img)}">
<meta property="og:locale" content="ar_AR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${attr(fullTitle)}">
<meta name="twitter:description" content="${attr(desc)}">
<meta name="twitter:image" content="${attr(img)}">
<meta name="theme-color" content="#0f5a46">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='22' fill='%230f5a46'/%3E%3Ctext x='50' y='70' font-size='58' text-anchor='middle' fill='%23fff'%3E%DB%9E%3C/text%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/style.css">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>` : ''}
</head>
<body class="${esc(bodyClass)}">
<a class="skip-link" href="#main">تخطي إلى المحتوى</a>
${siteHeader(route)}
<main id="main">
${body}
</main>
${siteFooter()}
<script src="/assets/app.js" defer></script>
</body>
</html>`;
}

function breadcrumbs(items) {
  return `<nav class="crumbs wrap" aria-label="مسار التنقل">${items
    .map((item, i) => {
      const last = i === items.length - 1;
      const inner = item.path && !last ? `<a href="${href(item.path)}">${esc(item.label)}</a>` : `<span${last ? ' aria-current="page"' : ''}>${esc(item.label)}</span>`;
      return inner + (last ? '' : ' <span class="sep" aria-hidden="true">/</span> ');
    })
    .join('')}</nav>`;
}

function shareBlock(title, route) {
  const url = canonical(route);
  const text = `${title} — ${SITE.name}`;
  const wa = `https://wa.me/?text=${encodeURIComponent(text + '\n' + url)}`;
  const tg = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  const x = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  return `<div class="share" data-share>
  <span class="share-label">مشاركة:</span>
  <a class="share-btn" href="${wa}" target="_blank" rel="noopener noreferrer" aria-label="واتساب">واتساب</a>
  <a class="share-btn" href="${tg}" target="_blank" rel="noopener noreferrer" aria-label="تيليجرام">تيليجرام</a>
  <a class="share-btn" href="${x}" target="_blank" rel="noopener noreferrer" aria-label="X">X</a>
  <button class="share-btn share-copy" type="button" data-copy-url="${attr(url)}">نسخ الرابط</button>
  <span class="share-status" data-share-status aria-live="polite"></span>
</div>`;
}

function surahCard(surah) {
  return `<a class="surah-card" href="${href(surah.path)}" data-search-item data-search="${esc(`${surah.n} ${surah.nameAr} ${surah.nameEn}`)}">
  <span class="surah-num" aria-hidden="true">${surah.n}</span>
  <span class="surah-names">
    <span class="surah-ar">سورة ${esc(surah.nameAr)}</span>
    <span class="surah-en">${esc(surah.nameEn)}</span>
  </span>
  <span class="surah-meta">${surah.ayat} آية</span>
</a>`;
}

function postCard(post) {
  const src = contentPosts.get(post.path);
  const img = localMedia(src?.featured);
  const date = formatDate(post.date);
  return `<article class="post-card" data-search-item data-search="${esc(post.title)}">
  <a class="post-card-media${img ? '' : ' no-image'}" href="${href(post.path)}" tabindex="-1" aria-hidden="true">
    ${img ? `<img src="${attr(img)}" alt="" loading="lazy" decoding="async">` : `<span class="post-card-placeholder">۞</span>`}
  </a>
  <div class="post-card-body">
    <p class="post-card-date">${esc(date)}</p>
    <h3 class="post-card-title"><a href="${href(post.path)}">${esc(post.title)}</a></h3>
  </div>
</article>`;
}

function postRow(post) {
  return `<li class="row" data-search-item data-search="${esc(post.title)}">
  <a class="row-title" href="${href(post.path)}">${esc(post.title)}</a>
  <span class="row-meta">${formatDate(post.date)}</span>
</li>`;
}

function categoryChip(cat) {
  return `<a class="chip" href="${href(cat.path)}">${esc(cat.name)} <span class="chip-count">${cat.count}</span></a>`;
}

function audioBlock(surah) {
  // مصدر مستقر لتلاوة مشاري العفاسي (سورة كاملة)
  const src = `https://cdn.islamic.network/quran/audio-surah/128/ar.alafasy/${surah.n}.mp3`;
  return `<section class="audio-panel" aria-label="الاستماع إلى السورة">
  <div class="audio-panel-head">
    <span class="audio-icon" aria-hidden="true">♫</span>
    <div>
      <h2>استماع إلى سورة ${esc(surah.nameAr)}</h2>
      <p class="muted">القارئ: مشاري راشد العفاسي · <a href="${attr(src)}" target="_blank" rel="noopener noreferrer">تحميل MP3</a></p>
    </div>
  </div>
  <audio controls preload="none" class="quran-audio">
    <source src="${attr(src)}" type="audio/mpeg">
    متصفحك لا يدعم تشغيل الصوت.
  </audio>
</section>`;
}

function renderAyat(surah) {
  const ar = arByN.get(surah.n);
  const en = enByN.get(surah.n);
  if (!ar) return '<p>تعذر تحميل نص السورة.</p>';
  const showBasmala = surah.n !== 1 && surah.n !== 9;
  let html = '';
  if (showBasmala) {
    html += `<div class="basmala" aria-label="بسملة">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>`;
  }
  html += '<ol class="ayat-list">';
  for (const a of ar.ayahs) {
    let text = a.text;
    // إزالة البسملة المضمنة في أول آية (الفاتحة/البقرة إلخ في بيانات quran-uthmani)
    if (a.n === 1 && surah.n !== 1 && surah.n !== 9) {
      text = text.replace(/^بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ\s*/u, '').trim();
    }
    const enAyah = en?.ayahs?.find((x) => x.n === a.n);
    const enText = enAyah ? enAyah.text : '';
    const safeId = `ayah-${a.n}`;
    html += `<li class="ayah" id="${safeId}" data-ayah="${a.n}">
  <div class="ayah-top">
    <a class="ayah-num" href="#${safeId}" aria-label="آية ${a.n}">${a.n}</a>
    <div class="ayah-actions">
      <button type="button" class="ayah-btn" data-copy-ayah="${a.n}" data-copy-text="${attr(text)}" aria-label="نسخ الآية ${a.n}">نسخ</button>
    </div>
  </div>
  <p class="ayah-text" lang="ar">${esc(text)} <span class="ayah-end" aria-hidden="true">﴿${a.n}﴾</span></p>
  ${enText ? `<p class="ayah-translation" lang="en" dir="ltr">${esc(enText)}</p>` : ''}
</li>`;
  }
  html += '</ol>';
  return html;
}

function surahMetaLine(surah) {
  const ar = arByN.get(surah.n);
  const type = ar?.revelationType === 'Meccan' ? 'مكية' : ar?.revelationType === 'Medinan' ? 'مدنية' : '';
  const parts = [`${surah.ayat} آية`, `الترتيب ${surah.n}`];
  if (type) parts.push(type);
  const page = ar?.ayahs?.[0]?.page;
  if (page) parts.push(`صفحة ${page}`);
  return parts;
}

function renderHome() {
  const featured = posts.slice(0, 6);
  const quick = [36, 67, 55, 56, 18, 2].map((n) => surahByN.get(n)).filter(Boolean);
  const body = `<section class="hero">
  <div class="wrap hero-grid">
    <div>
      <p class="eyebrow">مصحف كامل · روابط أصلية محفوظة</p>
      <h1>${esc(SITE.name)}</h1>
      <p class="lead">اقرأ سور القرآن الكريم بالنص العثماني مع الترجمة الإنجليزية، وتصفّح المقالات والصفحات بنفس روابط موقع koran.com.ly الأصلية.</p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="${href('/surah/')}">تصفح فهرس السور</a>
        <a class="btn" href="${href('/surah/1/')}">ابدأ بالفاتحة</a>
      </div>
      <label class="search">
        <span class="sr-only">ابحث</span>
        <input type="search" placeholder="ابحث باسم السورة أو رقمها أو عنوان المقال…" autocomplete="off" data-search-input>
      </label>
      <p class="search-status" data-search-status role="status" aria-live="polite"></p>
    </div>
    <div class="hero-aside" aria-label="إحصاءات">
      <dl class="stats">
        <div><dt>السور</dt><dd>${surahs.length}</dd></div>
        <div><dt>الآيات</dt><dd>${totalAyat}</dd></div>
        <div><dt>المقالات</dt><dd>${posts.length}</dd></div>
        <div><dt>التصنيفات</dt><dd>${categories.length}</dd></div>
      </dl>
      <div class="quick-links">
        <p class="quick-title">سور مختارة</p>
        <div class="chips">
          ${quick.map((s) => `<a class="chip" href="${href(s.path)}">${esc(s.nameAr)}</a>`).join('\n          ')}
        </div>
      </div>
    </div>
  </div>
</section>

<section class="section" data-search-section aria-labelledby="surahs-title">
  <div class="wrap">
    <div class="section-head">
      <div>
        <p class="eyebrow">المصحف</p>
        <h2 id="surahs-title">فهرس السور</h2>
      </div>
      <a class="section-link" href="${href('/surah/')}">عرض الكل ←</a>
    </div>
    <div class="surah-grid">
      ${surahs.map(surahCard).join('\n      ')}
    </div>
  </div>
</section>

<section class="section section-alt" data-search-section aria-labelledby="posts-title">
  <div class="wrap">
    <div class="section-head">
      <div>
        <p class="eyebrow">المدونة</p>
        <h2 id="posts-title">المقالات</h2>
      </div>
      <a class="section-link" href="${href('/المقالات/')}">كل المقالات ←</a>
    </div>
    <div class="post-grid">
      ${featured.map(postCard).join('\n      ')}
    </div>
  </div>
</section>

<section class="section" aria-labelledby="cats-title">
  <div class="wrap">
    <div class="section-head"><h2 id="cats-title">التصنيفات</h2></div>
    <div class="chips">${categories.map(categoryChip).join('\n      ')}</div>
  </div>
</section>`;

  return pageShell({
    title: '',
    description: `القران الكريم مكتوب: اقرأ ${surahs.length} سورة بالنص العثماني مع الترجمة، وتصفح المقالات بنفس روابط الموقع الأصلية.`,
    route: '/',
    body,
    image: '/media/surah-1-featured.png',
    jsonld: {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE.name,
      alternateName: SITE.nameEn,
      url: SITE.base + '/',
      inLanguage: 'ar',
      potentialAction: {
        '@type': 'SearchAction',
        target: SITE.base + '/surah/?q={search_term_string}',
        'query-input': 'required name=search_term_string',
      },
    },
  });
}

function renderSurahIndex() {
  const body = `${breadcrumbs([{label:'الرئيسية',path:'/'},{label:'فهرس السور'}])}
<section class="page-head wrap">
  <p class="eyebrow">المصحف الشريف</p>
  <h1>فهرس سور القرآن الكريم</h1>
  <p class="lead">${surahs.length} سورة · ${totalAyat} آية. افتح السورة للقراءة بالنص العثماني والترجمة والاستماع.</p>
  <label class="search">
    <span class="sr-only">ابحث عن سورة</span>
    <input type="search" placeholder="ابحث باسم السورة أو رقمها…" autocomplete="off" data-search-input>
  </label>
  <p class="search-status" data-search-status role="status" aria-live="polite"></p>
</section>
<section class="section section-tight" data-search-section>
  <div class="wrap">
    <div class="surah-grid">
      ${surahs.map(surahCard).join('\n      ')}
    </div>
  </div>
</section>`;
  return pageShell({
    title: 'فهرس سور القرآن الكريم',
    description: `فهرس سور القرآن الكريم الـ${surahs.length} مع عدد الآيات وروابط قراءة مباشرة لكل سورة.`,
    route: '/surah/',
    body,
  });
}

function renderSurah(surah) {
  const prev = surahByN.get(surah.n - 1);
  const next = surahByN.get(surah.n + 1);
  const ar = arByN.get(surah.n);
  const meta = surahMetaLine(surah);
  const body = `${breadcrumbs([{label:'الرئيسية',path:'/'},{label:'فهرس السور',path:'/surah/'},{label:`سورة ${surah.nameAr}`}])}
<article class="wrap page surah-page">
  <header class="surah-hero">
    <p class="eyebrow">السورة ${surah.n} من ${surahs.length}</p>
    <h1>سورة ${esc(surah.nameAr)}</h1>
    <p class="surah-name-en" dir="ltr" lang="en">${esc(surah.nameEn)}</p>
    <ul class="chips">
      ${meta.map((m) => `<li class="chip chip-static">${esc(m)}</li>`).join('')}
    </ul>
    ${shareBlock(`سورة ${surah.nameAr}`, surah.path)}
  </header>

  ${audioBlock(surah)}

  <div class="reading-tools" aria-label="أدوات القراءة">
    <div class="font-tools">
      <span class="muted">حجم الخط:</span>
      <button type="button" class="tool-btn" data-font="-1">أ-</button>
      <button type="button" class="tool-btn" data-font="1">أ+</button>
      <button type="button" class="tool-btn" data-font="0">افتراضي</button>
    </div>
    <label class="toggle"><input type="checkbox" data-toggle-translation checked> <span>إظهار الترجمة</span></label>
  </div>

  <section class="mushaf" aria-label="نص السورة">
    ${renderAyat(surah)}
  </section>

  <p class="source-note muted">النص العثماني والترجمة الإنجليزية من بيانات <span dir="ltr">alquran.cloud</span> (ترجمة Sahih International). هذه الصفحة عرض قرائي، وليست مصدراً للفتوى.</p>

  <nav class="pager" aria-label="التنقل بين السور">
    ${prev ? `<a class="pager-link" href="${href(prev.path)}"><span>السورة السابقة</span><strong>سورة ${esc(prev.nameAr)}</strong></a>` : '<span class="pager-link is-empty" aria-hidden="true"></span>'}
    <a class="pager-link pager-center" href="${href('/surah/')}"><span>الفهرس</span><strong>كل السور</strong></a>
    ${next ? `<a class="pager-link pager-next" href="${href(next.path)}"><span>السورة التالية</span><strong>سورة ${esc(next.nameAr)}</strong></a>` : '<span class="pager-link is-empty" aria-hidden="true"></span>'}
  </nav>
</article>`;

  const en = enByN.get(surah.n);
  const description = `قراءة سورة ${surah.nameAr} (${surah.nameEn}) كاملة مكتوبة بالتشكيل، عدد آياتها ${surah.ayat}، مع الترجمة الإنجليزية والاستماع.`;
  return pageShell({
    title: `سورة ${surah.nameAr} مكتوبة`,
    description,
    route: surah.path,
    image: '/media/surah-1-featured.png',
    type: 'article',
    body,
    bodyClass: 'page-surah',
    jsonld: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: `سورة ${surah.nameAr} مكتوبة`,
      alternativeHeadline: surah.nameEn,
      inLanguage: ['ar', 'en'],
      url: canonical(surah.path),
      isPartOf: { '@type': 'WebSite', name: SITE.name, url: SITE.base + '/' },
      description,
    },
  });
}

const posts = invPosts;
const pages = invPages;

function renderPost(post) {
  const src = contentPosts.get(post.path);
  const title = src?.title || post.title;
  const date = src?.date || post.date;
  const bodyHtml = cleanContent(src?.content || '');
  const img = localMedia(src?.featured);
  const desc = (src?.seo?.description || src?.excerpt || title).slice(0, 220);
  const cats = (post.categoryIds || [])
    .map((id) => categories.find((c) => c.id === id))
    .filter(Boolean);

  const body = `${breadcrumbs([{label:'الرئيسية',path:'/'},{label:'المقالات',path:'/المقالات/'},{label:title}])}
<article class="wrap page article-page">
  <header class="article-hero">
    <p class="eyebrow">مقال · ${esc(formatDate(date))}</p>
    <h1>${esc(title)}</h1>
    ${cats.length ? `<div class="chips">${cats.map(categoryChip).join('')}</div>` : ''}
    ${shareBlock(title, post.path)}
  </header>
  ${img ? `<figure class="article-cover"><img src="${attr(img)}" alt="${attr(title)}" loading="eager" decoding="async"></figure>` : ''}
  <div class="article-body content">
    ${bodyHtml || '<p class="muted">لا يوجد محتوى نصي محفوظ لهذا المقال بعد.</p>'}
  </div>
  <div class="article-footer">
    ${shareBlock(title, post.path)}
    <p class="back-link"><a href="${href('/المقالات/')}">← العودة إلى المقالات</a></p>
  </div>
</article>`;
  return pageShell({
    title,
    description: desc,
    route: post.path,
    image: img,
    type: 'article',
    body,
    bodyClass: 'page-article',
    jsonld: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: title,
      datePublished: date,
      dateModified: src?.modified || date,
      inLanguage: 'ar',
      mainEntityOfPage: canonical(post.path),
      image: img ? (img.startsWith('http') ? img : SITE.base + img) : undefined,
      publisher: { '@type': 'Organization', name: SITE.name },
      description: desc,
    },
  });
}

function renderCategory(cat) {
  const catPosts = posts.filter((p) => (p.categoryIds || []).includes(cat.id));
  const children = categories.filter((c) => c.parent === cat.id);
  const body = `${breadcrumbs([{label:'الرئيسية',path:'/'},{label:'التصنيفات',path:'/'},{label:cat.name}])}
<section class="wrap page">
  <header class="page-head">
    <p class="eyebrow">تصنيف</p>
    <h1>${esc(cat.name)}</h1>
    <p class="lead">${catPosts.length} ${catPosts.length === 1 ? 'مقال' : 'مقالات'} في هذا التصنيف.</p>
    ${children.length ? `<div class="chips" style="margin-top:10px">${children.map(categoryChip).join('')}</div>` : ''}
  </header>
  ${catPosts.length ? `<div class="post-grid">${catPosts.map(postCard).join('\n')}</div>` : '<p class="empty">لا توجد مقالات ضمن هذا التصنيف حالياً.</p>'}
</section>`;
  return pageShell({
    title: cat.name,
    description: `مقالات تصنيف ${cat.name} على ${SITE.name} (${catPosts.length} مقال).`,
    route: cat.path,
    body,
  });
}

function renderArticlesPage(page) {
  const src = contentPages.get(page.path);
  const title = src?.title || page.title || 'المقالات';
  const body = `${breadcrumbs([{label:'الرئيسية',path:'/'},{label:title}])}
<section class="wrap page">
  <header class="page-head">
    <p class="eyebrow">الأرشيف</p>
    <h1>${esc(title)}</h1>
    <p class="lead">${posts.length} مقالاً منشوراً، مرتبة من الأحدث إلى الأقدم.</p>
  </header>
  <div class="post-grid">
    ${posts.map(postCard).join('\n    ')}
  </div>
</section>`;
  return pageShell({
    title,
    description: `كل مقالات ${SITE.name} (${posts.length} مقالاً).`,
    route: page.path,
    body,
  });
}

function renderStaticPage(page) {
  const src = contentPages.get(page.path);
  const title = src?.title || page.title;
  const bodyHtml = cleanContent(src?.content || '');
  const desc = (src?.seo?.description || src?.excerpt || title).slice(0, 220);
  const body = `${breadcrumbs([{label:'الرئيسية',path:'/'},{label:title}])}
<article class="wrap page article-page">
  <header class="article-hero">
    <p class="eyebrow">صفحة</p>
    <h1>${esc(title)}</h1>
    ${shareBlock(title, page.path)}
  </header>
  <div class="article-body content">
    ${bodyHtml || '<p class="muted">لا يوجد محتوى محفوظ لهذه الصفحة بعد.</p>'}
  </div>
</article>`;
  return pageShell({ title, description: desc, route: page.path, body, type: 'article' });
}

function render404() {
  const sample = [1,2,18,36,55,67,112,114].map((n)=>surahByN.get(n)).filter(Boolean);
  const body = `<section class="wrap page notfound">
  <p class="eyebrow">404</p>
  <h1>الصفحة غير موجودة</h1>
  <p class="lead">الرابط الذي فتحته غير متاح. يمكنك العودة للرئيسية أو فتح إحدى السور.</p>
  <div class="hero-actions">
    <a class="btn btn-primary" href="/">الرئيسية</a>
    <a class="btn" href="${href('/surah/')}">فهرس السور</a>
  </div>
  <div class="surah-grid notfound-grid">${sample.map(surahCard).join('\n')}</div>
</section>`;
  return pageShell({ title: 'الصفحة غير موجودة', description: 'الصفحة غير موجودة.', route: '/404.html', body, noindex: true });
}

async function writeRoute(route, html) {
  const rel = route.replace(/^\/+|\/+$/g, '');
  const dir = rel ? path.join(DIST, ...rel.split('/')) : DIST;
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'index.html'), html, 'utf8');
}

async function main() {
  await rm(DIST, { recursive: true, force: true });
  await mkdir(path.join(DIST, 'assets'), { recursive: true });

  // نسخ الصور والملفات الثابتة
  if (existsSync(path.join(SRC, 'media'))) {
    await cp(path.join(SRC, 'media'), path.join(DIST, 'media'), { recursive: true });
  }

  await writeRoute('/', renderHome());
  await writeRoute('/surah/', renderSurahIndex());
  for (const surah of surahs) await writeRoute(surah.path, renderSurah(surah));
  for (const post of posts) await writeRoute(post.path, renderPost(post));
  for (const cat of categories) await writeRoute(cat.path, renderCategory(cat));
  for (const page of pages) {
    if (page.path === '/') continue;
    if (page.path === '/المقالات/') await writeRoute(page.path, renderArticlesPage(page));
    else await writeRoute(page.path, renderStaticPage(page));
  }

  await writeFile(path.join(DIST, '404.html'), render404(), 'utf8');
  await cp(path.join(SRC, 'style.css'), path.join(DIST, 'assets', 'style.css'));
  await cp(path.join(SRC, 'app.js'), path.join(DIST, 'assets', 'app.js'));

  const urls = ['/', '/surah/', ...pages.filter((p)=>p.path!=='/').map((p)=>p.path), ...posts.map((p)=>p.path), ...categories.map((c)=>c.path), ...surahs.map((s)=>s.path)];
  const unique = [...new Set(urls)];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${unique.map((u) => `  <url><loc>${esc(canonical(u))}</loc><lastmod>${TODAY}</lastmod></url>`).join('\n')}
</urlset>
`;
  await writeFile(path.join(DIST, 'sitemap.xml'), sitemap, 'utf8');
  await writeFile(path.join(DIST, 'robots.txt'), PREVIEW ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\n\nSitemap: ${SITE.base}/sitemap.xml\n`, 'utf8');

  // Cloudflare function (تحويل ?sora_id=)
  await mkdir(path.join(ROOT, 'functions'), { recursive: true });
  await cp(path.join(SRC, 'cf-function.js'), path.join(ROOT, 'functions', 'index.js'));
  await writeFile(path.join(ROOT, 'functions', '_routes.json'), JSON.stringify({ version: 1, include: ['/'], exclude: [] }, null, 2) + '\n', 'utf8');

  console.log('BUILD OK');
  console.log('  urls:', unique.length);
  console.log('  surahs:', surahs.length);
  console.log('  posts:', posts.length);
  console.log('  pages:', pages.length);
  console.log('  categories:', categories.length);
  console.log('  images:', mediaFiles.size);
}

main().catch((e) => { console.error('BUILD FAILED:', e); process.exitCode = 1; });
