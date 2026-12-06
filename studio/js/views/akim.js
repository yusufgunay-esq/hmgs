/* أَعُوذُ بِاللَّهِ مِنَ الشَّيْطَانِ الرَّجِيمِ
   بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
   رَبِّ يَسِّرْ وَلَا تُعَسِّرْ رَبِّ تَمِّمْ بِالْخَيْرِ
   ==========================================================================
   views/akim.js — AKIŞ MODU: BİLİMSEL SORU AKIŞI VE ARDIŞIK YENİDEN ÖĞRENME
   ----------------------------------------------------------------------
   Öğrenme bilimi temeli:
   1. ÖRTÜK HATIRLAMA (Roediger & Karpicke 2006; Marsh & Bjork; Little & Bjork 2015):
      İsteğe bağlı "Önce düşün (R)" kipinde şıklar gizli başlar; öğrenci önce
      kuralı zihninde kurar, Boşluk ile şıkları açıp rekabetçi çeldiricileri eler.
   2. TAHMİN HATASI VE HİPERDÜZELTME (Butterfield & Metcalfe 2001; Pine 2018):
      Şık seç -> Eminim / Sanırım / Mantıkla. Emin yapılan yanlışta dikkat
      penceresi dışsal yük (182 karelik ızgara, zorunlu radar duvarı) olmadan
      doğrudan kuralın özüne odaklanır.
   3. ARDIŞIK YENİDEN ÖĞRENME (Rawson & Dunlosky 2013, 2022; Cepeda 2008):
      - Oturum içi vade enjeksiyonu: yanlış/mantıkla yapılan sorunun vadesi
        (dueN) dolduğunda kuyruk bitmesini beklemeden sıranın önüne çekilir.
      - Oturum sonu ölçüt pekiştirme: kapanışta çözülmemiş yanlışlar tek tıkla
        "kilitle" turuna alınır; her biri sağlam çözülene kadar döner.
   4. HARMANLAMA KORUMASI (Brunmair & Richter 2019; Rohrer 2019):
      Cevaptan önce ders/konu/madde bilgisi SIZDIRILMAZ; öğrenci önce hangi
      hukuk kuralının uygulanacağını kendisi ayırt eder.
   5. BİLİŞSEL YÜK VE MİNİMALİZM (Sweller CLT; 23 Kasım 2026):
      Zincir yok, geçmiş gün yok, pop-up yok. İki kademeli geri bildirim:
      üstte hüküm + kuralın özü + ince 1 satır harita barı, altta sakin ikincil
      eylemler ve tek ana "Devam" düğmesi.
   ========================================================================== */
/* © 2026 Yusuf GÜNAY — Tüm Hakları Saklıdır / All Rights Reserved.
   Bu dosya HMGS projesinin tescilli kaynak kodudur. İzinsiz kopyalama, türetme
   veya yeniden yayınlama yasaktır. Lisans: depo kökündeki LICENSE dosyası. */

import { esc, rich, richBlock, splitStem, fmtSec, stripEmoji, $, toast } from '../ui.js';
import { subjectName, topicById, questionById, tierOf, TIER_ADV } from '../data.js';
import { recordAnswer, markLastAnswerAttention, save, saveSession, state, TARGET_SEC } from '../store.js';
import * as seans from '../seans.js';
import {
  scheduleAfterAnswer, flowFeed, flowFeedDers, dersDurumu, flowReinforce, flowMilestone, hmgsCoverage,
  hmgsMap, hmgsMapRow, tileState, answersSincePrev, calibration, CONF, dueQuestions, SRS_LEECH,
  FLOW_REFILL_AT, FLOW_REINFORCE_DELAY, FLOW_BATCH
} from '../engine.js';
import { premiseHTML, optionRowHTML, toggleOption, togglePremise } from '../elim.js';
import { kuralButtonHTML } from '../kural.js';
import { buildHints, hintPanelHTML, applyHintEliminations } from '../ipucu.js';
import { buildGeminiPrompt, queueSessionForTakip, pushSessionToDriveDirectly, pushToLocalServer } from './practice.js';
import {
  adhdSettings, updateAdhdSettings, negativeBannerHTML, enhanceAskHTML,
  impulseWarning, progressiveExplanationHTML, parkInQueue, showReentry,
  noiseButtonHTML, recallButtonHTML
} from '../adhd.js';

let A = null;       // aktif akış seansı
let tick = null;    // süre sayacı
let lastRun = null; // kapanış ekranı özeti
// Giriş ekranındaki ders seçimi. Bilerek kalıcı DEĞİL (localStorage yok): unutulan
// bir filtre ertesi gün karma akışı sessizce tek derse kilitlemesin.
let seciliDers = new Set();

export function hasSession() { return !!A; }
/** Ekrandaki soru (test ve teşhis için; salt okunur kullan). */
export function currentQuestion() { return A && A.queue[0] || null; }

/* ---------- kurulum ---------- */

/**
 * @param {{scope?:string, label?:string, dersler?:string[], hedef?:number, questions?:Array, criterionMode?:boolean, dueOnly?:boolean}} opts
 */
export function start(opts = {}) {
  const scope = opts.scope || 'core';
  const dersler = Array.isArray(opts.dersler) ? opts.dersler.filter(Boolean) : [];
  const criterionMode = !!opts.criterionMode;
  const dueOnly = !!opts.dueOnly;
  const blockedSubjects = new Set();

  let initialQuestions = [];
  if (Array.isArray(opts.questions) && opts.questions.length) {
    initialQuestions = opts.questions.filter(Boolean);
  } else if (dueOnly) {
    const filterSet = dersler.length ? new Set(dersler) : null;
    initialQuestions = dueQuestions()
      .filter(d => !filterSet || filterSet.has(d.q.subjectId))
      .map(d => d.q);
  } else {
    const f = dersler.length
      ? flowFeedDers(FLOW_BATCH, dersler, scope)
      : flowFeed(FLOW_BATCH, scope, { blockedSubjects });
    (f.blockedThisCall || []).forEach(id => blockedSubjects.add(id));
    initialQuestions = f.questions || [];
  }

  const seedSeen = new Set();
  const label = opts.label || (
    criterionMode ? 'Yanlışları kilitle'
      : dueOnly ? (dersler.length === 1 ? `Tekrar · ${subjectName(dersler[0])}` : 'Tekrar akışı')
        : (dersler.length === 1 ? `Akış · ${subjectName(dersler[0])}`
          : dersler.length ? `Akış · ${dersler.length} ders` : 'Akış')
  );

  A = {
    scope,
    dersler,
    label,
    criterionMode,
    criterionTotal: criterionMode ? initialQuestions.length : 0,
    dueOnly,
    hedef: Number(opts.hedef) || 0,
    hedefTamam: false,
    queue: [],
    log: [],
    answered: false,
    revealed: !adhdSettings().recallFirst,
    qStart: performance.now(),
    startedAt: performance.now(),
    usedIds: seedSeen,
    blockedSubjects,
    sessionMissed: new Set(),  // bu oturumda yanlış/boş/mantıkla yapılanlar
    milestones: [],
    armed: null,
    litIds: new Set(),
    sealed: new Set(),
    elimUsed: false,
    elimNudged: false,
    hintLevel: 0,
    hintPack: null,
    hintHidden: false,
    geminiAsked: false,
    geminiAskedPreAnswer: false
  };

  for (const q of initialQuestions) {
    if (q && q.id && !A.usedIds.has(q.id)) {
      A.queue.push(q);
      A.usedIds.add(q.id);
    }
  }
  if (!A.queue.length) {
    A = null;
    toast(dueOnly ? 'Vadesi gelmiş tekrar sorusu yok.' : 'Akış için soru bulunamadı.');
    return false;
  }

  seans.begin({ mode: 'flow', label: A.label });
  seans.onKacis(ms => {
    if (A && !A.answered) showReentry('#view-akim', ms, 'akim-park');
    else toast(`${Math.round(ms / 1000)} sn ara verdin.`);
  });

  lastRun = null;
  render();
  return true;
}

