"""Procedural texture definitions for Thor (palette from the game). evaluate(region, ctx) -> colour/rough/metal/height."""
import numpy as np
from atlas import vnoise, vnoise2, fbm, hash1, hexc, sstep
from pat import *
from thor_geo import R

PAL = dict(skin='#c58c6c', tunic='#173068', iron='#2b3552', ironL='#3a4766', steel='#6b7a99', gold='#d6a940', goldD='#a47a2a', leather='#4a2d1a', leatherL='#6c4528',
           leatherD='#2f1b10', fur='#6d717b', furD='#4a4d57', furL='#8f939c', hair='#94501f', hairL='#c7843a', hairD='#6e3512', beard='#8a4519', beardL='#b5692a',
           trouser='#38354a', wrap='#6a573a', boot='#3a2315', bootL='#5a3a20')
H = {k: hexc(v).astype(np.float32) for k, v in PAL.items()}

def out(color, rough, metal, height):
    n = len(color)
    f = lambda a: (np.full(n, a, np.float32) if np.isscalar(a) else np.asarray(a, np.float32))
    return dict(color=np.clip(color, 0, 1).astype(np.float32), rough=np.clip(f(rough), 0.04, 1), metal=np.clip(f(metal), 0, 1), height=f(height))

def edge_dist(c):
    vm, Hh = c['vm'], c['H']
    return np.minimum(vm, Hh - vm)

def evaluate(r, c):
    return {R['SKIN']: skin, R['HAIR']: hair, R['BEARD']: beard, R['WOOL']: wool, R['SCALE']: scale, R['IRON']: iron, R['GOLD']: gold,
            R['LEATHER']: leather, R['FUR']: fur, R['TROUSER']: trouser, R['WRAP']: wrap, R['BOOT']: boot, R['BRAID']: braid}[r](c)

# ------------------------------------------------------------------ skin
def skin(c):
    P = c['P']; n = len(P); x, y, z = P[:, 0], P[:, 1], P[:, 2]
    tag = c['tag']
    base = np.tile(H['skin'], (n, 1))
    lo = fbm(x * 18, y * 18, z * 18, 3, 3)
    col = base * (0.93 + 0.14 * lo)[:, None]
    # warm cheeks, nose, ears; cooler forehead
    ax = np.abs(x)
    face = (y > 1.74) & (z < 0.0)
    warm = gauss(ax, 0.07, 0.03) * gauss(y, 1.845, 0.03) + gauss(ax, 0, 0.018) * gauss(y, 1.835, 0.022) * (z < -0.1) + (tag == 3) * 0.7
    col = L(col, col * np.array([1.08, 0.86, 0.84]), np.clip(warm * 0.9, 0, 1))
    # eye sockets and brow shadow
    for sx in (-1, 1):
        dx = x - sx * 0.042; dy = y - 1.887
        sock = gauss(dx, 0, 0.026) * gauss(dy, 0, 0.016) * (z < -0.07)
        col = col * (1 - 0.14 * sock)[:, None]
    h = (vnoise(x * 700, y * 700, z * 700, 2) - 0.5) * 0.0004
    # eyes
    side = (z < -0.085) & (y > 1.86) & (y < 1.915)
    for sx in (-1, 1):
        dx = (x - sx * 0.0425) * sx * -1 * -1; dy = y - 1.8875
        dxx = np.abs(x - sx * 0.0425)
        lid_h = 0.0082 * np.clip(1 - (dxx / 0.0145) ** 2, 0, 1) ** 0.7
        eye = side & (dxx < 0.0145) & (np.abs(dy) < lid_h)
        # inner corner is towards the nose (x -> 0)
        ir = np.sqrt(dxx ** 2 + (dy * 1.0) ** 2)
        ir = np.sqrt((x - sx * 0.0425) ** 2 + dy ** 2)
        iris = ir < 0.0068
        scl = np.array([0.86, 0.83, 0.77], np.float32)
        ecol = np.tile(scl, (n, 1)) * (0.8 + 0.2 * (1 - np.abs(dy) / 0.0085))[:, None]
        ic = L(hexc('#7d9db5'), hexc('#46657f'), np.clip(ir / 0.0068, 0, 1) ** 1.4)
        ic = L(ic, hexc('#1c2c3f'), sstep(0.8, 1.0, ir / 0.0068))
        ecol = np.where(iris[:, None], ic, ecol)
        ecol = np.where((ir < 0.0029)[:, None], hexc('#07090d')[None], ecol)
        col = np.where(eye[:, None], ecol, col)
        # eyelid line
        lid = side & (dxx < 0.0155) & (np.abs(np.abs(dy) - lid_h) < 0.0012) & (dy > -0.001)
        col = np.where(lid[:, None], hexc('#3a2018')[None], col)
        # brow
        by = 1.905 + 0.012 * (1 - np.clip(dxx / 0.04, 0, 1)) * 0 + 0.0 
        bx = dxx - 0.012
        brow = (z < -0.07) & (bx > 0) & (bx < 0.06) & (np.abs(y - (1.9035 + 0.0085 * (bx / 0.06))) < 0.0048 * (1 - 0.45 * bx / 0.06))
        bn = streaks(c['um'], c['vm'], 900, 900, 5, 2)
        col = np.where(brow[:, None], L(hexc('#7a3d18'), hexc('#4d230d'), bn)[:], col)
    # fist: finger creases + knuckles
    fist = (tag == 1) & (y < 1.0)
    for yk in (0.755, 0.781, 0.807):
        cr = fist * gauss(y, yk, 0.0021)
        col = col * (1 - 0.35 * cr)[:, None]; h = h - 0.0009 * cr
    col = col * (1 - 0.08 * (fist * gauss(y, 0.83, 0.01)))[:, None]
    return out(col, 0.55 + 0.12 * lo, 0.0, h)

