/* ==========================================================================
   views/notlar.js : HMGS notları
   Üç yüz: Dersler (kart ızgarası → ders sayfası), Sayılar (kendini sına),
   Taktik (sınav iskeleti). Olaylar kendi host'unda, data-na ile yakalanır;
   main.js'teki data-act akışına karışmaz.
   © 2026 Yusuf GÜNAY, Tüm Hakları Saklıdır.
   ========================================================================== */

import { esc } from '../ui.js';
import { DERSLER, SINAV, TAKTIK, ZAMAN } from '../notlar-data.js';
import { HAP } from '../hap-data.js';
import { hapTaze, hapKaydet, hapVade, todayKey } from '../store.js';

const ui = { mod: 'oku', ders: null, hd: null, gizli: false, acik: new Set(), ac: new Set(), goster: new Set(), tekrar: new Set() };
let bagli = false;

const host = () => document.getElementById('view-notlar');
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const ara = d => `${d.aralik[0]}–${d.aralik[1]}`;
const MAX = Math.max(...DERSLER.map(d => d.soru));

/* ---------- sınav kartları: önce hatırla, sonra aç ----------
   Kart okunmaz, hatırlanır (28 Kasım 2026). Kalın yazılan çekirdek boşluk olur;
   kişi boşluğu zihninde doldurur, sonra açar ve kendini puanlar. Hatırlanan
   kart 3-8-20-45 gün sonra geri gelir (store.js hapTaze). Gerekçe: yeniden
   okuma düşük fayda, kendini sınama + aralıklı tekrar en yüksek fayda
   (Dunlosky vd. 2013; Rawson & Dunlosky, aralıklı yeniden öğrenme). */
const okundu = id => hapTaze(id);
export function hapDurum() {
  return { toplam: HAP.length, okunan: HAP.filter(h => hapTaze(h.id)).length };
}
/** Kalın çekirdeği boşluğa çevirir; boşluğa dokununca yalnız o açılır. */
const bosluklu = s => esc(s).replace(/\*\*(.+?)\*\*/g,
  (_, g) => `<button type="button" class="hp-gap" data-na="hp-gap" aria-label="Boşluğu aç">${g}</button>`);
const gunSonra = id => {
  const v = hapVade(id);
  if (!v) return '';
  const g = Math.round((Date.parse(v) - Date.parse(todayKey())) / 864e5);
  return g > 0 ? `${g} gün sonra yeniden sorulur` : '';
};

function seg() {
  const b = (k, t) => `<button data-na="mod" data-k="${k}" aria-pressed="${ui.mod === k}">${t}</button>`;
  return `<div class="nt-seg" role="tablist">${b('oku', 'Oku')}${b('dersler', 'Dersler')}${b('sayilar', 'Sayılar')}${b('taktik', 'Taktik')}</div>`;
}

/* ---------- Oku: sınav sırasıyla konu kartları ---------- */

const TIK = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2l2.3 2.3 4.7-5"/></svg>';

const KISA = {
  anayasa: 'Anayasa', aymyargi: 'Anayasa Yargısı', idare: 'İdare', iyuk: 'İYUK', medeni: 'Medeni',
  borclar: 'Borçlar', ticaret: 'Ticaret', hmk: 'HMK', icra: 'İcra İflas', ceza: 'Ceza', cmk: 'CMK',
  is: 'İş', vergi: 'Vergi', avukatlik: 'Avukatlık', felsefe: 'Felsefe', tarih: 'Hukuk Tarihi',
  milletlerarasi: 'Milletlerarası', mohuk: 'MÖHUK', genelkamu: 'Genel Kamu'
};
const OKU_DERS = DERSLER.filter(d => HAP.some(h => h.d === d.id));
const dersKart = id => HAP.filter(h => h.d === id);

