/* آلة الزمن للذهب: before a trade, replays the next hours 10,000 times from gold's own
   recent hourly bars (PAXG on Gemini, in candles.json), and re-runs the same plan
   from every past hour in that data. Works for Buy and Sell. Nothing leaves the page. */
(() => {
const $ = i => document.getElementById(i);
const N = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
let bars = null, side = 'sell';

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; };

/* One bar as moves relative to its open, with the rare bad prints of a thin market clipped. */
function shapes(B) {
  const up = B.map(b => b[2] / b[1] - 1), dn = B.map(b => 1 - b[3] / b[1]), cl = B.map(b => b[4] / b[1] - 1);
  const cu = q(up, 0.99), cd = q(dn, 0.99), cc = q(cl.map(Math.abs), 0.995);
  return B.map((b, i) => { const c = Math.max(-cc, Math.min(cc, cl[i])); return {hi: 1 + Math.max(Math.min(up[i], cu), c, 0), lo: 1 - Math.max(Math.min(dn[i], cd), -c, 0), cl: 1 + c}; });
}
/* Walks one path. Stop is checked before target inside a bar (the cautious reading). */
function walk(next, steps, long, e, sl, tp) {
  let p = e;
  for (let i = 0; i < steps; i++) {
    const s = next(i); if (!s) break;
    const hi = p * s.hi, lo = p * s.lo;
    if (long ? lo <= sl : hi >= sl) return {o: 'stop'};
    if (long ? hi >= tp : lo <= tp) return {o: 'target'};
    p *= s.cl;
  }
  return {o: 'open', p};
}
function run(e, sl, tp, H, long) {
  const S = shapes(bars), risk = Math.abs(e - sl), Rt = Math.abs(tp - e) / risk, r = rng(19), K = 10000;
  const mc = {target: 0, stop: 0, open: 0, openR: 0};
  for (let k = 0; k < K; k++) {
    const w = walk(() => S[Math.floor(r() * S.length)], H, long, e, sl, tp);
    mc[w.o]++; if (w.o === 'open') mc.openR += ((w.p - e) * (long ? 1 : -1)) / risk;
  }
  // The same plan, in the same proportions, started at the open of every past hour.
  const hist = {target: 0, stop: 0, open: 0, n: 0}, fs = sl / e, ft = tp / e;
  for (let j = 0; j + H <= S.length; j++) {
    const o = bars[j][1]; const w = walk(i => S[j + i], H, long, o, o * fs, o * ft);
    hist[w.o]++; hist.n++;
  }
  return {K, Rt, mc, hist, er: (mc.target * Rt - mc.stop + mc.openR) / K};
}

function show(R, long) {
  const P = x => (x / R.K * 100).toFixed(1) + '%', pt = R.mc.target / R.K, ps = R.mc.stop / R.K;
  const be = 1 / (1 + R.Rt), dec = pt + ps ? pt / (pt + ps) : 0;
  const v = dec > be + 0.05 ? ['g', 'الأرقام لصالحك: الهدف بيوصل قبل الوقف أكتر من اللازم لتربح على المدى الطويل.'] : dec < be - 0.05 ? ['r', 'الأرقام ضدك: بهالوقف والهدف، الوقف بيضرب أكتر من اللازم. غيّر الخطة أو استنى.'] : ['n', 'على الحد: ما في أفضلية واضحة لا إلك ولا عليك، يعني متل رمي قطعة النقود. إذا فتت، صغّر اللوت.'];
  const h = R.hist, HP = x => h.n ? Math.round(x / h.n * 100) + '%' : '—';
  $('tmOut').hidden = false;
  const seg = (c, x) => x ? `<span class="${c}" style="flex-grow:${x}">${x / R.K >= 0.08 ? P(x) : ''}</span>` : '';
  $('tmBar').innerHTML = seg('g', R.mc.target) + seg('r', R.mc.stop) + seg('n', R.mc.open);
  $('tmKpi').innerHTML = [
    ['الهدف أول', P(R.mc.target), 'g'], ['الوقف أول', P(R.mc.stop), 'r'], ['ولا شي لآخر المدة', P(R.mc.open), ''],
    ['متوسط النتيجة', (R.er >= 0 ? '+' : '−') + Math.abs(R.er).toFixed(2) + 'R', R.er >= 0 ? 'g' : 'r'],
  ].map(([l, x, c]) => `<div><small>${l}</small><b class="num ${c}">${x}</b></div>`).join('');
  $('tmVerdict').className = 'tmv ' + v[0]; $('tmVerdict').textContent = v[1];
  $('tmNote').textContent = `لتكون رابحة على المدى الطويل بهالنسبة (1 : ${R.Rt.toFixed(2)})، لازم الهدف يوصل قبل الوقف بـ ${Math.round(be * 100)}% من المرات على الأقل. بالمحاكاة وصل بـ ${Math.round(dec * 100)}%. "R" يعني قد المخاطرة: −1R يعني خسرت قد وقف الخسارة.`;
  $('tmHist').textContent = h.n ? `بالتاريخ الحقيقي: نفس الخطة من كل ساعة من آخر ${Math.round(bars.length / 24)} يوم تداول (${h.n} مرة): الهدف أول ${HP(h.target)}، الوقف أول ${HP(h.stop)}، ولا شي ${HP(h.open)}.` : '';
}

function go() {
  const msg = $('tmMsg'), e = N($('tmIn').value), sl = N($('tmSl').value), tp = N($('tmTp').value), H = +$('tmH').value, long = side === 'buy';
  msg.textContent = '';
  if (!bars) { msg.textContent = 'لسا ما وصلت بيانات حركة الذهب. جرّب كمان شوي.'; return; }
  if (e == null || sl == null || tp == null) { msg.textContent = 'عبّي الدخول ووقف الخسارة والهدف.'; return; }
  if (long ? !(sl < e && tp > e) : !(sl > e && tp < e)) { msg.textContent = long ? 'بالـ Buy: الوقف لازم يكون تحت الدخول والهدف فوقه.' : 'بالـ Sell: الوقف لازم يكون فوق الدخول والهدف تحته.'; return; }
  show(run(e, sl, tp, H, long), long);
}
function setSide(s) { side = s; $('tmBuy').setAttribute('aria-pressed', s === 'buy'); $('tmSell').setAttribute('aria-pressed', s === 'sell'); }
function fromCalc() {
  setSide($('cSell') && $('cSell').getAttribute('aria-pressed') === 'true' ? 'sell' : 'buy');
  for (const [a, b] of [['tmIn', 'cIn'], ['tmSl', 'cSl'], ['tmTp', 'cTp']]) if ($(b) && $(b).value) $(a).value = $(b).value;
}
$('tmBuy').addEventListener('click', () => setSide('buy')); $('tmSell').addEventListener('click', () => setSide('sell'));
$('tmCalc').addEventListener('click', fromCalc); $('tmGo').addEventListener('click', go);
fetch('candles.json?t=' + Date.now(), {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(j => {
  if (j && Array.isArray(j.bars) && j.bars.length > 100) { bars = j.bars.filter(b => b.length >= 5 && b[1] > 0);
    $('tmData').textContent = `مبنية على ${bars.length} ساعة من حركة الذهب (PAXG من Gemini)، آخرها ${new Date(j.updated * 1000).toLocaleString('ar', {timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}.`; }
}).catch(() => {});
setTimeout(fromCalc, 2500);
})();
