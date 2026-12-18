/* ==========================================================================
   motion.js — AKICI GEÇİŞ, AÇILIR/KAPANIR FİZİĞİ VE KAYAN SEKME İMLECİ
   Sıfır bağımlılık · Yalnız GPU dostu transform/opacity · Kesintiye dayanıklı
   prefers-reduced-motion ve JSDOM tam uyumlu.
   ========================================================================== */
/* © 2026 Yusuf GÜNAY — Tüm Hakları Saklıdır / All Rights Reserved.
   Bu dosya HMGS projesinin tescilli kaynak kodudur. İzinsiz kopyalama, türetme
   veya yeniden yayınlama yasaktır. Lisans: depo kökündeki LICENSE dosyası. */

const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EASE_IN_OUT = 'cubic-bezier(0.4, 0, 0.2, 1)';

const detailsAnims = new WeakMap();
const revealAnims = new WeakMap();
const prevPillRect = new Map();

let initialized = false;
let syncRaf = 0;
let isSyncing = false;

function reducedMotion() {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {
    return false;
  }
}

function canAnimate(el) {
  return !!(el && typeof el.animate === 'function' && !reducedMotion());
}

/* ---------- 1. TÜM <details> PANELLERİ İÇİN AKICI AÇILMA / KAPANMA ---------- */

function toggleSmoothDetails(details, summary) {
  const prev = detailsAnims.get(details);
  if (prev) {
    prev.cancel();
    detailsAnims.delete(details);
  }

  const isClosing = details.hasAttribute('open') && !details.classList.contains('is-closing');
  const startH = details.offsetHeight;

  if (isClosing) {
    details.classList.add('is-closing');
    details.style.overflow = 'hidden';

    // Kapanış hedefi: yalnız summary + kenar/iç boşluk yüksekliği
    const cs = window.getComputedStyle(details);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const borderY = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const endH = Math.ceil(summary.offsetHeight + padY + borderY);

    const anim = details.animate(
      { height: [`${startH}px`, `${endH}px`] },
      { duration: 195, easing: EASE_IN_OUT }
    );
    detailsAnims.set(details, anim);

    const content = [...details.children].filter(c => c !== summary);
    content.forEach(c => {
      try {
        c.animate(
          { opacity: [1, 0], transform: ['translateY(0)', 'translateY(-4px)'] },
          { duration: 150, easing: 'ease-out', fill: 'forwards' }
        );
      } catch (e) {}
    });

    anim.onfinish = () => {
      details.removeAttribute('open');
      details.classList.remove('is-closing');
      details.style.height = '';
      details.style.overflow = '';
      content.forEach(c => {
        try { c.getAnimations().forEach(a => a.cancel()); } catch (e) {}
      });
      detailsAnims.delete(details);
      scheduleIndicatorSync();
    };
    anim.oncancel = () => {
      details.classList.remove('is-closing');
      details.style.height = '';
      details.style.overflow = '';
      content.forEach(c => {
        try { c.getAnimations().forEach(a => a.cancel()); } catch (e) {}
      });
    };
    return;
  }

  // Açılış
  details.classList.remove('is-closing');
  details.style.overflow = 'hidden';
  details.style.height = `${startH}px`;
  details.setAttribute('open', '');

  const endH = details.scrollHeight;
  const content = [...details.children].filter(c => c !== summary);

  const anim = details.animate(
    { height: [`${startH}px`, `${endH}px`] },
    { duration: 245, easing: EASE_OUT }
  );
  detailsAnims.set(details, anim);

  content.forEach(c => {
    try {
      c.animate(
        { opacity: [0, 1], transform: ['translateY(-6px)', 'translateY(0)'] },
        { duration: 230, easing: EASE_OUT }
      );
    } catch (e) {}
  });

  anim.onfinish = () => {
    details.style.height = '';
    details.style.overflow = '';
    detailsAnims.delete(details);
    scheduleIndicatorSync();
  };
  anim.oncancel = () => {
    details.style.height = '';
    details.style.overflow = '';
  };
}

