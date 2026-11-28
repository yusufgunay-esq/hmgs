/* أَعُوذُ بِاللَّهِ مِنَ الشَّيْطَانِ الرَّجِيمِ
   بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
   رَبِّ يَسِّرْ وَلَا تُعَسِّرْ رَبِّ تَمِّمْ بِالْخَيْرِ
   ==========================================================================
   ipucu.js — UYGULAMA İÇİ 3 KADEMELİ İPUCU MOTORU (SCAFFOLDED RETRIEVAL)
   --------------------------------------------------------------------------
   Bilimsel temel (Finn & Metcalfe 2010, Memory & Cognition; Little & Bjork 2012):
   Cevabı doğrudan göstermek veya kullanıcıyı uygulamadan çıkarıp başka sekmeye
   göndermek yerine, öğrencinin doğruyu KENDİSİ üretmesini sağlayan 3 kademeli
   iskele sunar:
     1. Çerçeve  : Ders + sızdırmayan konu/madde çapası (şema aktivasyonu)
     2. Eleme    : 2 yanlış çeldiriciyi ekranda çizer (50/50 rekabetçi ayrım)
     3. Kural    : Doğru şık ve benzersiz sayılar "___" ile maskelenmiş çekirdek
                   kural veya sınav tuzağı (boşluk doldurmalı hatırlama)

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

/** Kanun ve madde numarasını ayıklar, parantez içi cevap sızıntılarını atar. */
function extractSafeBasis(q) {
  const b = String(q.legalBasis || '').trim();
  if (!b) return '';
  // İlk madde grubunu al (çok uzun türetilmiş künyeleri kısalt), parantez içi açıklamaları sil
  const first = b.split('·')[0].trim();
  const clean = first
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+\/\s+[A-ZÇĞİÖŞÜa-zçğıöşü][^,;]*$/g, '')
    .trim();
  if (!clean || clean.length > 56) return '';
  if (!/(?:\bm\.|\bmd\.|\bmadde\b|\bsk\b|anayasa|tmk|tbk|ttk|hmk|tck|cmk|iik|iyuk|vuk|gvk|möhuk)/i.test(clean)) {
    return '';
  }
  return leaksAnswer(clean, q) ? '' : clean;
}

