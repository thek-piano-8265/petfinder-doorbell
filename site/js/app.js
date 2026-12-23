import * as C from './core.js';
import { bellSVG, dingDong, tick, unlock, setMuted } from './bell.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rm = (v, d) => 'RM' + Number(v).toLocaleString('en-MY', { minimumFractionDigits: d ?? (v % 1 ? 2 : 0), maximumFractionDigits: d ?? 2 });
const int = v => Math.round(v).toLocaleString('en-MY'), pct = v => Math.round(v * 100) + '%', plural = (n, w) => `${int(n)} ${w}${n === 1 ? '' : 's'}`;
const KEY = 'doorbell-v1', main = $('#main'), embed = new URLSearchParams(location.search).has('embed');
const say = t => { $('#say').textContent = t; }, toast = t => { $('.toast')?.remove(); const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 4200); };
let M, SEED, RES, GUARD, SAMPLE, S, CROWD;

// ---------- state ----------
const fresh = () => ({ animals: structuredClone(SEED.animals), sponsor: { ...SEED.sponsor }, mine: [], pending: {}, claims: [], price: C.PRICE, level: C.LEVEL, muted: false });
function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.animals?.length === SEED.animals.length && s.mine && s.pending) return { ...fresh(), ...s }; } catch { /* damaged or blocked storage: start clean */ } return fresh(); }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode: the demo still works in memory */ } $('#count').textContent = S.mine.length; }
const get = id => S.animals.find(a => a.id === id), his = a => a.sex === 'female' ? 'her' : 'his', he = a => a.sex === 'female' ? 'she' : 'he', him = a => a.sex === 'female' ? 'her' : 'him';
const years = a => a.age < 12 ? plural(a.age, 'month') + ' old' : plural(Math.round(a.age / 12), 'year') + ' old', who = a => SEED.rescuers[a.rescuer];
const myBell = id => S.mine.find(m => m.id === id);

