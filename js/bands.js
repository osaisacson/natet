// Bilder som har gjorts fyrkantiga i en annan app med vita eller svarta fält (uppe och nere, eller på sidorna) i själva
// bildfilen. Genomskinliga fält blir vita när bilden laddas upp (resizeImage). När bilden visas målas fälten svarta
// i ljust läge och vita i mörkt läge (useBands). Själva filen ändras aldrig.
import { useState, useEffect } from './lib.js';

const WHITE = 244, BLACK = 14;
// Mörkt läge: valt i appen (data-theme) eller telefonens inställning.
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const bandColor = () => (isDark() ? '#fff' : '#000');
// Fälten i bilden som andelar: { axis: 'y' | 'x', a, b }, eller null. Bara när fälten är lika stora och lika färgade på
// båda sidor och bilden tar slut tvärt - en affisch på vit (eller svart) botten har ingen sådan kant och rörs inte.
function findBands(src, w0, h0) {
  const k = Math.min(1, 400 / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  for (const axis of ['y', 'x']) {
    const len = axis === 'y' ? h : w, across = axis === 'y' ? w : h;
    for (const black of [false, true]) {
      const band = (i) => {   // hur stor del av raden (eller kolumnen) som är vit (eller svart)
        let n = 0;
        for (let j = 0; j < across; j++) {
          const p = 4 * (axis === 'y' ? i * w + j : j * w + i);
          if (black ? d[p] <= BLACK && d[p + 1] <= BLACK && d[p + 2] <= BLACK : d[p] >= WHITE && d[p + 1] >= WHITE && d[p + 2] >= WHITE) n++;
        }
        return n / across;
      };
      let a = 0, b = 0;
      while (a < len / 2 && band(a) > 0.985) a++;
      while (b < len / 2 && band(len - 1 - b) > 0.985) b++;
      if (a < len * 0.04 || b < len * 0.04 || a + b > len * 0.8 || Math.abs(a - b) > len * 0.02) continue;
      if (band(a + 2) > 0.5 || band(len - 3 - b) > 0.5) continue;
      return { axis, a: (a + 1) / len, b: (b + 1) / len };
    }
  }
  return null;
}
function paint(ctx, w, h, f, color) {
  ctx.fillStyle = color;
  if (f.axis === 'y') { ctx.fillRect(0, 0, w, Math.ceil(h * f.a)); const y = Math.floor(h * (1 - f.b)); ctx.fillRect(0, y, w, h - y); }
  else { ctx.fillRect(0, 0, Math.ceil(w * f.a), h); const x = Math.floor(w * (1 - f.b)); ctx.fillRect(x, 0, w - x, h); }
}

const load = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
// Den lilla förhandsbilden (16 px) räcker för att se om det kan finnas fält: då slipper alla andra bilder hämtas en gång till.
async function maybe(placeholder) {
  const i = await load(placeholder), w = i.naturalWidth, h = i.naturalHeight;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.drawImage(i, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;
  const line = (n, f) => { let t = 0; for (let j = 0; j < n; j++) { const p = 4 * f(j); t += (d[p] + d[p + 1] + d[p + 2]) / 3; } return t / n; };
  const row = (y) => line(w, (x) => y * w + x), col = (x) => line(h, (y) => y * w + x);
  const edges = (lo, hi, mid) => (lo > 235 && hi > 235 && mid < 235) || (lo < 22 && hi < 22 && mid > 22);
  return edges(row(0), row(h - 1), row(h >> 1)) || edges(col(0), col(w - 1), col(w >> 1));
}
async function repaint(url, color) {
  // egen adress: den vanliga kan ligga sparad utan läsrätt (inte för bilder som ligger i själva adressen, som i demoläget)
  const i = await load(/^(data|blob):/.test(url) ? url : url + (url.includes('?') ? '&' : '?') + 'farg');
  const f = findBands(i, i.naturalWidth, i.naturalHeight);
  if (!f) return null;
  const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
  const ctx = c.getContext('2d'); ctx.drawImage(i, 0, 0); paint(ctx, c.width, c.height, f, color);
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
  return blob && { src: URL.createObjectURL(blob), color };
}
// Byter man mellan ljust och mörkt läge målas bilderna om.
const themeSubs = new Set();
let theme = null;
function watchTheme() {
  if (theme) return; theme = bandColor();
  const check = () => { const t = bandColor(); if (t !== theme) { theme = t; themeSubs.forEach((f) => f()); } };
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', check);
  new MutationObserver(check).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
const cache = new Map();   // adress + färg → löfte om { src, color } eller null
const ready = new Map();
// { src, color } med fälten målade, eller null om bilden visas som den är.
export function useBands(url, placeholder) {
  const [, tick] = useState(0);
  watchTheme();
  const key = url + ' ' + theme;
  useEffect(() => {
    const sub = () => tick((n) => n + 1);
    themeSubs.add(sub);
    return () => themeSubs.delete(sub);
  }, []);
  useEffect(() => {
    if (!url || !placeholder || ready.has(key)) return;
    const color = theme;
    if (!cache.has(key)) cache.set(key, maybe(placeholder).then((yes) => (yes ? repaint(url, color) : null)).catch(() => null).then((r) => { ready.set(key, r); return r; }));
    let on = true;
    cache.get(key).then((r) => { if (on && r) tick((n) => n + 1); });
    return () => { on = false; };
  }, [key]);
  return ready.get(key) || null;
}
