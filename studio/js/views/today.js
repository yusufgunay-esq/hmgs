/* ==========================================================================
   views/today.js — BUGÜN: TEK KARAR EKRANI
   Kullanıcı bu ekranda ne çalışacağına karar vermez; koç karar verir ve
   gerekçesini söyler. Seçenekler ikincil kalır.
   ========================================================================== */
/* © 2026 Yusuf GÜNAY — Tüm Hakları Saklıdır / All Rights Reserved.
   Bu dosya HMGS projesinin tescilli kaynak kodudur. İzinsiz kopyalama, türetme
   veya yeniden yayınlama yasaktır. Lisans: depo kökündeki LICENSE dosyası. */

import { esc, $, pct } from '../ui.js';
import { subjectName, topicById, aiQuestions, pastExamQuestions } from '../data.js';
import { daysLeft, lastExam, PASS_CORRECT, state, examDateLabel } from '../store.js';
import { nextAction, srsSummary, allSubjectMastery,
  MASTERY_LABEL, bleedingTopics, bleedingTags, dueQuestions,
  examGap, worstExamSubjects, answerQualitySignals } from '../engine.js';
import { rota } from '../rota.js';
import { koc } from '../koc.js';
import { ritim } from '../ritim.js';
import { active as examActive } from './exam.js';
import { sessionBrief } from './practice.js';
import { adhdSettings } from '../adhd.js';