/** Vadesi gelmiş tekrar sorularından doğrudan akış başlatır. */
export function startDue() {
  return start({ dueOnly: true, dersler: [...seciliDers] });
}

/** Kapanış ekranındaki çözülmemiş yanlışları ölçüt (criterion) kipinde tekrar açar. */
export function startRetryRun() {
  if (!lastRun || !lastRun.unresolvedIds || !lastRun.unresolvedIds.length) return false;
  const qs = lastRun.unresolvedIds.map(id => questionById.get(id)).filter(Boolean);
  if (!qs.length) return false;
  // Sırayı karıştır: konum ezberi değil gerçek geri çağırma
  for (let i = qs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [qs[i], qs[j]] = [qs[j], qs[i]];
  }
  return start({ questions: qs, criterionMode: true, label: 'Yanlışları kilitle' });
}

/* ---------- render ---------- */

export function render() {
  const host = $('#view-akim');
  if (!host) return;

  if (!A) {
    document.body.classList.remove('in-session');
    host.innerHTML = lastRun ? closingHTML(lastRun) : landingHTML();
    return;
  }

  document.body.classList.add('in-session');

  if (!A.queue.length) {
    finish();
    return;
  }

  const q = A.queue[0];
  const { premise, ask } = splitStem(q.stem);
  const veiled = !A.answered && !A.revealed;

  host.innerHTML = `
    <div class="q-screen">
      <div class="q-strip akim-strip">
        <div class="q-strip-left">
          <button class="q-quit-link" data-act="akim-quit" title="Akışı bitir (Esc)">
            <span class="q-quit-x">✕</span><span>Bitir</span>
          </button>
          <span class="q-strip-subj akim-label">${esc(A.label)}</span>
        </div>
        <div class="q-strip-center">${centerIndicatorHTML()}</div>
        <div class="q-strip-right">
          <span id="akim-break-slot">${breakChipHTML()}</span>
          <span class="akim-map-chip" id="akim-map-chip" title="HMGS haritası: oturan soru / toplam">${mapChipText()}</span>
          ${recallButtonHTML()}
          <button class="icon-btn${adhdSettings().focusRail ? ' active' : ''}" data-act="adhd-toggle-rail" aria-pressed="${adhdSettings().focusRail}" title="Odak satırı: uzun metinde cümle cümle oku (F)" aria-label="Odak satırı">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px;">
              <line x1="4" y1="6" x2="20" y2="6" opacity="0.35"></line>
              <line x1="4" y1="12" x2="20" y2="12"></line>
              <line x1="4" y1="18" x2="15" y2="18" opacity="0.35"></line>
            </svg>
          </button>
          ${noiseButtonHTML()}
          <button class="icon-btn" data-act="toggle-font-size" title="Metin Boyutunu Değiştir" aria-label="Metin boyutu">
            <span style="font-family:var(--sans);font-size:0.72rem;font-weight:700">A±</span>
          </button>
          <button class="icon-btn" data-act="toggle-theme" title="Karanlık / Aydınlık Tema" aria-label="Tema değiştir">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px;">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
            </svg>
          </button>
        </div>
        <div class="akim-timeline" aria-hidden="true"><div class="akim-timeline-fill" id="akim-timeline"></div></div>
      </div>

      <div class="q-shell" id="q-shell">
        <div class="q-main">
          <div class="card q-card akim-card">
            ${premiseHTML(premise)}
            ${negativeBannerHTML(ask)}
            <div class="q-ask">${enhanceAskHTML(ask, rich)}</div>
            <div id="akim-hint-slot"></div>
            <div class="akim-recall-veil" id="akim-recall-veil"${veiled ? '' : ' hidden'}>
              <span class="akim-recall-txt">Önce kuralı ve cevabı zihninde kur.</span>
              <button type="button" class="btn btn-2 akim-reveal-btn" data-act="akim-reveal-opts">
                <span>Şıkları göster</span><span class="kbd">Boşluk</span>
              </button>
            </div>
            <div class="opts" id="opts"${veiled ? ' hidden' : ''}>
              ${q.options.map(o => optionRowHTML(o, { pickAct: 'akim-pick' })).join('')}
            </div>
            <div class="akim-bet" id="akim-bet" hidden>
              <span class="akim-bet-k" id="akim-bet-k">Ne kadar eminsin?</span>
              <div class="akim-bet-row" id="akim-bet-hint" hidden>
                <button class="akim-bet-btn hint" data-act="akim-conf" data-conf="hint" title="İpucunu okudun: bu soru bahse girmez, birkaç soru sonra yardımsız yeniden gelecek."><span>Cevabı kilitle</span><span class="kbd">Enter</span></button>
              </div>
              <div class="akim-bet-row" id="akim-bet-row">
                <button class="akim-bet-btn sure"  data-act="akim-conf" data-conf="sure"><span>Eminim</span><span class="kbd">1</span></button>
                <button class="akim-bet-btn think" data-act="akim-conf" data-conf="think"><span>Sanırım</span><span class="kbd">2</span></button>
                <button class="akim-bet-btn guess" data-act="akim-conf" data-conf="guess" title="Kuralı bilmiyordum; elemeyle ya da mantıkla buldum. Doğru çıksa bile bu soru tekrar gelecek."><span>Mantıkla</span><span class="kbd">3</span></button>
              </div>
            </div>
          </div>

          <div class="q-main-foot" id="q-actions"${A.answered ? ' hidden' : ''}>
            <button class="btn btn-2 btn-s" data-act="akim-hint" title="3 kademeli ipucu (H)">İpucu</button>
            <button class="btn btn-2 btn-s" data-act="akim-dontknow">Bilmiyorum</button>
            <details class="q-more">
              <summary aria-label="Diğer seçenekler" title="Diğer: sonraya bırak (P). Şık seç: A–E, bahis: 1 2 3, sağ tık: ele, G: yapay zeka, R: şıkları gizle">⋯</summary>
              <div class="q-more-menu">
                <button class="btn btn-2 btn-s" data-act="akim-park">Sonraya bırak</button>
              </div>
            </details>
          </div>
        </div>
        <aside class="q-side"><div id="fb"></div></aside>
      </div>
    </div>`;

  if (!A.answered) {
    A.armed = null;
    A.qStart = performance.now();
    seans.qBegin();
    startTick();
  } else {
    const last = A.log[A.log.length - 1];
    if (last && last.qId === A.queue[0].id) {
      paintResult(A.queue[0], last.chosen, last, last.sched, last.ms);
    }
  }
}

/* ---------- örtük hatırlama (covert retrieval) ---------- */

export function isRecallVeiled() { return !!A && !A.answered && !A.revealed; }

export function revealOptions() {
  if (!A || A.answered || A.revealed) return false;
  A.revealed = true;
  const veil = $('#akim-recall-veil');
  const opts = $('#opts');
  if (veil) veil.hidden = true;
  if (opts) {
    opts.hidden = false;
    opts.classList.remove('akim-opts-in');
    void opts.offsetWidth;
    opts.classList.add('akim-opts-in');
  }
  return true;
}

/** R tuşu veya ikonla "Önce düşün" açılıp kapatıldığında açık soruyu sayacı sıfırlamadan günceller. */
export function syncRecallMode(on) {
  if (!A || A.answered) return;
  if (!on && !A.revealed) {
    revealOptions();
  } else if (on && A.revealed && !A.armed) {
    A.revealed = false;
    const veil = $('#akim-recall-veil');
    const opts = $('#opts');
    if (veil) veil.hidden = false;
    if (opts) opts.hidden = true;
  }
}

