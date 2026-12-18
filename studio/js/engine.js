/* أَعُوذُ بِاللَّهِ مِنَ الشَّيْطَانِ الرَّجِيمِ
   بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
   رَبِّ يَسِّرْ وَلَا تُعَسِّرْ رَبِّ تَمِّمْ بِالْخَيْرِ
   ==========================================================================
   engine.js — ÖĞRENME MOTORU
   Üç parça:
     1. SRS   → sınav gününe kadar hatırlatan tekrar (öğrenme adımı + gün aralığı, v4)
     2. Mastery → otomatikleşme skoru (doğruluk × hız)
     3. Coach → "şimdi ne yapmalı" tek karar fonksiyonu
   Hepsi store.js'teki ham cevap günlüğünden beslenir.
   ========================================================================== */
/* © 2026 Yusuf GÜNAY — Tüm Hakları Saklıdır / All Rights Reserved.
   Bu dosya HMGS projesinin tescilli kaynak kodudur. İzinsiz kopyalama, türetme
   veya yeniden yayınlama yasaktır. Lisans: depo kökündeki LICENSE dosyası. */

import { state, TARGET_SEC, PASS_CORRECT, daysLeft, answersToday, lastExam, lastAnyExam, todayKey, EXAM_DATE } from './store.js';
import { SUBJECTS, questionsOf, questionById, topicsOf, topicById, questionsOfTopic, shuffle, tierOf, TIER_REAL, TIER_DENEME, TIER_AI, TIER_ADV, aiModelRank } from './data.js';
import { fsrsNext, fsrsR, fsrsInitD, fsrsInterval } from './fsrs.js';

/* MEMORY MODEL SWITCH. 'v4' = hand-tuned exponential model below.
   'fsrs' = FSRS-6 (fsrs.js, default weights): power forgetting curve,
   stability + difficulty per question, grade from the bet
   (wrong 1 · Mantıkla/İpucuyla 2 · Sanırım 3 · Eminim 4). Learning step,
   exam horizon, review ordering and the T4 policy are the same in both.
   Measured in studio/test/srs/sim/sim.mjs before switching. */
export const SRS_MODEL = 'fsrs';

/* ==========================================================================
   1. SRS — SINAV GÜNÜNE KADAR HATIRLATAN TEKRAR (v4, 23 Kasım 2026)
   ----------------------------------------------------------------------
   v3 (19 Eylül 2026) sınava 7 gün varken yazılmıştı: doğru bilinen soru
   "bitti" sayılıp bir daha hiç sorulmuyordu, yanlış soru 10 cevap sonra
   dönüyor ve tekrarında doğruysa o da bitiyordu. Bir hafta ufukta doğruydu.
   Sınav 25 Nisan 2027'ye kayınca (150+ gün) aynı kural unutmayı
   görmezden gelmek oldu: Kasım'da doğru çözülen bir soru Nisan'a kadar
   hiç yoklanmıyordu. v4 iki adımlıdır, ikisi de literatürün standart
   yöntemidir (Anki/SM-2 "öğrenme adımı + aralık", FSRS kararlılık modeli):

   1. ÖĞRENME ADIMI (değişmedi): yanlış, boş ya da mantıkla → aynı akışta
      SRS_WRONG_GAP cevap sonra yeniden. Sayaç `dueN` (cevap sayısı).
   2. ARALIKLI YOKLAMA (yeni): doğru bilinen soru, GÜN sayısıyla ölçülen bir
      aralıktan sonra bir kez yoklanır. Her başarılı yoklamada aralık
      yaklaşık 2,5 katına çıkar; unutulursa küçülür. Takvim `dueD` (ISO).

   KARARLILIK (stab, gün): bu kadar gün sonra hatırlama olasılığı %90 kabul
   edilir; R(t) = 0,9^(t / stab). İlk aralıklar Cepeda vd. 2008'in (Psych.
   Science, "temporal ridgeline") sonucuna göre seçildi: hatırlanacak süre
   ~150 günken en verimli ilk ara ~10-20 gündür (aralığın %8-15'i).
        ilk görüşte doğru, "Eminim"     SRS_S_SURE    14 gün
        ilk görüşte doğru, diğer        SRS_S_GOOD     7 gün
        yanlıştan sonra doğru           SRS_S_RELEARN  3 gün
   Başarılı yoklama: stab' = max(stab, 0,6 × geçen gün) × kolaylık
   (2,5, her takılış 0,15 düşer, taban 1,3; "Eminim" ×1,15). Geç gelip yine
   hatırlanan soru, geçen sürenin kendisini kanıt sayar (FSRS: düşük R'de
   başarı kararlılığı daha çok artırır). Unutulan yoklama: stab × 0,3.

   SINAV UFKU: aralık sınav gününe ulaşıyorsa soru "sınava hazır"dır
   (`hazir`): R(sınav) >= 0,9 tanım gereği, bir daha sorulmaz. Ufuk
   kısaldıkça bu kendiliğinden devreye girer; ayrı bir "son hafta" kuralı
   gerekmez. Deneme ya da akışta yine çıkarsa normal yoklama sayılır.

   KENDİNİ AYARLAMA (srsKalibrasyon): her yoklamada modelin tahmin ettiği
   hatırlama (R) ile gerçek sonuç kaydedilir (rvN, rvOk, rvP). Gerçek isabet
   tahmini geçerse aralıklar uzar, geride kalırsa kısalır:
        çarpan = clamp(sqrt(ln Ptahmin / ln Pgerçek), 0,6, 1,5)
   (üstel unutmada gerçek kararlılık / tahmin = ln P / ln P'; karekök
   sönümleme, 30 yoklamalık önsel: tek bir unutuş bütün aralıkları
   sarsmasın). Geciken yığın (düşük R) çarpanı haksızca küçültmez, çünkü
   karşılaştırma tahmine göredir, %90'a göre değil.

   İLERİ HAVUZ (T4, hâkimlik) değişmedi: doğru → bitti; yanlış → bir kez
   SRS_CONFIRM_GAP cevap sonra, ikinci yanlışta bırakılır. 2.100 soruluk
   derin banka uzun vadeli tekrar bütçesini yemesin.

   ESKİ CİHAZ UYUMU: yoklama tarihi bilerek `dueAt`'e değil `dueD`'ye
   yazılır. Eski (v3) kod yalnız `dueAt`'e baktığı için v4 kaydını "bitti"
   sanar ve dokunmaz; `dueAt`'e yazılsaydı her açılışta "şimdi vadesi geldi"
   diye öğrenme adımına çevirirdi.
   -------------------------------------------------------------------------- */

/** Yalnız uyum: box === BOXES.length → soru bitti (hazır/bırakıldı). */
export const BOXES = [1, 3, 7, 14, 30];
const BITTI = BOXES.length;
const DAY_MS = 86400000;

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  x.setHours(4, 0, 0, 0); // sabah 04:00 → gün değişimi net olsun
  return x;
}

/** Öğrenme adımı: yanlış HMGS sorusu kaç cevap sonra yeniden sorulur. KARAR. */
export const SRS_WRONG_GAP = 10;
/** İleri havuz (T4) yanlışının tek tekrarı kaç cevap sonra. KARAR. */
export const SRS_CONFIRM_GAP = 30;
/** İlk aralıklar (gün). Gerekçe yukarıda (Cepeda vd. 2008). */
export const SRS_S_SURE = 14;
export const SRS_S_GOOD = 7;
export const SRS_S_RELEARN = 3;
/** Başarılı yoklamada aralık çarpanı (SM-2 kolaylığı), takılış başına düşüş, taban. */
export const SRS_EASE = 2.5;
export const SRS_EASE_LAPSE = 0.15;
export const SRS_EASE_MIN = 1.3;
export const SRS_SURE_BONUS = 1.15;
/** Geçen sürenin kanıt payı: 60 gün sonra hatırlanan sorunun kararlılığı en az 36 gün. */
export const SRS_ELAPSED_W = 0.6;
/** Unutulan yoklamadan sonra kararlılığın kalan payı; mantıkla bulunan için daha yüksek. */
export const SRS_LAPSE_KEEP = 0.3;
export const SRS_LOGIC_KEEP = 0.5;
export const SRS_S_MAX = 365;
/** Aralık bu hatırlama olasılığına göre kurulur. */
export const SRS_TARGET_R = 0.9;
/** FSRS desired retention (Anki 'desired retention'). Measured 28 Nov 2026
 *  (sim.mjs, 3 seeds, exponential and power-curve students, 40 and 60/day):
 *  0.90 is the minimax-regret choice, never more than 2.3 points behind the
 *  best setting; 0.80 / 0.85 lose up to 9, 0.95 up to 4. Lower retention only
 *  wins for an exponential student at 40/day (frees slots for unseen items). */
export const SRS_FSRS_R = 0.9;
/** Kalibrasyon önseli (kaç yoklama ağırlığında) ve çarpan sınırları. */
export const SRS_CAL_PRIOR = 30;
export const SRS_CAL_MIN = 0.6;
export const SRS_CAL_MAX = 1.5;
/** Sınava bundan çok gün varken taşan yoklama yeni malzemenin arkasında
 *  bekler (koc.js fazOf'taki inşa sınırıyla aynı: D > 90). */
export const SRS_YENI_ONCE_GUN = 90;

function answerCount() { return state().answers.length; }
const r1 = x => Math.round(x * 10) / 10;

function isHmgs(qId) {
  const q = questionById.get(qId);
  return !q || tierOf(q) !== TIER_ADV;   // bilinmeyen soru HMGS sayılır (güvenli taraf)
}

/** t gün sonra hatırlama olasılığı (kararlılık stab gün). */
export function retrievability(stab, elapsedDays) {
  if (!(stab > 0)) return 0;
  if (SRS_MODEL === 'fsrs') return fsrsR(stab, elapsedDays);
  return Math.pow(SRS_TARGET_R, Math.max(0, elapsedDays) / stab);
}

/**
 * Aralıkları kullanıcının gerçek hatırlamasına göre ayarlayan çarpan.
 * @returns {{n:number, ok:number, tahmin:number|null, gercek:number|null, carpan:number}}
 */
export function srsKalibrasyon(S = state()) {
  let n = 0, ok = 0, p = 0;
  for (const r of Object.values(S.srs || {})) {
    if (!r || !r.rvN) continue;
    n += r.rvN; ok += r.rvOk || 0; p += r.rvP || 0;
  }
  if (!n) return { n: 0, ok: 0, tahmin: null, gercek: null, carpan: 1 };
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const tahmin = clamp(p / n, 0.05, 0.98);
  const gercek = clamp((ok + tahmin * SRS_CAL_PRIOR) / (n + SRS_CAL_PRIOR), 0.05, 0.98);
  // FSRS: weights carry the calibration; the exponential correction does not apply.
  const carpan = SRS_MODEL === 'fsrs' ? 1
    : clamp(Math.sqrt(Math.log(tahmin) / Math.log(gercek)), SRS_CAL_MIN, SRS_CAL_MAX);
  return { n, ok, tahmin, gercek: ok / n, carpan: Math.round(carpan * 100) / 100 };
}

/** Soru hâlâ tekrar sırasında mı (öğrenme adımında ya da yoklama bekliyor). */
export function isPending(r) {
  return !!r && (r.box || 0) < BITTI && (r.dueN != null || !!r.dueD || !!r.dueAt);
}

/** Vadesi geldi mi. Öğrenme adımı cevap sayısıyla, yoklama takvimle. */
export function isDue(r, now = new Date()) {
  if (!r || (r.box || 0) >= BITTI) return false;
  if (r.dueN != null) return answerCount() >= r.dueN;
  if (r.dueD) return new Date(r.dueD) <= now;
  return !!r.dueAt && new Date(r.dueAt) <= now;   // v1/v2 kaydı, applySrsPolicy çevirir
}

/** Kayıt öğrenme adımında mı (yanlıştan sonra, aynı akışta dönecek). */
export function isRelearning(r) { return !!r && r.dueN != null && (r.box || 0) < BITTI; }

function finish(cur) { cur.box = BITTI; cur.dueAt = null; delete cur.dueN; delete cur.dueD; }

/** Sorunun son cevabındaki bahis (Eminim/Sanırım...). */
function sonConf(qId) {
  const A = state().answers;
  for (let i = A.length - 1; i >= 0; i--) if (A[i].qId === qId) return A[i].conf || null;
  return null;
}

/**
 * v1/v2/v3 kaydını v4'e çevirir (yalnız HMGS). İdempotent.
 *  - v3 "bitti" (doğru çözülmüş, sırada değil) → aralıklı yoklamaya girer:
 *    son çözümden bu yana geçen süre kadar gecikmiş sayılır.
 *  - v3.2 nokta kontrolü (spot) → yanlıştan sonra doğru: 3 gün.
 *  - v1/v2 tarihli kutu (dueAt) → kutu 0 ise öğrenme adımı (şimdi), değilse
 *    kutunun gün aralığı kararlılık olur.
 * @returns {boolean} değişti mi
 */
function toV4(cur, qId) {
  if (!cur || cur.stab != null || cur.dropped || cur.hazir) return false;
  if (cur.spot) {
    delete cur.spot; delete cur.dueN;
    cur.stab = SRS_S_RELEARN;
  } else if (cur.dueN != null) {
    return false;                                   // öğrenme adımı: v3 ile aynı
  } else if (cur.dueAt && (cur.box || 0) === 0) {
    cur.dueN = answerCount();                       // v1/v2 "yanlış, yarın": öğrenme adımı, şimdi
    cur.dueAt = null;
    return true;
  } else if (cur.dueAt) {
    cur.stab = BOXES[Math.min(Math.max(cur.box || 0, 0), BOXES.length - 1)];
    cur.dueD = new Date(cur.dueAt).toISOString();
    cur.dueAt = null;
    cur.box = Math.max(1, Math.min(4, cur.box || 1));
    return true;
  } else if ((cur.box || 0) >= 1) {
    cur.stab = (cur.lapses || 0) > 0 ? SRS_S_RELEARN
      : (sonConf(qId) === 'sure' ? SRS_S_SURE : SRS_S_GOOD);
  } else {
    return false;
  }
  const at = cur.lastAt ? new Date(cur.lastAt) : new Date();
  cur.dueD = addDays(at, Math.round(cur.stab)).toISOString();
  cur.dueAt = null;
  cur.box = 1;
  return true;
}

/**
 * Yeni kararlılığa göre sonraki yoklamayı kurar. Aralık sınav gününe
 * ulaşıyorsa soru sınava hazırdır.
 */
function planla(cur, stab, now) {
  cur.stab = r1(Math.min(SRS_S_MAX, Math.max(1, stab)));
  return planlaGun(cur, Math.max(1, Math.round(cur.stab * srsKalibrasyon().carpan)), now);
}

/** FSRS: stability is stored unrounded; interval = days until R falls to the
 *  target (at 90 % that is S itself). */
function planlaFsrs(cur, now) {
  return planlaGun(cur, Math.min(SRS_S_MAX, fsrsInterval(cur.stab, SRS_FSRS_R)), now);
}

function planlaGun(cur, gun, now) {
  delete cur.dueN;
  cur.dueAt = null;
  if (gun >= daysLeft()) {
    finish(cur);
    cur.hazir = true;
    return { gun, hazir: true };
  }
  cur.dueD = addDays(now, gun).toISOString();
  return { gun, hazir: false };
}

function kolaylik(cur) {
  return Math.max(SRS_EASE_MIN, SRS_EASE - SRS_EASE_LAPSE * (cur.lapses || 0));
}

/**
 * Cevaptan sonra SRS durumunu güncelle. Dönen not kullanıcıya gösterilir.
 * kind: 'ilk' ilk görüşte doğru · 'tekrar' öğrenme adımına girdi ·
 *       'mezun' yanlıştan sonra doğru · 'hatirladi' aralıklı yoklamada doğru ·
 *       'birakildi' ileri havuz sorusu bırakıldı. `gun` sonraki yoklamaya
 *       kalan gün, `hazir` sınava kadar sorulmayacak.
 * @param {{conf?:string, now?:Date|string}} [opts]
 */
/** Son cevaptan önceki FSRS durumu (yalnız bellek): mantıkla işaretini geri alabilmek için. */
const ONCEKI = new Map();