# ------------------------------------------------------------------ hair / beard / braid
def strands(c, fu, fv, seed, wave=0.0):
    um = c['um'] + wave * np.sin(c['vm'] * 70 + c['cid'])
    return streaks(um, c['vm'], fu, fv, seed, 3)

def hair(c):
    n = len(c['um']); tag = c['tag']
    s = strands(c, 380, 38, 3, 0.002)
    lock = vnoise2(c['um'] * 55 + c['cid'] * 7.1, c['vm'] * 9, 6)
    col = L(H['hairD'], H['hair'], np.clip(s * 1.3 - 0.1, 0, 1))
    col = L(col, H['hairL'], np.clip((s - 0.55) * 2.5, 0, 1) * (0.4 + 0.6 * lock))
    root = (1 - sstep(0.0, 0.5, c['pa'])) * (tag == 0) * 0.0
    col = col * (0.82 + 0.3 * lock)[:, None]
    # tapered tips darken
    tip = sstep(0.7, 1.0, c['pa']) * (tag == 1)
    col = col * (1 - 0.18 * tip)[:, None]
    return out(col, 0.48 + 0.12 * s, 0.0, (s - 0.5) * 0.0018 + (lock - 0.5) * 0.002)

def beard(c):
    n = len(c['um'])
    s = strands(c, 300, 30, 9, 0.004)
    lock = vnoise2(c['um'] * 38, c['vm'] * 7, 12)
    col = L(H['beard'] * 0.82, H['beard'], np.clip(s * 1.4 - 0.1, 0, 1))
    col = L(col, H['beardL'], np.clip((s - 0.52) * 2.4, 0, 1) * (0.35 + 0.65 * lock))
    col = col * (0.84 + 0.28 * lock)[:, None]
    return out(col, 0.55 + 0.1 * s, 0.0, (s - 0.5) * 0.0022 + (lock - 0.5) * 0.003)

def braid(c):
    n = len(c['um'])
    W = np.maximum(c['W'], 1e-3)
    k = 3
    ph = c['um'] / W * k - c['vm'] / 0.026
    bump = np.abs(np.sin(np.pi * ph))
    prof = np.clip(bump, 0, 1) ** 0.6
    s = strands(c, 420, 40, 15, 0.0)
    tag = c['tag']
    basec = np.where((tag == 2)[:, None], H['beardL'][None], H['hairL'][None])
    col = L(basec * 0.55, basec, prof) * (0.85 + 0.3 * s)[:, None]
    col = L(col, H['hairD'] if True else col, 0.0 * s)
    return out(col, 0.5, 0.0, prof * 0.0032 + (s - 0.5) * 0.0008)