/* ---------- tur, harita, mola: şeritteki sakin göstergeler ---------- */

/** Tur: ADHD dostu 5 soruluk yakın hedef (tıklayınca 5 / 10 arası değişir).
    Noktalar yalnız dolar, renkleri doğruluğu yargılamaz. */
export const ROUND = 5;
function roundSize() { return adhdSettings().roundSize; }

function roundState() {
  const r = roundSize();
  const n = A ? A.log.length : 0;
  if (A && A.answered && n > 0) return { idx: Math.ceil(n / r), filled: ((n - 1) % r) + 1, size: r };
  return { idx: Math.floor(n / r) + 1, filled: n % r, size: r };
}

function centerIndicatorHTML() {
  if (A && A.criterionMode) {
    const rem = A.queue.length - (A.answered && A.log[A.log.length - 1]?.ok && !CONF[A.log[A.log.length - 1]?.conf]?.logic ? 1 : 0);
    const done = Math.max(0, A.criterionTotal - Math.max(0, rem));
    return `<span class="akim-criterion-pill" id="akim-round" title="Her yanlış sağlam çözülene kadar döner">Kilitlenen <b>${done}</b> / ${A.criterionTotal}</span>`;
  }
  return roundHTML();
}

function roundHTML() {
  const { idx, filled, size } = roundState();
  let dots = '';
  for (let i = 0; i < size; i++) {
    const on = i < filled;
    const fresh = A && A.answered && i === filled - 1;
    dots += `<span class="akim-dot${on ? ' on' : ''}${fresh ? ' fresh' : ''}"></span>`;
  }
  return `<button type="button" class="akim-round" id="akim-round" data-act="adhd-toggle-round" title="Tur: ${size} soruluk kısa hedef (5 veya 10 olarak değiştirmek için tıkla)">
    <span class="akim-round-k">Tur ${idx}</span><span class="akim-dots">${dots}</span>
  </button>`;
}

export function toggleRoundSize() {
  const next = adhdSettings().roundSize === 5 ? 10 : 5;
  updateAdhdSettings({ roundSize: next });
  const rnd = $('#akim-round');
  if (rnd && A && !A.criterionMode) rnd.outerHTML = roundHTML();
  toast(`Tur uzunluğu ${next} soru olarak ayarlandı.`);
}

function mapChipText() {
  const m = hmgsMap();
  return `<b>${m.lit}</b><span class="akim-map-of">/${m.total}</span>`;
}

/** Blok veya 15 dk nefes kontrol noktası dolduysa şeritte sessiz teklif; ekranı kapatmaz. */
function breakChipHTML() {
  if (seans.breakDue()) {
    return `<button class="akim-break-chip" data-act="akim-break" title="Blok süresi doldu. İstersen mola; istemezsen akış sürer.">Mola?</button>`;
  }
  if (seans.softBreakDue()) {
    return `<span class="adhd-soft-break">
      <button class="akim-break-chip soft" data-act="akim-soft-break" title="15 dakika oldu. 3 dakikalık kısa nefes molası alabilirsin.">15 dk · Nefes?</button>
      <button class="adhd-soft-x" data-act="adhd-dismiss-break" title="Akışta kal (+15 dk ertele)" aria-label="Ertele">✕</button>
    </span>`;
  }
  return '';
}

export function takeBreak() {
  if (!A) return;
  seans.startBreak(() => {
    const slot = $('#akim-break-slot');
    if (slot) slot.innerHTML = breakChipHTML();
  });
  const slot = $('#akim-break-slot');
  if (slot) slot.innerHTML = '';
}

export function takeSoftBreak() {
  if (!A) return;
  seans.startSoftBreak(() => {
    const slot = $('#akim-break-slot');
    if (slot) slot.innerHTML = breakChipHTML();
  }, adhdSettings().softBreakMin);
  const slot = $('#akim-break-slot');
  if (slot) slot.innerHTML = '';
}

export function dismissSoftBreak() {
  seans.dismissSoftBreak(adhdSettings().softCheckMin);
  const slot = $('#akim-break-slot');
  if (slot) slot.innerHTML = breakChipHTML();
}

/**
 * Geri bildirim kartı içi tek satırlık sakin ders ilerleme çizgisi.
 * Eskiden burada 182 karelik 5 satırlık ızgara duruyordu ve cevaptan sonraki
 * en kritik okuma penceresinde açıklamayı aşağı itiyordu; tam harita giriş ve
 * kapanıştaki çekmecede kalır.
 */
function mapMiniHTML(subjectId, lit, justSealed) {
  const row = hmgsMapRow(subjectId);
  if (!row) return '';
  const pct = row.total ? Math.round((row.lit / row.total) * 100) : 0;
  const done = row.lit === row.total;
  return `<div class="akim-map-mini${done ? ' sealed' : ''}${lit ? ' lit-now' : ''}">
    <span class="akim-map-mini-name">${esc(subjectName(subjectId))}</span>
    <span class="akim-map-mini-track" aria-hidden="true"><i style="width:${pct}%"></i></span>
    <span class="akim-map-mini-n"><b>${row.lit}</b>/${row.total}${row.open ? ` · <span class="akim-open-n">${row.open} açık</span>` : ''}</span>
  </div>
  ${justSealed ? `<div class="akim-sealed-line">Bu dersin HMGS soruları tamamen oturdu.</div>` : ''}`;
}

/** Harita kapalı bir çekmecede durur: 1.400+ kare açık ekranda boğuyordu. */
function fullMapHTML(highlight = new Set()) {
  const m = hmgsMap();
  if (!m.total) return '';
  return `<details class="akim-map-fold">
    <summary><span class="ak-etiket">Harita</span><span class="akim-map-fold-n"><b>${m.lit}</b> / ${m.total}</span></summary>
    ${fullMapBody(m, highlight)}
  </details>`;
}

function fullMapBody(m, highlight) {
  const rows = m.rows.map(r => {
    const tiles = r.tiles.map(t =>
      `<i class="mt ${t.s}${highlight.has(t.id) ? ' now' : ''}${t.tier === 2 ? ' t2' : ''}"></i>`).join('');
    return `<div class="akim-maprow compact${r.lit === r.total ? ' sealed' : ''}">
      <div class="akim-maprow-head">
        <span class="akim-maprow-name">${esc(subjectName(r.subjectId))}</span>
        <span class="akim-maprow-n"><b>${r.lit}</b> / ${r.total}</span>
      </div>
      <div class="akim-tiles">${tiles}</div>
    </div>`;
  }).join('');
  const pct = Math.round((m.lit / m.total) * 100);
  return `<div class="akim-map">
    <div class="akim-map-head">
      <div><span class="akim-map-big">${m.lit}</span><span class="akim-map-tot"> / ${m.total} kare yandı</span></div>
      <div class="akim-map-legend">
        <span><i class="mt yandi"></i>oturdu</span><span><i class="mt acik"></i>geri gelecek</span><span><i class="mt bos"></i>görülmedi</span>
      </div>
    </div>
    <div class="akim-map-bar"><div style="width:${pct}%"></div></div>
    <div class="akim-map-rows">${rows}</div>
  </div>`;
}

// Nasıl çalıştığı yalnız başlığın ipucunda: ekranda açıklama paragrafı yok.
const AKIS_IPUCU = 'Şıkkı seç, bahsini koy: Eminim · Sanırım · Mantıkla. "Mantıkla" dediğin soru doğru çıksa bile tekrar gelir.\n'
  + 'Yanlışlar aynı oturumda yaklaşık 10 soru sonra geri gelir; doğru çözünce haritadaki kare yanar ve sönmez.\n'
  + 'İstersen R tuşuyla "Önce düşün" modunu açıp şıkları görmeden kuralı zihninde kurabilirsin.';

