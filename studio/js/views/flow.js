/* ==========================================================================
   views/flow.js — KONULAR: TEK SÜTUN KONU OKUMA (ÖĞREN + ÖZET ÇİFT MOD)
   Sıra: ders + konu listesi (kenarda) → mod seçici (Öğren / Özet) → sınav şeridi
         → metin + örnekler + karıştırma kutusu → mini kontrol → görsel
         → sınav röntgeni / tuzaklar → zihin turu → bu konunun soruları + önceki/sonraki
   ========================================================================== */
/* © 2026 Yusuf GÜNAY — Tüm Hakları Saklıdır / All Rights Reserved.
   Bu dosya HMGS projesinin tescilli kaynak kodudur. İzinsiz kopyalama, türetme
   veya yeniden yayınlama yasaktır. Lisans: depo kökündeki LICENSE dosyası. */

import {
  esc, rich, $,
  groupLegalRefs, topicHeading, topicShort, shortRef, isCitation, citationParts, richBlock } from '../ui.js';
import { SUBJECTS, subjectName, topicsOf, topicById, questionsOfTopic, questionById, V3_TYPES } from '../data.js';
import { SINAV_KONULARI } from '../sinav-konulari.js';
import { markTopicRead, save, state, todayKey } from '../store.js';
import { topicMastery, MASTERY_LABEL } from '../engine.js';
import { kitapPaneliHTML, ozetEtiketiHTML, kitapVar } from '../kitap.js';
import { DERSLER } from '../notlar-data.js';
import { openDers as notlarAc } from './notlar.js';
import { splitExplanation, negativeBannerHTML, highlightAnchorsHTML } from '../adhd.js';

let cur = { subjectId: 'medeni_hukuk', topicId: null };
const ODAK_KEY = 'hmgs_odak_okuma';
let odakKayit = true;
try { odakKayit = localStorage.getItem(ODAK_KEY) !== '0'; } catch (_) { /* yok say */ }
const ui = { odak: odakKayit, menu: false, toc: false, q: '', sinav: false, sinavTum: true, mod: null, modTopic: null };
const inlineAns = new Map(); // topicId -> { qId, chosen }
/* Önce hatırla (3 Aralık 2026): konu ilk okunuşta açık metindir. Başka bir
   gün geri gelinirse kalın çekirdekler boşluk olur; kişi zihninde doldurur,
   dokununca açılır. Yeniden okuma düşük, hatırlama yüksek fayda (Dunlosky 2013;
   sınav kartlarıyla aynı mekanik, aynı .hp-gap). Son ziyaretten sonra eklenen
   blok (b.t) açık gelir: okunmamış şeyin boşluğu olmaz.
   hat = { id, gun: önceki ziyaret günü (bugünse null), acik } */
let hat = null;
const BOSLUK = /<mark>((?:[^<]|<mark class="adhd-anchor">[^<]*<\/mark>)+)<\/mark>/g;
const bosluk = html => html.replace(BOSLUK, (_, g) =>
  `<button type="button" class="hp-gap" data-fl="gap" aria-label="Boşluğu aç">${g.replace(/<[^>]+>/g, '')}</button>`);
let bagli = false;

/* Eski topics.js görselleri sade başlıkla kaymış 4 konu + 3 ikincil görsel:
   yanlış konunun etkileşimli aracını göstermemek için sade/derin modda gizlenir. */
const YANLIS_GORSEL = new Set(['tpc_medeni_003', 'tpc_idare_004', 'tpc_hmk_009', 'tpc_hmk_011']);
const YANLIS_GORSEL_EK = new Set(['tpc_idare_004', 'tpc_cmk_002', 'tpc_tarih_002']);
const GORSEL_DOKUNMA = new Set([
  'id', 'kind', 'inner', 'tone', 'bin', 'unit', 'icon', 'color', 'key',
  'type', 'visualType', 'op', 'field', 'formula', 'answer', 'pool', 'correct',
  'target', 'source', 'nodeId', 'parentId', 'rel', 'className', 'cls'
]);

const GORSEL_MADDE_PAREN = /\s*\([^()]*?(?:\bm\.|\bmd\.|\bmadde|sayılı|\bsk\b)\s*\d[^()]*\)/gi;
const GORSEL_MADDE_METIN = /(?:\d{3,4}\s*sayılı\s*[^,.;<]{0,40}?\s*)?(?:(?<![A-Za-zÇĞİÖŞÜçğıöşü])[A-ZÇĞİÖŞÜ]{2,6}\s+)?(?<![A-Za-zçğıöşü])(?:[mM]\.|md\.|madde)\s*\d[\dIVX\/.,\-–&]*(?:\s*(?:ve|&|,)\s*(?:(?:[mM]\.|md\.)\s*)?\d[\dIVX\/.,\-–]*)*(?:\s*(?:uyarınca|gereğince|hükmüne göre|hükmü gereği|kapsamında|der ki:?|['’](?:ye|ya|e|a)\s*göre|['’](?:te|ta|de|da|ten|tan|den|dan|nin|nın|nun|nün|i|ı|u|ü)))?\s*[:,;]?\s*/gi;
function maddesizGorsel(s) {
  const str = String(s || '');
  const parcalar = str.split(/(<[^>]+>)/g);
  for (let i = 0; i < parcalar.length; i += 2) {
    if (!parcalar[i]) continue;
    parcalar[i] = parcalar[i]
      .replace(GORSEL_MADDE_PAREN, '')
      .replace(GORSEL_MADDE_METIN, ' ')
      .replace(/\(\s*[,;&]?\s*\)/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+([,.;:])/g, '$1');
  }
  return parcalar.join('').replace(/^\s*[·•:,;–—-]+\s*/, '').trim();
}
function temizGorselVeri(val, key) {
  if (typeof val === 'string') {
    if (key === 'law') return '';
    if (key === 'm' && /(?:^|\s)(?:[A-ZÇĞİÖŞÜ]{2,6}\s+)?(?:m|md)\.\s*\d/i.test(val)) return '';
    if (key && GORSEL_DOKUNMA.has(key)) return val;
    return maddesizGorsel(val);
  }
  if (Array.isArray(val)) return val.map(x => temizGorselVeri(x, key));
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val)) out[k] = temizGorselVeri(val[k], k);
    return out;
  }
  return val;
}

const derinVar = t => !!(t && t.derin && Array.isArray(t.derin.bolumler) && t.derin.bolumler.length);

function aktifMod(t) {
  if (!derinVar(t)) return 'sade';
  if (ui.modTopic === t.id && (ui.mod === 'derin' || ui.mod === 'sade')) return ui.mod;
  // Başka gün geri gelindiyse Önce Hatırla (Özet) açılır; ilk ziyarette veya aynı günde Öğren (Derin) açılır.
  if (hat && hat.id === t.id && hat.gun) return 'sade';
  return 'derin';
}

