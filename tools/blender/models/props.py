"""Physics props kit: one GLB with named meshes + props.json. blender -b --factory-startup --python props.py -- <outdir>"""
import sys, os, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, 'lib'))
import numpy as np, bpy
import bl, pipeline
from geo import Geo, table, rotmat, nrm, smooth, catmull
from atlas import vnoise, vnoise2, fbm, hexc, sstep, hash1
from pat import L, gauss, fract, grain, streaks, weave
outdir = os.path.abspath(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else os.path.join(HERE, 'out')
TAU = np.pi * 2
WOOD, IRON, SACK, CLAY, HAY, SHIELD, ROPE = range(7)

def ringy(y, r, rz=None, n=24, ph=0.0, cx=0.0, cz=0.0):
    t = np.linspace(0, TAU, n, endpoint=False) + ph
    return np.stack([cx + r * np.cos(t), np.full(n, y), cz + (r if rz is None else rz) * np.sin(t)], 1)

# ------------------------------------------------------------------ geometry
def barrel(g, name, h, rb, re, nu, hoops, tagb, hw):
    rf = lambda y: re + (rb - re) * (1 - (2 * y / h) ** 2)
    ys = np.linspace(-h / 2, h / 2, 13)
    g.loft([ringy(y, rf(y), n=nu) for y in ys], region=WOOD, part=name, name=name + '_body', tag=tagb)
    for s in (1, -1):
        yy = s * (h / 2 - 0.022)
        prof = [(yy, 0.0), (yy, re * 0.55), (yy, re * 0.93), (s * (h / 2 - 0.006), re * 0.985), (s * h / 2, re)]
        g.lathe([0, 0, 0], [0, 1, 0], prof, nu=nu, region=WOOD, part=name, name=name + '_lid', tag=10 + tagb)
    for yc in hoops:
        rows = []
        for dy, e in ((-hw, 0.0), (-hw * 0.55, 0.011), (hw * 0.55, 0.011), (hw, 0.0)):
            y = yc + dy; rows.append(ringy(y, rf(y) + e, n=nu))
        g.loft(rows, region=IRON, part=name, name=name + '_hoop', tag=0)

def box_faces(g, name, center, half, region, tag, sub=1, bulge=0.0, nm=None):
    c = np.asarray(center, float); hf = np.asarray(half, float)
    for ax in range(3):
        for s in (-1, 1):
            a1, a2 = [i for i in range(3) if i != ax]
            u = np.linspace(-1, 1, sub + 1); v = np.linspace(-1, 1, sub + 1)
            U, V = np.meshgrid(u, v)
            P = np.zeros(U.shape + (3,))
            P[..., a1] = U * hf[a1]; P[..., a2] = V * hf[a2]
            P[..., ax] = s * hf[ax] + s * bulge * (1 - U ** 2) * (1 - V ** 2)
            hint = np.zeros(3); hint[ax] = s
            g.grid(P + c, wrap=False, region=region, part=name, name=nm or name, hint=hint, tag=tag)

def crate(g):
    n = 'crate'
    H = 0.4
    for ax in range(3):
        for s1 in (-1, 1):
            for s2 in (-1, 1):
                c = np.zeros(3); half = np.full(3, 0.04); half[ax] = H
                o = [i for i in range(3) if i != ax]
                c[o[0]] = s1 * (H - 0.04); c[o[1]] = s2 * (H - 0.04)
                g.superq(c, half, power=10, nlat=4, nlon=8, region=WOOD, part=n, name='crate_beam', tag=1)
    for ax in range(3):
        for s in (-1, 1):
            c = np.zeros(3); half = np.full(3, H - 0.07); half[ax] = 0.02; c[ax] = s * (H - 0.034)
            g.superq(c, half, power=12, nlat=4, nlon=8, region=WOOD, part=n, name='crate_panel', tag=11)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                g.superq([sx * 0.345, sy * 0.345, sz * 0.345], [0.058] * 3, power=5, nlat=3, nlon=6, region=IRON, part=n, name='crate_iron', tag=1)

def disc_grid(R, n, y_of_r):
    u = np.linspace(-1, 1, n)
    U, V = np.meshgrid(u, u)
    x = U * np.sqrt(np.maximum(1 - V ** 2 / 2, 0)) * R; z = V * np.sqrt(np.maximum(1 - U ** 2 / 2, 0)) * R
    r = np.hypot(x, z) / R
    return np.stack([x, y_of_r(r), z], -1)

def shield(g, name, variant):
    R = 0.445
    top = lambda r: 0.0275 + 0.007 * r ** 4 - 0.004 * (1 - r)
    bot = lambda r: -(0.0275 + 0.004 * r ** 4)
    g.grid(disc_grid(R, 15, top), wrap=False, region=SHIELD, part=name, name=name + '_face', hint=[0, 1, 0], tag=variant, dens=1.35)
    g.grid(disc_grid(R, 11, bot), wrap=False, region=WOOD, part=name, name=name + '_back', hint=[0, -1, 0], tag=4, dens=0.9)
    # iron rim band (rolled edge)
    rows = [ringy(0.0 + dy, R + e, n=48) for dy, e in ((-0.0335, 0.0), (-0.03, 0.007), (0.0, 0.0095), (0.03, 0.007), (0.0335, 0.0))]
    g.loft(rows, region=IRON, part=name, name=name + '_rim', tag=0, dens=1.0)
    # boss
    prof = [(0.0255, 0.092), (0.032, 0.093), (0.05, 0.082), (0.072, 0.06), (0.085, 0.038), (0.09, 0.015), (0.0915, 0.0)]
    g.lathe([0, 0, 0], [0, 1, 0], prof, nu=20, region=IRON, part=name, name=name + '_boss', tag=1, dens=1.2)

def sack(g):
    n = 'sack'
    rs = np.random.RandomState(4)
    prof = table([[-0.36, 0.0], [-0.35, 0.10], [-0.31, 0.205], [-0.22, 0.265], [-0.1, 0.285], [0.04, 0.272], [0.15, 0.215], [0.24, 0.135], [0.285, 0.085], [0.31, 0.07], [0.335, 0.088], [0.355, 0.092], [0.369, 0.06], [0.372, 0.02]])
    ys = np.concatenate([np.linspace(-0.36, 0.0, 8), np.linspace(0.04, 0.3, 8), [0.325, 0.345, 0.358, 0.369, 0.372]])
    rows = []
    th = np.linspace(0, TAU, 24, endpoint=False)
    for y in ys:
        r = prof(y)[0, 0]
        lump = 1 + 0.06 * np.sin(th * 3 + y * 9) + 0.035 * np.sin(th * 5 - y * 13) * smooth(-0.3, 0.1, y) * (1 - smooth(0.25, 0.31, y))
        slump = 1 - 0.0 * y
        rows.append(np.stack([r * lump * 1.04 * np.cos(th), np.full(24, y), r * lump * 0.86 * np.sin(th)], 1))
    rows.append(np.stack([0.0 * th, np.full(24, 0.372), 0.0 * th], 1))
    g.loft(rows, region=SACK, part=n, name='sack_body', tag=0)
    # rope tie round the neck
    rr = [ringy(y, 0.074 + e, rz=0.074 + e, n=20) for y, e in ((0.262, 0.0), (0.266, 0.008), (0.284, 0.008), (0.288, 0.0))]
    g.loft(rr, region=ROPE, part=n, name='sack_tie', tag=0, dens=1.3)
    g.tube([[0.07, 0.276, 0.05], [0.12, 0.22, 0.12], [0.13, 0.15, 0.15]], 0.007, nu=6, n=8, region=ROPE, part=n, name='sack_cord', tag=1)

def pot(g):
    n = 'pot'
    pts = [(-0.225, 0.0), (-0.225, 0.075), (-0.214, 0.1), (-0.185, 0.145), (-0.12, 0.2), (-0.03, 0.226), (0.06, 0.216), (0.14, 0.17), (0.19, 0.118), (0.208, 0.098), (0.216, 0.098), (0.226, 0.118), (0.234, 0.132), (0.226, 0.128), (0.215, 0.112), (0.19, 0.098), (0.14, 0.09), (0.14, 0.0)]
    # smooth the belly (first 12), keep rim crisp
    sm = catmull(np.array(pts[:10]), 18)
    prof = [tuple(p) for p in sm] + pts[10:]
    g.lathe([0, 0, 0], [0, 1, 0], prof, nu=22, region=CLAY, part=n, name='pot_body', tag=0, dens=1.1)
    for sx in (-1, 1):
        g.tube([[sx * 0.1, 0.205, 0.0], [sx * 0.185, 0.185, 0.0], [sx * 0.215, 0.12, 0.0], [sx * 0.2, 0.05, 0.0]], 0.013, nu=6, n=14, region=CLAY, part=n, name='pot_handle', tag=1)

def bucket(g):
    n = 'bucket'
    h = 0.34; ro_b, ro_t = 0.145, 0.175; hh = h / 2
    outer = [(-hh, ro_b - 0.012), (-hh, ro_b), (-hh * 0.5, ro_b + (ro_t - ro_b) * 0.25), (0, ro_b + (ro_t - ro_b) * 0.5), (hh * 0.5, ro_b + (ro_t - ro_b) * 0.75), (hh, ro_t)]
    prof = [(-hh + 0.018, 0.0), (-hh + 0.018, ro_b - 0.02)] + outer + [(hh, ro_t - 0.012), (hh - 0.01, ro_t - 0.014), (hh - 0.1, ro_t - 0.026), (-hh + 0.026, ro_b - 0.02), (-hh + 0.026, 0.0)]
    g.lathe([0, 0, 0], [0, 1, 0], prof, nu=20, region=WOOD, part=n, name='bucket_body', tag=3)
    for yc in (-0.08, 0.1):
        rows = []
        r0 = lambda y: ro_b + (ro_t - ro_b) * ((y + hh) / h)
        for dy, e in ((-0.014, 0.0), (-0.009, 0.007), (0.009, 0.007), (0.014, 0.0)):
            y = yc + dy; rows.append(ringy(y, r0(y) + e, n=20))
        g.loft(rows, region=IRON, part=n, name='bucket_band', tag=0)
    a = np.linspace(0, np.pi, 11)
    g.tube(np.stack([ro_t * 0.98 * np.cos(a), hh - 0.01 + 0.2 * np.sin(a), 0 * a], 1), 0.0055, nu=6, n=18, region=IRON, part=n, name='bucket_bail', tag=2)

def hay(g):
    n = 'hay'
    # x length 1.0, y height 0.5, z depth 0.55
    box_faces(g, n, [0, 0, 0], [0.5, 0.25, 0.275], HAY, 0, 4, bulge=0.018, nm='hay_body')
    for xc in (-0.2, 0.2):
        pts = [[xc, 0.262, 0.0], [xc, 0.262, 0.2], [xc, 0.25, 0.292], [xc, 0.1, 0.292], [xc, -0.24, 0.292], [xc, -0.262, 0.2], [xc, -0.262, -0.2], [xc, -0.24, -0.292], [xc, 0.1, -0.292], [xc, 0.25, -0.292], [xc, 0.262, -0.2], [xc, 0.262, 0.0]]
        g.tube(np.array(pts), [(0.011, 0.004)] * len(pts), nu=6, n=40, cap0=False, cap1=False, region=ROPE, part=n, name='hay_twine', tag=2)

def build():
    g = Geo()
    barrel(g, 'barrel', 1.0, 0.335, 0.285, 24, (-0.4, -0.17, 0.17, 0.4), 0, 0.027)
    crate(g)
    for i, nme in enumerate(('shield_a', 'shield_b', 'shield_c')): shield(g, nme, i)
    sack(g)
    barrel(g, 'keg', 0.5, 0.205, 0.168, 20, (-0.19, -0.09, 0.09, 0.19), 2, 0.016)
    pot(g)
    bucket(g)
    hay(g)
    return g

# ------------------------------------------------------------------ textures
def out(col, rough, metal, h):
    n = len(col); f = lambda a: np.full(n, a, np.float32) if np.isscalar(a) else np.asarray(a, np.float32)
    return dict(color=np.clip(col, 0, 1).astype(np.float32), rough=np.clip(f(rough), 0.05, 1), metal=np.clip(f(metal), 0, 1), height=f(h))
C = lambda h: hexc(h).astype(np.float32)

def wood(c):
    P = c['P']; n = len(P); tag = c['tag']; um, vm, W = c['um'], c['vm'], np.maximum(c['W'], 1e-3)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    base = np.select([tag % 10 == 0, tag % 10 == 1, tag % 10 == 2, tag % 10 == 3, tag % 10 == 4], [0, 1, 2, 3, 4])
    cols = np.array([hexc('#7a5230'), hexc('#a98456'), hexc('#4f3220'), hexc('#8a6238'), hexc('#6b4a2c')], np.float32)[base]
    # --- coordinates: along-the-grain u1 and across v1, board index
    rad = np.hypot(x, z)
    lid = tag >= 10 & (np.abs(y) > 0.0) if False else (tag >= 10) & (tag != 11)
    crate_ = (tag == 1) | (tag == 11)
    ax = np.argmax(np.abs(P), axis=1)
    u1 = np.where(ax == 1, x, np.where(ax == 0, z, x)); v1 = np.where(ax == 1, z, y)
    stave_n = np.where(tag % 10 == 2, 20, np.where(tag % 10 == 3, 14, 24))
    st = um / W * stave_n
    sid = np.floor(st); fs = st - sid
    bo = np.where(crate_, 0.16, 0.1)
    bid_c = np.floor((v1 + 0.4) / 0.16); fb_c = (v1 + 0.4) / 0.16 - bid_c
    # shield back planks and barrel lids: boards across x
    bid_l = np.floor((x + 0.45) / 0.1); fb_l = (x + 0.45) / 0.1 - bid_l
    is_lid = (tag == 10) | (tag == 12) | (tag == 4)
    bid = np.where(crate_, bid_c, np.where(is_lid, bid_l, sid)); fb = np.where(crate_, fb_c, np.where(is_lid, fb_l, fs))
    along = np.where(crate_, u1, np.where(is_lid, z, y))
    across = np.where(crate_, v1, np.where(is_lid, x, um))
    tone = hash1(bid * 3.7 + c['tag'] * 11, 5)
    g1 = streaks(across * 1.0 + bid * 0.37, along, 420, 9, 4, 3) if False else fbm(across * 260 + bid * 17.3, along * 14, None, 3, 7)
    ring = 0.5 + 0.5 * np.sin((across * 120 + bid * 5) + 6 * fbm(across * 40, along * 5, None, 2, 3))
    col = cols * (0.78 + 0.34 * tone)[:, None] * (0.86 + 0.28 * g1)[:, None] * (0.93 + 0.1 * ring)[:, None]
    gap = (fb < 0.035) | (fb > 0.965)
    col = np.where(gap[:, None], col * 0.35, col)
    h = (g1 - 0.5) * 0.0016 - 0.0022 * gap
    # crate: darker frame beams across the grain, nail heads
    if True:
        beam = (tag == 1)
        col = np.where(beam[:, None], cols * (0.7 + 0.3 * tone)[:, None] * (0.8 + 0.25 * fbm(across * 200, along * 10, None, 3, 9))[:, None], col)
        nail = crate_ & (tag == 11) & ((np.abs(np.abs(u1) - 0.33) < 0.007)) & (np.abs(fb - 0.5) < 0.045)
        col = np.where(nail[:, None], C('#2a2a30')[None], col); h = h + 0.0012 * nail
    # keg bung / barrel branding
    bung = (tag % 10 == 2) & (z > 0) & (np.hypot(x, y - 0.03) < 0.02)
    col = np.where(bung[:, None], C('#1f1409')[None], col); h = h - 0.002 * bung
    brand = (tag % 10 == 0) & (z > 0) & (np.abs(x) < 0.09) & (np.abs(y + 0.06) < 0.09) & (np.abs(np.hypot(x, y + 0.06) - 0.07) < 0.008)
    col = np.where(brand[:, None], C('#2c1a0c')[None], col)
    wear = fbm(x * 9, y * 9, z * 9, 3, 2)
    col = col * (0.85 + 0.3 * wear)[:, None]
    return out(col, 0.78 - 0.1 * ring, 0.0, h)

def iron(c):
    P = c['P']; n = len(P); tag = c['tag']; um = c['um']
    pit = fbm(P[:, 0] * 40, P[:, 1] * 40, P[:, 2] * 40, 4, 3)
    rust = np.clip((fbm(P[:, 0] * 11, P[:, 1] * 11, P[:, 2] * 11, 3, 9) - 0.45) * 3, 0, 1)
    col = L(C('#2e323c'), C('#4a505e'), pit)
    col = L(col, C('#7a4a2a'), rust * 0.5)
    h = (pit - 0.5) * 0.0012
    # rivets along hoops/bands/rims
    W = np.maximum(c['W'], 1e-3)
    nr = np.maximum(np.round(W / 0.07), 3)
    fx = fract(um / W * nr) - 0.5; fy = c['vm'] / np.maximum(c['H'], 1e-3) - 0.5
    riv = (tag == 0) & ((fx / 0.07) ** 2 + (fy / 0.25) ** 2 < 1) & (c['H'] < 0.08)
    col = np.where(riv[:, None], C('#6a707e')[None], col); h = h + 0.0014 * riv
    boss = tag == 1
    col = np.where(boss[:, None], L(C('#5a6272'), C('#8590a6'), pit), col)
    return out(col, 0.5 + 0.25 * pit, np.where(rust > 0.5, 0.5, 0.9), h)

def sack_(c):
    P = c['P']; n = len(P); um, vm = c['um'], c['vm']
    wv = weave(um, vm, 0.0052); wv2 = weave(um * 0.5 + 0.1, vm * 0.5, 0.0052)
    patch = fbm(P[:, 0] * 8, P[:, 1] * 8, P[:, 2] * 8, 3, 6)
    col = L(C('#b69a68'), C('#cdb685'), patch) * (0.84 + 0.24 * wv)[:, None]
    folds = vnoise2(um * 18, vm * 6, 3)
    col = col * (0.84 + 0.3 * folds)[:, None]
    # stamped mark + stitched seam
    mark = (P[:, 2] > 0) & (np.hypot(P[:, 0] * 1.0, (P[:, 1] + 0.02) * 1.0) < 0.1) & (np.abs(np.hypot(P[:, 0], P[:, 1] + 0.02) - 0.08) < 0.009)
    mark2 = (P[:, 2] > 0) & (np.abs(P[:, 0]) < 0.012) & (np.abs(P[:, 1] + 0.02) < 0.07)
    col = np.where((mark | mark2)[:, None], C('#6a2a22')[None] * (0.8 + 0.3 * patch)[:, None], col)
    seam = (np.abs(P[:, 0] + 0.0) < 0.004) & (P[:, 2] < 0) & (fract(P[:, 1] / 0.014) < 0.6)
    col = np.where(seam[:, None], C('#4a3a24')[None], col)
    return out(col, 0.95, 0.0, wv * 0.0009 + (folds - 0.5) * 0.004)

def clay(c):
    P = c['P']; n = len(P); y = P[:, 1]; x, z = P[:, 0], P[:, 2]
    th = np.arctan2(z, x)
    mott = fbm(x * 12, y * 12, z * 12, 4, 3)
    col = L(C('#8a4c30'), C('#b0693f'), mott)
    # painted bands: cream + dark meander at the shoulder, thin lines on the belly
    band1 = (y > 0.075) & (y < 0.135); band2 = (np.abs(y + 0.09) < 0.012) | (np.abs(y + 0.12) < 0.006) | (np.abs(y - 0.16) < 0.006)
    zig = np.abs(fract(th / TAU * 14) - 0.5) * 2
    tri = band1 & (zig * 0.06 + 0.075 > (y - 0.0))
    col = np.where(band1[:, None], C('#d5b98a')[None] * (0.9 + 0.2 * mott)[:, None], col)
    col = np.where((band1 & (np.abs(y - (0.105 + 0.022 * (zig - 0.5) * 2)) < 0.006))[:, None], C('#2a1a12')[None], col)
    col = np.where(band2[:, None], C('#2a1a12')[None], col)
    handle = c['tag'] == 1
    col = np.where(handle[:, None], col * 0.95, col)
    return out(col, 0.72 - 0.15 * mott, 0.0, (mott - 0.5) * 0.002 + 0.0006 * band1)

def hay_(c):
    P = c['P']; n = len(P)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.argmax(np.abs(P / np.array([0.5, 0.25, 0.275])), axis=1)
    # long faces: straws run along x; end faces: straw ends seen as speckle
    u = np.where(ax == 0, z, x); w = np.where(ax == 0, y, np.where(ax == 1, z, y))
    s1 = fbm(w * 520, u * 9, None, 3, 4); s2 = fbm(w * 230 + 3, u * 16, None, 3, 8)
    s3 = fbm(w * 900, u * 30, None, 2, 12)
    dots = fbm(z * 380, y * 380, None, 2, 2)
    strand = np.where(ax == 0, dots, 0.5 * s1 + 0.3 * s2 + 0.2 * s3)
    col = L(C('#8a6a26'), C('#e0c070'), np.clip((strand - 0.25) * 1.9, 0, 1)) * (0.85 + 0.3 * fbm(x * 6, y * 6, z * 6, 3, 3))[:, None]
    gold = (s2 > 0.6)
    col = L(col, C('#f0d88c'), gold * 0.35)
    return out(col, 0.92, 0.0, (strand - 0.5) * 0.006)

def rope(c):
    P = c['P']; n = len(P)
    W = np.maximum(c['W'], 1e-3)
    ph = c['um'] / W * 3 - c['vm'] / 0.012
    b = np.abs(np.sin(np.pi * ph))
    col = L(C('#5e4828'), C('#9a8050'), b ** 0.7) * (0.9 + 0.2 * fbm(P[:, 0] * 120, P[:, 1] * 120, P[:, 2] * 120, 2, 3))[:, None]
    return out(col, 0.9, 0.0, b * 0.0016)

def shield_(c):
    P = c['P']; n = len(P); v = c['tag']
    x, z = P[:, 0], P[:, 2]
    r = np.hypot(x, z) / 0.445; th = np.arctan2(z, x)
    nse = fbm(x * 12, z * 12, None, 4, 5); grain_ = fbm(x * 260, z * 14, None, 3, 7)
    wood = L(C('#8a6238'), C('#a87a46'), grain_) * (0.9 + 0.2 * nse)[:, None]
    T = lambda m, a, b: np.where(m[:, None], a[None], b)
    # --- A: red and white wedges, dark border, gold ring
    seg = fract(th / TAU * 8 + 0.5) < 0.5
    cA = T(seg, C('#9c2f26'), np.tile(C('#d9ccaa'), (n, 1)))
    cA = T(r > 0.9, C('#2a1f1a'), cA); cA = T(np.abs(r - 0.72) < 0.018, C('#d6a940'), cA); cA = T(r < 0.25, C('#2a1f1a'), cA)
    # --- B: blue field, white rim, gold knotwork cross and ring
    cB = np.tile(C('#254c8f'), (n, 1))
    arm = ((np.abs(x) < 0.04) | (np.abs(z) < 0.04)) & (r < 0.86)
    ring_ = np.abs(r - 0.55) < 0.035
    cB = T(arm, C('#d6a940'), cB)
    cB = np.where(ring_[:, None], C('#d6a940')[None] * (0.8 + 0.2 * np.sin(th * 18))[:, None], cB)
    cB = T(ring_ & (np.sin(th * 8) > 0) & arm, C('#254c8f'), cB)
    cB = T(r > 0.9, C('#e2dccb'), cB); cB = T(np.abs(r - 0.86) < 0.012, C('#d6a940'), cB)
    # --- C: yellow and black quarters with a rim of dots
    q = (x > 0) ^ (z > 0)
    cC = T(q, C('#d8ae3a'), np.tile(C('#1c1c22'), (n, 1)))
    dots = (r > 0.86) & (r < 0.97) & (np.abs(fract(th / TAU * 24) - 0.5) < 0.18) & (np.abs(r - 0.915) < 0.035)
    cC = T(r > 0.84, C('#1c1c22'), cC); cC = T(dots, C('#d9ccaa'), cC)
    cC = np.where((r < 0.28)[:, None], np.where(q[:, None], C('#1c1c22')[None], C('#d8ae3a')[None]), cC)
    col = np.where((v == 0)[:, None], cA, np.where((v == 1)[:, None], cB, cC))
    chip = ((nse > 0.66) & (r > 0.55)) | ((grain_ > 0.9) & (r > 0.4)) | (r > 0.97)
    col = np.where(chip[:, None], wood * 0.9, col)
    col = col * (0.88 + 0.24 * nse)[:, None]
    return out(col, 0.62 + 0.2 * chip, 0.0, (grain_ - 0.5) * 0.0012 + 0.0008 * (~chip))

def evaluate(r, c):
    return {WOOD: wood, IRON: iron, SACK: sack_, CLAY: clay, HAY: hay_, SHIELD: shield_, ROPE: rope}[r](c)

# ------------------------------------------------------------------ build + export
bl.reset()
g = build()
NAMES = ['barrel', 'crate', 'shield_a', 'shield_b', 'shield_c', 'sack', 'keg', 'pot', 'bucket', 'hay']
objs = {}
def factory(at):
    for i, nm in enumerate(NAMES):
        ob = bl.make_object(nm, g, at, chunk_filter=lambda k, nm=nm: g.chunks[k].part == nm)
        ob.location = (i * 2.2, 0, 0)
        objs[nm] = ob
    return list(objs.values())
at, paths = pipeline.textures(g, evaluate, 1024, outdir, 'props', obj_factory=factory, ao_dist=0.25, ao_samples=48, margin=4, normal_strength=1.0)
mat = bl.pbr_material('props', bl.load_img(paths['basecolor'], 'props_basecolor', True), bl.load_img(paths['normal'], 'props_normal', False), bl.load_img(paths['orm'], 'props_orm', False))
tri = {}
for nm, ob in objs.items():
    ob.data.materials.clear(); ob.data.materials.append(mat)
    ob.location = (0, 0, 0)
    tri[nm] = len(ob.data.polygons)
print('TRIANGLES', tri, sum(tri.values()))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(outdir, 'props.blend'))
bl.export_glb(os.path.join(outdir, 'props_raw.glb'), list(objs.values()))
# physics metadata (origins are centres of mass; shapes in metres, mass in kg)
pot_pts = []
for yy, rr in ((-0.225, 0.08), (-0.185, 0.145), (-0.12, 0.2), (-0.03, 0.226), (0.06, 0.216), (0.14, 0.17), (0.2, 0.105), (0.232, 0.13)):
    for a in np.linspace(0, TAU, 8, endpoint=False): pot_pts += [round(rr * np.cos(a), 4), yy, round(rr * np.sin(a), 4)]