function landingHTML() {
  return `<div class="wrap-read akim-landing">
    <h1 class="page" title="${esc(AKIS_IPUCU)}">Akış</h1>
    ${dersSeciciHTML(false)}
    ${fullMapHTML()}
  </div>`;
}

/* ---------- ders seçici ---------- */

const netYaz = n => `−${n.toFixed(1).replace('.', ',')}`;

function dersSeciciHTML(kapanis = false, extraCta = '') {
  const rows = dersDurumu();
  const n = seciliDers.size;
  const secili = [...seciliDers];
  const ad = n === 1 ? subjectName(secili[0]) : `${n} ders`;
  const baslat = kapanis
    ? (n ? `Devam · ${ad}` : 'Akışa devam')
    : (n ? `Başlat · ${ad}` : 'Başlat · Bütün dersler');
  const tik = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4l2.9 2.8 6.1-6.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // Vadesi gelmiş tekrar sayısı (seçili ders varsa ona göre süzülür)
  const dueCount = !kapanis
    ? dueQuestions().filter(d => !n || seciliDers.has(d.q.subjectId)).length
    : 0;
  const dueBtn = !kapanis && dueCount > 0
    ? `<button class="btn btn-2 akim-due-btn" data-act="akim-start-due" title="Yalnız vadesi gelmiş tekrar sorularıyla başla">Tekrarlar · ${dueCount}</button>`
    : '';

  const kart = r => {
    const on = seciliDers.has(r.id);
    const meta = [r.acc === null ? `${r.seen} soru` : `%${Math.round(r.acc * 100)} isabet`,
      r.unseenHmgs ? `${r.unseenHmgs} yeni` : '', r.due ? `${r.due} tekrar` : ''].filter(Boolean).join(' · ');
    return `<button class="ak-kart${on ? ' on' : ''}" data-act="akim-ders" data-id="${esc(r.id)}" aria-pressed="${on}">
      <span class="ak-kart-ust"><span class="ak-kart-ad">${esc(r.name)}</span><span class="ak-tik">${tik}</span></span>
      <span class="ak-kart-net"><b>${netYaz(r.kayip)}</b> net</span>
      <span class="ak-kart-meta">${esc(meta)}</span>
    </button>`;
  };
  const cip = r => {
    const on = seciliDers.has(r.id);
    return `<button class="ak-cip${on ? ' on' : ''}" data-act="akim-ders" data-id="${esc(r.id)}" aria-pressed="${on}" title="Beklenen net kaybı">
      <span class="ak-tik">${tik}</span><span>${esc(r.name)}</span><span class="ak-cip-n">${netYaz(r.kayip)}</span>
    </button>`;
  };

  const diger = rows.filter(r => !r.eksik);
  const digerAcik = diger.some(r => seciliDers.has(r.id));
  return `<section class="ak-sec${kapanis ? ' kapanis' : ''}">
    <div class="ak-basla">
      <button class="btn akim-go" data-act="akim-start">${esc(baslat)}</button>
      ${extraCta}
      ${dueBtn}
      ${n ? `<button class="ak-temizle" data-act="akim-ders-temizle">Seçimi kaldır</button>` : ''}
    </div>
    <span class="ak-etiket">Eksiğin burada</span>
    <div class="ak-kartlar">${rows.filter(r => r.eksik).map(kart).join('')}</div>
    <details class="ak-diger"${digerAcik ? ' open' : ''}>
      <summary><span class="ak-etiket">Diğer dersler</span></summary>
      <div class="ak-cipler">${diger.map(cip).join('')}</div>
    </details>
  </section>`;
}

export function toggleDers(id) {
  if (!id) return;
  if (seciliDers.has(id)) seciliDers.delete(id); else seciliDers.add(id);
  render();
}
export function dersHepsi() { render(); }
export function dersTemizle() { seciliDers = new Set(); render(); }
/** Menüden Akış'a gelindiğinde eski kapanış özeti yerine giriş ekranı açılsın. */
export function kapanisiKapat() { if (!A) lastRun = null; }
/** Giriş ekranındaki seçimle akışı başlatır (seçim yoksa karma akış). */
export function startSecili() { return start({ dersler: [...seciliDers] }); }
/** Konular ekranından tek derslik akış (seçim, kapanıştaki "Devam" için de tutulur). */
export function startDers(id) { if (!id) return false; seciliDers = new Set([id]); return start({ dersler: [id] }); }

/** Süreyi okunur yazar ("42 sn" veya "9 dk"); 0 dakika yazmaz. */
function fmtDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  if (s < 60) return `${s} sn`;
  const dk = Math.round(s / 60);
  return `${dk} dk`;
}

/** "3 kaçış · toplam 2 dk 10 sn" gibi bir süreyi dk/sn olarak yazar. */
function fmtDkSn(ms) {
  const sn = Math.round(ms / 1000);
  const dk = Math.floor(sn / 60);
  const kalanSn = sn % 60;
  return dk > 0 ? `${dk} dk ${kalanSn} sn` : `${kalanSn} sn`;
}

/** Odak izi özeti: kaçış yoksa "Kaçış yok", varsa kaçış + yapay zeka turu. */
function odakIziHTML(run) {
  const kacisPart = run.escapes
    ? `${run.escapes} kaçış (${fmtDkSn(run.escapeMs)})`
    : 'Kaçış yok';
  const aiPart = run.aiTrips
    ? `${run.aiTrips} analiz (${fmtDkSn(run.aiMs / run.aiTrips)})`
    : null;
  return aiPart ? `${kacisPart} · ${aiPart}` : kacisPart;
}

/**
 * Veriye dayalı kalibrasyon yorumu: sabit genel tavsiye yerine bu oturumun
 * gerçek bahis ve eleme verisinden tek somut cümle üretir.
 */
function calibrationNote(run) {
  const cal = run.calib;
  if (run.elimTrapCount > 0) {
    return `${run.elimTrapCount} soruda doğru şıkkı çizip eledin; şıkkı çizmeden önce kökü son kez tara.`;
  }
  if (cal.sure.n >= 2) {
    const surePct = Math.round((cal.sure.ok / cal.sure.n) * 100);
    if (surePct < 75) {
      return `Eminim dediklerinde isabet %${surePct}: kesin sandığın kural istisnalarını yakından yokla.`;
    }
  }
  if (cal.guess.n >= 2) {
    const guessPct = Math.round((cal.guess.ok / cal.guess.n) * 100);
    if (guessPct > 25) {
      return `Mantıkla buldukların %${guessPct} tuttu; sezgin rastgele şansın (%20) üstünde, sınavda boş bırakma.`;
    }
  }
  return '';
}

/**
 * Kapanış ekranı (28 Kasım 2026 sadeleştirme + ölçüt pekiştirme):
 * Üç ağır kart yığını yerine tek yatay özet bandı, veriye dayalı kalibrasyon,
 * çözülmemiş yanlış varsa tek tıkla "kilitle" eylemi ve ders seçici.
 */
