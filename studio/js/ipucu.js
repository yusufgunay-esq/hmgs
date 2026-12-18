/* أَعُوذُ بِاللَّهِ مِنَ الشَّيْطَانِ الرَّجِيمِ
   بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
   رَبِّ يَسِّرْ وَلَا تُعَسِّرْ رَبِّ تَمِّمْ بِالْخَيْرِ
   ==========================================================================
   ipucu.js — UYGULAMA İÇİ İPUCU MOTORU (SCAFFOLDED RETRIEVAL, 0-2 KADEME)
   --------------------------------------------------------------------------
   Bilimsel temel (Finn & Metcalfe 2010; Little & Bjork 2012; Aleven & Koedinger
   2000 kademeli yardım; generation effect): ipucu cevabı vermez, doğruyu
   öğrencinin KENDİSİ üretmesini sağlar. Her kademe GERÇEK bilgi taşır; taşıyacak
   içerik yoksa kademe hiç üretilmez (süs kademe, "şuna odaklan" dolgusu yok).
     1. Odak  : hangi kural? Konu adı + sorunun kavram etiketi (konu kartı yoksa
                sorunun kendi topicTitle/tags alanı; ders adı yalnız son çare,
                çünkü şeritte zaten yazıyor). Ters kökse tek satır uyarı.
                Kanun/madde numarası ASLA yok: HMGS madde numarası sormaz.
     2. Kural : doğru şık ve sayılar "___" ile maskelenmiş kural cümlesi
                (boşluk doldurmalı hatırlama) ya da öncüllü soruda tek öncülün durumu.
                Boşluk üretilemezse etiket dürüstçe "Kural" olur, "tamamla" değil.

   18 Aralık 2026 ölçümü (questions_ai.js, 305 soru): "Kuralı tamamla"
   ipuçlarının 83/108'i açıklamanın başındaki "Doğru: E." önekini taşıyordu,
   yani doğru şık HARFİNİ söylüyordu; 74/108'inde boşluk yoktu; madde silme
   "2577 sayılı İ-a uyarınca" gibi kırık cümle bırakıyordu (JS \b Türkçe
   harfi tanımaz). Üçü de düzeltildi; ölçüm aracı: studio/test/ipucu_olcum.mjs.

   SIZINTI KALKANI: Her metin parçası ekrana basılmadan önce `leaksAnswer()`
   filtresinden geçer. Doğru şık harfini veya doğru şıkkın ayırt edici metnini
   açık eden hiçbir parça gösterilmez.
   ========================================================================== */
/* © 2026 Yusuf GÜNAY — Tüm Hakları Saklıdır / All Rights Reserved.
   Bu dosya HMGS projesinin tescilli kaynak kodudur. İzinsiz kopyalama, türetme
   veya yeniden yayınlama yasaktır. Lisans: depo kökündeki LICENSE dosyası. */

import { esc, splitStem } from './ui.js';
import { subjectName, topicById } from './data.js';
import { matchRuleChunk } from './kural.js';
import { ilgiliNotlar } from './not-eslesme.js';
import { detectNegativeStem, splitSentences } from './adhd.js';

const TR_STOP = new Set((
  've veya ile için olan olarak göre kadar gibi ama fakat ancak çünkü hem ya da de ki bu şu o ' +
  'bir her tüm bütün hiç bazı aynı kendi üzere dair ilişkin hakkında tarafından arasında içinde ' +
  'sonra önce daha çok az en ise değil yok var olur olmaz edilir edilmez yapılır yapılmaz ' +
  'kural kuralı kanun kanunu madde maddesi uyarınca gereğince hükmü hükümleri halinde hâlinde ' +
  'durumda durumunda kişi kişiler kimse taraf taraflar mahkeme mahkemesi dava davası süre süresi ' +
  'hak hakkı işlem işlemi karar kararı yalnız birlikte hepsi'
).split(/\s+/));

// Türkçe toLocaleLowerCase('tr') "I" harfini "ı" yapar; Roma rakamı kontrolü ham büyük/küçük harfle yapılmalıdır.
const ROMAN_OPT = /^(?:yalnız\s+)?(?:[Iİıi]{1,3}|[Iİıi]v|v)(?:\s*,\s*(?:[Iİıi]{1,3}|[Iİıi]v|v))*(?:\s+ve\s+(?:[Iİıi]{1,3}|[Iİıi]v|v))?$/i;