function cleanTopicTitle(topic) {
  if (!topic || !topic.title) return '';
  return String(topic.title)
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Kademe 1: Şema ve çerçeve (ders + güvenli konu + güvenli kanun/madde künyesi). */
function buildLevel1(q) {
  const rawSubj = subjectName(q.subjectId);
  const subj = rawSubj && !leaksAnswer(rawSubj, q) ? rawSubj : '';
  const topic = q.topicId ? topicById.get(q.topicId) : null;
  let topicLabel = cleanTopicTitle(topic);
  if (topicLabel && leaksAnswer(topicLabel, q)) {
    const broader = topicLabel.split(/[:\/]/)[0].trim();
    topicLabel = broader && !leaksAnswer(broader, q) ? broader : '';
  }
  const basis = extractSafeBasis(q);
  const parts = [subj, topicLabel, basis].filter(Boolean);
  let line = parts.join(' · ');
  if (!line || leaksAnswer(line, q)) {
    line = basis && !leaksAnswer(basis, q) ? basis : 'İlgili hukuk kuralının kapsamını ve istisnasını yokla';
  }
  return {
    subject: subj,
    topic: topicLabel,
    basis,
    line
  };
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Kademe 2: Kullanıcının henüz elemediği yanlış şıklardan en fazla 2 tanesini seçer. */
export function pickDistractorsToEliminate(q, alreadyStruck = []) {
  if (!q || !Array.isArray(q.options)) return [];
  const struck = new Set(alreadyStruck || []);
  const wrong = q.options
    .filter(o => o && o.key && o.key !== q.correct && !struck.has(o.key))
    .map(o => o.key);
  if (wrong.length <= 1) return [];
  // Soru başına sabit deterministik sıralama (yeniden çizimde zıplamasın)
  const seed = hashStr(String(q.id || q.stem || 'q'));
  const ordered = [...wrong].sort((a, b) => {
    const ha = (seed ^ (a.charCodeAt(0) * 2654435761)) >>> 0;
    const hb = (seed ^ (b.charCodeAt(0) * 2654435761)) >>> 0;
    return ha - hb;
  });
  // En az 2 seçenek (1 doğru + 1 çeldirici) ayakta kalsın
  const take = Math.min(2, ordered.length - 1);
  return ordered.slice(0, Math.max(0, take)).sort();
}

/** Açıklama veya kural metnindeki doğru şık/sayı parçalarını "___" ile maskeler. */
function maskRuleSentence(raw, q) {
  let s = String(raw || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';

  // Şık harfi veya "Ezber:" ön eklerini temizle
  s = s.replace(/^(?:(?:ezber|not|dikkat|kural|özet)\s*[:\-]\s*)/i, '');
  s = s.replace(/^(?:doğru\s+(?:cevap|şık|seçenek)\s*[A-E](?:'dir|'dır|'dur|'dür)?[.,:;]?\s*)/i, '');
  s = s.replace(/\b[A-E]\s*(?:şıkkı|seçeneği)\s*(?:doğrudur|yanlıştır|doğru|yanlış)[.,:;]?\s*/gi, '');

  const ansRaw = correctOptionText(q);
  const ansN = normTr(ansRaw);
  const stemN = normTr(q.stem || '');

  // Birebir doğru şık ifadesini boşluğa çevir
  if (ansRaw && ansRaw.length >= 3 && !isRomanOption(ansRaw) && !stemN.includes(ansN)) {
    const exactRe = new RegExp(escapeRe(ansRaw), 'gi');
    s = s.replace(exactRe, '___');
  }

  // Doğru şıktaki kökte olmayan sayı/süre/kesirleri boşluğa çevir
  const ansNums = numberTokens(ansRaw).filter(num => !stemN.includes(num));
  for (const num of ansNums) {
    const re = new RegExp(`(?<![0-9])${escapeRe(num)}(?![0-9])`, 'gi');
    s = s.replace(re, '___');
  }

  // Çift boşlukları toparla
  s = s.replace(/(?:___\s*){2,}/g, '___ ').replace(/\s{2,}/g, ' ').trim();
  return s;
}

/** Kademe 3: Boşluk doldurmalı kural ipucu (asla doğru şıkkı sızdırmaz). */
function buildLevel3(q) {
  const ansRaw = correctOptionText(q);
  const isRoman = isRomanOption(ansRaw);

  // 1. Öncelik: Açıklamadan maskelenmiş çekirdek kural cümlesi (Roma rakamlı öncül sorusu değilse)
  if (!isRoman && q.explanation) {
    const sents = splitSentences(String(q.explanation).replace(/\n+/g, ' '));
    for (const raw of sents) {
      if (/\b[A-E]\s*(?:şıkkı|seçeneği)\b/i.test(raw)) continue;
      if (raw.length < 30 || raw.length > 260) continue;
      const masked = maskRuleSentence(raw, q);
      if (masked.length >= 28 && !leaksAnswer(masked, q)) {
        return { text: masked, source: 'Kural ipucu' };
      }
    }
  }

  // 2. Öncelik: Konu kartının soruya eşleşen alt kuralı (detail veya text)
  const topic = q.topicId ? topicById.get(q.topicId) : null;
  if (topic) {
    const chunk = matchRuleChunk(q, topic);
    if (chunk) {
      for (const field of [chunk.detail, chunk.text]) {
        if (!field) continue;
        const firstSent = splitSentences(String(field))[0] || String(field);
        const masked = maskRuleSentence(firstSent.slice(0, 220), q);
        if (masked.length >= 25 && !leaksAnswer(masked, q)) {
          return { text: masked, source: 'Konu kuralı' };
        }
      }
    }
  }

  // 3. Öncelik: Notlar eşleşmesindeki güvenli sınav tuzağı (yalnız "Kurulan" tuzağı)
  try {
    const notlar = ilgiliNotlar(q, { en: 1 });
    if (notlar && notlar.length) {
      const o = notlar[0];
      if (o.tur === 'tuzak' && o.veri && typeof o.veri === 'object' && o.veri.y) {
        const cand = `Sık kurulan tuzak: ${String(o.veri.y).replace(/\*\*/g, '')}`;
        if (!leaksAnswer(cand, q)) return { text: cand, source: 'Sınav tuzağı' };
      }
    }
  } catch (_) {}

  // 4. Güvenli yapısal yönlendirme (sıfır sızıntı garantisi)
  const { ask } = splitStem(q.stem || '');
  const neg = detectNegativeStem(ask);
  if (isRoman) {
    return {
      text: 'Öncülleri tek tek kesin doğru ya da kesin yanlış diye ayır; tek bir öncülü elediğinde seçeneklerin yarısından fazlası düşer.',
      source: 'Çözüm yönü'
    };
  }
  if (neg.isNegative) {
    return {
      text: `Bu soru ters kök (${neg.match}). Dört doğru ifadeyi ayıklayıp kurala aykırı tek istisnayı veya süre/merci kaymasını yakala.`,
      source: 'Çözüm yönü'
    };
  }
  return {
    text: 'Kalan seçenekler arasındaki tek şart farkına (süre başlangıcı, yetkili merci veya şekil koşulu) odaklan.',
    source: 'Çözüm yönü'
  };
}

/**
 * Bir soru için 3 kademeli ipucu paketini hazırlar.
 * @param {object} q
 * @param {string[]} [alreadyStruck]
 */
export function buildHints(q, alreadyStruck = []) {
  const l1 = buildLevel1(q);
  const elim = pickDistractorsToEliminate(q, alreadyStruck);
  const l2 = {
    eliminate: elim,
    line: elim.length
      ? `${elim.join(' ve ')} elendi · kalan seçenekleri karşılaştır`
      : 'Zaten iki seçeneğe indin · son ayrımı netleştir'
  };
  const l3 = buildLevel3(q);
  return { l1, l2, l3 };
}

/** Kademe 2'de elenen yanlış şıkları DOM'da işaretler (kullanıcı çizgisine dokunmaz). */
export function applyHintEliminations(viewSel, keys = []) {
  if (typeof document === 'undefined' || !keys || !keys.length) return;
  const root = document.querySelector(viewSel);
  if (!root) return;
  for (const k of keys) {
    const btn = root.querySelector(`.opt[data-key="${k}"]`);
    if (btn && !btn.classList.contains('done')) {
      btn.classList.add('struck-hint');
    }
  }
}

/**
 * Soru kartı içine gömülen sakin, 3 kademeli ipucu panelini üretir.
 * @param {object} pack  buildHints() çıktısı
 * @param {number} level 1 | 2 | 3
 * @param {{stepAct:string, closeAct:string, aiAct:string}} acts
 */
export function hintPanelHTML(pack, level, acts) {
  if (!pack || !level) return '';
  const lvl = Math.max(1, Math.min(3, level));
  const dots = [1, 2, 3].map(i => `<span class="ipucu-step-dot${i <= lvl ? ' on' : ''}"></span>`).join('');
  const nextLabel = lvl === 1
    ? (pack.l2.eliminate.length ? `${pack.l2.eliminate.length} şık ele` : 'Sonraki ipucu')
    : (lvl === 2 ? 'Kural ipucunu göster' : '');

  return `
    <div class="ipucu-panel" id="ipucu-panel" role="region" aria-label="Kademeli ipucu">
      <div class="ipucu-head">
        <div class="ipucu-title-wrap">
          <span class="ipucu-k">İpucu</span>
          <span class="ipucu-steps" aria-label="Kademe ${lvl} / 3">${dots}</span>
        </div>
        <div class="ipucu-head-acts">
          <button type="button" class="ipucu-ai-link" data-act="${esc(acts.aiAct)}" title="Soruyu ve beş şıkkı yapay zeka ipucu istemi olarak kopyala (G)">Yapay zekaya kopyala <span class="kbd">G</span></button>
          <button type="button" class="ipucu-close" data-act="${esc(acts.closeAct)}" aria-label="İpucunu gizle" title="Gizle">✕</button>
        </div>
      </div>
      <div class="ipucu-body">
        <div class="ipucu-row">
          <span class="ipucu-tag">Çerçeve</span>
          <span class="ipucu-val">${esc(pack.l1.line)}</span>
        </div>
        ${lvl >= 2 ? `
        <div class="ipucu-row">
          <span class="ipucu-tag">Eleme</span>
          <span class="ipucu-val">${esc(pack.l2.line)}</span>
        </div>` : ''}
        ${lvl >= 3 ? `
        <div class="ipucu-row is-rule">
          <span class="ipucu-tag">${esc(pack.l3.source)}</span>
          <span class="ipucu-val">${esc(pack.l3.text)}</span>
        </div>` : ''}
      </div>
      ${nextLabel ? `
      <div class="ipucu-foot">
        <button type="button" class="btn btn-2 btn-s ipucu-more-btn" data-act="${esc(acts.stepAct)}">
          <span>${esc(nextLabel)}</span><span class="kbd">H</span>
        </button>
      </div>` : ''}
    </div>`;
}