function closingHTML(run) {
  const acc = run.total ? Math.round((run.correct / run.total) * 100) : 0;
  const cal = run.calib;
  const calRow = (k, label) => cal[k].n
    ? `<div class="akim-cal-row"><span>${label}</span><span><b>${cal[k].ok}/${cal[k].n}</b> · %${Math.round(cal[k].ok / cal[k].n * 100)}</span></div>` : '';
  const hasCal = (cal.sure.n + cal.think.n + cal.guess.n) > 0;
  const calNote = hasCal ? calibrationNote(run) : '';
  const calHTML = hasCal
    ? `<div class="card akim-cal">
        <div class="akim-cal-k">Bahis isabetin</div>
        ${calRow('sure', 'Eminim')}${calRow('think', 'Sanırım')}${calRow('guess', 'Mantıkla')}
        ${run.hintN ? `<div class="akim-cal-row"><span>İpucuyla</span><span><b>${run.hintN}</b> · bahse girmedi</span></div>` : ''}
        ${calNote ? `<p class="akim-cal-note">${esc(calNote)}</p>` : ''}
      </div>` : '';

  const retryBtn = run.unresolvedIds && run.unresolvedIds.length
    ? `<button class="btn btn-2 akim-retry-btn" data-act="akim-retry-run" title="Bu oturumda takıldığın soruları sağlam çözene kadar sırayla tekrar sor">${run.unresolvedIds.length} yanlışı şimdi kilitle</button>`
    : '';

  const title = run.criterionDone ? 'Yanlışlar kilitlendi' : 'Akış durdu';
  const subParts = [`${run.total} soru`, fmtDuration(run.durationSec), `%${acc} isabet`, odakIziHTML(run)];

  return `<div class="wrap-read akim-landing akim-closing">
    <h1 class="page">${esc(title)}</h1>
    <p class="page-sub akim-close-sub">${esc(subParts.join(' · '))}</p>

    <div class="akim-close-stats">
      <div class="akim-stat">
        <span class="akim-stat-v is-ok">+${run.litGain}</span>
        <span class="akim-stat-k">yanan kare</span>
      </div>
      <div class="akim-stat">
        <span class="akim-stat-v">${run.milestones}</span>
        <span class="akim-stat-k">oturan kural</span>
      </div>
      <div class="akim-stat">
        <span class="akim-stat-v is-warn">${run.openNow}</span>
        <span class="akim-stat-k">açık tekrar</span>
      </div>
    </div>

    ${calHTML}

    ${dersSeciciHTML(true, retryBtn)}

    <div class="akim-close-foot">
      <button class="btn-link" data-act="go-today">Bugün ekranına dön</button>
      <span class="akim-close-cov">${esc(coverageLine())}</span>
    </div>
    ${fullMapHTML(run.litIds)}
  </div>`;
}

/* ---------- zaman çizgisi ---------- */

function startTick() {
  stopTick();
  tick = setInterval(() => {
    if (!A || A.answered) return;
    const el = $('#akim-timeline');
    if (!el) return;
    const sec = seans.qElapsed() / 1000;
    el.style.width = Math.min(100, (sec / TARGET_SEC) * 100) + '%';
    el.classList.toggle('full', sec >= TARGET_SEC);
  }, 500);
}
function stopTick() { if (tick) { clearInterval(tick); tick = null; } }

/* ---------- cevaplama: seç -> bahis -> sonuç ---------- */

