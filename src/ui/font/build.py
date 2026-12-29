"""Draws "Lane Eight Block", the game's own display face (caps, figures, a little punctuation).

Original artwork: every glyph is a set of centre lines on a 470x700 grid, stroked at one weight with
45-degree chamfers, like the numerals on starting blocks. Figures are all the same width.
Run: python src/ui/font/build.py   (needs fonttools) -> writes src/ui/font.css (font embedded).
"""
import base64, io, math, pathlib
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

W, H, S = 470, 700, 132
h = S / 2
L, R, B, T, M = h, W - h, h, H - h, H / 2
c = 88


def unit(a, b):
    d = math.hypot(b[0] - a[0], b[1] - a[1])
    return ((b[0] - a[0]) / d, (b[1] - a[1]) / d)


def side(pts, closed, off):
    n, out = len(pts), []
    for i, p in enumerate(pts):
        prev = pts[i - 1] if closed or i else None
        nxt = pts[(i + 1) % n] if closed or i < n - 1 else None
        dirs = ([unit(prev, p)] if prev else []) + ([unit(p, nxt)] if nxt else [])
        nx = sum(-d[1] for d in dirs)
        ny = sum(d[0] for d in dirs)
        ln = math.hypot(nx, ny)
        nx, ny = nx / ln, ny / ln
        k = off / (nx * -dirs[0][1] + ny * dirs[0][0])
        out.append((p[0] + nx * k, p[1] + ny * k))
    return out


def area(p):
    return sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p))) / 2


def cw(p, want=True):
    return p if (area(p) < 0) == want else p[::-1]


def stroke(pts, closed=False):
    a, b = side(pts, closed, h), side(pts, closed, -h)
    if not closed:
        return [cw(a + b[::-1])]
    big, small = (a, b) if abs(area(a)) > abs(area(b)) else (b, a)
    return [cw(big), cw(small, False)]


def octagon(x0, x1, y0, y1, k):
    return stroke([(x0 + k, y0), (x1 - k, y0), (x1, y0 + k), (x1, y1 - k), (x1 - k, y1), (x0 + k, y1), (x0, y1 - k), (x0, y0 + k)], True)


def box(x0, y0, x1, y1):
    return [cw([(x0, y0), (x0, y1), (x1, y1), (x1, y0)])]


def turn(contours, w=W):
    return [[(w - x, H - y) for x, y in p] for p in contours]


