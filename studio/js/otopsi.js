/* ==========================================================================
   otopsi.js — DENEME OTOPSİSİ (saf fonksiyonlar, DOM yok)

   Fikir kaynağı: lichess maç incelemesi (lichess-org/lila, AGPL-3.0;
   modules/analyse AccuracyPercent.scala, modules/tree Advice.scala).
   Kod kopyalanmadı, yalnız yöntem alındı:
     · lichess bir hamleyi "kazanma şansında ne kadar kayıp" diye yargılar
       ve eşiğe göre adlandırır (0,1 / 0,2 / 0,3). Burada kayıp, sorunun
       kendisi değil, hatanın türüdür: emin + hızlı yanlış, uzun süre verip
       yine kaçırılan soru, çeyrekteki beklenmedik düşüş.
     · lichess oyunu açılış / orta oyun / oyun sonu diye böler. Burada
       kitapçık dört çeyreğe bölünür. Kitapçık ders sırasıyla dizili olduğu
       için (Anayasa önde, Genel Kamu sonda) çıplak isabet yorgunluğu
       dersten ayıramaz; o yüzden her çeyrek, kullanıcının o derslerdeki
       kendi isabetiyle (soru başına p) kıyaslanır ve yalnız istatistik
       olarak anlamlı düşüş işaretlenir (z ≤ -1,64 ve en az 3 doğru eksik).
     · Cevap değiştirme sayılır. Kruger, Wirtz & Miller 2005 (JPSP 88:725):
       değiştirilen cevaplar çoğunlukla yanlıştan doğruya gider, "ilk
       içgüdü" inancı yanılgıdır. Kullanıcıya kendi sayısı gösterilir.

   Girdi: deneme sonucu (exam.js finish). Eski kayıtlarda map[].ms yok;
   o zaman süre bilgisi yalnız döküm satırlarından (review[].ms) gelir ve
   çeyrek süresi / süre bantları hesaplanmaz.
   ========================================================================== */

export const ACELE_MS = 25000;     // Neon önerisi; 26 Eylül verisi: 15-30 sn isabet %44
export const TUZAK_MS = 100000;    // 75 sn üstü isabet %29 (26 Eylül, dört deneme)
export const BIRAK_SN = 75;        // tuzak bulgusundaki öneri eşiği
const Z_ESIK = -1.64;
const MIN_EKSIK = 3;
const MIN_BULGU = 3;
const ERKEN_DK = 20;

const YANLIS = new Set(['kavram', 'eksik']);

/** Sonucun bütün soruları: { no, b, ms|null, p|null, ilk|null }. */
export function satirlar(r) {
  const rv = new Map((r.review || []).map(x => [x.no, x]));
  if (Array.isArray(r.map) && r.map.length) {
    return r.map.map((e, i) => {
      const no = i + 1;
      const ham = Number.isFinite(e.ms) ? e.ms : (rv.get(no)?.ms || null);
      const ms = ham === null ? null : Math.max(0, ham);
      return { no, b: e.b, ms: ms || null, p: Number.isFinite(e.p) ? e.p : null, ilk: e.ilk || null, dogru: e.c || rv.get(no)?.correct || null };
    });
  }
  return (r.review || []).map(x => ({ no: x.no, b: x.bucket, ms: x.ms || null, p: null, ilk: null, dogru: x.correct || null }));
}

function ceyrekler(s, total) {
  const n = Math.max(1, total || s.length);
  const boy = Math.ceil(n / 4);
  const out = [];
  for (let k = 0; k < 4; k++) {
    const bas = k * boy + 1, son = Math.min(n, (k + 1) * boy);
    if (bas > son) break;
    const dilim = s.filter(x => x.no >= bas && x.no <= son);
    const ok = dilim.filter(x => x.b === 'ok' || x.b === 'sans').length;
    const pli = dilim.filter(x => x.p !== null);
    const tamP = pli.length === dilim.length && dilim.length > 0;
    const beklenen = tamP ? pli.reduce((a, x) => a + x.p, 0) : null;
    const varyans = tamP ? pli.reduce((a, x) => a + x.p * (1 - x.p), 0) : null;
    const z = tamP && varyans > 0 ? (ok - beklenen) / Math.sqrt(varyans) : null;
    const tamMs = dilim.length > 0 && dilim.every(x => x.ms !== null);
    out.push({
      k: k + 1, bas, son, n: dilim.length, ok,
      acc: dilim.length ? ok / dilim.length : null,
      beklenen, z,
      dusuk: z !== null && z <= Z_ESIK && beklenen - ok >= MIN_EKSIK,
      dk: tamMs ? dilim.reduce((a, x) => a + x.ms, 0) / 60000 : null
    });
  }
  return out;
}