export function render() {
  const host = $('#view-today');
  if (!host) return;

  const r = rota({ examActive: examActive() });
  const k = koc();
  const rt = ritim(k.hedef, adhdSettings().dailyMin);
  const srs = srsSummary();
  const d = daysLeft();

  const ex = lastExam();
  const nextDue = nextDueDate();
  const bleeding = bleedingTopics(5);
  const bleedingT = bleedingTags(6);
  const mastery = allSubjectMastery().filter(s => s.pool > 0);

  const auto = mastery.filter(s => s.mastery.state === 'auto').length;
  const effort = mastery.filter(s => s.mastery.state === 'effort').length;
  const untouched = mastery.filter(s => s.mastery.state === 'none').length;

  // Deneme teşhisi — ham veriden, bayat /api/profil'e bağlı değil.
  const gap = examGap();
  const worst = worstExamSubjects(5);
  const sig = answerQualitySignals();

  const aiCount = aiQuestions().length;
  const realCount = pastExamQuestions().length;

  // SON DÖRT GÜN (23 Eylül 2026): ekranda yalnız rota ve üç sayı kalır.
  // Aşağıdaki panoların (kanayan konular, etiketler, ders listesi, teşhis)
  // hepsi 2-4 cevaplık örneklemlerden "%100 hata" üretiyordu ve her biri
  // rotadan sapan bir düğme taşıyordu. Zayıf konular artık rotada "Konu ödevi"
  // olarak geliyor; ders seçimi akışın karma motorunda.
  if (r.D >= 0 && r.D <= 4) {
    host.innerHTML = `
    <div class="wrap">
      ${yarimSetHTML()}
      ${rotaHTML(r, k, rt)}
      <div class="grid grid-3" style="margin-top:1.25rem">
        <div class="metric">
          <div class="metric-k">Sınava kalan</div>
          <div class="metric-v">${d}<span style="font-size:0.85rem;font-weight:600"> gün</span></div>
          <div class="metric-n">${examDateLabel()} · 10.15 · giriş belgesindeki saatte binada ol</div>
        </div>
        <div class="metric">
          <div class="metric-k">Bugün çözülen</div>
          <div class="metric-v">${r.bugun.toplam}<span style="font-size:0.85rem;font-weight:600;color:var(--ink-3)"> soru</span></div>
          <div class="metric-n">${r.bugun.toplam ? `${r.bugun.dogru} doğru · ${pct((r.bugun.dogru / r.bugun.toplam) * 100)}` : 'henüz başlamadın'} · deneme hariç</div>
        </div>
        <div class="metric">
          <div class="metric-k">Son deneme</div>
          <div class="metric-v" style="${ex ? (ex.pass ? 'color:var(--ok)' : 'color:var(--no)') : 'color:var(--ink-3)'}">${ex ? ex.correct : '–'}<span style="font-size:0.85rem;font-weight:600;color:var(--ink-3)"> / ${PASS_CORRECT} doğru</span></div>
          <div class="track ${ex && ex.pass ? 'ok' : 'no'}"><i style="width:${ex ? Math.min(100, (ex.correct / PASS_CORRECT) * 100) : 0}%"></i></div>
          <div class="metric-n">${ex ? `${new Date(ex.at).toLocaleDateString('tr-TR')}${ex.durationMs ? ` · ${Math.round(ex.durationMs / 60000)} dk kullandın` : ''}` : 'henüz deneme çözülmedi'}</div>
        </div>
      </div>
      ${r.D === 0 ? '' : `<details class="today-serbest" style="margin-top:1.25rem">
        <summary class="section-label" style="cursor:pointer">Rotanın dışında çalışmak istersen</summary>
        <div class="btn-row" style="margin-top:0.6rem">
          <button class="btn btn-2 btn-s" data-act="practice-pastexam">Arşiv soruları · ${realCount}</button>
          <button class="btn btn-2 btn-s" data-act="start-deadlines">Süreler ve sayılar · 20</button>
          <button class="btn btn-2 btn-s" data-act="practice-core-karma">Karma akış</button>
          <button class="btn btn-2 btn-s" data-act="go-exam">Deneme sayfası</button>
        </div>
      </details>`}
    </div>`;
    return;
  }

  const cleanMode = adhdSettings().cleanToday;
  const detailsBody = `
      <div class="grid grid-2" style="margin-top:1rem">
        <div class="metric">
          <div class="metric-k">Tekrar sırası</div>
          <div class="metric-v" style="${srs.due ? 'color:var(--warn)' : ''}">${srs.due}</div>
          <div class="metric-n">${srs.tracked} soru takipte · ${srs.reviewing} yoklamada · ${srs.ready} sınava hazır${srs.struggling ? ` · ${srs.struggling} inatçı` : ''}</div>
          ${srs.due
            ? `<button class="btn btn-s" style="margin-top:0.5rem;width:100%"
                 data-act="review-due" data-count="${Math.min(srs.due, 20)}">Tekrarları çöz (${Math.min(srs.due, 20)})</button>`
            : (srs.tracked
                ? `<div class="metric-n" style="margin-top:0.4rem">${nextDue ? `sıradaki tekrar ${nextDue}` : 'bekleyen tekrar yok'}</div>`
                : `<div class="metric-n" style="margin-top:0.4rem">henüz tekrar kaydı yok</div>`)}
        </div>
        <div class="metric">
          <div class="metric-k">Otomatikleşen ders</div>
          <div class="metric-v" style="color:var(--ok)">${auto}<span style="font-size:0.85rem;font-weight:600;color:var(--ink-3)"> / ${mastery.length}</span></div>
          <div class="metric-n">${effort} gelişiyor · ${untouched} yeni</div>
        </div>
      </div>

      ${diagnosisHTML(gap, worst, sig)}

      ${bleeding.length ? `
        <div class="section-label">En yüksek getirili konular · hızlı net kazancı</div>
        ${bleeding.map(b => `
          <div class="subj">
            <div>
              <div class="subj-name">${esc(b.topic.title.replace(/^\s*\d+\.\s*/, ''))}</div>
              <div class="subj-meta">${esc(subjectName(b.topic.subjectId))} · ${b.wrong}/${b.n} tekrar bekliyor</div>
            </div>
            <div class="subj-right">
              <span class="chip amber">${b.wrong} açık</span>
              <button class="btn btn-2 btn-s" data-act="go-flow-topic" data-topic="${esc(b.topicId)}">Konuyu oku</button>
            </div>
          </div>`).join('')}` : ''}

      ${bleedingT.length ? `
        <div class="section-label">Öncelikli etiketler · senin verinden</div>
        ${bleedingT.map(b => `
          <div class="subj">
            <div>
              <div class="subj-name">${esc(b.tag)}</div>
              <div class="subj-meta">${b.wrong}/${b.n} tekrar bekliyor</div>
            </div>
            <div class="subj-right">
              <span class="chip amber">${b.wrong} açık</span>
            </div>
          </div>`).join('')}` : ''}

      <div class="section-label">Serbest çalışma</div>
      <div class="btn-row">
        <button class="btn btn-2 btn-s" data-act="start-spark">5 soruluk ısınma</button>
        <button class="btn btn-2 btn-s" data-act="practice-pastexam">Arşiv soruları · ${realCount}</button>
        <button class="btn btn-2 btn-s" data-act="start-hmgs-benzeri">HMGS benzeri · 20</button>
        <button class="btn btn-2 btn-s" data-act="start-deadlines">Süreler ve sayılar · 20</button>
        <button class="btn btn-2 btn-s" data-act="practice-core-karma">Karma akış</button>
        <button class="btn btn-2 btn-s" data-act="go-exam">Deneme sayfası</button>
      </div>

      <div class="section-label">Dersler · otomatikleşme durumu</div>
      ${renderSubjects(mastery)}`;

  // Sade modda (varsayılan) kahramanın altında yalnız tek kapalı çekmece kalır:
  // sayı kartları da çekmeceye iner. Geçmiş günlerin sayısı hiçbir yerde yok
  // (kullanıcı kararı, 23 Kasım 2026: "önceki günleri gösterme").
  const metricsHTML = `
      <div class="grid grid-2" style="margin-top:1.25rem">
        <div class="metric">
          <div class="metric-k">Sınava kalan</div>
          <div class="metric-v">${d}<span style="font-size:0.85rem;font-weight:600"> gün</span></div>
          <div class="metric-n">HMGS · ${examDateLabel()}</div>
        </div>
        <div class="metric">
          <div class="metric-k">Son deneme neti</div>
          <div class="metric-v" style="${ex ? (ex.pass ? 'color:var(--ok)' : 'color:var(--no)') : 'color:var(--ink-3)'}">${ex ? ex.net : '–'}</div>
          <div class="track ${ex && ex.pass ? 'ok' : 'no'}"><i style="width:${ex ? Math.min(100, (ex.correct / PASS_CORRECT) * 100) : 0}%"></i></div>
          <div class="metric-n">${ex ? `baraj ${PASS_CORRECT} net · ${new Date(ex.at).toLocaleDateString('tr-TR')}` : 'henüz deneme çözülmedi'}</div>
        </div>
      </div>`;

  host.innerHTML = `
    <div class="wrap">
      ${yarimSetHTML()}
      ${rotaHTML(r, k, rt)}
      ${cleanMode
        ? `<details class="today-details" style="margin-top:1.25rem">
            <summary class="today-details-sum">
              <span>Ayrıntılar</span>
            </summary>
            <div class="today-details-body">${metricsHTML}${detailsBody}</div>
          </details>`
        : metricsHTML + detailsBody}
    </div>`;
}