# ------------------------------------------------------------------ cloth
def wool(c):
    n = len(c['um']); tag = c['tag']; um, vm = c['um'], c['vm']
    wv = weave(um, vm, 0.0042)
    tw = twill(um * 0.8, vm, 0.011)
    folds = vnoise2(um * 26 + c['cid'] * 3, vm * 4.5, 21)
    mott = fbm(c['P'][:, 0] * 9, c['P'][:, 1] * 9, c['P'][:, 2] * 9, 3, 4)
    col = np.tile(H['tunic'], (n, 1)) * (0.86 + 0.2 * mott)[:, None]
    col = col * (0.92 + 0.14 * wv)[:, None] * (0.95 + 0.08 * tw)[:, None]
    col = col * (0.88 + 0.2 * folds)[:, None]
    hgt = wv * 0.0006 + tw * 0.0005 + (folds - 0.5) * 0.004
    # hem / cuff trims
    if True:
        d = np.where(tag == 2, c['H'] - vm, vm)          # sleeves are built top to bottom, the tunic bottom to top
        trim = (tag != 0) & (d < 0.034)
        W = np.maximum(c['W'], 1e-3)
        cols = np.maximum(np.round(W / 0.024), 3)
        fx = fract(um / W * cols) - 0.5
        diamond = (np.abs(fx) + np.abs(d / 0.034 - 0.5) * 1.0) < 0.5
        tcol = np.where(diamond[:, None], hexc('#3c5aa8')[None], hexc('#1e3d85')[None])
        gl = (np.abs(d - 0.0045) < 0.0013) | (np.abs(d - 0.0295) < 0.0013)
        tcol = np.where(gl[:, None], H['gold'][None] * 0.95, tcol)
        col = np.where(trim[:, None], tcol * (0.9 + 0.1 * wv)[:, None], col)
        hgt = hgt + trim * (0.0012 + 0.0006 * diamond)
    return out(col, 0.92, 0.0, hgt)

def trouser(c):
    n = len(c['um']); um, vm = c['um'], c['vm']
    wv = weave(um, vm, 0.0045); tw = twill(um, vm, 0.012)
    folds = vnoise2(um * 30 + c['cid'] * 3, vm * 6, 31)
    mott = fbm(c['P'][:, 0] * 8, c['P'][:, 1] * 8, c['P'][:, 2] * 8, 3, 6)
    col = np.tile(H['trouser'], (n, 1)) * (0.85 + 0.22 * mott)[:, None] * (0.92 + 0.12 * wv)[:, None] * (0.86 + 0.24 * folds)[:, None]
    return out(col, 0.93, 0.0, wv * 0.0006 + tw * 0.0004 + (folds - 0.5) * 0.004)

def wrap(c):
    n = len(c['um']); um, vm = c['um'], c['vm']
    W = np.maximum(c['W'], 1e-3)
    ph = vm / 0.030 + np.round(0.6 * W / 0.030) * um / W
    f = fract(ph); band = np.floor(ph)
    wv = weave(um, vm, 0.0035)
    bh = hash1(band, 4)
    col = np.tile(H['wrap'], (n, 1)) * (0.82 + 0.3 * bh)[:, None]
    col = col * (0.8 + 0.25 * f ** 0.6)[:, None] * (0.9 + 0.12 * wv)[:, None]
    col = col * (1 - 0.5 * np.exp(-f / 0.07))[:, None]
    mud = fbm(c['P'][:, 0] * 12, c['P'][:, 1] * 12, c['P'][:, 2] * 12, 3, 8)
    col = col * (0.9 + 0.2 * mud)[:, None]
    hgt = 0.0042 * f ** 0.7 * (1 - np.exp(-f / 0.04)) + wv * 0.0005
    return out(col, 0.95, 0.0, hgt)

# ------------------------------------------------------------------ leather / boots
def stitch_line(c, y_edge, dist):
    return stitches(c['um'], c['vm'], dist, 0.0085, 0.0014, 0.0055)

