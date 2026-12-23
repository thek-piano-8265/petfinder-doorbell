/* Doorbell for any listing page:
   <script src="https://YOUR-HOST/doorbell.js" data-animal="atok" defer></script>
   Draws one button and opens the bell in a small frame. No cookies, no tracking, nothing loads until it is pressed. */
(() => {
  const me = document.currentScript, base = new URL('.', me.src).href, id = (me.dataset.animal || '').replace(/[^\w-]/g, ''), name = me.dataset.name || 'this animal';
  const b = document.createElement('button'); b.type = 'button';
  b.innerHTML = '<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path fill="#d9a02f" d="M16 3a9 9 0 0 1 9 9c0 7 3 8 3 11H4c0-3 3-4 3-11a9 9 0 0 1 9-9z"/><circle cx="16" cy="27" r="3" fill="#8a5d10"/></svg><span></span>';
  b.lastChild.textContent = `Ring me when ${name} goes home`;
  b.style.cssText = 'display:inline-flex;gap:10px;align-items:center;border:0;border-radius:10px;padding:12px 18px;background:#16242b;color:#fff;font:600 16px/1.2 system-ui,sans-serif;cursor:pointer';
  let f; b.onclick = () => { if (f) { f.remove(); f = null; b.setAttribute('aria-expanded', 'false'); return; }
    f = document.createElement('iframe'); f.src = `${base}index.html?embed=1#/a/${id}`; f.title = `Doorbell for ${name}`; f.allow = 'clipboard-write'; f.style.cssText = 'display:block;width:100%;max-width:480px;height:760px;border:1px solid #cfd9d8;border-radius:14px;margin-top:12px'; b.after(f); b.setAttribute('aria-expanded', 'true'); };
  me.after(b);
})();