/** Şıkkı seçer ama kilitlemez; bahis satırını açar. Aynı şık/başka şık serbest. */
export function arm(key) {
  if (!A || A.answered) return;
  if (!A.revealed) revealOptions();
  const q = A.queue[0];
  if (!q.options.some(o => o.key === key)) return;
  A.armed = key;
  $$opts().forEach(b => b.classList.toggle('armed', b.dataset.key === key));
  const bet = $('#akim-bet');
  if (bet) {
    bet.hidden = false;
    paintBet();
    requestAnimationFrame(() => bet.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }
}

/**
 * Bahis şeridini duruma göre boyar. Cevaptan önce ipucu istenmişse üç
 * düğmelik bahis kalkar, yerine tek "kilitle" düğmesi gelir (bkz. CONF.hint).
 */
function paintBet() {
  const helped = !!A && A.geminiAskedPreAnswer;
  const q = A && A.queue[0];
  const warn = !helped && q ? impulseWarning(seans.qElapsed(), splitStem(q.stem).ask) : '';
  const k = $('#akim-bet-k'), row = $('#akim-bet-row'), hint = $('#akim-bet-hint');
  if (k) {
    k.textContent = helped ? 'İpucunu okudun' : (warn || 'Ne kadar eminsin?');
    k.classList.toggle('is-warn', !!warn);
  }
  if (row) row.hidden = helped;
  if (hint) hint.hidden = !helped;
}

export function isArmed() { return !!A && !A.answered && !!A.armed; }

/** Bahsi koyar ve cevabı kilitler. */
export function commit(conf = 'think') {
  if (!A || A.answered || !A.armed) return;
  pick(A.armed, conf);
}

/**
 * Cevabı kaydeder. `conf` verilmezse "sanırım" sayılır (eski çağrılar ve
 * testler tek adımda cevaplar).
 */
export function pick(key, conf = 'think') {
  if (!A || A.answered) return;
  if (!A.revealed) revealOptions();
  const q = A.queue[0];
  const c = A.geminiAskedPreAnswer ? 'hint' : (CONF[conf] ? conf : 'think');
  const before = tierOf(q) !== TIER_ADV ? tileState(q.id) : null;
  const t = seans.qEnd();
  const ms = t.ms;
  A.answered = true;
  A.armed = null;
  stopTick();

  const row = recordAnswer(q, key, ms, 'flow', {
    usedElim: A.elimUsed, askedGemini: A.geminiAsked, rawMs: t.rawMs, idleMs: t.idleMs,
    logicGuess: CONF[c].logic, ...elimFlags(q)
  });
  row.conf = c;
  const sched = scheduleAfterAnswer(q.id, row.ok, CONF[c].logic);
  save();
  finishAnswer(q, key, row, sched, ms, before);
}

export function dontKnow() {
  if (!A || A.answered) return;
  if (!A.revealed) revealOptions();
  const q = A.queue[0];
  const before = tierOf(q) !== TIER_ADV ? tileState(q.id) : null;
  const t = seans.qEnd();
  const ms = t.ms;
  A.answered = true;
  A.armed = null;
  stopTick();

  const row = recordAnswer(q, null, ms, 'flow', { usedElim: A.elimUsed, askedGemini: A.geminiAsked, rawMs: t.rawMs, idleMs: t.idleMs, ...elimFlags(q) });
  const sched = scheduleAfterAnswer(q.id, false);
  save();
  finishAnswer(q, null, row, sched, ms, before);
}

function finishAnswer(q, chosen, row, sched, ms, before) {
  const after = before !== null ? tileState(q.id) : null;
  const lit = before !== null && before !== 'yandi' && after === 'yandi';
  let sealed = false;
  if (lit) {
    A.litIds.add(q.id);
    const r = hmgsMapRow(q.subjectId);
    if (r && r.lit === r.total && !A.sealed.has(q.subjectId)) { A.sealed.add(q.subjectId); sealed = true; }
  }
  const solid = row.ok && !(row.conf && CONF[row.conf]?.logic);
  if (!solid) A.sessionMissed.add(q.id);
  else A.sessionMissed.delete(q.id);

  const gap = sched && sched.kind === 'mezun' ? answersSincePrev(q.id) : null;
  A.log.push({ ...row, sched, q, lit, sealed, gap });
  if (A.hedef && !A.hedefTamam && A.log.length >= A.hedef) {
    A.hedefTamam = true;
    toast('Günün akış payı tamam. İstersen devam et, istersen Bugün ekranına dön.');
  }
  paintResult(q, chosen, row, sched, ms);
}

/**
 * Sonuç cümlesi: doğru/yanlış × bahis. Kısa, somut, abartısız.
 */
export function verdictOf(row, sched, entry) {
  if (row.chosen === null) return { head: 'Boş bıraktın', sub: 'Yaklaşık 10 soru sonra yeniden gelecek. Sınavda yanlış doğruyu götürmüyor.', tone: 'no' };
  if (sched && sched.kind === 'mezun') {
    const g = entry && entry.gap != null ? `${entry.gap} soru önce takılmıştın. ` : '';
    const sonra = sched.hazir ? 'Sınava kadar kalıcı.' : `${sched.gun} gün sonra bir kez daha yoklanacak.`;
    return { head: 'Oturdu', sub: `${g}Bu sefer doğru: kare yandı. ${sonra}`, tone: 'win' };
  }
  if (sched && sched.kind === 'hatirladi' && row.ok) {
    const sonra = sched.hazir ? 'Sınava kadar kalıcı.' : `Sıradaki yoklama ${sched.gun} gün sonra.`;
    return { head: 'Hatırladın', sub: `${sched.gecen} gün önce çözmüştün. ${sonra}`, tone: 'win' };
  }
  if (row.elimTrap) {
    return row.ok
      ? { head: 'Doğru, ama çizmiştin', sub: 'Sonradan döndün. Çizmeden önce bir kez daha oku.', tone: 'hyper' }
      : { head: 'Doğru şıkkı çizmişsin', sub: `Doğru cevap ${row.correctKey}, onu elemiştin. Açıklamada neden doğru olduğuna bak.`, tone: 'hyper' };
  }
  const c = row.conf;
  if (c === 'hint') {
    return row.ok
      ? { head: 'Doğru, ipucuyla', sub: 'Kuralı ipucundan çözdün. Yaklaşık 10 soru sonra yardımsız yeniden gelecek.', tone: 'ok' }
      : { head: 'Yanlış, ipucuna rağmen', sub: 'Kuralın bu olaya uygulanmasını kontrol et. Soru yeniden gelecek.', tone: 'no' };
  }
  if (row.ok) {
    if (c === 'sure')  return { head: 'Doğru', sub: 'Emindin, haklıydın.', tone: 'ok' };
    if (c === 'guess') return { head: 'Doğru, ama mantıkla', sub: 'Kuralı oturtmak için yaklaşık 10 soru sonra yeniden gelecek.', tone: 'ok' };
    return { head: 'Doğru', sub: 'Sezgin doğru çıktı.', tone: 'ok' };
  }
  if (c === 'sure')  return { head: 'Yanlış, ama emindin', sub: 'En kalıcı öğrenme anı: şimdi okuduğun kural oturur. Yaklaşık 10 soru sonra geri gelecek.', tone: 'hyper' };
  if (c === 'guess') return { head: 'Yanlış', sub: 'Bilmediğini biliyordun. Yaklaşık 10 soru sonra yeniden gelecek.', tone: 'no' };
  return { head: 'Yanlış', sub: 'Yaklaşık 10 soru sonra yeniden gelecek.', tone: 'no' };
}

/** Tur bittiyse tek satırlık özet (ekranı kapatmaz). */
function roundSummaryHTML() {
  if (A.criterionMode) return '';
  const r = roundSize();
  const n = A.log.length;
  if (!n || n % r !== 0) return '';
  const last = A.log.slice(-r);
  const ok = last.filter(x => x.ok).length;
  const lit = last.filter(x => x.lit).length;
  const mez = last.filter(x => x.sched && (x.sched.kind === 'mezun' || x.sched.kind === 'hatirladi')).length;
  const parts = [`${ok}/${r} doğru`];
  if (lit) parts.push(`${lit} kare yandı`);
  if (mez) parts.push(`${mez} kural oturdu`);
  return `<div class="akim-round-done"><b>Tur ${n / r} tamam</b> · ${parts.join(' · ')}</div>`;
}

function cleanTopicLabel(topic) {
  if (!topic || !topic.title) return '';
  return String(topic.title)
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/\s*\([^)]*\bm\.\s*\d[^)]*\)\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function paintResult(q, chosen, row, sched, ms) {
  const sec = ms / 1000;
  const entry = A.log[A.log.length - 1];
  $$opts().forEach(b => {
    b.classList.remove('armed');
    b.classList.add('done');
    const k = b.dataset.key;
    if (k === q.correct) b.classList.add(chosen === q.correct ? 'pick-ok' : 'reveal');
    else if (k === chosen) b.classList.add('pick-no');
    else b.classList.add('dim');
  });
  const bet = $('#akim-bet');
  if (bet) bet.hidden = true;
  const hSlot = $('#akim-hint-slot');
  if (hSlot) hSlot.innerHTML = '';
  const qActions = $('#q-actions');
  if (qActions) qActions.hidden = true;

  const v = verdictOf(row, sched, entry);
  const icon = row.ok ? '✓' : (chosen === null ? '–' : '✕');
  const confChip = row.conf ? `<span class="chip akim-conf-chip ${row.conf}">${esc(CONF[row.conf].label)}</span>` : '';

  const attentionBtn = !row.ok ? `
    <button class="btn btn-2 btn-s akim-attn-btn${entry && entry.attentionError ? ' active' : ''}" data-act="akim-toggle-attention" id="badge-attention" title="Bildim ama dikkatsizlik yaptım">
      <span class="badge-logic-dot"></span><span>Dikkat</span>
    </button>` : '';

  const milestone = flowMilestone(sched);
  if (milestone && !A.milestones.includes(milestone + ':' + q.topicId)) {
    A.milestones.push(milestone + ':' + q.topicId);
  }

  const geminiBtn = chosen === null
    ? `<button class="btn btn-2 btn-s" data-act="akim-ask-gemini" title="Doğru şıkkı ve açıklamayı analiz istemi olarak kopyalar (G)">Analiz Et <span class="kbd">G</span></button>`
    : row.ok
      ? `<button class="btn btn-2 btn-s" data-act="akim-ask-gemini" title="Doğru şıkkı ve çeldiricileri sağlama istemi olarak kopyalar (G)">Sağlamasını Yap <span class="kbd">G</span></button>`
      : `<button class="btn btn-2 btn-s" data-act="akim-ask-gemini" title="Seçtiğin şık ve doğru şıkkı analiz istemi olarak kopyalar (G)">Yanlışı Analiz Et <span class="kbd">G</span></button>`;

  const kuralBtn = kuralButtonHTML(q);
  const mapBlock = tierOf(q) !== TIER_ADV
    ? mapMiniHTML(q.subjectId, !!(entry && entry.lit), !!(entry && entry.sealed))
    : `<div class="akim-map-mini off"><span class="akim-map-mini-name">İleri havuz · haritanın dışında</span></div>`;

  const topic = q.topicId ? topicById.get(q.topicId) : null;
  const metaParts = [sourceText(q), subjectName(q.subjectId), cleanTopicLabel(topic), q.legalBasis].filter(Boolean);

  const fb = $('#fb');
  if (fb) {
    fb.innerHTML = `
      <div class="feedback ${row.ok ? 'ok' : 'no'} akim-fb tone-${v.tone}">
        <div class="fb-head">
          <div class="fb-head-left">
            <span class="fb-icon">${icon}</span>
            <div class="fb-head-text">
              <div class="fb-verdict">${esc(v.head)}</div>
              <div class="fb-correct">Doğru şık: <b>${esc(q.correct)}</b></div>
            </div>
          </div>
          <div class="fb-head-right">
            ${confChip}
            <span class="fb-time-pill">${fmtSec(sec)}</span>
          </div>
        </div>
        <div class="akim-verdict-sub">${esc(v.sub)}</div>
        ${roundSummaryHTML()}
        <div class="fb-body">
          ${progressiveExplanationHTML(q.explanation || 'Bu soru için gerekçeli açıklama henüz yazılmamış.', richBlock)}
          ${mapBlock}
          <div class="fb-meta-inline">${esc(metaParts.join(' · '))}</div>
          <div class="kural-slot" id="kural-slot" hidden></div>
        </div>
        <div class="fb-actions">
          <div class="fb-primary-action">
            <button class="btn-next" data-act="akim-next">
              <span>Devam</span>
              <span class="kbd-pill">Enter</span>
            </button>
          </div>
          <div class="fb-secondary-actions">
            ${geminiBtn}
            ${kuralBtn}
            ${attentionBtn}
          </div>
          <div class="fb-actions-meta">
            <span class="hint"><span class="kbd">D</span> detay${kuralBtn ? ' · <span class="kbd">K</span> kural' : ''} · <span class="kbd">G</span> yapay zeka</span>
          </div>
        </div>
      </div>`;
  }

  // Şeritteki sakin göstergeler
  const rnd = $('#akim-round');
  if (rnd) rnd.outerHTML = centerIndicatorHTML();
  const brk = $('#akim-break-slot');
  if (brk) brk.innerHTML = breakChipHTML();
  const chip = $('#akim-map-chip');
  if (chip) {
    chip.innerHTML = mapChipText();
    if (entry && entry.lit) {
      chip.classList.remove('bump', 'lit');
      void chip.offsetWidth;
      chip.classList.add('bump', 'lit');
    }
  }
  const tl = $('#akim-timeline');
  if (tl) tl.style.width = '0%';

  $('#q-shell')?.classList.add('answered');

  const fbBody = fb?.querySelector('.fb-body');
  if (fbBody) fbBody.scrollTop = 0;
  const qSide = document.querySelector('.q-side');
  if (qSide) qSide.scrollTop = 0;

  const darEkran = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 1150px)').matches;
  if (darEkran) {
    requestAnimationFrame(() => fb?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  } else {
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
    $('[data-act="akim-next"]')?.focus({ preventScroll: true });
  }
}

