/* ==========================================================================
   rota.js — GÜNÜN ROTASI (Bugün ekranının karar motoru)
   ----------------------------------------------------------------------
   Eski pregel.js'in yerine geçer. Oradaki üç sabit (başlangıç günü
   16 Eylül, "11 günlük plan", 451 soruluk toplam hedef) ölçüm değildi:
   451 soru ilk günlerde aşıldı, günlük hedef 30'a kelepçelendi ve
   "Bugünkü akışı başlat" düğmesi ekrandaki ders bloklarını hiç okumadan
   genel akışı açıyordu. Plan görünüyordu ama hiçbir şeyi yönetmiyordu.

   BU MODÜL NE YAPAR
   Her render'da ham veriden (cevap günlüğü, tekrar kuyruğu, denemeler,
   saat, sınava kalan gün) günün SIRALI adım listesini kurar. İlk
   bitmemiş adım Bugün ekranının kahramanıdır; kullanıcı ne yapacağına
   karar vermez, sıradakine basar.

   KARAR İLKELERİ (son sürüm, 23 Eylül 2026 akşam, kullanıcıyla birlikte)
     1. Yarım deneme varsa ona dön.
     2. Her gün bir tam deneme (sınav günü hariç). Saate bağlı değil: 10:15
        yalnız öneri, geç kalkılan gün deneme yanmaz. Kâğıt: en az görülmüş.
     3. Dünkü denemenin yanlış, boş ve kuşkulu soruları (tekrar ertesi gün).
     4. KONU ONARIMI: yanlışlar tek tek önüne atılmaz. Yalnız gerçek HMGS
        ve YETKİ denemesi yanlışları sayılır; her biri konusuna bağlanır ve
        o konudan önce 4 KARDEŞ soru, sonra yanlışın kendisi gelir. Önce
        kural farklı kılıklarda yeniden kurulur, sonra asıl soru o kuralın
        oturup oturmadığını sınar (aynı soruyu tekrar etmek cevabın harfini
        ezberletir, kuralı değil). Aynı anda en çok 3 konu açık; biri bitince
        sıradaki gelir. Hâkimlik ve HMGS benzeri yanlışları akışın içinde döner.
     5. Süreler ve sayılar (son 4 gün).
     6. Akış: sonsuz.

   TAVAN YOK: sınırlı adımlar içerikleri kadardır; liste bitince kahraman
   akıştır ve akışın sonu yoktur. Ne kadar çözülürse o kadar.

   SAYILAR KAYMAZ: her adımın "planlanan" değeri "bugün yapılan + şu an
   kalan" olarak kurulur; cevap verdikçe yapılan artar, kalan azalır,
   toplam aynı kalır. Ayrı bir plan kaydı tutmaya gerek yok.
   ========================================================================== */
/* © 2026 Yusuf GÜNAY — Tüm Hakları Saklıdır / All Rights Reserved.
   Bu dosya HMGS projesinin tescilli kaynak kodudur. İzinsiz kopyalama, türetme
   veya yeniden yayınlama yasaktır. Lisans: depo kökündeki LICENSE dosyası. */

import { questionById, pastExamList, pastExamQuestions, aiQuestions, tierOf, topicById, topicsOf, questionsOfTopic, questionsOf, SUBJECTS, SUBJECT_BY_ID, subjectName, shuffle, TIER_REAL, TIER_DENEME, TIER_AI, TIER_ADV, aiModelRank } from './data.js';
import { state, todayKey, lastExam, EXAM_DATE, hapTaze } from './store.js';
import { dueQuestions, leechQuestions, karmaWeights, isDeadlinesQuestion, BOXES } from './engine.js';
import { denemeLabel, arsivLabel } from './labels.js';
import { HAP } from './hap-data.js';
import { denemeAraligi, koc } from './koc.js';
import { adhdSettings } from './adhd.js';

/* ---------- ayarlar (ölçekler, sabit takvim değil) ---------- */

export const ROTA = {
  KAPASITE_VARSAYILAN: 120,
  KAPASITE_MIN: 60,
  KAPASITE_MAX: 240,
  GECMIS_GUN: 7,            // kapasite medyanı kaç günden
  AKTIF_GUN_ESIGI: 15,      // bir gün "çalışılmış" sayılsın diye en az cevap
  SRS_TAVAN: 40,            // normal günde tek oturumluk tekrar tavanı
  SRS_TAVAN_SON_GUN: 40,
  SURE_SORU: 20,
  SURE_SORU_SON_GUN: 30,
  INATCI_TAVAN: 20,
  TEKRAR_TAVAN: 60,         // deneme tekrarı en çok bu kadar
  TEKRAR_TAVAN_SON_GUN: 30,
  TEKRAR_YAS_GUN: 3,        // deneme tekrarı kaç gün geçerli
  DENEME_SAAT: '10:15',
  SON_GUN_KAPANIS: 21,      // sınavdan önceki akşam
  GECE_KAPANIS: 23
};

/* ---------- tarih yardımcıları ---------- */

function localKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const g = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${g}`;
}

/** Cevap/deneme kaydının günü. store.todayKey ile AYNI ölçek (ISO tarih). */
const gunOf = iso => String(iso || '').slice(0, 10);

function gunFarki(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

function gunEkle(key, n) {
  const d = new Date(key + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const SINAV_GUNU = localKey(EXAM_DATE);

/**
 * Saat, çalışma gününe göre. Gece yarısını geçtiysek ama çalışma günü
 * (todayKey) henüz dönmediyse saat 24+ sayılır: 01:00 "gecenin biri"dir,
 * yeni günün sabahı değil.
 */
function calismaSaati(now, today) {
  const h = now.getHours() + now.getMinutes() / 60;
  return localKey(now) !== today && h < 12 ? h + 24 : h;
}

function median(xs) {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const onla = n => Math.round(n / 10) * 10;

/* ---------- ölçümler ---------- */

/** Son 7 günün gerçek temposu (deneme cevapları hariç). */
export function kapasite(today = todayKey()) {
  const byDay = new Map();
  for (const a of state().answers || []) {
    if (a.mode === 'exam') continue;
    const k = gunOf(a.at);
    byDay.set(k, (byDay.get(k) || 0) + 1);
  }
  const aktif = [];
  for (let i = 1; i <= ROTA.GECMIS_GUN; i++) {
    const n = byDay.get(gunEkle(today, -i)) || 0;
    if (n >= ROTA.AKTIF_GUN_ESIGI) aktif.push(n);
  }
  if (!aktif.length) return { n: ROTA.KAPASITE_VARSAYILAN, olculen: false, gun: 0 };
  const n = Math.max(ROTA.KAPASITE_MIN, Math.min(ROTA.KAPASITE_MAX, onla(median(aktif))));
  return { n, olculen: true, gun: aktif.length };
}

/** Bugünün cevapları, hangi kapıdan girildiyse ona göre sayılır. */
function bugunSayac(today) {
  const c = { akis: 0, srs: 0, sure: 0, inatci: 0, odev: 0, odevKonu: {}, onYoklama: {}, onYoklamaIds: new Set(), konuTest: {}, konu: {}, konuYeni: {}, pratikBugun: 0, toplam: 0, dogru: 0 };
  for (const a of state().answers || []) {
    if (gunOf(a.at) !== today || a.mode === 'exam') continue;
    c.toplam++;
    if (a.ok) c.dogru++;
    const isPretest = typeof a.set === 'string' && a.set.startsWith('konu:onyoklama:');
    if (isPretest) {
      const tid = a.set.slice('konu:onyoklama:'.length);
      c.onYoklama[tid] = (c.onYoklama[tid] || 0) + 1;
      if (a.qId) c.onYoklamaIds.add(a.qId);
    } else if (a.mode === 'flow') {
      c.akis++;
    } else if (a.mode === 'review' || a.set === 'srs') {
      c.srs++;
    } else if (a.set === 'sure' || a.set === 'deadlines') {
      c.sure++;
    } else if (a.set === 'inatci') {
      c.inatci++;
    } else if (typeof a.set === 'string' && a.set.startsWith('konu:')) {
      const k = a.set.slice(5);
      c.konu[k] = (c.konu[k] || 0) + 1;
      if ((a.attempt || 1) === 1) c.konuYeni[k] = (c.konuYeni[k] || 0) + 1;
    } else if (a.set === 'odev') {
      c.odev++;
      if (a.topicId) c.odevKonu[a.topicId] = (c.odevKonu[a.topicId] || 0) + 1;
    }
    if (!isPretest && a.topicId && a.mode !== 'flow' && !(typeof a.set === 'string' && a.set.startsWith('konu:'))) {
      c.konuTest[a.topicId] = (c.konuTest[a.topicId] || 0) + 1;
    }
  }
  for (const dr of state().drills || []) {
    if (gunOf(dr.at) === today) c.pratikBugun++;
  }
  return c;
}

/** Son denemenin tekrar havuzu (yanlış, boş, kuşkulu) ve kalanı. */
export function denemeTekrari(today = todayKey()) {
  const ex = lastExam();
  if (!ex || !Array.isArray(ex.repeatIds) || !ex.repeatIds.length) return null;
  const yas = gunFarki(gunOf(ex.at), today);
  if (yas > ROTA.TEKRAR_YAS_GUN) return null;
  const sonra = new Set((state().answers || [])
    .filter(a => a.mode !== 'exam' && String(a.at) > String(ex.at))
    .map(a => a.qId));
  const ids = ex.repeatIds.filter(id => questionById.has(id));
  const kalan = ids.filter(id => !sonra.has(id));
  return { ex, yas, toplam: ids.length, kalanIds: kalan };
}

/** Hâlâ mezun olmamış inatçı sorular (3+ kez takılan). */
export function inatcilar() {
  // HMGS soruları önce; ileri havuzndaki inatçılar listenin sonunda.
  const l = leechQuestions().filter(d => (d.srs.box || 0) < BOXES.length).map(d => d.q);
  return l.filter(q => tierOf(q) !== TIER_ADV).concat(l.filter(q => tierOf(q) === TIER_ADV));
}

/**
 * KONU ÖDEVLERİ — Takip koçunun dış betiğe bağlı ödevlerinin yerine.
 * Eskisi /api/claude-tasks'tan çekiliyordu; betik çalışmayınca sekme boş
 * kalıyordu. Artık ödev Stüdyo'nun kendi cevap günlüğünden çıkar:
 *
 *   puan = sınavdaki soru payı × hata oranı × güven × kalan malzeme
 *
 * Yalnız DÜNE KADARKİ cevaplara bakılır; böylece gün içinde çözdükçe liste
 * kaymaz, bugünün ödevi bugün sabit kalır. En fazla 3 konu, her biri 8 soru:
 * "çok ödev" korkusu yok, biten konunun yerine yarın yenisi gelir.
 * Konu, en az 3 kez çözülmüş ve hata oranı %35'in üstündeyse aday olur;
 * aynı dersten en fazla bir konu seçilir.
 */
export function konuOdevleri(today = todayKey(), adet = 3, soru = 8) {
  const agg = new Map();
  for (const a of state().answers || []) {
    if (!a.topicId || gunOf(a.at) >= today) continue;
    const r = agg.get(a.topicId) || { n: 0, yanlis: 0 };
    r.n++; if (!a.ok) r.yanlis++;
    agg.set(a.topicId, r);
  }
  const out = [];
  for (const [topicId, r] of agg) {
    const t = topicById.get(topicId);
    if (!t || r.n < 3) continue;
    const oran = r.yanlis / r.n;
    if (oran < 0.35) continue;
    const havuz = questionsOfTopic(topicId, 'core').filter(q => tierOf(q) !== TIER_ADV);
    if (havuz.length < 4) continue;
    const examQ = (SUBJECT_BY_ID.get(t.subjectId) || {}).examQ || 3;
    const guven = Math.min(1, r.n / 6);
    out.push({
      topicId, subjectId: t.subjectId,
      baslik: String(t.title || '').replace(/^\s*\d+\.\s*/, ''),
      ders: subjectName(t.subjectId),
      oran, n: r.n, soru: Math.min(soru, havuz.length),
      puan: examQ * oran * guven
    });
  }
  // Ders başına tek konu: üç ödev aynı derse yığılmasın, açık dağılsın.
  const dersler = new Set();
  return out.sort((a, b) => b.puan - a.puan)
    .filter(o => !dersler.has(o.subjectId) && dersler.add(o.subjectId))
    .slice(0, adet);
}

/* ---------- KONU ONARIMI ---------- */

export const ONARIM = { KARDES: 4, YANLIS_MAX: 3, ACIK_KONU: 3 };

/** Onarım listesine girecek yanlış: yalnız gerçek HMGS ve YETKİ denemesi. */
export const onarimYanlisi = q => { const t = tierOf(q); return t === TIER_REAL || t === TIER_DENEME; };

/** Sorunun onarım grubu: konusu varsa konu, yoksa (YETKİ sorularının çoğu) ders. */
function grupAnahtari(q) {
  return q.topicId && topicById.has(q.topicId) ? 't:' + q.topicId : 'd:' + q.subjectId;
}

function grupAdi(k) {
  if (k.startsWith('t:')) {
    const t = topicById.get(k.slice(2));
    return { baslik: String(t?.title || 'Konu').replace(/^\s*\d+\.\s*/, ''), subjectId: t?.subjectId };
  }
  const sid = k.slice(2);
  return { baslik: subjectName(sid) + ' · karışık', subjectId: sid };
}

/** Grubun kardeş soru havuzu: kesin hiyerarşi (T1 Gerçek HMGS > T2 Deneme Setleri > T3 AI > T4 İleri). */
function kardesHavuzu(k, haric) {
  const gorulen = new Set((state().answers || []).map(a => a.qId));
  const liste = k.startsWith('t:') ? questionsOfTopic(k.slice(2), 'all') : questionsOf(k.slice(2), 'all');
  const aday = liste.filter(q => !gorulen.has(q.id) && !haric.has(q.id));

  const t1 = shuffle(aday.filter(q => tierOf(q) === TIER_REAL));
  const t2 = shuffle(aday.filter(q => tierOf(q) === TIER_DENEME));
  const t3 = aday.filter(q => tierOf(q) === TIER_AI).sort((a, b) => aiModelRank(a) - aiModelRank(b));
  const t4 = shuffle(aday.filter(q => tierOf(q) === TIER_ADV));

  // Eğer bu konuda görülmemiş Gerçek HMGS veya Deneme Seti kalmadıysa,
  // doğrudan AI sorusuna atlamak yerine aynı dersin henüz görülmemiş Gerçek HMGS ve Deneme Seti sorularına bak:
  if (!t1.length && !t2.length && k.startsWith('t:')) {
    const topic = topicById.get(k.slice(2));
    if (topic && topic.subjectId) {
      const subjectAday = questionsOf(topic.subjectId, 'all').filter(q => !gorulen.has(q.id) && !haric.has(q.id));
      const subjT1 = shuffle(subjectAday.filter(q => tierOf(q) === TIER_REAL));
      const subjT2 = shuffle(subjectAday.filter(q => tierOf(q) === TIER_DENEME));
      if (subjT1.length || subjT2.length) {
        return subjT1.concat(subjT2);
      }
    }
  }

  return t1.concat(t2, t3, t4);
}

/**
 * Bugünün konu onarım grupları, önem sırasıyla.
 * puan = dersin sınav payı × (1 + bekleyen yanlış) × (0,5 + konudaki hata oranı)
 * Bugün başlanmış grup, yanlışları bitse de bitene kadar listede kalır.
 */
export function konuOnarimi(today = todayKey()) {
  // v4: yalnız öğrenme adımındaki YANLIŞLAR. Vadesi gelen aralıklı yoklama
  // (doğru bilinen soru) onarım değil, akışın tekrar payında döner.
  const due = dueQuestions().filter(d => d.kind === 'relearn' && onarimYanlisi(d.q));
  const gruplar = new Map();
  const grup = k => {
    if (!gruplar.has(k)) gruplar.set(k, { key: k, yanlislar: [], n: 0, hata: 0 });
    return gruplar.get(k);
  };
  due.forEach(d => grup(grupAnahtari(d.q)).yanlislar.push(d.q));

  // Bugün açılmış gruplar (cevap kaydındaki set etiketinden) listede kalır.
  const c = bugunSayac(today);
  Object.keys(c.konu).forEach(k => grup(k));

  // Konu isabeti: HMGS/YETKİ cevaplarından.
  for (const a of state().answers || []) {
    const q = questionById.get(a.qId);
    if (!q || !onarimYanlisi(q)) continue;
    const g = gruplar.get(grupAnahtari(q));
    if (!g) continue;
    g.n++; if (!a.ok) g.hata++;
  }

  const out = [];
  for (const g of gruplar.values()) {
    const ad = grupAdi(g.key);
    const examQ = (SUBJECT_BY_ID.get(ad.subjectId) || {}).examQ || 3;
    const yapilan = c.konu[g.key] || 0;
    const kardesYapilan = c.konuYeni[g.key] || 0;
    const yanlisSayi = Math.min(ONARIM.YANLIS_MAX, g.yanlislar.length);
    const kardesKalan = Math.max(0, ONARIM.KARDES - kardesYapilan);
    const kardesVar = Math.min(kardesKalan, kardesHavuzu(g.key, new Set(g.yanlislar.map(q => q.id))).length);
    const plan = yapilan + yanlisSayi + kardesVar;
    if (plan === 0) continue;
    const oran = g.n ? g.hata / g.n : 1;
    out.push({
      key: g.key, baslik: ad.baslik, subjectId: ad.subjectId, ders: subjectName(ad.subjectId),
      yanlis: g.yanlislar.length, yanlisSet: yanlisSayi, kardes: kardesVar,
      oran, n: g.n, plan, yapilan,
      basladi: yapilan > 0,
      puan: examQ * (1 + g.yanlislar.length) * (0.5 + oran)
    });
  }
  return out.sort((a, b) => (b.basladi - a.basladi) || (b.puan - a.puan));
}

/** main.js için: grubun seansı. Önce kardeşler (kuralı kur), en sonda yanlışlar (sına). */
export function konuSetSorulari(key) {
  const due = dueQuestions().filter(d => d.kind === 'relearn' && onarimYanlisi(d.q) && grupAnahtari(d.q) === key).map(d => d.q)
    .slice(0, ONARIM.YANLIS_MAX);
  const c = bugunSayac(todayKey());
  const kardesKalan = Math.max(0, ONARIM.KARDES - (c.konuYeni[key] || 0));
  const kardes = kardesHavuzu(key, new Set(due.map(q => q.id))).slice(0, kardesKalan);
  return kardes.concat(due);
}

/**
 * Tam prova için en az "kirlenmiş" kâğıt. Daha önce çözülmüş sorularla
 * yapılan deneme netini şişirir; ölçtüğümüz şey hafıza olur, sınav değil.
 * Gerçek arşiv sınav kâğıdı küçük bir öncelik alır (dil ve kurgu birebir sınav).
 */
export function denemeSecimi() {
  const S = state();
  const gorulen = new Set((S.answers || []).map(a => a.qId));
  const yapilan = new Set((S.exams || []).map(e => e.real).filter(Boolean));
  const secenek = [];
  for (const r of pastExamList()) {
    const qs = pastExamQuestions(r.id);
    if (qs.length < 100) continue;
    const g = qs.filter(q => gorulen.has(q.id)).length / qs.length;
    secenek.push({ kind: 'real', source: r.id, label: r.label, n: qs.length, gorulen: g, yapildi: yapilan.has(r.id) });
  }
  // Deneme kâğıtları (ör. Deneme 1): arşiv sınavı değil ama
  // tam, blueprint'e sadık 120 soruluk kâğıt. Kaynak kimliği "deneme" içeren
  // ve en az 100 sorusu olan her kaynak bir aday kâğıttır.
  const kagit = new Map();
  for (const q of questionById.values()) {
    if (q.category === 'Çıkmış Sorular' || !/deneme/i.test(String(q.source || ''))) continue;
    if (!kagit.has(q.source)) kagit.set(q.source, []);
    kagit.get(q.source).push(q);
  }
  for (const [src, qs] of kagit) {
    if (qs.length < 100) continue;
    const g = qs.filter(q => gorulen.has(q.id)).length / qs.length;
    secenek.push({ kind: 'set', source: src, label: kagitAdi(src, qs[0]), n: qs.length, gorulen: g, yapildi: yapilan.has(src) });
  }
  const ai = aiQuestions();
  if (ai.length >= 120) {
    const g = ai.filter(q => gorulen.has(q.id)).length / ai.length;
    secenek.push({ kind: 'ai', label: 'Yapay Zeka Denemesi', n: 120, gorulen: g, yapildi: yapilan.has('ai_hmgs') });
  }
  const cekirdek = [...questionById.values()].filter(q => tierOf(q) !== TIER_ADV);
  if (cekirdek.length >= 120) {
    const g = cekirdek.filter(q => gorulen.has(q.id)).length / cekirdek.length;
    secenek.push({ kind: 'karma', label: 'Karma deneme', n: 120, gorulen: g, yapildi: false });
  }
  if (!secenek.length) return null;
  const maliyet = o => o.gorulen + (o.yapildi ? 1 : 0) - (o.kind === 'real' ? 0.1 : 0);
  // Eşitlikte en yeni kâğıt: son sınavların biçimi bir sonrakine en yakın olanı.
  return secenek.sort((a, b) => (maliyet(a) - maliyet(b)) || (yeniligi(b) - yeniligi(a)))[0];
}

/** Kaynak ID'den oturum-duyarlı görünen ad üretir. */
function kagitAdi(src, q) {
  if (/deneme/i.test(src)) return denemeLabel(src);
  if (/^hmgs_/i.test(src)) return arsivLabel(src);
  return (q && q.category) || src;
}

/** Bir kaynağın soruları, kâğıttaki orijinal sırasıyla (rota başlatıcısı için). */
export function kagitSorulari(src) {
  return [...questionById.values()].filter(q => q.source === src)
    .sort((a, b) => (a.qNumber || 0) - (b.qNumber || 0));
}

const AYLAR = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
/** Kâğıdın tarihi (yıl×12 + ay); bilinmiyorsa 0. Etiketten okunur: "HMGS Nisan 2026". */
function yeniligi(o) {
  const t = String(o.label || '').toLocaleLowerCase('tr-TR');
  const y = t.match(/20\d\d/);
  if (!y) return 0;
  const ay = AYLAR.findIndex(a => t.includes(a));
  return Number(y[0]) * 12 + Math.max(0, ay);
}

/** Net riski en yüksek dersler (akış gerekçesi için; karma motoruyla aynı kaynak). */
function riskliDersler(n = 3) {
  return karmaWeights()
    .filter(r => r.weight > 0)
    .sort((a, b) => b.netRiskte - a.netRiskte)
    .slice(0, n)
    .map(r => ({ id: r.id, name: r.name, acc: r.seen >= 5 ? r.acc : null, netRiskte: r.netRiskte }));
}


/* ==========================================================================
   BİLİMSEL GÜNLÜK REÇETE MOTORU (v3.0)
   --------------------------------------------------------------------------
   Hakemli öğrenme bilimi dayanakları:
   1. Ön Yoklama (Pan & Sana 2021, n=1.573; PMC12292081 2025, d=0.69-1.29):
      Yeni konuyu okumadan önce 3 tahmin sorusu çözmek okuma sırasında seçici
      dikkati ve 48 saatlik kalıcılığı belirgin biçimde yükseltir.
   2. Bloklama -> Harmanlama (Carvalho & Goldstone 2015, 2017; Rohrer vd. 2020;
      Yan, Bjork & Bjork 2017): Şema önce tek konuda bloklu kurulur (Oku +
      konu testi), ardından dersler arası ayrım harmanlanmış Karma Akışta eğitilir.
   3. %85 Optimal Zorluk Kuralı (Wilson vd. 2019, Nature Communications):
      Son 60 sorudaki gerçek isabete göre bloklu/harmanlanmış oranı uyarlanır.
   4. Aralıklı Konu Tazeleme / Successive Relearning (Rawson & Dunlosky 2022;
      Cepeda vd. 2008): Okunan 133 konu 3 -> 10 -> 25 -> 45 gün aralıklarla
      "Önce Hatırla" (boşluklu) olarak geri çağrılır.
   5. Enerji Modları + Yapılandırılmış Mikro-Mola (Biwer vd. 2023, BJEP;
      Albulescu vd. 2022, PLOS ONE; Barkley 2012): Hafif / Dengeli / Yoğun
      seçimi ADHD gün içi enerji dalgalanmasını korur; edinme ile harmanlama
      blokları arasına 5 dk ekrandan kalkma ayracı koyar (kilit yok).
   ========================================================================== */

export const TEMPO_MODLARI = Object.freeze({
  hafif:   { id: 'hafif',   ad: 'Hafif',   etiket: '~30 dk', onYoklama: 0, konuSoru: 6,  onarimMax: 0, tazele: false, akisCarpan: 0.55, akisMin: 15, akisMax: 20, kart: 3,  pratik: false, denemeGoster: false },
  dengeli: { id: 'dengeli', ad: 'Dengeli', etiket: '~60 dk', onYoklama: 3, konuSoru: 10, onarimMax: 1, tazele: true,  akisCarpan: 1.00, akisMin: 20, akisMax: 40, kart: 5,  pratik: false, denemeGoster: true  },
  yogun:   { id: 'yogun',   ad: 'Yoğun',   etiket: '~95 dk', onYoklama: 3, konuSoru: 12, onarimMax: 2, tazele: true,  akisCarpan: 1.35, akisMin: 35, akisMax: 55, kart: 10, pratik: true,  denemeGoster: true  }
});

/** Aralıklı konu tazeleme takvimi (gün): ziyaret sayısına göre genişleyen aralık. */
export const KONU_ARALIK = [3, 10, 25, 45];

const KISA_DERS = {
  medeni_hukuk: 'Medeni', borclar_hukuku: 'Borçlar', hmk: 'HMK', ticaret_hukuku: 'Ticaret',
  ceza_hukuku: 'Ceza', anayasa_hukuku: 'Anayasa', idare_hukuku: 'İdare', icra_iflas: 'İcra',
  cmk: 'CMK', is_hukuku: 'İş', vergi_hukuku: 'Vergi', vergi_usul: 'VUK',
  milletlerarasi_hukuk: 'Milletlerarası', mohuk: 'MÖHUK', avukatlik: 'Avukatlık',
  anayasa_yargisi: 'AYM', iyuk: 'İYUK', hukuk_felsefesi: 'Felsefe',
  hukuk_tarihi: 'Hukuk Tarihi', genel_kamu: 'Genel Kamu'
};

/** Ders -> dinamik vaka simülatörü eşlemesi (views/pratik.js GENERATORS kimlikleri). */
const DERS_SIMULATOR = {
  medeni_hukuk:   { gen: 'miras',        ad: 'Miras payı simülatörü' },
  borclar_hukuku: { gen: 'kira',         ad: 'Kira tahliye ve süre simülatörü' },
  ticaret_hukuku: { gen: 'ciro',         ad: 'Kıymetli evrak ve ciro simülatörü' },
  hmk:            { gen: 'hmk_sure',     ad: 'HMK süre hesaplayıcı' },
  icra_iflas:     { gen: 'icra',         ad: 'İcra takip ve itiraz simülatörü' },
  ceza_hukuku:    { gen: 'ceza_suc',     ad: 'Ceza suçu unsurları simülatörü' }
};

function temizKonuAdi(s) {
  return String(s || '')
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/\s*\([^)]*\bm\.\s*\d[^)]*\)\s*$/i, '')
    .trim();
}

function konuOkumaDk(t, sadeMi = false) {
  if (!t) return sadeMi ? 4 : 10;
  let metin = '';
  const D = !sadeMi && t.derin && Array.isArray(t.derin.bolumler) && t.derin.bolumler.length ? t.derin : null;
  if (D) {
    metin += (D.kanca || '') + ' ' + (D.sinavRontgeni || []).join(' ');
    for (const b of D.bolumler) {
      metin += ' ' + (b.b || '') + ' ' + (b.m || '') + ' ' + (b.karistirma || '') + ' ' + (b.ornekler || []).join(' ');
    }
    for (const g of (D.baglantilar || [])) metin += ' ' + (g.etiket || '') + ' ' + (g.aciklama || '');
    for (const z of (D.zihinTuru || [])) metin += ' ' + (z.s || '') + ' ' + (z.c || '');
  } else if (t.sade) {
    const S = t.sade;
    metin += (S.giris || '') + ' ' + (S.akil || '') + ' ' + (S.tuzak || []).join(' ');
    for (const b of (S.bloklar || [])) metin += ' ' + (b.b || '') + ' ' + (b.m || '') + ' ' + (b.o || '');
  }
  const kelime = metin.trim().split(/\s+/).filter(Boolean).length;
  if (!kelime) return sadeMi ? 4 : 10;
  return sadeMi
    ? Math.max(3, Math.min(8, Math.round(kelime / 185)))
    : Math.max(5, Math.min(25, Math.round(kelime / 185)));
}

/**
 * Wilson vd. (2019, Nature Communications) %85 Optimal Zorluk kalibrasyonu.
 * Son 60 temiz (ipucu/mantık dışı) cevabın gerçek doğruluğunu ölçer.
 */
export function sonIsabetOlc() {
  const list = state().answers || [];
  let n = 0, ok = 0;
  for (let i = list.length - 1; i >= 0 && n < 60; i--) {
    const a = list[i];
    if (!a || a.logicGuess) continue;
    n++;
    if (a.ok) ok++;
  }
  if (n < 15) return { n, acc: null, bant: 'yeni', konuDelta: 0, akisCarpan: 1.0 };
  const acc = ok / n;
  if (acc < 0.65) return { n, acc, bant: 'zorlanma', konuDelta: 2,  akisCarpan: 0.85 };
  if (acc > 0.85) return { n, acc, bant: 'ustalik',  konuDelta: -2, akisCarpan: 1.15 };
  return { n, acc, bant: 'optimal', konuDelta: 0, akisCarpan: 1.0 };
}

/**
 * Beklenen Net-Getiri ROI puanlaması: her dersin kalan okuma yükü + sınav ağırlığı + net riski.
 */
export function dersNetGetiri() {
  const rec = state().topics || {};
  const kw = new Map(karmaWeights().map(r => [r.id, r]));
  const rows = [];
  for (const s of SUBJECTS) {
    const list = topicsOf(s.id);
    const toplam = list.length;
    const okunan = list.filter(t => !!rec[t.id]).length;
    const kalan = Math.max(0, toplam - okunan);
    const w = kw.get(s.id);
    const netRisk = w ? w.netRiskte : (s.examQ || 3) * 0.65;
    const devamlilik = okunan > 0 && kalan > 0 ? 1.35 : 1.0;
    const roi = kalan > 0 ? netRisk * devamlilik * (0.6 + 0.4 * (kalan / Math.max(1, toplam))) : 0;
    rows.push({
      id: s.id, name: s.name, kisa: KISA_DERS[s.id] || s.name.split(' ')[0],
      examQ: s.examQ || 3, toplam, okunan, kalan, netRisk, roi,
      yarim: okunan > 0 && kalan > 0
    });
  }
  return rows;
}

/**
 * Bugünün ana konusu (Derin Öğrenme).
 * - Gün içinde sabit kalır: bugün ilk kez açılan konu varsa onu kilitler.
 * - Önce yarıda kalmış yüksek ağırlıklı dersi (examQ >= 6) ROI sırasıyla bitirir
 *   (ADHD'de açık döngüleri kapatma), sonra dokunulmamış yüksek ağırlıklı dersleri
 *   sırayla açar, en son 3 soruluk dersleri tamamlar.
 */
export function gununKonusu(today = todayKey()) {
  const rec = state().topics || {};

  // 1. Bugün ilk kez okunan konu varsa sabit tut.
  const bugunYeni = Object.entries(rec)
    .filter(([id, v]) => v && gunOf(v.firstAt) === today && topicById.has(id))
    .sort((a, b) => String(a[1].firstAt).localeCompare(String(b[1].firstAt)));
  if (bugunYeni.length) {
    const t = topicById.get(bugunYeni[0][0]);
    const list = topicsOf(t.subjectId);
    const idx = Math.max(0, list.findIndex(x => x.id === t.id));
    return {
      topic: t, baslik: temizKonuAdi(t.title), ders: subjectName(t.subjectId),
      kisaDers: KISA_DERS[t.subjectId] || subjectName(t.subjectId),
      sira: idx + 1, toplam: list.length || 1, dk: konuOkumaDk(t, false),
      okunduBugun: true, tazele: false, yarimDers: true
    };
  }

  // 2. ROI + devamlılık öncelikli okunmamış konu seçimi
  const roiMap = new Map(dersNetGetiri().map(r => [r.id, r]));
  const adayDers = [];
  for (const s of SUBJECTS) {
    const list = topicsOf(s.id);
    if (!list.length) continue;
    const okunan = list.filter(t => !!rec[t.id]).length;
    if (okunan >= list.length) continue;
    const ilk = list.find(t => !rec[t.id]);
    const idx = list.indexOf(ilk);
    const cekirdek = (s.examQ || 3) >= 6;
    const yarim = okunan > 0;
    const grup = cekirdek ? (yarim ? 0 : 1) : (yarim ? 2 : 3);
    const r = roiMap.get(s.id);
    adayDers.push({
      grup, examQ: s.examQ || 3, roi: r ? r.roi : (s.examQ || 3),
      oran: okunan / list.length, topic: ilk, sira: idx + 1, toplam: list.length, yarim
    });
  }
  if (adayDers.length) {
    adayDers.sort((a, b) => (a.grup - b.grup) || (b.examQ - a.examQ) || (b.roi - a.roi) || (b.oran - a.oran));
    const sec = adayDers[0];
    return {
      topic: sec.topic, baslik: temizKonuAdi(sec.topic.title), ders: subjectName(sec.topic.subjectId),
      kisaDers: KISA_DERS[sec.topic.subjectId] || subjectName(sec.topic.subjectId),
      sira: sec.sira, toplam: sec.toplam, dk: konuOkumaDk(sec.topic, false),
      okunduBugun: false, tazele: false, yarimDers: sec.yarim
    };
  }

  // 3. 133/133 tamamlandıysa: en eski ziyaret edilen konuyu Önce Hatırla ile tazele
  const taze = tazelemeKonusu(today, null, true);
  if (taze) {
    return {
      topic: taze.topic, baslik: taze.baslik, ders: taze.ders, kisaDers: taze.kisaDers,
      sira: taze.sira, toplam: taze.toplam, dk: taze.dk,
      okunduBugun: taze.yapildiBugun, tazele: true, yarimDers: false
    };
  }
  return null;
}

/**
 * Aralıklı Konu Tazeleme (Rawson & Dunlosky 2022; Cepeda 2008).
 * Daha önce okunmuş konular 3 -> 10 -> 25 -> 45 günlük genişleyen aralıkla
 * "Önce Hatırla" (boşluklu) olarak geri çağrılır. Gün içinde sabit kalır.
 */
export function tazelemeKonusu(today = todayKey(), haricTopicId = null, zorla = false) {
  const rec = state().topics || {};

  // 1. Önceki günlerde okunup BUGÜN tekrar açılan konu varsa gün içinde sabit tut.
  const bugunTazelenen = Object.entries(rec)
    .filter(([id, v]) => id !== haricTopicId && v && gunOf(v.lastAt) === today && gunOf(v.firstAt) < today && topicById.has(id))
    .sort((a, b) => String(a[1].lastAt).localeCompare(String(b[1].lastAt)));
  if (bugunTazelenen.length) {
    const t = topicById.get(bugunTazelenen[0][0]);
    const list = topicsOf(t.subjectId);
    const idx = Math.max(0, list.findIndex(x => x.id === t.id));
    return {
      topic: t, baslik: temizKonuAdi(t.title), ders: subjectName(t.subjectId),
      kisaDers: KISA_DERS[t.subjectId] || subjectName(t.subjectId),
      sira: idx + 1, toplam: list.length || 1, dk: konuOkumaDk(t, true),
      gecenGun: 0, hedefGun: KONU_ARALIK[0], vadesiGelenSayi: 1, yapildiBugun: true
    };
  }

  // 2. Vadesi geçmiş okunmuş konuları tara (examQ × gecikme oranı)
  const adaylar = [];
  for (const [id, v] of Object.entries(rec)) {
    if (id === haricTopicId || !v || !v.lastAt || !topicById.has(id)) continue;
    const sonGun = gunOf(v.lastAt);
    if (sonGun >= today) continue;
    const gecen = Math.max(0, gunFarki(sonGun, today));
    const tekrarSayi = Math.max(1, Number(v.count) || 1);
    const hedefGun = KONU_ARALIK[Math.min(KONU_ARALIK.length - 1, tekrarSayi - 1)];
    const gecikme = gecen / hedefGun;
    if (!zorla && gecikme < 1) continue;
    const t = topicById.get(id);
    const examQ = (SUBJECT_BY_ID.get(t.subjectId) || {}).examQ || 3;
    adaylar.push({ topic: t, gecen, hedefGun, gecikme, puan: examQ * gecikme });
  }
  if (!adaylar.length) return null;
  adaylar.sort((a, b) => b.puan - a.puan);
  const sec = adaylar[0];
  const list = topicsOf(sec.topic.subjectId);
  const idx = Math.max(0, list.findIndex(x => x.id === sec.topic.id));
  return {
    topic: sec.topic, baslik: temizKonuAdi(sec.topic.title), ders: subjectName(sec.topic.subjectId),
    kisaDers: KISA_DERS[sec.topic.subjectId] || subjectName(sec.topic.subjectId),
    sira: idx + 1, toplam: list.length || 1, dk: konuOkumaDk(sec.topic, true),
    gecenGun: sec.gecen, hedefGun: sec.hedefGun, vadesiGelenSayi: adaylar.length, yapildiBugun: false
  };
}

/**
 * Ön Yoklama (Pretesting · Pan & Sana 2021): yeni konuyu okumadan önce 3 hızlı soru.
 * Katman önceliği: görülmemiş T1 > T2 > T3 > T4 (deterministic sıralı ki aynı gün değişmesin).
 */
export function onYoklamaSorulari(topicId, adet = 3) {
  const gorulen = new Set((state().answers || []).map(a => a.qId));
  const havuz = questionsOfTopic(topicId, 'all');
  const sirala = q => (gorulen.has(q.id) ? 10 : 0) + tierOf(q);
  return havuz.slice().sort((a, b) => (sirala(a) - sirala(b)) || String(a.id).localeCompare(String(b.id))).slice(0, adet);
}

/**
 * Bloklu Konu Pekiştirme: okuma sonrası taze sorular (bugünkü ön yoklama soruları HARİÇ).
 */
export function konuPekistirmeSorulari(topicId, adet = 10, today = todayKey()) {
  const c = bugunSayac(today);
  const gorulen = new Set((state().answers || []).map(a => a.qId));
  const havuz = questionsOfTopic(topicId, 'all').filter(q => !c.onYoklamaIds.has(q.id));
  const t1 = shuffle(havuz.filter(q => !gorulen.has(q.id) && tierOf(q) === TIER_REAL));
  const t2 = shuffle(havuz.filter(q => !gorulen.has(q.id) && tierOf(q) === TIER_DENEME));
  const t3 = havuz.filter(q => !gorulen.has(q.id) && tierOf(q) === TIER_AI).sort((a, b) => aiModelRank(a) - aiModelRank(b));
  const t4 = shuffle(havuz.filter(q => !gorulen.has(q.id) && tierOf(q) === TIER_ADV));
  const eski = shuffle(havuz.filter(q => gorulen.has(q.id)));
  return [...t1, ...t2, ...t3, ...t4, ...eski].slice(0, adet);
}

/* ---------- ana karar ---------- */

/**
 * @param {{now?:Date, examActive?:boolean}} opts
 * @returns {{
 *   faz:string, D:number, saat:number, kapasite:object, bugun:object,
 *   adimlar:Array, simdi:object|null, toplamPlan:number, toplamYapilan:number,
 *   kart:object|null
 * }}
 */
export function rota(opts = {}) {
  const now = opts.now || new Date();
  const today = todayKey(now);
  const D = gunFarki(today, SINAV_GUNU);
  const saat = calismaSaati(now, today);
  const kap = kapasite(today);
  const c = bugunSayac(today);
  const S = state();

  // ---- sınav günü ve sonrası: soru yok, yalnız kart ----
  if (D < 0 || (D === 0 && saat >= 13)) {
    return bos({ faz: 'bitti', D, saat, kap, c, kart: { tur: 'bitti' } });
  }
  if (D === 0) {
    return bos({ faz: 'sinav', D, saat, kap, c, kart: { tur: 'sinav' } });
  }

  const faz = D === 1 ? 'son-gun' : D <= 4 ? 'final' : 'insa';
  const adimlar = [];

  // ---- 1. yarım deneme ----
  if (opts.examActive) {
    adimlar.push({
      id: 'deneme-devam', tur: 'deneme', baslik: 'Yarım kalan denemeye dön',
      neden: 'Süre işliyor. Denemeyi bitirmeden başka bir şeye geçersen sonuç kaydedilmez.',
      plan: 1, yapilan: 0, cta: 'Denemeye dön', launch: { tur: 'deneme-devam' }
    });
  }

  // ---- 2. tam prova ----
  const ex = lastExam();
  const denemeBugun = (S.exams || []).some(e => !e.mini && gunOf(e.at) === today);
  const yas = ex ? gunFarki(gunOf(ex.at), today) : Infinity;
  // Tam deneme sıklığı sınava kalan güne göre kademelidir (koc.js
  // denemeAraligi): uzakta haftada bir, yaklaştıkça sıklaşır, son hafta her
  // gün. "Her gün tam deneme" yalnız son haftanın kuralıydı; 5 aylık ufukta
  // her gün 120 soru öğrenmeyi bitirir — deneme ölçer, öğretmez. Saate bağlı
  // değil: geç kalkılan gün deneme yanmaz, 10:15 yalnız öneri.
  const denemeAra = denemeAraligi(D);
  const denemeGerek = !opts.examActive && D >= 1 && yas >= denemeAra;
  let denemeAdimi = null;
  if (denemeBugun) {
    const e = (S.exams || []).filter(x => !x.mini && gunOf(x.at) === today).slice(-1)[0];
    denemeAdimi = {
      id: 'deneme', tur: 'deneme', baslik: 'Günün denemesi',
      neden: `Bugünkü deneme: ${e.net} net${e.label ? ' · ' + e.label : ''}.`,
      plan: 1, yapilan: 1, cta: 'Sonuca bak', launch: { tur: 'deneme-sayfa' }
    };
  } else if (denemeGerek) {
    const sec = denemeSecimi();
    if (sec) {
      const onceki = ex
        ? `Son denemen ${yas === 1 ? 'dün' : yas + ' gün önce'} (${ex.net} net).`
        : 'Henüz ölçülmüş bir denemen yok.';
      const kagit = sec.gorulen < 0.05
        ? `${sec.label}: sorularının hiçbirini daha önce görmedin, net temiz ölçülür.`
        : `${sec.label}: sorularının %${Math.round(sec.gorulen * 100)}'ini daha önce gördün; eldeki en temiz kâğıt bu.`;
      const saatNotu = saat < 10.25
        ? `Denk getirebilirsen ${ROTA.DENEME_SAAT}'te başla, pazar sabahının saati; getiremezsen ne zaman hazırsan o zaman.`
        : 'Tek oturum, boş bırakmadan.';
      const denemeBaslik = D > 90 ? 'Haftalık tam deneme' : D > 21 ? 'Tam deneme (4 günde 1)' : D > 7 ? 'Tam deneme (2 günde 1)' : 'Günün denemesi';
      const denemeAlt = D > 7 ? `120 soru · ~155 dk · ${denemeAra} günde 1 ölçüm · uygun bir sabah` : '120 soru · ~155 dk · tek oturum';
      denemeAdimi = {
        id: 'deneme', tur: 'deneme', baslik: denemeBaslik, alt: denemeAlt,
        neden: `${onceki} ${kagit} ${saatNotu}`,
        plan: 1, yapilan: 0, saat: saat < 10.25 ? ROTA.DENEME_SAAT : null,
        cta: '120 soruluk denemeyi başlat', launch: { tur: 'deneme', secim: sec }
      };
    }
  }

  // ---- adım adayları ----
  const tk = denemeTekrari(today);
  // Deneme tekrarı ERTESİ GÜN başlar (23 Eylül 2026). Denemenin hemen ardından
  // çözüm ekranı okunur; aynı soruları aynı gün yeniden çözmek az önce okunan
  // cevabı TANIMAYI ölçer, kuralı geri çağırmayı değil. Kalıcılık için aralık
  // hedef sürenin kabaca %10-20'si (Cepeda vd. 2008); 4 günlük ufukta ~1 gün.
  const tekrarYarin = !!(tk && tk.toplam && tk.yas === 0 && D > 1);
  const tekrarBilgi = tekrarYarin ? {
    id: 'tekrar', tur: 'bilgi', bilgi: true, plan: 0, yapilan: 0,
    baslik: `Deneme tekrarı yarın · ${tk.toplam} soru`,
    neden: 'Bugün yalnız çözüm ekranını oku: her yanlışta doğru şıkkın dayandığı kuralı bul. Aynı soruları yarın yeniden çözeceksin; bir gece aralık, hatırlamayı tanımadan ayırır.'
  } : null;
  const tekrar = tk && tk.toplam && !tekrarYarin ? (() => {
    const plan = tk.toplam;
    const yapilan = Math.min(plan, tk.toplam - tk.kalanIds.length);
    return {
      id: 'tekrar', tur: 'tekrar', baslik: 'Deneme tekrarı',
      neden: `${tk.yas === 0 ? 'Bugünkü' : tk.yas === 1 ? 'Dünkü' : 'Son'} denemenin yanlış, boş ve kuşkulu ${tk.toplam} sorusu. Deneme netini ölçer; bu adım netini büyütür.`,
      plan, yapilan, cta: 'Deneme yanlışlarını çöz', launch: { tur: 'tekrar' }
    };
  })() : null;

  const surePool = [...questionById.values()].filter(isDeadlinesQuestion).length;
  const sureHedef = D === 1 ? ROTA.SURE_SORU_SON_GUN : ROTA.SURE_SORU;
  const sure = D <= 4 && surePool >= 10 ? {
    id: 'sure', tur: 'sure', baslik: 'Süreler ve sayılar',
    neden: 'Sınavın yaklaşık %12\'si süre, sayı ve parasal sınır. Son günlerde en hızlı geri dönen kalem; önce hiç doğru yapmadıkların gelir.',
    plan: sureHedef, yapilan: Math.min(c.sure, sureHedef),
    cta: 'Süreleri çöz', launch: { tur: 'sure' }
  } : null;

  // ---- Enerji / Tempo modu ve %85 zorluk kalibrasyonu ----
  let modId = 'dengeli';
  try { modId = opts.tempoMod || adhdSettings().tempoMod || 'dengeli'; } catch (_) {}
  const mod = TEMPO_MODLARI[modId] || TEMPO_MODLARI.dengeli;
  const cal = sonIsabetOlc();

  // ---- 1. Günün Konusu + Ön Yoklama + Bloklu Pekiştirme (D > 4) ----
  const gk = D > 4 ? gununKonusu(today) : null;
  const konuHavuz = gk ? questionsOfTopic(gk.topic.id, 'all') : [];

  // Ön Yoklama (Pan & Sana 2021): yeni konu + en az 8 soru varsa, okumadan önce 3 tahmin sorusu
  const onYoklamaPlan = (gk && !gk.tazele && mod.onYoklama > 0 && konuHavuz.length >= 8) ? mod.onYoklama : 0;
  const onYoklamaYapilan = onYoklamaPlan ? Math.min(onYoklamaPlan, c.onYoklama[gk.topic.id] || 0) : 0;
  // Konu zaten okunduysa ön yoklama artık atlanır (bitti sayılır)
  const onYoklamaAdimi = (onYoklamaPlan && (!gk.okunduBugun || onYoklamaYapilan > 0)) ? {
    id: 'on-yoklama:' + gk.topic.id, tur: 'on-yoklama',
    baslik: `Ön yoklama · ${gk.baslik}`,
    alt: `Okumadan önce ${onYoklamaPlan} hızlı tahmin (yanlış çıksa da olur) · ~2 dk`,
    neden: `Ön yoklama etkisi (Pan & Sana 2021): konuyu okumadan önce ${onYoklamaPlan} soru tahmin etmek beyinde merak boşluğu açar ve okurken cevabı aktif aramanı sağlar.`,
    plan: onYoklamaPlan, yapilan: gk.okunduBugun ? onYoklamaPlan : onYoklamaYapilan,
    birim: 'soru', dk: 2, topicId: gk.topic.id,
    cta: `${onYoklamaPlan} ön soruyla başla`,
    launch: { tur: 'on-yoklama', topicId: gk.topic.id, baslik: gk.baslik }
  } : null;

  const okuAdimi = gk ? {
    id: 'oku:' + gk.topic.id, tur: 'oku',
    baslik: `${gk.tazele ? 'Tazele' : 'Oku'} · ${gk.baslik}`,
    alt: `${gk.ders} · ${gk.tazele ? 'Önce Hatırla' : 'Derin'} · ~${gk.dk} dk · ${gk.sira}/${gk.toplam}`,
    neden: `${gk.ders} (${gk.sira}/${gk.toplam}): ${gk.tazele ? 'önce boşlukları zihninde doldurup aç, taze kalsın.' : 'derin anlatımı tek oturuşta oku (~' + gk.dk + ' dk), hemen ardından bloklu sorularla şemayı kilitle.'}`,
    plan: 1, yapilan: gk.okunduBugun ? 1 : 0, birim: 'konu', dk: gk.dk,
    topicId: gk.topic.id,
    cta: gk.tazele ? 'Konuyu tazele' : 'Konuyu oku',
    launch: { tur: 'oku', topicId: gk.topic.id }
  } : null;

  const kalanKonuHavuz = Math.max(0, konuHavuz.length - onYoklamaPlan);
  const hamKonuSoru = Math.max(4, Math.min(14, mod.konuSoru + (mod.id === 'hafif' ? 0 : cal.konuDelta)));
  const konuTestAdimi = (gk && kalanKonuHavuz >= 4) ? (() => {
    const plan = Math.min(hamKonuSoru, kalanKonuHavuz);
    const yapilan = Math.min(plan, c.konuTest[gk.topic.id] || 0);
    const dk = Math.max(4, Math.round(plan * 0.85));
    return {
      id: 'konu-test:' + gk.topic.id, tur: 'konu-test',
      baslik: `Pekiştir · ${gk.baslik}`,
      alt: `Bloklu pekiştirme: okuduğun konudan ${plan} taze soru · ~${dk} dk`,
      neden: `Bloklu edinme (Carvalho & Goldstone 2017): okuduğun konunun hemen üstüne ${plan} taze soru çözmek kuralın sınırlarını kısa bellekten kalıcı belleğe taşır.`,
      plan, yapilan, birim: 'soru', dk,
      topicId: gk.topic.id,
      cta: `${plan} soruyu çöz`,
      launch: { tur: 'konu-test', topicId: gk.topic.id, baslik: gk.baslik }
    };
  })() : null;

  // ---- 2. Yapılandırılmış Mikro-Mola Ayracı (Biwer vd. 2023; Albulescu 2022) ----
  const molaAdimi = (D > 4 && mod.id !== 'hafif' && okuAdimi) ? {
    id: 'mola-blok', tur: 'mola', bilgi: true, plan: 0, yapilan: 0, dk: 5,
    baslik: 'Mola · 5 dk ekrandan kalk',
    alt: 'Edinme bloğu bitti — kısa mola odağı tazeler (Biwer 2023), kilit yok',
    neden: 'Yapılandırılmış 5 dakikalık blok arası mola bilişsel yorgunluğu düşürür ve harmanlanmış Karma Akışta isabeti korur (Biwer vd. 2023; Albulescu vd. 2022).'
  } : null;

  // ---- 3. Aralıklı Konu Tazeleme (Rawson & Dunlosky 2022: 3-10-25-45 gün) ----
  const tkKonu = (D > 4 && mod.tazele && !(gk && gk.tazele))
    ? tazelemeKonusu(today, gk ? gk.topic.id : null, false)
    : null;
  const tazeleAdimi = tkKonu ? {
    id: 'tazele:' + tkKonu.topic.id, tur: 'tazele',
    baslik: `Tazele · ${tkKonu.baslik}`,
    alt: `${tkKonu.ders} · Önce Hatırla (boşluklu) · ~${tkKonu.dk} dk${tkKonu.gecenGun ? ` · ${tkKonu.gecenGun} gün geçti` : ''}`,
    neden: `Aralıklı yeniden öğrenme (Rawson & Dunlosky 2022): ${tkKonu.ders} konusunu en son ${tkKonu.gecenGun || 'daha önce'} gün önce gördün; boşlukları zihninde doldurup açmak unutmayı durdurur.`,
    plan: 1, yapilan: tkKonu.yapildiBugun ? 1 : 0, birim: 'konu', dk: tkKonu.dk,
    topicId: tkKonu.topic.id,
    cta: 'Boşlukları hatırla',
    launch: { tur: 'oku', topicId: tkKonu.topic.id }
  } : null;

  // ---- 4. Konu Onarımı (yanlışların kardeş sorularla tedavisi) ----
  const onarim = konuOnarimi(today);
  const maxAcikOnarim = D > 4 ? mod.onarimMax : ONARIM.ACIK_KONU;
  const secili = [];
  for (const o of onarim) {
    const bitti = o.plan > 0 && o.yapilan >= o.plan;
    if (bitti || o.basladi) { if (maxAcikOnarim > 0 || D <= 4) secili.push(o); continue; }
    const acikKonular = secili.filter(x => !(x.plan > 0 && x.yapilan >= x.plan));
    if (acikKonular.length < maxAcikOnarim && !acikKonular.some(x => x.subjectId === o.subjectId)) secili.push(o);
  }
  const bekleyenKonu = onarim.length - secili.length;
  const bekleyenYanlis = onarim.filter(o => !secili.includes(o)).reduce((t, o) => t + o.yanlis, 0);
  const konular = secili.map(o => ({
    id: 'konu:' + o.key, tur: 'konu', baslik: `Onar · ${temizKonuAdi(o.baslik)}`,
    alt: `${o.ders} · ${o.yanlis ? `${o.yanlis} yanlış` : 'yanlışı kalmadı'}${o.n ? ` · %${Math.round(o.oran * 100)} hata` : ''} · ~${Math.max(3, Math.round(o.plan * 0.85))} dk`,
    neden: `${o.ders}: önce bu konudan ${o.kardes || 'birkaç'} yeni soruyla kuralı farklı kılıklarda kur, sonra ${o.yanlisSet ? `yanlış yaptığın ${o.yanlisSet} soru` : 'konuyu'} kuralın oturup oturmadığını sınasın. Aynı soruyu tekrar etmek harfi ezberletir; kardeş soru kuralı.`,
    plan: o.plan, yapilan: Math.min(o.yapilan, o.plan),
    dk: Math.max(3, Math.round(o.plan * 0.85)),
    topicId: o.key.startsWith('t:') ? o.key.slice(2) : null,
    cta: 'Konuyu onar', launch: { tur: 'konu', key: o.key }
  }));
  const kuyruk = (bekleyenKonu > 0 && (D <= 4 || mod.onarimMax > 0)) ? {
    id: 'konu-kuyruk', tur: 'bilgi', bilgi: true, plan: 0, yapilan: 0,
    baslik: `Sırada ${bekleyenKonu} onarım konusu daha`,
    neden: `${bekleyenYanlis} arşiv ve deneme yanlışı bu konularda bekliyor; açık konu bitince sıradaki gelir.`
  } : null;

  // ---- 5. Harmanlanmış Karma Akış (Rohrer 2020 + Wilson %85 kalibrasyonu) ----
  const sonGun = D === 1;
  const riskli = riskliDersler(3);
  let kocHedef = 40;
  try { kocHedef = koc().hedef || 40; } catch (_) {}
  const onarimSoru = konular.reduce((s, x) => s + x.plan, 0);
  const konuSoru = konuTestAdimi ? konuTestAdimi.plan : 0;
  const onSoru = onYoklamaAdimi ? onYoklamaAdimi.plan : 0;
  const hamAkis = Math.max(15, (kocHedef * mod.akisCarpan * cal.akisCarpan) - konuSoru - onarimSoru);
  const akisOnerilen = D > 4
    ? Math.max(mod.akisMin, Math.min(mod.akisMax, Math.round(hamAkis / 5) * 5))
    : 0;
  const akisDk = akisOnerilen ? Math.max(10, Math.round(akisOnerilen * 0.85)) : 0;
  const riskKisa = riskli.map(r => KISA_DERS[r.id] || r.name.split(' ')[0]).join(', ');
  const akis = {
    id: 'akis', tur: 'akis', baslik: D > 4 ? 'Karma akış' : 'Akış', sinirsiz: true,
    onerilen: akisOnerilen, dk: akisDk,
    alt: akisOnerilen
      ? `Harmanlanmış ${akisOnerilen} soru · ~${akisDk} dk${riskKisa ? ` · ${riskKisa} ağırlıklı` : ' · tekrar + yeni karışık'}`
      : 'Karışık, sınav biçiminde ve sınırsız',
    neden: riskli.length
      ? `Harmanlama etkisi (Rohrer vd. 2020): farklı dersleri karıştırmak sınavdaki 'hangi kural uygulanır?' refleksini kurar. Motor seni en çok net kaybettiren derslere çekiyor: ${riskli.map(r => `${r.name}${r.acc != null ? ` (%${Math.round(r.acc * 100)})` : ''}`).join(', ')}.`
      : 'Karışık, sınav biçiminde ve sonu yok; ders seçimini karma motoru yapar.',
    plan: 0, yapilan: c.akis,
    cta: akisOnerilen && c.akis < akisOnerilen
      ? `Karma akış (${akisOnerilen - c.akis} soru)`
      : 'Akışa gir',
    launch: { tur: 'akis' }
  };

  // ---- 6. Sınav Kartları (3-8-20-45 gün aralıklı yeniden öğrenme) ----
  const hapN = S.hapN || {};
  const hapHazir = HAP.filter(h => hapTaze(h.id, today)).length;
  const hapDonen = HAP.filter(h => (hapN[h.id] || 0) >= 1 && !hapTaze(h.id, today)).length;
  const hapBugun = HAP.filter(h => (S.hap || {})[h.id] === today && (hapN[h.id] || 0) >= 1).length;
  const hapKalanYeni = Math.max(0, HAP.length - hapHazir);
  let hap = null;
  if (D <= 4) {
    hap = {
      id: 'hap', tur: 'hap', baslik: 'Önce hatırla: sınav kartları',
      neden: 'Beş sınavın en çok sorduğu konular, sınav sırasıyla. Kartı açmadan önce boşlukları zihninde doldur, sonra aç.',
      plan: HAP.length, yapilan: Math.min(hapHazir, HAP.length),
      birim: 'kart', cta: hapHazir ? 'Kartlara devam et' : 'Kartlara başla', launch: { tur: 'hap' }
    };
  } else if (hapDonen > 0) {
    const plan = Math.min(mod.id === 'hafif' ? 5 : 20, hapDonen + hapBugun);
    const dk = Math.max(2, Math.round(plan * 0.6));
    hap = {
      id: 'hap', tur: 'hap', baslik: 'Sınav kartları · hatırla',
      alt: `${hapDonen} kartın dönüş günü · ~${dk} dk`,
      neden: 'Hatırladığın sınav kartlarının dönüş günü geldi. Önce boşlukları zihninde doldur, sonra aç.',
      plan, yapilan: Math.min(plan, hapBugun), dk,
      birim: 'kart', cta: 'Kartları aç', launch: { tur: 'hap' }
    };
  } else if (hapKalanYeni > 0 || hapBugun > 0) {
    const plan = Math.min(mod.kart, hapKalanYeni + hapBugun);
    const dk = Math.max(2, Math.round(plan * 0.6));
    hap = {
      id: 'hap', tur: 'hap', baslik: 'Sınav kartları · hatırla',
      alt: `Günde ${plan} kart · boşlukları zihninde doldur · ~${dk} dk`,
      neden: 'Çıkmış sınavların en sık sorulan kuralları: önce boşlukları zihninde doldur, sonra aç (3-8-20-45 gün tekrar).',
      plan, yapilan: Math.min(plan, hapBugun), dk,
      birim: 'kart', cta: 'Kartları aç', launch: { tur: 'hap' }
    };
  }

  // ---- 7. Eşleşen Dinamik Vaka Simülatörü (Yoğun modda) ----
  const simBilgi = (D > 4 && mod.pratik && gk && DERS_SIMULATOR[gk.topic.subjectId])
    ? DERS_SIMULATOR[gk.topic.subjectId]
    : (D > 4 && mod.pratik ? DERS_SIMULATOR.hmk : null);
  const pratikAdimi = simBilgi ? {
    id: 'pratik:' + simBilgi.gen, tur: 'pratik',
    baslik: `Vaka pratiği · ${simBilgi.ad}`,
    alt: 'Kuralı elle hesapla / uygula · ~4 dk',
    neden: 'Üretici uygulama (generative practice): kuralı pasif okumak yerine canlı vakada süre/pay/unsur hesaplayarak kalıcılaştırır.',
    plan: 1, yapilan: Math.min(1, c.pratikBugun), birim: 'vaka', dk: 4,
    cta: 'Simülatörü aç', launch: { tur: 'pratik', gen: simBilgi.gen }
  } : null;

  // ---- Sıralama ----
  const denemeGoster = D <= 7 || mod.denemeGoster;
  if (D <= 7) {
    [hap, denemeAdimi, tekrar, tekrarBilgi, okuAdimi, konuTestAdimi, ...konular, kuyruk, sure].filter(Boolean).forEach(a => adimlar.push(a));
    adimlar.push(akis);
  } else {
    [
      tekrar, tekrarBilgi,
      onYoklamaAdimi, okuAdimi, konuTestAdimi,
      molaAdimi,
      tazeleAdimi, ...konular, kuyruk,
      akis, hap, pratikAdimi,
      denemeGoster ? denemeAdimi : null
    ].filter(Boolean).forEach(a => adimlar.push(a));
  }
  if (sonGun) {
    adimlar.push({ id: 'yarin', tur: 'bilgi', bilgi: true, baslik: 'Yarın sınav',
      neden: "Geç kalan binaya alınmıyor; giriş saatini sınava giriş belgenden kontrol et. Kimliğin ve belgen hazır olsun.", plan: 0, yapilan: 0 });
  }

  // ---- Durumlar ----
  let simdi = null;
  for (const a of adimlar) {
    a.bitti = !a.bilgi && !a.sinirsiz && a.plan > 0 && a.yapilan >= a.plan;
    if (!simdi && !a.bitti && !a.bilgi && !a.istege) {
      if (a.tur === 'akis' && a.onerilen && a.yapilan < a.onerilen) simdi = a;
      else if (a.tur !== 'akis') simdi = a;
    }
  }

  const zorunlu = adimlar.filter(a => !a.bilgi && !a.istege && !a.sinirsiz && a.tur !== 'deneme' && a.tur !== 'hap' && a.tur !== 'oku' && a.tur !== 'tazele' && a.tur !== 'pratik');
  const toplamPlan = zorunlu.reduce((s, a) => s + a.plan, 0);
  const toplamYapilan = zorunlu.reduce((s, a) => s + Math.min(a.plan, a.yapilan), 0);

  // ---- Şeffaf Koç Teşhisi ("Neden bugün bu sıra?") ----
  const toplamKonu = SUBJECTS.reduce((s, d) => s + topicsOf(d.id).length, 0);
  const okunanKonu = Object.keys(S.topics || {}).filter(id => topicById.has(id)).length;
  const kalanKonu = Math.max(0, toplamKonu - okunanKonu);
  const toplamIsGunu = Math.max(1, Math.round(Math.max(1, D) * 6 / 7));
  const haftaBitis = Math.max(1, Math.ceil(kalanKonu / 6));

  const nedenler = D > 4 ? [
    gk
      ? (gk.tazele
          ? `Tüm 133 konu okundu — bugün en uzun süredir açılmamış konu (${gk.ders}) 'Önce Hatırla' olarak seçildi.`
          : `Konu seçimi: ${gk.ders} ${gk.yarimDers ? 'yarıda (' + (gk.sira - (gk.okunduBugun ? 0 : 1)) + '/' + gk.toplam + ') olduğu için açık dersi kapatıyor' : 'en yüksek sınav ağırlıklı sıradaki ders'}. Kalan ${kalanKonu} konu haftada 6 gün × 1 konuyla ~${haftaBitis} haftada biter (sınavdan önce ~${Math.max(0, Math.round((toplamIsGunu - kalanKonu) / 6))} hafta tam tekrar payı).`)
      : null,
    onYoklamaAdimi
      ? `Sıralama bilimi: Önce ${onYoklamaPlan} ön yoklama (Pan & Sana 2021) okurken dikkati kilitler -> derin okuma -> hemen ${konuSoru} bloklu pekiştirme (Carvalho & Goldstone 2017) -> 5 dk mola (Biwer 2023) -> ${akisOnerilen} harmanlanmış Karma Akış (Rohrer 2020).`
      : `Sıralama bilimi: Önce bloklu edinme (oku + ${konuSoru} taze soru), ardından ${akisOnerilen} harmanlanmış Karma Akışla dersler arası ayrım refleksi kurulur.`,
    cal.acc != null
      ? `%85 zorluk kalibrasyonu (Wilson 2019): son ${cal.n} soruda isabet %${Math.round(cal.acc * 100)} (${cal.bant === 'zorlanma' ? 'zorlanma bandı -> konu içi pekiştirme +2 güçlendirildi' : cal.bant === 'ustalik' ? 'ustalık bandı -> harmanlanmış karma payı %15 artırıldı' : 'optimal %65-%85 öğrenme bandı'}).`
      : `%85 zorluk kalibrasyonu: 15+ temiz cevap birikince bloklu/karma oranı senin isabetine göre otomatik ince ayar yapacak.`,
    `Tazeleme & net açığı: ${tkKonu ? `vadesi gelen ${tkKonu.vadesiGelenSayi} eski konu var; en gecikmiş 1 konu 'Önce Hatırla' olarak eklendi.` : 'vadesi geçmiş eski konu yok.'}${riskKisa ? ` En yüksek net riski: ${riskKisa}.` : ''}`
  ].filter(Boolean) : [];

  const recete = D > 4 ? {
    mod: mod.id,
    modAd: mod.ad,
    konu: (okuAdimi ? 1 : 0) + (tazeleAdimi ? 1 : 0),
    yeniKonu: okuAdimi ? 1 : 0,
    tazeleKonu: tazeleAdimi ? 1 : 0,
    onSoru,
    konuSoru,
    onarimSoru,
    akisSoru: akisOnerilen,
    soru: onSoru + konuSoru + onarimSoru + akisOnerilen + (tekrar ? tekrar.plan : 0),
    kart: hap ? hap.plan : 0,
    pratik: pratikAdimi ? 1 : 0,
    dk: (onYoklamaAdimi?.dk || 0) + (okuAdimi?.dk || 0) + (konuTestAdimi?.dk || 0) + (tazeleAdimi?.dk || 0)
      + konular.reduce((s, x) => s + (x.dk || 0), 0) + akisDk + (hap?.dk || 0) + (pratikAdimi?.dk || 0),
    denemeVar: !!(denemeGoster && denemeAdimi && !denemeAdimi.bitti),
    nedenler
  } : null;

  // ---- kapanış kartı ----
  // Kapanış kartı yok: gün bir tavanla bitmez. Liste bitince kahraman akıştır.
  const kart = null;

  return { faz, D, saat, today, kapasite: kap, bugun: c, adimlar, simdi, toplamPlan, toplamYapilan, recete, kart, sinavGunu: SINAV_GUNU };
}

function bos({ faz, D, saat, kap, c, kart }) {
  return { faz, D, saat, kapasite: kap, bugun: c, adimlar: [], simdi: null, toplamPlan: 0, toplamYapilan: 0, kart, sinavGunu: SINAV_GUNU };
}

/** main.js için: adımın başlatacağı soru listesi (tekrar ve inatçı). */
export function adimSorulari(tur) {
  if (tur === 'tekrar') {
    const tk = denemeTekrari();
    return tk ? tk.kalanIds.map(id => questionById.get(id)).filter(Boolean) : [];
  }
  if (tur === 'inatci') return inatcilar();
  return [];
}

