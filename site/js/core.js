// Doorbell engine. Pure functions, no DOM, no network. The browser, the tests and the widget share this file.
export const FX = 4.2;                       // RM per USD, planning assumption
export const PRICE = 0.15;                   // RM of future giving one ask costs (M+R 2026: 0.23% x $2.40 / 16%)
export const LEVEL = 0.23;                   // RM per fundraising email (M+R 2026: $54 per 1,000), used until a pilot replaces it
export const PRIOR_ASKS = 300;               // how many asks the prior level is worth against the pilot
export const RULES = { gapDays: 30, unanswered: 3, holdDays: 7, alarm: 0.01 };

/** Evaluate exported LightGBM trees. x is an array in model.features order. */
export function predict(model, x) {
  let sum = 0;
  for (const [f, th, l, r, v] of model.trees) {
    let i = 0;
    while (f[i] >= 0) i = x[f[i]] <= th[i] ? l[i] : r[i];
    sum += v[i];
  }
  return model.link === 'exp' ? Math.exp(sum) : 1 / (1 + Math.exp(-sum));
}

const COMMON = new Set(['mixed']);
/** Turn a plain listing into the 12 model inputs. */
export function listingVector(a) {
  const yn = v => (v === true || v === 1 ? 1 : v === false || v === 0 ? 0 : -1);
  const c = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
  return [a.type === 'dog' ? 1 : 0, c(a.age, 0, 120), COMMON.has(a.breed) ? 1 : 0, a.sex === 'female' ? 1 : 0, c(a.size, 1, 4), c(a.fur, 1, 3),
    yn(a.vacc), yn(a.ster), a.healthy === false ? 0 : 1, c(a.fee, 0, 500), c(a.photos, 0, 15), c(a.words, 0, 300)];
}
export function forecast(models, a) {
  const x = listingVector(a), p30 = predict(models.home30, x);
  // Two separate models can contradict each other at the edges. Always leave a twentieth of the rest for "home between day 31 and 100".
  return { p30, p100: Math.min(predict(models.wait100, x), .95 * (1 - p30)) };
}
/** Chance of a homecoming in the coming 30 days for an animal that has already waited. */
export function nextMonth(models, a) {
  const { p30, p100 } = forecast(models, a), d = Math.max(0, a.waited || 0);
  if (d < 1) return p30;
  const monthly = 1 - Math.pow(Math.max(1e-6, p100 / Math.max(1e-6, 1 - p30)), 30 / 70);   // day 31 to 100, spread evenly
  if (d >= 30) return monthly;                                                             // past day 100 the data is silent; the same rate is assumed
  return p30 * (1 - d / 30) + monthly * (d / 30);
}
/** Who is behind the next door? The same rescuer's animals first. Among them, anyone already past 100 days,
 *  longest wait first. If nobody is, whoever the forecast says is likeliest to get there. */
export function nextDoor(models, animals, from) {
  const open = animals.filter(a => !a.home && a.id !== from.id && owed(a) > 0), near = open.filter(a => a.rescuer === from.rescuer);
  const rank = a => (a.waited > 100 ? 1000 + a.waited : forecast(models, a).p100);
  return (near.length ? near : open).sort((x, y) => rank(y) - rank(x))[0] || null;
}
export const owed = a => (a.needs || []).reduce((s, n) => s + Math.max(0, n.cost - n.paid), 0);

/** Exact distribution of a sum of independent yes/no events. */
export function countDist(ps) {
  let d = [1];
  for (const p of ps) { const n = new Array(d.length + 1).fill(0); d.forEach((v, i) => { n[i] += v * (1 - p); n[i + 1] += v * p; }); d = n; }
  return d;
}
export const tail = (ps, k) => countDist(ps).slice(Math.max(0, k)).reduce((a, b) => a + b, 0);