/* ---------- sorunun kaynağı ---------- */

function sourceText(q) {
  const t = tierOf(q);
  const label = stripEmoji(q.sourceBadgeLabel || q.examMeta?.badgeLabel || '').trim();
  if (t === 1) {
    const no = q.qNumber ? ` · ${q.qNumber}. soru` : '';
    return (label || 'Arşiv sorusu') + no;
  }
  if (t === 2) return 'HMGS benzeri';
  return label || 'İleri havuz';
}

/** Kapanış satırı için düz metin. */
function coverageLine() {
  const c = hmgsCoverage();
  if (!c.real.total && !c.similar.total) return '';
  return `Arşiv ${c.real.seen}/${c.real.total} · HMGS benzeri ${c.similar.seen}/${c.similar.total}`;
}

/** "Kaç HMGS sorusu gördüm" satırı. */
export function coverageHTML() {
  const c = hmgsCoverage();
  if (!c.real.total && !c.similar.total) return '';
  return `<p class="hint" style="margin:0.5rem 0 0">
    Gördüğün HMGS soruları: arşiv <b>${c.real.seen} / ${c.real.total}</b> ·
    HMGS benzeri <b>${c.similar.seen} / ${c.similar.total}</b>
  </p>`;
}

function $$opts() { return [...document.querySelectorAll('#opts .opt')]; }

/* ---------- ilerleme ve oturum içi ardışık yeniden öğrenme ---------- */

/**
 * Tıkayan soruyu boş bırakmadan kuyruğun 6 adım arkasına park eder.
 */
export function park() {
  if (!A || A.answered) return false;
  refill();
  const res = parkInQueue(A.queue, 0, 6);
  if (!res.moved) {
    toast('Kuyrukta park edilecek başka soru yok.');
    return false;
  }
  seans.qDiscard();
  stopTick();
  A.armed = null;
  A.revealed = !adhdSettings().recallFirst;
  A.elimUsed = false;
  A.elimNudged = false;
  A.hintLevel = 0;
  A.hintPack = null;
  A.hintHidden = false;
  A.geminiAsked = false;
  A.geminiAskedPreAnswer = false;
  toast('Soru sonraya bırakıldı · taze soruyla devam.');
  render();
  return true;
}

/* ---------- uygulama içi 3 kademeli ipucu (Finn & Metcalfe 2010) ---------- */

const AKIM_HINT_ACTS = { stepAct: 'akim-hint', closeAct: 'akim-hint-close', aiAct: 'akim-ask-gemini' };

export function stepHint() {
  if (!A || A.answered) return 0;
  const q = A.queue[0];
  if (!q) return 0;
  if (!A.hintPack) A.hintPack = buildHints(q, struckKeys());
  if (A.hintHidden) {
    A.hintHidden = false;
  } else if (A.hintLevel < 3) {
    A.hintLevel += 1;
  }
  // Kademe 2 şıkları eler; örtük hatırlama perdesi açıksa şıkları göster ki eleme görünsün
  if (A.hintLevel >= 2) {
    if (!A.revealed) revealOptions();
    const elim = A.hintPack.l2.eliminate || [];
    applyHintEliminations('#view-akim', elim);
    if (A.armed && elim.includes(A.armed)) {
      A.armed = null;
      $$opts().forEach(b => b.classList.remove('armed'));
      const bet = $('#akim-bet'); if (bet) bet.hidden = true;
    }
  }
  // Yardımla çözülen soru SRS'te bahse girmez, ~10 soru sonra yardımsız geri gelir
  A.geminiAskedPreAnswer = true;
  paintBet();
  const slot = $('#akim-hint-slot');
  if (slot) slot.innerHTML = hintPanelHTML(A.hintPack, A.hintLevel, AKIM_HINT_ACTS);
  return A.hintLevel;
}

export function closeHint() {
  if (!A) return;
  A.hintHidden = true;
  const slot = $('#akim-hint-slot');
  if (slot) slot.innerHTML = '';
}

/**
 * Vadesi dolmuş öğrenme-adımı (dueN <= cevapSayısı) sorusunu kuyruk
 * tükenmeden öne çeker. Rawson & Dunlosky ardışık yeniden öğrenme:
 * aynı oturumda ~10 soru sonra geri gelmesi garanti edilir.
 */
function injectDueRelearn(justDoneId) {
  if (!A || A.criterionMode || A.dueOnly) return;
  const filterSet = A.dersler.length ? new Set(A.dersler) : null;
  const due = dueQuestions();
  for (const d of due) {
    if (d.kind !== 'relearn') continue;
    const id = d.q.id;
    if (id === justDoneId || A.usedIds.has(id)) continue;
    if (filterSet && !filterSet.has(d.q.subjectId)) continue;
    const isThisRun = A.sessionMissed.has(id);
    if (!isThisRun && (d.srs.lapses || 0) >= SRS_LEECH) continue;
    // Bir soru araya koyarak (index 1) ardışık tekrarı önle
    const pos = Math.min(1, A.queue.length);
    A.queue.splice(pos, 0, d.q);
    A.usedIds.add(id);
    break;
  }
}

export function next() {
  if (!A || !A.answered) return;
  const done = A.queue.shift();
  if (done) A.usedIds.delete(done.id);
  const lastLog = A.log[A.log.length - 1];
  const solid = !!(lastLog && lastLog.ok && !(lastLog.conf && CONF[lastLog.conf]?.logic));

  if (A.criterionMode) {
    // Ölçüt kipi: sağlam çözülmediyse birkaç soru arkaya tekrar koy
    if (done && !solid) {
      const pos = Math.min(3, A.queue.length);
      A.queue.splice(pos, 0, done);
      A.usedIds.add(done.id);
    }
  } else {
    // Yanlıştan sonra aynı kuraldan kardeş soru kısa gecikmeyle geri gelir.
    if (done && lastLog && !lastLog.ok && !A.dueOnly) {
      const r = flowReinforce(done, A.usedIds, A.scope, { dersFiltresi: A.dersler.length > 0 });
      if (r) {
        A.queue.splice(Math.min(FLOW_REINFORCE_DELAY, A.queue.length), 0, r);
        A.usedIds.add(r.id);
      }
    }
    injectDueRelearn(done ? done.id : null);
    refill();
  }

  A.elimUsed = false;
  A.elimNudged = false;
  A.hintLevel = 0;
  A.hintPack = null;
  A.hintHidden = false;
  A.geminiAsked = false;
  A.geminiAskedPreAnswer = false;
  A.answered = false;
  A.revealed = !adhdSettings().recallFirst;
  render();
}