/**
 * Hedefin nereden geldiğini yazar. Sessiz kalmak yanlış olurdu: ekranda
 * "0 / 50" görüp koçun 200 soru taahhüdünü hatırlayan kullanıcı hangisinin
 * doğru olduğunu bilemez. Sayıyı gösterdiğimiz gibi kaynağını da söylüyoruz.
 */
/**
 * GÜNÜN ROTASI — Bugün ekranının kahramanı.
 * Karar rota.js'te verilir; burası yalnız çizer. Üstte sıradaki adım ve
 * gerekçesi, altta günün tamamı. Her satırın kendi düğmesi var: sıraya uymak
 * zorunlu değil, ama önerilen yol hep en üstte duruyor.
 */
const GUN_ADI = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

function rotaHTML(r, k, rt) {
  if (r.kart && (r.kart.tur === 'sinav' || r.kart.tur === 'bitti')) return sinavKarti(r);

  const s = r.simdi;
  const sirali = r.adimlar.filter(a => !a.bilgi && !a.istege && (!a.sinirsiz || a.onerilen > 0));
  const isabet = r.bugun.toplam ? Math.round((r.bugun.dogru / r.bugun.toplam) * 100) : 0;

  const sparkCta = r.bugun.toplam === 0 && (!s || (s.tur !== 'oku' && s.tur !== 'on-yoklama'))
    ? `<button class="btn adhd-spark-btn" data-act="start-spark" title="5 soruluk kısa ısınma, ~4 dk">5 soruyla başla</button>`
    : (s && s.tur === 'deneme'
        ? `<button class="btn btn-2" data-act="start-spark" title="Denemeden önce 5 soruluk kısa ısınma">5 soruyla ısın</button>`
        : '');

  let kicker, title, why, cta;
  if (!s) {
    const ak = r.adimlar.find(a => a.tur === 'akis');
    kicker = r.recete ? 'Bugünün reçetesi tamam · Akış açık' : 'Akış açık';
    title = r.bugun.toplam ? `Bugün ${r.bugun.toplam} soru · isabet %${isabet}` : 'Akışa gir';
    why = ak ? ak.neden : 'Karışık, sınav biçiminde ve sonu yok.';
    cta = sparkCta + '<button class="btn" data-act="rota-go" data-step="akis">Akışa devam et</button>';
  } else {
    const no = sirali.indexOf(s) + 1;
    const kalan = s.sinirsiz && s.onerilen
      ? Math.max(1, s.onerilen - (s.yapilan || 0))
      : Math.max(1, (s.plan || 0) - (s.yapilan || 0));
    kicker = sirali.length > 1 ? `Sırada · ${no > 0 ? no : 1} / ${sirali.length}` : 'Sırada';
    if (s.tur === 'deneme') {
      title = s.baslik;
    } else if (s.tur === 'oku' || s.tur === 'tazele' || s.tur === 'pratik') {
      title = s.dk ? `${s.baslik} · ~${s.dk} dk` : s.baslik;
    } else if (s.sinirsiz && s.onerilen) {
      title = `${s.baslik} · ${kalan} soru`;
    } else if (s.sinirsiz) {
      title = s.baslik;
    } else {
      title = `${s.baslik} · ${kalan} ${s.birim || 'soru'}`;
    }
    why = s.neden;
    const primaryOutline = r.bugun.toplam === 0 && sparkCta ? ' btn-2' : '';
    const skipToRead = s.tur === 'on-yoklama' && s.topicId
      ? `<button class="btn btn-2" data-act="go-flow-topic" data-topic="${esc(s.topicId)}">Doğrudan oku</button>`
      : (s.topicId && s.tur !== 'oku' && s.tur !== 'tazele'
          ? `<button class="btn btn-2" data-act="go-flow-topic" data-topic="${esc(s.topicId)}">Konuyu aç</button>`
          : '');
    cta = sparkCta
      + skipToRead
      + `<button class="btn${primaryOutline}" data-act="rota-go" data-step="${esc(s.id)}">${esc(s.tur === 'deneme' ? 'Denemeyi başlat' : s.cta)}</button>`;
  }

  const satirListe = r.adimlar.map(a => {
    if (a.tur === 'mola') {
      return `<div class="rota-mola" title="${esc(a.neden || '')}">
          <span class="rota-mola-line" aria-hidden="true"></span>
          <span class="rota-mola-txt">${esc(a.baslik)}</span>
          <span class="rota-mola-line" aria-hidden="true"></span>
        </div>`;
    }
    const softDone = !!(a.sinirsiz && a.onerilen && a.yapilan >= a.onerilen);
    const st = a.bilgi ? 'info' : a.bitti ? 'done' : softDone ? 'done-soft' : a === s ? 'now' : 'todo';
    let sayi = '';
    if (a.bilgi) {
      sayi = '';
    } else if (a.tur === 'deneme') {
      sayi = a.bitti ? 'bitti' : '120 soru';
    } else if (a.tur === 'oku') {
      sayi = a.bitti ? 'okundu' : '1 konu';
    } else if (a.tur === 'tazele') {
      sayi = a.bitti ? 'tazelendi' : '1 konu';
    } else if (a.tur === 'pratik') {
      sayi = a.bitti ? 'tamam' : '1 vaka';
    } else if (a.sinirsiz && a.onerilen) {
      sayi = softDone ? `${a.yapilan} soru ✓` : `${a.yapilan} / ${a.onerilen} soru`;
    } else if (a.sinirsiz) {
      sayi = `${a.yapilan}`;
    } else {
      sayi = `${a.yapilan} / ${a.plan}${a.birim && a.birim !== 'soru' ? ' ' + a.birim : ''}`;
    }
    const btnLabel = a.tur === 'oku' ? 'Oku'
      : a.tur === 'tazele' ? 'Hatırla'
        : a.tur === 'on-yoklama' || a.tur === 'konu-test' ? 'Çöz'
          : a.tur === 'hap' || a.tur === 'pratik' ? 'Aç'
            : a.sinirsiz ? (softDone ? 'Devam et' : 'Başla')
              : 'Başla';
    const btn = a.bilgi || a.bitti || a === s ? ''
      : `<button class="btn btn-2 btn-s" data-act="rota-go" data-step="${esc(a.id)}">${btnLabel}</button>`;
    const meta = ''; // sakin ekran: ikinci satır yok, açıklama ipucunda (adhd-tasarim.md)
    const ipucu = a.bilgi ? a.neden : (a.neden || a.alt || '');
    return `<div class="rota-row ${st}"${ipucu ? ` title="${esc(ipucu)}"` : ''}>
        <span class="rota-dot" aria-hidden="true"></span>
        <div class="rota-main"><div class="rota-name">${esc(a.baslik)}</div>${meta}</div>
        <div class="rota-count">${esc(sayi)}</div>
        <div class="rota-act">${btn}</div>
      </div>`;
  });

  // SAKİN BUGÜN (6 Aralık 2026, adhd-tasarim.md): kahraman + yalnız sıradaki 2 adım görünür;
  // bitenler ve gerisi "Günün tamamı" çekmecesinde. Karar sırası değişmedi.
  const nowIdx = r.adimlar.indexOf(s);
  const gorunen = [];
  const katli = [];
  let sayac = 0;
  r.adimlar.forEach((a, n) => {
    if (a.tur === 'mola') { (sayac >= 2 ? katli : []).push(satirListe[n]); return; }
    if (a === s) return;
    const bekliyor = !a.bitti && !a.bilgi && n > nowIdx;
    if (bekliyor && sayac < 2) { gorunen.push(satirListe[n]); sayac++; }
    else katli.push(satirListe[n]);
  });
  const satirlar = gorunen.join('')
    + (katli.length ? `<details class="rota-tum"><summary>Günün tamamı · ${katli.length}</summary>${katli.join('')}</details>` : '');

  const receteOzet = r.recete ? (() => {
    const p = [];
    if (r.recete.konu) p.push(`${r.recete.konu} konu`);
    if (r.recete.soru) p.push(`${r.recete.soru} soru`);
    if (r.recete.kart) p.push(`${r.recete.kart} kart`);
    if (r.recete.dk) p.push(`~${r.recete.dk} dk`);
    if (r.recete.denemeVar) p.push('+ deneme');
    return p.join(' · ');
  })() : '';

  const tempoSegHTML = r.recete ? `
    <div class="tempo-seg" role="group" aria-label="Günlük tempo modu">
      ${[
        ['hafif',   'Hafif',   '~30 dk · düşük enerji / yoğun gün'],
        ['dengeli', 'Dengeli', '~60 dk · 85-90 hedefi ana reçete'],
        ['yogun',   'Yoğun',   '~95 dk · yüksek odak / hafta sonu']
      ].map(([id, ad, ip]) => `<button type="button" class="tempo-btn${r.recete.mod === id ? ' on' : ''}" data-act="set-tempo-mod" data-mod="${id}" aria-pressed="${r.recete.mod === id}" title="${esc(ip)}">${ad}</button>`).join('')}
    </div>` : '';

  const nedenHTML = (r.recete && r.recete.nedenler && r.recete.nedenler.length) ? `
    <details class="recete-neden">
      <summary>Neden bugün bu sıra? · Koçun hesabı</summary>
      <ul>${r.recete.nedenler.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
    </details>` : '';

  const yuzde = r.toplamPlan ? Math.min(100, Math.round((r.toplamYapilan / r.toplamPlan) * 100)) : 0;
  const denemeVar = (r.adimlar || []).some(a => a.tur === 'deneme' && !a.bitti);

  return `
    <div class="hero rota-hero">
      <div class="rh-grid">
        <div class="rh-main">
          <div class="hero-kicker">${esc(kicker)}</div>
          <div class="hero-title" title="${esc(why)}">${esc(title)}</div>
          <div class="hero-main-cta">${cta}</div>
        </div>
        ${rt ? ritimHTML(rt, k) : kocHTML(k, denemeVar)}
      </div>

      <div class="rota">
        <div class="rota-head">
          <div class="rota-head-left">
            <span>${r.recete ? 'Bugünün reçetesi' : 'Bugün'}</span>
            ${tempoSegHTML}
          </div>
          ${receteOzet
            ? `<span class="rota-recete-ozet">${esc(receteOzet)}</span>`
            : (r.toplamPlan ? `<span>liste ${r.toplamYapilan} / ${r.toplamPlan}</span>` : '')}
        </div>
        ${r.toplamPlan ? `<div class="track" style="margin:0.35rem 0 0.6rem"><i style="width:${yuzde}%"></i></div>` : '<div style="height:0.45rem"></div>'}
        ${satirlar}
        ${nedenHTML}
      </div>
    </div>`;
}

