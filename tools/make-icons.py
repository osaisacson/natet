# Ritar appens logga: ett knutet nät som bildar ett klot, vitt på svart.
# Maskorna är diamanter som dras ihop mot polerna, och där trådarna möts sitter en knut
# (ett X med en liten avlång klump). Klotets kant är bara där maskorna tar slut.
# Ju mindre ikonen är, desto färre maskor och tjockare tråd, så att det inte blir en grå boll.
# Skapar icon.svg och PNG-ikonerna.  Kör: python3 tools/make-icons.py
import math, random
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BG, INK = '#000000', '#ffffff'

# Storlekar: n = maskor runt klotet, rows = rader, sw = trådens tjocklek (i en ruta på 512),
# R = klotets radie (av 256), lump = knutens storlek
BIG = dict(n=24, rows=17, sw=1.9, R=172, lump=1.0)     # 512 px
MID = dict(n=18, rows=13, sw=3.4, R=172, lump=0.9)     # 180-192 px
SMALL = dict(n=10, rows=7, sw=15, R=206, lump=0.45)    # flikens ikon, 16-72 px


def net(n, rows, sw, R, lump, knot=0.12, mix=0.95, ymax=2.5, rim=0.45, seed=5):
    """Trådarna (punkter + tjocklek) och knutarna (x, y, rx, ry, vinkel) i en ruta på 512."""
    rng = random.Random(seed)
    D = 2 * math.pi / n
    ys = [-ymax + 2 * ymax * (j + 0.5) / rows for j in range(rows)]
    lin = [-math.pi / 2 + math.pi * (j + 1) / (rows + 1) for j in range(rows)]
    phis = [mix * math.atan(math.sinh(y)) + (1 - mix) * l for y, l in zip(ys, lin)]   # tätare mot polerna

    def v(l, p): return (math.cos(p) * math.sin(l), math.sin(p), math.cos(p) * math.cos(l))
    def P(q): return 256 + R * q[0], 256 - R * q[1], q[2]

    K = {(i, j): (i * D + (j % 2) * D / 2, ph) for j, ph in enumerate(phis) for i in range(n)}
    segs = []

    def line(a, b):   # rak tråd över klotet (storcirkel), bara framsidan
        A, B = v(*a), v(*b)
        w = math.acos(max(-1, min(1, sum(x * y for x, y in zip(A, B)))))
        pts = []
        for t in range(17):
            t /= 16
            q = A if w < 1e-6 else [(math.sin((1 - t) * w) * A[k] + math.sin(t * w) * B[k]) / math.sin(w) for k in range(3)]
            pts.append(P(q))
        cur = []
        for p in pts + [(0, 0, -1)]:
            if p[2] >= -0.01: cur.append(p)
            else:
                if len(cur) > 1:   # tunnare ytterst mot kanten, så randen inte blir en mörk ring
                    z = min(q[2] for q in cur)
                    segs.append(([(x, y) for x, y, _ in cur], sw * (rim + (1 - rim) * min(1, max(0, z) / 0.3))))
                cur = []

    bh = lambda j: (phis[min(j + 1, rows - 1)] - phis[max(j - 1, 0)]) / 2 * knot / 2
    for (i, j), (lam, ph) in K.items():
        b = bh(j)
        line((lam, ph - b), (lam, ph + b))
        if j + 1 < rows:
            for di in ((0, 1) if j % 2 else (-1, 0)):
                l2, p2 = K[((i + di) % n, j + 1)]
                if abs(l2 - lam) > math.pi: l2 += 2 * math.pi if l2 < lam else -2 * math.pi
                line((lam, ph + b), (l2, p2 - bh(j + 1)))
        else: line((lam, ph + b), (lam, math.pi / 2))
        if j == 0: line((lam, -math.pi / 2), (lam, ph - b))

    knots = []
    for (i, j), (lam, ph) in K.items():
        x, y, z = P(v(lam, ph))
        if z > 0.15 and math.cos(ph) * z > 0.2:
            f = (0.55 + 0.45 * z) * (0.6 + 0.4 * math.cos(ph))
            knots.append((x, y, sw * 0.95 * f * lump, sw * 1.7 * f * lump, rng.uniform(-18, 18)))
    return segs, knots