// ---------- pieces ----------
const lum = h => { const n = parseInt(h.length === 4 ? h.slice(1).replace(/./g, '$&$&') : h.slice(1), 16); return (.2126 * (n >> 16) + .7152 * (n >> 8 & 255) + .0722 * (n & 255)) / 255; };
const tile = c => `url(&quot;data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><path fill='#f3ecda' d='M0 0h40v40H0z'/><path fill='${c}' d='M20 2c4 8 8 12 16 18-8 6-12 10-16 18-4-8-8-12-16-18C12 14 16 10 20 2z'/><circle cx='20' cy='20' r='6' fill='#f3ecda'/><circle cx='20' cy='20' r='3' fill='#c8452f'/><g fill='#d9a02f'><circle r='7'/><circle cx='40' r='7'/><circle cy='40' r='7'/><circle cx='40' cy='40' r='7'/></g></svg>`)}&quot;)`;
const paint = a => `--wall:${a.wall};--on:${lum(a.wall) > .5 ? '#16242b' : '#fff'}`;
const house = (a, { state = '', w, open } = {}) => `<div class="house ${state}" style="--door:${a.door};--trim:${a.trim};--tile:${tile(a.door)};${w ? `--w:${w};` : ''}${open != null ? `--open:${open}` : ''}">
  <div class="vent" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
  <div class="frame"><img src="photos/${a.id}.webp" alt="${esc(a.name)}, a ${years(a)} ${a.type}" width="720" height="960"><div class="leaf l"><span class="knob"></span></div><div class="leaf r"><span class="knob"></span></div></div><div class="step"></div></div>`;
const bell = label => `<button class="bell" data-act="bell" aria-label="${esc(label)}">${bellSVG}</button>`;
function swing(el) { if (!el) return; el.classList.remove('ring'); void el.offsetWidth; el.classList.add('ring'); }
const needs = a => a.needs.map(n => `<div class="need"><span>${esc(n.what)}</span><span class="num">${n.paid >= n.cost ? 'Paid' : `${rm(n.paid)} of ${rm(n.cost)}`}</span><div class="bar"><i style="width:${Math.min(100, n.paid / n.cost * 100)}%"></i></div></div>`).join('');

// ---------- the crowd behind a bell (simulated listeners, real decision model) ----------
function crowd(a) {
  let h = 7; for (const c of a.id) h = (h * 31 + c.charCodeAt(0)) >>> 0; const r = () => (h = (h * 1664525 + 1013904223) >>> 0) / 4294967296;
  const k = S.level / C.LEVEL;
  return Array.from({ length: a.listeners }, () => { const known = r() < .7 ? CROWD[Math.floor(r() * CROWD.length)] : null, u = Math.floor(r() * r() * 5), last = r() < .22 ? Math.floor(r() * 29) + 1 : null;
    const l = { value: known ? known.value * k : null, unanswered: known ? u : 0, lastAskDays: last }; return { ...l, ...C.decide(l, S.price) }; });
}
/** The homecoming: money moves, never past an animal's real costs. */
function goHome(a) {
  const mine = myBell(a.id), coins = a.coins + (mine?.coin || 0), match = Math.min(coins, S.sponsor.left); S.sponsor.left -= match;
  const list = crowd(a), pot = C.splitPot(coins, match); let left = pot.animals, at = a, next = null; const went = []; a.home = true; a.waited = 0; a.coins = 0;
  while (left > 0) { const n = C.nextDoor(M, S.animals, at); if (!n) break; const before = C.owed(n); left = C.fund(n, left); n.chain = [...n.chain, a.name]; went.push([n.id, before - C.owed(n)]); next ||= n; at = n; }
  next ||= C.nextDoor(M, S.animals, a);
  const ev = { id: a.id, coins, match, fees: pot.fees, share: pot.petfinder, went, unplaced: left, asked: list.filter(l => l.ask).length, told: list.filter(l => !l.ask).length, estimate: list.reduce((s, l) => s + (l.ask ? l.value ?? S.level : 0), 0), next: next?.id, day: Date.now() };
  a.event = ev; if (mine) mine.rang = true; delete S.pending[a.id]; save(); return ev;
}
function passBell(from, to) { S.mine = S.mine.filter(m => m.id !== from.id && m.id !== to.id); S.mine.push({ id: to.id, coin: 0, from: from.name }); to.listeners++; save(); }

const sliver = (a, w) => { const n = a.event?.next ? get(a.event.next) : C.nextDoor(M, S.animals, a); return n ? `<div class="nb" aria-hidden="true" style="${paint(n)}">${house(n, { w })}</div>` : ''; };
// ---------- the doorstep: first screen, animal page and ring link share it ----------
function doorstep(a, { hero = false } = {}) {
  const w = 'clamp(230px,27vw,372px)';
  const draw = (fade = true) => {
    const m = myBell(a.id), ev = a.event, next = ev?.next && get(ev.next); let t;
    if (a.home) {
      const paid = ev?.went.map(([id, v], i) => `${rm(v)} ${i ? '' : 'went '}to ${esc(get(id).name)}`).join(' and ');
      t = `<h1>${esc(a.name)} is home.</h1><p class="lead">The bell rang for ${plural(a.listeners, 'person').replace('persons', 'people')}. ${m?.coin ? `Your ${rm(m.coin)} left the bell just now.` : 'You were promised one ring, and this was it.'}</p>
        ${ev && ev.coins ? `<p>${rm(ev.coins)} was waiting in this bell${ev.match ? `, and a sponsor doubled it` : ''}. After bank fees and PetFinder.my's 10%, ${paid} next door.</p>` : ''}
        ${next ? `<div class="next"><h2>Next door is ${esc(next.name)}.</h2><p>${esc(next.line)} ${next.sex === 'female' ? 'She' : 'He'} has waited ${plural(next.waited, 'day')}.</p><div class="row"><button class="btn brass" data-act="pass">Pass the bell to ${esc(next.name)}</button><button class="btn ghost" data-act="stop">Stop here</button></div></div>` : '<p>Nobody is waiting next door. That has never happened before.</p>'}`;
    } else if (m) {
      t = `<h1>${m.from ? `You're listening for ${esc(a.name)}.` : 'The bell is set.'}</h1><p class="lead">${m.from ? `${esc(m.from)}'s bell now hangs on this door.` : 'You will hear from us once.'} It rings the day ${esc(a.name)} goes home.</p>
        <p>Drop a coin in and it waits with you. It's charged only if ${he(a)} goes home, and it pays for the animal next door.</p>
        <div class="coins" role="group" aria-label="Coin in the bell">${[0, 5, 10, 20].map(v => `<button data-coin="${v}" aria-pressed="${m.coin === v}">${v ? rm(v) : 'No coin'}</button>`).join('')}</div>
        <div class="row"><button class="btn brass" data-act="skip">Skip to the day ${he(a)} goes home</button><button class="btn ghost" data-act="share">Ask a friend to listen too</button></div>
        <p class="demo" style="margin-top:1em">Skipping time is for this demo. Coins are pretend.</p>`;
    } else {
      t = hero ? `<h1>Ring me when ${he(a)}'s home.</h1><p class="lead">You can't adopt ${esc(a.name)}. You'd still like to know.</p><p>Press ${his(a)} bell. It's free, and it rings once, the day ${he(a)} goes home. We don't ask for anything until then.</p><div class="row"><button class="btn brass" data-act="bell2">Press ${esc(a.name)}'s bell</button><a class="btn ghost" href="#/street">See the whole street</a></div>`
        : `<h1>${esc(a.name)}</h1><p class="lead">${esc(a.line)}</p><p>${years(a)[0].toUpperCase() + years(a).slice(1)}, with ${esc(who(a).name)} in ${esc(who(a).place)}. Waiting ${plural(a.waited, 'day')}. ${a.listeners} people are listening for ${him(a)}.</p><div class="row"><button class="btn brass" data-act="bell2">Ring me when ${he(a)}'s home</button></div>`;
    }
    return `<div class="words ${fade ? 'fade' : ''}">${t}</div>`;
  };
  main.innerHTML = `<section class="stage ${lum(a.wall) > .5 ? 'dark' : ''}" style="${paint(a)}">${draw(false)}<div class="scene">${bell(`Press ${a.name}'s bell`)}${house(a, { state: a.home || myBell(a.id) ? 'open' : 'ajar', w, open: .1 })}</div>${sliver(a, w)}</section>${hero ? '' : more(a)}`;
  const st = $('.stage'), again = () => { $('.words', st).outerHTML = draw(); $('#extra')?.replaceWith(Object.assign(document.createElement('div'), { innerHTML: more(a) }).firstElementChild || ''); };
  const press = () => { swing($('.bell', st)); dingDong(); if (!a.home && !myBell(a.id)) { S.mine.push({ id: a.id, coin: 0 }); a.listeners++; save(); $('.house', st).classList.add('open'); say(`${a.name}'s bell is set`); again(); } };
  st.onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const act = b.dataset.act;
    if (act === 'bell' || act === 'bell2') return press();
    if (b.dataset.coin) { const m = myBell(a.id); m.coin = +b.dataset.coin; if (m.coin) tick(); save(); $$('[data-coin]', st).forEach(x => x.setAttribute('aria-pressed', x === b)); return; }
    if (act === 'skip') { $('.house', st).classList.remove('open'); b.disabled = true; setTimeout(() => { if (!a.home) goHome(a); swing($('.bell', st)); dingDong(2); setTimeout(() => { $('.house', st)?.classList.add('open'); again(); say(`${a.name} is home`); }, 700); }, 850); return; }
    if (act === 'pass') { const n = get(a.event.next); passBell(a, n); tick(); st.classList.add('leaving'); setTimeout(() => { location.hash = `#/a/${n.id}`; }, 520); return; }
    if (act === 'stop') { S.mine = S.mine.filter(m => m.id !== a.id); save(); $('.next', st).innerHTML = '<p>Done. Your bell is off and nothing else will be sent.</p>'; return; }
    if (act === 'share') return share(a);
  };
}
const more = a => a.home ? '<div id="extra"></div>' : `<div id="extra" class="wrap two"><section><h2>What ${his(a)} neighbours' bells pay for</h2><p class="lead">Money comes from the animals who go home first.</p>${needs(a)}<p>Giving stops at these costs. Anything over moves one door along.</p></section>
  <section><h2>Bells that reached this door</h2>${a.chain.length ? `<ol class="chain">${a.chain.map(n => `<li>${esc(n)} went home and the bell came to ${esc(a.name)}.</li>`).join('')}</ol>` : `<p class="lead">None yet. The next homecoming at ${esc(who(a).name)}'s could change that.</p>`}<p><a href="#/street">Back to the street</a></p></section></div>`;
async function share(a) {
  const url = `${location.origin}${location.pathname}#/a/${a.id}`, text = `I'm listening for ${a.name}. Press the bell and we'll both hear when ${he(a)} goes home.`;
  try { if (navigator.share && matchMedia('(pointer:coarse)').matches) return void await navigator.share({ title: 'Doorbell', text, url }); } catch { return; }
  await copy(`${text} ${url}`, 'Invitation copied. Paste it into WhatsApp.');
}
async function copy(t, msg) { try { await navigator.clipboard.writeText(t); toast(msg); } catch { prompt('Copy this link', t); } }