def leather(c):
    n = len(c['um']); tag = c['tag']; um, vm, P = c['um'], c['vm'], c['P']
    gr = grain(P, 1.0, 7)
    wear = fbm(P[:, 0] * 14, P[:, 1] * 14, P[:, 2] * 14, 3, 5)
    base = np.where((tag == 3)[:, None], H['leatherL'][None], H['leather'][None])
    col = base * (0.8 + 0.3 * wear)[:, None] * (0.9 + 0.15 * gr)[:, None]
    hgt = (gr - 0.5) * 0.0008
    ed = edge_dist(c)
    if True:
        # worn lighter edges
        col = L(col, H['leatherL'] * 1.0, np.clip((1 - ed / 0.01), 0, 1) * 0.5)
        st1 = stitches(um, vm, 0.0085, 0.0085, 0.0013, 0.0052); st2 = stitches(um, c['H'] - vm * 0 - 0.0085 - 0 * vm + 0 * um, 0.0, 0.0085, 0, 0) * 0
        top = (np.abs(c['H'] - vm - 0.0085) < 0.0013) & (fract(um / 0.0085 + 0.3) < 0.62)
        bot = (np.abs(vm - 0.0085) < 0.0013) & (fract(um / 0.0085) < 0.62)
        st = (top | bot) & (tag != 2)
        col = np.where(st[:, None], hexc('#b79a68')[None], col); hgt = hgt + st * 0.0006
        # belt (tag 1) tooled diamonds along the centre line
        mid = (tag == 1) & (np.abs(vm - c['H'] / 2) < 0.014)
        fu = fract(um / 0.026) - 0.5; fv = (vm - c['H'] / 2) / 0.014
        dia = (np.abs(fu) * 2 + np.abs(fv)) < 1.0
        col = np.where((mid & dia)[:, None], col * 0.7, col); hgt = hgt - 0.0010 * (mid & dia)
        col = np.where((mid & ~dia)[:, None], col * 1.05, col)
    return out(col, 0.5 + 0.2 * wear - 0.1 * np.clip(1 - ed / 0.01, 0, 1), 0.0, hgt)

def boot(c):
    n = len(c['um']); tag = c['tag']; um, vm, P = c['um'], c['vm'], c['P']
    y = P[:, 1]
    gr = grain(P, 1.1, 9)
    creas = vnoise2(P[:, 1] * 160, np.arctan2(P[:, 0] - np.sign(P[:, 0]) * 0.13, P[:, 2]) * 6, 14)
    wear = fbm(P[:, 0] * 14, P[:, 1] * 14, P[:, 2] * 14, 3, 11)
    col = np.tile(H['boot'], (n, 1)) * (0.8 + 0.34 * wear)[:, None] * (0.9 + 0.14 * gr)[:, None]
    toe = sstep(-0.19, -0.27, P[:, 2]) * sstep(0.1, 0.03, y)
    col = L(col, H['bootL'], np.clip(toe * (0.4 + 0.5 * wear), 0, 1) * 0.8)
    cuff = (tag == 4)
    col = np.where(cuff[:, None], H['bootL'][None] * (0.8 + 0.3 * wear)[:, None], col)
    sole = (y < 0.031) & (tag == 0)
    col = np.where(sole[:, None], hexc('#1c110a')[None] * (0.8 + 0.4 * gr)[:, None], col)
    hgt = (gr - 0.5) * 0.0009 + ((creas - 0.5) * 0.0025) * gauss(y, 0.15, 0.06) - 0.0008 * sole
    st = (np.abs(y - 0.0375) < 0.0012) & (fract(um / 0.0075) < 0.6) & (tag == 0)
    col = np.where(st[:, None], hexc('#c0a273')[None], col); hgt = hgt + 0.0006 * st
    return out(col, np.where(sole, 0.85, 0.5 + 0.2 * wear), 0.0, hgt)

# ------------------------------------------------------------------ metals
def scale(c):
    n = len(c['um']); um, vm, P = c['um'], c['vm'], c['P']
    h, shadow, rim, rid = scales(um, vm, c['W'], 0.037, 0.034, 0.6, 2)
    dent = vnoise(P[:, 0] * 160, P[:, 1] * 160, P[:, 2] * 160, 4) - 0.5
    pit = fbm(P[:, 0] * 40, P[:, 1] * 40, P[:, 2] * 40, 3, 6)
    base = L(H['iron'], H['ironL'], np.clip(rid * 0.9 + 0.1 * pit, 0, 1))
    base = base * (0.88 + 0.25 * h)[:, None]
    col = L(base, H['steel'], np.clip(rim * 0.55 + (dent > 0.3) * 0.12, 0, 1))
    col = col * (1 - 0.65 * shadow)[:, None]
    # blue-black quench tint on some scales
    col = L(col, col * np.array([0.8, 0.9, 1.15]), (rid > 0.7) * 0.7)
    hgt = h * 0.0034 + dent * 0.0005
    return out(col, 0.34 + 0.22 * pit + 0.2 * shadow - 0.1 * rim, 0.82 + 0.1 * (1 - shadow), hgt)