function bantlar(s) {
  if (!s.length || !s.every(x => x.ms !== null)) return null;
  const tanim = [['30 sn altı', 0, 30000], ['30-75 sn', 30000, 75000], ['75 sn üstü', 75000, Infinity]];
  return tanim.map(([ad, a, b]) => {
    const d = s.filter(x => x.ms >= a && x.ms < b && x.b !== 'bos');
    const ok = d.filter(x => x.b === 'ok' || x.b === 'sans').length;
    return { ad, n: d.length, ok, acc: d.length ? ok / d.length : null };
  });
}

/** Cevap değiştirme: ilk cevap kaydı olan sorular. */
function degisim(s) {
  const d = s.filter(x => x.ilk && x.dogru && x.b !== 'bos');
  let yd = 0, dy = 0, yy = 0;
  for (const x of d) {
    const ilkDogru = x.ilk === x.dogru;
    const sonDogru = x.b === 'ok' || x.b === 'sans';
    if (!ilkDogru && sonDogru) yd++;
    else if (ilkDogru && !sonDogru) dy++;
    else yy++;
  }
  return { n: d.length, yd, dy, yy };
}

/**
 * Otopsi: çeyrekler, süre bantları, acele ve tuzak listeleri, cevap
 * değiştirme ve en fazla iki bulgu. Bulgu yalnız eşiği geçerse yazılır;
 * hiçbiri geçmezse boş dizi döner ve ekranda hiçbir şey çıkmaz.
 */
export function otopsi(r) {
  if (!r) return null;
  const s = satirlar(r);
  const total = r.total || s.length;
  const ceyrek = ceyrekler(s, total);
  const acele = s.filter(x => x.b === 'kavram' && x.ms !== null && x.ms > 0 && x.ms < ACELE_MS).map(x => x.no);
  const tuzakS = s.filter(x => (YANLIS.has(x.b) || x.b === 'bos') && x.ms !== null && x.ms >= TUZAK_MS);
  const tuzak = tuzakS.map(x => x.no);
  const tuzakDk = tuzakS.reduce((a, x) => a + x.ms, 0) / 60000;
  const limitMs = r.limitMs || (total <= 30 ? 38 * 60000 : total <= 100 ? 130 * 60000 : 155 * 60000);
  const kalanDk = Number.isFinite(r.durationMs) ? Math.max(0, (limitMs - r.durationMs) / 60000) : null;
  const kusku = s.filter(x => x.b === 'eksik' || x.b === 'sans').length;
  const deg = degisim(s);

  const aday = [];
  if (acele.length >= MIN_BULGU) aday.push({
    tur: 'acele', etki: acele.length, f: 'acele',
    metin: `${acele.length} soruda 25 sn dolmadan emin olup yanıldın. Kökü ikinci kez oku.`
  });
  if (tuzak.length >= MIN_BULGU) aday.push({
    tur: 'tuzak', etki: tuzak.length, f: 'tuzak',
    metin: `${tuzak.length} soruya 100 sn'den fazla verip kaçırdın (${Math.round(tuzakDk)} dk). ${BIRAK_SN} sn'yi geçince işaretle, geç.`
  });
  const dusukler = ceyrek.filter(c => c.dusuk);
  if (dusukler.length) {
    const c = dusukler.reduce((a, b) => (b.beklenen - b.ok > a.beklenen - a.ok ? b : a));
    const eksik = Math.round(c.beklenen - c.ok);
    const son = c.k === ceyrek.length;
    aday.push({
      tur: 'ceyrek', etki: eksik, f: null, k: c.k,
      metin: son
        ? `Son çeyrekte kendi düzeyinin ${eksik} doğru altındasın. ${c.bas - 1}. sorudan sonra 30 sn göz molası ver.`
        : `${c.bas}-${c.son}. sorularda kendi düzeyinin ${eksik} doğru altındasın.`
    });
  }
  if (kalanDk !== null && kalanDk >= ERKEN_DK && kusku > 0) aday.push({
    tur: 'erken', etki: kusku, f: 'kusku',
    metin: `${Math.round(kalanDk)} dk kullanmadan bitirdin; ${kusku} kuşkulu sorun vardı.`
  });
  aday.sort((a, b) => b.etki - a.etki);
  const bulgular = aday.slice(0, 2);
  if (deg.n >= MIN_BULGU && bulgular.length < 2) bulgular.push({
    tur: 'degisim', etki: deg.n, f: null,
    metin: `${deg.n} cevabı değiştirdin: ${deg.yd} doğruya, ${deg.dy} yanlışa döndü.`
  });

  return { ceyrek, bantlar: bantlar(s), acele, tuzak, tuzakDk, kalanDk, kusku, degisim: deg, bulgular };
}