// ---------- views ----------
const V = {};
V[''] = () => { doorstep(get('milo'), { hero: true }); };
V.a = id => { const a = get(id); if (!a) return missing(); doorstep(a); };
V.ring = code => { const o = C.decodeRing(code || ''), a = o && get(String(o.a)); if (!a) return missing('This bell link is damaged. Ask for a new one, or walk down the street.'); if (!myBell(a.id)) S.mine.push({ id: a.id, coin: [5, 10, 20].includes(o.c) ? o.c : 0 }); if (!a.home) goHome(a); doorstep(a); swing($('.bell')); };
V.street = () => {
  const order = [...S.animals].sort((x, y) => x.home - y.home || (x.rescuer > y.rescuer) - (x.rescuer < y.rescuer));
  main.innerHTML = `<div class="wrap" style="padding-bottom:26px"><div class="head"><div><h1>The street</h1><p class="lead">Every door is an animal waiting. Press a bell and we'll tell you when it opens.</p></div><p class="src">${S.animals.filter(a => a.home).length} home so far. ${rm(S.animals.reduce((s, a) => s + C.owed(a), 0))} of care still to pay for.</p></div></div>
  <div class="street">${order.map(a => { const c = a.needs.reduce((s, n) => s + n.cost, 0), p = c - C.owed(a); return `<a class="lot ${a.home ? 'gone' : ''}" href="#/a/${a.id}" style="${paint(a)}">${house(a, { state: a.home || myBell(a.id) ? 'open' : 'ajar', open: .2 })}<div class="cap"><h3>${esc(a.name)}</h3>${a.home ? '<p><span class="tag home">Home</span></p>' : `<p>${years(a)}<br>waiting ${plural(a.waited, 'day')}</p><div class="bar"><i style="width:${p / c * 100}%"></i></div><p>${rm(p)} of ${rm(c)} paid<br>${a.listeners} listening</p>`}</div></a>`; }).join('')}</div>`;
};
V.mine = () => {
  const l = S.mine.map(m => [m, get(m.id)]).filter(x => x[1]);
  main.innerHTML = `<div class="wrap"><h1>My bells</h1><p class="lead">${l.length ? 'Each one rings once. Take any of them down whenever you like.' : 'No bells yet. Pick a door and press one.'}</p>${l.length ? `<div class="panel scroll" style="max-height:none"><table><tbody>${l.map(([m, a]) => `<tr><td style="width:60px"><img class="thumb" src="photos/${a.id}.webp" alt=""></td><td><a href="#/a/${a.id}"><b>${esc(a.name)}</b></a><br>${a.home ? 'Home. The bell has rung.' : `Waiting ${plural(a.waited, 'day')}`}</td><td>${m.coin ? `${rm(m.coin)} ${a.home ? 'passed on' : 'in the bell'}` : 'No coin'}</td><td class="n"><div class="row" style="justify-content:flex-end">${a.home ? '' : `<button class="btn small ghost" data-link="${a.id}">Copy the ring as a link</button>`}<button class="btn small" data-off="${a.id}">Take down</button></div></td></tr>`).join('')}</tbody></table></div><p class="demo" style="margin-top:1em">Open the copied link on your phone to feel the bell arrive. In a live service it would come by email or WhatsApp.</p>` : '<p><a class="btn brass" href="#/street">Walk down the street</a></p>'}</div>`;
  main.onclick = e => { const b = e.target.closest('button'); if (b?.dataset.off) { S.mine = S.mine.filter(m => m.id !== b.dataset.off); save(); V.mine(); toast('Bell taken down. Nothing will be charged.'); } if (b?.dataset.link) { const m = myBell(b.dataset.link); copy(`${location.origin}${location.pathname}#/ring/${C.encodeRing({ a: m.id, c: m.coin })}`, 'Link copied. Open it on another device.'); } };
};

