"""Mjolnir. blender -b --factory-startup --python hammer.py -- <outdir>"""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, 'lib'))
import numpy as np, bpy
import bl, pipeline
from geo import Geo, table, rotmat, nrm, smooth
from atlas import vnoise, vnoise2, fbm, hexc, sstep, hash1
from pat import L, gauss, fract, grain, stitches
outdir = os.path.abspath(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else os.path.join(HERE, 'out')
TAU = np.pi * 2
STROKES = {-1: [], 1: []}
IRON, LEATHER, GOLD, DARK, RUNE = range(5)

HS = table([[-0.18, 0.078], [-0.176, 0.092], [-0.165, 0.1], [-0.13, 0.098], [-0.08, 0.089], [-0.03, 0.085], [0.0, 0.0845], [0.03, 0.085], [0.08, 0.089], [0.13, 0.098], [0.165, 0.1], [0.176, 0.092], [0.18, 0.078]])
HY = 0.255

def sq(t, p=5.0):
    e = 2.0 / p
    return np.sign(np.cos(t)) * np.abs(np.cos(t)) ** e, np.sign(np.sin(t)) * np.abs(np.sin(t)) ** e

def build():
    g = Geo()
    # ---- head: rings in the (y, z) plane stacked along x
    xs = np.concatenate([[-0.18], np.linspace(-0.176, 0.176, 26), [0.18]])
    t = np.linspace(0, TAU, 32, endpoint=False)
    c, s_ = sq(t, 6.0)
    rows = []
    for x in xs:
        s = HS(x)[0, 0]
        rows.append(np.stack([np.full_like(t, x), HY + c * s, s_ * s], 1))
    # end faces: shallow dished plates
    def cap(sign):
        rr = []
        for k in range(5):
            f = 1 - k / 4
            s = 0.078 * f
            x = sign * (0.18 + 0.0018 * (1 - f) * 0 - 0.0016 * (1 - f) ** 2)
            rr.append(np.stack([np.full_like(t, x), HY + c * s, s_ * s], 1))
        return rr
    g.loft(cap(-1)[::-1][::-1][::-1] + rows[:1][:0] + rows + cap(1)[::1], region=IRON, part='head', name='head', tag=0)
    # ---- gold bands (twisted cable) near both ends
    for sx in (-1, 1):
        for xc in (0.1, 0.132):
            rr = []
            for dx, e in ((-0.011, 0.0), (-0.0095, 0.006), (0.0095, 0.006), (0.011, 0.0)):
                x = sx * xc + dx
                s = HS(x)[0, 0] + e
                rr.append(np.stack([np.full_like(t, x), HY + c * s, s_ * s], 1))
            g.loft(rr, region=GOLD, part='head', name='band', tag=0, dens=1.0)
    # ---- handle (leather wrap with a real spiral ridge)
    ys = np.linspace(-0.168, 0.17, 34)
    th = np.linspace(0, TAU, 14, endpoint=False)
    rr = []
    for y in ys:
        saw = fract(y / 0.0095 + th / TAU)
        rad = 0.0186 + 0.0016 * (saw ** 0.7) * (1 - saw ** 6)
        rr.append(np.stack([rad * np.cos(th), np.full_like(th, y), rad * np.sin(th)], 1))
    g.loft(rr, region=LEATHER, part='handle', name='handle', tag=0, dens=1.0)
    # ---- iron collar under the head and gold ring, pommel
    prof = table([[0.145, 0.0215], [0.16, 0.026], [0.168, 0.0215]])
    g.lathe([0, 0, 0], [0, 1, 0], [(h, prof(h)[0, 0]) for h in np.linspace(0.145, 0.168, 4)], nu=20, region=DARK, part='handle', name='collar', tag=0)
    pp = [(-0.152, 0.0215), (-0.162, 0.0265), (-0.172, 0.0305), (-0.185, 0.0295), (-0.198, 0.0255), (-0.21, 0.0185), (-0.2185, 0.0105), (-0.2225, 0.0045), (-0.2235, 0.0)]
    g.lathe([0, 0, 0], [0, 1, 0], pp, nu=20, region=DARK, part='handle', name='pommel', tag=1)
    g.lathe([0, 0, 0], [0, 1, 0], [(-0.1665, 0.0245), (-0.1675, 0.0305), (-0.1745, 0.0325), (-0.1815, 0.0305), (-0.1825, 0.0245)], nu=24, region=GOLD, part='handle', name='ring', tag=0)
    # ---- wrist strap loop (flat leather strap hanging from the pommel eye)
    a = np.linspace(np.pi, 3 * np.pi, 16)
    cy, rr_ = -0.2765, 0.052
    pts = np.stack([0.62 * rr_ * np.sin(a), cy - rr_ * np.cos(a), 0 * a], 1)
    g.tube(pts, [(0.0075, 0.0022)] * 16, nu=8, n=26, cap0=False, cap1=False, region=LEATHER, part='handle', name='strap', tag=1, dens=1.0)
    g.superq([0, -0.2255, 0], [0.0085, 0.0045, 0.0085], power=2.2, nlat=5, nlon=10, region=DARK, part='handle', name='eye', tag=1)
    # ---- rune strokes (flat ribbons on the broad faces, in the separate 'rune' material)
    RUNES = {
        'th': [((0, -.5), (0, .5)), ((0, .25), (.3, 0)), ((.3, 0), (0, -.25))],
        'o': [((-.28, .1), (0, .5)), ((0, .5), (.28, .1)), ((.28, .1), (0, -.2)), ((0, -.2), (-.28, .1)), ((0, -.2), (-.28, -.5)), ((0, -.2), (.28, -.5))],
        'r': [((0, -.5), (0, .5)), ((0, .5), (.3, .3)), ((.3, .3), (0, .05)), ((0, .05), (.3, -.5))],
    }
    def stroke(x0, y0, x1, y1, w, zsign):
        STROKES[zsign].append((x0, y0, x1, y1, w))
        d = np.array([x1 - x0, y1 - y0]); ln = np.linalg.norm(d); d /= ln; p = np.array([-d[1], d[0]])
        n = max(2, int(ln / 0.02) + 1)
        tt = np.linspace(0, 1, n)
        cx_ = x0 + (x1 - x0) * tt; cy_ = y0 + (y1 - y0) * tt
        rows = []
        for sgn in (-1, 1):
            xx = cx_ + p[0] * w * sgn; yy = cy_ + p[1] * w * sgn
            zz = zsign * (np.array([HS(x)[0, 0] for x in xx]) + 0.0011)
            rows.append(np.stack([xx, HY + yy, zz], 1))
        g.grid(np.stack(rows, 0).transpose(1, 0, 2), wrap=False, region=RUNE, part='rune', name='rune', hint=[0, 0, zsign], dens=0.6, tag=0)
    for zs in (-1, 1):
        mx = -zs   # mirror so the runes read left to right when seen from outside
        for i, k in enumerate(['th', 'o', 'r']):
            cxr = (i - 1) * 0.05 * mx
            for (a_, b_) in RUNES[k]:
                stroke(cxr + a_[0] * 0.03 * mx, a_[1] * 0.06, cxr + b_[0] * 0.03 * mx, b_[1] * 0.06, 0.0033, zs)
        for yy in (-0.062, 0.062):
            stroke(-0.118, yy, 0.118, yy, 0.0022, zs)
        for xx in (-0.118, 0.118):
            stroke(xx, -0.062, xx, 0.062, 0.0022, zs)
    return g

# ------------------------------------------------------------------ textures
P_ = dict(iron=hexc('#3a4766'), ironD=hexc('#2b3552'), steel=hexc('#6b7a99'), gold=hexc('#d6a940'), goldD=hexc('#a47a2a'), leather=hexc('#4a2d1a'), leatherL=hexc('#6c4528'))
def out(col, rough, metal, h):
    n = len(col); f = lambda a: np.full(n, a, np.float32) if np.isscalar(a) else np.asarray(a, np.float32)
    return dict(color=np.clip(col, 0, 1).astype(np.float32), rough=np.clip(f(rough), 0.05, 1), metal=np.clip(f(metal), 0, 1), height=f(h))

def evaluate(r, c):
    P = c['P']; n = len(P); x, y, z = P[:, 0], P[:, 1] - HY, P[:, 2]
    um, vm = c['um'], c['vm']
    if r == IRON:
        dent = vnoise(P[:, 0] * 220, P[:, 1] * 220, P[:, 2] * 220, 3) - 0.5
        pit = fbm(P[:, 0] * 45, P[:, 1] * 45, P[:, 2] * 45, 4, 5)
        smear = fbm(P[:, 0] * 60, P[:, 1] * 6, P[:, 2] * 60, 3, 8)          # forge streaks along the head
        s = np.array([HS(v)[0, 0] for v in np.clip(x, -0.18, 0.18)]).reshape(-1)
        m = np.maximum(np.abs(y), np.abs(z)) / np.maximum(s, 1e-3)
        edge = sstep(0.8, 0.99, m)
        endface = np.abs(x) > 0.1795
        col = L(P_['ironD'] * 1.25, P_['iron'] * 1.1, pit)
        col = col * (0.85 + 0.3 * smear)[:, None]
        col = L(col, P_['steel'], np.clip(edge * 0.8 + (dent > 0.3) * 0.15, 0, 1))
        # engraved border + inlay frame on the broad faces (z faces)
        broad = (np.abs(z) > np.abs(y)) & ~endface
        bx = np.abs(x); by = np.abs(y)
        frame = broad & (((np.abs(bx - 0.128) < 0.0018) & (by < 0.068)) | ((np.abs(by - 0.07) < 0.0018) & (bx < 0.13)))
        col = np.where(frame[:, None], P_['ironD'][None] * 0.55, col)
        # channels carved around the rune ribbons (distance to the stroke segments)
        lane = np.zeros(n, bool); dmin = np.full(n, 1.0, np.float32)
        for zs in (-1, 1):
            msk = broad & (np.sign(z) == zs)
            idx = np.nonzero(msk)[0]
            if len(idx) == 0: continue
            px, py = x[idx], y[idx]
            dd = np.full(len(idx), 1.0, np.float32)
            for (x0, y0, x1, y1, w) in STROKES[zs]:
                ax, ay = x1 - x0, y1 - y0; l2 = ax * ax + ay * ay + 1e-12
                t_ = np.clip(((px - x0) * ax + (py - y0) * ay) / l2, 0, 1)
                d = np.hypot(px - (x0 + t_ * ax), py - (y0 + t_ * ay)) - w
                dd = np.minimum(dd, d)
            dmin[idx] = dd
        chan = np.clip(1 - np.maximum(dmin, 0) / 0.0032, 0, 1) * (dmin < 0.0032)
        lane = chan > 0
        col = np.where(lane[:, None], col * (1 - 0.55 * chan)[:, None], col)
        ctr = endface & (np.sqrt(y * y + z * z) < 0.03)
        hgt = dent * 0.0007 - 0.0016 * chan - 0.0009 * frame + 0.001 * ctr
        return out(col, 0.36 + 0.3 * pit - 0.12 * edge, 0.9, hgt)
    if r == LEATHER:
        tag = c['tag']
        gr = grain(P, 1.0, 3); wear = fbm(P[:, 0] * 30, P[:, 1] * 30, P[:, 2] * 30, 3, 4)
        saw = fract(P[:, 1] / 0.0095 + np.arctan2(P[:, 2], P[:, 0]) / TAU)
        col = L(P_['leather'] * 0.8, P_['leatherL'], np.clip(0.3 + 0.7 * saw ** 0.6, 0, 1) * (0.5 + 0.5 * wear))
        col = col * (0.88 + 0.2 * gr)[:, None]
        col = col * (1 - 0.5 * np.exp(-saw / 0.06))[:, None]
        hgt = (gr - 0.5) * 0.0007 + 0.0007 * saw ** 0.7
        # worn grip centre: smoother and lighter
        grip = gauss(P[:, 1], 0.0, 0.06)
        col = L(col, P_['leatherL'] * 1.1, grip * 0.4 * wear)
        st = (tag == 1) & ((np.abs(c['W'] * 0 + (vm - c['H'] / 2)) > 0)) & (np.abs(um % 0.0085 - 0.004) < 0.0013) & (np.abs(vm - 0.0) < 0.0)
        return out(col, 0.55 + 0.2 * wear - 0.15 * grip, 0.0, hgt)
    if r in (GOLD, DARK):
        ph = um / np.maximum(c['W'], 1e-3) * np.maximum(np.round(c['W'] / 0.012), 3) + vm / 0.0075
        cab = np.abs(np.sin(np.pi * ph)) ** 0.7
        pit = fbm(P[:, 0] * 80, P[:, 1] * 80, P[:, 2] * 80, 3, 6)
        if r == GOLD:
            col = L(P_['goldD'] * 0.95, P_['gold'], 0.35 + 0.65 * cab) * (0.9 + 0.2 * pit)[:, None]
            return out(col, 0.27 + 0.15 * pit, 1.0, cab * 0.0016)
        col = L(P_['ironD'] * 1.2, P_['iron'] * 1.2, pit) * 1.0
        col = L(col, P_['steel'], 0.25 * sstep(0.5, 0.9, pit))
        return out(col, 0.38 + 0.2 * pit, 0.9, (pit - 0.5) * 0.0006)
    # rune ribbons: base colour only (the game drives emission)
    col = np.tile(hexc('#bfe4ff'), (n, 1))
    return out(col, 0.3, 0.0, np.zeros(n))

# ------------------------------------------------------------------ build
bl.reset()
g = build()
holder = {}
slot = lambda k: 1 if g.chunks[k].region == RUNE else 0
def factory(at):
    ob = bl.make_object('mjolnir', g, at, mats=[bpy.data.materials.new('tmp0'), bpy.data.materials.new('tmp1')], slot_of_chunk=slot); holder['ob'] = ob; return ob
at, paths = pipeline.textures(g, evaluate, 1024, outdir, 'mjolnir', obj_factory=factory, ao_dist=0.12, ao_samples=48, margin=5)
ob = holder['ob']
print('TRIANGLES', len(g.F))
m0 = bl.pbr_material('mjolnir', bl.load_img(paths['basecolor'], 'mj_basecolor', True), bl.load_img(paths['normal'], 'mj_normal', False), bl.load_img(paths['orm'], 'mj_orm', False))
m1 = bl.pbr_material('rune', None, emissive=(0.62, 0.84, 1.0))
m1.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.75, 0.9, 1.0, 1)
m1.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.3
ob.data.materials.clear(); ob.data.materials.append(m0); ob.data.materials.append(m1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(outdir, 'mjolnir.blend'))
bl.export_glb(os.path.join(outdir, 'mjolnir_raw.glb'), [ob])
print('EXPORTED')