function onDetailsClick(e) {
  const summary = e.target && e.target.closest ? e.target.closest('summary') : null;
  if (!summary) return;
  // Özet içinde düğme/link varsa kendi eylemini bozma
  const interactive = e.target.closest('button, a, input, select');
  if (interactive && summary.contains(interactive) && interactive !== summary) return;

  const details = summary.parentElement;
  if (!details || details.tagName !== 'DETAILS') return;
  if (!canAnimate(details)) return;

  e.preventDefault();
  toggleSmoothDetails(details, summary);
}

/* ---------- 2. [data-act="reveal"] KUTULARI İÇİN AKICI AÇILMA / KAPANMA ---------- */

/**
 * Reveal gövdesini açar/kapatır.
 * Test sözleşmesi (smoke.mjs): açılırken body.style.display hemen 'block' olur.
 */
export function animateReveal(trigger, body) {
  if (!body) return;
  const prev = revealAnims.get(body);
  if (prev) {
    prev.cancel();
    revealAnims.delete(body);
  }

  const isOpen = body.style.display !== 'none' && !body.classList.contains('is-closing');
  const hint = trigger ? trigger.querySelector('.hint') : null;

  if (isOpen) {
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (hint) hint.textContent = 'göster';

    if (!canAnimate(body)) {
      body.style.display = 'none';
      return;
    }

    body.classList.add('is-closing');
    const startH = body.offsetHeight;
    body.style.overflow = 'hidden';

    const anim = body.animate(
      {
        height: [`${startH}px`, '0px'],
        opacity: [1, 0],
        paddingTop: [window.getComputedStyle(body).paddingTop, '0px'],
        paddingBottom: [window.getComputedStyle(body).paddingBottom, '0px'],
      },
      { duration: 185, easing: EASE_IN_OUT }
    );
    revealAnims.set(body, anim);

    anim.onfinish = () => {
      body.style.display = 'none';
      body.style.overflow = '';
      body.classList.remove('is-closing');
      revealAnims.delete(body);
    };
    anim.oncancel = () => {
      body.style.overflow = '';
      body.classList.remove('is-closing');
    };
    return;
  }

  // Açılış: display hemen 'block' (smoke test + ölçüm)
  body.classList.remove('is-closing');
  body.style.display = 'block';
  if (trigger) trigger.setAttribute('aria-expanded', 'true');
  if (hint) hint.textContent = 'kapat';

  if (!canAnimate(body)) return;

  const cs = window.getComputedStyle(body);
  const padTop = cs.paddingTop;
  const padBot = cs.paddingBottom;
  const endH = body.scrollHeight;
  body.style.overflow = 'hidden';

  const anim = body.animate(
    {
      height: ['0px', `${endH}px`],
      opacity: [0, 1],
      paddingTop: ['0px', padTop],
      paddingBottom: ['0px', padBot],
    },
    { duration: 235, easing: EASE_OUT }
  );
  revealAnims.set(body, anim);

  anim.onfinish = () => {
    body.style.overflow = '';
    revealAnims.delete(body);
  };
  anim.oncancel = () => {
    body.style.overflow = '';
  };
}

/* ---------- 3. KAYAN SEKME / SEGMENT İMLECİ (GPU FLIP) ---------- */

const PILL_GROUPS = [
  { key: 'top-nav',    sel: '.topbar .nav',               item: 'button:not([hidden])', active: 'button[aria-current="true"]:not([hidden])' },
  { key: 'ogren-bar',  sel: '#ogren-bar .ogren-bar-inner', item: '.ogren-tab',           active: '.ogren-tab.on, .ogren-tab[aria-selected="true"]' },
  { key: 'nt-seg',     sel: '.view.on .nt-seg',           item: 'button',               active: 'button[aria-pressed="true"]' },
  { key: 'fl-mod',     sel: '.view.on .fl-mod',           item: 'button',               active: 'button.on, button[aria-selected="true"]' },
  { key: 'sk-filtre',  sel: '.view.on .sk-filtre',        item: 'button',               active: 'button.on' },
  { key: 'tempo-seg',  sel: '.view.on .tempo-seg',        item: '.tempo-btn',           active: '.tempo-btn.on' },
  { key: 'dr-mod',     sel: '.view.on .dr-mod',           item: '.dr-mod-btn',          active: '.dr-mod-btn.on, .dr-mod-btn[aria-selected="true"]' },
];