def iron(c):
    n = len(c['um']); P = c['P']; um, vm = c['um'], c['vm']; tag = c['tag']
    dent = vnoise(P[:, 0] * 150, P[:, 1] * 150, P[:, 2] * 150, 7) - 0.5
    pit = fbm(P[:, 0] * 35, P[:, 1] * 35, P[:, 2] * 35, 3, 9)
    lam = fract(P[:, 1] * 17.0)
    ledge = (1 - lam) ** 2                                   # the raised lip of each lame (see geometry)
    col = L(H['iron'] * 1.15, H['ironL'], pit)
    col = L(col, H['steel'], np.clip(sstep(0.82, 1.0, lam) * 0.7 + (dent > 0.28) * 0.2, 0, 1) * (tag == 0))
    W = np.maximum(c['W'], 1e-3)
    nriv = np.maximum(np.round(W / 0.034), 4)
    fx = fract(um / W * nriv) - 0.5
    fy = lam - 0.5
    riv = ((fx / 0.07) ** 2 + (fy / 0.1) ** 2 < 1) & (tag == 0) & (P[:, 1] > 0.88) & (P[:, 1] < 1.17)
    col = np.where(riv[:, None], H['steel'][None] * 1.15, col)
    gaps = sstep(0.0, 0.1, lam)
    col = col * (0.75 + 0.25 * gaps)[:, None]
    hgt = dent * 0.0007 + ledge * 0.001 + riv * 0.0012
    return out(col, 0.34 + 0.25 * pit, 0.9, hgt)

def gold(c):
    n = len(c['um']); P = c['P']; um, vm = c['um'], c['vm']; tag = c['tag']
    W = np.maximum(c['W'], 1e-3); Hh = np.maximum(c['H'], 1e-3)
    sc = fbm(P[:, 0] * 90, P[:, 1] * 90, P[:, 2] * 90, 3, 12)
    # twisted cable for rings and ties
    ph = um / W * np.maximum(np.round(W / 0.012), 3) + vm / 0.0075
    cab = np.abs(np.sin(np.pi * ph))
    hk = cab ** 0.7
    # interlace knot for plates
    X = um / W; Y = vm / Hh
    border = np.minimum(np.minimum(X, 1 - X), np.minimum(Y, 1 - Y))
    s1 = 0.5 + 0.2 * np.sin(2 * np.pi * (X * 1.5 + 0.0)); s2 = 0.5 - 0.2 * np.sin(2 * np.pi * (X * 1.5 + 0.0))
    r1 = np.exp(-((Y - s1) / 0.07) ** 2); r2 = np.exp(-((Y - s2) / 0.07) ** 2)
    over = np.sin(2 * np.pi * X * 1.5 * 2 + 0.5) > 0
    kn = np.where(over, np.maximum(r2 * 0.6, r1), np.maximum(r1 * 0.6, r2))
    frame = sstep(0.16, 0.09, border) * sstep(0.03, 0.06, border)
    plate = np.clip(kn * (border > 0.18) + frame, 0, 1)
    knot = tag == 1
    hh = np.where(knot, plate, hk)
    hh = np.where(tag == 2, 0.4 + 0.2 * sc, hh)
    col = L(H['goldD'] * 0.95, H['gold'], np.clip(0.35 + 0.65 * hh, 0, 1)) * (0.92 + 0.16 * sc)[:, None]
    return out(col, 0.26 + 0.15 * sc - 0.08 * hh, 1.0, hh * 0.0017 + (sc - 0.5) * 0.0004)

# ------------------------------------------------------------------ fur
def fur(c):
    n = len(c['um']); um, vm, P = c['um'], c['vm'], c['P']
    s = streaks(um + 0.004 * np.sin(vm * 40 + c['cid']), vm, 520, 70, 2, 3)
    clump = vnoise2(um * 70 + c['cid'] * 5, vm * 12, 17)
    clump2 = vnoise2(um * 22, vm * 5 + c['cid'], 19)
    col = L(H['furD'], H['fur'], np.clip(s * 1.5 - 0.25, 0, 1))
    col = L(col, H['furL'], np.clip((clump - 0.4) * 2.0, 0, 1) * 0.8 + np.clip((s - 0.65) * 2, 0, 1) * 0.25)
    d = vm / np.maximum(c['H'], 1e-3)
    col = col * (0.62 + 0.55 * sstep(0.0, 0.5, d) * (0.7 + 0.3 * clump2))[:, None]
    col = L(col, H['furL'] * 1.05, sstep(0.78, 1.0, d) * 0.45 * clump)
    col = col * 0.84
    return out(col, 0.93, 0.0, (s - 0.5) * 0.0028 + (clump - 0.5) * 0.004 + (clump2 - 0.5) * 0.004)