/**
 * Yarım kalan soru seti. "Soru" sekmesi yalnız açık set varken görünür; set
 * açıkken başka sekmeye geçen kullanıcı geri dönüş yolunu Bugün'ün en üstünde
 * bulur.
 */
function yarimSetHTML() {
  const b = sessionBrief();
  if (!b) return '';
  return `
    <div class="yarim-set">
      <div class="yarim-set-txt" title="${esc(b.label)}"><b>Yarım set</b> · ${b.i} / ${b.n}</div>
      <button class="btn btn-s" data-view="practice">Devam et</button>
    </div>`;
}

/**
 * GÜNÜN BARI — yalnız bugün, üç renkli tek çizgi (ritim.js).
 * Kahramanın sağ sütunu (telefonda en üstte). Fosforlu kalem gibi dolar:
 * sarı asgariye kadar, yeşil hedefe kadar, mavi hedefin ötesi. Ekranda yalnız
 * sayı, iki kelimelik durum ve renkler var; açıklama ipucunda (title).
 * Geçmiş gün yok: seri, takvim, "son 7 gün" kaldırıldı (kullanıcı kararı,
 * 23 Kasım 2026). Her gün sıfırdan, temiz bir bar.
 */

function ritimHTML(rt, k) {
  const S = rt.olcek, min = rt.minimum, ust = rt.hedef, n = rt.bugun;
  const yuzde = x => Math.max(0, Math.min(100, (x / S) * 100));
  const pm = yuzde(min), pu = yuzde(ust), pn = yuzde(n);
  const f = x => x.toFixed(2) + '%';

  // Dolu kısımlar: her bölge kendi renginde; son dolu parça kalem ucu alır.
  const parca = [
    { c: 'sari', l: 0, w: Math.min(pn, pm) },
    { c: 'yesil', l: pm, w: Math.max(0, Math.min(pn, pu) - pm) },
    { c: 'mavi', l: pu, w: Math.max(0, pn - pu) }
  ].filter(x => x.w > 0.01);
  const dolu = parca.map((x, i) =>
    `<i class="gb-f ${x.c}${i === parca.length - 1 ? ' uc' : ''}" style="left:${f(x.l)};width:${f(x.w)}"></i>`).join('');
  const izler = (ust > min ? [[pm, min], [pu, ust]] : [[pm, min]])
    .map(([p, v]) => `<span class="gb-t" style="left:${f(p)}">${v}</span>`).join('');

  const ipucu = [rt.cumle, ...ritimMathLines(rt, k)].join('\n');
  return `
    <aside class="ritim gb-${rt.bolge}" aria-label="Bugünün barı" title="${esc(ipucu)}">
      <div class="gb-ust">
        <div class="gb-n"><b>${n}</b> soru</div>
        <div class="gb-durum">${esc(rt.etiket)}</div>
      </div>
      <div class="gb" role="img" aria-label="Bugün ${n} soru. Asgari ${min}${ust > min ? `, hedef ${ust}` : ''}.">
        <div class="gb-iz">
          <i class="gb-z sari" style="left:0;width:${f(pm)}"></i>
          ${ust > min ? `<i class="gb-z yesil" style="left:${f(pm)};width:${f(pu - pm)}"></i>` : ''}
          <i class="gb-z mavi" style="left:${f(pu)};right:0"></i>
          ${dolu}
        </div>
        <div class="gb-tl" aria-hidden="true">${izler}</div>
      </div>
    </aside>`;
}