META = [
    dict(name='barrel', mesh='barrel', collider=dict(shape='cylinder', radius=0.335, halfHeight=0.5), mass=38, restHeight=0.5),
    dict(name='crate', mesh='crate', collider=dict(shape='box', halfExtents=[0.4, 0.4, 0.4]), mass=28, restHeight=0.4),
    dict(name='shield_a', mesh='shield_a', collider=dict(shape='cylinder', radius=0.45, halfHeight=0.035), mass=6, restHeight=0.035),
    dict(name='shield_b', mesh='shield_b', collider=dict(shape='cylinder', radius=0.45, halfHeight=0.035), mass=6, restHeight=0.035),
    dict(name='shield_c', mesh='shield_c', collider=dict(shape='cylinder', radius=0.45, halfHeight=0.035), mass=6, restHeight=0.035),
    dict(name='sack', mesh='sack', collider=dict(shape='cylinder', radius=0.27, halfHeight=0.36), mass=24, restHeight=0.36),
    dict(name='keg', mesh='keg', collider=dict(shape='cylinder', radius=0.205, halfHeight=0.25), mass=14, restHeight=0.25),
    dict(name='pot', mesh='pot', collider=dict(shape='hull', points=pot_pts), mass=8, restHeight=0.225),
    dict(name='bucket', mesh='bucket', collider=dict(shape='cylinder', radius=0.16, halfHeight=0.17), mass=3.5, restHeight=0.17),
    dict(name='hay', mesh='hay', collider=dict(shape='box', halfExtents=[0.5, 0.25, 0.275]), mass=22, restHeight=0.25),
]
for m in META: m['file'] = 'props.glb'
json.dump(META, open(os.path.join(outdir, 'props.json'), 'w'), indent=1)
print('EXPORTED')