bowl_top = [(R, T - c), (R - c, T), (L + c, T), (L, T - c)]
G = {}
six = stroke([(R, 500), *bowl_top, (L, B + c), (L + c, B), (R - c, B), (R, B + c), (R, M + 32 - c), (R - c, M + 32), (L, M + 32)])
G['0'] = (W, octagon(L, R, B, T, c))
G['1'] = (W, stroke([(262, 0), (262, T), (222, T), (92, T - 130)]) + box(70, 0, 440, S))
G['2'] = (W, stroke([(L, 490), (L, T - c), (L + c, T), (R - c, T), (R, T - c), (R, 425), (L, 180), (L, B), (W, B)]))
G['3'] = (W, stroke([(L, 510), (L, T - c), (L + c, T), (R - c, T), (R, T - c), (R, M + 72), (R - 66, M), (150, M)]) + stroke([(150, M), (R - 66, M), (R, M - 72), (R, B + c), (R - c, B), (L + c, B), (L, B + c), (L, 190)]))
G['4'] = (W, stroke([(300, T + 20), (L, 300), (L, 205), (W, 205)]) + box(264, 0, 264 + S, H))
G['5'] = (W, stroke([(W - 20, T), (L, T), (L, M + 45), (R - c, M + 45), (R, M + 45 - c), (R, B + c), (R - c, B), (L + c, B), (L, B + c), (L, 185)]))
G['6'] = (W, six)
G['7'] = (W, stroke([(0, T), (R, T), (R, T - 120), (205, 215), (205, 0)]))
G['8'] = (W, octagon(L, R, B, M + 10, 66) + octagon(L, R, M + 10, T, 66))
G['9'] = (W, turn(six))
G[':'] = (150, box(9, 130, 141, 262) + box(9, 420, 141, 552))
G['.'] = (150, box(9, 0, 141, 132))
G[','] = (150, box(9, 0, 141, 132) + [cw([(60, -110), (9, 0), (141, 0), (130, -110)])])
G['-'] = (330, box(20, M - h, 310, M + h))
G['+'] = (430, box(20, M - h, 410, M + h) + box(215 - h, 155, 215 + h, 545))
G['/'] = (400, stroke([(75, -20), (325, 720)]))
G['!'] = (170, box(19, 0, 151, 122) + box(19, 215, 151, 700))
G["'"] = (150, box(9, 460, 141, 700))
G['?'] = (W, stroke([(L, 500), (L, T - c), (L + c, T), (R - c, T), (R, T - c), (R, 430), (235, 330), (235, 200)]) + box(169, 0, 301, 122))
G['%'] = (W, stroke([(75, -10), (395, 710)]) + box(0, 520, 150, 700) + box(320, 0, 470, 180))
G[' '] = (190, [])
G['A'] = (W, stroke([(L, 0), (L, T - c), (L + c, T), (R - c, T), (R, T - c), (R, 0)]) + box(L, 190, R, 190 + S))
G['B'] = (W, octagon(L, R, B, M + 10, 66) + octagon(L, R - 15, M + 10, T, 66) + box(0, 0, S, H) + box(0, 0, 200, S) + box(0, H - S, 200, H))
C = [(R, 480), (R, T - c), (R - c, T), (L + c, T), (L, T - c), (L, B + c), (L + c, B), (R - c, B), (R, B + c), (R, 220)]
G['C'] = (W, stroke(C))
G['D'] = (W, stroke([(L, B), (R - c - 30, B), (R, B + c + 30), (R, T - c - 30), (R - c - 30, T), (L, T)], True))
G['E'] = (430, stroke([(430, T), (L, T), (L, B), (430, B)]) + box(L, M - h, 385, M + h))
G['F'] = (420, stroke([(420, T), (L, T), (L, 0)]) + box(L, M - h - 20, 370, M + h - 20))
G['G'] = (W, stroke(C[:-1] + [(R, 310), (250, 310)]))
G['H'] = (W, box(0, 0, S, H) + box(W - S, 0, W, H) + box(L, M - h, R, M + h))
G['I'] = (S, box(0, 0, S, H))
G['J'] = (440, stroke([(374, H), (374, B + c), (374 - c, B), (L + c, B), (L, B + c), (L, 220)]))
G['K'] = (490, box(0, 0, S, H) + stroke([(405, H + 10), (190, M), (405, -10)]) + box(L, M - h, 240, M + h))
G['K'] = (490, box(0, 0, S, H) + [cw(p) for p in ([(110, 270), (110, 430), (325, 700), (490, 700)], [(200, 385), (315, 455), (490, 0), (325, 0)])])
G['L'] = (410, stroke([(L, H), (L, B), (410, B)]))
G['M'] = (620, box(0, 0, S, H) + box(488, 0, 620, H) + [cw([(0, 700), (150, 700), (310, 400), (470, 700), (620, 700), (375, 190), (245, 190)])])
G['N'] = (500, box(0, 0, S, H) + box(368, 0, 500, H) + [cw([(0, 700), (150, 700), (500, 0), (350, 0)])])
G['O'] = G['0']
G['P'] = (W, octagon(L, R, 262, T, 80) + box(0, 0, S, H) + box(0, H - S, 200, H))
G['Q'] = (W, octagon(L, R, B, T, c) + stroke([(250, 220), (440, -40)]))
G['R'] = (480, octagon(L, R, 290, T, 80) + box(0, 0, S, H) + box(0, H - S, 200, H) + [cw([(180, 260), (325, 260), (480, 0), (330, 0)])])
G['S'] = (W, stroke([(R, 505), (R, T - c), (R - c, T), (L + c, T), (L, T - c), (L, M + 85), (L + 72, M + 5), (R - 72, M - 5), (R, M - 85), (R, B + c), (R - c, B), (L + c, B), (L, B + c), (L, 195)]))
G['T'] = (450, box(0, H - S, 450, H) + box(225 - h, 0, 225 + h, H))
G['U'] = (W, stroke([(L, H), (L, B + c), (L + c, B), (R - c, B), (R, B + c), (R, H)]))
G['V'] = (500, [cw([(0, 700), (142, 700), (250, 210), (358, 700), (500, 700), (330, 0), (170, 0)])])
G['W'] = (680, [cw(p) for p in ([(0, 700), (135, 700), (205, 0), (75, 0)], [(75, 0), (225, 0), (400, 640), (280, 640)], [(280, 640), (400, 640), (605, 0), (455, 0)], [(545, 700), (680, 700), (605, 0), (475, 0)])])
G['X'] = (490, [cw([(0, 700), (155, 700), (490, 0), (335, 0)]), cw([(335, 700), (490, 700), (155, 0), (0, 0)])])
G['Y'] = (490, [cw([(0, 700), (150, 700), (311, 340), (179, 340)]), cw([(340, 700), (490, 700), (311, 340), (179, 340)])] + box(245 - h, 0, 245 + h, 350))
G['Z'] = (450, stroke([(0, T), (380, T), (380, 560), (70, 140), (70, B), (450, B)]))

names = {ch: f'u{ord(ch):04x}' for ch in G}
glyphs, metrics = {'.notdef': TTGlyphPen(None).glyph()}, {'.notdef': (500, 0)}
for ch, (w, contours) in G.items():
    gap = 26 if ch in '.:,!' else 34
    pen = TTGlyphPen(None)
    for p in contours:
        q = [(round(x + gap), round(y)) for x, y in p]
        pen.moveTo(q[0])
        for pt in q[1:]:
            pen.lineTo(pt)
        pen.closePath()
    glyphs[names[ch]] = g = pen.glyph()
    g.recalcBounds(None)
    metrics[names[ch]] = (w + gap * 2, getattr(g, 'xMin', 0) or 0)
cmap = {ord(ch): n for ch, n in names.items()}
cmap.update({ord(ch.lower()): n for ch, n in names.items() if ch.isalpha()})
cmap[0x2019] = names["'"]
cmap[0x2212] = names['-']
fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(list(glyphs))
fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=800, descent=-150)
fb.setupNameTable({'familyName': 'Lane Eight Block', 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=800, sTypoDescender=-150, usWinAscent=800, usWinDescent=150)
fb.setupPost()
fb.font.flavor = 'woff'
buf = io.BytesIO()
fb.save(buf)
data = base64.b64encode(buf.getvalue()).decode()
out = pathlib.Path(__file__).parent.parent / 'font.css'
out.write_text('/* Generated by font/build.py: original typeface, embedded. */\n@font-face {\n  font-family: "Lane Eight Block";\n  font-display: block;\n  src: url(data:font/woff;base64,' + data + ') format("woff");\n}\n', newline='\n')
print(len(data), 'bytes')
