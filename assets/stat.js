// Měření návštěvnosti (bez cookies). Přehled: /statistiky. Zařízení, kde je v přehledu zaškrtnuto „nepočítat“, se neměří.
(() => {
let off = false; try { off = localStorage.getItem('fkk-nostat') == '1'; } catch (e) {}
if (off || !navigator.sendBeacon) return;
const v = Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(10)), b => (b % 36).toString(36)).join('');
const NAME = { top: 'Úvod', zapasy: 'Match centrum', tabulka: 'Tabulka a střelci', pohar: 'Pohár 2027', tym: 'Tým', dresy: 'Dresy', klub: 'Klub', partneri: 'Partneři', kontakt: 'Kontakt' };
const parts = [...document.querySelectorAll('header.hero,section,footer')].map(el => [el, NAME[el.id] || (el.tagName == 'FOOTER' ? 'Patička' : el.querySelector('h2')?.textContent.trim() || 'Jiné')]);
const nameOf = el => el.closest('.pop') ? 'Okno s pozvánkou' : el.closest('nav') ? 'Menu' : (parts.find(p => p[0].contains(el)) || [0, 'Jiné'])[1];
const u = new URLSearchParams(location.search).get('utm_source');
let r = u || ''; if (!r && document.referrer) try { const h = new URL(document.referrer).hostname.replace(/^(www|m|l|lm|out)\./, ''); if (h != location.hostname.replace(/^www\./, '')) r = h; } catch (e) {}
if (!r) { const a = navigator.userAgent; r = /Instagram/.test(a) ? 'instagram.com' : /FBAN|FBAV/.test(a) ? 'facebook.com' : ''; }
const d = matchMedia('(pointer:coarse)').matches ? (Math.min(screen.width, screen.height) >= 700 ? 'tablet' : 'mobil') : 'počítač';
let a = 0, p = 0, s = {}, c = [], last = Date.now(), sent = -1;
const send = () => { if (a == sent && !c.length) return; sent = a; navigator.sendBeacon('/t', JSON.stringify({ v, r, d, a, p, s, c })); c = []; };
const depth = () => { const h = document.documentElement.scrollHeight; p = Math.max(p, Math.min(100, Math.round((scrollY + innerHeight) / h * 100))); };
['scroll', 'pointermove', 'pointerdown', 'keydown', 'touchmove'].forEach(e => addEventListener(e, () => last = Date.now(), { passive: true }));
const vid = document.getElementById('cupvid');
setInterval(() => {
  if (document.visibilityState != 'visible') return;
  const play = vid && !vid.paused && !vid.ended;
  if (!play && Date.now() - last > 30000) return; // po 30 s bez pohybu se čas nepočítá
  a++; depth();
  const pop = document.querySelector('.pop:not([hidden])'), m = innerHeight / 2;
  const n = pop ? 'Okno s pozvánkou' : (parts.find(([el]) => { const b = el.getBoundingClientRect(); return b.top <= m && b.bottom > m; }) || [])[1];
  if (n) s[n] = (s[n] || 0) + 1;
  if (a == 10 || a % 60 == 0) send();
}, 1000);
const click = (sec, l) => { c.push([sec, l]); if (c.length > 15) send(); };
document.addEventListener('click', e => {
  const t = e.target.closest('a,button,.pl,.kit,.partners div,.poster'); if (!t || t.id == 'cupvid') return;
  let l = t.matches('.pl') ? 'Hráč: ' + t.querySelector('b').textContent : t.matches('.kit') ? 'Dres: ' + t.querySelector('h3').textContent : (t.getAttribute('aria-label') || t.textContent.trim() || t.alt || t.querySelector('img')?.alt || t.title || '').replace(/\s+/g, ' ');
  if (t.matches('.pop-x')) l = 'Zavřít okno';
  if (l) click(nameOf(t), l.slice(0, 70));
}, true);
vid?.addEventListener('play', () => click('Pohár 2027', 'Přehrát video-pozvánku'), { once: true });
document.addEventListener('visibilitychange', () => { if (document.visibilityState == 'hidden') { depth(); send(); } });
addEventListener('pagehide', send);
depth(); send();
})();