export function scheduleAfterAnswer(qId, ok, logicGuess = false, opts = {}) {
  const S = state();
  const now = opts.now ? new Date(opts.now) : new Date();
  const cur = S.srs[qId] || { box: 0, lapses: 0, dueAt: null, lastAt: null };
  const hmgs = isHmgs(qId);
  const solid = ok && !logicGuess;
  if (hmgs) toV4(cur, qId);
  // Aynı cevabın sonradan "mantıkla" işaretlenmesi (opts.redo) İKİNCİ bir
  // yoklama değildir: cevaptan önceki durumdan yeniden hesaplanır. Önceki durum
  // yalnız bellekte tutulur (Drive kaydını şişirmesin); sayfa yenilendiyse eski
  // davranışa düşer.
  if (hmgs && SRS_MODEL === 'fsrs') {
    const pre = ONCEKI.get(qId);
    if (opts.redo && pre) {
      for (const k of ['stab', 'fsD', 'lastAt', 'rvN', 'rvP', 'rvOk']) {
        if (pre[k] == null) delete cur[k]; else cur[k] = pre[k];
      }
    } else if (!opts.redo) {
      ONCEKI.set(qId, { stab: cur.stab, fsD: cur.fsD, lastAt: cur.lastAt, rvN: cur.rvN, rvP: cur.rvP, rvOk: cur.rvOk });
    }
  }
  const conf = opts.conf || sonConf(qId);
  const relearning = isRelearning(cur);
  // Aralıklı yoklama: soru öğrenme adımında değil ve bir kararlılığı var
  // (yoklama bekliyor ya da sınava hazır). Erken gelse de (deneme) sayılır.
  const yoklama = hmgs && !relearning && cur.stab != null;
  const gecen = cur.lastAt ? Math.max(0, (now - new Date(cur.lastAt)) / DAY_MS) : 0;
  if (yoklama) {
    cur.rvN = (cur.rvN || 0) + 1;
    const R = retrievability(cur.stab * srsKalibrasyon().carpan, gecen);
    cur.rvP = Math.round(((cur.rvP || 0) + R) * 1000) / 1000;
    if (solid) cur.rvOk = (cur.rvOk || 0) + 1;
  }
  cur.lastAt = now.toISOString();
  delete cur.dropped;
  delete cur.spot;
  delete cur.hazir;
  let res;
  // FSRS: every HMGS answer updates the memory state first; the branches
  // below then only decide learning step vs. dated review.
  const fs = SRS_MODEL === 'fsrs' && hmgs;
  if (fs) {
    // NOT (18 Ara 2026): 'Eminim' artık Easy (4) sayılmaz, Good (3) sayılır.
    // Ölçüm: ilk görüşte 'Eminim' cevapların yalnız %60'ı doğru (228/383).
    // Easy, D'yi 1'e çekip kararlılığı her yoklamada ~8 katına çıkarıyordu:
    // 3 'Eminim'de "sınava hazır". Kalibrasyon oturana kadar güvenlik payı kalsın.
    const g = !ok ? 1 : logicGuess ? 2 : 3;
    // fsD yoksa stab FSRS durumu değil, v4'ten kalma tahmindir (3/7/14 gün):
    // ilk görüş sayılır. Yoksa 80 gün gecikmiş tek doğru cevap 14 günlük kaydı
    // 130 güne ("sınava hazır") fırlatıyordu (gerçek veride 329 kayıt).
    const st = cur.stab != null && cur.fsD != null
      ? { s: cur.stab, d: cur.fsD }
      : null;
    const nx = fsrsNext(st, gecen, g);
    cur.stab = Math.round(nx.s * 1000) / 1000;
    cur.fsD = Math.round(nx.d * 1000) / 1000;
  }

  if (!hmgs) {
    // ---- İleri havuz (v3 ile aynı) ----
    if (solid) {
      finish(cur);
      res = { box: cur.box, kind: 'ilk', note: 'İleri havuz sorusu doğru: tekrar edilmeyecek.' };
    } else {
      if (!ok) cur.lapses = (cur.lapses || 0) + 1;
      cur.box = 0;
      if ((cur.t3Retry || 0) >= 1) {
        finish(cur); cur.dropped = true;
        res = { box: cur.box, kind: 'birakildi', note: 'İleri havuz sorusu: bir daha sorulmayacak, HMGS sorularına yer açıldı.' };
      } else {
        cur.t3Retry = (cur.t3Retry || 0) + 1;
        delete cur.dueD;
        cur.dueAt = null;
        cur.dueN = answerCount() + SRS_CONFIRM_GAP;
        res = { box: 0, kind: 'tekrar', note: 'İleri havuz sorusu: akışta ileride bir kez daha gelebilir.' };
      }
    }
  } else if (!solid) {
    // ---- Yanlış, boş ya da mantıkla: öğrenme adımı ----
    if (!ok) cur.lapses = (cur.lapses || 0) + 1;
    if (!fs && cur.stab != null) cur.stab = r1(Math.max(1, cur.stab * (ok ? SRS_LOGIC_KEEP : SRS_LAPSE_KEEP)));
    cur.box = 0;
    delete cur.dueD;
    cur.dueAt = null;
    cur.dueN = answerCount() + SRS_WRONG_GAP;
    res = !ok
      ? { box: 0, kind: 'tekrar', note: `Birkaç soru sonra yeniden gelecek. (${cur.lapses}. kez takıldın)` }
      : { box: 0, kind: 'tekrar', note: 'Doğru, ama kuralla değil: birkaç soru sonra yeniden gelecek.' };
  } else if (relearning) {
    // ---- Yanlıştan sonra doğru: kısa ilk yoklama ----
    const p = fs ? planlaFsrs(cur, now) : planla(cur, Math.max(SRS_S_RELEARN, cur.stab || 0), now);
    cur.box = p.hazir ? BITTI : 1;
    res = { box: cur.box, kind: 'mezun', gun: p.gun, hazir: p.hazir,
      note: p.hazir ? 'Tekrarında doğru: sınava kadar kalıcı.' : `Tekrarında doğru. ${p.gun} gün sonra bir kez daha sorulacak.` };
  } else if (yoklama) {
    // ---- Aralıklı yoklamada doğru ----
    const taban = Math.max(cur.stab, SRS_ELAPSED_W * gecen);
    const p = fs ? planlaFsrs(cur, now)
      : planla(cur, taban * kolaylik(cur) * (conf === 'sure' ? SRS_SURE_BONUS : 1), now);
    cur.box = p.hazir ? BITTI : Math.min(4, (cur.box || 1) + 1);
    const g = Math.round(gecen);
    res = { box: cur.box, kind: 'hatirladi', gun: p.gun, hazir: p.hazir, gecen: g,
      note: p.hazir ? `${g} gün sonra da hatırladın: sınava kadar kalıcı.` : `${g} gün sonra da hatırladın. Sıradaki: ${p.gun} gün sonra.` };
  } else {
    // ---- İlk görüşte doğru ----
    const p = fs ? planlaFsrs(cur, now) : planla(cur, conf === 'sure' ? SRS_S_SURE : SRS_S_GOOD, now);
    cur.box = p.hazir ? BITTI : 1;
    res = { box: cur.box, kind: 'ilk', gun: p.gun, hazir: p.hazir,
      note: p.hazir ? 'Doğru: sınava kadar kalıcı.' : `Doğru. ${p.gun} gün sonra bir kez yoklanacak.` };
  }

  S.srs[qId] = cur;
  return res;
}

/**
 * Eski kayıtları v4'e çeker (bkz. toV4). Kuyruğa YENİ soru eklemez; v3'te
 * "bitti" sayılmış doğruları aralıklı yoklamaya alır. İdempotent: her
 * açılışta ve her Drive birleştirmesinden sonra çalışır (eski kodlu bir
 * cihazın birleşmede geri getirdiği kayıtlar da çevrilir).
 * İleri havuz kaydına dokunmaz; onun tarihli eski kaydı öğrenme adımına döner.
 * @returns {number} değişen kayıt sayısı
 */
export function applySrsPolicy() {
  const S = state();
  const n0 = S.answers.length;
  let n = 0;
  for (const [qId, r] of Object.entries(S.srs)) {
    if (!r) continue;
    if (isHmgs(qId)) {
      if (toV4(r, qId)) n++;
      else if (r.stab != null && (r.box || 0) < BITTI && r.dueN == null && !r.dueD && !r.dueAt && !r.hazir) {
        // Yetim kayıt (eski reconcilePastData): tarihi silinmiş, hiç sorulmazdı → vadeye al.
        r.box = 1;
        r.dueD = addDays(r.lastAt ? new Date(r.lastAt) : new Date(), Math.max(1, Math.round(r.stab))).toISOString();
        n++;
      }
      continue;
    }
    if (r.dueAt && r.dueN == null && (r.box || 0) < BITTI) { r.dueN = n0; r.dueAt = null; n++; }
  }
  return n;
}

/** Mantıkla bahisiyle tekrar havuzuna alınır. */
export function reScheduleAsLogic(qId, flag = true) {
  return scheduleAfterAnswer(qId, true, flag, { redo: true });
}


/**
 * Bir soru bu sayıda takıldıysa karma setin tekrar bloğunun ÖNÜNDEN çıkarılır.
 *
 * Neden: kuyruk vade tarihine göre sıralanınca 9 günde 36 → 200+ soruya çıkıyor;
 * bir blok yalnız ~13 soru taşıyor. Üst üste yanlış yapılan soru her gün
 * kuyruğun başında kalıp geri kalanı açlığa mahkûm ediyordu: ölçüm, due bloğunun
 * 9 günde yalnız 36 FARKLI sorudan oluştuğunu ve aynı sorunun 2,9 kez döndüğünü
 * gösterdi (kuyruğa takılı 14 soru). Eşikle: 83 farklı soru, 1,3 kez, takılı 0.
 *
 * Soru HAVUZDAN ÇIKMAZ: karma setin görülmemiş/inceleme kısmında yine gelir ve
 * "Tekrarları çöz" seansında listenin başında durur. Kaybettiği tek şey, her
 * gün ilk 13 slottan birini kalıcı işgal etme ayrıcalığıdır. 9 gün kala bu,
 * tek bir soruyu ezberlemek yerine 100+ kural kalıbı görmek demektir.
 */
export const SRS_LEECH = 3;

/**
 * Vadesi gelenlerden en çok `cap` soru seçer. Sıcak öğrenme adımı (son cevap
 * < 1 gün: aynı akışta dönmesi gereken hata) önce; sonra BAYAT öğrenme adımı ile
 * aralıklı yoklama DÖNÜŞÜMLÜ; ileri havuz en sonda.
 * Neden (18 Ara 2026, gerçek veri): dueQuestions "öğrenme adımı önce" sıralar.
 * 70 günlük aradan sonra Eylül'den kalan 216 bayat öğrenme adımı tekrar payını
 * dolduruyor, 344 yoklama 30+ gün hiç gelmiyordu (sim: 127 günde 702 yoklama /
 * 2641 öğrenme adımı; düzeltmeyle 1188 / 2155).
 */
function dueMix(list, cap) {
  if (cap <= 0) return [];
  const adv = [], hot = [], stale = [], rev = [];
  const now = Date.now();
  for (const d of list) {
    if (tierOf(d.q) === TIER_ADV) adv.push(d);
    else if (d.kind === 'review') rev.push(d);
    else if (d.srs.lastAt && (now - new Date(d.srs.lastAt).getTime()) / DAY_MS < 1) hot.push(d);
    else stale.push(d);
  }
  const out = hot.slice(0, cap);
  for (let i = 0, j = 0, k = 0; out.length < cap && (i < stale.length || j < rev.length); k++) {
    if (j < rev.length && (k % 2 === 0 || i >= stale.length)) out.push(rev[j++]);
    else out.push(stale[i++]);
  }
  return out.concat(adv).slice(0, cap);
}

/**
 * Bugün vadesi gelmiş (veya geçmiş) sorular — TAMAMI, leech filtresi YOK.
 * Filtre karma setin tekrar bloğunda uygulanır (buildKarmaSet); "Tekrarları
 * çöz" seansı bilinçli olarak takıldıklarını da gösterir.
 * Her öğe: { q, srs, kind: 'relearn' (yanlıştan sonra) | 'review' (aralıklı
 * yoklama), R (şimdiki hatırlama tahmini; öğrenme adımında 0) }.
 */
export function dueQuestions(now = new Date()) {
  const S = state();
  const carpan = srsKalibrasyon(S).carpan;
  const out = [];
  for (const [qId, r] of Object.entries(S.srs)) {
    if (!isDue(r, now)) continue;
    const q = questionById.get(qId);
    if (!q) continue;
    const kind = (r.dueN != null || (!r.dueD && (r.box || 0) === 0)) ? 'relearn' : 'review';
    const gecen = r.lastAt ? (now - new Date(r.lastAt)) / DAY_MS : 0;
    out.push({ q, srs: r, kind, R: kind === 'review' ? retrievability((r.stab || SRS_S_GOOD) * carpan, gecen) : 0 });
  }
  /* SIRALAMA (v4)
     1. Öğrenme adımı (yanlıştan sonra), katman sırasıyla: çıkmış → YETKİ
        denemesi → AI benzeri. Sıcak hata önce: aynı akışta dönmesi gerekiyor.
     2. Aralıklı yoklama, katman sırasıyla; katman içinde EN DÜŞÜK hatırlama
        önce (MEMORIZE, PNAS 2019: tekrar yoğunluğu unutma olasılığıyla
        orantılı olmalı). Geciken yığında en çok unutulmuş olan öne geçer.
     3. İleri havuz (T4) en sonda: "gelebilir ama illa gelmesi gerekmiyor".
     Öğrenme adımında eşit vadede daha çok takılmış soru önce. */
  const vade = (x, y) => {
    const xn = x.dueN != null, yn = y.dueN != null;
    if (xn && yn) return x.dueN - y.dueN;
    if (!xn && !yn) return new Date(x.dueAt || 0) - new Date(y.dueAt || 0);
    return xn ? 1 : -1;                                   // eski tarihli kayıt önce
  };
  const sinif = d => { const t = tierOf(d.q); return t === TIER_ADV ? 9 : (d.kind === 'relearn' ? t : 4 + t / 10); };
  out.sort((a, b) => sinif(a) - sinif(b)
    || (a.kind === 'relearn' ? vade(a.srs, b.srs) || ((b.srs.lapses || 0) - (a.srs.lapses || 0)) : a.R - b.R));
  return out;
}

/**
 * Önümüzdeki günlerin yoklama yükü (bugünden sonra, vadesi henüz gelmemiş).
 * Koç günlük hedefe bunu da katar: aralıklı tekrar sürekli bir akıştır.
 * @returns {{gun:number, n:number}} gun gün içinde vadesi gelecek yoklama sayısı
 */
export function srsForecast(gun = 14, now = new Date()) {
  const ufuk = now.getTime() + gun * DAY_MS;
  let n = 0;
  for (const [qId, r] of Object.entries(state().srs)) {
    if (!r || !r.dueD || (r.box || 0) >= BITTI || r.dueN != null) continue;
    const t = new Date(r.dueD).getTime();
    if (t > now.getTime() && t <= ufuk && isHmgs(qId)) n++;
  }
  return { gun, n };
}

/** Tekrar kuyruğuna takılıp öne çıkma ayrıcalığını yitiren sorular. */
export function leechQuestions() {
  const S = state();
  return Object.entries(S.srs)
    .filter(([, r]) => (r.lapses || 0) >= SRS_LEECH)
    .map(([qId, r]) => ({ q: questionById.get(qId), srs: r }))
    .filter(d => d.q)
    .sort((a, b) => b.srs.lapses - a.srs.lapses);
}

/** Hiç görülmemiş sorular (bir derste veya genelde). */
export function unseenQuestions(subjectId = null) {
  const S = state();
  const seen = new Set(S.answers.map(a => a.qId));
  const pool = subjectId ? questionsOf(subjectId) : [...questionById.values()];
  return pool.filter(q => !seen.has(q.id));
}

