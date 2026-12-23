// One brass bell: its drawing and its sound. The sound is computed, no audio file.
let ctx, muted = false;
export const setMuted = m => { muted = m; };
export const unlock = () => { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; };
function strike(freq, at, gain) {
  // partials of a small cast bell: hum, prime, tierce, quint, nominal and two upper
  for (const [r, g, d] of [[.5, .28, 3.2], [1, .5, 2.4], [1.19, .32, 1.7], [1.5, .16, 1.3], [2, .42, 1.5], [2.74, .16, .7], [4.1, .08, .35]]) {
    const o = ctx.createOscillator(), a = ctx.createGain(); o.frequency.value = freq * r; o.type = 'sine';
    a.gain.setValueAtTime(0, at); a.gain.linearRampToValueAtTime(g * gain, at + .004); a.gain.exponentialRampToValueAtTime(.0001, at + d);
    o.connect(a).connect(ctx.destination); o.start(at); o.stop(at + d + .05);
  }
}
export function dingDong(times = 1) {
  if (muted) return; try { unlock(); const t = ctx.currentTime + .02; for (let i = 0; i < times; i++) { strike(932.33, t + i * 1.5, .2); strike(739.99, t + .55 + i * 1.5, .2); } } catch { /* no audio device */ }
}
export function tick() { if (muted) return; try { unlock(); strike(1976, ctx.currentTime, .05); } catch { /* same */ } }
export const bellSVG = `<svg viewBox="0 0 120 150" aria-hidden="true"><defs>
<linearGradient id="bb" x1="0" x2="1"><stop offset="0" stop-color="#7d520d"/><stop offset=".18" stop-color="#e6b044"/><stop offset=".34" stop-color="#fff0bd"/><stop offset=".5" stop-color="#d99c2c"/><stop offset=".8" stop-color="#9a6713"/><stop offset="1" stop-color="#6a430a"/></linearGradient></defs>
<path d="M8 6h70a6 6 0 0 1 0 12H8z" fill="#2a2f31"/><rect x="2" y="0" width="12" height="44" rx="3" fill="#2a2f31"/><circle cx="8" cy="9" r="2" fill="#8d9799"/><circle cx="8" cy="35" r="2" fill="#8d9799"/>
<g class="swing"><path d="M60 14v14" stroke="#2a2f31" stroke-width="5"/><g class="clap"><path d="M60 40v66" stroke="#4d3207" stroke-width="4"/><circle cx="60" cy="108" r="9" fill="#5e3e0b"/><path d="M60 116v26" stroke="#b33a2a" stroke-width="4"/><path d="M54 140h12l-2 10h-8z" fill="#b33a2a"/></g>
<path d="M60 24c20 0 27 15 28 34 1 20 4 28 16 36v6H16v-6c12-8 15-16 16-36 1-19 8-34 28-34z" fill="url(#bb)"/><path d="M34 52h52M24 88h72" stroke="#6a430a" stroke-opacity=".55" stroke-width="2"/><path d="M12 98h96a4 4 0 0 1 0 8H12a4 4 0 0 1 0-8z" fill="url(#bb)"/></g></svg>`;