function ritimMathLines(rt, k) {
  return [
    `Asgari: ${rt.otomatik ? `koçun hedefinin yarısı, 15-30 aralığında → ${rt.minimum}. İlerleme sekmesinden sabitleyebilirsin.` : `senin seçimin (${rt.minimum}). İlerleme sekmesinden otomatiğe alabilirsin.`}`,
    `Renkler: sarı asgariye kadar, yeşil hedefe kadar, mavi hedefin ötesi. Bar her gün 03.00'te sıfırdan başlar.`,
    ...kocMathLines(k)
  ];
}

function kocMathLines(k) {
  const unseen = k.unseen || 0;
  const pencere = Math.max(1, Math.min(k.D, 14));
  const ham = (k.yeniGun || 0) + (k.tekrarGun || 0);
  const hedef = k.hedef || 0;
  if (k.sonHafta) {
    return [
      `Hedef: son hafta yeni soru 0; hedef = tempo × 1,15 → 10'a yuvarlanınca ${hedef}.${k.tempo > 0 ? '' : ' Tempo henüz ölçülmedi, taban 40.'}`,
      `Vadesi gelen ${k.dueCount} tekrar bilgi olarak duruyor; hedefe eklenmiyor.`,
      `Tempon günde ~${k.tempo} soru${k.tempoGun ? '' : ' (henüz ölçülmedi)'} · tam deneme ${k.denemeAraligi} günde bir.`
    ];
  }
  return [
    `Hedef: görülmemiş ${unseen} soru (${k.havuzAdi || 'çekirdek havuz'}) sınavdan ${k.bitisPayi || 0} gün önce bitsin → ${k.yeniIsGunu || k.workDays} çalışma günü → günde ~${k.yeniGun} yeni.`,
    `Vadesi gelen ${k.dueCount} tekrar, ${pencere} güne yayılırsa günde ~${k.tekrarGun}. ${k.yeniGun} + ${k.tekrarGun} = ${ham}; 10'a yuvarlanınca hedef ${hedef}.`,
    `Tempon günde ~${k.tempo} soru${k.tempoGun ? '' : ' (henüz ölçülmedi)'} · tam deneme ${k.denemeAraligi} günde bir. Hedef öneridir; akışı kilitlemez.`
  ];
}