// ---------- rescuer's desk ----------
let deskOf = 'ina', focus = null;
V.desk = () => {
  const list = S.animals.filter(a => a.rescuer === deskOf), wait = list.filter(a => !a.home), ps = wait.map(a => C.nextMonth(M, a)), d = C.countDist(ps), exp = ps.reduce((a, b) => a + b, 0);
  let lo = 0, hi = d.length - 1, cl = 0, ch = 0; while (cl + d[lo] < .1) cl += d[lo++]; while (ch + d[hi] < .1) ch += d[hi--];
  const f = focus && get(focus)?.rescuer === deskOf ? get(focus) : null;
  main.innerHTML = `<div class="wrap"><div class="head"><div><h1>Rescuer's desk</h1><p class="lead">One tap when an animal goes home. The bell does the writing, the asking and the thank-you.</p></div><label class="f" style="margin:0">Whose desk<select id="who">${Object.entries(SEED.rescuers).map(([k, r]) => `<option value="${k}" ${k === deskOf ? 'selected' : ''}>${esc(r.name)}, ${esc(r.place)}</option>`).join('')}</select></label></div>
  <div class="two w"><section class="panel"><table><thead><tr><th colspan="2">Animal</th><th class="n hide">Listening</th><th class="n">In the bell</th><th class="n hide">Chance of a bell<br>in 30 days</th><th></th></tr></thead><tbody>
  ${list.map(a => { const m = myBell(a.id), p = S.pending[a.id]; return `<tr><td style="width:58px"><img class="thumb" src="photos/${a.id}.webp" alt=""></td><td><b>${esc(a.name)}</b><br><span class="src">${a.home ? 'home' : plural(a.waited, 'day') + ' waiting'}</span></td><td class="n hide">${a.listeners}</td><td class="n">${rm(a.coins + (m?.coin || 0) * !a.home)}</td><td class="n hide">${a.home ? '' : pct(C.nextMonth(M, a))}</td><td class="n">${a.home ? '<span class="tag home">Rang</span>' : `<button class="btn small ${p ? 'ghost' : ''}" data-home="${a.id}">${p ? 'Continue' : 'Went home'}</button>`}</td></tr>`; }).join('')}</tbody></table></section>
  <aside id="side">${f ? side(f) : `<div class="panel"><h2>${wait.length ? `Expect ${lo === hi ? lo : `${lo} to ${hi}`} bell${hi === 1 ? '' : 's'}` : 'Every door is open'}</h2>${wait.length ? `<p class="lead">in the next 30 days, most likely ${d.indexOf(Math.max(...d))}.</p><div class="pmf" role="img" aria-label="Chance of each number of bells">${d.map((v, i) => `<div class="${i >= lo && i <= hi ? 'mark' : ''}" style="height:${v / Math.max(...d) * 100}%"></div>`).join('')}</div><div class="pmfx">${d.map((v, i) => `<span>${i}</span>`).join('')}</div><p>Added up from each animal's own forecast. On real listings, a month for 20 animals was off by 1.7 bells on average, so treat this as a planning hint.</p><p><a href="#/forecast">Forecast one animal</a></p>` : ''}</div>`}</aside></div></div>`;
  $('#who').onchange = e => { deskOf = e.target.value; focus = null; V.desk(); };
  main.onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.home) { focus = b.dataset.home; const a = get(focus); S.pending[a.id] ||= { token: Array.from(crypto.getRandomValues(new Uint8Array(9)), x => x.toString(36).padStart(2, '0')).join(''), ok: null, held: false }; save(); V.desk(); if (innerWidth < 820) $('#side').scrollIntoView(); }
    const a = focus && get(focus), p = a && S.pending[a.id], act = b.dataset.act;
    if (act === 'copy') copy(`${location.href.split('#')[0]}#/confirm/${p.token}`, 'Adopter link copied. It works once.');
    if (act === 'undo') { delete S.pending[a.id]; focus = null; save(); V.desk(); }
    if (act === 'hold') { p.held = true; save(); V.desk(); }
    if (act === 'ok') { p.checked = true; save(); V.desk(); }
    if (act === 'ringnow') { const ev = goHome(a); dingDong(2); V.desk(); say(`${a.name}'s bell rang for ${ev.asked + ev.told} people`); }
    if (act === 'done') { focus = null; V.desk(); } };
};
function side(a) {
  const p = S.pending[a.id], ev = a.event;
  if (a.home && ev) { const nx = ev.next && get(ev.next); return `<div class="panel fade"><h2>${esc(a.name)}'s bell rang</h2><p class="lead">${ev.asked} people were asked. ${ev.told} only got the good news.</p>${ev.coins ? `<p><b>${rm(ev.coins)}</b> had been waiting in the bell${ev.match ? ` and the sponsor added <b>${rm(ev.match)}</b>` : ''}. It has gone to:</p><ul class="chain">${ev.went.map(([id, v]) => `<li>${rm(v)} for ${esc(get(id).name)}</li>`).join('')}</ul><p class="src">Kept back: ${rm(ev.fees, 2)} in bank fees and ${rm(ev.share, 2)} for PetFinder.my.</p>` : ''}<p>The new asks should bring in about ${rm(ev.estimate, 0)}. That is an average, so most often it will be nothing and now and then a lot more.</p>${nx ? `<p>Everyone who passes the bell on is now listening for ${esc(nx.name)}.</p>` : ''}<button class="btn" data-act="done">Back to the month</button></div>`; }
  const others = S.animals.filter(x => x.rescuer === a.rescuer), claims = others.filter(x => x.home || S.pending[x.id]).length, t = C.tail(others.map(x => { const s = SEED.animals.find(y => y.id === x.id); return C.nextMonth(M, s); }), claims), stop = t < C.RULES.alarm && !p.checked;
  const l = crowd(a), ask = l.filter(x => x.ask), nw = l.filter(x => !x.ask), coins = Math.round(l.length * .25), why = {}; nw.forEach(x => { const k = x.why.startsWith('asked') ? 'asked in the last 30 days' : x.why; why[k] = (why[k] || 0) + 1; });
  const step = (n, title, body, done) => `<li style="${done ? 'background:#e0efe8' : ''}"><b>${n}. ${title}</b>${body ? `<div style="margin-top:6px">${body}</div>` : ''}</li>`;
  return `<div class="panel fade"><h2>${esc(a.name)} went home?</h2><ol class="chain">
  ${step(1, p.ok ? 'The adopter said yes' : p.ok === false ? 'The adopter said no' : 'Ask the adopter', p.ok ? '' : p.ok === false ? `<p class="err">No bell will ring. Check with the adopter.</p>` : `<p>Send this link to ${his(a)} new family. It works once, and nothing moves without it.</p><div class="row"><button class="btn small" data-act="copy">Copy link</button><a class="btn small ghost" href="#/confirm/${p.token}" target="_blank" rel="noopener">Open it as the adopter</a></div>`, p.ok)}
  ${step(2, p.held ? 'Held for 7 days' : 'Seven quiet days', p.held ? '' : `<p>In case ${he(a)} comes back.</p>${p.ok ? '<button class="btn small" data-act="hold">Skip the wait (demo)</button>' : ''}`, p.held)}
  ${step(3, 'Ring the bell', stop ? `<p class="err">Paused. ${claims} homecomings from this list in one month has a ${t < .0005 ? 'less than 1 in 2,000' : `1 in ${int(1 / t)}`} chance. A person at PetFinder.my takes a look before money moves.</p><button class="btn small" data-act="ok">Looked, and it's fine (demo)</button>` : `<div class="dots" aria-hidden="true">${l.map((x, i) => `<i class="${x.ask ? 'ask' : ''}"></i>`).join('')}</div><div class="key"><span><i class="ask"></i>${ask.length} will be asked</span><span><i></i>${nw.length} just get the news</span></div>${nw.length ? `<p class="src" style="margin-top:.7em">Not asked: ${Object.entries(why).map(([k, v]) => `${v} ${esc(k)}`).join('; ')}.</p>` : ''}<button class="btn brass" data-act="ringnow" ${p.ok && p.held ? '' : 'disabled'}>Ring ${esc(a.name)}'s bell</button>`)}
  </ol><button class="link" data-act="undo">Cancel, ${he(a)}'s still here</button></div>`;
}
V.confirm = tok => {
  const id = Object.keys(S.pending).find(k => S.pending[k].token === tok), a = id && get(id), p = a && S.pending[id];
  if (!a || p.ok !== null) return missing('This link has been used or taken back. Nothing else is needed from you.');
  main.innerHTML = `<section class="stage ${lum(a.wall) > .5 ? 'dark' : ''}" style="${paint(a)}"><div class="words"><h1>Is ${esc(a.name)} living with you now?</h1><p class="lead">${esc(who(a).name)} says ${he(a)} is. We ask the new family before any bell rings.</p><div class="row"><button class="btn brass" data-y="1">Yes, ${he(a)}'s home</button><button class="btn ghost" data-y="0">No, that's a mistake</button></div></div><div class="scene">${house(a, { state: 'open', w: 'clamp(220px,27vw,372px)' })}</div></section>`;
  main.onclick = e => { const y = e.target.closest('[data-y]')?.dataset.y; if (y == null) return; p.ok = y === '1'; save(); if (p.ok) tick(); $('.words').innerHTML = p.ok ? `<h1>Thank you.</h1><p class="lead">In seven days we'll tell everyone who was listening. You can close this page.</p>` : `<h1>Thanks for saying so.</h1><p class="lead">No bell will ring and no money will move.</p>`; };
};