/** Okumada açık ders: seçilen, yoksa ilk okunmamış kartın dersi. */
function aktifDers() {
  if (ui.hd && OKU_DERS.some(d => d.id === ui.hd)) return ui.hd;
  const ilk = HAP.find(h => !okundu(h.id));
  return (ilk ? ilk.d : OKU_DERS[0].id);
}

function hapKart(h) {
  const ok = okundu(h.id);
  const bas = `<button class="hp-head" data-na="hp-ac" data-id="${h.id}" ${ok ? '' : 'tabindex="-1"'}>
      <span class="hp-title">${esc(h.k)}</span>
      <span class="hp-f">${esc(h.f)}</span>
    </button>`;
  const tuzak = h.t ? `<p class="hp-trap"><span>Tuzak</span>${md(h.t)}</p>` : '';

  // Hazır kart: katlı durur, başlığa dokununca açık hâliyle okunur.
  if (ok) {
    const acik = ui.ac.has(h.id);
    return `<article class="hp-card is-read${acik ? '' : ' is-folded'}" id="hp-${h.id}">
      ${bas}
      ${acik ? `<ul class="hp-list">${h.m.map(x => `<li>${md(x)}</li>`).join('')}</ul>${tuzak}` : ''}
      <button class="hp-done" data-na="hp-geri" data-id="${h.id}" aria-pressed="true" title="${esc(gunSonra(h.id) || 'Hazır')} · dokununca bugün yeniden sorulur">${TIK}Hazır</button>
    </article>`;
  }

  // Sırası gelen kart: boşluklar kapalı; Göster'den sonra kişi kendini puanlar.
  const acik = ui.goster.has(h.id);
  const tekrar = ui.tekrar.has(h.id);
  return `<article class="hp-card is-due${acik ? ' is-open' : ''}" id="hp-${h.id}">
    ${bas}
    <ul class="hp-list">${h.m.map(x => `<li>${acik ? md(x) : bosluklu(x)}</li>`).join('')}</ul>
    ${acik ? tuzak : ''}
    <div class="hp-acts">
      ${tekrar && !acik ? '<span class="hp-again">Bir kez daha</span>' : ''}
      ${acik
        ? `<button class="hp-btn hp-miss" data-na="hp-bilemedim" data-id="${h.id}">Bilemedim</button>
           <button class="hp-btn hp-hit" data-na="hp-bildim" data-id="${h.id}">${TIK}Hatırladım</button>`
        : `<button class="hp-btn hp-show" data-na="hp-goster" data-id="${h.id}">Göster</button>`}
    </div>
  </article>`;
}

function dersSayac(id) {
  const k = dersKart(id);
  return { n: k.length, ok: k.filter(h => okundu(h.id)).length };
}

function rehber(aktif) {
  const { toplam, okunan } = hapDurum();
  const satir = OKU_DERS.map(d => {
    const { n, ok } = dersSayac(d.id);
    const tam = ok === n;
    return `<li><button class="hp-toc-b${tam ? ' is-done' : ''}" data-na="hp-ders" data-id="${d.id}" aria-current="${d.id === aktif}">
      <span class="hp-toc-n"><span class="hp-toc-l">${esc(d.ad)}</span><span class="hp-toc-s">${esc(KISA[d.id] || d.ad)}</span></span>
      <span class="hp-toc-c">${tam ? TIK : `${ok}/${n}`}</span>
    </button></li>`;
  }).join('');
  return `<nav class="hp-rail" aria-label="Dersler">
    <div class="hp-rail-top">
      <span class="hp-rail-t"><b>${okunan}</b> / ${toplam} hazır</span>
      <span class="hp-prog-bar"><i style="width:${Math.round((okunan / toplam) * 100)}%"></i></span>
    </div>
    <ol class="hp-toc">${satir}</ol>
  </nav>`;
}