/**
 * KOÇ · GÜNÜN HEDEFİ — rota kahramanının içinde, rota listesinin üstünde.
 * Hedef bir ÖNERİDİR: akışı kilitlemez, kısıtlamaz. Hedef aşılırsa abartılı
 * kutlama yok, yalnız "hedef tamam · akış açık" satırı.
 */
function kocHTML(k, denemeVar) {
  if (!k || !k.D) return '';
  const hedef = k.hedef || 0;
  const done = k.todayDone || 0;
  const kalan = Math.max(0, hedef - done);
  const yuzde = hedef ? Math.min(100, Math.round((done / hedef) * 100)) : 0;
  const tamam = hedef > 0 && done >= hedef;
  const unseen = (k.unseenReal || 0) + (k.unseenDeneme || 0);
  const pencere = Math.max(1, Math.min(k.D, 14));
  const ham = (k.yeniGun || 0) + (k.tekrarGun || 0);
  const sonHafta = k.sonHafta === true;
  const yeniN = k.yeniGun || 0;
  const tekrarN = k.tekrarGun || 0;
  const uyari = !tamam && k.eksik > 0
    ? `<div class="koc-not">Kısa 5 soruluk turlarla ritim hızla toparlanır; büyük sayılara takılma.</div>`
    : '';
  // Sıfır gürültüsü: "+ ~0 tekrar" yazmak satırı bilgisiz şişiriyor.
  const malzeme = `kalan ${unseen} çekirdek soru · sınava ${k.D} gün.`;
  let why;
  if (sonHafta) {
    why = `Son hafta: yeni soru kovalanmaz · hedef son tempoyu korumak için · yanlışlar ve sayılar.`;
  } else if (yeniN && tekrarN) {
    why = `Günde ~${yeniN} yeni + ~${tekrarN} tekrar · ${malzeme}`;
  } else if (yeniN) {
    why = `Günde ~${yeniN} yeni · ${malzeme}`;
  } else if (tekrarN) {
    why = `Günde yalnız tekrar · ${malzeme}`;
  } else {
    why = `Kalan ${unseen} çekirdek soru · sınava ${k.D} gün.`;
  }
  // Deneme günü çelişkisi: hedef deneme dışı çalışma içindir, sayı şişirilmez.
  const denemeNotu = denemeVar
    ? `<div class="koc-exam">Bugün tam deneme var (120 soru) · bu hedef deneme dışı çalışma içindir.</div>`
    : '';
  const mathLines = sonHafta
    ? [
        `Son hafta: yeni soru 0; hedef = tempo × 1,15 → 10'a yuvarlanınca ${hedef}.${k.tempo > 0 ? '' : ' Tempo henüz ölçülmedi, taban 40.'}`,
        `Vadesi gelen ${k.dueCount} tekrar bilgi olarak duruyor (${pencere} güne yayılırsa günde ~${k.tekrarGun}); hedefe eklenmiyor.`,
        `Tempon günde ~${k.tempo} soru${k.tempoGun ? '' : ' (henüz ölçülmedi)'} · tam deneme ${k.denemeAraligi} günde bir.`,
        `Bu bir öneri; akışı kilitlemez. Hedefi aşarsan akış açık kalır.`
      ]
    : [
        `Kalan çekirdek malzeme ${k.unseenReal} + ${k.unseenDeneme} = ${unseen} soru. Sınava ${k.D} gün, haftada 6 çalışma günü → ${k.workDays} gün → günde ~${k.yeniGun} yeni soru.`,
        `Vadesi gelen ${k.dueCount} tekrar, ${pencere} güne yayılırsa günde ~${k.tekrarGun}.`,
        `${k.yeniGun} + ${k.tekrarGun} = ${ham}; 10'a yuvarlanınca hedef ${hedef}.`,
        `Tempon günde ~${k.tempo} soru${k.tempoGun ? '' : ' (henüz ölçülmedi)'} · tam deneme ${k.denemeAraligi} günde bir.`,
        `Bu bir öneri; akışı kilitlemez. Hedefi aşarsan akış açık kalır.`
      ];

  return `
    <div class="koc">
      <div class="koc-head">
        <span class="koc-k">Koç · günün hedefi</span>
        ${tamam ? '<span class="koc-done">hedef tamam · akış açık</span>' : ''}
      </div>
      <div class="koc-main">
        <div class="koc-num">${hedef}</div>
        <div class="koc-side">
          <div class="koc-line">bugün ${done} yapıldı · kalan ${kalan}</div>
          <div class="track koc-track"><i style="width:${yuzde}%"></i></div>
        </div>
      </div>
      <div class="koc-why">${why}</div>
      ${denemeNotu}
      ${uyari}
      <details class="koc-det">
        <summary>bu sayı nasıl çıkıyor</summary>
        <div class="koc-math">
          ${mathLines.map(l => `<div>${l}</div>`).join('')}
        </div>
      </details>
    </div>`;
}