function okumaDakika(S) {
  let metin = (S.giris || '') + ' ' + (S.akil || '') + ' ' + (S.tuzak || []).join(' ');
  for (const b of (S.bloklar || [])) metin += ' ' + (b.b || '') + ' ' + (b.m || '') + ' ' + (b.o || '');
  const kelime = metin.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(kelime / 185));
}

function derinOkumaDakika(D) {
  let metin = (D.kanca || '') + ' ' + (D.sinavRontgeni || []).join(' ');
  for (const b of (D.bolumler || [])) {
    metin += ' ' + (b.b || '') + ' ' + (b.m || '') + ' ' + (b.karistirma || '') + ' ' + (b.ornekler || []).join(' ');
  }
  for (const g of (D.baglantilar || [])) metin += ' ' + (g.etiket || '') + ' ' + (g.aciklama || '');
  for (const z of (D.zihinTuru || [])) metin += ' ' + (z.s || '') + ' ' + (z.c || '');
  const kelime = metin.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2, Math.round(kelime / 185));
}

function guncelleOkumaCubugu() {
  const host = $('#view-flow');
  const bar = host && host.querySelector('.sd-read-bar i');
  if (!bar || !host.classList.contains('on')) return;
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const oran = Math.min(1, Math.max(0, window.scrollY / max));
  bar.style.transform = `scaleX(${oran.toFixed(4)})`;
}

/* Stüdyo ders kimliği → Notlar ders kimliği */
const NOT_ID = {
  medeni_hukuk: 'medeni', borclar_hukuku: 'borclar', hmk: 'hmk', ticaret_hukuku: 'ticaret',
  ceza_hukuku: 'ceza', anayasa_hukuku: 'anayasa', idare_hukuku: 'idare', icra_iflas: 'icra',
  cmk: 'cmk', is_hukuku: 'is', vergi_hukuku: 'vergi', vergi_usul: 'vergi',
  milletlerarasi_hukuk: 'milletlerarasi', mohuk: 'mohuk', avukatlik: 'avukatlik',
  anayasa_yargisi: 'aymyargi', iyuk: 'iyuk', hukuk_felsefesi: 'felsefe',
  hukuk_tarihi: 'tarih', genel_kamu: 'genelkamu'
};
const notOf = sid => DERSLER.find(d => d.id === NOT_ID[sid]);

const okundu = id => !!(state().topics || {})[id];
const okunanSay = sid => topicsOf(sid).filter(t => okundu(t.id)).length;
const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '');

export function open(topicId) {
  const t = topicById.get(topicId);
  if (!t) return false;
  cur = { subjectId: t.subjectId, topicId: t.id };
  ui.toc = false; ui.sinav = false;
  ui.mod = null; ui.modTopic = null;
  render();
  window.scrollTo({ top: 0 });
  return true;
}

export function setSubject(subjectId) {
  cur.subjectId = subjectId;
  const list = topicsOf(subjectId);
  const ilkOkunmamis = list.find(t => !okundu(t.id));
  cur.topicId = (ilkOkunmamis || list[0] || {}).id || null;
  ui.menu = false; ui.q = '';
  ui.mod = null; ui.modTopic = null;
  if (ui.sinav) ui.sinavTum = false;
  render();
}

export function render() {
  const host = $('#view-flow');
  if (!host) return;
  bagla(host);

  const list = topicsOf(cur.subjectId);
  if (!cur.topicId || !list.some(t => t.id === cur.topicId)) {
    cur.topicId = list.length ? list[0].id : null;
  }
  const t = cur.topicId ? topicById.get(cur.topicId) : null;

  // Önceki ziyaret günü işaretlemeden ÖNCE okunur; aynı açılışta yeniden çizim değiştirmez.
  if (t && !ui.sinav && (!hat || hat.id !== t.id)) {
    const once = (state().topics || {})[t.id];
    const gun = once && once.lastAt ? String(once.lastAt).slice(0, 10) : null;
    hat = { id: t.id, gun: gun && gun < todayKey() ? gun : null, acik: false };
  }
  // Konu okunmuş sayılır; blok içi mini kontrol sorusu ayrıca aktif pekiştirme sağlar.
  if (t && !ui.sinav) { markTopicRead(t.id); save(); }

  host.innerHTML = `
    ${!ui.sinav && t ? '<div class="sd-read-bar" aria-hidden="true"><i></i></div>' : ''}
    <div class="wrap">
      <div class="flow-layout${ui.toc ? ' toc-open' : ''}${ui.sinav ? ' sinav' : ''}${ui.odak && !ui.sinav && t ? ' odak' : ''}">
        ${sideHTML(list, t)}
        ${!ui.sinav && t ? `<button type="button" class="odak-tog" data-fl="odak" title="Odak okuma: yalnız metin. Konu listesini açıp kapatır.">${ui.odak ? 'Konular' : 'Odak'}</button>` : ''}
        <div class="read">${ui.sinav ? sinavHTML() : t ? topicHTML(t, list) : '<p class="hint">Bu derste henüz konu yok.</p>'}</div>
      </div>
    </div>`;

  if (t && !ui.sinav) { mountVisual(t); guncelleOkumaCubugu(); }
}

/* ---------- kenar: ders paneli + konu listesi ---------- */