function oku() {
  const id = aktifDers();
  const i = OKU_DERS.findIndex(d => d.id === id);
  const d = OKU_DERS[i], onc = OKU_DERS[i - 1], snr = OKU_DERS[i + 1];
  const { n, ok } = dersSayac(id);
  const { toplam, okunan } = hapDurum();
  const tam = ok === n;
  const sonrakiEksik = OKU_DERS.slice(i + 1).find(x => dersSayac(x.id).ok < dersSayac(x.id).n)
    || OKU_DERS.slice(0, i).find(x => dersSayac(x.id).ok < dersSayac(x.id).n);
  const bitis = okunan === toplam
    ? '<p class="hp-end-t">Bütün kartlar hazır. Sırası gelen kart burada yeniden açılır.</p>'
    : tam ? `<p class="hp-end-t">${esc(KISA[id] || d.ad)} hazır.</p>` : '';
  const ileri = tam && sonrakiEksik && sonrakiEksik !== snr ? sonrakiEksik : snr;
  return `<div class="hp-wrap">
    ${rehber(id)}
    <div class="hp-main" id="hp-main">
      <header class="hp-dh">
        <p class="nt-eyebrow">Soru ${ara(d)} · ${d.soru} soru</p>
        <h2 class="hp-dt">${esc(d.ad)}</h2>
        <p class="hp-dm">${n} kart${ok ? ` · ${ok} hazır` : ''}</p>
      </header>
      <div class="hp-grid">${dersKart(id).map(hapKart).join('')}</div>
      <footer class="hp-end${tam ? ' is-cue' : ''}" id="hp-end">
        ${bitis}
        <nav class="nt-pager">
          ${onc ? `<button data-na="hp-ders" data-id="${onc.id}"><small>Önceki</small>${esc(onc.ad)}</button>` : '<span></span>'}
          ${ileri ? `<button class="nt-next" data-na="hp-ders" data-id="${ileri.id}"><small>${ileri === snr ? 'Sonraki' : 'Kalan'}</small>${esc(ileri.ad)}</button>` : '<span></span>'}
        </nav>
      </footer>
    </div>
  </div>`;
}