/** Sınav günü ve sonrası: soru yok, yalnız yapılacaklar. */
function sinavKarti(r) {
  if (r.kart.tur === 'bitti') {
    return `
    <div class="hero rota-hero">
      <div class="hero-kicker">${examDateLabel()}</div>
      <div class="hero-title">Geçmiş olsun</div>
      <p class="hero-why" style="margin-bottom:0">Sınav bitti. Bu ekranın işi de bitti; emeğin kâğıtta.</p>
    </div>`;
  }
  return `
    <div class="hero rota-hero">
      <div class="hero-kicker">Bugün</div>
      <div class="hero-title">Sınav günü</div>
      <p class="hero-why">Bugün soru çözme; bildiğin yeterli. Aşağıdakiler dışında yapılacak iş yok.</p>
      <div class="rota">
        <div class="rota-row todo"><span class="rota-dot"></span><div class="rota-main"><div class="rota-name">Giriş belgesindeki saatten önce binada ol</div><div class="rota-meta">Geç kalan binaya alınmıyor; saati sınava giriş belgesinden kontrol et. Sınav 10.15'te başlıyor.</div></div><div class="rota-count"></div><div class="rota-act"></div></div>
        <div class="rota-row todo"><span class="rota-dot"></span><div class="rota-main"><div class="rota-name">Sabah son bakış: sayılar</div><div class="rota-meta">Notlar içinde Sayılar sekmesi, "Kendini sına". En fazla 20 dakika; yeni konu açma.</div></div><div class="rota-count"></div><div class="rota-act"><button class="btn btn-2 btn-s" data-view="notlar">Aç</button></div></div>
        <div class="rota-row todo"><span class="rota-dot"></span><div class="rota-main"><div class="rota-name">Kimlik ve sınava giriş belgesi</div><div class="rota-meta">Çıkmadan önce bir kez daha kontrol et.</div></div><div class="rota-count"></div><div class="rota-act"></div></div>
        <div class="rota-row todo"><span class="rota-dot"></span><div class="rota-main"><div class="rota-name">120 soru · 155 dakika</div><div class="rota-meta">Soru başına ~75 saniye. Takıldığını işaretle geç, ikinci turda dön; boş bırakma.</div></div><div class="rota-count"></div><div class="rota-act"></div></div>
      </div>
    </div>`;
}