function sideHTML(list, t) {
  const s = SUBJECTS.find(x => x.id === cur.subjectId);
  const oku = okunanSay(cur.subjectId);
  const i = t ? list.findIndex(x => x.id === t.id) : -1;
  const q = norm(ui.q);
  const gorunen = q ? list.filter(x => {
    const sadeAd = x.sade && x.sade.baslik ? x.sade.baslik : '';
    const sadeGiris = x.sade && x.sade.giris ? x.sade.giris : '';
    const blokAd = x.sade && Array.isArray(x.sade.bloklar) ? x.sade.bloklar.map(b => b.b || '').join(' ') : '';
    const derinAd = derinVar(x) ? (x.derin.kanca || '') + ' ' + x.derin.bolumler.map(b => b.b || '').join(' ') : '';
    return norm(sadeAd + ' ' + sadeGiris + ' ' + blokAd + ' ' + derinAd + ' ' + topicHeading(x.title)).includes(q);
  }) : list;

  return `
    <aside class="flow-side">
      <div class="fl-mod" role="tablist">
        <button role="tab" aria-selected="${!ui.sinav}" class="${ui.sinav ? '' : 'on'}" data-fl="mod-oku">Konular</button>
        <button role="tab" aria-selected="${ui.sinav}" class="${ui.sinav ? 'on' : ''}" data-fl="mod-sinav">Sınavda en çok</button>
      </div>
      <button class="fl-subj" data-fl="menu" aria-expanded="${ui.menu}">
        <span class="fl-subj-name">${esc(s ? s.name : subjectName(cur.subjectId))}</span>
        <span class="fl-subj-meta">${s ? `${s.examQ} soru · ` : ''}${list.length} konu</span>
        <span class="fl-chev" aria-hidden="true"></span>
      </button>
      ${ui.menu ? menuHTML() : ''}

      <button class="fl-toc-toggle" data-fl="toc" aria-expanded="${ui.toc}">
        <span>${i >= 0 ? `Konu ${i + 1} / ${list.length}` : 'Konular'}</span>
        <span class="hint">${ui.toc ? 'kapat' : 'listeyi aç'}</span>
      </button>

      <div class="fl-toc-wrap">
        <div class="fl-progress" title="Okunan konu">
          <span class="fl-progress-bar"><i style="width:${list.length ? Math.round((oku / list.length) * 100) : 0}%"></i></span>
          <span>${oku}/${list.length} okundu</span>
        </div>
        ${list.length > 8 ? `<input class="fl-search" type="search" placeholder="Konu ara" value="${esc(ui.q)}" data-fl="ara" aria-label="Konu ara">` : ''}
        <nav class="flow-toc">
          ${gorunen.map(x => {
            const n = list.indexOf(x) + 1;
            const lab = MASTERY_LABEL[topicMastery(x.id).state];
            const on = !ui.sinav && t && x.id === t.id;
            const hasD = derinVar(x);
            return `<a href="#" data-act="flow-topic" data-topic="${esc(x.id)}"
              class="${on ? 'on' : ''}${okundu(x.id) ? ' is-read' : ''}${hasD ? ' has-derin' : ''}" title="${esc(topicHeading(x.title))}${hasD ? ' · Derin Öğren modu hazır' : ''}">
              <span class="n">${n}</span><span class="tt">${esc(x.sade && x.sade.baslik ? x.sade.baslik : topicShort(x.title))}</span>${hasD ? '<span class="dr-badge" aria-label="Derin anlatım">D</span>' : ''}<span class="dot ${lab.dot}" title="${esc(lab.txt)}"></span>
            </a>`;
          }).join('') || '<p class="hint fl-empty">Eşleşen konu yok.</p>'}
        </nav>
      </div>
    </aside>`;
}

function menuHTML() {
  return `<div class="fl-menu" role="listbox">
    ${SUBJECTS.map(s => {
      const list = topicsOf(s.id);
      const n = list.length;
      const o = okunanSay(s.id);
      const d = list.filter(derinVar).length;
      return `<button class="fl-menu-i${s.id === cur.subjectId ? ' on' : ''}" data-fl="ders" data-id="${esc(s.id)}" role="option" aria-selected="${s.id === cur.subjectId}">
        <span class="fl-menu-n">${esc(s.name)}</span>
        <span class="fl-menu-m">${s.examQ} soru${d ? ` · ${d} derin` : ''}</span>
        <span class="fl-menu-bar"><i style="width:${n ? Math.round((o / n) * 100) : 0}%"></i></span>
      </button>`;
    }).join('')}
  </div>`;
}

/* ---------- sınavda en çok sorulanlar ---------- */

const SINAVLAR = ['2024_09', '2025_05', '2025_09', '2026_04', '2026_09'];
const tamId = k => 'hmgs_' + k;

export function sinavSorulari(i) {
  const k = SINAV_KONULARI[Number(i)];
  if (!k) return [];
  const gorulen = new Set(state().answers.map(a => a.qId));
  const qs = k.q.map(x => questionById.get(tamId(x))).filter(Boolean);
  return [...qs.filter(q => !gorulen.has(q.id)), ...qs.filter(q => gorulen.has(q.id))];
}
export function sinavKonuAdi(i) { return (SINAV_KONULARI[Number(i)] || {}).ad || 'Sınav konusu'; }

export function okunacakKonu(i) {
  const k = SINAV_KONULARI[Number(i)];
  if (!k || !Array.isArray(k.q)) return null;
  const say = new Map();
  let n = 0;
  for (const x of k.q) {
    const q = questionById.get(tamId(x));
    const t = q && q.topicId;
    if (!t) continue;
    const tObj = topicById.get(t);
    if (!tObj || tObj.subjectId !== k.d) continue;
    n++;
    say.set(t, (say.get(t) || 0) + 1);
  }
  if (!n) return null;
  let best = null;
  let en = 0;
  for (const [t, c] of say) if (c > en) { en = c; best = t; }
  return en / n > 0.5 ? best : null;
}

function sinavHTML() {
  const gorulen = new Set(state().answers.map(a => a.qId));
  const tum = ui.sinavTum;
  const satirlar = SINAV_KONULARI.map((k, i) => {
    const sinav = SINAVLAR.map(p => k.q.some(x => x.startsWith(p)));
    return { ...k, i, n: k.q.length, sinav, kac: sinav.filter(Boolean).length,
      oku: okunacakKonu(i), cozulen: k.q.filter(x => gorulen.has(tamId(x))).length };
  })
    .filter(k => tum || k.d === cur.subjectId)
    .sort((a, b) => b.n - a.n || b.kac - a.kac);
  const liste = tum ? satirlar.slice(0, 24) : satirlar;
  const enCok = Math.max(1, ...liste.map(k => k.n));

  const kart = (k, sira) => `
    <article class="sk-kart">
      <div class="sk-ust">
        <span class="sk-sira">${sira + 1}</span>
        ${tum ? `<span class="sk-ders">${esc(subjectName(k.d))}</span>` : ''}
      </div>
      <h3 class="sk-ad">${esc(k.ad)}</h3>
      <div class="sk-olcu">
        <span class="sk-n"><b>${k.n}</b> soru</span>
        <span class="sk-bar"><i style="width:${Math.round((k.n / enCok) * 100)}%"></i></span>
      </div>
      <div class="sk-alt">
        <span class="sk-sinav" title="Hangi sınavlarda geldi">${k.sinav.map(v => `<i class="${v ? 'on' : ''}"></i>`).join('')}<span>${k.kac} sınavda</span></span>
        <span class="sk-coz-n">${k.cozulen === k.n ? 'hepsini gördün' : k.cozulen ? `${k.cozulen}/${k.n} görüldü` : ''}</span>
        ${k.oku ? `<button class="btn btn-2 btn-s" data-fl="sinav-oku" data-id="${esc(k.oku)}">Oku</button>` : ''}
        <button class="btn btn-s${k.cozulen === k.n ? ' btn-2' : ''}" data-act="sinav-konu-coz" data-i="${k.i}">${k.cozulen === k.n ? 'Yeniden çöz' : 'Çöz'}</button>
      </div>
    </article>`;

  const s = SUBJECTS.find(x => x.id === cur.subjectId);
  return `
    <p class="fl-eyebrow">Beş sınav · 580 soru</p>
    <h2>Sınavda en çok sorulanlar</h2>
    <div class="sk-filtre" role="tablist">
      <button role="tab" class="${tum ? 'on' : ''}" aria-selected="${tum}" data-fl="sinav-tum" data-v="1">Bütün dersler</button>
      <button role="tab" class="${tum ? '' : 'on'}" aria-selected="${!tum}" data-fl="sinav-tum" data-v="0">${esc(s ? s.name : subjectName(cur.subjectId))}</button>
    </div>
    <div class="sk-grid">${liste.map(kart).join('') || '<p class="hint">Bu dersten sınavda soru gelmedi.</p>'}</div>`;
}