/** Ders değiştir; sayfayı dersin başına getir. */
function dersAc(id) {
  ui.hd = id;
  ciz();
  const m = document.getElementById('hp-main');
  const y = m ? m.getBoundingClientRect().top + window.scrollY - 90 : 0;
  if (window.scrollY > y) window.scrollTo({ top: Math.max(0, y) });
  document.querySelector('.hp-toc-b[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

/** Bugün rotasından doğrudan okuma kartlarına gelmek için. */
export function openHap() { ui.mod = 'oku'; ui.ders = null; ui.hd = null; }

function bas() {
  return `<header class="nt-head">
    ${ui.mod === 'oku' ? '' : '<p class="nt-eyebrow">Son okuma</p>'}
    <h1 class="nt-title">Sınav kartları</h1>
    <p class="nt-sub">${ui.mod === 'oku'
      ? 'Önce boşlukları zihninde doldur, sonra aç.'
      : 'Dört sınav, 460 soru. Ne çıkıyor, nerede tuzak var, hangi sayı sorulur.'}</p>
    ${seg()}
  </header>`;
}

/* ---------- Dersler ---------- */

function kart(d, i) {
  const w = Math.round((d.soru / MAX) * 100);
  return `<button class="nt-card" data-na="ders" data-id="${d.id}" style="--i:${i}">
    <span class="nt-card-top"><span class="nt-range">${ara(d)}</span><span class="nt-count">${d.soru} soru</span></span>
    <span class="nt-card-name">${esc(d.ad)}</span>
    <span class="nt-card-sum">${esc(d.ozet)}</span>
    <span class="nt-card-foot">
      <span class="nt-weight"><i style="width:${w}%"></i></span>
      ${d.ters >= 40 ? `<span class="nt-flag">Ters kök %${d.ters}</span>` : ''}
    </span>
  </button>`;
}

function dersler() {
  return `<div class="nt-grid">${DERSLER.map(kart).join('')}</div>`;
}

function tuzakHtml(t) {
  if (typeof t === 'string') return `<li class="nt-trap-note">${md(t)}</li>`;
  return `<li class="nt-trap"><span class="nt-trap-y"><em>Kurulan</em>${md(t.y)}</span><span class="nt-trap-d"><em>Doğrusu</em>${md(t.d)}</span></li>`;
}

function ezberKart(e, key) {
  const acik = !ui.gizli || ui.acik.has(key);
  return `<button class="nt-num${acik ? '' : ' is-hidden'}" data-na="ac" data-key="${key}" ${ui.gizli ? '' : 'tabindex="-1"'}>
    <span class="nt-num-v">${esc(e[0])}</span><span class="nt-num-t">${esc(e[1])}</span></button>`;
}

function sinaBtn() {
  return `<button class="nt-test" data-na="gizle" aria-pressed="${ui.gizli}">${ui.gizli ? 'Hepsini göster' : 'Kendini sına'}</button>`;
}

function dersSayfa(d) {
  const i = DERSLER.indexOf(d);
  const onc = DERSLER[i - 1], snr = DERSLER[i + 1];
  const top = Math.max(...d.cikan.map(c => c[1] || 1));
  const cikan = d.cikan.map(([t, n, s]) => `<li>
      <span class="nt-topic">${esc(t)}${s === 4 ? '<span class="nt-every">her sınavda</span>' : ''}</span>
      <span class="nt-bar"><i style="width:${Math.round(((n || 1) / top) * 100)}%"></i></span>
      <span class="nt-n">${n ?? ''}</span></li>`).join('');

  return `<article class="nt-detail">
    <button class="nt-back" data-na="geri">Tüm dersler</button>
    <div class="nt-d-head">
      <p class="nt-eyebrow">Soru ${ara(d)} · ${d.soru} soru · ters kök %${d.ters}</p>
      <h2 class="nt-d-title">${esc(d.ad)}</h2>
      <p class="nt-d-sum">${esc(d.ozet)}</p>
    </div>

    <div class="nt-cols">
      <section class="nt-block">
        <h3 class="nt-h">Ne çıkıyor</h3>
        <ul class="nt-topics">${cikan}</ul>
        ${d.yok ? `<p class="nt-none"><b>Hiç sorulmadı.</b> ${md(d.yok)}</p>` : ''}
      </section>
      <aside class="nt-callout">
        <h3 class="nt-h">Sınavda</h3>
        <p>${md(d.sinavda)}</p>
      </aside>
    </div>

    <section class="nt-block">
      <h3 class="nt-h">Tuzaklar</h3>
      <ul class="nt-traps">${d.tuzak.map(tuzakHtml).join('')}</ul>
    </section>

    <section class="nt-block">
      <div class="nt-h-row"><h3 class="nt-h">Ezber</h3>${sinaBtn()}</div>
      <div class="nt-nums">${d.ezber.map((e, j) => ezberKart(e, d.id + ':' + j)).join('')}</div>
    </section>

    <nav class="nt-pager">
      ${onc ? `<button data-na="ders" data-id="${onc.id}"><small>Önceki</small>${esc(onc.ad)}</button>` : '<span></span>'}
      ${snr ? `<button class="nt-next" data-na="ders" data-id="${snr.id}"><small>Sonraki</small>${esc(snr.ad)}</button>` : '<span></span>'}
    </nav>
  </article>`;
}

/* ---------- Sayılar ---------- */

function sayilar() {
  const gruplar = DERSLER.map(d => `<section class="nt-sgroup">
      <h3 class="nt-sgroup-h"><span>${esc(d.ad)}</span><span class="nt-range">${ara(d)}</span></h3>
      <div class="nt-nums">${d.ezber.map((e, j) => ezberKart(e, d.id + ':' + j)).join('')}</div>
    </section>`).join('');
  return `<div class="nt-h-row nt-s-top"><p class="nt-s-lead">Bütün derslerin sayıları ve eşleştirmeleri, sınav sırasıyla. Kapatıp tek tek aç.</p>${sinaBtn()}</div>${gruplar}`;
}

/* ---------- Taktik ---------- */

function serit() {
  let x = 0;
  const parca = DERSLER.map(d => {
    const w = (d.soru / SINAV.soru) * 100;
    const s = `<button class="nt-strip-seg${d.ters >= 40 ? ' is-hot' : ''}" data-na="ders" data-id="${d.id}" style="left:${x}%;width:${w}%" title="${esc(d.ad)} · ${ara(d)}"></button>`;
    x += w;
    return s;
  }).join('');
  const etiket = [1, 19, 34, 46, 58, 70, 76, 85, 91, 97, 120]
    .map(n => `<span style="left:${n === SINAV.soru ? 100 : ((n - 1) / SINAV.soru) * 100}%">${n}</span>`).join('');
  return `<div class="nt-strip">${parca}</div><div class="nt-strip-axis">${etiket}</div>
    <p class="nt-legend"><i class="k"></i> Koyu dilim: kökün en az %40'ı ters. Dilime dokun, dersi aç.</p>`;
}

function taktik() {
  const kural = TAKTIK.map((k, i) => `<li><span class="nt-rule-i">${i + 1}</span><div><b>${esc(k.b)}</b><p>${esc(k.t)}</p></div></li>`).join('');
  const topDk = ZAMAN.reduce((a, z) => a + z[2], 0);
  const zaman = ZAMAN.map(([r, a, dk]) => `<tr><td class="nt-range">${r}</td><td>${esc(a)}</td>
      <td class="nt-tbar"><i style="width:${Math.round((dk / 24) * 100)}%"></i></td><td class="nt-dk">${dk} dk</td></tr>`).join('');
  const ters = [...DERSLER].sort((a, b) => b.ters - a.ters).map(d => `<li>
      <span>${esc(d.ad)}</span><span class="nt-bar${d.ters >= 40 ? ' is-hot' : ''}"><i style="width:${d.ters}%"></i></span><span class="nt-n">%${d.ters}</span></li>`).join('');

  return `<section class="nt-block">
      <div class="nt-facts">
        <div><b>${SINAV.soru}</b><span>soru</span></div>
        <div><b>${SINAV.dakika}</b><span>dakika</span></div>
        <div><b>77,5</b><span>saniye / soru</span></div>
      </div>
      <h3 class="nt-h">Blok haritası</h3>
      <p class="nt-note">Dersler her sınavda aynı soru numaralarında, aynı sayıda geliyor.</p>
      ${serit()}
    </section>
    <section class="nt-block"><h3 class="nt-h">Kurallar</h3><ol class="nt-rules">${kural}</ol></section>
    <div class="nt-cols">
      <section class="nt-block"><h3 class="nt-h">Zaman planı</h3>
        <table class="nt-time"><tbody>${zaman}</tbody>
        <tfoot><tr><td></td><td>Toplam</td><td></td><td class="nt-dk">${topDk} dk</td></tr></tfoot></table>
      </section>
      <section class="nt-block"><h3 class="nt-h">Ters kök oranı</h3><ul class="nt-topics nt-ters">${ters}</ul></section>
    </div>`;
}

/* ---------- yaşam döngüsü ---------- */

function ciz() {
  const h = host();
  if (!h) return;
  let govde;
  if (ui.mod === 'dersler') {
    const d = ui.ders && DERSLER.find(x => x.id === ui.ders);
    govde = d ? dersSayfa(d) : dersler();
  } else if (ui.mod === 'oku') govde = oku();
  else if (ui.mod === 'sayilar') govde = sayilar();
  else govde = taktik();
  const detay = ui.mod === 'dersler' && ui.ders;
  h.innerHTML = `<div class="wrap nt">${detay ? '' : bas()}<div class="nt-body" data-mod="${ui.mod}">${govde}</div></div>`;
}

function tikla(e) {
  const el = e.target.closest('[data-na]');
  if (!el || !host().contains(el)) return;
  const na = el.dataset.na;
  if (na === 'mod') { ui.mod = el.dataset.k; ui.ders = null; ciz(); window.scrollTo({ top: 0 }); }
  else if (na === 'ders') { ui.mod = 'dersler'; ui.ders = el.dataset.id; ciz(); window.scrollTo({ top: 0 }); }
  else if (na === 'geri') { ui.ders = null; ciz(); window.scrollTo({ top: 0 }); }
  else if (na === 'gizle') { ui.gizli = !ui.gizli; ui.acik.clear(); ciz(); }
  else if (na === 'hp-gap') {
    // Tek boşluğu aç; kartta kapalı boşluk kalmadıysa kart açılmış sayılır.
    el.classList.add('is-open');
    const kart = el.closest('.hp-card');
    if (kart && !kart.querySelector('.hp-gap:not(.is-open)')) {
      ui.goster.add(kart.id.slice(3));
      ciz();
    }
  }
  else if (na === 'hp-goster') { ui.goster.add(el.dataset.id); ciz(); }
  else if (na === 'hp-bildim' || na === 'hp-bilemedim') {
    const id = el.dataset.id, bildi = na === 'hp-bildim';
    hapKaydet(id, bildi);
    ui.goster.delete(id);
    if (bildi) ui.tekrar.delete(id); else ui.tekrar.add(id);
    const d = HAP.find(x => x.id === id)?.d;
    ui.hd = d || ui.hd;
    ciz();
    // Sıradaki kart: bundan sonraki ilk açık kart, yoksa baştan. Bilemediğin
    // kart dersin sonunda yeniden önüne gelir (hatırlayana kadar sına).
    const kartlar = dersKart(d);
    const i = kartlar.findIndex(x => x.id === id);
    const sonraki = kartlar.slice(i + 1).find(x => !okundu(x.id))
      || kartlar.slice(0, i).find(x => !okundu(x.id));
    const hedef = document.getElementById(sonraki ? 'hp-' + sonraki.id : (bildi ? 'hp-end' : 'hp-' + id));
    if (hedef) hedef.scrollIntoView({ behavior: 'smooth', block: sonraki ? 'start' : 'center' });
  }
  else if (na === 'hp-geri') {
    hapKaydet(el.dataset.id, false);
    ui.ac.delete(el.dataset.id);
    ciz();
  }
  else if (na === 'hp-ac') {
    const id = el.dataset.id;
    if (!okundu(id)) return;
    ui.ac.has(id) ? ui.ac.delete(id) : ui.ac.add(id);
    ciz();
  }
  else if (na === 'hp-ders') dersAc(el.dataset.id);
  else if (na === 'ac' && ui.gizli) {
    const k = el.dataset.key;
    ui.acik.has(k) ? ui.acik.delete(k) : ui.acik.add(k);
    el.classList.toggle('is-hidden', !ui.acik.has(k));
  }
}

/** Okumada ← → ile ders değiştir. */
function tus(e) {
  if (ui.mod !== 'oku' || !host()?.classList.contains('on')) return;
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const i = OKU_DERS.findIndex(d => d.id === aktifDers());
  const h = OKU_DERS[i + (e.key === 'ArrowRight' ? 1 : -1)];
  if (h) { e.preventDefault(); dersAc(h.id); }
}

/** Başka görünümden belirli bir dersin notunu açmak için (ör. Konular). */
export function openDers(id) {
  if (!DERSLER.some(d => d.id === id)) return;
  ui.mod = 'dersler'; ui.ders = id;
}

export function render() {
  const h = host();
  if (!h) return;
  if (!bagli) { h.addEventListener('click', tikla); document.addEventListener('keydown', tus); bagli = true; }
  ciz();
  if (ui.mod === 'oku') document.querySelector('.hp-toc-b[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