/**
 * Deneme teşhisi bloğu. Yalnızca deneme varsa çizilir. Sayılar net cinsindendir
 * ("31 net açık", "HMK −6 net") — süs değil, sınav puanına doğrudan etki.
 */
function diagnosisHTML(gap, worst, sig) {
  if (!gap) return '';
  const fastWrong = sig && sig.n >= 20 && sig.fastWrongRate >= 0.15;
  return `
    <div class="section-label">Deneme teşhisi · son ${new Date(gap.at).toLocaleDateString('tr-TR')}</div>
    <div class="card" style="margin-bottom:1rem">
      <div style="display:flex;align-items:baseline;gap:0.75rem;flex-wrap:wrap">
        <div style="font-size:1.15rem;font-weight:700;color:${gap.gap > 0 ? 'var(--no)' : 'var(--ok)'}">${gap.net} net</div>
        <div class="hint" style="margin:0">${gap.gap > 0
          ? `84 net için <b style="color:var(--no)">${gap.gap} net açık</b>`
          : 'Barajın üstünde — güvenlik payını büyüt'}</div>
        ${gap.pace ? `<span class="chip">~${gap.pace} sn/soru</span>` : ''}
      </div>
      ${fastWrong ? `
        <div class="trap" style="margin-top:0.85rem">
          <div class="lbl">Hızlı + yanlış</div>
          <p>${sig.n} cevabın ${sig.fastWrongN} tanesi hedef sürenin altında verilip yanlış çıkmış (%${Math.round(sig.fastWrongRate * 100)}).
          Bu "bilmediğini bilmeme" sinyalidir: soru kökünü okumadan tahmin etmek. 75 saniyeye kadar bütçen var — yavaşla, önce kökü ve "hangisi değildir" tuzağını gör.</p>
        </div>` : ''}
      ${worst.length ? `
        <div style="margin-top:0.9rem;display:flex;flex-direction:column;gap:0.55rem">
          ${worst.map(x => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem">
              <div style="min-width:0">
                <div style="font-size:0.9rem;font-weight:600">${esc(x.name)}</div>
                <div class="hint" style="margin:0">sınavda ${x.examQ} soru · isabet %${Math.round(x.acc * 100)}${x.blank ? ` · ${x.blank} boş` : ''}</div>
              </div>
              <div style="display:flex;align-items:center;gap:0.5rem;flex-shrink:0">
                <span class="chip red">−${Math.round(x.leak * 10) / 10} net</span>
                <button class="btn btn-2 btn-s" data-act="practice-subject" data-subject="${esc(x.id)}">Çöz</button>
              </div>
            </div>`).join('')}
        </div>` : ''}
    </div>`;
}

/** Vadesi gelen yoksa: sıradaki tekrar ne zaman (öğrenme adımı soru sayısıyla, yoklama günle). */
function nextDueDate() {
  const n = state().answers.length;
  const rows = Object.values(state().srs || {}).filter(Boolean);
  const adim = rows.map(r => r.dueN).filter(x => x != null && x > n).sort((a, b) => a - b);
  if (adim.length) return `${adim[0] - n} soru sonra`;
  const now = Date.now();
  const gun = rows.filter(r => r.dueD && r.dueN == null && !r.hazir)
    .map(r => new Date(r.dueD).getTime()).filter(t => t > now).sort((a, b) => a - b);
  if (!gun.length) return null;
  const d = Math.max(1, Math.ceil((gun[0] - now) / 86400000));
  return d === 1 ? 'yarın' : `${d} gün sonra`;
}

function renderSubjects(rows) {
  const order = { effort: 0, aware: 1, thin: 2, none: 3, auto: 4 };
  const sorted = rows.slice().sort((a, b) =>
    (order[a.mastery.state] - order[b.mastery.state]) || (b.examQ - a.examQ));

  return sorted.map(s => {
    const m = s.mastery;
    const lab = MASTERY_LABEL[m.state];
    const accTxt = m.n ? `%${Math.round(m.acc * 100)} · ${Math.round(m.medianSec)} sn` : 'veri yok';
    return `<div class="subj">
      <div>
        <div class="subj-name"><span class="dot ${lab.dot}" style="display:inline-block;margin-right:0.45rem"></span>${esc(s.name)}</div>
        <div class="subj-meta">Sınavda ${s.examQ} soru · havuzda ${s.pool} · ${accTxt}</div>
      </div>
      <div class="subj-right">
        <span class="chip ${lab.chip}">${lab.txt}</span>
        <button class="btn btn-2 btn-s" data-act="go-flow-subject" data-subject="${esc(s.id)}">Oku</button>
        <button class="btn btn-2 btn-s" data-act="practice-subject" data-subject="${esc(s.id)}">Çöz</button>
      </div>
    </div>`;
  }).join('');
}

export function currentAction() { return nextAction(); }