export function srsSummary() {
  const S = state();
  const rows = Object.values(S.srs).filter(Boolean);
  const due = dueQuestions();
  return {
    tracked: rows.length,
    due: due.length,
    dueRelearn: due.filter(d => d.kind === 'relearn').length,
    dueReview: due.filter(d => d.kind === 'review').length,
    reviewing: rows.filter(r => r.dueD && (r.box || 0) < BITTI && r.dueN == null).length,
    ready: rows.filter(r => r.hazir).length,
    graduated: rows.filter(r => (r.box || 0) >= BITTI).length,
    struggling: rows.filter(r => (r.lapses || 0) >= 2 && (r.box || 0) < 2).length,
    kalibrasyon: srsKalibrasyon(S)
  };
}

// MASTERY — OTOMATİKLEŞME SKORU
function median(nums) {
  if (!nums.length) return 0;
  const a = nums.slice().sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/**
 * Bir cevap kümesinden mastery hesapla.
 * Aynı soru birden fazla çözüldüyse SON denemeler esas alınır
 * (ilk hatayı sonsuza kadar cezalandırmak öğrenmeyi görmezden gelmek olur).
 */
function computeMastery(rows) {
  if (!rows.length) return { state: 'none', score: 0, acc: 0, medianSec: 0, n: 0 };

  const lastByQ = new Map();
  rows.forEach(r => lastByQ.set(r.qId, r)); // günlük kronolojik → son kazanır
  const last = [...lastByQ.values()];

  // Mantıkla/cevaptan önce ipucu istenerek çözülen satır bağımsız bir "çözüm"
  // değildir — SRS'te kutuyu ilerletmiyor (scheduleAfterAnswer, logicGuess),
  // burada da doğruluk/hız ortalamasına girmez: yardım alınan yavaş bir satırı
  // "otomatikleşme düştü" gibi okumak okuma süresini hız sanmak olur. Konu
  // tamamen mantıkla geçildiyse "veri yok" deme, eldeki (kirli) veriyle ölç.
  const clean = last.filter(r => !r.logicGuess);
  const base = clean.length ? clean : last;

  const acc = base.filter(r => r.ok).length / base.length;
  const medSec = median(base.map(r => r.ms / 1000).filter(s => s > 1 && s < 900));
  const speed = medSec > 0 ? Math.min(1, TARGET_SEC / medSec) : 0;
  const score = acc * speed;

  let st;
  if (base.length < 5) st = 'thin';                              // yeterli veri yok
  else if (acc >= 0.85 && medSec <= TARGET_SEC) st = 'auto';     // 🟢 otomatik
  else if (acc >= 0.70) st = 'aware';                            // 🟡 bilinçli
  else st = 'effort';                                            // 🔴 eforlu

  return { state: st, score, acc, medianSec: medSec, n: base.length };
}

export function subjectMastery(subjectId) {
  return computeMastery(state().answers.filter(a => a.subjectId === subjectId));
}

export function topicMastery(topicId) {
  return computeMastery(state().answers.filter(a => a.topicId === topicId));
}

export function allSubjectMastery() {
  return SUBJECTS.map(s => ({ ...s, mastery: subjectMastery(s.id), pool: questionsOf(s.id).length }));
}

export const MASTERY_LABEL = {
  none:   { txt: 'Hiç çözülmedi', dot: 'grey',  chip: '' },
  thin:   { txt: 'Veri az',       dot: 'grey',  chip: '' },
  effort: { txt: 'Eforlu',        dot: 'red',   chip: 'red' },
  aware:  { txt: 'Bilinçli',      dot: 'amber', chip: 'amber' },
  auto:   { txt: 'Otomatik',      dot: 'green', chip: 'green' }
};

/** Kanayan alt konular: en çok hata yapılan topicId'ler. */
export function bleedingTopics(limit = 6) {
  const S = state();
  const agg = new Map();
  S.answers.forEach(a => {
    if (!a.topicId) return;
    const r = agg.get(a.topicId) || { topicId: a.topicId, n: 0, wrong: 0 };
    r.n++; if (!a.ok) r.wrong++;
    agg.set(a.topicId, r);
  });
  return [...agg.values()]
    .filter(r => r.n >= 2 && r.wrong > 0)
    .map(r => ({ ...r, rate: r.wrong / r.n, topic: topicById.get(r.topicId) }))
    .filter(r => r.topic)
    .sort((a, b) => (b.rate - a.rate) || (b.wrong - a.wrong))
    .slice(0, limit);
}

/**
 * Kanayan ETİKETLER — kişiselleştirilmiş zorluk sinyali.
 * Statik `difficulty` alanı yazarın öznel görüşüdür ve havuzun %67'sinde
 * boş; onun yerine SRS/telemetriden TÜRETİLEN, kullanıcıya özel bir sinyal:
 * "bu etiketli sorularda gerçekten sen zorlanıyorsun" (bkz. STUDIO_YAPILACAKLAR §P0).
 * Etiketler questions.js'teki `tags` alanından gelir (soru başına 1-2 etiket:
 * mevzuat maddesi + konu kavramı). Cevap kaydı etiket taşımaz — soruyla o an
 * birleştirilir, böylece etiketler sonradan zenginleştirilse geçmiş veri de
 * otomatik güncel kalır.
 */
export function bleedingTags(limit = 8) {
  const S = state();
  const agg = new Map();
  S.answers.forEach(a => {
    const q = questionById.get(a.qId);
    const tags = q && Array.isArray(q.tags) ? q.tags : [];
    tags.forEach(tag => {
      const r = agg.get(tag) || { tag, n: 0, wrong: 0, lastAt: a.at };
      r.n++; if (!a.ok) r.wrong++;
      if (a.at > r.lastAt) r.lastAt = a.at;
      agg.set(tag, r);
    });
  });
  return [...agg.values()]
    .filter(r => r.n >= 2 && r.wrong > 0)
    .map(r => ({ ...r, rate: r.wrong / r.n }))
    .sort((a, b) => (b.rate - a.rate) || (b.wrong - a.wrong))
    .slice(0, limit);
}

/* ==========================================================================
   2b. SINAV TEŞHİSİ — gerçek deneme sonucundan okur
   İlke: localStorage'daki ham veriye (answers[] + exams[]) ek ölçüm toplamadan
   bakar. Çıktı net cinsindendir ("31 net açık", "HMK 6 net sızdırıyor") —
   "dikkat et" değil. Bu, koçun ve Bugün/İlerleme ekranlarının tek doğruluk
   kaynağıdır; bayat /api/profil'e bağlı değildir.
   ========================================================================== */

// Teşhis en taze ölçümü kullanır: mini deneme de olur, baraj kendi ölçeğinde (30 soruda 21).
// Tempo ve "bugün deneme var mı" kararı ise yalnız tam denemeye bakar (lastExam).
export function examGap() {
  const ex = lastAnyExam();
  if (!ex) return null;
  const total = ex.total || 120;
  const passMark = Math.ceil(total * 0.7);
  const correct = ex.correct ?? ex.net ?? 0;
  const net = ex.net ?? correct;
  const gap = Math.max(0, passMark - net);
  const durationSec = (ex.durationMs || 0) / 1000;
  const pace = ex.total ? Math.round(durationSec / ex.total) : 0;
  return { net, correct, total, passMark, gap, pace, at: ex.at, pass: !!ex.pass, mini: !!ex.mini };
}

/**
 * Son denemedeki en çok net sızdıran dersler.
 * Sızıntı = examQ × (1 − isabet): sınavda o dersten beklenen net kaybı.
 * Sıralama sabit değil, her çağrıda gerçek veriden hesaplanır.
 */
export function worstExamSubjects(limit = 5) {
  const ex = lastAnyExam();
  if (!ex || !ex.bySubject) return [];
  const rows = [];
  for (const s of SUBJECTS) {
    const b = ex.bySubject[s.id];
    if (!b || !b.total) continue;
    const acc = b.correct / b.total;
    const leak = s.examQ * (1 - acc);
    rows.push({
      id: s.id, name: s.name, examQ: s.examQ,
      total: b.total, correct: b.correct, blank: b.blank || 0,
      acc, leak
    });
  }
  return rows.sort((a, b) => b.leak - a.leak).slice(0, limit);
}

export function answerQualitySignals() {
  const S = state();
  const rows = S.answers || [];
  if (!rows.length) {
    return { n: 0, fastWrongN: 0, fastWrongRate: 0, slowWrongN: 0, repeatWrongN: 0, fastCorrectN: 0 };
  }
  const fastCut = TARGET_SEC * 0.6;      // 45 sn
  const slowCut = TARGET_SEC * 1.5;      // 112 sn
  const fastWrong = rows.filter(a => !a.ok && (a.ms / 1000) < fastCut);
  const slowWrong = rows.filter(a => !a.ok && (a.ms / 1000) > slowCut);
  const repeatWrong = rows.filter(a => !a.ok && (a.attempt || 1) >= 2);
  const fastCorrect = rows.filter(a => a.ok && (a.ms / 1000) < fastCut);
  return {
    n: rows.length,
    fastWrongN: fastWrong.length,
    fastWrongRate: fastWrong.length / rows.length,
    slowWrongN: slowWrong.length,
    repeatWrongN: repeatWrong.length,
    fastCorrectN: fastCorrect.length
  };
}

/* ==========================================================================
   3. COACH — "ŞİMDİ NE YAPMALI"
   Tek karar döndürür. Kullanıcının seçim yapmasına gerek kalmaz.
   Öncelik sırası bilişsel gerekçeyle sabittir:
     1. Vadesi gelen tekrarlar  (geri getirme aralığı kaçarsa unutma başlar)
     2. Baz ölçüm yoksa deneme  (nerede olduğunu bilmeden strateji kurulamaz)
     3. En zayıf ağırlıklı ders  (sınav puanına en çok etki eden açık)
     4. Hiç dokunulmamış içerik  (kapsama boşluğu)
     5. Bakım dozu              (her şey yeşilse hızı koru)
   ========================================================================== */

/**
 * Bugün Stüdyo'da çözülmesi gereken soru sayısı.
 *
 * TEK KAYNAK İLKESİ: koç bugün için ödev atadıysa (odevler.js → setDailyPlan)
 * hedef o planın Stüdyo'da çözülecek soru toplamıdır. Koçun taahhüdü
 * (günde 200 soru) ekranda bir hedef gibi gösterilemez: o taahhüdün bir kısmı
 * fiziki kitapta kağıda çözülüyor ve Stüdyo o kısmı göremiyor. Plan yoksa
 * Stüdyo kendi ölçekli tabanına düşer — uydurma bir sayı gösterilmez.
 *
 * @returns {{value:number, source:'plan'|'base', plan:object|null}}
 */
export function dailyTargetInfo() {
  const S = state();
  const plan = S.plan && S.plan.date === todayKey() && S.plan.questions > 0 ? S.plan : null;
  if (plan) return { value: plan.questions, source: 'plan', plan };

  const d = daysLeft();
  const base = S.settings.dailyTarget || 40;
  if (d <= 7) return { value: Math.round(base * 1.5), source: 'base', plan: null };
  if (d <= 21) return { value: Math.round(base * 1.25), source: 'base', plan: null };
  return { value: base, source: 'base', plan: null };
}

export function dailyTarget() {
  return dailyTargetInfo().value;
}

export function todayProgress() {
  const rows = answersToday();
  const info = dailyTargetInfo();
  const target = info.value;
  return {
    solved: rows.length,
    correct: rows.filter(r => r.ok).length,
    target,
    targetSource: info.source,
    plan: info.plan,
    pct: Math.min(100, Math.round((rows.length / target) * 100))
  };
}

function daysSince(iso) {
  if (!iso) return Infinity;
  return (Date.now() - new Date(iso).getTime()) / 86400000;
}

/**
 * @returns {{kind:string, title:string, why:string, cta:string, action:object, alts:Array}}
 */
export function nextAction() {
  const d = daysLeft();
  const due = dueQuestions();
  const gaps = karmaGaps();

  // --- 1. Baz ölçüm: deneme yoksa her şeyden önce gelir ---
  const last = lastExam();
  const examAge = daysSince(last?.at);
  const enoughPool = [...questionById.values()].length >= 100;
  if (enoughPool && (!last || (examAge > 7 && d > 3))) {
    return {
      kind: 'exam',
      title: last ? 'Yeni bir deneme zamanı' : 'Önce bir deneme çöz',
      why: last
        ? `Son denemenden ${Math.round(examAge)} gün geçti. Netin ölçülmediği sürece bütün tahminler ölçülmemiş bir sabite dayanıyor.`
        : 'Henüz hiç denemen yok. Net tahminlerinin tamamı varsayım; bir deneme girdiğin an hepsi yeniden hesaplanır. 120 soru, tek oturum, boş bırakmadan.',
      cta: '120 soruluk denemeyi başlat',
      action: { view: 'exam', mode: 'start' },
      alts: buildAlts(['karma', 'review'])
    };
  }

  // --- 2. Karma set: varsayılan çalışma biçimi ---
  // Ders bazlı mod artık öneri sırasında yok. Sınav karışık soruyor; ayırt etme
  // işi yalnız harmanlanmış sette çalışılıyor. Vadesi gelen tekrarlar da bu
  // setin içine giriyor, ayrı mod açmaya gerek kalmıyor.
  const count = d <= 7 ? 30 : 20;
  const w = karmaWeights().filter(r => r.weight > 0).sort((a, b) => b.weight - a.weight);
  const lead = w[0];
  const fresh = w.filter(r => r.fresh).length;

  // Deneme ölçümü varsa ve baraj altındaysa, neden metni net açığıyla açılır.
  // Kural: sayı net cinsindendir; koç "31 net açık" der, "dikkat et" demez.
  const gapInfo = examGap();
  const worst = gapInfo && gapInfo.gap > 0 ? worstExamSubjects(2) : [];
  const gapLead = gapInfo && gapInfo.gap > 0
    ? `Son ${gapInfo.mini ? 'mini deneme' : 'deneme'} netin ${gapInfo.net} (${gapInfo.passMark} barajı için ${gapInfo.gap} net açık)`
      + (worst.length
        ? `; en çok ${worst[0].name} sızdırıyor (sınavda ${worst[0].examQ} soru, isabet %${Math.round(worst[0].acc * 100)})`
        : '')
      + '. '
    : '';

  let why;
  if (due.length >= 5 && fresh > 0) {
    why = gapLead + `Set ${Math.min(due.length, Math.floor(count * KARMA_DUE_SHARE))} tekrar sorusuyla açılıyor, kalanı yeni malzeme. Hiç açmadığın ${fresh} ders var; bunlar ilk temasta blok hâlinde geliyor, tanıdıktan sonra harmana karışıyor.`;
  } else if (fresh > 0) {
    why = gapLead + `Hiç açmadığın ${fresh} ders var ve sınavın yarısından fazlası oralarda. Set ağırlığı ölçülmüş sınav dağılımından geliyor; en çok pay ${lead ? lead.name : 'ilgili ders'} tarafında.`;
  } else {
    why = gapLead + `Karışık set. Ders adı cevabı verene kadar gizli; sınavda da yazmıyor, hangi kuralın uygulanacağını kendin seçeceksin.`;
  }

  // action şekli testlerle kilitli (kind:'karma', action.mode:'karma', action.count)
  // — DEĞİŞTİRME. Sonsuz akışa geçiş main.js#runAction'da yapılıyor: aynı
  // buildKarmaSet çıktısını akim.js'in kapanışsız kuyruğuna besliyor. Burada
  // yalnız kullanıcının gördüğü metin sabit sayı değil "akış" çerçevesinde
  // (18 Eylül 2026, kullanıcı talimatı: stüdyo kullanıcıyı flow'a atmalı).
  return {
    kind: 'karma',
    title: 'Akışa gir',
    why,
    cta: 'Akışı başlat',
    action: { view: 'practice', mode: 'karma', count },
    alts: buildAlts(['exam', 'review']).concat(
      gaps.length ? [{ label: `Kâğıtta kalan ${gaps.length} ders`, action: { view: 'progress' } }] : []
    )
  };
}

function buildAlts(kinds) {
  const map = {
    karma:  { label: 'Karma set',      action: { view: 'practice', mode: 'karma', count: 20 } },
    review: { label: 'Tekrarları çöz', action: { view: 'practice', mode: 'review', count: 20 } },
    exam:   { label: 'Deneme sınavı',  action: { view: 'exam', mode: 'start' } },
    new:    { label: 'Yeni sorular',   action: { view: 'practice', mode: 'unseen', count: 15 } }
  };
  return kinds.map(k => map[k]).filter(Boolean);
}

/* ==========================================================================
   4. KARMA SET — sınavın kendi biçimi
   ----------------------------------------------------------------------
   Neden ders bazlı değil: sınav 120 soruyu karışık soruyor. Ders ders
   çalışıldığında hangi kuralın uygulanacağı sorunun ÜSTÜNDE yazılı olur;
   sınavda yazmaz. Ayırt etme işi ancak harmanlanmış sette çalışılır
   (Brunmair & Richter 2019 meta-analizi, 59 çalışma: kural uygulamada
   g = 0,34 — mütevazı ama gerçek; düz metin ezberinde yok).
   AMA harmanlama edinimin YERİNE geçmez: hiç görülmemiş bir derste tek tek
   dağıtılmış sorular tahmine döner. Bu yüzden ilk temas blok hâlinde verilir
   (KARMA_ACQ_BLOCK), ders tanındıktan sonra harmana karışır.

   Bir set üç parçadan kurulur:
     1. Vadesi gelen tekrarlar (en çok %30) — ayrı "tekrar seansı" yok,
        yanlışlar setin içinde geri gelir. Mod değiştirmek gerekmez.
     2. Ölçülmüş sınav ağırlığına göre dağıtılmış yeni sorular.
     3. Sırası: aynı ders yan yana gelmez (edinim bloğu hariç).

   Ders payı = examQ × (0,6 × kapsam açığı + 0,4 × isabet açığı)
     kapsam açığı : o dersten kaç soru görüldü / görülmesi gereken
     isabet açığı : ölçülen isabet düştükçe pay büyür, hiç veri yoksa tam pay
   Bilinmeyen ders en yüksek önceliği alır; bu bir karar değil, dünkü
   aritmetiğin sonucu: hiç açılmamış dersler sınavın 64 sorusu.
   ========================================================================== */

/**
 * Tekrar payı bekleyen HMGS YANLIŞLARINA göre büyür (19 Eylül 2026).
 * geliş hızından yavaş dönüyordu: simülasyonda (günde 100 soru, ilk
 * denemede %55 isabet) 8 günde 165 HMGS yanlışı sıra bekliyordu — "yanlışsa
 * gelsin" sözü tutulmuyordu. Pay yalnız HMGS yanlışı birikince açılır; nokta
 * kontrolü (spot, v3.2) ve ileri havuz tekrarı payı büyütmez — ikisi de düşük
 * hacimli, düşük öncelikli, "gerçek backlog" değil. Tavan %45: yarısından
 * fazlası tekrar olursa "önce bütün HMGS soruları" hedefi (kapsam) kayar.
 */
export const KARMA_DUE_SHARE = 0.30;
export const KARMA_DUE_SHARE_MAX = 0.45;
export const KARMA_DUE_BACKLOG_FULL = 120;
/* 23 Eylül 2026 (kullanıcı talimatı): görülmemiş gerçek sınav sorusu bitince yeni
   malzeme artık denemeden/AI'dan gelir; o noktada çıkmış yanlışlarını geri
   getirmek daha değerli, tekrar payı bir basamak yükselir. Yığılma olmasın
   diye tavan yine yarının altında. KARAR, ölçüm değil. */
export const KARMA_DUE_SHARE_T1BITTI = 0.40;
export const KARMA_DUE_SHARE_T1BITTI_MAX = 0.50;
function dueShare(dueList, t1Bitti = false) {
  // v4: aralıklı yoklama yarım ağırlıkla sayılır. Yığın (özellikle v3'ten
  // devralınan eski doğrular) payı tavana iter ama yeni malzemeyi kesmez:
  // tavan hâlâ yarının altında.
  const bekleyen = dueList.reduce((n, d) => n + (tierOf(d.q) === TIER_ADV ? 0 : (d.kind === 'review' ? 0.5 : 1)), 0);
  const t = Math.min(1, bekleyen / KARMA_DUE_BACKLOG_FULL);
  const lo = t1Bitti ? KARMA_DUE_SHARE_T1BITTI : KARMA_DUE_SHARE;
  const hi = t1Bitti ? KARMA_DUE_SHARE_T1BITTI_MAX : KARMA_DUE_SHARE_MAX;
  return lo + (hi - lo) * t;
}
function gorulmemisCikmisVar() {
  const seen = new Set(state().answers.map(a => a.qId));
  for (const q of questionById.values()) if (tierOf(q) === TIER_REAL && !seen.has(q.id)) return true;
  return false;
}
/**
 * Hiç açılmamış derste ilk temas kaç soruluk blok hâlinde verilir.
 * KARMA_ACQ_THRESHOLD'a EŞİT olmalı (18 Eylül 2026, ölçüldü): 4 iken bir blok
 * seen'i 4'e taşıyordu ama "fresh" sınırı 5'ti — blok dersi mezun ETMİYORDU,
 * bir sonraki dolumda (akim.js refill, ~her 8-9 soruda bir) aynı ders yine
 * "taze" sayılıp İKİNCİ bir blok alıyordu. 220 sorulu sıfırdan-başlangıç
 * simülasyonunda (studio/test/_akim_sim.mjs) 10 ders 2-3 kez bloklandı.
 * Blok = eşik olunca bir blok dersi tam mezun ediyor, ikinci blok gelmiyor.
 */
export const KARMA_ACQ_BLOCK = 5;
/** Bu sayıdan az soru çözülmüş ders "henüz edinilmemiş" sayılır. */
export const KARMA_ACQ_THRESHOLD = 5;
/** Sınavdaki her soru için hedeflenen kapsam (kaç soru görülmeli). */
export const KARMA_COVER_PER_EXAMQ = 4;
/** Ders payında kapsam açığının payı; kalanı isabet açığının. KARAR, ölçüm değil. */
export const KARMA_COVER_W = 0.6;
/** Havuz, sınav payının bu katını taşıyamıyorsa ders karma sette kısılır. */
export const KARMA_SERVE_PER_EXAMQ = 8;
/** Bir sette en fazla kaç derse edinim bloğu verilir. */
export const KARMA_MAX_BLOCKS = 2;
/**
 * KATMAN POLİTİKASI — sabit oran YOK, tam sıra var (kullanıcı kararı, 18 Eyl 2026;
 * 23 Eylül 2026'da deneme seti kendi katmanına ayrılıp dörde çıkarıldı).
 *
 *   TIER_PRIORITY = [1, 2, 3, 4]  →  gerçek HMGS → HMGS denemesi →
 *                                    HMGS benzeri (AI) → ileri havuz SONRA.
 *
 * Sıra candidatesOf içinde uygulanır:
 *   görülmemiş T1 → görülmemiş T2 → görülmemiş T3 → takılınan T1/T2/T3 → T4
 * (T3 = HMGS benzeri kendi İÇİNDE de sıralı: bkz. aiModelRank, candidatesOf.)
 *
 * Neden sabit oran yok: bir tur "%45 T1 / %25 T2 / %30 T3" kotası denendi.
 * Ölçüm, bu kotanın gereksiz olduğunu gösterdi — 650 HMGS sorusu (o zamanki
 * T1 460 + T2 190) 9 gün × 45 = 405 soruyu ZATEN karşılıyor. Kota hâkimliğe
 * erkenden yer açıp sınavın kendi düzeyinden çalıyordu.
 *
 * İleri havuz havuzu (2.707) kaybolmaz: yalnız dersin HMGS havuzu tükendiğinde
 * (vergi_usul gibi ince derslerde) devreye girer ve havuzdan hiç çıkmaz.
 */
export const TIER_PRIORITY = [1, 2, 3, 4];
/**
 * SET İÇİ KATMAN PAYI ('all' / Tüm Havuz Karma kapsamı) — T1 > T2 > T3 > T4.
 *
 *   T1 arşiv   %55  — sınavın kendi dili, biçimi ve düzeyi
 *   T2 HMGS denemesi %20  — blueprint'e sadık, HMGS'ye özel yazılmış
 *                                  profesyonel malzeme, AI-benzeriden önde
 *   T3 HMGS benzeri (AI)    %15  — aynı biçimle üretilmiş, üçüncü sırada
 *   T4 ileri havuz     %10  — BAŞKA bir sınav; derinlik antrenmanı,
 *                                  sınavın kendi düzeyinin üstünde
 *
 * 23 Eylül 2026'da eski {1:0.70, 2:0.20(AI+YETKİ birlikte), 3:0.10} ikiye
 * bölündü (kullanıcı kararı): eski T1+T2 payı (%90) T1/T2/T3'e 55/20/15
 * olarak dağıtıldı, T4(ileri havuz) payı %10'da SABİT kaldı. KARAR, ölçülmedi —
 * ölçülürse burası güncellenmeli (bkz. DERS PAYI v4'ün yöntemi).
 *
 * Paylar `secByTier` ile SET GENELİNDE tutulur (küresel açık giderme):
 * her dersin kotası, hedef orana göre en geride kalmış katmandan doldurulur.
 * Sabit oran gibi görünür ama ders havuzu yetmediğinde kendiliğinden kayar —
 * örn. `vergi_usul`ün HMGS havuzu az olduğu için orada T4 devreye girer.
 */
export const KARMA_TIER_MIX = { 1: 0.55, 2: 0.20, 3: 0.15, 4: 0.10 };
/**
 * ÇEKİRDEK (scope 'core') KATMAN PAYI — 19 Eylül 2026, kullanıcı talimatı.
 *
 * Kullanıcı: "bana HMGS sorularının hepsinin gelmiş olması lazım, HMGS benzeri
 * soruların da gözükmesi lazım." Sınava az gün kala HMGS havuzunun tamamı
 * görülemiyorken setin bir kısmını ileri havuza ayırmak bu hedeften
 * doğrudan çalıyordu. Çekirdek akışta T4 (ileri havuz) artık PAY ALMAZ; yalnız
 * bir dersin HMGS adayları (T1+T2+T3) tükendiğinde yedek olarak girer
 * (secByTier). Aynı gün ikinci talimat: katmanlar oranla karışmaz, SIRAYLA
 * gelir (bkz. secByTier aşamaları). 23 Eylül 2026: T2 (deneme seti) kendi
 * aşamasına ayrıldı, T3 (AI-benzeri) de kendi aşamasına — üçü de tek tek,
 * hâlâ hiçbiri oranla karışmıyor.
 * 'all' kapsamı (Tüm Havuz Karma) bilinçli seçimdir, orada KARMA_TIER_MIX kalır.
 */
export const KARMA_TIER_MIX_CORE = { 1: 1, 2: 0, 3: 0, 4: 0 };   // aşamalar tek katmanlı; oran fiilen kullanılmıyor

/** Ders bazında ham cevap sayacı: { seen, correct }. */
/**
 * Dersin henüz görülmemiş HMGS (T1+T2, çekirdek) soru sayısı. Ders payının
 * "taşıma" tarafı: HMGS'si bitmiş ders pay alırsa o pay tekrar ve ileri havuzla
 * doluyor, oysa başka derslerde görülmemiş HMGS sorusu bekliyor.
 */
function unseenHmgsBySubject() {
  const seen = new Set(state().answers.map(a => a.qId));
  const m = new Map();
  for (const q of questionById.values()) {
    if (tierOf(q) === TIER_ADV || seen.has(q.id) || !String(q.examTarget || '').startsWith('hmgs')) continue;
    m.set(q.subjectId, (m.get(q.subjectId) || 0) + 1);
  }
  return m;
}
/** HMGS'si tükenmiş dersin payı bu kata iner (sıfır değil: tekrarı ve yedeği yine gelir). KARAR. */
export const KARMA_EXHAUSTED_W = 0.25;

/* --------------------------------------------------------------------------
   DERS PAYI v4 — BEKLENEN NET DAĞITIMI (20 Eylül 2026, araştırmayla)
   ----------------------------------------------------------------------
   Kullanıcı: "derslerin geliş sırası içine siniyor mu, araştır ve en iyi hale
   getir." ÖLÇÜM (7 gün × 60 soru simülasyonu, gerçek bankayla) üç hata buldu:
   (1) Sınavda 3 soru eden Genel Kamu 420 soruda SIFIR kez geldi, oysa
       havuzunda 14 gerçek HMGS sorusu duruyordu. Vergi Usul 1, THT 5 kez.
   (2) Akışın %40'ı yanlış sonrası pekiştirmeydi ve pekiştirme ders payına
       TABİ DEĞİLDİ; yani ders dengesi akışın ancak %60'ını yönetiyordu.
   (3) Bir ders 142 soru boyunca hiç gelmeyebiliyordu (Anayasa, sınavda 6 soru).

   KÖK SEBEP: eski ağırlık `accGap = max(0,12, 1 − isabet)` idi, yani isabet
   DÜŞTÜKÇE pay BÜYÜYORDU ve tavanı yoktu. Dört ayrı literatür kolu bunun
   ters olduğunu söylüyor:
     · Wilson, Shenhav, Straccia, Cohen 2019 (Nature Communications, "85%
       kuralı"): öğrenme en hızlı ~%85 isabette; isabet çok düşükken öğrenme
       sinyali güvenilmez olur ve öğrenme YAVAŞLAR.
     · Metcalfe & Kornell 2005 (Region of Proximal Learning): sınırlı zamanda
       en zor maddeler kötü yatırımdır; "neredeyse biliniyor" olana gidilir.
     · Nelson & Leonesio (labor-in-vain etkisi): en zor maddeye ayrılan fazladan
       süre ölçülebilir kazanç üretmiyor.
     · "Optimal practice allocation under learning saturation" (arXiv
       2609.05501): puan TOPLAMSAL olduğunda (HMGS neti tam olarak budur) ve
       öğrenme eğrileri içbükeyse optimum DAĞITILMIŞ olur, uzmanlaşma değil.

   YENİ ÖLÇÜ — "riskteki net ÷ o neti almak için gereken iş":

       riskteki net = sınavdaki soru sayısı × (tavan − tahmini isabet)
       doygunluk    = kalan iş / (kalan iş + harcanan iş)    [kalan iş = görülmemiş T1+T2]
       ağırlık      = riskteki net × doygunluk × boşuna-emek damperi × avail

   Bu tek kesir dört işi birden yapıyor: sınav ağırlığını taşıyor (blueprint),
   öğrenilecek şey kalmayan dersi söndürüyor, çok çalışılmış dersin payını
   kendiliğinden düşürüyor (azalan getiri / power law of practice) ve KAPALI
   küçük dersleri öne çıkarıyor (14 soruluk Genel Kamu'yu bitirmek, 452 soruluk
   Borçlar'da 14 soru daha çözmekten çok daha fazla net getirir).

   MALİYETİN BİRİMİ ÖNEMLİ (kullanıcı düzeltmesi, aynı gün): "çekirdek havuz"
   diye `examTarget` etiketine bakmak YANLIŞTI — o etiket 2.755 soru gösteriyor
   ama 2.105'i ileri havuzdan, yalnız "HMGS seviyesine uygun" diye
   işaretlenmiş. Kapatılabilir gerçek malzeme T1 (460 arşiv) + T2 (190
   HMGS benzeri) = 650 sorudur ve maliyet artık ondan türer. Bu düzeltmenin
   sonucu stratejik: 650 soru 7 günde BİTİRİLEBİLİR bir sayıdır, yani bu bir
   "kıt dikkati bölüştürme" değil "kapalı bir seti bitirme" problemidir.
   -------------------------------------------------------------------------- */

/** Gerçekçi isabet tavanı: bunun üstü için çalışmak kazanç üretmiyor (Wilson 2019). */
export const KARMA_ACC_CEIL = 0.85;
/** Tavana varmış dersin bakım dozu; ağırlık hiç sıfırlanmaz. KARAR. */
export const KARMA_ACC_FLOOR = 0.05;
/** Hiç çözülmemiş ders bu isabette varsayılır (şans %20 ile tavan arası) ve bu güçle. */
export const KARMA_PRIOR_ACC = 0.35;
export const KARMA_PRIOR_N = 6;
export const KARMA_WORK_FLOOR = 8;
/**
 * BOŞUNA EMEK DAMPERİ. Bu isabetin ALTINDA ve bu kadar soru ÇÖZÜLMÜŞKEN pay
 * kısılır: soru çözmek o derste artık işe yaramıyor demektir, gereken şey
 * kuralı okumaktır (uygulama bunu geri bildirim kartı ve Gemini köprüsüyle
 * zaten sunuyor). Kısma KASITLI OLARAK hafif: yanlış + açıklama hâlâ öğretir
 * (Rowland 2014, geri bildirimli test etkisi g = 0,73), bu yüzden ders
 * sıfırlanmaz, yalnız kendi kendini büyüten döngü kırılır.
 */
export const KARMA_VAIN_ACC = 0.35;
export const KARMA_VAIN_N = 25;
export const KARMA_VAIN_DAMP = 0.75;
/**
 * AÇLIK SINIRI — ortalama bir ders (sınavda 6 soru) bu kadar cevaptan fazla
 * kaybolamaz. Sınır SABİT DEĞİL, sınav ağırlığıyla ters orantılı ölçeklenir
 * (bkz. aclikSiniri): sınavda 15 soru eden Medeni 18 soruda bir dönmeli,
 * 3 soru eden Genel Kamu 90 soruda bir. Sabit sınır hem büyük derse gevşek
 * hem küçük derse imkânsız geliyordu; ölçümde sınır 45 iken gerçekleşen en
 * uzun boşluk 151 soruydu, yani söz tutulmuyordu.
 */
export const KARMA_STARVE_GAP = 45;
/** Sınırın ölçeklendiği referans ders ağırlığı (120 soru / 20 ders). */
export const KARMA_STARVE_REF_EXAMQ = 6;
/** Bu katın üstünde açlık KRİTİKTİR: slot sınırına bakılmaksızın sete girer. */
export const KARMA_STARVE_CRIT = 2;

/** Bir dersin kaç cevaptır kaybolabileceğinin sınırı (sınav ağırlığıyla ters). */
export function aclikSiniri(examQ) {
  const ham = KARMA_STARVE_GAP * KARMA_STARVE_REF_EXAMQ / Math.max(1, examQ);
  return Math.min(120, Math.max(15, Math.round(ham)));
}
/** Açlık tabanı için ayrılan slot, setin en fazla bu kadarı olur. KARAR. */
export const KARMA_STARVE_SHARE = 0.25;
/** Bu gün sayısının altında "ince havuzu sonraya sakla" koruması kalkar: sonrası yok. */
export const KARMA_ENDGAME_DAYS = 10;

/** Sınav ufku kapandı mı (ince havuz koruması kalkar). */
export function endgame() { return daysLeft() <= KARMA_ENDGAME_DAYS; }

/**
 * Her ders KAÇ CEVAPTIR hiç gelmedi (hiç gelmediyse toplam cevap sayısı).
 * Birimi yine gün değil soru (v3 kararı). Açlık tabanı bunu okur.
 */
export function subjectStarvation() {
  const A = state().answers;
  const son = new Map();
  A.forEach((a, i) => son.set(a.subjectId, i));
  const n = A.length;
  const m = new Map();
  for (const s of SUBJECTS) m.set(s.id, son.has(s.id) ? n - 1 - son.get(s.id) : n);
  return m;
}

function subjectCounts() {
  const S = state();
  const m = new Map();
  for (const a of S.answers) {
    const r = m.get(a.subjectId) || { seen: 0, correct: 0 };
    r.seen++; if (a.ok) r.correct++;
    m.set(a.subjectId, r);
  }
  return m;
}

/**
 * Her ders için karma payı ağırlığı. Havuzu olmayan ders ağırlık almaz
 * (ona kâğıttan çalışılacak — bkz. karmaGaps).
 */
export function karmaWeights() {
  const counts = subjectCounts();
  const unseenHmgs = unseenHmgsBySubject();
  const aclikMap = subjectStarvation();
  return SUBJECTS.map(s => {
    const pool = questionsOf(s.id).length;
    const c = counts.get(s.id) || { seen: 0, correct: 0 };
    const left = unseenHmgs.get(s.id) || 0;          // görülmemiş T1+T2 (gerçek HMGS malzemesi)

    /* 1. RİSKTEKİ NET — sınav blueprint'i × kapatılabilir isabet açığı.
       İsabet Bayes'le yumuşatılır: 3 soruda 1 doğru "%33 isabet" değildir.
       Hiç çözülmemiş ders KARMA_PRIOR_ACC'te varsayılır, yani açığı büyük
       ama sonsuz değil (eski formülde accGap = 1 idi, ölçülmemiş ders
       ölçülmüş her dersten hep öndeydi). */
    const pHat = (c.correct + KARMA_PRIOR_ACC * KARMA_PRIOR_N) / (c.seen + KARMA_PRIOR_N);
    const acik = Math.max(KARMA_ACC_FLOOR, KARMA_ACC_CEIL - pHat);
    const netRiskte = s.examQ * acik;

    /* 2. DOYGUNLUK — kalan iş / (kalan iş + harcanan iş).
       ÖNEMLİ DÜZELTME (aynı gün, ölçümle): ilk sürüm ağırlığı doğrudan
       "net ÷ maliyet" yani VERİM yapıyordu. Ölçüm sarkacın öbür uca gittiğini
       gösterdi: küçük kapalı dersler verimli oldukları için Borçlar 0,43,
       Ticaret 0,52, Anayasa 0,48 katına düştü. Hata mantıktaydı: saf verimi
       kovalamak yalnız BÜTÇE KITken doğrudur. Burada bütçe kıt değil — bütün
 Toplamsal
       puanda ve içbükey öğrenme eğrilerinde optimum DAĞITILMIŞ olur
       (arXiv 2609.05501). Bu yüzden ağırlık, harcanmamışken sınav
       ağırlığının ta kendisidir (doygunluk = 1) ve ders çalışıldıkça
       kendiliğinden söner. Küçük ders payını hızla bırakır (az işi vardır),
       büyük ders uzun süre taşır; ikisi de sınav payına göre başlar. */
    const govde = Math.max(left, KARMA_WORK_FLOOR);
    const doygunluk = govde / (govde + c.seen);

    /* 3. BOŞUNA EMEK DAMPERİ (hafif, bkz. yukarıdaki not). */
    const acc = c.seen >= 5 ? c.correct / c.seen : null;
    const vain = (acc !== null && acc < KARMA_VAIN_ACC && c.seen >= KARMA_VAIN_N) ? KARMA_VAIN_DAMP : 1;

    /* 4. Gerçek HMGS malzemesi bitmiş ders geri çekilir (payı tekrarla ve
       ileri havuzyla dolacaktı; o pay malzemesi duran derse gitsin). */
    const avail = left > 0 ? 1 : KARMA_EXHAUSTED_W;

    const weight = pool === 0 ? 0 : netRiskte * doygunluk * vain * avail;

    /* Eski alanlar KORUNUYOR: pregel.js, today.js ve testler bunları okuyor.
       Artık ağırlığı SÜRMÜYORLAR, yalnız ekranda "neden bu ders" derken
       kullanılıyorlar. serve ve coverGap bilerek hesaplanmaya devam ediyor. */
    const coverTarget = Math.max(1, s.examQ * KARMA_COVER_PER_EXAMQ);
    const coverGap = 1 - Math.min(1, c.seen / coverTarget);
    const accGap = acc === null ? 1 : Math.max(0.12, 1 - acc);
    const serve = Math.min(1, pool / Math.max(1, s.examQ * KARMA_SERVE_PER_EXAMQ));
    const thin = pool < s.examQ * 2;

    return { ...s, pool, seen: c.seen, acc, pHat, netRiskte, doygunluk, vain,
             coverGap, accGap, serve, thin, weight, unseenHmgs: left,
             aclik: aclikMap.get(s.id) || 0, fresh: c.seen < KARMA_ACQ_THRESHOLD };
  });
}

/**
 * Sınav payını taşıyacak havuzu OLMAYAN dersler.
 * Bunlar sessizce düşmez; uygulamada "bu ders kâğıtta" diye yazılır.
 * Eşik: havuz, sınav payının iki katından azsa o dersi karma set taşıyamaz.
 */
export function karmaGaps() {
  return karmaWeights()
    .filter(s => s.pool < s.examQ * 2)
    .map(s => ({ id: s.id, name: s.name, examQ: s.examQ, pool: s.pool }))
    .sort((a, b) => b.examQ - a.examQ);
}

/**
 * Bir dersten seçilebilir sorular — SINAV YAKINLIĞINA GÖRE.
 *
 * Katman (data.js tierOf) sınav yakınlığıdır, zorluk değil:
 *   1 arşiv (460) · 2 HMGS benzeri AI (190) · 3 ileri havuz (2.105)
 *
 * ÖNCELİK SIRASI — "HMGS önce, ileri havuz sonra":
 *   (1) görülmemiş T1   (2) görülmemiş T2      ← sınavın kendi dili ve biçimi
 *   (3) takılınan T1    (4) takılınan T2       ← HMGS tekrarı (acil olanı due bloğu alır)
 *   (5) görülmemiş T3   (6) takılınan T3       ← ileri havuz; HMGS tükendiğinde devreye girer
 *
 * Neden T3 en sonda: 650 HMGS sorusu 9 gün × 45 = 405 soruya yetiyor (ölçüldü: toplam
 * setin ~%99'u T1+T2 olur, T3 yalnız HMGS havuzu ince olan derslerde — vergi_usul gibi —
 * görünür). İleri havuz HMGS'den daha derin sorar; sınavın ölçtüğü düzeyin üstünde
 * soru çözmek o düzeyi çalıştırmaz. T3 havuzdan ÇIKMAZ, yalnız sıranın sonundadır.
 *
 * 🔴 ESKİ HATA: `byTier(unseen).concat(byTier(shaky))` idi → görülmemiş HÂKİMLİK
 * soruları, yanlış yapılmış GERÇEK HMGS sorusundan önce geliyordu. Sıra artık
 * (katman, tür) çiftiyle kurulur; katmanın İÇİ karıştırılır, katmanlar arası sıra korunur.
 *
 * Sıra SET İÇİNDE uygulanmaz (interleave karıştırır): sınav da soruları kaynağına
 * göre sıralamaz, "hangi kuralın uygulanacağını seçmek" işin yarısıdır.
 */
function candidatesOf(subjectId, excludeIds, scope = 'core') {
  const S = state();
  const now = new Date();
  const seenIds = new Set(S.answers.map(a => a.qId));
  let pool = questionsOf(subjectId, scope).filter(q => !excludeIds.has(q.id));
  if (!pool.length && scope === 'core') {
    pool = questionsOf(subjectId, 'all').filter(q => !excludeIds.has(q.id));
  }
  // Anahtar: katman*10 + tür (1 görülmemiş, 2 takılınan). Küçük anahtar önce gelir.
  const kova = new Map();
  for (const q of pool) {
    let tur = 1;
    if (seenIds.has(q.id)) {
      const r = S.srs[q.id];
      // Görülmüş soru YALNIZ vadesi geldiyse aday olur. Vadesini SRS belirler
      // (yanlış → yarın, doğru → 3/7/14/30 gün); "yeni malzeme" kısmı bunu
      // delmemeli. 19 Eylül 2026'ya kadar burada yalnız `box >= 2` eleniyordu:
      // dün doğru çözülüp 3 gün sonraya planlanan (kutu 1) ya da bugün yanlış
      // yapılıp yarına planlanan (kutu 0) soru, dersinin görülmemiş T1'i
      // bitince VADESİNDEN ÖNCE yeniden geliyordu — kullanıcının "hep aynı
      // sorular dönüyor" hissinin bir kaynağı. Vadesi gelmiş olanı zaten
      // tekrar bloğu alır; buraya yalnız o bloğun %30 sınırına sığmayanlar düşer.
      if (r && !isDue(r, now)) continue;
      tur = 2;
    }
    const key = tierOf(q) * 10 + tur;
    if (!kova.has(key)) kova.set(key, []);
    kova.get(key).push(q);
  }
  const out = [];
  for (const key of [...kova.keys()].sort((a, b) => a - b)) {
    const bucket = kova.get(key);
    // HMGS benzeri (AI) katmanının İÇİNDE model önceliği: Opus > Sonnet >
    // Gemini (kullanıcı kararı, 23 Eylül 2026). Diğer katmanlarda düz karışım.
    if (Math.floor(key / 10) === TIER_AI) {
      const byModel = new Map();
      for (const q of bucket) {
        const r = aiModelRank(q);
        if (!byModel.has(r)) byModel.set(r, []);
        byModel.get(r).push(q);
      }
      for (const r of [...byModel.keys()].sort((a, b) => a - b)) out.push(...shuffle(byModel.get(r)));
    } else {
      out.push(...shuffle(bucket));
    }
  }
  return out;
}

/**
 * Bir dersin kotasını katmanlar arasında KARMA_TIER_MIX'e göre dağıt.
 *
 * Yöntem: KÜRESEL AÇIK GİDERME. Her soru için, set genelinde hedef orana göre
 * "en geride kalmış" katman seçilir. `want` 1-2 olsa bile doğru çalışır
 * (en büyük-kalan yöntemi küçük sayılarda sapıyordu: want=1 her zaman T1'e
 * gidiyordu ve ölçümde setin %65'i T1 oluyordu).
 *
 * Havuz yetmezse kendiliğinden kayar: o katmanda aday kalmazsa döngü bir
 * sonraki en aç katmanı seçer. `vergi_usul`ün HMGS havuzu 5 soru olduğu için
 * orada T3 devreye girer — istenen davranış.
 *
 * @param {Array} list  o dersin adayları, öncelik sırasına dizili (T1→T2→T3)
 * @param {number} want alınacak soru sayısı
 * @param {{hedef:Object, alindi:Object, toplam:number}} sayac set geneli sayaç
 */
function secKatman(list, want, sayac) {
  if (want <= 0 || !list.length) return [];
  if (list.length <= want) return list;

  const kova = new Map();
  for (const q of list) {
    const t = tierOf(q);
    if (!kova.has(t)) kova.set(t, []);
    kova.get(t).push(q);
  }

  const alinan = new Set();
  const out = [];
  while (out.length < want) {
    let en = null, enSkor = -Infinity;
    for (const t of TIER_PRIORITY) {
      const aday = (kova.get(t) || []).filter(q => !alinan.has(q.id));
      if (!aday.length) continue;
      // Hedeflenen sayı - alınan sayı (eşitlikte T1 önce gelir).
      const skor = (sayac.hedef[t] || 0) * sayac.toplam - (sayac.alindi[t] || 0);
      if (skor > enSkor) { enSkor = skor; en = t; }
    }
    if (en === null) break;
    const aday = (kova.get(en) || []).filter(q => !alinan.has(q.id));
    const q = aday[0];
    out.push(q); alinan.add(q.id);
    sayac.alindi[en] = (sayac.alindi[en] || 0) + 1;
  }
  // Hiçbir katmanda aday kalmadıysa öncelik sırasını bozma, eldekini ver.
  if (out.length < want) {
    for (const q of list) {
      if (out.length >= want) break;
      if (!alinan.has(q.id)) { out.push(q); alinan.add(q.id); }
    }
  }
  return out;
}

/**
 * Bir dersin kotasını AŞAMALARLA doldur (19 Eylül 2026).
 *
 * Eski hâli yalnız katmana bakıyordu; bir kovada hem görülmemiş hem vadesi
 * geçmiş (tekrar) soru vardı ve %70 T1 payı ikisinden hangisi önde gelirse
 * onunla doluyordu. Dersin görülmemiş T1'i bitince bu pay, tekrar kuyruğunun
 * taşan kısmıyla doluyordu — o sırada aynı derste görülmemiş HMGS benzeri
 * (T2) sorular beklerken. Ölçüm (gerçek veri, günde 100 soru, 8 gün): 8. gün
 * yeni soru oranı %37-49'a düştü, medeni'de 15 ve HMK'da 13 görülmemiş T2
 * dururken yeni malzeme payı tekrarla doldu. Kullanıcının tarifi tam buydu:
 * "bir yerden sonra önüme neredeyse yeni soru gelmiyor".
 *
 * Aşama sırası (ikinci düzeltme, 19 Eylül; 23 Eylül'de T2/T3 ayrımıyla
 * genişletildi — kullanıcı: "önce bütün HMGS soruları, sonra bütün HMGS
 * denemeleri, sonra bütün HMGS benzeri sorular"):
 *   çekirdek ('core'):  görülmemiş arşiv (T1) → görülmemiş HMGS
 *                       denemesi/YETKİ (T2) → görülmemiş HMGS benzeri/AI (T3)
 *                       → vadesi gelmiş HMGS tekrarı (T1∪T2∪T3) →
 *                       görülmemiş ileri havuz (T4) → vadesi gelmiş T4
 *   Neden T1 önce, oranla değil: gerçek sınav sorusu sınavın kendi dili ve
 *   düzeyidir, en değerli kaynak odur. T2/T3 ders ders devreye girer: bir
 *   dersin T1'i bitince o dersin payı T2'ye, T2 de bitince T3'e geçer, diğer
 *   derslerde T1 sürerken. Yanlışlar tekrar bloğundan (setin en çok %45'i)
 *   araya serpilir.
 *   tüm havuz ('all'):  görülmemiş (katmanlar KARMA_TIER_MIX oranıyla
 *                       KARIŞARAK) → vadesi gelmiş (aynı oranla)
 *   'all' kapsamı kullanıcının bilinçli "Tüm Havuz Karma" seçimidir; orada
 *   katman sırası değil, ölçülmüş katman ORANI geçerlidir. (26 Eylül 2026:
 *   aşamalı sıra eklenirken 'all' de sıraya bağlanmış ve KARMA_TIER_MIX
 *   fiilen ölü kalmıştı — test yakaladı, ikisi ayrıldı.)
 * Her aşamanın İÇİNDE katman payı secKatman ile (küresel açık giderme) korunur.
 * Vadesi gelmiş tekrarın asıl yeri yine setin tekrar bloğudur;
 * buraya yalnız o bloğa sığmayanlar düşer.
 */
function secByTier(list, want, sayac, seenIds = new Set(), scope = 'core') {
  if (want <= 0 || !list.length) return [];
  const gor = q => seenIds.has(q.id);
  const hmgs = q => tierOf(q) !== TIER_ADV;
  const t = q => tierOf(q);
  // v4 (23 Kasım 2026): görülmüş HMGS adayı iki türdür. Öğrenme adımı (yanlış)
  // eskisi gibi yeni hâkimlik sorusundan önce gelir. Gün aralıklı YOKLAMA ise
  // inşa döneminde (koc.js fazOf: D > 90) yeni malzemenin ARKASINA geçer:
  // yoklamanın kendi payı tekrar bloğudur (dueShare); taşan yoklama yeni
  // malzemeyi yemesin. Simülasyonda bu kural olmadan akışın %86'sı tekrar oldu
  // ve 2.105 hâkimlik sorusunun yalnız 78'i görüldü. D <= 90'da eski sıra.
  const ogren = q => isRelearning(state().srs[q.id]);
  const yeniOnce = daysLeft() > SRS_YENI_ONCE_GUN;
  const yoklama = [
    q => gor(q) && !ogren(q) && t(q) === TIER_REAL,
    q => gor(q) && !ogren(q) && t(q) === TIER_DENEME,
    q => gor(q) && !ogren(q) && t(q) === TIER_AI
  ];
  const yeniAdv = q => !gor(q) && t(q) === TIER_ADV;
  const asamalar = scope === 'all'
    ? [
      q => !gor(q),
      q => gor(q)
    ]
    : [
      q => !gor(q) && t(q) === TIER_REAL,
      q => !gor(q) && t(q) === TIER_DENEME,
      q => !gor(q) && t(q) === TIER_AI,
      q => gor(q) && ogren(q) && t(q) === TIER_REAL,
      q => gor(q) && ogren(q) && t(q) === TIER_DENEME,
      q => gor(q) && ogren(q) && t(q) === TIER_AI,
      ...(yeniOnce ? [yeniAdv, ...yoklama] : [...yoklama, yeniAdv]),
      q => gor(q) && t(q) === TIER_ADV
    ];
  const out = [];
  for (const asama of asamalar) {
    if (out.length >= want) break;
    out.push(...secKatman(list.filter(asama), want - out.length, sayac));
  }
  return out;
}

/**
 * Ağırlıkları tam sayı kotaya çevir — YANSIZ YUVARLAMA (20 Eylül 2026).
 *
 * Eskiden "en büyük kalan" yöntemiydi ve tek bir set için doğruydu; ama akış
 * aynı dağıtımı ~her 8 soruda bir TEKRAR yapıyor. Tekrarlanan dağıtımda en
 * büyük kalan SİSTEMATİK kaybeden üretir: 14 slota 15 ders girdiğinde payı
 * 1'in altında kalan dersler her seferinde aynı sırayla eleniyor, yani hiç
 * gelmiyorlar (testle yakalandı: sıfır-kapsam derslerden yalnız ikisi sete
 * giriyordu, üçü hiç girmiyordu).
 *
 * Artık kalan slotlar, kesirli payla ORANTILI olasılıkla dağıtılıyor
 * (yerine koymadan ağırlıklı örnekleme). Tek sette sonuç aynı büyüklükte,
 * ama TEKRARLANDIĞINDA her dersin beklenen payı tam olarak kendi payı olur;
 * sistematik kaybeden kalmaz. Kararlı çalışması için setin kendi karıştırması
 * (shuffle) zaten var, ek belirsizlik getirmiyor.
 */
function allocate(rows, total) {
  const sum = rows.reduce((a, r) => a + r.weight, 0);
  if (sum <= 0 || total <= 0) return new Map();
  const exact = rows.map(r => ({ id: r.id, v: (r.weight / sum) * total }));
  const out = new Map(exact.map(e => [e.id, Math.floor(e.v)]));
  let left = total - [...out.values()].reduce((a, b) => a + b, 0);
  const havuz = exact.map(e => ({ id: e.id, kesir: e.v - Math.floor(e.v) })).filter(e => e.kesir > 0);
  while (left > 0 && havuz.length) {
    const toplam = havuz.reduce((a, e) => a + e.kesir, 0);
    let x = Math.random() * toplam, i = 0;
    for (; i < havuz.length - 1; i++) { x -= havuz[i].kesir; if (x <= 0) break; }
    out.set(havuz[i].id, (out.get(havuz[i].id) || 0) + 1);
    havuz.splice(i, 1);
    left--;
  }
  return out;
}

/**
 * Aynı ders yan yana gelmesin diye dağıt. Edinim blokları bölünmez:
 * blok tek bir öğe gibi yerleştirilir, içi bitişik kalır.
 */
function interleave(groups) {
  // groups: [{ subjectId, items:[q], block:bool }]
  const units = [];
  for (const g of groups) {
    if (g.block) units.push({ subjectId: g.subjectId, items: g.items });
    else g.items.forEach(q => units.push({ subjectId: g.subjectId, items: [q] }));
  }
  const bySubj = new Map();
  units.forEach(u => {
    if (!bySubj.has(u.subjectId)) bySubj.set(u.subjectId, []);
    bySubj.get(u.subjectId).push(u);
  });
  const out = [];
  let lastSubj = null;
  while (bySubj.size) {
    // En çok kalanı olan ve son konulandan farklı dersi seç.
    let pick = null;
    let best = -1;
    for (const [sid, arr] of bySubj) {
      if (sid === lastSubj && bySubj.size > 1) continue;
      if (arr.length > best) { best = arr.length; pick = sid; }
    }
    if (pick === null) pick = [...bySubj.keys()][0];
    const arr = bySubj.get(pick);
    const unit = arr.shift();
    out.push(...unit.items);
    lastSubj = pick;
    if (!arr.length) bySubj.delete(pick);
  }
  return out;
}

/**
 * Karma set kur.
 *
 * @param {{blockedSubjects?:Set<string>}} opts  blockedSubjects: bu ID'lere
 *   edinim bloğu VERİLMEZ (yine de ağırlıklı kotayla normal soru alırlar).
 *   Neden gerekli: akim.js'in sonu olmayan kuyruğu her ~8 soruda bir bu
 *   fonksiyonu YENİDEN çağırır (refill). "fresh" durumu S.answers'taki
 *   CEVAPLANMIŞ sayıya bakar; bir bloğun 5 sorusu kuyrukta sıraya girip henüz
 *   CEVAPLANMADIYSA ders hâlâ "taze" görünür ve bir sonraki dolumda İKİNCİ
 *   bir blok alabilir — fonksiyon kendi başına buna kör. Ölçüldü (18 Eylül
 *   2026, studio/test/_akim_sim.mjs, 220 soruluk akış): aynı ders 2-3 kez
 *   bloklandı (borçlar, ceza, cmk, iş, vergi, milletlerarası, mohuk,
 *   avukatlık, iyuk, hukuk felsefesi). Çağıran (akim.js) `blockedThisCall`
 *   dönüşünü biriktirip bir sonraki çağrıya geri verir — oturum hafızası
 *   burada değil çağıranda tutulur (motor durumsuz kalır, tek doğruluk
 *   kaynağı ilkesi bozulmaz).
 * @returns {{questions:Array, plan:Array, due:number, gaps:Array, blockedThisCall:string[]}}
 */
export function buildKarmaSet(count = 20, scope = 'core', opts = {}) {
  const alreadyBlocked = opts.blockedSubjects instanceof Set ? opts.blockedSubjects : new Set();
  const seenIds = new Set(state().answers.map(a => a.qId));
  const used = new Set();
  const picked = [];

  // --- 1. Vadesi gelen tekrarlar ---
  // Burada katman sırası BİLİNÇLİ olarak uygulanmaz. Yanlış yaptığın zor (T3)
  // soru, tam da tekrar edilmesi gereken sorudur; onu "sonra" demek hatayı
  // öteler. Seti T3'ün ele geçirmesine karşı koruma zaten var: bu blok setin
  // en fazla %30'udur (KARMA_DUE_SHARE) ve dueQuestions "en eski vade" sırasıyla
  // verir — inceleme için doğru sinyal budur.
  //
  // LEECH: 3+ kez takılan soru bu bloğun önünden çıkarılır. Kuyruk 9 günde
  // 36 → 200+ soruya çıkıyor, blok yalnız ~13 taşıyor; takılı soru öne çıkma
  // ayrıcalığını korursa kuyruğun gerisi hiç görünmez (ölçüldü: aynı 36 soru
  // 2,9 kez dönüyordu). Soru havuzdan çıkmaz — görülmemiş kısmında ve
  // "Tekrarları çöz" seansında yine gelir.
  // v4: leech filtresi yalnız öğrenme adımına uygulanır. Aralıklı yoklama günler
  // sonra bir kez gelir, kuyruğu tıkamaz; inatçı kuralın uzun vadeli yoklaması
  // tam da gereken şeydir.
  const dueAll = dueQuestions().filter(d => d.kind === 'review' || (d.srs.lapses || 0) < SRS_LEECH);
  const dueCap = Math.floor(count * dueShare(dueAll, dueAll.length > 0 && !gorulmemisCikmisVar()));
  const due = dueMix(dueAll, dueCap);
  due.forEach(d => { used.add(d.q.id); });
  const dueGroups = due.map(d => ({ subjectId: d.q.subjectId, items: [d.q], block: false }));

  // --- 2. Kalan pay: ölçülmüş sınav ağırlığına göre yeni malzeme ---
  const remaining = count - due.length;
  const rows = karmaWeights().filter(r => r.weight > 0);

  /* --- AÇLIK TABANI (20 Eylül 2026, ölçümle) ---
     Orantısal dağıtım 16'lık dolumlarda küçük dersi kesire düşürüp sıfırlıyordu:
     ölçümde Genel Kamu 420 soruda HİÇ gelmedi, Anayasa 142 soru boyunca kayboldu.
     Sınavda soru eden ve gerçek HMGS malzemesi duran hiçbir ders
     KARMA_STARVE_GAP cevaptan fazla kaybolamaz; kaybolduysa dolumda garanti
     bir slot alır. Taban setin en çok KARMA_STARVE_SHARE'ini kaplar, yani
     ağırlık düzeni ezilmez, yalnız sıfırlanma engellenir. */
  /* --- AÇLIK TABANI ---
     Orantısal dağıtım 16'lık dolumlarda küçük dersi kesire düşürüp sıfırlıyor:
     ölçümde Genel Kamu 420 soruda HİÇ gelmedi, Anayasa 142 soru kayboldu.
     Taban, kendi sınırını aşmış derse garanti bir slot verir; slot kotanın
     üstüne eklenir, fazlası aşağıdaki bütçeden düşer (aç dersler döngüde ÖNCE
     geldiği için kesilen taraf en düşük ağırlıklı ders olur). Sınır sabit
     değil, sınav ağırlığıyla ölçeklenir (aclikSiniri): sınavda 15 soru eden
     ders sık, 3 soru eden seyrek dönmeli. Slot sayısının TAVANI var (acLimit + 1,
     kritik açlık dahil): tavansızken oturum başında bütün dersler birden aç
     sayılıp tabana doluşuyor ve ayrılan yeri bitiriyordu — testle yakalandı
     (kalın bankalı sıfır-kapsam dersler sete giremiyordu). ÖLÇÜLDÜ: slotu yalnız "kotadan pay
     alamamış" derse vermek DAHA KÖTÜ sonuç verdi (boşluk 3,3× → 4,3×), çünkü
     dar sınırlı büyük dersler de tabana muhtaç olabiliyor; aday listesi
     kısıtlanmadı. */
  const acSlot = new Map();
  const acLimit = Math.max(1, Math.floor(remaining * KARMA_STARVE_SHARE));
  const acAdaylar = rows
    .filter(r => r.examQ >= 3 && (r.unseenHmgs > 0 || r.pool > 0))
    .map(r => ({ r, sinir: aclikSiniri(r.examQ) }))
    .filter(x => x.r.aclik > x.sinir)
    .sort((a, b) => (b.r.aclik / b.sinir) - (a.r.aclik / a.sinir));
  for (const x of acAdaylar) {
    const kritik = x.r.aclik > x.sinir * KARMA_STARVE_CRIT;
    if (acSlot.size >= acLimit + 1) break;              // kritik bile olsa tavan var
    if (acSlot.size >= acLimit && !kritik) break;
    acSlot.set(x.r.id, 1);
  }
  /* Slotlar dağıtımdan ÖNCE ayrılır, üstüne eklenmez: üstüne eklenince toplam
     ayrılan yeri aşıyor ve aşağıdaki bütçe kuyruğu kesiyordu — kesilen taraf
     hep en düşük ağırlıklı (sınavda 3 soru eden) dersler oluyordu, yani taban
     tam da korumak istediği dersi eziyordu. */
  const acToplam = acSlot.size;

  /* Sıra: önce AÇ dersler, sonra ağırlık (edinim bloğu en çok gereken derse).
     Sıralama kotadan ÖNCE yapılır, çünkü blok payı da baştan ayrılacak. */
  rows.sort((a, b) => (acSlot.has(b.id) ? 1 : 0) - (acSlot.has(a.id) ? 1 : 0) || b.weight - a.weight);

  /* BLOK PAYI BAŞTAN AYRILIR (20 Eylül 2026, testle yakalandı).
     Edinim bloğu `want`i kotanın üstüne çıkarıyordu; bütçe ağırlık sırasında
     harcandığı için taşmayı hep en küçük dersler ödüyordu: boş durumda iki
     blok 20 slotun 10'unu alıyor, sınavda 3 soru eden dersler hiç sete
     giremiyordu. Blok payı önce ayrılır, kotalar KALAN üzerinden hesaplanır;
     böylece blok da, küçük ders de kendi yerini bulur. */
  const blokAday = rows.filter(r => r.fresh && (!r.thin || endgame()) && !alreadyBlocked.has(r.id) && r.pool > 1)
    .slice(0, KARMA_MAX_BLOCKS);
  const blokAyrilan = Math.min(blokAday.length * KARMA_ACQ_BLOCK, Math.floor(remaining * 0.5));
  const blokPay = new Map(blokAday.map((r, i) =>
    [r.id, Math.max(2, Math.min(KARMA_ACQ_BLOCK, r.pool, Math.floor(blokAyrilan / Math.max(1, blokAday.length))))]));

  const quota = allocate(rows, Math.max(0, remaining - acToplam - blokAyrilan));
  for (const [id, n] of acSlot) quota.set(id, (quota.get(id) || 0) + n);

  const newGroups = [];
  let deficit = 0;
  let blocksLeft = KARMA_MAX_BLOCKS;
  const blockedThisCall = [];
  // Katman payı SET GENELİNDE tutulur: her dersin kotası, set için hedeflenen
  // T3 (ileri havuz) payı SET GENELİNDE tutulur: her dersin kotası, T1>T2>T3
  // oranına göre "en geride kalmış" katmandan doldurulur (secByTier).
  const sayac = {
    hedef: scope === 'core' ? KARMA_TIER_MIX_CORE : KARMA_TIER_MIX,
    t3Yedek: scope === 'core',
    alindi: { 1: 0, 2: 0, 3: 0, 4: 0 }, toplam: Math.max(1, remaining)
  };
  /* Sıra: önce AÇ dersler (garanti slotları kırpmada düşmesin), sonra ağırlık
     (edinim bloğu en çok gereken derse gitsin).
     BÜTÇE (20 Eylül 2026, ölçümle bulundu): edinim bloğu `want`i kotanın
     ÜSTÜNE çıkarabiliyordu; set `count`u aşınca sondaki `slice(0, count)`
     kırpıyordu ve harmanlama tek soruluk dersleri en sona koyduğu için
     kırpılan hep AÇ dersler oluyordu. Ölçüm: açlık tabanı gereken 55 durumun
     yalnız 12'sinde işliyordu (%22) ve vergi_usul 229 soru kayboldu.
     Artık toplam, ayrılan yerden taşamaz; kırpma devreye hiç girmez. */
  let butce = remaining;
  for (const r of rows) {
    if (butce <= 0) break;
    let want = Math.min(quota.get(r.id) || 0, butce);
    if (!want) continue;
    // Havuzu zaten yetmeyen dersin kıt sorularını sete dağıtmayız: seti bir
    // örnekle işaretler, gerisi kâğıtta kalır.
    // İnce havuz koruması "kıt soruyu sonraya sakla" demekti; sınava
    // KARMA_ENDGAME_DAYS günden az kalınca saklanacak bir "sonra" yok, o
    // sorular tam da şimdi çözülmeli (bkz. endgame).
    if (r.thin && !endgame()) want = Math.min(want, 1);
    // Hiç açılmamış derste ilk temas blok hâlinde verilir; tek soru tahmine
    // döner. Ama set blok yığınına dönmesin diye set başına en fazla
    // KARMA_MAX_BLOCKS ders blok alır — yoksa "karma" adı altında yine
    // ders ders çalışmış oluyoruz. alreadyBlocked: bu dersin bloğu önceki bir
    // dolumda ZATEN verildi (henüz cevaplanmamış olsa bile) — ikinci kez verme.
    const block = blokPay.has(r.id) && blocksLeft > 0;
    /* Edinim bloğu setin YARISINDAN fazlasını yiyemez. Bütçe sıkı olunca
       (16'lık dolumda tekrar payından sonra ~11 slot) iki blok × 5 soru seti
       tüketiyor ve geri kalan bütün dersler o dolumdan pay alamıyordu; ölçümde
       sıfır-kapsam derslerin üçü hiç sete giremedi. Blok ilk temas için hâlâ
       bitişik ve yeterince uzun kalıyor. */
    if (block) { want = Math.max(want, blokPay.get(r.id) || 0); blocksLeft--; blockedThisCall.push(r.id); }
    want = Math.min(want, butce);
    const cands = secByTier(candidatesOf(r.id, used, scope), want, sayac, seenIds, scope);
    cands.forEach(q => used.add(q.id));
    butce -= cands.length;
    if (cands.length < want) deficit += want - cands.length;
    if (cands.length) newGroups.push({ subjectId: r.id, items: cands, block: block && cands.length > 1 });
  }

  /* TAMAMLAMA TURU — set her zaman dolu çıkar.
     Ayrılan paylar (tekrar bloğu, açlık slotu, edinim bloğu) tam
     kullanılmayabiliyor ve adayı biten ders kotasını dolduramıyor; eskiden bu
     fark `deficit` diye SAYILIYOR ama KAPATILMIYORDU, set eksik dönüyordu
     (testle yakalandı: 20 istenen sette 17 soru). Artan yer, sırayla en
     ağırlıklı dersten başlayarak dolduruluyor. */
  for (let tur = 0; butce > 0 && tur < 3; tur++) {
    let eklendi = 0;
    for (const r of rows) {
      if (butce <= 0) break;
      // İnce havuz kuralı tamamlamada da geçerli (sınav ufku açıkken).
      if (r.thin && !endgame()) continue;
      const ek = secByTier(candidatesOf(r.id, used, scope), 1, sayac, seenIds, scope);
      if (!ek.length) continue;
      ek.forEach(q => used.add(q.id));
      butce -= ek.length; eklendi += ek.length;
      const g = newGroups.find(x => x.subjectId === r.id && !x.block);
      if (g) g.items.push(...ek); else newGroups.push({ subjectId: r.id, items: ek, block: false });
    }
    if (!eklendi) break;
  }

  const all = interleave(dueGroups.concat(newGroups));
  picked.push(...all.slice(0, Math.max(1, count)));

  // Plan: kullanıcıya değil, ekrandaki özet ve teste.
  const planMap = new Map();
  picked.forEach(q => planMap.set(q.subjectId, (planMap.get(q.subjectId) || 0) + 1));
  const plan = [...planMap.entries()]
    .map(([id, n]) => ({ id, name: (SUBJECTS.find(s => s.id === id) || {}).name || id, n }))
    .sort((a, b) => b.n - a.n);

  return { questions: picked, plan, due: due.length, gaps: karmaGaps(), deficit, blockedThisCall };
}

/* ==========================================================================
   NET / PUAN HESABI
   HMGS: yanlış cezası yok → net = doğru sayısı. Puan = doğru/120 × 100.
   ========================================================================== */

export function scoreOf(correct, total = 120) {
  const pts = (correct / total) * 100;
  // Baraj puandır (70), soru sayısı değil: 120'de 84, 100 soruluk eski kâğıtta
  // 70, 30 soruluk mini denemede 21 doğru. Eskiden sabit 84 isteniyordu; 100 ve
  // 30 soruluk kâğıtlar hiç "geçti" olamıyordu.
  const mark = total === 120 ? PASS_CORRECT : Math.ceil(total * 0.7);
  return { net: correct, points: Math.round(pts * 10) / 10, pass: correct >= mark };
}

/* ==========================================================================
   AKIŞ MODU — SONU OLMAYAN, SEANS ÖZETİYLE BÖLÜNMEYEN SORU AKIŞI
   ----------------------------------------------------------------------
   Kullanıcı "flow moduna geçmek istiyorum, uygulamadan çıkmak istemiyorum"
   dedi. Sorun içerik kalitesi değil, her gün açıp çözmek (PROFIL_MOTORU_PLANI
   §2.4: 44 günün 29'u sıfır, 11 gündür kayıt yok). Bu katman o boşluğu kapatır.

   İLKELER:
     - Soru seçimi UYDURULMAZ: kanıtlanmış buildKarmaSet (ölçülmüş sınav
       dağılımı + kapsam/isabet açığı) haddelenen bir kaynağa çevrilir.
     - Yanlıştan sonra aynı kuraldan bir kardeş soru kısa bir gecikmeyle
       (FLOW_REINFORCE_DELAY) geri gelir — hata sonrası pekiştirme.
     - Akış skoru türetilmiştir (uydurma puan değil): son cevapların doğruluğu
       × tempo × kesintisizlik. Cevaplar answers[]'ta zaten duruyor; bu fonk.
       yalnızca OKUR, şema eklemez.
   ========================================================================== */

/** Kuyruk bu eşiğin altına düşünce yeniden doldurulur. */
export const FLOW_REFILL_AT = 8;
/** Her dolumda çekilen soru sayısı. */
export const FLOW_BATCH = 16;
/** Yanlıştan sonra pekiştirme sorusu kaç pozisyon sonra gelir. */
export const FLOW_REINFORCE_DELAY = 2;
/** Akış skorunun baktığı son cevap penceresi. */
export const FLOW_WINDOW = 10;
/** "Kesintisiz" sayılan iki cevap arası saniye. */
export const FLOW_GAP_SEC = 8;
/**
 * PEKİŞTİRME TAVANI (20 Eylül 2026, ölçümle).
 * Ölçüm: akışın %40'ı yanlış sonrası pekiştirme sorusuydu ve bu kısım ders
 * payına HİÇ tabi değildi; yani "ders payı = sınav ağırlığı × açık"
 * matematiği akışın ancak %60'ını yönetiyordu. Sonuç, kendi kendini büyüten
 * bir döngüydü: kötü olunan derste çok yanlış → çok pekiştirme → o ders
 * akışı ele geçiriyor (Vergi Hukuku sınavda 3 soru, akışta 23 soru; %57'si
 * pekiştirme). Pekiştirme İYİ bir mekanik, sınırsız olması kötüydü: son
 * FLOW_REINFORCE_WINDOW cevabın FLOW_REINFORCE_MAX'inden fazlası aynı dersse
 * o derse pekiştirme verilmez (tavan ≈ %25). Hata anındaki düzeltme fırsatı
 * korunur, dersin akışı yutması engellenir.
 */
export const FLOW_REINFORCE_WINDOW = 20;
export const FLOW_REINFORCE_MAX = 5;

/**
 * Akış kuyruğu için bir parti soru üret. buildKarmaSet'in ince sarmalayıcısı:
 * vadesi gelen SRS tekrarları önce, kalanı ölçülmüş sınav ağırlığına göre,
 * aynı ders yan yana gelmeden. Tek doğruluk kaynağı karma motorudur.
 */
export function flowFeed(count = FLOW_BATCH, scope = 'core', opts = {}) {
  return buildKarmaSet(count, scope, opts);
}

/**
 * Akış girişindeki ders seçicisi için ders durumu. Yalnız OKUR.
 * "Eksik" ölçüsü karma motorunun kendi ölçüsüdür (karmaWeights.netRiskte):
 * sınavdaki soru sayısı × (hedef isabet − Bayes'le yumuşatılmış isabet), yani
 * o dersten sınavda beklenen net kaybı. Ham isabet değil: 4 soruda 1 doğru
 * "%25" diye en üste çıkmasın.
 */
export function dersDurumu() {
  const dueBy = new Map();
  for (const d of dueQuestions()) dueBy.set(d.q.subjectId, (dueBy.get(d.q.subjectId) || 0) + 1);
  const rows = karmaWeights().filter(r => r.pool > 0).map(r => ({
    id: r.id, name: r.name, examQ: r.examQ, seen: r.seen,
    acc: r.seen >= 5 ? r.acc : null,
    kayip: r.netRiskte, unseenHmgs: r.unseenHmgs, due: dueBy.get(r.id) || 0
  }));
  const sirali = [...rows].sort((a, b) => b.kayip - a.kayip);
  const eksik = new Set(sirali.slice(0, 3).map(r => r.id));
  return sirali.map(r => ({ ...r, eksik: eksik.has(r.id) }));
}

/**
 * DERS FİLTRELİ AKIŞ (26 Eylül 2026, kullanıcı: "şu an sadece Medeni çözmek istiyorum").
 * Karma motorunun ders payı, açlık tabanı ve edinim bloğu burada anlamsız: dersi
 * kullanıcı seçti. Geri kalan kurallar AYNEN korunur, çünkü onlar ders seçiminden
 * bağımsız doğru: vadesi gelen tekrarlar aynı payla (dueShare) ve aynı öncelikle
 * (dueQuestions) gelir; yeni malzeme aynı katman sırasıyla (secByTier: görülmemiş
 * çıkmış → deneme → HMGS benzeri → vadesi gelmiş HMGS → hâkimlik en son).
 * Birden çok ders seçilirse pay sınav ağırlığıyla (examQ) bölünür ve dersler
 * harmanlanır. HMGS havuzu biterse ileri havuza düşer; akış boş kalmaz.
 * @param {string[]} subjectIds
 * @param {Set<string>} excludeIds  kuyrukta zaten bekleyenler
 */
export function flowFeedDers(count = FLOW_BATCH, subjectIds = [], scope = 'core', excludeIds = new Set()) {
  const ids = subjectIds.filter(id => SUBJECTS.some(s => s.id === id));
  if (!ids.length) return { questions: [], due: 0 };
  const secili = new Set(ids);
  const seenIds = new Set(state().answers.map(a => a.qId));
  const used = new Set(excludeIds);

  const dueAll = dueQuestions().filter(d => secili.has(d.q.subjectId) && !used.has(d.q.id)
    && (d.kind === 'review' || (d.srs.lapses || 0) < SRS_LEECH));
  const due = dueMix(dueAll, Math.floor(count * dueShare(dueAll, false)));
  due.forEach(d => used.add(d.q.id));

  const sayac = {
    hedef: scope === 'core' ? KARMA_TIER_MIX_CORE : KARMA_TIER_MIX,
    t3Yedek: scope === 'core',
    alindi: { 1: 0, 2: 0, 3: 0, 4: 0 }, toplam: Math.max(1, count - due.length)
  };
  const adaylar = sid => {
    let c = candidatesOf(sid, used, scope);
    if (!c.length && scope === 'core') c = candidatesOf(sid, used, 'all');
    return c;
  };
  // Pay: sınav ağırlığıyla orantılı, kalan slot sırayla dağıtılır.
  const kalan = count - due.length;
  const agirlik = ids.map(id => ({ id, weight: (SUBJECTS.find(s => s.id === id) || {}).examQ || 1 }));
  const quota = ids.length === 1 ? new Map([[ids[0], kalan]]) : allocate(agirlik, kalan);
  const yeni = new Map();
  let butce = kalan;
  for (const id of ids) {
    const want = Math.min(quota.get(id) || 0, butce);
    if (!want) continue;
    const c = secByTier(adaylar(id), want, sayac, seenIds, scope);
    c.forEach(q => used.add(q.id));
    butce -= c.length;
    yeni.set(id, c);
  }
  // Payını dolduramayan dersin açığı, adayı kalan derslerden kapanır.
  for (let tur = 0; butce > 0 && tur < 3; tur++) {
    let eklendi = 0;
    for (const id of ids) {
      if (butce <= 0) break;
      const ek = secByTier(adaylar(id), 1, sayac, seenIds, scope);
      if (!ek.length) continue;
      used.add(ek[0].id); butce--; eklendi++;
      yeni.set(id, (yeni.get(id) || []).concat(ek));
    }
    if (!eklendi) break;
  }

  let out;
  if (ids.length > 1) {
    const groups = due.map(d => ({ subjectId: d.q.subjectId, items: [d.q], block: false }))
      .concat([...yeni].map(([subjectId, items]) => ({ subjectId, items, block: false })));
    out = interleave(groups);
  } else {
    // Tek derste interleave hepsini art arda dizer; tekrarları yeni sorulara yay.
    const n = yeni.get(ids[0]) || [];
    const d = due.map(x => x.q);
    out = [];
    const adim = d.length ? Math.max(1, Math.floor(n.length / d.length)) : Infinity;
    let i = 0;
    for (const q of n) { out.push(q); if (++i % adim === 0 && d.length) out.push(d.shift()); }
    out.push(...d);
  }
  return { questions: out.slice(0, count), due: due.length };
}

/**
 * Yanlış yapılan sorudan sonra aynı kuralın bir kardeşini döndürür.
 * Tercih sırası: aynı konu (topicId) → aynı ders. Yakın zamanda sorulanlar
 * (excludeIds) ve sorunun kendisi dışlanır. Aday yoksa null (pekiştirme yok,
 * uydurma yok).
 */
export function flowReinforce(q, excludeIds = new Set(), scope = 'core', opts = {}) {
  if (!q) return null;
  // Ders payı tavanı (bkz. FLOW_REINFORCE_MAX): bu ders son pencerede zaten
  // çok yer kapladıysa pekiştirme verilmez, akış kota düzenine geri döner.
  // Ders filtreli akışta (opts.dersFiltresi) tavan yok: dersi kullanıcı seçti,
  // tavan orada her yanlıştan sonraki pekiştirmeyi keserdi.
  const sonPencere = state().answers.slice(-FLOW_REINFORCE_WINDOW);
  if (!opts.dersFiltresi && sonPencere.filter(a => a.subjectId === q.subjectId).length > FLOW_REINFORCE_MAX) return null;
  const skip = new Set(excludeIds);
  skip.add(q.id);
  // 19 Eylül 2026 düzeltmesi. Eskiden havuz her zaman 'all' idi ve katman
  // gözetilmiyordu: çekirdek akışta bile kardeş soru çoğunlukla ileri havuz
  // bankasından (2.827 soru) ve çekirdek DIŞI ileri_adv'den geliyordu.
  // Yanlış oranı ~%45 olunca akışın ~%40'ı pekiştirmeydi; ölçüm (gerçek
  // veriyle 8 günlük simülasyon): akışın %30-40'ı T3 oldu, hedef %10'du,
  // HMGS benzeri %20 hedefin altında %10-15'te kaldı.
  // Şimdi: kapsam korunur, aynı konudan önce GÖRÜLMEMİŞ arşiv (T1),
  // sonra görülmemiş HMGS benzeri (T2), sonra görülmemiş ileri havuz (T3). Böylece
  // pekiştirme aynı zamanda kapsama işler: kardeş soru, zaten görülmesi
  // gereken bir HMGS sorusudur.
  let pool = q.topicId ? questionsOfTopic(q.topicId, scope) : [];
  if (!pool.length) pool = questionsOf(q.subjectId, scope);
  const cands = pool.filter(x => !skip.has(x.id));
  if (!cands.length) return null;
  const S = state();
  const seenIds = new Set(S.answers.map(a => a.qId));
  const now = new Date();
  // Görülmüş soru yalnız vadesi geldiyse pekiştirme olabilir (candidatesOf ile aynı kural).
  const rank = x => {
    const t = tierOf(x);
    if (!seenIds.has(x.id)) return t;                         // görülmemiş: T1..T4
    const r = S.srs[x.id];
    if (r && !isDue(r, now)) return null;
    return 4 + t;                                             // vadesi gelmiş (4 katman: +4 ile örtüşmez)
  };
  let best = Infinity, top = [];
  for (const x of cands) {
    const k = rank(x);
    if (k === null) continue;
    if (k < best) { best = k; top = [x]; }
    else if (k === best) top.push(x);
  }
  return shuffle(top)[0] || null;
}

/**
 * HMGS kapsamı: arşiv (T1), HMGS denemesi (T2) ve HMGS benzeri (T3)
 * sorulardan kaçı en az bir kez görüldü. Kullanıcı "hepsini göremedim bile"
 * dedi ve bunu ekranda hiçbir yer söylemiyordu. Yalnız OKUR.
 * 23 Eylül 2026: eskiden T2 (`similar`) hem deneme setini hem AI-benzeriyi
 * birlikte sayıyordu; üçe ayrıldı. `similar` alanı artık YALNIZ AI-benzeridir,
 * yeni `deneme` alanı YETKİ setini ayrı sayar — mevcut `.real`/`.similar`
 * okuyan ekranlar kırılmaz, yalnız `.similar`in anlamı daralır.
 */
export function hmgsCoverage() {
  const seen = new Set(state().answers.map(a => a.qId));
  const out = { 1: { seen: 0, total: 0 }, 2: { seen: 0, total: 0 }, 3: { seen: 0, total: 0 } };
  for (const q of questionById.values()) {
    const t = tierOf(q);
    if (t === TIER_ADV) continue;
    out[t].total++;
    if (seen.has(q.id)) out[t].seen++;
  }
  return { real: out[1], deneme: out[2], similar: out[3] };
}

/* ==========================================================================
   HMGS HARİTASI VE BAHİS (20 Eylül 2026, kullanıcı talimatı: "dopamin, akış,
   bırakmak istemeyeyim; seri yok, pop-up yok, patlama yok")
   --------------------------------------------------------------------------
   İki mekanik, ikisi de GERÇEK veriye bağlı, ikisi de kaybedilemez:

   HARİTA: arşiv + HMGS denemesi + HMGS benzeri (AI) sorular,
   hepsi bir arada (ileri havuz HARİÇ). Her kare bir soru, yeri sabit.
   Görülmemiş = boş, tekrar bekliyor = açık halka, oturmuş = dolu. Kare hiçbir
   zaman sönmez (seri mantığının tersi: gelmediğin gün hiçbir şey kaybolmaz).
   Sonlu, sınavla birebir örtüşen bir hedef; hedefe yaklaştıkça hız artar
   (goal gradient, Kivetz vd. 2006). 23 Eylül 2026'ya kadar yalnız T1+T2
   (gerçek + o zamanki birleşik T2) sayılıyordu; şimdi T1+T2+T3 (bkz.
   hmgsCoverage). Bu ekranlara henüz BAĞLI DEĞİL (yalnız engine.js içinde
   tanımlı), bu yüzden `.tier` alanının anlam genişlemesi hiçbir görünümü
   kırmıyor — bağlanınca tier 1/2/3 rozetleri ayrı ayrı ele alınmalı.

   BAHİS: şıkkı seçtikten sonra "eminim / sanırım / mantıkla". Dopamin
   ödülün kendisine değil ödül TAHMİN HATASINA tepki verir; emin olmadığın
   doğru ve emin olduğun yanlış en büyük sürprizi üretir. Pine vd. 2018
   (Nature Communications): emin olunan yanlışların bir hafta sonra
   doğruya dönme oranı %55,4, hiç emin olunmayanlarda %20,7 (hiperdüzeltme).
   En alt düzey ESKİ "Mantık" BAYRAĞININ YERİNE GEÇER (20 Eylül 2026, kullanıcı:
   "mantıkla geç zaten bahisle aynı, birleştirelim"): doğru çıksa bile tekrar
   sırasına girer, ama karar cevaptan ÖNCE verildiği için sonradan uydurulmuş
   değildir. Bu yüzden düzeyin adı "Salladım" değil "Mantıkla": kapsadığı şey
   "kuralı bilmiyordum, elemeyle/mantıkla buldum" — salt şans da buraya düşer.
   Cevaptan SONRA basılan Mantık rozeti akıştan kaldırıldı (tek karar noktası).
   ORTA düzey (Sanırım) bilinçli olarak logic:false: klavyede Enter'ın
   varsayılanı o, logic yapılsaydı alışkanlıkla geçilen her soru tekrar
   kuyruğuna düşer ve sınava 7 gün kala kapsam hedefi bozulurdu.
   ========================================================================== */

let _mapIndex = null;
/** T1+T2+T3 (ileri havuz HARİÇ) soruları ders ders, sabit sırayla (kare yeri değişmez). Önbellekli. */
function mapIndex() {
  if (_mapIndex && _mapIndex.size === questionById.size) return _mapIndex.rows;
  const by = new Map();
  for (const q of questionById.values()) {
    const t = tierOf(q);
    if (t === TIER_ADV) continue;
    if (!by.has(q.subjectId)) by.set(q.subjectId, []);
    by.get(q.subjectId).push({ id: q.id, tier: t });
  }
  const order = SUBJECTS.map(s => s.id);
  const rows = [...by.entries()]
    .sort((a, b) => {
      const ia = order.indexOf(a[0]), ib = order.indexOf(b[0]);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    })
    .map(([subjectId, list]) => ({
      subjectId,
      ids: list.sort((a, b) => a.tier - b.tier || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    }));
  _mapIndex = { size: questionById.size, rows };
  return rows;
}

/** Tek kare durumu: 'bos' | 'acik' | 'yandi'. */
export function tileState(qId, lastOk = null, S = state()) {
  const r = S.srs[qId];
  if (lastOk === null) {
    let seen = false;
    for (let i = S.answers.length - 1; i >= 0; i--) {
      if (S.answers[i].qId === qId) { seen = true; lastOk = S.answers[i].ok && !S.answers[i].logicGuess; break; }
    }
    if (!seen) return 'bos';
  }
  // v4: yoklama bekleyen doğru soru YANIK kalır; açık kare yalnız yanlıştan
  // sonra öğrenme adımındaki sorudur.
  if (r && isRelearning(r)) return 'acik';
  return lastOk ? 'yandi' : 'acik';
}

/**
 * Bütün harita. Yalnız OKUR.
 * @returns {{rows:Array<{subjectId,total,lit,open,tiles:Array<{id,tier,s}>}>, total, lit, open}}
 */
export function hmgsMap() {
  const S = state();
  const last = new Map();
  for (const a of S.answers) last.set(a.qId, a.ok && !a.logicGuess);
  let total = 0, lit = 0, open = 0;
  const rows = mapIndex().map(row => {
    let rl = 0, ro = 0;
    const tiles = row.ids.map(({ id, tier }) => {
      const s = last.has(id) ? tileState(id, last.get(id), S) : 'bos';
      if (s === 'yandi') rl++; else if (s === 'acik') ro++;
      return { id, tier, s };
    });
    total += tiles.length; lit += rl; open += ro;
    return { subjectId: row.subjectId, total: tiles.length, lit: rl, open: ro, tiles };
  });
  return { rows, total, lit, open };
}

/** Bir dersin harita satırı (akış içinde, cevaptan sonra çizilir). */
export function hmgsMapRow(subjectId) {
  return hmgsMap().rows.find(r => r.subjectId === subjectId) || null;
}

export const CONF = {
  sure:  { key: 'sure',  label: 'Eminim',   logic: false },
  think: { key: 'think', label: 'Sanırım',  logic: false },
  guess: { key: 'guess', label: 'Mantıkla', logic: true },
  hint:  { key: 'hint',  label: 'İpucuyla', logic: true }
};

/**
 * Bahis isabeti (kalibrasyon). Cevap satırlarındaki `conf` alanını okur.
 * @returns {{sure:{n,ok}, think:{n,ok}, guess:{n,ok}}}
 */
export function calibration(rows) {
  const out = { sure: { n: 0, ok: 0 }, think: { n: 0, ok: 0 }, guess: { n: 0, ok: 0 } };
  for (const r of rows || []) {
    if (!r || !out[r.conf]) continue;
    out[r.conf].n++; if (r.ok) out[r.conf].ok++;
  }
  return out;
}

/**
 * Bu sorunun bir önceki cevabından bu yana kaç cevap geçti (şimdiki cevap
 * zaten kaydedilmişse onu saymaz). Görülmemişse null. "12 soru önce yanlış
 * yapmıştın, şimdi oturdu" cümlesi için.
 */
export function answersSincePrev(qId) {
  const A = state().answers;
  let seenCurrent = false;
  for (let i = A.length - 1; i >= 0; i--) {
    if (A[i].qId !== qId) continue;
    if (!seenCurrent) { seenCurrent = true; continue; }
    return A.length - 1 - i - 1;
  }
  return null;
}

/**
 * Akış skoru 0–1. Uydurma XP değil, Csikszentmihalyi'nin akış tanımının
 * (net hedef + zorluk≈beceri + anında geri bildirim) sayısal karşılığı:
 *   score = doğruluk(son N) × tempo faktörü × kesintisizlik faktörü
 * Doğruluk ana taşıyıcı; tempo ve kesintisizlik akışı inceltir ama ezmez.
 * @param {Array|null} rows  Cevap kayıtları; null ise state().answers okunur.
 */
export function flowScore(rows = null) {
  const all = rows == null ? state().answers : rows;
  if (!all || !all.length) return { score: 0, acc: 0, tempo: 0, continuity: 1, label: 'idle', n: 0 };

  const last = all.slice(-FLOW_WINDOW);
  const acc = last.filter(r => r.ok).length / last.length;

  const secs = last.map(r => (r.ms || 0) / 1000).filter(s => s > 0.5 && s < 900);
  const med = median(secs);
  const tempo = med > 0 ? Math.min(1, TARGET_SEC / med) : 0;

  let continuity = 1;
  if (last.length >= 3) {
    let fast = 0, gaps = 0;
    for (let i = 1; i < last.length; i++) {
      const dt = (new Date(last[i].at).getTime() - new Date(last[i - 1].at).getTime()) / 1000;
      if (Number.isFinite(dt) && dt >= 0) { gaps++; if (dt <= FLOW_GAP_SEC) fast++; }
    }
    continuity = gaps ? fast / gaps : 1;
  }

  const score = Math.max(0, Math.min(1, acc * (0.6 + 0.4 * tempo) * (0.75 + 0.25 * continuity)));

  let label;
  if (score >= 0.72) label = 'Akışta';
  else if (score >= 0.5) label = 'Odaklan';
  else if (score >= 0.3) label = 'Isınıyor';
  else label = 'Mola ver';

  return { score, acc, tempo, continuity, label, n: last.length };
}

/**
 * Akış içi yetkinlik anı: bir kural günler sonra da hatırlandı (aralıklı
 * yoklamada doğru). Dekoratif rozet değil, ölçülen bir şey.
 */
export function flowMilestone(sched) {
  if (!sched) return null;
  if (sched.kind === 'hatirladi' && sched.gecen >= 2) return `${sched.gecen} gün sonra da yerinde`;
  return null;
}

/* ==========================================================================
   SÜRELER VE PARASAL SINIRLAR HAP SETİ (SINAVIN %12'Sİ)
   Sınav analizinde ölçülen ~%12'lik süre ve parasal sınır sorularını
   doğrudan hedefler. Soru kökünde veya etiketlerinde süre, zaman, faiz
   veya parasal eşik geçen soruları seçer.
   ========================================================================== */

const DEADLINE_PATTERN = /\b(\d+)\s*(gün|gun|hafta|ay|yıl|yil|lira|tl|saat|dakika)\b|senetle\s+ispat|istinaf\s+sınırı|temyiz\s+sınırı|parasal\s+sınır|hak\s+düşürücü\s+süre|zamanaşımı|yasal\s+faiz|temerrüt\s+faizi|kaç\s+(gün|gun|ay|yıl|yil|hafta|saat)|hangi\s+süre|ne\s+kadar\s+süre|kaç\s+yaş|kaç\s+kişi|kaç\s+üye|oranı\s+kaçtır/i;
const DEADLINE_TAGS = new Set(['sure', 'zamanasimi', 'hak_dusurucu', 'sinir', 'parasal', 'oran', 'faiz', 'sureler']);

export function isDeadlinesQuestion(q) {
  if (!q) return false;
  const tags = Array.isArray(q.tags) ? q.tags : [];
  if (tags.some(t => DEADLINE_TAGS.has(String(t).toLowerCase()))) return true;
  return DEADLINE_PATTERN.test(q.stem || '');
}

export function buildDeadlinesSet(count = 20) {
  const S = state();
  const seen = new Set(S.answers.filter(a => a.ok).map(a => a.qId));
  const pool = [...questionById.values()].filter(isDeadlinesQuestion);

  // HMGS malzemesi önce (arşiv + HMGS benzeri), ileri havuz
  // yalnız HMGS süre soruları bittiğinde. Sıra: taze HMGS → görülmüş HMGS →
  // taze ileri havuz → görülmüş ileri havuz.
  const hmgs = q => tierOf(q) !== TIER_ADV;
  const fresh = pool.filter(q => !seen.has(q.id));
  const rest = pool.filter(q => seen.has(q.id));

  const picked = shuffle(fresh.filter(hmgs)).concat(shuffle(rest.filter(hmgs)),
    shuffle(fresh.filter(q => !hmgs(q))), shuffle(rest.filter(q => !hmgs(q)))).slice(0, count);

  const planMap = new Map();
  picked.forEach(q => planMap.set(q.subjectId, (planMap.get(q.subjectId) || 0) + 1));
  const plan = [...planMap.entries()]
    .map(([id, n]) => ({ id, name: (SUBJECTS.find(s => s.id === id) || {}).name || id, n }))
    .sort((a, b) => b.n - a.n);

  return { questions: picked, plan, totalPool: pool.length };
}