/* ---------- okuma alanı ---------- */

function seritHTML(sid) {
  const d = notOf(sid);
  if (!d) return '';
  const enCok = d.cikan.slice(0, 3).map(c => c[0]).join(', ');
  return `<div class="fl-exam">
    <span class="fl-exam-k">Sınavda</span>
    <span class="fl-exam-v">Soru ${d.aralik[0]}–${d.aralik[1]} · ${d.soru} soru${d.ters >= 40 ? ` · <b>ters kök %${d.ters}</b>` : ''}</span>
    <span class="fl-exam-t">En çok: ${esc(enCok)}</span>
    <button class="fl-exam-a" data-fl="notlar" data-id="${esc(d.id)}">Notlar</button>
  </div>`;
}

function modSeciciHTML(t, mod) {
  if (!derinVar(t)) return '';
  const hatirla = !!(hat && hat.id === t.id && hat.gun);
  return `<div class="dr-mod" role="tablist" aria-label="Okuma modu">
    <button type="button" role="tab" class="dr-mod-btn${mod === 'derin' ? ' on' : ''}" aria-selected="${mod === 'derin'}" data-fl="okuma-mod" data-mod="derin">
      <span>Öğren</span><small>Derin anlatım</small>
    </button>
    <button type="button" role="tab" class="dr-mod-btn${mod === 'sade' ? ' on' : ''}" aria-selected="${mod === 'sade'}" data-fl="okuma-mod" data-mod="sade">
      <span>Özet</span><small>${hatirla ? 'Önce hatırla' : 'Hızlı tekrar'}</small>
    </button>
  </div>`;
}

