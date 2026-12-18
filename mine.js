/* "تحليل صفقاتي": reads a MetaTrader 4/5 history report (HTML) that the user picks,
   entirely in the browser. Nothing is uploaded: the parsed trades are kept in this
   device's localStorage only. */
(() => {
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ls = {get(k){try{return localStorage.getItem(k)}catch(e){return null}}, set(k,v){try{localStorage.setItem(k,v);return true}catch(e){return false}}, del(k){try{localStorage.removeItem(k)}catch(e){}}};
const KEY = 'gold.trades';

/* ---------- reading the report ---------- */
const DT = /^(\d{4})[.\-\/](\d{2})[.\-\/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;
const BUY = /^(buy|alış|alis|al|شراء)$/i, SELL = /^(sell|satış|satis|sat|بيع)$/i, BAL = /^(balance|bakiye|رصيد)$/i;
const time = t => { const m = DT.exec(String(t).trim()); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) : null; };
function num(t) {
  t = String(t).replace(/[\s\u00a0\u202f]/g, '');
  if (/^[-+]?\d+,\d+$/.test(t)) t = t.replace(',', '.'); else t = t.replace(/,/g, '');
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(t) ? parseFloat(t) : null;
}
function decode(buf) {
  let enc = 'utf-8';
  if (buf[0] === 0xFF && buf[1] === 0xFE) enc = 'utf-16le';
  else if (buf[0] === 0xFE && buf[1] === 0xFF) enc = 'utf-16be';
  else { let z = 0; for (let i = 1; i < Math.min(buf.length, 600); i += 2) if (buf[i] === 0) z++; if (z > 150) enc = 'utf-16le'; }
  if (enc !== 'utf-8') return new TextDecoder(enc).decode(buf);
  try { return new TextDecoder('utf-8', {fatal: true}).decode(buf); } catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
function parse(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const text = doc.body ? doc.body.textContent : '';
  const cur = (/Currency:\s*([A-Z]{3})/.exec(text) || /\(([A-Z]{3}),/.exec(text) || [])[1] || 'USD';
  const trades = [], deposits = [], seen = new Set();
  for (const tr of doc.querySelectorAll('tr')) {
    const cells = [...tr.cells].filter(td => !td.classList.contains('hidden') && !/display\s*:\s*none/i.test(td.getAttribute('style') || '')).map(td => td.textContent.replace(/\s+/g, ' ').trim());
    const ti = []; cells.forEach((c, i) => { if (time(c) != null) ti.push(i); });
    if (ti.length === 1) {               // a deposit or withdrawal row
      const bi = cells.findIndex(c => BAL.test(c)); if (bi < 0) continue;
      const v = cells.slice(bi + 1).map(num).filter(x => x != null); if (!v.length) continue;
      deposits.push({t: time(cells[ti[0]]), a: v.length >= 3 ? v[v.length - 2] : v[v.length - 1]});
      continue;
    }
    if (ti.length !== 2) continue;
    const [a, b] = ti, k = cells.findIndex((c, i) => i > a && i < b && (BUY.test(c) || SELL.test(c)));
    if (k < 0) continue;
    const si = cells.findIndex((c, i) => i > a && i < b && i !== k && num(c) == null && /[A-Za-z]{3}/.test(c));
    const mid = cells.slice(k + 1, b).filter((c, j) => k + 1 + j !== si);
    const vol = num(mid[0]), op = num(mid[1]), sl = num(mid[2] ?? ''), tp = num(mid[3] ?? '');
    const tail = cells.slice(b + 1).map(num).filter(x => x != null);
    if (!(vol > 0) || !(op > 0) || tail.length < 2 || !(tail[0] > 0)) continue;
    const pnl = tail[tail.length - 1], sw = tail.length >= 4 ? tail[tail.length - 2] : 0, cm = tail.slice(1, Math.max(1, tail.length - 2)).reduce((s, x) => s + x, 0);
    const t = {o: time(cells[a]), c: time(cells[b]), dir: BUY.test(cells[k]) ? 1 : -1, sym: si >= 0 ? cells[si] : '', vol, op, sl: sl > 0 ? sl : null, tp: tp > 0 ? tp : null, cp: tail[0], pnl, sw, cm, net: +(pnl + sw + cm).toFixed(2)};
    const id = [t.o, t.c, t.dir, t.vol, t.op, t.cp, t.pnl].join('|'); if (seen.has(id)) continue; seen.add(id);
    trades.push(t);
  }
  return {cur, trades, deposits};
}

/* ---------- analysis ---------- */
const isGold = t => /XAU|GOLD/i.test(t.sym);
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function analyze(R, goldOnly) {
  const all = [...R.trades].sort((x, y) => x.c - y.c), T = goldOnly ? all.filter(isGold) : all;
  if (!T.length) return null;
  const fac = {};   // account currency per (1 price unit × 1 lot), learned from the report itself
  for (const s of new Set(all.map(t => t.sym))) {
    const r = all.filter(t => t.sym === s && Math.abs(t.cp - t.op) > 1e-9 && t.pnl).map(t => t.pnl / ((t.cp - t.op) * t.dir * t.vol)).filter(x => x > 0);
    fac[s] = median(r) ?? (/XAU|GOLD/i.test(s) ? (Number(ls.get('gold.cs')) || 100) : null);
  }
  const dep = [...R.deposits].sort((x, y) => x.t - y.t);
  const balAt = ts => dep.filter(d => d.t <= ts).reduce((s, d) => s + d.a, 0) + all.filter(t => t.c <= ts).reduce((s, t) => s + t.net, 0);
  const fallbackBal = Number(ls.get('gold.bal')) || null;
  let cum = 0, peak = 0, dd = 0, ddBase = null, streak = 0, maxStreak = 0;
  const start = dep.length ? balAt(T[0].o) : null;
  for (const t of T) {
    const f = fac[t.sym];
    t.risk = t.sl && f ? (t.op - t.sl) * t.dir * t.vol * f : null;      // >0: money at stake; <=0: stop moved to break-even or profit
    const bal = dep.length ? balAt(t.o) : fallbackBal;
    t.rp = t.risk > 0 && bal > 0 ? t.risk / bal * 100 : null;
    t.R = t.risk > 0 ? t.net / t.risk : null;
    cum += t.net; t.cum = cum;
    if (cum > peak) peak = cum;
    if (peak - cum > dd) { dd = peak - cum; ddBase = start != null ? start + peak : null; }
    streak = t.net < 0 ? streak + 1 : 0; if (streak > maxStreak) maxStreak = streak;
  }
  const W = T.filter(t => t.net > 0), L = T.filter(t => t.net < 0);
  const gp = W.reduce((s, t) => s + t.net, 0), gl = -L.reduce((s, t) => s + t.net, 0);
  const side = d => { const S = T.filter(t => t.dir === d), w = S.filter(t => t.net > 0).length, l = S.filter(t => t.net < 0).length; return {n: S.length, wr: w + l ? w / (w + l) : null, net: S.reduce((s, t) => s + t.net, 0)}; };
  const hold = A => A.length ? median(A.map(t => t.c - t.o)) : null;
  const withRisk = T.filter(t => t.rp != null);
  return {
    T, n: T.length, w: W.length, l: L.length, wr: W.length + L.length ? W.length / (W.length + L.length) : null,
    net: cum, gp, gl, pf: gl ? gp / gl : null, avgW: W.length ? gp / W.length : null, avgL: L.length ? gl / L.length : null,
    exp: cum / T.length, dd, ddPct: ddBase > 0 ? dd / ddBase * 100 : null, maxStreak,
    best: Math.max(...T.map(t => t.net)), worst: Math.min(...T.map(t => t.net)),
    buy: side(1), sell: side(-1),
    noSL: T.filter(t => !t.sl).length, prot: T.filter(t => t.risk != null && t.risk <= 0).length,
    riskMed: median(withRisk.map(t => t.rp)), riskMax: withRisk.length ? Math.max(...withRisk.map(t => t.rp)) : null,
    over2: withRisk.filter(t => t.rp > 2).length, riskN: withRisk.length, riskBal: dep.length ? 'report' : fallbackBal ? 'calc' : null,
    holdW: hold(W), holdL: hold(L), from: T[0].o, to: T[T.length - 1].c,
  };
}

/* ---------- display ---------- */
let R = null, cur = 'USD', goldOnly = true;
const money = (n, sign) => { if (n == null || !isFinite(n)) return '—'; let s; try { s = new Intl.NumberFormat('en-US', {style: 'currency', currency: cur, maximumFractionDigits: 2}).format(Math.abs(n)); } catch (e) { s = Math.abs(n).toFixed(2) + ' ' + cur; } return (n < 0 ? '−' : sign && n > 0 ? '+' : '') + s; };
const pct = (x, d = 0) => x == null ? '—' : (x * 100).toFixed(d) + '%';
const dstr = ms => { const d = new Date(ms); return d.getUTCFullYear() + '.' + String(d.getUTCMonth() + 1).padStart(2, '0') + '.' + String(d.getUTCDate()).padStart(2, '0') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };
const dur = ms => { if (ms == null) return '—'; const m = Math.round(ms / 6e4); return m < 60 ? m + ' دقيقة' : m < 1440 ? (m / 60).toFixed(1).replace(/\.0$/, '') + ' ساعة' : (m / 1440).toFixed(1).replace(/\.0$/, '') + ' يوم'; };
const tile = (label, val, sub, cls) => `<div><small>${label}</small><b class="num${cls ? ' ' + cls : ''}">${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;

function tips(A) {
  const out = [], ok = s => out.push(['ok', s]), bad = s => out.push(['bad', s]), info = s => out.push(['info', s]);
  if (A.n < 20) info(`العدد لسا قليل (${A.n} صفقة)، فالأرقام ممكن تتغير كتير مع الوقت.`);
  if (A.exp > 0) ok(`بالمجمل طريقتك رابحة: بتطلع بمتوسط ${money(A.exp)} بكل صفقة.`);
  else bad(`بالمجمل طريقتك خسرانة: متوسط ${money(A.exp)} بكل صفقة. لا تكبّر اللوت قبل ما يتغير هالرقم.`);
  if (A.avgW != null && A.avgL != null) {
    if (A.avgL > A.avgW && A.wr >= 0.5) bad(`بتربح بـ ${pct(A.wr)} من الصفقات، بس متوسط خسارتك (${money(A.avgL)}) أكبر من متوسط ربحك (${money(A.avgW)}). يعني غالباً بتسكّر الربح بكير وبتخلي الخسارة تكبر.`);
    else if (A.avgW >= 1.5 * A.avgL && A.wr < 0.45) info(`نسبة الصح عندك منخفضة (${pct(A.wr)})، بس ربحك أكبر من خسارتك بكتير، وهاد بيمشي طالما ملتزم بوقف الخسارة.`);
    else if (A.avgW >= A.avgL) ok(`متوسط ربحك (${money(A.avgW)}) أكبر من متوسط خسارتك (${money(A.avgL)}).`);
  }
  if (A.noSL) bad(`${A.noSL} صفقة من ${A.n} (${pct(A.noSL / A.n)}) ما كان فيها وقف خسارة. مع الرافعة هاد أخطر شي ممكن تعمله.`);
  else ok('كل صفقاتك كان فيها وقف خسارة. ممتاز.');
  if (A.riskN) {
    if (A.over2) bad(`${A.over2} صفقة خاطرت فيها بأكتر من 2% من رصيدك، وأعلى وحدة ${A.riskMax.toFixed(1)}%.`);
    else ok(`مخاطرتك ضمن الحد: الوسطي ${A.riskMed.toFixed(1)}% من الرصيد بالصفقة.`);
  }
  if (A.holdW != null && A.holdL != null && A.holdL > 1.5 * A.holdW) bad(`بتضل ماسك الصفقات الخسرانة (وسطي ${dur(A.holdL)}) أطول بكتير من الرابحة (${dur(A.holdW)}). هاد أمل إنها ترجع، مش خطة.`);
  if (A.maxStreak >= 4) info(`أطول سلسلة خسارة: ${A.maxStreak} صفقات ورا بعض. حط لحالك قاعدة توقف التداول بعد 2–3 خسارات باليوم.`);
  const b = A.buy, s = A.sell;
  if (b.n >= 5 && s.n >= 5 && b.wr != null && s.wr != null) {
    if (Math.sign(b.net) !== Math.sign(s.net)) info(`صفقات ${b.net > s.net ? 'Buy' : 'Sell'} عندك رابحة و${b.net > s.net ? 'Sell' : 'Buy'} خسرانة. ركّز عالنوع اللي ماشي معك.`);
    else if (Math.abs(b.wr - s.wr) >= 0.15) info(`نسبة الصح بصفقات ${b.wr > s.wr ? 'Buy' : 'Sell'} (${pct(Math.max(b.wr, s.wr))}) أحسن من ${b.wr > s.wr ? 'Sell' : 'Buy'} (${pct(Math.min(b.wr, s.wr))}).`);
  }
  if (A.ddPct != null && A.ddPct > 20) bad(`أكبر نزول بالحساب كان ${A.ddPct.toFixed(0)}%. فوق 20% بيصير صعب ترجع، فصغّر المخاطرة.`);
  return out.map(([k, s]) => `<li class="${k}"><span aria-hidden="true">${k === 'ok' ? '✓' : k === 'bad' ? '⚠' : 'ℹ'}</span>${esc(s)}</li>`).join('');
}

function chart(T) {
  const box = $('mChart'), W = Math.max(300, Math.round(box.clientWidth - 16) || 640), H = W < 500 ? 200 : 240, P = {l: 64, r: 12, t: 14, b: 26};
  const ax = v => money(Math.round(v)).replace(/\.00$/, '');
  const ys = [0, ...T.map(t => t.cum)], lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const x = i => P.l + (T.length < 2 ? (W - P.l - P.r) / 2 : i / (T.length - 1) * (W - P.l - P.r)), y = v => P.t + (hi - v) / span * (H - P.t - P.b);
  const pts = T.map((t, i) => `${x(i).toFixed(1)},${y(t.cum).toFixed(1)}`).join(' ');
  const last = T[T.length - 1];
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" direction="ltr" role="img" aria-label="الربح والخسارة التراكمي، من أول صفقة لآخر صفقة. المجموع ${esc(money(last.cum))}">
    <line x1="${P.l}" x2="${W - P.r}" y1="${y(0)}" y2="${y(0)}" class="z"/>
    ${hi > 0 ? `<text x="${P.l - 6}" y="${y(hi) + 4}" class="ax" text-anchor="end">${esc(ax(hi))}</text>` : ''}
    ${lo < 0 ? `<text x="${P.l - 6}" y="${y(lo) + 4}" class="ax" text-anchor="end">${esc(ax(lo))}</text>` : ''}
    <text x="${P.l - 6}" y="${y(0) + 4}" class="ax" text-anchor="end">0</text>
    <text x="${P.l}" y="${H - 6}" class="ax">${esc(dstr(T[0].c).slice(0, 10))}</text>
    <text x="${W - P.r}" y="${H - 6}" class="ax" text-anchor="end">${esc(dstr(last.c).slice(0, 10))}</text>
    <polyline points="${pts}" class="ln"/>
    <circle cx="${x(T.length - 1)}" cy="${y(last.cum)}" r="4" class="dot"/>
    <line class="hair" y1="${P.t}" y2="${H - P.b}" x1="0" x2="0" visibility="hidden"/>
    <circle class="hdot" r="5" visibility="hidden"/>
    <rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent" class="hit" tabindex="0"/>
  </svg><div class="mtip" hidden></div>`;
  const svg = box.querySelector('svg'), hair = svg.querySelector('.hair'), hd = svg.querySelector('.hdot'), tip = box.querySelector('.mtip');
  const show = i => {
    const t = T[i], cx = x(i), cy = y(t.cum);
    hair.setAttribute('x1', cx); hair.setAttribute('x2', cx); hair.setAttribute('visibility', 'visible');
    hd.setAttribute('cx', cx); hd.setAttribute('cy', cy); hd.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<b>صفقة ${i + 1} · ${t.dir > 0 ? 'Buy' : 'Sell'}</b><br><span class="num" style="font-weight:400">${esc(dstr(t.c))}</span><br>هالصفقة: <span class="num">${esc(money(t.net, 1))}</span><br>المجموع: <span class="num">${esc(money(t.cum, 1))}</span>`;
    const r = svg.getBoundingClientRect(), px = cx / W * r.width;
    tip.style.left = Math.min(Math.max(px - tip.offsetWidth / 2, 0), r.width - tip.offsetWidth) + 'px';
  };
  let cur = T.length - 1;
  const at = e => { const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * W; return Math.max(0, Math.min(T.length - 1, Math.round((vx - P.l) / ((W - P.l - P.r) / Math.max(1, T.length - 1))))); };
  const hit = svg.querySelector('.hit'), hide = () => { hair.setAttribute('visibility', 'hidden'); hd.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  hit.addEventListener('pointermove', e => { cur = at(e); show(cur); });
  hit.addEventListener('pointerleave', hide);
  hit.addEventListener('focus', () => show(cur)); hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { cur = Math.max(0, Math.min(T.length - 1, cur + (e.key === 'ArrowRight' ? 1 : -1))); show(cur); e.preventDefault(); } });
}

function render() {
  const out = $('mOut');
  if (!R || !R.trades.length) { out.hidden = true; $('mClear').hidden = !R; return; }
  cur = R.cur || 'USD';
  const hasGold = R.trades.some(isGold), hasOther = R.trades.some(t => !isGold(t));
  if (!hasGold) goldOnly = false;
  $('mFilt').hidden = !(hasGold && hasOther);
  $('mGold').setAttribute('aria-pressed', goldOnly); $('mAll').setAttribute('aria-pressed', !goldOnly);
  const A = analyze(R, goldOnly); out.hidden = false; $('mClear').hidden = false;
  if (!A) { $('mKpi').innerHTML = '<p class="empty">ما في صفقات بهالاختيار.</p>'; return; }
  $('mRange').textContent = `${A.n} صفقة مسكّرة، من ${dstr(A.from).slice(0, 10)} لـ ${dstr(A.to).slice(0, 10)} (بتوقيت سيرفر الوسيط)`;
  $('mKpi').innerHTML = [
    tile('نسبة الصح', pct(A.wr), `${A.w} رابحة · ${A.l} خسرانة`),
    tile('صافي الربح والخسارة', money(A.net, 1), 'بعد العمولة والتبييت', A.net >= 0 ? 'g' : 'r'),
    tile('متوسط الربح', money(A.avgW), 'بالصفقة الرابحة', 'g'),
    tile('متوسط الخسارة', money(A.avgL), A.avgW && A.avgL ? `كل 1 خسارة مقابلها ${(A.avgW / A.avgL).toFixed(2)} ربح` : 'بالصفقة الخسرانة', 'r'),
    tile('معامل الربح', A.pf == null ? '—' : A.pf.toFixed(2), 'فوق 1.5 منيح، تحت 1 خسران'),
    tile('أكبر نزول بالحساب', money(A.dd), A.ddPct != null ? `${A.ddPct.toFixed(1)}% من القمة` : 'من أعلى ربح وصلتله'),
    tile('المخاطرة بالصفقة', A.riskMed != null ? A.riskMed.toFixed(1) + '%' : '—', A.riskN ? `الوسطي من الرصيد · أعلى وحدة ${A.riskMax.toFixed(1)}%` : 'لازم يكون فيها وقف خسارة ورصيد معروف'),
    tile('بدون وقف خسارة', `${A.noSL}`, `من ${A.n} صفقة`, A.noSL ? 'r' : 'g'),
    tile('أكبر ربح', money(A.best, 1), 'بصفقة وحدة', 'g'),
    tile('أكبر خسارة', money(A.worst), 'بصفقة وحدة', 'r'),
  ].join('');
  $('mTips').innerHTML = tips(A);
  chart(A.T);
  const row = (nm, s) => `<tr><td data-l="النوع">${nm}</td><td data-l="العدد" class="num">${s.n}</td><td data-l="نسبة الصح" class="num">${pct(s.wr)}</td><td data-l="الصافي" class="num" style="color:${s.net >= 0 ? 'var(--buy)' : 'var(--sell)'}">${esc(money(s.net, 1))}</td></tr>`;
  $('mSide').innerHTML = row('Buy ↑ شراء صعود', A.buy) + row('Sell ↓ شراء هبوط', A.sell);
  $('mN').textContent = A.n;
  $('mRows').innerHTML = [...A.T].reverse().map(t => `<tr><td class="num">${esc(dstr(t.o))}</td><td style="color:${t.dir > 0 ? 'var(--buy)' : 'var(--sell)'}">${t.dir > 0 ? 'Buy' : 'Sell'}</td><td>${esc(t.sym)}</td><td class="num">${t.vol}</td><td class="num">${t.op}</td><td class="num">${t.sl ?? '<span class="r">بدون</span>'}</td><td class="num">${t.cp}</td><td class="num" style="color:${t.net >= 0 ? 'var(--buy)' : 'var(--sell)'}">${esc(money(t.net, 1))}</td><td class="num">${t.rp != null ? t.rp.toFixed(1) + '%' : t.risk != null && t.risk <= 0 ? 'محمية' : '—'}</td><td>${dur(t.c - t.o)}</td></tr>`).join('');
  $('mRiskNote').textContent = A.riskBal === 'calc' ? 'المخاطرة محسوبة على الرصيد اللي كتبته بحاسبة الصفقة، لأنه التقرير ما فيه الإيداعات.' : A.riskBal ? 'المخاطرة محسوبة من آخر وقف خسارة مسجّل لكل صفقة ورصيدك وقت فتحها.' : 'ما قدرت احسب نسبة المخاطرة لأنه التقرير ما فيه الإيداعات. اكتب رصيدك بحاسبة الصفقة.';
}

async function onFile(f) {
  const msg = $('mMsg'); msg.className = 'meta'; msg.textContent = 'عم اقرا الملف…';
  try {
    if (f.size > 25e6) throw new Error('big');
    const r = parse(decode(new Uint8Array(await f.arrayBuffer())));
    if (!r.trades.length) { msg.className = 'meta r'; msg.textContent = 'ما لقيت صفقات مسكّرة بهالملف. تأكد إنك اخترت "All History" قبل ما تطلع التقرير، وإنه الملف HTML من الميتاتريدر.'; return; }
    R = r; goldOnly = true;
    const saved = ls.set(KEY, JSON.stringify({v: 1, file: f.name, at: Date.now(), ...r}));
    msg.textContent = `تمام: قريت ${r.trades.length} صفقة${r.deposits.length ? ` و${r.deposits.length} إيداع/سحب` : ''} من "${f.name}".${saved ? ' انحفظت على هالجهاز بس.' : ''}`;
    render();
    $('mine').scrollIntoView({behavior: 'smooth'});
  } catch (e) {
    msg.className = 'meta r'; msg.textContent = e && e.message === 'big' ? 'الملف كبير كتير.' : 'ما قدرت اقرا الملف. لازم يكون تقرير HTML من الميتاتريدر.';
  }
}

let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (R && !$('mOut').hidden) render(); }, 200); });
$('mFile').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if (f) onFile(f); e.target.value = ''; });
$('mClear').addEventListener('click', () => { if (!confirm('أكيد بدك تمسح صفقاتك من هالجهاز؟')) return; ls.del(KEY); R = null; $('mMsg').textContent = 'انمسحت.'; render(); });
$('mGold').addEventListener('click', () => { goldOnly = true; render(); });
$('mAll').addEventListener('click', () => { goldOnly = false; render(); });
try { const s = JSON.parse(ls.get(KEY) || 'null'); if (s && Array.isArray(s.trades)) { R = s; $('mMsg').textContent = `آخر ملف رفعته: "${s.file}" (${new Date(s.at).toLocaleDateString('ar')}). ارفع ملف جديد لتحدّث التحليل.`; } } catch (e) {}
render();
})();
