"""Thor geometry (three.js coordinates). Returns a Geo whose chunks carry region/part/tag."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'lib'))
import numpy as np
from geo import Geo, table, catmull, nrm, smooth, rotmat, frame_from

R = dict(SKIN=0, HAIR=1, BEARD=2, WOOL=3, SCALE=4, IRON=5, GOLD=6, LEATHER=7, FUR=8, TROUSER=9, WRAP=10, BOOT=11, BRAID=12)
TAU = np.pi * 2

def sgnpow(x, e): return np.sign(x) * np.abs(x) ** e

def ring(cx, y, cz, rx, rz, n=44, p=2.0, phase=np.pi / 2):
    t = np.linspace(0, TAU, n, endpoint=False) + phase
    e = 2.0 / p
    return np.stack([cx + rx * sgnpow(np.sin(t), e), np.full(n, y), cz - rz * sgnpow(np.cos(t), e)], 1)

TORSO = table([[0.70, .262, .192], [0.76, .262, .192], [0.84, .252, .186], [0.92, .236, .173], [1.0, .222, .160], [1.08, .215, .158], [1.16, .235, .168],
               [1.26, .275, .182], [1.36, .310, .195], [1.45, .325, .190], [1.52, .300, .170], [1.575, .205, .135], [1.605, .105, .098], [1.625, .074, .078], [1.65, .068, .072]])

def torso_ring(y, e=0.0, n=48, p=2.3, cz=0.0):
    rx, rz = TORSO(y)[0]
    return ring(0, y, cz, rx + e, rz + e, n, p)

# ---------------------------------------------------------------- head surface
HT = table([[1.715, .030, -.058, .030], [1.74, .052, -.078, .052], [1.78, .078, -.100, .078], [1.82, .094, -.114, .098], [1.86, .102, -.119, .110],
            [1.90, .104, -.121, .118], [1.94, .100, -.114, .127], [1.98, .084, -.088, .122], [2.005, .056, -.055, .105], [2.022, .022, -.02, .06], [2.03, .004, -.004, .02]])

def head_base(th, y):
    """th (front = 0), y arrays same shape -> points (...,3), ring centre z and outward xz normal"""
    shp = np.shape(y); yf = np.ravel(y)
    rx, zf, zb = HT(yf).T
    rx = rx.reshape(shp); zf = zf.reshape(shp); zb = zb.reshape(shp)
    zc = (zf + zb) / 2; d = (zb - zf) / 2
    x = rx * np.sin(th); z = zc - d * np.cos(th)
    nx = np.sin(th) / np.maximum(rx, 1e-4); nz = -np.cos(th) / np.maximum(d, 1e-4)
    nn = np.sqrt(nx * nx + nz * nz) + 1e-9
    return np.stack([x, y, z], -1), np.stack([nx / nn, np.zeros_like(nx), nz / nn], -1)

FEAT = []  # (cx, cy, cz, sx, sy, sz, amp)  mirrored when cx != 0
def _f(c, s, a, mirror=True):
    FEAT.append((c, s, a))
    if mirror and c[0] != 0: FEAT.append(((-c[0], c[1], c[2]), s, a))
_f((0.040, 1.913, -0.108), (0.036, 0.011, 0.022), 0.011)      # brow ridge
_f((0.0, 1.905, -0.112), (0.020, 0.016, 0.02), 0.006)          # glabella
_f((0.042, 1.886, -0.100), (0.025, 0.015, 0.03), -0.0075)      # eye sockets
_f((0.0, 1.874, -0.116), (0.008, 0.016, 0.02), 0.009)          # nose bridge
_f((0.0, 1.858, -0.125), (0.0095, 0.016, 0.02), 0.019)
_f((0.0, 1.842, -0.132), (0.011, 0.012, 0.02), 0.026)
_f((0.0, 1.833, -0.140), (0.016, 0.011, 0.018), 0.018)         # tip
_f((0.016, 1.832, -0.126), (0.010, 0.009, 0.014), 0.010)       # nostril wings
_f((0.0, 1.820, -0.128), (0.016, 0.006, 0.02), -0.006)         # under the nose
_f((0.070, 1.855, -0.085), (0.030, 0.022, 0.04), 0.009)        # cheekbones
_f((0.062, 1.815, -0.09), (0.03, 0.02, 0.04), -0.006)          # hollows
_f((0.0, 1.806, -0.114), (0.026, 0.006, 0.02), 0.005)          # lips
_f((0.0, 1.935, -0.112), (0.05, 0.02, 0.03), -0.004)           # forehead
_f((0.098, 1.89, 0.03), (0.014, 0.05, 0.05), -0.006)           # temple under the ear

def head_pt(th, y):
    P, N = head_base(th, y)
    d = np.zeros(np.shape(y))
    for (c, s, a) in FEAT:
        q = ((P[..., 0] - c[0]) / s[0]) ** 2 + ((P[..., 1] - c[1]) / s[1]) ** 2 + ((P[..., 2] - c[2]) / s[2]) ** 2
        d += a * np.exp(-q)
    return P + N * d[..., None], N

def clustered(n, start=np.pi):
    th = start + np.linspace(0, TAU, n, endpoint=False)
    return th - 0.30 * np.sin(th)    # denser near th = 0 (front)

# ---------------------------------------------------------------- builders
def build():
    g = Geo()
    add_head(g); add_hair(g); add_beard(g); add_neck(g)
    add_torso(g); add_belt(g); add_arms(g); add_legs(g); add_mantle(g)
    return g

def add_head(g):
    n, nv = 46, 30
    th = clustered(n)
    ys = np.linspace(1.716, 2.03, nv)
    TH, Y = np.meshgrid(th, ys)
    P, N = head_pt(TH, Y)
    g.grid(P, wrap=True, region=R['SKIN'], part='head', name='head', dens=2.3, hint=None, tag=0)
    # ears
    for sx in (-1, 1):
        rot = rotmat([0, 1, 0], sx * 0.35)
        g.superq([sx * 0.1, 1.868, 0.022], [0.007, 0.033, 0.021], power=2.4, rot=rot, nlat=8, nlon=12, region=R['SKIN'], part='head', name='ear', dens=1.4, tag=3)

def smooth_s(t): return np.clip((t - 0.45) / 0.55, 0, 1) ** 2

def hair_line(a):
    """hairline height by |theta| (front = 0)"""
    return np.interp(np.abs(a), [0, 0.5, 0.9, 1.25, 1.6, 1.9, 2.2, 2.6, np.pi], [1.948, 1.942, 1.918, 1.876, 1.895, 1.88, 1.83, 1.78, 1.745])

def add_hair(g):
    # cap
    n, nv = 56, 12
    th = clustered(n)
    thn = (th + np.pi) % TAU - np.pi
    yh = hair_line(thn)
    t = np.linspace(0, 1, nv)[:, None] ** 0.8
    Y = yh[None, :] + (2.03 - yh[None, :]) * t
    TH = np.repeat(th[None, :], nv, 0)
    P, N = head_pt(TH, Y)
    back = np.clip(-np.cos(TH), 0, 1)
    off = 0.011 + 0.014 * back ** 1.5 + 0.006 * np.sin(TH * 7 + Y * 40) * 0.0
    ridge = (0.0045 * np.sin(TH * 11 + 4 * t) + 0.0035 * np.sin(TH * 27 - 3 * t) + 0.004 * np.sin(TH * 5 + 2 * t)) * np.minimum(1, t * 8) * (1 - 0.7 * t ** 3)
    off = off * (0.55 + 0.45 * np.minimum(1, t * 6)) + ridge
    P = P + N * off[..., None] + np.array([0, 1, 0]) * (0.012 * t[..., None] ** 2 + 0.034 * t[..., None] ** 3.0)
    g.grid(P, wrap=True, region=R['HAIR'], part='head', name='haircap', dens=1.3, tag=0)
    # temple braids ride on the hair cap and run back to the tie
    for sx in (-1, 1):
        ss = np.linspace(0, 1, 7)
        thb = sx * (1.0 + (np.pi - 1.0 - 0.5) * ss ** 1.1)
        yb = np.interp(ss, [0, 0.3, 0.6, 1], [1.92, 1.915, 1.88, 1.815])
        Pb, Nb = head_pt(thb, yb)
        Pb = Pb + Nb * (0.011 + 0.014 * np.clip(-np.cos(thb), 0, 1) ** 1.5 + 0.009)[:, None]
        g.tube(Pb, [0.0085, 0.0095, 0.0098, 0.0092, 0.008, 0.0075, 0.0065], nu=7, n=20, twist=14, region=R['BRAID'], part='head', name='tbraid', dens=1.2, tag=1)
    # ponytail upper (hairA): fan of locks from the skull back to the hairB joint
    rng = np.random.RandomState(7)
    K = 7
    for k in range(K):
        f = (k - (K - 1) / 2) / ((K - 1) / 2)       # -1..1
        m = 1 - abs(f) * 0.55
        pts = [[f * 0.05, 1.835, 0.085], [f * 0.045, 1.795, 0.128], [f * 0.045, 1.76, 0.185], [f * 0.05, 1.68, 0.245 + 0.01 * abs(f)], [f * 0.052, 1.585, 0.275 + 0.012 * abs(f)]]
        rad = [0.020 * m + 0.008, 0.026 * m + 0.011, 0.030 * m + 0.011, 0.030 * m + 0.011, 0.028 * m + 0.010]
        g.tube(pts, rad, nu=6, n=12, twist=2.0 * f, region=R['HAIR'], part='hairA', name='ponyA', dens=1.0, tag=1)
    # tie
    g.tube([[0, 1.776, 0.14], [0.0, 1.776, 0.14]], 0.001, nu=4, n=2, region=R['GOLD'], part='hairA', name='tmp') if False else None
    ringp = ring(0, 1.774, 0.152, 0.058, 0.052, 20, 2.0, 0)
    g.loft([ringp * np.array([1, 1, 1]) + np.array([0, 0.0, 0]), ringp * np.array([1.0, 1, 1])], region=R['GOLD'], part='hairA', name='tie0') if False else None
    for yy, rr, zz, c in ((1.772, 0.0, 0.0, 0),):
        pass
    tie_path = [[-0.055 * np.cos(a), 1.775 + 0.0 * a, 0.14 + 0.05 * np.sin(a)] for a in np.linspace(0, TAU, 25)]
    # gold band around the gathered tail (ellipse ring loft, slightly taller than wide)
    for (y0, y1, zc, rx, rz) in ((1.756, 1.792, 0.158, 0.048, 0.050),):
        rs = [ring(0, y0, zc, rx * 0.95, rz * 0.95, 20, 2.0, 0), ring(0, y0 + 0.004, zc, rx, rz, 20, 2.0, 0), ring(0, y1 - 0.004, zc, rx, rz, 20, 2.0, 0), ring(0, y1, zc, rx * 0.95, rz * 0.95, 20, 2.0, 0)]
        # the tail leans back: shear z with height so it hugs the locks
        g.loft(rs, region=R['GOLD'], part='hairA', name='tie', dens=1.2, tag=0)
    # lower ponytail (hairB): free locks falling to the lower back
    K = 7
    for k in range(K):
        f = (k - (K - 1) / 2) / ((K - 1) / 2); m = 1 - abs(f) * 0.5
        yEnd = 1.18 - 0.07 * rng.rand() - 0.05 * abs(f)
        z0 = 0.275 + 0.012 * abs(f)
        pts = [[f * 0.05, 1.585, z0], [f * 0.06, 1.47, z0 + 0.03], [f * 0.072, 1.34, z0 + 0.03], [f * 0.078, (1.34 + yEnd) / 2, z0 + 0.026], [f * 0.08, yEnd, z0 + 0.018]]
        rad = [0.028 * m + 0.009, 0.032 * m + 0.010, 0.026 * m + 0.008, 0.016 * m + 0.006, 0.002]
        g.tube(pts, rad, nu=6, n=14, twist=1.5 * f, region=R['HAIR'], part='hairB', name='ponyB', dens=1.0, tag=1)
    for sx in (-1, 1):  # two thin plaits that hang over the tail
        pts = [[sx * 0.07, 1.60, 0.318], [sx * 0.082, 1.48, 0.352], [sx * 0.09, 1.34, 0.358], [sx * 0.093, 1.2, 0.35], [sx * 0.094, 1.1, 0.34]]
        g.tube(pts, [0.016, 0.0185, 0.0185, 0.017, 0.013], nu=7, n=26, twist=30, region=R['BRAID'], part='hairB', name='plait', dens=1.2, tag=1)
        g.superq([sx * 0.094, 1.098, 0.34], [0.014, 0.02, 0.014], power=2.2, nlat=6, nlon=10, region=R['GOLD'], part='hairB', name='plaitcap', dens=1.2, tag=2)
        g.loft([ring(sx * 0.07, 1.585, 0.31, 0.022, 0.022, 12, 2, 0), ring(sx * 0.07, 1.57, 0.31, 0.024, 0.024, 12, 2, 0)], region=R['GOLD'], part='hairB', name='plaitband', dens=1.2, tag=2) if False else None
    # gold collar tying the ponytail at hairB
    rs = [ring(0, 1.628, 0.279, 0.074, 0.058, 20, 2, 0), ring(0, 1.634, 0.280, 0.081, 0.064, 20, 2, 0), ring(0, 1.66, 0.281, 0.081, 0.064, 20, 2, 0), ring(0, 1.666, 0.28, 0.074, 0.058, 20, 2, 0)]
    g.loft(rs, region=R['GOLD'], part='hairB', name='tie2', dens=1.1, tag=0)

BT = table([[1.585, .006, -.085, -.070], [1.605, .028, -.094, -.058], [1.64, .050, -.107, -.040], [1.68, .074, -.117, -.016], [1.72, .093, -.124, .066],
            [1.76, .106, -.128, .092], [1.80, .108, -.127, .106], [1.835, .099, -.119, .112], [1.862, .090, -.104, .112]])

def add_beard(g):
    n = 40
    th = clustered(n, start=np.pi)
    rows = []
    ys = np.concatenate([np.linspace(1.585, 1.70, 6, endpoint=False), np.linspace(1.70, 1.862, 11)])
    for y in ys:
        rx, zf, zb = BT(y)[0]
        zc = (zf + zb) / 2; d = (zb - zf) / 2
        lift = 0.03 * np.sin(th) ** 2 * smooth(1.70, 1.84, y) * 1.0
        x = rx * np.sin(th); z = zc - d * np.cos(th)
        rows.append(np.stack([x, y + lift, z], 1))
    g.loft(rows, region=R['BEARD'], part='head', name='beard', dens=1.5, tag=0)
    # moustache
    for sx in (-1, 1):
        pts = [[sx * 0.004, 1.821, -0.131], [sx * 0.026, 1.812, -0.128], [sx * 0.052, 1.8, -0.108], [sx * 0.072, 1.775, -0.083]]
        g.tube(pts, [0.0125, 0.0135, 0.0115, 0.007], nu=8, n=14, region=R['BEARD'], part='head', name='mous', dens=1.4, tag=1)
    # beard braids with gold ties
    for sx in (-1, 1):
        pts = [[sx * 0.038, 1.67, -0.098], [sx * 0.04, 1.62, -0.108], [sx * 0.043, 1.56, -0.13], [sx * 0.045, 1.50, -0.16], [sx * 0.046, 1.44, -0.18]]
        g.tube(pts, [0.017, 0.0185, 0.0185, 0.017, 0.012], nu=7, n=22, twist=22, region=R['BRAID'], part='head', name='bbraid', dens=1.3, tag=2)
        g.superq([sx * 0.0465, 1.435, -0.182], [0.012, 0.016, 0.012], power=2.2, nlat=6, nlon=10, region=R['GOLD'], part='head', name='bbcap', dens=1.2, tag=2)
        g.loft([ring(sx * 0.039, 1.655, -0.103, 0.021, 0.021, 12, 2, 0), ring(sx * 0.0395, 1.645, -0.104, 0.022, 0.022, 12, 2, 0), ring(sx * 0.0405, 1.635, -0.105, 0.022, 0.022, 12, 2, 0)] , region=R['GOLD'], part='head', name='bbband', dens=1.2, tag=0) if False else None

def add_neck(g):
    rs = []
    for y in np.linspace(1.47, 1.725, 9):
        r = np.interp(y, [1.47, 1.53, 1.60, 1.725], [.095, .072, .062, .06])
        rs.append(ring(0, y, 0.006, r, r * 1.06, 24, 2.0))
    g.loft(rs, region=R['SKIN'], part='neck', name='neck', dens=1.3)

def add_torso(g):
    # tunic body incl. skirt
    ys = np.concatenate([np.linspace(0.70, 1.0, 6), np.linspace(1.06, 1.60, 12), [1.625, 1.645]])
    rs = [torso_ring(y, 0.0, 40, 2.2) for y in ys]
    # hem flare: lower rows slightly wider
    g.loft(rs, region=R['WOOL'], part='torso', name='tunic', tag=1)
    # byrnie: lamellar shell covering chest, flanks and back
    ys = np.linspace(1.06, 1.552, 16)
    rs = []
    for y in ys:
        fl = 0.010 * smooth(1.2, 1.06, y)
        top = 1 - 0.06 * smooth(1.50, 1.552, y)
        rx, rz = TORSO(y)[0]
        rs.append(ring(0, y, 0.0, (rx + 0.022 + fl) * top, (rz + 0.022 + fl) * top, 44, 2.3))
    g.loft(rs, region=R['SCALE'], part='byrnie', name='byrnie', tag=0)
    # gold-trimmed leather neck edge of the byrnie (front only visible under the beard/fur)
    rs = []
    for y, e in ((1.545, 0.02), (1.553, 0.026), (1.563, 0.026), (1.57, 0.02)):
        rx, rz = TORSO(y)[0]
        rs.append(ring(0, y, 0.0, (rx + e) * 0.945, (rz + e) * 0.945, 56, 2.3))
    g.loft(rs, region=R['LEATHER'], part='byrnie', name='byrniehem', tag=0)

def add_belt(g):
    pro = [(1.012, 0.012), (1.018, 0.028), (1.108, 0.028), (1.114, 0.012)]
    rs = []
    for y, e in pro:
        rx, rz = TORSO(y)[0]
        rs.append(ring(0, y, 0.0, rx + e + 0.022, rz + e + 0.022, 56, 2.2))
    g.loft(rs, region=R['LEATHER'], part='belt', name='belt', tag=1)
    rx, rz = TORSO(1.065)[0]
    for k, ang in enumerate([0, 0.62, -0.62, 1.2, -1.2, 1.85, -1.85, 2.5, -2.5, np.pi]):
        # place a knotwork plate on the belt at angle ang (front = 0)
        tt = ang
        x = (rx + 0.052) * np.sin(tt); z = -(rz + 0.052) * np.cos(tt)
        big = k == 0
        rot = rotmat([0, 1, 0], -tt)
        half = [0.036 if not big else 0.052, 0.040 if not big else 0.046, 0.007]
        # skip plates on the back, centre (cape area is above the belt, plates are fine)
        g.superq([x, 1.063, z], half, power=5, rot=rot, nlat=5, nlon=10, region=R['GOLD'], part='belt', name='plate', dens=1.1, tag=1)
        if big:
            g.superq([x, 1.063, z - 0.008], [0.026, 0.028, 0.006], power=3, rot=rot, nlat=6, nlon=12, region=R['IRON'], part='belt', name='buckle_in', dens=1.2, tag=5)
    # hanging belt end and iron tongue
    rx, rz = TORSO(1.0)[0]
    for sx, ln in ((0.085, 0.11),):
        g.superq([sx, 0.955, -(rz + 0.062)], [0.016, ln * 0.5, 0.0045], power=4, rot=rotmat([1, 0, 0], 0.14), nlat=6, nlon=10, region=R['LEATHER'], part='belt', name='tail', tag=2)
        g.superq([sx, 0.845, -(rz + 0.04)], [0.0175, 0.016, 0.0065], power=3, rot=rotmat([1, 0, 0], 0.14), nlat=5, nlon=10, region=R['GOLD'], part='belt', name='tailtip', dens=1.2, tag=2)

def arm_rings(y, e=0.0):
    return None

def add_arms(g):
    for sx, side in ((-1, 'L'), (1, 'R')):
        cx = sx * 0.37
        # wool sleeve
        ys = np.array([1.586, 1.58, 1.565, 1.545, 1.52, 1.48, 1.42, 1.36, 1.30, 1.25, 1.21, 1.18])
        rr = np.array([0.0, 0.05, 0.07, 0.082, 0.088, 0.089, 0.085, 0.079, 0.073, 0.069, 0.067, 0.066])
        rs = [ring(cx, y, 0.0, r, r * 0.98, 28, 2.0, np.pi / 2) if r > 0 else ring(cx, y, 0.0, 0.003, 0.003, 28, 2.0) for y, r in zip(ys, rr)]
        g.loft(rs, region=R['WOOL'], part='sleeve', name='sleeve' + side, tag=2)
        # gold arm ring
        rs = [ring(cx, y, 0.0, np.interp(y, ys[::-1], rr[::-1]) + e, np.interp(y, ys[::-1], rr[::-1]) * 0.98 + e, 24, 2.0, np.pi / 2) for y, e in ((1.318, 0.001), (1.322, 0.0085), (1.352, 0.0085), (1.356, 0.001))]
        g.loft(rs, region=R['GOLD'], part='sleeve', name='armring' + side, dens=1.3, tag=0)
        # iron gauntlet
        y0, y1 = 1.215, 0.848
        ys = np.linspace(y1, y0, 22)
        base = np.interp(ys, [0.848, 0.9, 1.0, 1.1, 1.17, 1.215], [0.046, 0.05, 0.057, 0.063, 0.069, 0.073])
        lam = (ys * 17.0) % 1.0
        rad = base + 0.0035 * (1 - lam) ** 2 * smooth(0.87, 0.93, ys) * (1 - smooth(1.17, 1.2, ys))
        rs = [ring(cx, y, 0.0, r, r * 0.97, 22, 2.0, np.pi / 2) for y, r in zip(ys, rad)]
        g.loft(rs, region=R['IRON'], part='gauntlet', name='gaunt' + side, dens=1.3, tag=0)
        for (ya, yb) in ((1.19, 1.222), (0.842, 0.868)):
            yy = np.linspace(ya, yb, 5)
            ee = np.interp(yy, [ya, yb], [0.003, 0.003]) + np.array([0, 0.004, 0.004, 0.004, 0])
            rr_ = np.interp(yy, [0.848, 0.9, 1.0, 1.1, 1.17, 1.215, 1.23], [0.046, 0.05, 0.057, 0.063, 0.069, 0.073, 0.075])
            g.loft([ring(cx, y, 0.0, r + e, (r + e) * 0.97, 26, 2.0, np.pi / 2) for y, r, e in zip(yy, rr_, ee)], region=R['GOLD'], part='gauntlet', name='gtrim' + side, dens=1.4, tag=0)
        # fist
        fy = np.linspace(0.866, 0.708, 18)
        pr = table([[0.708, 0.0, 0.0], [0.715, 0.030, 0.030], [0.73, 0.047, 0.046], [0.75, 0.0585, 0.054], [0.78, 0.061, 0.057], [0.81, 0.059, 0.056], [0.835, 0.052, 0.05], [0.852, 0.047, 0.046], [0.866, 0.045, 0.044]])
        rs = []
        for y in fy:
            a, b = pr(y)[0]
            n = 20
            t = np.linspace(0, TAU, n, endpoint=False) + np.pi / 2
            bump = 0.0
            for yk in (0.742, 0.768, 0.794, 0.82):
                bump = bump + 0.0042 * np.exp(-((y - yk) / 0.0105) ** 2)
            face = np.clip(np.cos(t - (np.pi if sx > 0 else 0)) * 0.9 + 0.35, 0, 1) if False else np.clip(0.5 + 0.5 * np.sin(t) * 0 + 0.5 * np.cos(t), 0, 1)
            rr_ = np.stack([a + bump * face, b + bump * face], 1)
            rs.append(np.stack([cx + rr_[:, 0] * np.sin(t), np.full(n, y), -rr_[:, 1] * np.cos(t)], 1))
        g.loft(rs, region=R['SKIN'], part='fist', name='fist' + side, dens=1.8, tag=1)
        # thumb
        g.superq([cx - sx * 0.012, 0.838, -0.042], [0.015, 0.024, 0.014], power=2.2, rot=rotmat([1, 0, 0], -0.5), nlat=8, nlon=12, region=R['SKIN'], part='fist', name='thumb' + side, dens=1.8, tag=1)

def add_legs(g):
    for sx, side in ((-1, 'L'), (1, 'R')):
        def cxf(y): return sx * np.interp(y, [0.09, 0.48, 0.95], [0.13, 0.133, 0.118])
        rt = table([[0.27, 0.058], [0.3, 0.06], [0.4, 0.065], [0.48, 0.07], [0.56, 0.078], [0.7, 0.09], [0.85, 0.098], [0.96, 0.1], [1.02, 0.1]])
        ys = np.linspace(0.25, 1.02, 18)
        rs = [ring(cxf(y), y, 0.0, rt(y)[0, 0], rt(y)[0, 0] * 1.06, 24, 2.0, np.pi / 2) for y in ys]
        g.loft(rs, region=R['TROUSER'], part='leg' + side, name='trouser' + side, tag=0)
        # leg wraps over the lower calf
        ys = np.concatenate([[0.27, 0.285], np.linspace(0.30, 0.44, 7), [0.45, 0.46]])
        rs = []
        for y in ys:
            e = np.interp(y, [0.27, 0.285, 0.3, 0.44, 0.45, 0.46], [0.0, 0.008, 0.013, 0.013, 0.008, 0.0])
            rs.append(ring(cxf(y), y, 0.0, rt(y)[0, 0] + e, (rt(y)[0, 0] + e) * 1.06, 24, 2.0, np.pi / 2))
        g.loft(rs, region=R['WRAP'], part='leg' + side, name='wrap' + side, dens=1.2, tag=0)
        # boot (stacked contour slices)
        bt = table([[0.000, .066, -.266, .082], [0.010, .073, -.274, .090], [0.030, .074, -.274, .090], [0.046, .067, -.262, .079], [0.075, .063, -.226, .071], [0.105, .060, -.152, .067],
                    [0.140, .056, -.088, .063], [0.200, .054, -.064, .059], [0.250, .057, -.067, .062], [0.300, .063, -.072, .068], [0.322, .066, -.074, .071]])
        ys = np.concatenate([np.linspace(0.0, 0.05, 5), np.linspace(0.06, 0.322, 12)])
        rs = []
        for y in ys:
            xh, zf, zb = bt(y)[0]
            zc = (zf + zb) / 2; d = (zb - zf) / 2
            p = 2.6
            n = 22
            t = np.linspace(0, TAU, n, endpoint=False) + np.pi / 2
            e = 2.0 / p
            pts = np.stack([sx * 0.13 + xh * sgnpow(np.sin(t), e), np.full(n, y), zc - d * sgnpow(np.cos(t), e)], 1)
            if y <= 0.0: pts[:, 1] = 0
            rs.append(pts)
        rs.insert(0, [np.array([r[:, 0].mean(), 0.0, r[:, 2].mean()]) + 0 * r for r in [rs[0]]][0])
        g.loft(rs, region=R['BOOT'], part='boot' + side, name='boot' + side, dens=1.15, tag=0)
        # ankle strap + gold buckle
        rs = []
        for y, e in ((0.178, 0.0), (0.182, 0.0035), (0.208, 0.0035), (0.212, 0.0)):
            xh, zf, zb = bt(y)[0]
            zc = (zf + zb) / 2; d = (zb - zf) / 2
            t = np.linspace(0, TAU, 28, endpoint=False) + np.pi / 2
            rs.append(np.stack([sx * 0.13 + (xh + e) * sgnpow(np.sin(t), 0.77), np.full(28, y), zc - (d + e) * sgnpow(np.cos(t), 0.77)], 1))
        g.loft(rs, region=R['LEATHER'], part='boot' + side, name='bstrap' + side, dens=1.2, tag=3)
        g.superq([sx * (0.13 + 0.062), 0.195, -0.04], [0.007, 0.017, 0.015], power=3, nlat=6, nlon=10, region=R['GOLD'], part='boot' + side, name='bbuckle' + side, dens=1.3, tag=0)
        # fur-cuff hint? (boot top roll)
        rs = []
        for y, e in ((0.300, 0.0), (0.3, 0.004), (0.325, 0.006), (0.33, 0.002)):
            xh, zf, zb = bt(min(y, 0.322))[0]
            zc = (zf + zb) / 2; d = (zb - zf) / 2
            t = np.linspace(0, TAU, 28, endpoint=False) + np.pi / 2
            rs.append(np.stack([sx * 0.13 + (xh + e) * sgnpow(np.sin(t), 0.77), np.full(28, y), zc - (d + e) * sgnpow(np.cos(t), 0.77)], 1))
        g.loft(rs, region=R['BOOT'], part='boot' + side, name='bcuff' + side, dens=1.2, tag=4)

def add_mantle(g):
    prof = lambda rx: np.interp(rx, [.10, .16, .22, .30, .37, .44, .50, .545], [1.665, 1.652, 1.64, 1.632, 1.65, 1.64, 1.60, 1.52])
    nu = 72
    tt = np.linspace(0, TAU, nu, endpoint=False)          # tt = 0 is the front (z = -rz)
    front = np.clip(np.cos(tt), 0, 1) ** 1.5; back = np.clip(-np.cos(tt), 0, 1)
    yh = 1.395 + 0.12 * front - 0.075 * back
    vs = np.concatenate([np.linspace(0, 0.7, 8), [0.76, 0.82, 0.88, 0.94, 1.0]])
    rows = []
    for vi, v in enumerate(vs):
        rx = 0.095 + 0.45 * v ** 0.95; rz = 0.095 + 0.235 * v ** 0.95
        ysh = prof(rx) + 0.026
        y = ysh - (ysh - yh) * (np.clip((v - 0.72) / 0.28, 0, 1) ** 1.2)
        y = y - 0.115 * front ** 2.0 * (1 - smooth(0.0, 0.5, v))      # open at the throat so the beard lies over the byrnie
        bump = 1 + (0.03 * np.sin(tt * 9 + vi) + 0.018 * np.sin(tt * 23 - vi * 2)) * v
        rows.append(np.stack([rx * bump * np.sin(tt), y, 0.012 - rz * bump * np.cos(tt)], 1))
    g.loft(rows, region=R['FUR'], part='mantle', name='mantle1', tag=1, dens=1.1)
    # ragged hem: a ring of pointed tufts hanging from the hem
    r = np.random.RandomState(5)
    nt = 80
    last = rows[-1]; prev = rows[-3]
    ti = np.linspace(0, nt, nt, endpoint=False)
    idx = (ti / nt * nu)
    def samp(arr): return np.stack([np.interp(idx, np.arange(nu + 1), np.append(arr[:, k], arr[0, k])) for k in range(3)], 1)
    base = samp(last); inner = samp(prev)
    L_ = 0.045 + 0.075 * r.rand(nt)
    odd = (np.arange(nt) % 2).astype(float)
    top = base + (inner - base) * 0.0 + np.array([0, 0.03, 0])
    mid = base * 1.0 + np.array([0, -0.5 * 0.02, 0]) - np.stack([np.sign(base[:, 0]) * 0, 0 * base[:, 1], 0 * base[:, 2]], 1)
    tip = base.copy(); tip[:, 1] = base[:, 1] - (0.02 + L_ * odd)
    out_dir = nrm_xz(base) * 0.012
    tip = tip + out_dir * odd[:, None]
    mid = base + (tip - base) * 0.5 + out_dir * 0.6
    g.loft([top, base + out_dir * 0.4, mid, tip], region=R['FUR'], part='mantle', name='tufts', tag=1, dens=1.1)
    # rolled fur collar around the neck: a torus of horizontal rings
    rows = []
    for k in np.linspace(0, TAU, 12):
        R0 = 0.100 + 0.034 * np.cos(k); y = 1.635 + 0.034 * np.sin(k)
        rows.append(ring(0, y, 0.038, R0 * 1.08, R0 * 0.80, 32, 2.0))
    g.loft(rows, region=R['FUR'], part='mantle', name='collar', tag=3, dens=1.1)

def nrm_xz(P):
    d = np.stack([P[:, 0], np.zeros(len(P)), P[:, 2] - 0.012], 1)
    return d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