function isRomanOption(optText) {
  return ROMAN_OPT.test(String(optText || '').trim());
}

function normTr(s) {
  return String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/[`*_~"'“”‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function contentWords(s) {
  const n = normTr(s);
  const out = [];
  for (const m of n.matchAll(/[a-zçğıöşüâîû]{4,}/g)) {
    const w = m[0];
    if (!TR_STOP.has(w)) out.push(w);
  }
  return out;
}

/* Sayı-kelime eşleşmesi: şık "7 gün", açıklama "yedi gün" diyebilir (ya da tersi).
   Yalnız birimle birlikte çevrilir: tek başına "bir" belirsiz tanımlıktır. */
const UNIT = 'gün|hafta|ay|yıl|saat|dakika|tl|lira|kat';
const ONES = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
const NUM_WORD = new Map();
for (let t = 0; t < 10; t++) for (let o = 0; o < 10; o++) {
  const n = t * 10 + o;
  if (n) NUM_WORD.set(n, [TENS[t], ONES[o]].filter(Boolean).join(' '));
}
NUM_WORD.set(100, 'yüz');
const WORD_NUM = new Map([...NUM_WORD].map(([n, w]) => [w, n]));
const NUM_WORD_RE = new RegExp(`(?<![\\p{L}])(${[...WORD_NUM.keys()].sort((a, b) => b.length - a.length).join('|')})\\s+(${UNIT})`, 'giu');   // ek serbest: "iki haftadır"

/** "yedi gün" → "7 gün" (yalnız birimli sayılar). */
function digitize(s) {
  // Önce Türkçe küçült: "İki hafta" → "iki hafta" (JS /i bayrağı İ↔i eşlemez).
  return String(s || '').toLocaleLowerCase('tr')
    .replace(NUM_WORD_RE, (m, w, u) => `${WORD_NUM.get(w)} ${u}`);
}

function numberTokens(s) {
  const n = normTr(digitize(s));
  const out = [];
  for (const m of n.matchAll(new RegExp(`\\d+(?:[.,/]\\d+)?(?:\\s*(?:${UNIT}|bin|milyon))?`, 'g'))) {
    out.push(m[0].trim());
  }
  return out;
}

/** Bir sayı belirtecinin metinde aranacak biçimleri: "7 gün" → ["7 gün", "yedi gün"]. */
function numberForms(tok) {
  const forms = [tok];
  const m = /^(\d+)\s*(\S+)?$/.exec(tok);
  if (m && m[2] && NUM_WORD.has(+m[1])) {
    const w = `${NUM_WORD.get(+m[1])} ${m[2]}`;
    forms.push(w, w.charAt(0).toLocaleUpperCase('tr') + w.slice(1));   // cümle başı "İki hafta"
  }
  return forms;
}

/* Açıklamanın başındaki cevap beyanı: "Doğru: E." · "Doğru cevap C'dir." · "Cevap: B)" */
const ANSWER_PREFIX = /^\s*(?:(?:doğru|dogru)(?:\s+(?:cevap|yanıt|şık|seçenek))?|cevap|yanıt)\s*[:\-–]?\s*[A-E](?:'?(?:dir|dır|dur|dür|tir|tır|tur|tür))?\s*[.):,;]?\s*/iu;

function correctOptionText(q) {
  if (!q || !Array.isArray(q.options)) return '';
  const o = q.options.find(x => x && x.key === q.correct);
  return o ? String(o.text || '').trim() : '';
}

/**
 * Verilen ipucu metni doğru şıkkı açıkça sızdırıyor mu?
 * Sıfır tolerans: şüpheli eşleşmede true döner, çağıran metni maskeler veya atlar.
 */
export function leaksAnswer(text, q) {
  const raw = String(text || '').trim();
  if (!raw || !q) return false;
  const nt = normTr(raw);
  const stemN = normTr(q.stem || '');
  const ansRaw = correctOptionText(q);
  const ansN = normTr(ansRaw);

  // 1. Açık şık harfi beyanı
  if (/(?:doğru\s+(?:cevap|şık|seçenek)|cevap)\s*[:\-]?\s*[a-e](?![a-zçğıöşü])/i.test(raw)) return true;
  if (/(?:^|[\s(])doğru\s*[:\-–]\s*[A-E](?![\p{L}])/iu.test(raw)) return true;
  if (/(?:^|[\s(])[A-E]\s*(?:şıkkı|seçeneği)\s*(?:doğru|yanlış)/i.test(raw)) return true;
  if (q.correct && new RegExp(`\\b${escapeRe(q.correct)}\\)\\s`, 'i').test(raw)) return true;

  if (!ansN) return false;

  // 2. Roma rakamlı öncül sorusuysa herhangi bir bent/öncül numarasını doğrudan yargılayan cümle sızıntıdır
  if (isRomanOption(ansRaw)) {
    if (/(?:^|[\s(])(?:I{1,3}|IV|V)(?:\.|(?:\s+numaralı)?\s+(?:bent|öncül|ifade|madde|hüküm|seçenek))/i.test(raw)) {
      return true;
    }
    return false;
  }

  // 3. Doğru şık metninin birebir geçmesi (kök içinde zaten yoksa)
  if (ansN.length >= 3 && !stemN.includes(ansN)) {
    if (ansN.length <= 5) {
      const re = new RegExp(`(?<![a-zçğıöşü0-9])${escapeRe(ansN)}(?![a-zçğıöşü0-9])`, 'i');
      if (re.test(nt)) return true;
    } else if (nt.includes(ansN)) {
      return true;
    }
  }

  // 4. Doğru şıktaki kökte geçmeyen sayı/süre/kesir değerleri (ör. "151", "1 yıl", "2/3")
  // Sayı-kelime eşdeğeri de yakalanır: şık "7 gün" iken ipucu "yedi gün" diyemez.
  const stemD = normTr(digitize(q.stem || ''));
  const ntD = normTr(digitize(raw));
  const ansNums = numberTokens(ansRaw).filter(num => !stemD.includes(num));
  for (const num of ansNums) {
    const re = new RegExp(`(?<![0-9])${escapeRe(num)}(?![0-9])`, 'i');
    if (re.test(ntD)) return true;
  }

  // 5. Doğru şıkkın kökte geçmeyen ayırt edici içerik kelimelerinin çoğunluk örtüşmesi
  const stemWords = new Set(contentWords(stemN).map(w => w.slice(0, 5)));
  const ansWords = [...new Set(contentWords(ansRaw).map(w => w.slice(0, 5)))].filter(w => !stemWords.has(w));
  if (ansWords.length >= 1) {
    const textWords = new Set(contentWords(raw).map(w => w.slice(0, 5)));
    let hits = 0;
    for (const w of ansWords) if (textWords.has(w)) hits++;
    if (ansWords.length === 1 && hits === 1 && ansN.length <= 28) return true;
    if (ansWords.length === 2 && hits === 2) return true;
    if (ansWords.length >= 3 && hits / ansWords.length >= 0.55) return true;
  }

  return false;
}

function cleanTopicTitle(topic) {
  if (!topic || !topic.title) return '';
  return String(topic.title)
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Konu başlığı soruyla gerçekten ilgili mi? Soru-konu bağı yanlışsa ipucu yanıltmasın. */
function topicMatchesQuestion(topic, q) {
  if (!topic) return false;
  const tw = new Set(contentWords(cleanTopicTitle(topic)).map(w => w.slice(0, 5)));
  if (!tw.size) return false;
  const body = [q.stem, q.explanation, q.legalBasis, ...(q.options || []).map(o => o && o.text)].join(' ');
  for (const w of contentWords(body)) if (tw.has(w.slice(0, 5))) return true;
  return false;
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ROMAN_VAL = { I: 1, II: 2, III: 3, IV: 4, V: 5 };

/** Seçeneklerde geçen Roma rakamlı öncüllerin sıralı listesi. */
function premiseList(q) {
  const set = new Set();
  for (const o of q.options || []) {
    for (const m of String(o && o.text || '').matchAll(/\b(IV|V|I{1,3})\b/g)) set.add(m[1]);
  }
  return [...set].sort((x, y) => ROMAN_VAL[x] - ROMAN_VAL[y]);
}

/** Soruyla gerçekten ilgili konu kartı; bağ yanlışsa null. */
function safeTopic(q) {
  const raw = q.topicId ? topicById.get(q.topicId) : null;
  return topicMatchesQuestion(raw, q) ? raw : null;
}

/** HMGS madde numarası sormaz: ipucu metninden madde künyesini siler.
 *  Kanun ADI kalır ("TMK m. 989 uyarınca" → "TMK uyarınca"): hangi çekmece
 *  olduğunu söyler, numara ezberletmez. JS'nin \b'si Türkçe harfi tanımadığı
 *  için sınırlar \p{L} ile kurulur ("İYUK m. 2/1-a" eskiden "İ-a" bırakıyordu). */
const ART_NUM = String.raw`\d+(?:\/\d+)?(?:-[\p{L}\d]+)?(?:\s*\([\p{L}\d]+\))?`;
const ARTICLE_REF = new RegExp(String.raw`(?<![\p{L}\d])(?:m|md|madde)\.?\s*${ART_NUM}(?:\s*(?:,|ve|ile|-)\s*${ART_NUM})*(?:\s*(?:vd\.|ve\s+devamı))?`, 'giu');
const LAW_NO = /(?<![\p{L}\d])\d{3,4}\s+sayılı\s+/giu;
const ARTICLE_LEFT = /(?<![\p{L}])(?:m|md)\.\s*\d|(?<![\p{L}])madde\s*\d|(?<![\p{L}\d])\d{3,4}\s+sayılı(?![\p{L}])/iu;

function stripArticleRefs(s) {
  return String(s || '')
    .replace(/\s*\([^)]*(?<![\p{L}])(?:m|md)\.\s*\d[^)]*\)/gu, '')
    .replace(ARTICLE_REF, '')
    .replace(LAW_NO, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Bir maskeleme adayının kelime düzeyinde ___ ile örtülmesi (Türkçe harf sınırlı). */
function maskWordStems(s, stems) {
  let n = 0;
  const out = s.replace(/[\p{L}]+/gu, w => {
    const k = normTr(w).slice(0, 5);
    if (w.length >= 4 && stems.has(k)) { n++; return '___'; }
    return w;
  });
  return { text: out, n };
}

/**
 * Açıklama veya kural metnindeki doğru şık/sayı parçalarını "___" ile maskeler.
 * @returns {{text:string, cloze:boolean}} cloze: en az bir gerçek boşluk açıldı mı
 */
function maskRule(raw, q) {
  let s = String(raw || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return { text: '', cloze: false };

  s = s.replace(ANSWER_PREFIX, '');
  s = s.replace(/^(?:(?:ezber|not|dikkat|kural|özet|püf)\s*[:\-]\s*)/i, '');
  s = s.replace(ANSWER_PREFIX, '');
  s = s.replace(/(?<![\p{L}])[A-E]\s*(?:şıkkı|seçeneği)\s*(?:doğrudur|yanlıştır|doğru|yanlış)[.,:;]?\s*/giu, '');
  s = stripArticleRefs(s);

  const ansRaw = correctOptionText(q);
  const ansN = normTr(ansRaw);
  const stemN = normTr(q.stem || '');
  const stemD = normTr(digitize(q.stem || ''));
  const before = s;

  if (ansRaw && ansRaw.length >= 3 && !isRomanOption(ansRaw) && !stemN.includes(ansN)) {
    s = s.replace(new RegExp(escapeRe(ansRaw.replace(/[.\s]+$/, '')), 'giu'), '___');
  }

  const ansNums = numberTokens(ansRaw).filter(num => !stemD.includes(num));
  for (const num of ansNums) {
    for (const f of numberForms(num)) {
      // Birimli sayıdan sonra Türkçe ek gelebilir ("iki haftadır" → "___dır").
      const son = /\p{L}$/u.test(f) ? '' : '(?![\\p{L}\\d])';
      s = s.replace(new RegExp(`(?<![\\p{L}\\d])${escapeRe(f)}${son}`, 'giu'), '___');
    }
  }

  // Şık metni cümlede birebir yoksa: şıkkın kökte geçmeyen ayırt edici
  // kelimeleri tek tek örtülür. Cümlenin yarısından fazlası örtülecekse
  // boşluk değil bilmece olur: o aday bırakılır (cloze:false, metin yine maskeli).
  if (s === before && ansRaw && !isRomanOption(ansRaw)) {
    const stemW = new Set(contentWords(stemN).map(w => w.slice(0, 5)));
    const stems = new Set(contentWords(ansRaw).map(w => w.slice(0, 5)).filter(w => !stemW.has(w)));
    if (stems.size) {
      const m = maskWordStems(s, stems);
      const total = contentWords(before).length || 1;
      if (m.n && m.n / total <= 0.4) s = m.text;
    }
  }

  s = s.replace(/___(?:[\s,]*(?:ve|veya|ile)?[\s,]*___)+/gu, '___').replace(/\s{2,}/g, ' ').trim();
  return { text: s, cloze: s.includes('___') };
}

/** Geriye dönük ad: maskelenmiş metin. */
function maskRuleSentence(raw, q) { return maskRule(raw, q).text; }

/** Sorunun kendi kavram etiketleri (tags), sızdırmayanlar, en fazla iki. */
function safeTags(q, exclude = '') {
  const ex = normTr(exclude);
  const out = [];
  for (const t of Array.isArray(q.tags) ? q.tags : []) {
    const s = stripArticleRefs(String(t || '').replace(/[_]+/g, ' ')).trim();
    if (s.length < 3 || s.length > 48 || ARTICLE_LEFT.test(s)) continue;
    if (!/\s/.test(String(t)) && /^[a-z0-9_\-çğıöşü]+$/.test(String(t))) continue;   // makine etiketi (sure, hmgs-benzeri…)
    if (ex && (ex.includes(normTr(s)) || normTr(s).includes(ex))) continue;
    if (leaksAnswer(s, q)) continue;
    out.push(s);
    if (out.length >= 2) break;
  }
  return out;
}

/**
 * KADEME 1 — ODAK: "hangi kural?" Yalnız kavram/konu adı (madde numarası YOK) ve
 * kök ters soruyorsa tek satır uyarı. Cevabı değil, hangi çekmecede aranacağını gösterir.
 */
function buildFocus(q) {
  const topic = safeTopic(q);
  // Konu kartı yoksa sorunun kendi topicTitle alanı (AI/deneme sorularında dolu);
  // aynı ilgililik testinden geçer.
  const ownTitle = !topic && q.topicTitle ? { title: q.topicTitle } : null;
  let label = cleanTopicTitle(topic || (topicMatchesQuestion(ownTitle, q) ? ownTitle : null));
  // Başlıkta ":" sonrası genelde kanun/madde dökümü gelir ("Vergi Suçları: VUK m. 359 Bentleri…"): yalnız kavram kalır.
  if (label.includes(':')) label = label.split(':')[0].trim();
  label = stripArticleRefs(label);
  if (ARTICLE_LEFT.test(label)) label = '';
  if (label && leaksAnswer(label, q)) {
    const broader = label.split(/[:\/]/)[0].trim();
    label = broader && !leaksAnswer(broader, q) ? broader : '';
  }
  let tag = 'Konu';
  // Başlık çok uzunsa (ADHD: tek bakışta okunmalı) ilk anlamlı parçası kalır.
  if (label.length > 70) {
    const cut = label.slice(0, 64);
    const sp = cut.lastIndexOf(' ');
    label = (sp > 30 ? cut.slice(0, sp) : cut).replace(/[\s,;:–—-]+(?:ve|ile)?$/u, '').trim() + '…';
  }
  // Kavram etiketi konu adından daha keskin bir işaret verir ("Taşınır Davası").
  const tags = safeTags(q, label);
  if (tags.length) {
    if (label) label = `${label} › ${tags[0]}`;
    else { label = tags.join(' · '); tag = 'Kavram'; }
  }
  // Kavram etiketi eklenince birleşik metin doğru şıkkı içerebilir: parçalar
  // tek tek süzülür, cevabı taşıyan parça düşer.
  if (label && leaksAnswer(label, q)) {
    label = label.split(/ [›·] /).filter(part => !leaksAnswer(part, q)).join(' · ');
    if (label && leaksAnswer(label, q)) label = '';
  }
  if (!label) {
    tag = 'Konu';
    const subj = subjectName(q.subjectId);
    if (subj && !leaksAnswer(subj, q)) { label = subj; tag = 'Ders'; }
  }
  const { ask } = splitStem(q.stem || '');
  const neg = detectNegativeStem(ask);
  const note = neg.isNegative ? `Ters kök (${neg.match}): kurala aykırı olanı arıyorsun.` : '';
  if (!label && !note) return null;
  return {
    tag: label ? tag : 'Dikkat',
    text: label || note,
    note: label ? note : '',
    topicId: label && topic && tag === 'Konu' ? (topic.id || q.topicId) : ''
  };
}

/**
 * KADEME 2 — KURAL: boşluk doldurmalı hatırlama (generation effect). Öncüllü soruda
 * tek öncülün durumu. Kaynak sırası: açıklama → konu kartı → sınav tuzağı.
 * Gerçek içerik bulunamazsa null: boş cümleyle kademe doldurulmaz.
 */
function buildRule(q) {
  const ansRaw = correctOptionText(q);

  if (isRomanOption(ansRaw)) {
    const prem = premiseList(q);
    if (prem.length < 2) return null;
    const truth = new Set(String(ansRaw).match(/\b(IV|V|I{1,3})\b/gi).map(x => x.toUpperCase()));
    const seed = hashStr(String(q.id || q.stem || 'q'));
    const pick = [...prem].sort((a, b) => ((seed ^ (ROMAN_VAL[a] * 2654435761)) >>> 0) - ((seed ^ (ROMAN_VAL[b] * 2654435761)) >>> 0))[0];
    return { tag: 'Öncül', text: `${pick}. öncül ${truth.has(pick) ? 'doğru' : 'yanlış'}`, rule: false };
  }

  /* Adaylar toplanır, sonra seçilir: boşluklu (cloze) aday her zaman önce,
     çünkü doğruyu öğrencinin KENDİSİ üretmesi ipucunun bütün amacıdır.
     Açıklamadaki "Ezber:" cümlesi kuralın en damıtılmış hâlidir: öne alınır.
     Boşluk açılamayan aday yalnız başka yol yoksa, dürüst "Kural" etiketiyle. */
  const adaylar = [];
  const ekle = (raw, minLen) => {
    const { text, cloze } = maskRule(raw, q);
    if (text.length < minLen || text.replace(/___/g, '').trim().length < minLen * 0.6) return;
    if (ARTICLE_LEFT.test(text) || leaksAnswer(text, q)) return;
    adaylar.push({ text, cloze });
  };

  if (q.explanation) {
    const cumleler = splitSentences(String(q.explanation).replace(/\n+/g, ' '))
      .map((raw, i) => ({ raw, i, ezber: /^\s*(?:ezber|püf|kural)\s*[:\-]/i.test(raw) }))
      .sort((a, b) => (b.ezber - a.ezber) || (a.i - b.i));
    for (const { raw } of cumleler) {
      if (/(?<![\p{L}])[A-E]\s*(?:şıkkı|seçeneği)(?![\p{L}])/iu.test(raw)) continue;
      if (raw.length < 30 || raw.length > 260) continue;
      ekle(raw, 28);
    }
  }

  const topic = safeTopic(q);
  if (topic) {
    const chunk = matchRuleChunk(q, topic);
    if (chunk) {
      for (const field of [chunk.detail, chunk.text]) {
        if (!field) continue;
        const first = splitSentences(String(field))[0] || String(field);
        ekle(first.slice(0, 220), 25);
      }
    }
  }

  // Boşluk sayısı: 1-2 boşluk tek bakışta çözülür; 3+ boşluk bilmeceye döner
  // (ADHD: çalışma belleği yükü). Az boşluklu aday, sıra korunarak öne geçer.
  const bos = a => (a.text.match(/___/g) || []).length;
  const sec = adaylar.find(a => a.cloze && bos(a) <= 2)
    || adaylar.find(a => a.cloze && bos(a) <= 3)
    || adaylar.find(a => !a.cloze)
    || null;
  if (sec) return sec.cloze
    ? { tag: 'Kuralı tamamla', text: sec.text, rule: true }
    : { tag: 'Kural', text: sec.text, rule: true };

  try {
    const notlar = ilgiliNotlar(q, { en: 1 });
    const o = notlar && notlar[0];
    if (o && o.tur === 'tuzak' && o.veri && typeof o.veri === 'object' && o.veri.y) {
      const cand = stripArticleRefs(String(o.veri.y).replace(/\*\*/g, ''));
      if (cand.length >= 20 && !ARTICLE_LEFT.test(cand) && !leaksAnswer(cand, q)) {
        return { tag: 'Sık tuzak', text: cand, rule: true };
      }
    }
  } catch (_) {}

  return null;
}

/**
 * Bir soru için ipucu paketi. Her kademe GERÇEK bilgi taşır; taşıyamıyorsa hiç
 * üretilmez (süs kademe yok). Sayı 0-2 arası değişir.
 * @returns {{levels: object[], max: number}}
 */
export function buildHints(q) {
  const levels = [];
  const focus = buildFocus(q);
  if (focus) levels.push(focus);
  const rule = buildRule(q);
  if (rule) levels.push(rule);
  return { levels, max: levels.length };
}

/** Eski çağrılar için boş bırakıldı: ipucu artık şık çizmez. */
export function applyHintEliminations() {}

/**
 * Soru kartı içine gömülen sakin ipucu paneli.
 * @param {object} pack  buildHints() çıktısı
 * @param {number} level 1..pack.max (içerik yoksa 1: boş durum)
 * @param {{stepAct:string, closeAct:string, aiAct:string}} acts
 */
export function hintPanelHTML(pack, level, acts) {
  if (!pack || !level) return '';
  const max = pack.max;
  const lvl = Math.max(1, Math.min(Math.max(1, max), level));
  const shown = pack.levels.slice(0, lvl);
  const topicId = (pack.levels.find(l => l.topicId) || {}).topicId || '';
  const dots = max > 1
    ? `<span class="ipucu-steps" aria-label="Kademe ${lvl} / ${max}">${pack.levels.map((_, i) => `<span class="ipucu-step-dot${i < lvl ? ' on' : ''}"></span>`).join('')}</span>`
    : '';
  const more = max > lvl ? pack.levels[lvl] : null;
  const moreLabel = more ? (more.rule ? 'Kuralı göster' : (more.tag === 'Öncül' ? 'Öncül ipucu' : 'Sonraki ipucu')) : '';

  const rows = shown.length ? shown.map(l => `
        <div class="ipucu-row${l.rule ? ' is-rule' : ''}">
          <span class="ipucu-tag">${esc(l.tag)}</span>
          <span class="ipucu-val">${esc(l.text)}${l.note ? `<span class="ipucu-note">${esc(l.note)}</span>` : ''}</span>
        </div>`).join('')
    : `<div class="ipucu-row"><span class="ipucu-val">Bu soru için ayrı bir ipucu yok. Konudan hatırlamaya çalış; olmazsa yapay zekaya kopyala.</span></div>`;

  return `
    <div class="ipucu-panel" id="ipucu-panel" role="region" aria-label="İpucu">
      <div class="ipucu-head">
        <div class="ipucu-title-wrap">
          <span class="ipucu-k">İpucu</span>
          ${dots}
        </div>
        <div class="ipucu-head-acts">
          <button type="button" class="ipucu-ai-link" data-act="${esc(acts.aiAct)}" title="Soruyu ve beş şıkkı yapay zeka ipucu istemi olarak kopyala (G)">Yapay zekaya kopyala <span class="kbd">G</span></button>
          <button type="button" class="ipucu-close" data-act="${esc(acts.closeAct)}" aria-label="İpucunu gizle" title="Gizle">✕</button>
        </div>
      </div>
      <div class="ipucu-body">${rows}
      </div>
      ${moreLabel || topicId ? `
      <div class="ipucu-foot">
        ${moreLabel ? `<button type="button" class="btn btn-2 btn-s ipucu-more-btn" data-act="${esc(acts.stepAct)}">
          <span>${esc(moreLabel)}</span><span class="kbd">H</span>
        </button>` : ''}
        ${topicId ? `<button type="button" class="btn btn-s ipucu-read-btn" data-act="go-flow-topic" data-topic="${esc(topicId)}" title="Konuyu okumak için Konular ekranına geçer; soruya sonra dönersin">Konuyu oku</button>` : ''}
      </div>` : ''}
    </div>`;
}
