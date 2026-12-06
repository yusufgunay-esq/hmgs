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
     1. Odak  : hangi kural? Yalnız konu adı (+ ters kökse tek satır uyarı).
                Kanun/madde numarası ASLA yok: HMGS madde numarası sormaz.
     2. Kural : doğru şık ve sayılar "___" ile maskelenmiş kural cümlesi
                (boşluk doldurmalı hatırlama) ya da öncüllü soruda tek öncülün durumu.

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

function numberTokens(s) {
  const n = normTr(s);
  const out = [];
  for (const m of n.matchAll(/\d+(?:[.,/]\d+)?(?:\s*(?:gün|hafta|ay|yıl|saat|tl|lira|bin|milyon|kat))?/g)) {
    out.push(m[0].trim());
  }
  return out;
}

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
  const ansNums = numberTokens(ansRaw).filter(num => !stemN.includes(num));
  for (const num of ansNums) {
    const re = new RegExp(`(?<![0-9])${escapeRe(num)}(?![0-9])`, 'i');
    if (re.test(nt)) return true;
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

/** HMGS madde numarası sormaz: ipucu metninden kanun/madde künyesini siler. */
const ARTICLE_REF = /\b(?:[A-ZÇĞİÖŞÜ]{2,8}\s+)?(?:m|md)\.\s*\d+(?:\/\d+)?(?:-\d+)?(?:\s*(?:vd\.|ve\s+devamı))?/g;
const ARTICLE_LEFT = /\b(?:m|md)\.\s*\d|\bmadde\s*\d|\b\d{3,4}\s+sayılı\b/i;

function stripArticleRefs(s) {
  return String(s || '')
    .replace(/\s*\([^)]*\b(?:m|md)\.\s*\d[^)]*\)/g, '')
    .replace(ARTICLE_REF, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Açıklama veya kural metnindeki doğru şık/sayı parçalarını "___" ile maskeler. */
function maskRuleSentence(raw, q) {
  let s = String(raw || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';

  s = s.replace(/^(?:(?:ezber|not|dikkat|kural|özet)\s*[:\-]\s*)/i, '');
  s = s.replace(/^(?:doğru\s+(?:cevap|şık|seçenek)\s*[A-E](?:'dir|'dır|'dur|'dür)?[.,:;]?\s*)/i, '');
  s = s.replace(/\b[A-E]\s*(?:şıkkı|seçeneği)\s*(?:doğrudur|yanlıştır|doğru|yanlış)[.,:;]?\s*/gi, '');
  s = stripArticleRefs(s);

  const ansRaw = correctOptionText(q);
  const ansN = normTr(ansRaw);
  const stemN = normTr(q.stem || '');

  if (ansRaw && ansRaw.length >= 3 && !isRomanOption(ansRaw) && !stemN.includes(ansN)) {
    s = s.replace(new RegExp(escapeRe(ansRaw), 'gi'), '___');
  }

  const ansNums = numberTokens(ansRaw).filter(num => !stemN.includes(num));
  for (const num of ansNums) {
    s = s.replace(new RegExp(`(?<![0-9])${escapeRe(num)}(?![0-9])`, 'gi'), '___');
  }

  s = s.replace(/(?:___\s*){2,}/g, '___ ').replace(/\s{2,}/g, ' ').trim();
  return s;
}

/**
 * KADEME 1 — ODAK: "hangi kural?" Yalnız kavram/konu adı (madde numarası YOK) ve
 * kök ters soruyorsa tek satır uyarı. Cevabı değil, hangi çekmecede aranacağını gösterir.
 */
function buildFocus(q) {
  const topic = safeTopic(q);
  let label = cleanTopicTitle(topic);
  // Başlıkta ":" sonrası genelde kanun/madde dökümü gelir ("Vergi Suçları: VUK m. 359 Bentleri…"): yalnız kavram kalır.
  if (label.includes(':')) label = label.split(':')[0].trim();
  label = stripArticleRefs(label);
  if (ARTICLE_LEFT.test(label)) label = '';
  if (label && leaksAnswer(label, q)) {
    const broader = label.split(/[:\/]/)[0].trim();
    label = broader && !leaksAnswer(broader, q) ? broader : '';
  }
  let tag = 'Konu';
  if (!label) {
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

  if (q.explanation) {
    for (const raw of splitSentences(String(q.explanation).replace(/\n+/g, ' '))) {
      if (/\b[A-E]\s*(?:şıkkı|seçeneği)\b/i.test(raw)) continue;
      if (raw.length < 30 || raw.length > 260) continue;
      const masked = maskRuleSentence(raw, q);
      if (masked.length >= 28 && !ARTICLE_LEFT.test(masked) && !leaksAnswer(masked, q)) {
        return { tag: 'Kuralı tamamla', text: masked, rule: true };
      }
    }
  }

  const topic = safeTopic(q);
  if (topic) {
    const chunk = matchRuleChunk(q, topic);
    if (chunk) {
      for (const field of [chunk.detail, chunk.text]) {
        if (!field) continue;
        const first = splitSentences(String(field))[0] || String(field);
        const masked = maskRuleSentence(first.slice(0, 220), q);
        if (masked.length >= 25 && !ARTICLE_LEFT.test(masked) && !leaksAnswer(masked, q)) {
          return { tag: 'Kuralı tamamla', text: masked, rule: true };
        }
      }
    }
  }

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
