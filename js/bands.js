// Bilder som har gjorts fyrkantiga i en annan app med vita fält (uppe och nere, eller på sidorna) i själva bildfilen.
// Här målas fälten i bildens egen färg i stället. Nya bilder målas när de laddas upp (resizeImage), äldre när de visas (useBands).
import { useState, useEffect } from './lib.js';

const WHITE = 244;
// Fälten i bilden som andelar: { axis: 'y' | 'x', a, b } och färgen, eller null. Bara när fälten är lika stora på båda
// sidor och bilden tar slut tvärt - en affisch på vit botten har ingen sådan kant och rörs inte.
function findBands(src, w0, h0) {
  const k = Math.min(1, 400 / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  for (const axis of ['y', 'x']) {
    const len = axis === 'y' ? h : w, across = axis === 'y' ? w : h;
    const white = (i) => {   // hur stor del av raden (eller kolumnen) som är vit
      let n = 0;
      for (let j = 0; j < across; j++) { const p = 4 * (axis === 'y' ? i * w + j : j * w + i); if (d[p] >= WHITE && d[p + 1] >= WHITE && d[p + 2] >= WHITE) n++; }
      return n / across;
    };
    let a = 0, b = 0;
    while (a < len / 2 && white(a) > 0.985) a++;
    while (b < len / 2 && white(len - 1 - b) > 0.985) b++;
    if (a < len * 0.04 || b < len * 0.04 || a + b > len * 0.8 || Math.abs(a - b) > len * 0.02) continue;
    if (white(a + 2) > 0.5 || white(len - 3 - b) > 0.5) continue;
    let r = 0, g = 0, l = 0, n = 0;
    for (let i = a + 2; i < len - b - 2; i += 2) for (let j = 0; j < across; j += 2) { const p = 4 * (axis === 'y' ? i * w + j : j * w + i); r += d[p]; g += d[p + 1]; l += d[p + 2]; n++; }
    return { axis, a: (a + 1) / len, b: (b + 1) / len, color: `rgb(${Math.round(r / n)} ${Math.round(g / n)} ${Math.round(l / n)})` };
  }
  return null;
}
function paint(ctx, w, h, f) {
  ctx.fillStyle = f.color;
  if (f.axis === 'y') { ctx.fillRect(0, 0, w, Math.ceil(h * f.a)); const y = Math.floor(h * (1 - f.b)); ctx.fillRect(0, y, w, h - y); }
  else { ctx.fillRect(0, 0, Math.ceil(w * f.a), h); const x = Math.floor(w * (1 - f.b)); ctx.fillRect(x, 0, w - x, h); }
}
// Målar fälten direkt på en canvas (vid uppladdning).
export function paintBands(canvas) {
  try { const f = findBands(canvas, canvas.width, canvas.height); if (f) paint(canvas.getContext('2d'), canvas.width, canvas.height, f); } catch { /* bilden får vara som den är */ }
}

const load = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
// Den lilla förhandsbilden (16 px) räcker för att se om det kan finnas vita fält: då slipper alla andra bilder hämtas en gång till.
async function maybe(placeholder) {
  const i = await load(placeholder), w = i.naturalWidth, h = i.naturalHeight;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.drawImage(i, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;
  const line = (n, f) => { let t = 0; for (let j = 0; j < n; j++) { const p = 4 * f(j); t += (d[p] + d[p + 1] + d[p + 2]) / 3; } return t / n; };
  const row = (y) => line(w, (x) => y * w + x), col = (x) => line(h, (y) => y * w + x);
  return (row(0) > 235 && row(h - 1) > 235 && row(h >> 1) < 235) || (col(0) > 235 && col(w - 1) > 235 && col(w >> 1) < 235);
}
async function repaint(url) {
  const i = await load(url + (url.includes('?') ? '&' : '?') + 'farg');   // egen adress: den vanliga kan ligga sparad utan läsrätt
  const f = findBands(i, i.naturalWidth, i.naturalHeight);
  if (!f) return null;
  const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
  const ctx = c.getContext('2d'); ctx.drawImage(i, 0, 0); paint(ctx, c.width, c.height, f);
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
  return blob && { src: URL.createObjectURL(blob), color: f.color };
}
const cache = new Map();   // adress → löfte om { src, color } eller null
const ready = new Map();
// { src, color } med fälten målade, eller null om bilden visas som den är.
export function useBands(url, placeholder) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!url || !placeholder || ready.has(url)) return;
    if (!cache.has(url)) cache.set(url, maybe(placeholder).then((yes) => (yes ? repaint(url) : null)).catch(() => null).then((r) => { ready.set(url, r); return r; }));
    let on = true;
    cache.get(url).then((r) => { if (on && r) tick((n) => n + 1); });
    return () => { on = false; };
  }, [url]);
  return ready.get(url) || null;
}