// ---------- donor file ----------
const HEAD = { donor: /^(donor|name|id|email|phone|supporter|member|penderma|nama)/i, date: /(date|tarikh|when|day)/i, amount: /(amount|gift|rm|myr|total|jumlah|sum|value|donation)/i };
function splitLine(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === sep) { out.push(cur); cur = ''; } else cur += c; }
  out.push(cur); return out.map(s => s.trim());
}
export function parseDate(s) {
  s = String(s || '').trim(); let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return mk(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/))) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return +m[2] > 12 ? mk(y, +m[1], +m[2]) : mk(y, +m[2], +m[1]); }   // Malaysian order: day first
  const t = Date.parse(s + (/\d{2}:/.test(s) ? '' : ' UTC')); return isNaN(t) ? null : new Date(t);
  function mk(y, mo, d) { const t = new Date(Date.UTC(y, mo - 1, d)); return y > 1970 && mo >= 1 && mo <= 12 && d >= 1 && t.getUTCDate() === d ? t : null; }
}
export function parseLedger(text, today = new Date()) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) throw new Error('This file is empty. It needs three columns: donor, date, amount.');
  const sep = [',', ';', '\t'].map(s => [splitLine(lines[0], s).length, s]).sort((a, b) => b[0] - a[0])[0][1];
  const head = splitLine(lines[0], sep), col = {};
  for (const k of ['date', 'amount', 'donor']) { const i = head.findIndex((h, j) => HEAD[k].test(h) && !Object.values(col).includes(j)); if (i >= 0) col[k] = i; }
  for (const k of ['donor', 'date', 'amount']) if (!(k in col)) throw new Error(`No "${k}" column found. The first row should name three columns: donor, date, amount.`);
  const who = new Map(); let skipped = 0, rows = 0;
  for (const l of lines.slice(1)) {
    const c = splitLine(l, sep), dt = parseDate(c[col.date]), am = parseFloat(String(c[col.amount] || '').replace(/[^\d.\-]/g, '')), id = c[col.donor];
    if (!id || !dt || !(am > 0) || dt > today) { skipped++; continue; }
    rows++; const g = who.get(id) || { id, n: 0, max: 0, sum: 0, first: dt, last: dt };
    g.n++; g.sum += am; g.max = Math.max(g.max, am); if (dt < g.first) g.first = dt; if (dt > g.last) g.last = dt; who.set(id, g);
  }
  if (!who.size) throw new Error('No usable gifts found. Dates can look like 2026-05-31 or 31/05/2026, and amounts like 50 or RM50.');
  return { donors: [...who.values()], rows, skipped };
}
export const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
const DAY = 864e5;
/** Score donors. `level` is the average RM an ask brings in; the model only decides how it is spread. */
export function scoreDonors(models, donors, { level = LEVEL, today = new Date() } = {}) {
  const med = median(donors.map(d => d.max)) || 1;
  const raw = donors.map(d => predict(models.ask, [d.max / med, d.n, (today - d.last) / DAY / 30.44, (today - d.first) / DAY / 365.25]));
  const mean = raw.reduce((a, b) => a + b, 0) / raw.length || 1;
  return donors.map((d, i) => ({ ...d, rel: raw[i] / mean, value: raw[i] / mean * level }));
}
/** Blend what the pilot brought in with the prior level. */
export const learnLevel = (received, relAsked, prior = LEVEL) => (received + PRIOR_ASKS * prior) / (relAsked + PRIOR_ASKS);
/** One listener, one bell: ask, or just share the news? */
export function decide(l, price = PRICE) {
  if (l.unanswered >= RULES.unanswered) return { ask: false, why: 'three bells unanswered' };
  if (l.lastAskDays != null && l.lastAskDays < RULES.gapDays) return { ask: false, why: `asked ${l.lastAskDays} days ago` };
  if (l.value == null) return { ask: true, why: 'new listener, no history yet' };
  return l.value > price ? { ask: true, why: 'likely worth more than the goodwill it costs' } : { ask: false, why: 'the ask would cost more goodwill than it brings' };
}
// ---------- money ----------
export function economics({ users = 1000, ring = 0.41, asked = 0.79, reply = 0.022, gift = 20, share = 0.10, fee = 1.25, mail = 0.16, mailsPerUser = 1.6, coins = 0 }) {
  const bells = users * ring, gifts = bells * asked * reply + users * coins, gross = gifts * gift, fees = gifts * fee, net = Math.max(0, gross - fees);
  const run = users * mailsPerUser * mail / 1000 * FX;
  return { bells, gifts, gross, fees, rescuers: net * (1 - share), petfinder: net * share, run, margin: net * share - run, breakEven: run / Math.max(1e-9, bells * asked * Math.max(0, gift - fee) * share) };
}
/** What happens to a bell's coins. Coins wait in a jar and are charged about RM20 at a time, so each ringgit carries 1/16 of a bank fee.
 *  PetFinder.my keeps its share of the rest, the sponsor's half included. Animals receive whole ringgit. */
export function splitPot(coins, match, { fee = 1.25, jar = 20, share = 0.10 } = {}) {
  const fees = coins * fee / jar, animals = Math.floor((coins + match - fees) * (1 - share) + 1e-9);
  return { fees, animals, petfinder: coins + match - fees - animals };
}
/** Move money to an animal, never past its real costs. Returns what could not be placed. */
export function fund(animal, rm) { let left = rm; for (const n of animal.needs) { const p = Math.min(left, n.cost - n.paid); n.paid += p; left -= p; if (left <= 0) break; } return left; }
export const encodeRing = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function decodeRing(s) { try { return JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))))); } catch { return null; } }