/* ---------- madde temizliği ---------- */
const MADDE_PAREN = /\s*\((?:[^()]*?(?:\bm\.|\bmd\.|\bmadde|sayılı|\bsk\b)\s*\d[^()]*|[A-ZÇĞİÖŞÜ]{2,6}\s*\d[\d\/]*)\)/g;
const MADDE_ONEK = /(?:\d{3,4}\s*sayılı\s*[^,.;]{0,40}?\s*)?(?:(?<![A-Za-zÇĞİÖŞÜçğıöşü])[A-ZÇĞİÖŞÜ]{2,6}\s+)?(?<![A-Za-zçğıöşü])(?:[mM]\.|md\.|madde)\s*\d[\dIVX\/.,\-–&\s]*(?:ve\s*\d[\d\/]*\s*)?(?:uyarınca|gereğince|hükmüne göre|hükmü gereği|kapsamında|uyarinca|’(?:ye|ya|e|a)\s*göre|'(?:ye|ya|e|a)\s*göre)\s*,?\s*/g;
const MADDE_CIPLAK = /\s*[,;]?\s*(?<![A-Za-zÇĞİÖŞÜçğıöşü])(?:[A-ZÇĞİÖŞÜ]{2,6}\s+)?(?<![A-Za-zçğıöşü])[mM]d?\.\s*\d[\dIVX\/\-–]*(?:[.,]\d+)*(?:\s*(?:&|ve|,)\s*(?:[mM]\.\s*)?\d[\dIVX\/\-–]*)*(?:['’][a-zçğıöşü]{1,4})?/g;
function maddesiz(s) {
  return String(s || '')
    .replace(/`[^`]*\bm\.\s*\d[^`]*`/g, '')
    .replace(MADDE_PAREN, '')
    .replace(MADDE_ONEK, '')
    .replace(MADDE_CIPLAK, '')
    .replace(/\(\s*[,;&]?\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/^[\s,;:]+/, '')
    .replace(/(^|[.!?]\s+)([a-zçğıöşü])/g, (m, a, b) => a + b.toLocaleUpperCase('tr'))
    .trim();
}
function refBaslik(ref) {
  const parca = String(ref || '').split(/\s+[—–]\s+/);
  const kuyruk = parca.length > 1 ? parca.slice(1).join(' – ') : '';
  const b = maddesiz(kuyruk || (/\bm\.\s*\d/.test(parca[0]) ? '' : parca[0]));
  return b.replace(/^[-–—:\s]+/, '');
}
const temizBaslik = title => maddesiz(topicHeading(title)).replace(/\s*[-–—:]\s*$/, '');

/* ---------- sandviç okuma: blok içi mini kontrol sorusu ---------- */

function pickInlineQuestion(topicId, qs) {
  if (!qs || !qs.length) return null;
  const saved = inlineAns.get(topicId);
  if (saved) {
    const found = qs.find(q => q.id === saved.qId);
    if (found) return found;
  }
  const seen = new Set((state().answers || []).map(a => a.qId));
  const unseen = qs.filter(q => !seen.has(q.id));
  const pool = unseen.length ? unseen : qs;
  return pool.slice().sort((a, b) => String(a.stem || '').length - String(b.stem || '').length)[0] || null;
}

function inlineCheckHTML(t, qs) {
  const q = pickInlineQuestion(t.id, qs);
  if (!q || !Array.isArray(q.options) || !q.options.length) return '';
  const ans = inlineAns.get(t.id);
  const answered = ans && ans.qId === q.id;
  const ok = answered && ans.chosen === q.correct;
  const sp = splitExplanation(q.explanation || '');

  return `<div class="fl-micro" data-topic="${esc(t.id)}" data-qid="${esc(q.id)}">
    <div class="fl-micro-head">
      <span class="fl-micro-k">Aktif kontrol · okuduğunu 20 saniyede mühürle</span>
      ${answered ? `<span class="chip ${ok ? 'accent' : 'amber'}">${ok ? 'Doğru · okundu işaretlendi' : `Doğru şık ${esc(q.correct)}`}</span>` : ''}
    </div>
    ${negativeBannerHTML(q.stem)}
    <div class="fl-micro-stem">${highlightAnchorsHTML(rich(q.stem))}</div>
    <div class="fl-micro-opts">
      ${q.options.map(o => {
        let cls = 'fl-micro-opt';
        if (answered) {
          if (o.key === q.correct) cls += ' is-ok';
          else if (o.key === ans.chosen) cls += ' is-no';
          else cls += ' is-dim';
        }
        return `<button type="button" class="${cls}" data-act="flow-inline-pick" data-topic="${esc(t.id)}" data-qid="${esc(q.id)}" data-key="${esc(o.key)}" ${answered ? 'disabled' : ''}>
          <span class="fl-micro-key">${esc(o.key)}</span>
          <span class="fl-micro-txt">${rich(o.text)}</span>
        </button>`;
      }).join('')}
    </div>
    ${answered && sp.lead ? `<div class="fl-micro-fb">${richBlock(sp.lead)}</div>` : ''}
  </div>`;
}

export function answerInline(topicId, qId, key) {
  if (!topicId || !qId || !key) return;
  inlineAns.set(topicId, { qId, chosen: key });
  markTopicRead(topicId);
  save();
  const t = topicById.get(topicId);
  const qs = t ? questionsOfTopic(topicId) : [];
  const box = document.querySelector(`#view-flow .fl-micro[data-topic="${topicId}"]`);
  if (box && t) box.outerHTML = inlineCheckHTML(t, qs);
  const tocLink = document.querySelector(`#view-flow .flow-toc a[data-topic="${topicId}"]`);
  if (tocLink) tocLink.classList.add('is-read');
}

export function markCurrentRead(topicId) {
  const id = topicId || cur.topicId;
  if (!id) return;
  markTopicRead(id);
  save();
  render();
}

/* ---------- derin öğrenme katmanı (topics_derin.js → t.derin) ----------
   derin = { kanca, bolumler:[{ b, m, ornekler:[...], karistirma }],
             sinavRontgeni:[...], zihinTuru:[{ s, c }] } */
function derinHTML(t, list, i, qs) {
  const S = t.sade || {};
  const D = t.derin;
  const bolumler = D.bolumler || [];
  const checkAt = bolumler.length >= 3 ? Math.floor(bolumler.length / 2) - 1 : Math.max(0, bolumler.length - 1);
  const microCard = inlineCheckHTML(t, qs);
  const m = topicMastery(t.id);
  const lab = MASTERY_LABEL[m.state];
  const dk = derinOkumaDakika(D);
  const hasExtra = !!(t.visualExtra && !YANLIS_GORSEL_EK.has(t.id));
  const baglantilar = Array.isArray(D.baglantilar) ? D.baglantilar.filter(x => x && x.etiket && x.aciklama) : [];
  const rontgen = D.sinavRontgeni || [];
  const zihin = D.zihinTuru || [];

  return `
    <p class="fl-eyebrow">${esc(subjectName(t.subjectId))} · Konu ${i + 1} / ${list.length}</p>
    <h2>${esc(S.baslik || temizBaslik(t.title))}</h2>
    ${modSeciciHTML(t, 'derin')}
    <div class="sd-meta">
      <span class="sd-meta-stat">~${dk} dk derin okuma · ${bolumler.length} bölüm${zihin.length ? ` · ${zihin.length} zihin turu` : ''}${qs.length ? ` · ${qs.length} soru` : ''}</span>
      ${m.state !== 'none' ? `<span class="chip ${lab.chip}"><span class="dot ${lab.dot}"></span>${lab.txt}${m.n ? ` · %${Math.round(m.acc * 100)} (${m.n})` : ''}</span>` : ''}
    </div>
    ${D.kanca ? `<div class="dr-kanca"><span class="lbl">Neden bu kural var?</span><p>${rich(D.kanca)}</p></div>` : ''}
    ${bolumler.length >= 3 ? `<nav class="sd-toc" aria-label="Bölümler">
      ${bolumler.map((k, n) => `<button type="button" class="sd-toc-i" data-fl="atla" data-hedef="dr-b-${n}"><span>${n + 1}</span>${esc(k.b)}</button>`).join('')}
      ${baglantilar.length ? `<button type="button" class="sd-toc-i dr-toc-ex" data-fl="atla" data-hedef="dr-kopru"><span>↔</span>Nöron köprüsü</button>` : ''}
      ${rontgen.length ? `<button type="button" class="sd-toc-i dr-toc-ex" data-fl="atla" data-hedef="dr-rontgen"><span>!</span>Sınav röntgeni</button>` : ''}
      ${zihin.length ? `<button type="button" class="sd-toc-i dr-toc-ex" data-fl="atla" data-hedef="dr-zihin"><span>?</span>Zihin turu</button>` : ''}
    </nav>` : ''}
    ${seritHTML(t.subjectId)}
    ${bolumler.map((k, n) => {
      const orn = Array.isArray(k.ornekler) ? k.ornekler.filter(Boolean) : [];
      return `
      <section class="sd-blok dr-bolum" id="dr-b-${n}">
        <h3><span class="sd-no">${n + 1}</span>${esc(k.b)}</h3>
        ${highlightAnchorsHTML(richBlock(k.m || ''))}
        ${orn.length ? `<div class="dr-ornekler">
          ${orn.map((o, oi) => `<div class="sd-olay dr-ornek"><span class="lbl">${orn.length > 1 ? `Örnek ${oi + 1}` : 'Örnek olay'}</span><p>${highlightAnchorsHTML(rich(o))}</p></div>`).join('')}
        </div>` : ''}
        ${k.karistirma ? `<div class="dr-karistirma"><span class="lbl">Dur, bunu karıştırma</span><p>${highlightAnchorsHTML(rich(k.karistirma))}</p></div>` : ''}
      </section>
      ${n === checkAt ? microCard : ''}`;
    }).join('')}
    ${bolumler.length === 0 ? microCard : ''}
    <div class="visual-slot" id="visual-slot" data-v3="true"></div>
    ${hasExtra ? '<div class="visual-slot visual-slot-extra" id="visual-slot-extra" data-v3="true"></div>' : ''}
    ${baglantilar.length ? `<section class="dr-kopru" id="dr-kopru">
      <div class="dr-kopru-ust">
        <span class="lbl">Nöron köprüsü · Başka derslerle bağla</span>
        <p class="dr-kopru-alt">Yeni bilgiyi bildiğin şemaya bağladığında kalıcı olur; karta dokunup ilgili konuya atlayabilirsin.</p>
      </div>
      <div class="dr-kopru-list">
        ${baglantilar.map(g => {
          const hedef = g.hedefId ? topicById.get(g.hedefId) : null;
          return hedef
            ? `<a href="#" class="dr-kp-kart" data-act="flow-topic" data-topic="${esc(hedef.id)}">
                <div class="dr-kp-baslik"><span>${esc(g.etiket)}</span><span class="dr-kp-ok" aria-hidden="true">→</span></div>
                <p>${highlightAnchorsHTML(rich(g.aciklama))}</p>
              </a>`
            : `<div class="dr-kp-kart dr-kp-statik">
                <div class="dr-kp-baslik"><span>${esc(g.etiket)}</span></div>
                <p>${highlightAnchorsHTML(rich(g.aciklama))}</p>
              </div>`;
        }).join('')}
      </div>
    </section>` : ''}
    ${rontgen.length ? `<div class="trap sd-tuzak dr-rontgen" id="dr-rontgen">
      <div class="lbl">Sınav röntgeni · HMGS buradan nasıl vuruyor?</div>
      <ul>${rontgen.map(x => `<li>${rich(x)}</li>`).join('')}</ul>
    </div>` : ''}
    ${zihin.length ? `<section class="dr-zihin" id="dr-zihin">
      <div class="dr-zihin-ust">
        <div>
          <span class="lbl">Zihin turu · kapatmadan önce 60 saniye kontrol</span>
          <p class="dr-zihin-alt">Önce kafandan cevapla, sonra karta dokun.</p>
        </div>
        <button type="button" class="btn btn-2 btn-s" data-fl="zt-hepsi">Hepsini aç</button>
      </div>
      <div class="dr-zt-list">
        ${zihin.map((z, zi) => `
          <div class="dr-zt-kart" data-fl="zt-ac" role="button" tabindex="0" aria-expanded="false">
            <div class="dr-zt-s">
              <span class="dr-zt-no">${zi + 1}</span>
              <span class="dr-zt-soru">${rich(z.s)}</span>
              <span class="dr-zt-ipucu">Cevabı gör</span>
            </div>
            <div class="dr-zt-c">${highlightAnchorsHTML(rich(z.c))}</div>
          </div>`).join('')}
      </div>
    </section>` : ''}
    ${S.akil ? `<div class="sd-akil"><span class="lbl">Tek cümlelik özet</span><p>${rich(S.akil)}</p></div>` : ''}
    <div class="flow-end">
      ${qs.length
        ? `<button class="btn" data-act="flow-practice" data-topic="${esc(t.id)}">Bu konunun ${qs.length} sorusunu çöz</button>`
        : `<button class="btn btn-2" data-act="flow-practice-subject" data-subject="${esc(t.subjectId)}">${esc(subjectName(t.subjectId))} sorularını çöz</button>`}
      <button class="btn btn-2" data-fl="okuma-mod" data-mod="sade">Özet &amp; Hatırla moduna geç</button>
      <button class="btn btn-2" data-act="akim-ders-start" data-subject="${esc(t.subjectId)}">${esc(subjectName(t.subjectId))} akışı</button>
    </div>
    ${pagerHTML(list, i)}`;
}

/* ---------- sade okuma (topics_sade.js → t.sade) ---------- */
function sadeHTML(t, list, i, qs) {
  const S = t.sade;
  const bloklar = S.bloklar || [];
  const checkAt = bloklar.length >= 2 ? 1 : bloklar.length - 1;
  const microCard = inlineCheckHTML(t, qs);
  const hatirla = !!(hat && hat.id === t.id && hat.gun && !hat.acik);
  const gizli = k => hatirla && (!k.t || k.t <= hat.gun);
  const kap = (k, html) => gizli(k) ? bosluk(html) : html;
  const m = topicMastery(t.id);
  const lab = MASTERY_LABEL[m.state];
  const dk = okumaDakika(S);
  const hasExtra = !!(t.visualExtra && !YANLIS_GORSEL_EK.has(t.id));

  return `
    <p class="fl-eyebrow">${esc(subjectName(t.subjectId))} · Konu ${i + 1} / ${list.length}</p>
    <h2>${esc(S.baslik || temizBaslik(t.title))}</h2>
    ${modSeciciHTML(t, 'sade')}
    <div class="sd-meta">
      <span class="sd-meta-stat">~${dk} dk özet · ${bloklar.length} bölüm${qs.length ? ` · ${qs.length} soru` : ''}</span>
      ${m.state !== 'none' ? `<span class="chip ${lab.chip}"><span class="dot ${lab.dot}"></span>${lab.txt}${m.n ? ` · %${Math.round(m.acc * 100)} (${m.n})` : ''}</span>` : ''}
    </div>
    ${S.giris ? `<p class="sd-giris">${rich(S.giris)}</p>` : ''}
    ${bloklar.length >= 5 ? `<nav class="sd-toc" aria-label="Bölümler">
      ${bloklar.map((k, n) => `<button type="button" class="sd-toc-i" data-fl="atla" data-hedef="sd-b-${n}"><span>${n + 1}</span>${esc(k.b)}</button>`).join('')}
    </nav>` : ''}
    ${hatirla && bloklar.some(gizli) ? `<div class="sd-hatirla">
      <span>Önce hatırla: boşluğa dokununca açılır.</span>
      <button type="button" class="btn btn-2 btn-s" data-fl="hepsi-ac">Hepsini aç</button>
    </div>` : ''}
    ${seritHTML(t.subjectId)}
    ${bloklar.map((k, n) => `
      <section class="sd-blok" id="sd-b-${n}">
        <h3><span class="sd-no">${n + 1}</span>${esc(k.b)}</h3>
        ${kap(k, highlightAnchorsHTML(richBlock(k.m || '')))}
        ${k.o ? `<div class="sd-olay"><span class="lbl">Örnek olay</span><p>${kap(k, highlightAnchorsHTML(rich(k.o)))}</p></div>` : ''}
      </section>
      ${n === checkAt ? microCard : ''}`).join('')}
    ${bloklar.length === 0 ? microCard : ''}
    <div class="visual-slot" id="visual-slot" data-v3="true"></div>
    ${hasExtra ? '<div class="visual-slot visual-slot-extra" id="visual-slot-extra" data-v3="true"></div>' : ''}
    ${(S.tuzak || []).length ? `<div class="trap sd-tuzak">
      <div class="lbl">Sınavda dikkat</div>
      <ul>${S.tuzak.map(x => `<li>${rich(x)}</li>`).join('')}</ul>
    </div>` : ''}
    ${S.akil ? `<div class="sd-akil"><span class="lbl">Akılda kalsın</span><p>${hatirla ? bosluk(rich(S.akil)) : rich(S.akil)}</p></div>` : ''}
    <div class="flow-end">
      ${qs.length
        ? `<button class="btn" data-act="flow-practice" data-topic="${esc(t.id)}">Bu konunun ${qs.length} sorusunu çöz</button>`
        : `<button class="btn btn-2" data-act="flow-practice-subject" data-subject="${esc(t.subjectId)}">${esc(subjectName(t.subjectId))} sorularını çöz</button>`}
      ${derinVar(t) ? `<button class="btn btn-2" data-fl="okuma-mod" data-mod="derin">Derin anlatıma geç</button>` : ''}
      <button class="btn btn-2" data-act="akim-ders-start" data-subject="${esc(t.subjectId)}">${esc(subjectName(t.subjectId))} akışı</button>
      ${!okundu(t.id) ? `<button class="btn btn-2 btn-s" data-act="flow-mark-read" data-topic="${esc(t.id)}">Okundu işaretle</button>` : ''}
    </div>
    ${pagerHTML(list, i)}`;
}

function topicHTML(t, list) {
  const qs = questionsOfTopic(t.id);
  const idx = list.findIndex(x => x.id === t.id);
  if (derinVar(t) && aktifMod(t) === 'derin') {
    return derinHTML(t, list, idx, qs);
  }
  if (t.sade && Array.isArray(t.sade.bloklar)) {
    return sadeHTML(t, list, idx, qs);
  }
  const m = topicMastery(t.id);
  const lab = MASTERY_LABEL[m.state];
  const isV3 = V3_TYPES.has(t.visualType);
  const i = idx;

  return `
    <p class="fl-eyebrow">${esc(subjectName(t.subjectId))} · Konu ${i + 1} / ${list.length}</p>
    <h2>${esc(temizBaslik(t.title))}</h2>

    ${seritHTML(t.subjectId)}

    ${m.state !== 'none' ? `<div class="fl-chips">
      <span class="chip ${lab.chip}"><span class="dot ${lab.dot}"></span>${lab.txt}</span>
      ${m.n ? `<span class="chip">${m.n} çözüm · %${Math.round(m.acc * 100)} doğru · ${Math.round(m.medianSec)} sn</span>` : ''}
    </div>` : ''}

    ${kitapPaneliHTML(t.subjectId)}

    ${kitapVar(t.subjectId) ? ozetEtiketiHTML(t.subjectId) : ''}
    ${(() => {
      const chunks = t.chunks || [];
      const checkAt = chunks.length >= 2 ? 1 : chunks.length - 1;
      const microCard = inlineCheckHTML(t, qs);
      return chunks.map((c, n) => `
        <section>
          ${refBaslik(c.legalRef) ? `<h3 class="sd-h">${esc(refBaslik(c.legalRef))}</h3>` : ''}
          ${highlightAnchorsHTML(richBlock(maddesiz(c.text || '')))}
          ${c.detail ? detailHTML(maddesiz(c.detail)) : ''}
        </section>
        ${n === checkAt ? microCard : ''}`).join('') + (chunks.length === 0 ? microCard : '');
    })()}

    <div class="visual-slot" id="visual-slot" data-v3="${isV3}"></div>
    ${t.visualExtra ? '<div class="visual-slot" id="visual-slot-extra" data-v3="true"></div>' : ''}

    ${(t.examTraps || []).map(tr => `
      <div class="trap">
        <div class="lbl">Sınav tuzağı</div>
        <p>${rich(maddesiz(typeof tr === 'string' ? tr : (tr.desc || tr.text || tr.trap || tr.title || '')))}</p>
      </div>`).join('')}

    ${t.interactiveCase ? caseHTML(t.interactiveCase) : ''}

    <div class="flow-end">
      ${qs.length
        ? `<button class="btn" data-act="flow-practice" data-topic="${esc(t.id)}">Bu konunun ${qs.length} sorusunu çöz</button>`
        : `<button class="btn btn-2" data-act="flow-practice-subject" data-subject="${esc(t.subjectId)}">${esc(subjectName(t.subjectId))} sorularını çöz</button>`}
      <button class="btn btn-2" data-act="akim-ders-start" data-subject="${esc(t.subjectId)}">${esc(subjectName(t.subjectId))} akışı</button>
    </div>
    ${pagerHTML(list, i)}`;
}

function detailHTML(detail) {
  if (!isCitation(detail)) return `<p class="detail">${rich(detail)}</p>`;
  const { label, body } = citationParts(detail);
  return `<blockquote class="cite">
    <span class="cite-lbl">${esc(label)}</span>
    <p>${rich(body)}</p>
  </blockquote>`;
}

function caseHTML(c) {
  return `
    <div class="reveal-box">
      <button data-act="reveal">
        <span>Pratik olay · ${esc(c.title || 'Uygulama')}</span>
        <span class="hint">göster</span>
      </button>
      <div style="display:none">
        <p>${rich(maddesiz(c.scenario || ''))}</p>
        ${c.question ? `<p><strong>${rich(maddesiz(c.question))}</strong></p>` : ''}
        <div class="reveal-box" style="margin:0.5rem 0 0">
          <button data-act="reveal">
            <span>${esc(maddesiz(c.solutionTitle) || 'Çözüm')}</span>
            <span class="hint">göster</span>
          </button>
          <div style="display:none">${rich(maddesiz(c.solutionText || ''))}</div>
        </div>
      </div>
    </div>`;
}

function pagerHTML(list, i) {
  const prev = i > 0 ? list[i - 1] : null;
  const next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
  if (!prev && !next) return '';
  return `<nav class="fl-pager">
    ${prev ? `<a href="#" data-act="flow-topic" data-topic="${esc(prev.id)}"><small>Önceki</small>${esc(prev.sade && prev.sade.baslik ? prev.sade.baslik : topicShort(prev.title))}</a>` : '<span></span>'}
    ${next ? `<a href="#" class="fl-next" data-act="flow-topic" data-topic="${esc(next.id)}"><small>Sonraki</small>${esc(next.sade && next.sade.baslik ? next.sade.baslik : topicShort(next.title))}</a>` : '<span></span>'}
  </nav>
  <p class="fl-keys"><span class="kbd">←</span> <span class="kbd">→</span> konular arasında geç</p>`;
}

/* ---------- olaylar (yalnız bu görünüme ait) ---------- */

function bagla(host) {
  if (bagli) return;
  bagli = true;

  host.addEventListener('click', e => {
    const el = e.target.closest('[data-fl]');
    if (!el) {
      if (ui.menu && !e.target.closest('.fl-menu')) { ui.menu = false; render(); }
      return;
    }
    const fl = el.dataset.fl;
    if (fl === 'menu') { ui.menu = !ui.menu; render(); }
    else if (fl === 'ders') { setSubject(el.dataset.id); scrollTo({ top: 0 }); }
    else if (fl === 'toc') { ui.toc = !ui.toc; render(); }
    else if (fl === 'odak') {
      ui.odak = !ui.odak;
      try { localStorage.setItem(ODAK_KEY, ui.odak ? '1' : '0'); } catch (_) { /* yok say */ }
      render();
    }
    else if (fl === 'mod-oku') { ui.sinav = false; render(); }
    else if (fl === 'mod-sinav') { ui.sinav = true; ui.menu = false; render(); scrollTo({ top: 0 }); }
    else if (fl === 'sinav-tum') { ui.sinavTum = el.dataset.v === '1'; render(); }
    else if (fl === 'sinav-oku') { if (!open(el.dataset.id)) render(); }
    else if (fl === 'okuma-mod') {
      ui.mod = el.dataset.mod === 'derin' ? 'derin' : 'sade';
      ui.modTopic = cur.topicId;
      render();
      window.scrollTo({ top: 0 });
    }
    else if (fl === 'gap') { el.classList.add('is-open'); }
    else if (fl === 'hepsi-ac') { if (hat) hat.acik = true; render(); }
    else if (fl === 'zt-ac') {
      const acik = el.classList.toggle('is-open');
      el.setAttribute('aria-expanded', String(acik));
      const ip = el.querySelector('.dr-zt-ipucu');
      if (ip) ip.textContent = acik ? 'Gizle' : 'Cevabı gör';
    }
    else if (fl === 'zt-hepsi') {
      const box = el.closest('.dr-zihin');
      if (!box) return;
      const kartlar = [...box.querySelectorAll('.dr-zt-kart')];
      const hepsiAcik = kartlar.length && kartlar.every(k => k.classList.contains('is-open'));
      kartlar.forEach(k => {
        k.classList.toggle('is-open', !hepsiAcik);
        k.setAttribute('aria-expanded', String(!hepsiAcik));
        const ip = k.querySelector('.dr-zt-ipucu');
        if (ip) ip.textContent = !hepsiAcik ? 'Gizle' : 'Cevabı gör';
      });
      el.textContent = hepsiAcik ? 'Hepsini aç' : 'Hepsini gizle';
    }
    else if (fl === 'atla') {
      const hedef = el.dataset.hedef && document.getElementById(el.dataset.hedef);
      if (hedef && typeof hedef.scrollIntoView === 'function') {
        hedef.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
    else if (fl === 'notlar') {
      notlarAc(el.dataset.id);
      document.querySelector('.nav [data-view="notlar"]')?.click();
    }
  });

  host.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target.closest('[data-fl="zt-ac"]');
    if (!el) return;
    e.preventDefault();
    el.click();
  });

  host.addEventListener('input', e => {
    if (e.target.dataset.fl !== 'ara') return;
    ui.q = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const inp = host.querySelector('.fl-search');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  });

  window.addEventListener('scroll', guncelleOkumaCubugu, { passive: true });

  document.addEventListener('keydown', e => {
    if (!host.classList.contains('on') || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape' && (ui.menu || ui.toc)) { ui.menu = false; ui.toc = false; render(); return; }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const list = topicsOf(cur.subjectId);
    const i = list.findIndex(x => x.id === cur.topicId);
    const hedef = list[i + (e.key === 'ArrowRight' ? 1 : -1)];
    if (!hedef) return;
    e.preventDefault();
    open(hedef.id);
    scrollTo({ top: 0 });
  });
}

/* ---------- görsel montajı ---------- */

function mountVisual(t) {
  const slot = $('#visual-slot');
  if (!slot) return;
  if (!t.visualData || ((t.sade || derinVar(t)) && YANLIS_GORSEL.has(t.id))) {
    slot.remove();
    mountVisualExtra(t);
    return;
  }

  const isV3 = V3_TYPES.has(t.visualType);
  if ((t.sade || derinVar(t)) && !isV3) { slot.remove(); mountVisualExtra(t); return; }

  if (isV3 && window.HMGSV3 && typeof window.HMGSV3.render === 'function') {
    slot.classList.add('hv3-host');
    try {
      const vd = (t.sade || derinVar(t)) ? temizGorselVeri(t.visualData) : t.visualData;
      window.HMGSV3.render(slot, 'flow_' + t.id, vd, t);
      mountVisualExtra(t);
      return;
    } catch (e) {
      console.warn('[flow] HMGSV3 render hatası:', e);
    }
  }

  const html = legacyVisualHTML(t);
  if (html) slot.innerHTML = html; else slot.remove();
  mountVisualExtra(t);
}

function mountVisualExtra(t) {
  const slot = $('#visual-slot-extra');
  if (!slot) return;
  const ve = t.visualExtra;
  if (!ve || !ve.visualData || ((t.sade || derinVar(t)) && YANLIS_GORSEL_EK.has(t.id)) || !V3_TYPES.has(ve.visualType) ||
      !window.HMGSV3 || typeof window.HMGSV3.render !== 'function') { slot.remove(); return; }
  slot.classList.add('hv3-host');
  try {
    const vd = (t.sade || derinVar(t)) ? temizGorselVeri(ve.visualData) : ve.visualData;
    window.HMGSV3.render(slot, 'flowx_' + t.id, vd, ve);
  } catch (e) {
    console.warn('[flow] HMGSV3 extra render hatası:', e);
    slot.remove();
  }
}

function legacyVisualHTML(t) {
  const vd = t.visualData || {};
  let body = '';

  if (Array.isArray(vd.rows) && Array.isArray(vd.headers)) {
    body = `<table>
      <thead><tr>${vd.headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${vd.rows.map(r => `<tr>${(Array.isArray(r) ? r : r.cells || []).map(c => `<td>${rich(c)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>`;
  } else if (Array.isArray(vd.steps)) {
    body = `<ol>${vd.steps.map(s => `<li>${rich(s.label || s.title || s)}${s.desc ? `: <span style="color:var(--ink-2)">${rich(s.desc)}</span>` : ''}</li>`).join('')}</ol>`;
  } else if (Array.isArray(vd.levels)) {
    body = `<ol>${vd.levels.map(l => `<li>${rich(l.title || l.label || l)}${l.desc ? `: <span style="color:var(--ink-2)">${rich(l.desc)}</span>` : ''}</li>`).join('')}</ol>`;
  } else if (Array.isArray(vd.branches)) {
    body = `<ul>${vd.branches.map(b => `<li>${rich(b.title || b.label || b)}${b.desc ? `: <span style="color:var(--ink-2)">${rich(b.desc)}</span>` : ''}</li>`).join('')}</ul>`;
  } else if (Array.isArray(vd.items)) {
    body = `<ul>${vd.items.map(x => `<li>${rich(x.title || x.label || x.text || x)}</li>`).join('')}</ul>`;
  } else {
    return '';
  }

  return `<div class="visual-legacy"><div class="lbl">Şema</div>${body}</div>`;
}

export function practiceTopic() { return cur.topicId; }