function positionPill(container, key, activeSel, animate = true) {
  if (!container) return;
  const active = container.querySelector(activeSel);
  let pill = container.querySelector(':scope > .ui-pill');

  if (!active || active.offsetWidth === 0 || active.offsetHeight === 0) {
    if (pill) pill.style.opacity = '0';
    container.classList.remove('has-pill');
    return;
  }

  if (!pill) {
    pill = document.createElement('span');
    pill.className = 'ui-pill';
    pill.setAttribute('aria-hidden', 'true');
    container.insertBefore(pill, container.firstChild);
  }

  const isMobileTopNav = key === 'top-nav'
    && typeof window !== 'undefined'
    && window.innerWidth <= 760;

  let x = active.offsetLeft;
  let y = active.offsetTop;
  let w = active.offsetWidth;
  let h = active.offsetHeight;

  // Masaüstü ve mobilde imleç aktif sekmenin tam yuvarlak hapı olarak akıcı kayar

  const nextRect = { x, y, w, h, mobile: isMobileTopNav };
  const prev = prevPillRect.get(key);

  pill.style.left = `${x}px`;
  pill.style.top = `${y}px`;
  pill.style.width = `${w}px`;
  pill.style.height = `${h}px`;
  pill.style.opacity = '1';
  container.classList.add('has-pill');

  if (
    animate &&
    prev &&
    prev.mobile === isMobileTopNav &&
    (prev.x !== x || prev.y !== y || prev.w !== w || prev.h !== h) &&
    canAnimate(pill)
  ) {
    const dx = prev.x - x;
    const dy = prev.y - y;
    const sx = w > 0 ? prev.w / w : 1;
    const sy = h > 0 ? prev.h / h : 1;

    try {
      pill.getAnimations().forEach(a => a.cancel());
      pill.animate(
        [
          { transformOrigin: 'top left', transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
          { transformOrigin: 'top left', transform: 'translate3d(0, 0, 0) scale(1, 1)' },
        ],
        { duration: 240, easing: EASE_OUT }
      );
    } catch (e) {}
  }

  prevPillRect.set(key, nextRect);
}

export function syncIndicators(animate = true) {
  if (typeof document === 'undefined' || isSyncing) return;
  isSyncing = true;
  try {
  for (const g of PILL_GROUPS) {
    const el = document.querySelector(g.sel);
    if (!el) continue;
    // Gizli kapsayıcıda (ör. #ogren-bar[hidden]) ölçüm yapma
    if (el.offsetParent === null && window.getComputedStyle(el).position !== 'fixed') continue;
    positionPill(el, g.key, g.active, animate);
  }
  } finally { isSyncing = false; }
}

export function scheduleIndicatorSync(animate = true) {
  if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
  if (syncRaf) cancelAnimationFrame(syncRaf);
  syncRaf = requestAnimationFrame(() => {
    syncRaf = 0;
    syncIndicators(animate);
  });
}

/* ---------- 4. BAŞLATMA ---------- */

export function initMotion() {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;

  document.addEventListener('click', onDetailsClick);

  // Pencere boyutu veya yazı boyutu değişince imleçleri anında hizala (zıplatmadan)
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => scheduleIndicatorSync(false), { passive: true });
  }

  // Görünümler innerHTML ile yeniden çizildiğinde segment imleçlerini otomatik kaydır
  if (typeof MutationObserver === 'function') {
    const main = document.querySelector('main');
    if (main) {
      const mo = new MutationObserver(() => { if (!isSyncing) scheduleIndicatorSync(true); });
      mo.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-selected', 'aria-pressed'] });
    }
    const nav = document.querySelector('.topbar .nav');
    if (nav) {
      const no = new MutationObserver(() => { if (!isSyncing) scheduleIndicatorSync(true); });
      no.observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-current', 'hidden'] });
    }
  }

  scheduleIndicatorSync(false);
}