function refill() {
  if (!A || A.criterionMode || A.dueOnly) return;
  if (A.queue.length >= FLOW_REFILL_AT) return;
  const f = A.dersler.length
    ? flowFeedDers(FLOW_BATCH, A.dersler, A.scope, A.usedIds)
    : flowFeed(FLOW_BATCH, A.scope, { blockedSubjects: A.blockedSubjects });
  (f.blockedThisCall || []).forEach(id => A.blockedSubjects.add(id));
  for (const q of f.questions) {
    if (!A.usedIds.has(q.id)) { A.queue.push(q); A.usedIds.add(q.id); }
  }
}

export function isAnswered() { return !!A && A.answered; }

export function toggleAttention() {
  if (!A || !A.answered) return;
  const lastLog = A.log[A.log.length - 1];
  if (!lastLog || lastLog.ok) return;

  const newFlag = !lastLog.attentionError;
  markLastAnswerAttention(newFlag);
  lastLog.attentionError = newFlag;

  const badge = $('#badge-attention');
  if (badge) badge.classList.toggle('active', newFlag);
}

/* ---------- çıkış ---------- */

export function quit() {
  if (!A) return;
  if (!A.log.length) {
    // Hiç soru çözmeden çıkıldıysa boş "0 soru" kapanış ekranı yerine girişe dön
    seans.end();
    A = null;
    stopTick();
    lastRun = null;
    document.body.classList.remove('in-session');
    render();
    return;
  }
  finish();
}

/**
 * Sayfa kapanırken/yenilenirken yarım akışı çalışma kaydına yazar (main.js pagehide).
 */
export function flushRun() {
  if (!A || !A.log.length) return;
  try { finalizeRun(); } catch (e) { console.error('[studio] yarım akış kaydedilemedi:', e); }
  A = null;
  stopTick();
}

function finish() {
  if (!A) return;
  const run = finalizeRun();
  A = null;
  stopTick();
  lastRun = run;
  document.body.classList.remove('in-session');
  render();
}

function finalizeRun() {
  const done = A.log;
  const ok = done.filter(r => r.ok).length;
  const durationMs = done.reduce((a, b) => a + (b.ms || 0), 0);
  const saat = seans.end() || {};

  const bySubject = {};
  done.forEach(r => {
    const sid = r.q?.subjectId || '__bilinmiyor__';
    bySubject[sid] = bySubject[sid] || { subjectId: sid, total: 0, correct: 0 };
    bySubject[sid].total++; if (r.ok) bySubject[sid].correct++;
  });

  const result = {
    id: 'flow_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
    at: saat.endedAt || new Date().toISOString(),
    startedAt: saat.startedAt || new Date().toISOString(),
    endedAt: saat.endedAt || new Date().toISOString(),
    isoDate: new Date().toISOString().slice(0, 10),
    mode: 'flow',
    label: A.label || 'Akış',
    durationMinutes: Math.round(durationMs / 60000),
    wallMinutes: saat.wallMs != null ? Math.round(saat.wallMs / 60000) : null,
    activeMinutes: saat.activeMs != null ? Math.round(saat.activeMs / 60000) : Math.round(durationMs / 60000),
    breakMinutes: saat.breakMs != null ? Math.round(saat.breakMs / 60000) : 0,
    idleMinutes: saat.idleMs != null ? Math.round(saat.idleMs / 60000) : null,
    focusRatio: saat.focusRatio ?? null,
    breaksTaken: saat.breaks ?? 0,
    escapes: saat.escapes ?? 0,
    escapeMinutes: saat.escapeMs != null ? Math.round(saat.escapeMs / 60000) : 0,
    aiTrips: saat.aiTrips ?? 0,
    aiMinutes: saat.aiMs != null ? Math.round(saat.aiMs / 60000) : 0,
    total: done.length,
    correct: ok,
    wrong: done.length - ok,
    subjects: Object.values(bySubject).map(b => ({
      subjectId: b.subjectId,
      subjectName: subjectName(b.subjectId),
      total: b.total,
      correct: b.correct
    })),
    answerLog: done.map(r => ({ ...r, q: undefined }))
  };

  saveSession(result);
  save();
  queueSessionForTakip(result);
  pushSessionToDriveDirectly(result).catch(() => {});
  pushToLocalServer().catch(() => {});

  return {
    total: done.length,
    correct: ok,
    durationSec: durationMs / 1000,
    milestones: new Set(A.milestones.map(m => m.split(':')[1])).size,
    litGain: A.litIds.size,
    litIds: new Set(A.litIds),
    openNow: hmgsMap().open,
    calib: calibration(done),
    hintN: done.filter(r => r.conf === 'hint').length,
    elimTrapCount: done.filter(r => r.elimTrap && !r.ok).length,
    unresolvedIds: [...A.sessionMissed],
    criterionDone: A.criterionMode && A.queue.length === 0,
    escapes: saat.escapes ?? 0,
    escapeMs: saat.escapeMs ?? 0,
    aiTrips: saat.aiTrips ?? 0,
    aiMs: saat.aiMs ?? 0
  };
}

/* ---------- şık / öncül eleme ---------- */

function struckKeys() {
  return $$opts().filter(b => b.classList.contains('struck-manual') || b.classList.contains('struck-auto'))
    .map(b => b.dataset.key).filter(Boolean);
}
function elimFlags(q) {
  const el = struckKeys();
  if (!el.length) return {};
  const left = (q.options || []).map(o => o.key).filter(k => !el.includes(k));
  return { eliminatedOptions: el, elimTrap: el.includes(q.correct), dilemma5050: left.length === 2 };
}

export function eliminateOption(key) {
  if (!A || A.answered) return;
  A.elimUsed = true;
  if (A.armed === key) {
    A.armed = null;
    $$opts().forEach(b => b.classList.remove('armed'));
    const bet = $('#akim-bet'); if (bet) bet.hidden = true;
  }
  const on = toggleOption('#view-akim', key);
  if (on && !A.elimNudged && $$opts().filter(b => b.classList.contains('struck-manual')).length === 3) {
    A.elimNudged = true;
    toast('3 şık çizdin. Çizdiklerine bir kez daha bak.');
  }
}

export function eliminatePremise(numeral) {
  if (!A || A.answered) return;
  A.elimUsed = true;
  togglePremise('#view-akim', numeral);
}

/* ---------- Gemini istemi ---------- */

export function askGemini() {
  if (!A) return;
  seans.aiTrip();
  const q = A.queue[0];
  const last = A.log[A.log.length - 1];
  const chosen = A.answered && last && last.qId === q.id ? last.chosen : null;

  A.geminiAsked = true;
  if (!A.answered) { A.geminiAskedPreAnswer = true; paintBet(); }
  if (A.answered && last && last.qId === q.id) {
    last.askedGemini = true;
    const storeAnswers = state().answers;
    const storeRow = storeAnswers.findLast?.(a => a.qId === q.id) ||
      [...storeAnswers].reverse().find(a => a.qId === q.id);
    if (storeRow) { storeRow.askedGemini = true; save(); }
  }

  const conf = A.answered && last && last.qId === q.id ? (last.conf || null) : null;
  const built = buildGeminiPrompt(q, { answered: !!A.answered, chosen, conf });
  const msg = `${built.mode === 'hint' ? 'İpucu' : 'Analiz'} istemi kopyalandı.`;
  copyToClipboard(built.text, msg);
}

function copyToClipboard(text, msg) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast(msg)).catch(() => fallbackCopy(text, msg));
  } else {
    fallbackCopy(text, msg);
  }
}

function fallbackCopy(text, msg) {
  if (typeof document === 'undefined') return;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
  document.body.removeChild(ta);
  toast(ok ? msg : 'İstem hazırlandı ama panoya kopyalanamadı.');
}