def svg(spec, rounded=True, ink=None, bg=True):
    segs, knots = net(**spec)
    by_w = {}
    for pts, w in segs: by_w.setdefault(round(w, 2), []).append(pts)
    ink = ink or INK
    pad = 256 - spec['R'] - 4
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{pad} {pad} {512 - 2 * pad} {512 - 2 * pad}">'] if not bg else \
        ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">', f'<rect width="512" height="512" rx="{113 if rounded else 0}" fill="{BG}"/>']
    for w, ps in sorted(by_w.items()):
        d = ' '.join('M' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in p) for p in ps)
        o.append(f'<path d="{d}" fill="none" stroke="{ink}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>')
    for x, y, rx, ry, a in knots:
        o.append(f'<ellipse cx="{x:.1f}" cy="{y:.1f}" rx="{rx:.2f}" ry="{ry:.2f}" transform="rotate({a:.0f} {x:.1f} {y:.1f})" fill="{ink}"/>')
    o.append('</svg>')
    return ''.join(o)


def png(size, spec, rounded, bg=BG):
    S = 2048   # rita stort och skala ner för mjuka kanter
    k = S / 512
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if bg: d.rounded_rectangle([0, 0, S - 1, S - 1], radius=113 * k if rounded else 0, fill=bg)
    segs, knots = net(**spec)
    for pts, w in segs:
        ww = max(1, round(w * k))
        d.line([(x * k, y * k) for x, y in pts], fill=INK, width=ww, joint='curve')
        for x, y in (pts[0], pts[-1]):   # runda ändar
            d.ellipse([x * k - ww / 2, y * k - ww / 2, x * k + ww / 2, y * k + ww / 2], fill=INK)
    for x, y, rx, ry, a in knots:   # knuten: en vriden ellips
        t = math.radians(a)
        poly = [(x * k + rx * k * math.cos(u) * math.cos(t) - ry * k * math.sin(u) * math.sin(t),
                 y * k + rx * k * math.cos(u) * math.sin(t) + ry * k * math.sin(u) * math.cos(t))
                for u in [i * 2 * math.pi / 24 for i in range(24)]]
        d.polygon(poly, fill=INK)
    return img.resize((size, size), Image.LANCZOS)


(ROOT / 'icon.svg').write_text(svg(SMALL))
# Fliken i webbläsaren: glest nät utan bakgrund, svart i ljust läge och vitt i mörkt.
fav = svg(dict(SMALL, R=230), ink='currentColor', bg=False)
fav = fav.replace('">', '"><style>svg{color:#000}@media (prefers-color-scheme:dark){svg{color:#fff}}</style>', 1)
(ROOT / 'icons/favicon.svg').write_text(fav)
# Svart nät utan bakgrund, beskuret till klotet: loggan överst på inloggningssidan
(ROOT / 'icons/logo.svg').write_text(svg(dict(BIG, R=154, sw=4.2, lump=0.9), ink='#000', bg=False))
png(512, BIG, True).save(ROOT / 'icons/icon-512.png')
png(192, MID, True).save(ROOT / 'icons/icon-192.png')
png(512, BIG, False).save(ROOT / 'icons/maskable-512.png')                     # Android beskär själv
png(180, MID, False).convert('RGB').save(ROOT / 'icons/apple-touch-icon.png')   # iPhone rundar själv hörnen
png(32, SMALL, True).save(ROOT / 'icons/favicon-32.png')
# Androids lilla symbol i statusraden: bara formen räknas, så vitt nät utan bakgrund (annars blir det en vit ruta).
png(96, dict(SMALL, R=236, sw=20), False, bg=None).save(ROOT / 'icons/notis-96.png')
# Reserv i roten: webbläsare som inte läser <link> hämtar ikonen härifrån.
png(180, MID, False).convert('RGB').save(ROOT / 'apple-touch-icon.png')
png(48, SMALL, True).save(ROOT / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
print('ikoner klara')
