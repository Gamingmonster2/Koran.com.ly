(() => {
  'use strict';

  // تحويل روابط السور القديمة ?sora_id=N -> /surah/N/
  const params = new URLSearchParams(location.search);
  const soraParam = params.get('sora_id');
  if (soraParam && location.pathname === '/' && /^\d{1,3}$/.test(soraParam)) {
    const n = Number(soraParam);
    if (n >= 1 && n <= 114) {
      location.replace('/surah/' + n + '/');
      return;
    }
  }

  // قائمة الجوال
  const toggle = document.querySelector('[data-menu-toggle]');
  const nav = document.querySelector('[data-nav]');
  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // البحث الفوري
  const input = document.querySelector('[data-search-input]');
  if (input) {
    const items = Array.from(document.querySelectorAll('[data-search-item]'));
    const sections = Array.from(document.querySelectorAll('[data-search-section]'));
    const statusEl = document.querySelector('[data-search-status]');

    const normalize = (value) =>
      String(value || '')
        .toLowerCase()
        .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[ؤئ]/g, 'ء')
        .replace(/\s+/g, ' ')
        .trim();

    const searchable = items.map((el) => ({
      el,
      haystack: normalize(el.getAttribute('data-search') || el.textContent || ''),
    }));

    function apply() {
      const query = normalize(input.value);
      let visible = 0;
      for (const item of searchable) {
        const match = !query || item.haystack.includes(query);
        item.el.hidden = !match;
        if (match) visible += 1;
      }
      for (const section of sections) {
        const hasVisible = Array.from(section.querySelectorAll('[data-search-item]')).some((el) => !el.hidden);
        section.hidden = Boolean(query) && !hasVisible;
      }
      if (statusEl) statusEl.textContent = query ? `نتائج مطابقة: ${visible}` : '';
    }

    input.addEventListener('input', apply);
    input.addEventListener('search', apply);

    const q = params.get('q');
    if (q) {
      input.value = q;
      apply();
      input.focus();
    }

    document.addEventListener('keydown', (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) return;
      event.preventDefault();
      input.focus();
      input.select();
    });
  }

  // نسخ الرابط / مشاركة
  document.addEventListener('click', async (event) => {
    const copyUrl = event.target.closest('[data-copy-url]');
    if (copyUrl) {
      const url = copyUrl.getAttribute('data-copy-url') || location.href;
      const status = copyUrl.closest('[data-share]')?.querySelector('[data-share-status]');
      try {
        await navigator.clipboard.writeText(url);
        if (status) { status.textContent = 'تم نسخ الرابط'; setTimeout(() => { status.textContent = ''; }, 1800); }
      } catch {
        if (status) status.textContent = url;
      }
      return;
    }

    const copyAyah = event.target.closest('[data-copy-ayah]');
    if (copyAyah) {
      const n = copyAyah.getAttribute('data-copy-ayah');
      const text = copyAyah.getAttribute('data-copy-text') || '';
      const pageTitle = document.querySelector('h1')?.textContent?.trim() || '';
      const payload = pageTitle ? `${text}\n﴿${pageTitle} — ${n}﴾` : text;
      try {
        await navigator.clipboard.writeText(payload);
        const old = copyAyah.textContent;
        copyAyah.textContent = 'تم النسخ';
        setTimeout(() => { copyAyah.textContent = old; }, 1400);
      } catch {}
      return;
    }

    const fontBtn = event.target.closest('[data-font]');
    if (fontBtn) {
      const delta = Number(fontBtn.getAttribute('data-font'));
      const mushaf = document.querySelector('.mushaf');
      if (!mushaf) return;
      const current = parseFloat(getComputedStyle(mushaf).getPropertyValue('--ayah-size')) || 2.05;
      let next = current;
      if (delta === 0) next = 2.05;
      else next = Math.min(3.2, Math.max(1.4, current + delta * 0.15));
      mushaf.style.setProperty('--ayah-size', next.toFixed(2) + 'rem');
      localStorage.setItem('ayahSize', String(next));
      return;
    }
  });

  // حجم خط محفوظ
  const mushaf = document.querySelector('.mushaf');
  if (mushaf) {
    const saved = parseFloat(localStorage.getItem('ayahSize') || '');
    if (Number.isFinite(saved) && saved >= 1.2 && saved <= 3.5) {
      mushaf.style.setProperty('--ayah-size', saved.toFixed(2) + 'rem');
    }
  }
  // تطبيق الحجم عبر CSS variable
  const style = document.createElement('style');
  style.textContent = '.ayah-text{font-size:var(--ayah-size, clamp(1.7rem, 1.3rem + 1.2vw, 2.35rem));}';
  document.head.appendChild(style);

  // إظهار/إخفاء الترجمة
  const trToggle = document.querySelector('[data-toggle-translation]');
  if (trToggle) {
    const saved = localStorage.getItem('showTranslation');
    if (saved === '0') { trToggle.checked = false; document.body.classList.add('hide-translation'); }
    trToggle.addEventListener('change', () => {
      document.body.classList.toggle('hide-translation', !trToggle.checked);
      localStorage.setItem('showTranslation', trToggle.checked ? '1' : '0');
    });
  }
})();