// ---------- ask or tell ----------
let L = null;
V.donors = () => {
  if (!L) useLedger(SAMPLE, 'sample_donors.csv', true);
  main.innerHTML = `<div class="wrap"><div class="head"><div><h1>Ask, or just tell?</h1><p class="lead">Every ask spends a little goodwill. Drag the line to set the price. People to the left of it get the good news and no request.</p></div>
    <div class="row"><label class="btn small ghost" style="cursor:pointer">Open my donor file<input id="file" type="file" accept=".csv,.txt,.tsv,text/csv" class="sr"></label><button class="btn small ghost" id="samp">Use the sample</button></div></div>
  <p class="src" id="fileinfo"></p><p class="err" id="ferr" role="alert"></p>
  <div class="panel drop" id="drop" style="padding:18px;text-align:left"><canvas class="plot" id="plot" role="img" aria-label="Each dot is one donor, placed by what an ask is likely to bring in"></canvas>
  <label class="f" style="margin:8px 0 0"><span>Price of one ask <output id="po"></output></span><input type="range" id="price" min="0" max="100" step="0.1" aria-describedby="ps"></label><p class="src" id="ps" style="max-width:none">Starts at RM0.15: the giving lost when an email makes 0.23% of readers leave (M+R Benchmarks 2026).</p></div>
  <div class="trio" id="sum"></div>
  <div class="two"><section class="panel"><h2>Learn from a first ring</h2><p>The model is good at who gives more than whom. It can't know how generous your people are. Ring a random tenth first, then type in what came back.</p>
    <label class="f"><div>What the first <b id="pn"></b> people gave, in RM</div><input type="number" id="got" min="0" step="1" inputmode="decimal" placeholder="0"></label><div class="row"><button class="btn" id="learn">Update the price list</button><button class="btn ghost" id="sim">Simulate the replies</button></div><p id="lv" class="src" style="margin-top:1em"></p></section>
  <section class="panel"><h2>Try one person</h2><div id="one"></div></section></div>
  <section class="panel" style="margin-top:28px"><div class="head" style="margin-bottom:10px"><h2>The list</h2><button class="btn small" id="exp">Download with decisions</button></div><div class="scroll" id="tbl" tabindex="0" aria-label="Donor list"></div></section></div>`;
  const cv = $('#plot'), toP = v => Math.exp(Math.log(.01) + v / 100 * Math.log(500)), fromP = p => Math.log(p / .01) / Math.log(500) * 100;
  const refresh = () => {
    if (!$('#plot')) return; const ds = L.scored, ask = ds.filter(d => d.value > S.price), sumv = a => a.reduce((s, d) => s + d.value, 0), all = sumv(ds) - ds.length * S.price, sel = sumv(ask) - ask.length * S.price;
    $('#price').value = fromP(S.price); $('#po').textContent = rm(S.price, 2);
    $('#sum').innerHTML = `<div><div class="big">${int(ds.length - ask.length)}</div><p>${ds.length - ask.length === 1 ? 'person hears' : 'people hear'} the good news and nothing else. ${int(ask.length)} get asked.</p></div><div><div class="big">${pct(ds.length ? sumv(ask) / sumv(ds) : 0)}</div><p>of the money expected from asking everybody is kept.</p></div><div><div class="big">${sel - all >= .5 ? '+' + rm(sel - all, 0) : 'Same'}</div><p>${sel - all >= .5 ? 'a ring better than asking everybody, once goodwill is counted.' : 'as asking everybody. At this price every ask is worth it.'}</p></div>`;
    $('#pn').textContent = L.pilot.length; $('#lv').textContent = L.learned ? `One ask now brings in ${rm(L.level, 2)} on average. It was ${rm(C.LEVEL, 2)} before your first ring.` : `Until then we use ${rm(C.LEVEL, 2)} an ask, the average for charity email in the same report.`;
    const top = [...ds].sort((a, b) => b.value - a.value).slice(0, 200); $('#tbl').innerHTML = `<table><thead><tr><th>Donor</th><th class="n">Largest gift</th><th class="n">Gifts</th><th class="n hide">Last gift</th><th class="n">One ask is worth</th><th>Decision</th></tr></thead><tbody>${top.map(d => `<tr><td>${esc(d.id)}</td><td class="n">${rm(d.max)}</td><td class="n">${d.n}</td><td class="n hide">${d.last.toISOString().slice(0, 10)}</td><td class="n">${rm(d.value, 2)}</td><td>${d.value > S.price ? '<span class="tag ask">Ask</span>' : '<span class="tag">Just tell</span>'}</td></tr>`).join('')}</tbody></table>${ds.length > 200 ? '<p class="src" style="padding-top:12px">Showing the first 200. The download has everyone.</p>' : ''}`;
    $('#fileinfo').textContent = `${L.name}: ${plural(L.rows, 'gift')} from ${plural(ds.length, 'donor')}${L.skipped ? `, ${plural(L.skipped, 'row')} skipped (no date or amount)` : ''}. Scored in ${L.ms < 1 ? 'under 1' : Math.round(L.ms)} ms on this device. The file never leaves it.`; plot(cv, L.scored, fromP); one();
  };
  const one = () => { const o = L.one; $('#one').innerHTML = `${[['max', 'Largest gift', 5, 500, 5, v => rm(v)], ['n', 'Number of gifts', 1, 30, 1, v => v], ['months', 'Months since the last gift', 0, 48, 1, v => v], ['yrs', 'Years since the first gift', 0, 12, 1, v => v]].map(([k, t, a, b, s, f]) => `<label class="f"><span>${t}<output data-o="${k}">${f(o[k])}</output></span><input type="range" data-k="${k}" min="${a}" max="${b}" step="${s}" value="${o[k]}"></label>`).join('')}<p id="oner" class="lead" aria-live="polite"></p>`; ones(); };
  const ones = () => { const o = L.one, v = C.predict(M.ask, [o.max / L.med, o.n, o.months, Math.max(o.yrs, o.months / 12)]) / L.mean * L.level; $('#oner').innerHTML = `One ask is worth ${rm(v, 2)}. ${v > S.price ? '<span class="tag ask">Ask</span>' : '<span class="tag">Just tell</span>'}`; };
  $('#one').oninput = e => { const k = e.target.dataset.k; if (!k) return; L.one[k] = +e.target.value; $(`[data-o=${k}]`).textContent = k === 'max' ? rm(L.one.max) : L.one[k]; ones(); };
  $('#price').oninput = e => { S.price = +toP(+e.target.value).toFixed(4); refresh(); save(); };
  const drag = e => { const r = cv.getBoundingClientRect(), v = Math.min(100, Math.max(0, ((e.clientX - r.left) - 20) / (r.width - 40) * 100)); S.price = +toP(v).toFixed(4); refresh(); };
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); drag(e); cv.onpointermove = drag; }; cv.onpointerup = cv.onpointercancel = () => { cv.onpointermove = null; save(); };
  const take = async f => { $('#ferr').textContent = ''; if (!f) return; if (f.size > 25e6) { $('#ferr').textContent = 'That file is over 25 MB. Export just donor, date and amount.'; return; } try { useLedger(await f.text(), f.name, false); S.level = C.LEVEL; refresh(); } catch (x) { $('#ferr').textContent = x.message; } };
  $('#file').onchange = e => { take(e.target.files[0]); e.target.value = ''; }; const dz = $('#drop'); dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over'); dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); take(e.dataTransfer.files[0]); };
  $('#samp').onclick = () => { $('#ferr').textContent = ''; useLedger(SAMPLE, 'sample_donors.csv', true); S.level = C.LEVEL; save(); refresh(); };
  $('#learn').onclick = () => { const v = parseFloat($('#got').value); if (!(v >= 0)) { toast('Type the total that came back. Zero counts too.'); return; } L.level = C.learnLevel(v, L.pilot.reduce((s, d) => s + d.rel, 0)); L.learned = true; S.level = L.level; rescore(); save(); refresh(); };
  $('#sim').onclick = () => { $('#got').value = Math.round(L.pilot.reduce((s, d) => s + (Math.random() < .022 ? d.max * .8 : 0), 0) / 5) * 5; $('#learn').click(); };
  $('#exp').onclick = () => { const q = s => /^[=+\-@]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : `"${s.replace(/"/g, '""')}"`, b = new Blob(['donor,ask_worth_rm,decision\n' + L.scored.map(d => `${q(d.id)},${d.value.toFixed(3)},${d.value > S.price ? 'ask' : 'tell'}`).join('\n')], { type: 'text/csv' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'doorbell_decisions.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e3); };
  refresh(); addEventListener('resize', refresh); return () => removeEventListener('resize', refresh);
};
function useLedger(text, name, sample) {
  const t0 = performance.now(), p = C.parseLedger(text, sample ? new Date('2026-12-21T00:00:00Z') : new Date()); L = { ...p, name, sample, level: sample ? S.level : C.LEVEL, learned: false, med: C.median(p.donors.map(d => d.max)) || 1 };
  L.today = sample ? new Date('2026-12-21T00:00:00Z') : new Date(); rescore(); L.ms = performance.now() - t0; L.mean = L.scored.reduce((s, d) => s + C.predict(M.ask, [d.max / L.med, d.n, (L.today - d.last) / 864e5 / 30.44, (L.today - d.first) / 864e5 / 365.25]), 0) / L.scored.length;
  const mix = L.scored.map((d, i) => [Math.sin((i + 1) * 12.9898) * 43758.5453 % 1, d]).sort((a, b) => a[0] - b[0]).map(x => x[1]); L.pilot = mix.slice(0, Math.min(mix.length, Math.max(20, Math.round(mix.length / 10)))); L.one = { max: Math.round(L.med / 5) * 5 || 5, n: 2, months: 8, yrs: 2 };
}
const rescore = () => { L.scored = C.scoreDonors(M, L.donors, { level: L.level, today: L.today }); };
function plot(cv, ds, fromP) {
  const w = cv.clientWidth, h = cv.clientHeight, k = Math.min(2, devicePixelRatio || 1); cv.width = w * k; cv.height = h * k; const g = cv.getContext('2d'); g.scale(k, k); const X = v => 20 + (w - 40) * Math.min(100, Math.max(0, fromP(v))) / 100, base = h - 34, n = ds.length;
  const r = n > 3000 ? 1.6 : n > 1200 ? 2.3 : w < 500 ? 2.2 : 3.4, bins = new Map(), pos = ds.map(d => { const b = Math.round(X(d.value) / (r * 2.15)), c = bins.get(b) || 0; bins.set(b, c + 1); return [b * r * 2.15, c, d.value]; }), tall = Math.max(...bins.values()), gap = Math.min(r * 2.15, (base - 34) / tall);
  for (const [x, c, v] of pos) { g.fillStyle = v > S.price ? '#d9a02f' : '#93a5a7'; g.beginPath(); g.arc(x, base - r - 2 - c * gap, r, 0, 7); g.fill(); }
  g.strokeStyle = '#cfd9d8'; g.beginPath(); g.moveTo(0, base); g.lineTo(w, base); g.stroke(); g.fillStyle = '#51626a'; g.font = '14px "Schibsted Grotesk",sans-serif'; g.textAlign = 'center'; for (const v of [.02, .05, .1, .2, .5, 1, 2]) if (w > 560 || [.02, .1, .5, 2].includes(v)) g.fillText(rm(v, 2), X(v), h - 12);
  const x = X(S.price); g.strokeStyle = '#16242b'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, 26); g.lineTo(x, base); g.stroke(); g.fillStyle = '#16242b'; g.beginPath(); g.arc(x, 20, 10, 0, 7); g.fill(); g.font = '600 15px "Schibsted Grotesk",sans-serif'; g.textAlign = 'right'; if (x > 90) g.fillText('Just tell', x - 18, 25); g.textAlign = 'left'; if (x < w - 60) g.fillText('Ask', x + 18, 25);
}

// ---------- forecast ----------
let F = { type: 'dog', age: 3, breed: 'mixed', sex: 'female', size: 2, fur: 1, vacc: true, ster: false, healthy: true, fee: 0, photos: 4, words: 60, waited: 0 };
V.forecast = () => {
  const sel = (k, t, o) => `<label class="f">${t}<select data-k="${k}">${o.map(([v, n]) => `<option value="${v}" ${String(F[k]) === String(v) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`, rng = (k, t, a, b, s) => `<label class="f"><span>${t}<output data-o="${k}">${F[k]}</output></span><input type="range" data-k="${k}" min="${a}" max="${b}" step="${s}" value="${F[k]}"></label>`, yn = [['true', 'Yes'], ['false', 'No'], ['null', 'Not sure']];
  main.innerHTML = `<div class="wrap"><h1>When will the bell ring?</h1><p class="lead">A planning tool for rescuers. Adopters never see it, and it never ranks looks: no photo and no breed names go in.</p>
  <div class="two"><section class="panel"><div class="two" style="gap:0 24px"><div>${sel('type', 'Animal', [['dog', 'Dog'], ['cat', 'Cat']])}${sel('sex', 'Sex', [['female', 'Female'], ['male', 'Male']])}${sel('size', 'Adult size', [[1, 'Small'], [2, 'Medium'], [3, 'Large'], [4, 'Extra large']])}${sel('fur', 'Fur', [[1, 'Short'], [2, 'Medium'], [3, 'Long']])}</div><div>${sel('vacc', 'Vaccinated', yn)}${sel('ster', 'Neutered', yn)}${sel('healthy', 'Healthy', [['true', 'Yes'], ['false', 'Needs care']])}${sel('breed', 'Breed', [['mixed', 'Mixed or domestic'], ['named', 'A named breed']])}</div></div>${rng('age', 'Age in months', 0, 120, 1)}${rng('photos', 'Photos in the listing', 0, 15, 1)}${rng('words', 'Words in the description', 0, 200, 5)}${rng('fee', 'Adoption fee, RM', 0, 300, 10)}${rng('waited', 'Days waited so far', 0, 200, 5)}</section>
  <section style="text-align:center;position:sticky;top:90px"><div id="fc" style="display:flex;justify-content:center;padding:10px 0"></div><div id="ft" style="text-align:left;margin-top:20px" aria-live="polite"></div></section></div></div>`;
  const ref = { id: 'milo', name: 'the animal', door: '#23424f', trim: '#f4efe2', type: 'dog', age: 2 };
  const upd = () => { const { p30, p100 } = C.forecast(M, F), nm = C.nextMonth(M, F), hs = $('#fc .house'); ref.id = F.type === 'cat' ? (F.age < 12 ? 'boba' : 'belang') : (F.age < 12 ? 'milo' : 'satay'); if (!hs || !hs.innerHTML.includes(ref.id)) $('#fc').innerHTML = house(ref, { state: 'ajar', w: 'clamp(200px,20vw,270px)', open: nm }); else hs.style.setProperty('--open', nm);
    $('#ft').innerHTML = `<p><span class="big">${pct(nm)}</span></p><h3>chance of a bell in the next 30 days</h3><p style="margin-top:.8em">Of 100 new listings like this one, about ${Math.round(p30 * 100)} go home in the first month and ${Math.round(p100 * 100)} are still waiting after 100 days.</p>${F.waited > 100 ? '<p class="src">Our data stops at day 100. Past that, we assume the pace of days 31 to 100 carries on.</p>' : ''}<p class="src">Tested on 11,537 real PetFinder.my listings held out in turn: AUC 0.70, and the percentages match what happened. The door opens as far as the chance.</p>`; };
  main.oninput = e => { const k = e.target.dataset.k; if (!k) return; const v = e.target.value; F[k] = v === 'true' ? true : v === 'false' ? false : v === 'null' ? null : ['type', 'sex', 'breed'].includes(k) ? v : +v; const o = $(`[data-o=${k}]`); if (o) o.textContent = F[k]; upd(); }; upd();
};

// ---------- money ----------
let E = { users: 1000, reply: .022, gift: 20, share: .10, coins: 0 };
V.money = () => {
  const P = [[.0005, 'Cold email', '0.05%, M+R 2026'], [.022, 'Past donors, matched', '2.2%, Karlan and List'], [.0508, 'Lapsed donors, by post', '5.1%, KDD Cup 98']];
  main.innerHTML = `<div class="wrap"><h1>What it costs, what it brings</h1><p class="lead">Per month. The site is static files and the models run on the visitor's device, so the only running cost is email.</p>
  <div class="two"><section class="panel"><label class="f"><span>Active users <output data-o="users"></output></span><input type="range" data-e="users" min="0" max="100" value="${Math.log10(E.users / 100) / 3 * 100}"></label>
    <div class="f" style="display:grid;gap:8px;margin-bottom:18px;font-weight:600">How many asks get a gift<div class="row">${P.map(([v, t, s]) => `<button class="btn small ghost" data-r="${v}">${t}<br><span style="font-weight:400">${s}</span></button>`).join('')}</div></div>
    <label class="f"><span>Average gift <output data-o="gift"></output></span><input type="range" data-e="gift" min="5" max="100" step="5" value="${E.gift}"></label>
    <label class="f"><span>PetFinder.my keeps <output data-o="share"></output></span><input type="range" data-e="share" min="0" max="25" step="1" value="${E.share * 100}"></label>
    <label class="f"><span>Users who drop a coin in a bell that rings <output data-o="coins"></output></span><input type="range" data-e="coins" min="0" max="5" step="0.5" value="${E.coins * 100}"></label><p class="src">Coins start at zero because nobody has measured them yet.</p></section>
  <section id="eo" aria-live="polite"></section></div>
  <section style="margin-top:40px" class="two"><div><h2>Why coins wait in a jar</h2><p>A bank transfer costs RM1.25 on Billplz's free plan, whatever its size. On a single RM5 coin that is a quarter of the gift. Your coins collect through the month and are charged once.</p><table><thead><tr><th>Charged as</th><th class="n">Fee</th><th class="n">Reaches the street</th></tr></thead><tbody><tr><td>One RM5 coin</td><td class="n">25%</td><td class="n">RM3.75</td></tr><tr><td>Four RM5 coins in one jar</td><td class="n">6%</td><td class="n">RM18.75</td></tr></tbody></table></div>
  <div><h2>Where each number comes from</h2><p class="src"><b>Measured.</b> 51% of listings go home within 30 days (11,537 PetFinder.my listings).</p><p class="src"><b>Published.</b> Reply rates above. RM1.25 per FPX payment (Billplz free plan) and US$0.16 per 1,000 emails (Amazon SES), both read in December 2026.</p><p class="src"><b>Assumed.</b> RM4.20 to the dollar, 1.6 emails per user a month, an 80% allowance for people who join mid-month, 79% of listeners asked, and the RM20 gift.</p><p class="src"><b>Left out.</b> Sponsor money, staff time, and the few minutes a person spends on each paused bell.</p></div></section></div>`;
  const upd = () => { const e = C.economics(E); $('[data-o=users]').textContent = int(E.users); $('[data-o=gift]').textContent = rm(E.gift); $('[data-o=share]').textContent = pct(E.share); $('[data-o=coins]').textContent = (E.coins * 100).toFixed(1) + '%'; $$('[data-r]').forEach(b => { const on = +b.dataset.r === E.reply; b.classList.toggle('ghost', !on); b.setAttribute('aria-pressed', on); });
    $('#eo').innerHTML = `<div class="big">${rm(e.rescuers, 0)}</div><h3>a month to rescuers</h3><table style="margin-top:20px"><tbody><tr><td>Bells that ring</td><td class="n">${int(e.bells)}</td></tr><tr><td>Gifts</td><td class="n">${e.gifts < 10 ? e.gifts.toFixed(1) : int(e.gifts)}</td></tr><tr><td>Given</td><td class="n">${rm(e.gross, 2)}</td></tr><tr><td>Payment fees</td><td class="n">${rm(e.fees, 2)}</td></tr><tr><td>PetFinder.my's share</td><td class="n">${rm(e.petfinder, 2)}</td></tr><tr><td>Running cost</td><td class="n">${rm(e.run, 2)}</td></tr><tr><td><b>Left for PetFinder.my</b></td><td class="n"><b style="color:${e.margin < 0 ? 'var(--no)' : 'var(--ok)'}">${e.margin < 0 ? '−' : ''}${rm(Math.abs(e.margin), 2)}</b></td></tr></tbody></table><p style="margin-top:1em">${isFinite(e.breakEven) && E.share > 0 && e.breakEven < 1 ? `PetFinder.my's share covers the running cost once 1 ask in ${int(1 / e.breakEven)} gets a gift.` : 'With no share, PetFinder.my pays the running cost itself.'}</p>`; };
  main.oninput = e => { const k = e.target.dataset.e, v = +e.target.value; if (!k) return; E[k] = k === 'users' ? +(100 * 10 ** (v / 100 * 3)).toPrecision(2) : k === 'gift' ? v : v / 100; upd(); }; main.onclick = e => { const b = e.target.closest('[data-r]'); if (b) { E.reply = +b.dataset.r; upd(); } }; upd();
};

// ---------- guard ----------
let G = 0, claimed = null;
V.guard = () => {
  const b = GUARD[G]; claimed ||= new Set(b.flatMap((x, i) => x.home ? [i] : []));
  main.innerHTML = `<div class="wrap"><h1>Try to cheat the bell</h1><p class="lead">These are 20 real PetFinder.my listings and what really happened to them in 30 days. Green ones went home. Tap others to invent a homecoming and see how greedy you can get.</p>
  <div class="two w"><section><div class="tiles">${b.map((x, i) => `<button data-i="${i}"></button>`).join('')}</div><div class="row" style="margin-top:18px"><button class="btn small" data-g="real">What really happened</button><button class="btn small ghost" data-g="all">Claim all twenty</button><button class="btn small ghost" data-g="next">Another rescuer</button></div></section>
  <section class="panel" id="go" aria-live="polite"></section></div><div class="two" style="margin-top:34px"><div><h2>What this catches</h2><p>In tests on real listings, a rescuer who faked every remaining animal was always paused. Faking half of them was caught 4 times in 10. One or two extra look like luck.</p><p>About 1 honest batch in 25 is paused too, so an alarm only means somebody looks.</p></div><div><h2>What catches the rest</h2><p>No bell rings until the new family says yes on their own link, and seven days pass. Money can only pay an open care cost of another animal, so a cheat never receives the coins for the animal they lied about.</p></div></div></div>`;
  const upd = () => { $$('[data-i]').forEach(t => { const i = +t.dataset.i, x = b[i], on = claimed.has(i); t.setAttribute('aria-pressed', on); t.className = on && !x.home ? 'lie' : ''; t.innerHTML = `<b>${x.type === 'dog' ? 'Dog' : 'Cat'}, ${x.age < 12 ? x.age + ' mo' : Math.round(x.age / 12) + ' yr'}</b>${on ? (x.home ? 'went home' : 'invented') : 'still waiting'}<br>chance ${pct(x.p)}`; });
    const n = claimed.size, t = C.tail(b.map(x => x.p), n), stop = t < C.RULES.alarm, pos = Math.max(0, Math.min(100, (Math.log10(Math.max(t, 1e-4)) + 4) / 4 * 100)), lies = [...claimed].filter(i => !b[i].home).length, exp = b.reduce((s, x) => s + x.p, 0);
    $('#go').innerHTML = `<h2>${stop ? 'Bell paused' : 'Bell rings'}</h2><p class="lead">${n} homecomings claimed. The forecast expected about ${Math.round(exp)}.</p><div class="meter" aria-hidden="true"><i style="left:${pos}%"></i></div><div style="display:flex;justify-content:space-between" class="src"><span>unbelievable</span><span>ordinary</span></div><p style="margin-top:1em">An honest list like this gets ${n} or more ${t > .995 ? 'almost always' : t < 1e-4 ? 'less than once in 10,000 months' : t < .1 ? `once in ${int(1 / t)} months` : `${Math.round(t * 100)} months in 100`}.</p><p>${stop ? 'A person checks before any money moves.' : lies ? `${plural(lies, 'invented homecoming')} slipped past the forecast. The adopter link is what stops ${lies === 1 ? 'it' : 'them'}.` : 'Nothing looks odd here.'}</p>`; };
  main.onclick = e => { const t = e.target.closest('button'); if (!t) return; if (t.dataset.i) { const i = +t.dataset.i; claimed.has(i) ? claimed.delete(i) : claimed.add(i); } if (t.dataset.g === 'all') claimed = new Set(b.keys()); if (t.dataset.g === 'real') claimed = new Set(b.flatMap((x, i) => x.home ? [i] : [])); if (t.dataset.g === 'next') { G = (G + 1) % GUARD.length; claimed = null; return V.guard(); } upd(); }; upd();
};

V.about = async () => {
  main.innerHTML = `<div class="wrap"><h1>What is real here</h1><div class="two" style="margin-top:24px"><section><h2>Real</h2><p>The models, and every score they show. They were trained and tested on 191,779 mailed donors (KDD Cup 1998), checked on 50,083 donors of a different charity (Karlan and List, 2007) and on 11,537 PetFinder.my listings.</p><p>Your donor file is read, scored and forgotten inside this browser. There is no server to send it to, no cookie and no tracker.</p></section><section><h2>Simulated</h2><p>The animals' stories, rescuers, listeners, donors, sponsor and every payment. Nothing is charged. Time jumps and the seven-day hold are buttons so you can see the whole loop.</p><p>Your own bells are kept in this browser's storage. A live service would add accounts, email and a payment partner.</p></section></div><h2 style="margin-top:36px">Photos</h2><p>Real animals, standing in for the ones in this story. Cropped and resized.</p><div class="panel scroll" style="max-height:none"><table id="cr"><tbody></tbody></table></div>
  <h2 style="margin-top:36px">Sources</h2><p>Parsa, I. (1998). KDD Cup 1998 Data. UCI Machine Learning Repository. CC BY 4.0.<br>Karlan, D. and List, J. A. (2007). Does Price Matter in Charitable Giving? American Economic Review 97(5).<br>PetFinder.my mini dataset, TensorFlow tutorials edition.<br>M+R Benchmarks 2026, email messaging.</p><p><a href="embed.html">See the bell as a one-line add-on to a plain listing page</a></p></div>`;
  try { const c = await (await fetch('photos/credits.json')).json(); const t = $('#cr tbody'); if (t) t.innerHTML = c.map(x => `<tr><td style="width:60px"><img class="thumb" src="photos/${esc(x.file)}.webp" alt="" loading="lazy"></td><td><a href="${esc(x.page)}" rel="noopener">${esc(x.title.replace(/^File:/, ''))}</a><br>${esc(x.artist)}</td><td><a href="${esc(x.lic_url)}" rel="noopener">${esc(x.lic)}</a></td></tr>`).join(''); } catch { /* list also ships in the repository */ }
};
const missing = (t = 'No such door on this street.') => { main.innerHTML = `<div class="wrap"><h1>Nobody answers.</h1><p class="lead">${esc(t)}</p><p><a class="btn" href="#/street">Back to the street</a></p></div>`; };

// ---------- routing ----------
let off = null;
function route(keep) {
  off?.(); off = null; main.onclick = main.oninput = null; const [v = '', arg] = location.hash.replace(/^#\/?/, '').split('/');
  $$('.top nav a').forEach(a => a.getAttribute('href') === '#/' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const f = Object.hasOwn(V, v) ? V[v] : missing; let r; try { r = f === missing ? missing() : f(arg && decodeURIComponent(arg)); } catch (e) { console.error(e); missing('Something went wrong on this page. The street still works.'); } if (typeof r === 'function') off = r; if (keep !== true) scrollTo(0, 0); save();
}
const ICON = m => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/>${m ? '<path d="M17 9l5 6M22 9l-5 6"/>' : '<path d="M16.5 8.5a5 5 0 0 1 0 7M19.5 6a9 9 0 0 1 0 12"/>'}</svg>`;
function sound() { const b = $('#mute'); b.innerHTML = ICON(S.muted); b.setAttribute('aria-pressed', S.muted); b.setAttribute('aria-label', S.muted ? 'Turn sound on' : 'Turn sound off'); setMuted(S.muted); }
(async () => {
  try {
    const j = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r; };
    [M, SEED, GUARD, SAMPLE] = await Promise.all([j('model/models.json').then(r => r.json()), j('data/street.json').then(r => r.json()), j('model/guard_months.json').then(r => r.json()), j('data/sample_donors.csv').then(r => r.text())]);
  } catch { main.innerHTML = '<p class="load">The street did not load. Check your connection and <a href="">try again</a>.</p>'; return; }
  S = load(); CROWD = C.scoreDonors(M, C.parseLedger(SAMPLE, new Date('2026-12-21T00:00:00Z')).donors, { today: new Date('2026-12-21T00:00:00Z') });
  if (embed) { $('.top').remove(); $('footer').hidden = true; document.body.insertAdjacentHTML('beforeend', '<button id="mute" hidden></button><b id="count" hidden></b>'); }
  sound(); $('#mute').onclick = () => { S.muted = !S.muted; sound(); save(); }; $('#reset').onclick = () => { S = fresh(); L = null; focus = null; claimed = null; save(); sound(); location.hash === '#/' || !location.hash ? route() : (location.hash = '#/'); toast('The street is back to the first day.'); };
  addEventListener('hashchange', () => { route(); main.focus({ preventScroll: true }); }); addEventListener('pointerdown', () => { try { unlock(); } catch { /* no audio */ } }, { once: true });
  addEventListener('storage', e => { if (e.key === KEY && e.newValue) { S = load(); $('#count').textContent = S.mine.length; if (/^#\/desk/.test(location.hash)) V.desk(); } });
  route();
})();
