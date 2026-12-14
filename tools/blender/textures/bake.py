"""Neutral PBR detail textures for the Asgard material kinds, baked headless in Blender (Cycles).

Run through build.mjs, or directly:
  blender -b --factory-startup --python bake.py -- <outDir> [name ...] [--size 1024]

Every tileable noise / voronoi field is a procedural node setup baked with Cycles (EMIT bake) from a
4D torus mapping (cos/sin of u and v feed the 4D noise), so each field wraps exactly. numpy composes
the fields into the layer patterns (ashlar courses, planks, shingle overlap, weave ...) and derives
the normal, cavity AO and height maps. For each layer two raw RGB files are written:
  <name>_a.rgb  = luminance modulation (mean 0.5), roughness, cavity AO
  <name>_b.rgb  = normal x, normal y (tangent slopes, enc = t*0.25+0.5), height
Row index = v (increasing upward on a wall / toward the ridge of a roof). build.mjs encodes them as WebP.
"""
import sys, math, os
import numpy as np
import bpy

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
size = 1024
if '--size' in argv:
    i = argv.index('--size'); size = int(argv[i + 1]); del argv[i:i + 2]
out_dir = argv[0]
only = argv[1:]
os.makedirs(out_dir, exist_ok=True)
N = size

# ---------------------------------------------------------------- Blender bake plumbing
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 4
scene.cycles.use_denoising = False
scene.render.bake.margin = 0
scene.view_settings.view_transform = 'Standard'
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
bpy.ops.mesh.primitive_plane_add(size=2)
plane = bpy.context.active_object
img = bpy.data.images.new('bake', N, N, alpha=False, float_buffer=True)
img.colorspace_settings.name = 'Non-Color'
TWO_PI = 2.0 * math.pi
_cache = {}


def field(kind, kx, ky=None, seed=0, **kw):
    """Bake one tileable field to an (N, N) float array. kx/ky = whole periods across u / v."""
    ky = kx if ky is None else ky
    key = (kind, kx, ky, seed, tuple(sorted(kw.items())))
    if key in _cache:
        return _cache[key]
    mat = bpy.data.materials.new('f')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    L = nt.links.new

    def node(t, **a):
        n = nt.nodes.new(t)
        for k, v in a.items():
            setattr(n, k, v)
        return n

    def math_(op, a, b=None, val=None):
        n = node('ShaderNodeMath', operation=op)
        for i, x in enumerate((a, b)):
            if x is None:
                continue
            if isinstance(x, (int, float)):
                n.inputs[i].default_value = x
            else:
                L(x, n.inputs[i])
        return n.outputs[0]

    uv = node('ShaderNodeTexCoord').outputs['UV']
    sep = node('ShaderNodeSeparateXYZ')
    L(uv, sep.inputs[0])
    a = math_('MULTIPLY', sep.outputs['X'], TWO_PI)
    b = math_('MULTIPLY', sep.outputs['Y'], TWO_PI)
    rx, ry = kx / TWO_PI, ky / TWO_PI
    X = math_('ADD', math_('MULTIPLY', math_('COSINE', a), rx), seed * 31.7)
    Y = math_('MULTIPLY', math_('SINE', a), rx)
    Z = math_('MULTIPLY', math_('COSINE', b), ry)
    W = math_('MULTIPLY', math_('SINE', b), ry)
    comb = node('ShaderNodeCombineXYZ')
    L(X, comb.inputs[0]); L(Y, comb.inputs[1]); L(Z, comb.inputs[2])
    if kind == 'noise':
        t = node('ShaderNodeTexNoise', noise_dimensions='4D', noise_type='FBM')
        t.inputs['Scale'].default_value = 1.0
        t.inputs['Detail'].default_value = kw.get('detail', 4.0)
        t.inputs['Roughness'].default_value = kw.get('rough', 0.5)
        t.inputs['Distortion'].default_value = kw.get('distortion', 0.0)
        t.inputs['Lacunarity'].default_value = kw.get('lac', 2.0)
        out = t.outputs['Fac']
    else:
        t = node('ShaderNodeTexVoronoi', voronoi_dimensions='4D', feature=kw.get('feature', 'F1'), distance='EUCLIDEAN')
        t.inputs['Scale'].default_value = 1.0
        t.inputs['Randomness'].default_value = kw.get('rand', 1.0)
        out = t.outputs['Color'] if kind == 'vid' else t.outputs['Distance']
    L(comb.outputs[0], t.inputs['Vector'])
    L(W, t.inputs['W'])
    if kind == 'vid':
        sp = node('ShaderNodeSeparateColor')
        L(out, sp.inputs[0]); out = sp.outputs[0]
    em = node('ShaderNodeEmission')
    L(out, em.inputs['Color'])
    mo = node('ShaderNodeOutputMaterial')
    L(em.outputs[0], mo.inputs['Surface'])
    tex = node('ShaderNodeTexImage')
    tex.image = img
    nt.nodes.active = tex
    plane.data.materials.clear()
    plane.data.materials.append(mat)
    bpy.context.view_layer.objects.active = plane
    plane.select_set(True)
    bpy.ops.object.bake(type='EMIT')
    px = np.empty(N * N * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    arr = px.reshape(N, N, 4)[:, :, 0].copy()  # row 0 = v 0
    bpy.data.materials.remove(mat)
    _cache[key] = arr
    return arr


# ---------------------------------------------------------------- numpy helpers
U = (np.arange(N, dtype=np.float32) + 0.5) / N
UU, VV = np.meshgrid(U, U)  # [row=v, col=u]
RI, CI = np.meshgrid(np.arange(N), np.arange(N), indexing='ij')


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, sigma_px):
    f = np.fft.rfft2(a)
    fy = np.fft.fftfreq(N)[:, None]; fx = np.fft.rfftfreq(N)[None, :]
    g = np.exp(-2 * (math.pi ** 2) * (sigma_px ** 2) * (fx * fx + fy * fy))
    return np.fft.irfft2(f * g, s=a.shape).astype(np.float32)


def norm(a, lo=0.0, hi=1.0):
    a = (a - a.min()) / max(1e-6, a.max() - a.min())
    return lo + a * (hi - lo)


def cavity(h, sig=(3, 10), k=(5.0, 3.0)):
    occ = 0
    for s, kk in zip(sig, k):
        occ = occ + np.maximum(0, blur(h, s) - h) * kk
    return np.clip(1 - occ, 0, 1)


def rnd_cells(rows, cols, seed):
    return np.random.default_rng(seed).random((rows, cols)).astype(np.float32)


def shifted(f, su, sv):
    """Sample periodic field f at (row + sv, col + su) per pixel (arrays of ints)."""
    return f[(RI + sv) % N, (CI + su) % N]


def derive_normal(h, amp_m, tile_m):
    """Tangent slopes from a height map (0..1 scaled by amp_m metres over tile_m metres)."""
    texel = tile_m / N
    hm = h * amp_m
    dx = (np.roll(hm, -1, 1) - np.roll(hm, 1, 1)) / (2 * texel)
    dy = (np.roll(hm, -1, 0) - np.roll(hm, 1, 0)) / (2 * texel)
    return -dx, -dy


def pack(name, Hh, Lm, R, AO, amp_m, tile_m):
    nx, ny = derive_normal(Hh, amp_m, tile_m)
    Lm = Lm / max(1e-4, Lm.mean()) * 0.5
    a = np.stack([np.clip(Lm, 0, 1), np.clip(R, 0, 1), np.clip(AO, 0, 1)], -1)
    b = np.stack([np.clip(nx * 0.25 + 0.5, 0, 1), np.clip(ny * 0.25 + 0.5, 0, 1), np.clip(Hh, 0, 1)], -1)
    (a * 255 + 0.5).astype(np.uint8).tofile(os.path.join(out_dir, f'{name}_a.rgb'))
    (b * 255 + 0.5).astype(np.uint8).tofile(os.path.join(out_dir, f'{name}_b.rgb'))
    print(f'[tex] {name}  L mean {Lm.mean():.3f}  nrm range {nx.min():.2f}..{nx.max():.2f}', flush=True)


# ---------------------------------------------------------------- materials
def stone():
    tile = 4.8; rows, cols = 8, 4; bw, bh = tile / cols, tile / rows
    y = VV * rows; r = np.floor(y); fy = y - r
    x = UU * cols + 0.5 * (r % 2); xc = np.floor(x); fx = x - xc
    cid = (xc.astype(int) % cols); rid = r.astype(int)
    tone = rnd_cells(rows, cols, 11)[rid, cid]
    tilt = rnd_cells(rows, cols, 12)[rid, cid] - 0.5
    tilt2 = rnd_cells(rows, cols, 13)[rid, cid] - 0.5
    crackmask = (rnd_cells(rows, cols, 14)[rid, cid] > 0.8).astype(np.float32)
    e = np.minimum(np.minimum(fx, 1 - fx) * bw, np.minimum(fy, 1 - fy) * bh)
    chip = field('noise', 40, seed=1, detail=3)
    chip2 = field('noise', 110, seed=2, detail=2)
    e = e + 0.016 * (chip - 0.5) * 2 + 0.006 * (chip2 - 0.5)
    g = sstep(0.004, 0.034, e)  # 0 in the mortar, 1 on the block face
    pit = field('noise', 30, seed=3, detail=5, rough=0.6)
    grain = field('noise', 150, seed=4, detail=2)
    cw = field('noise', 7, 7, seed=5, detail=3, distortion=1.2)
    crack = (1 - sstep(0.0, 0.012, np.abs(cw - 0.5))) * crackmask
    big = field('noise', 4, seed=6, detail=3)
    H = 0.18 + 0.62 * g + 0.10 * (pit - 0.5) * g + 0.12 * (tilt * (fx - 0.5) + tilt2 * (fy - 0.5)) * g
    H = H - 0.30 * crack * g
    L = (0.72 + 0.42 * tone) * (0.5 + 0.5 * g) * (0.82 + 0.36 * grain) * (1 - 0.5 * crack) * (0.86 + 0.28 * big)
    L = L * (0.9 + 0.2 * sstep(0.35, 0.6, pit))
    R = 0.78 + 0.16 * grain + 0.2 * (1 - g)
    pack('stone', H, L, R, cavity(H), 0.05, tile)


def rock():
    tile = 7.0
    warp = field('noise', 3, seed=1, detail=3)
    macro = field('noise', 5, seed=2, detail=7, rough=0.55)
    ridged = 1 - np.abs(2 * macro - 1)
    strata = 0.5 + 0.5 * np.sin(TWO_PI * (VV * 6 + (warp - 0.5) * 1.4))
    thin = field('noise', 2, 48, seed=3, detail=4)
    cw = field('noise', 3, 2, seed=4, detail=4, distortion=1.5)
    crack = (1 - sstep(0.0, 0.016, np.abs(cw - 0.5))) * 0.5
    cw2 = field('noise', 9, 6, seed=5, detail=3, distortion=1.0)
    crack2 = (1 - sstep(0.0, 0.012, np.abs(cw2 - 0.5))) * sstep(0.45, 0.7, field('noise', 3, seed=6))
    vor = field('voro', 7, seed=9, feature='DISTANCE_TO_EDGE')
    facet = sstep(0.0, 0.08, vor)
    grain = field('noise', 220, seed=7, detail=2)
    chunk = field('noise', 14, seed=8, detail=4)
    H = 0.34 * ridged + 0.26 * strata + 0.12 * thin + 0.12 * chunk + 0.06 * grain + 0.14 * facet - 0.45 * crack - 0.2 * crack2
    H = norm(H)
    L = (0.5 + 0.4 * H) * (0.86 + 0.14 * strata + 0.18 * thin) * (1 - 0.28 * crack) * (1 - 0.2 * crack2) * (0.9 + 0.2 * grain)
    R = 0.88 + 0.1 * grain - 0.1 * strata * 0.3
    pack('rock', H, L, R, cavity(H, (4, 14), (3.0, 3.0)), 0.45, tile)


def wood():
    tile = 2.0; cols = 8
    c = np.floor(UU * cols).astype(int); fx = UU * cols - np.floor(UU * cols)
    rg = np.random.default_rng(21)
    su = (rg.random(cols) * N).astype(int)[c]; sv = (rg.random(cols) * N).astype(int)[c]
    tone = rg.random(cols)[c]
    split = rg.random(cols)[c]
    g1 = shifted(field('noise', 40, 3, seed=1, detail=6, rough=0.55, distortion=0.8), su, sv)
    g2 = shifted(field('noise', 180, 6, seed=2, detail=3), su, sv)
    rings = 0.5 + 0.5 * np.sin(TWO_PI * (fx * 5.0 + g1 * 3.2))
    gap = sstep(0.0, 0.045, np.minimum(fx, 1 - fx))  # 0.25 m planks: 4.5% = 1.1 cm groove
    # end joints: one per plank, at a random height
    jd = np.abs(((VV - split + 0.5) % 1.0) - 0.5) * tile
    joint = sstep(0.0, 0.009, jd)
    seam = gap * joint
    # nails: two per plank near each end of a board
    nail = np.zeros((N, N), np.float32); ring = np.zeros((N, N), np.float32)
    for nv in (0.12, 0.62):
        vy = ((VV - split + 1.0 - nv) % 1.0)
        for nx_ in (0.2, 0.8):
            dd = np.hypot((fx - nx_) * 0.25, (vy - 0.0) * tile) if False else np.hypot((fx - nx_) * 0.25, ((vy + 0.5) % 1.0 - 0.5) * tile)
            nail = np.maximum(nail, 1 - sstep(0.005, 0.0075, dd))
            ring = np.maximum(ring, 1 - sstep(0.0075, 0.013, dd))
    vk = field('voro', 3, seed=3)
    kid = field('vid', 3, seed=3)
    knot = (1 - sstep(0.04, 0.11, vk)) * (kid > 0.55)
    H = 0.55 + 0.25 * seam + 0.12 * (g2 - 0.5) + 0.10 * (rings - 0.5) - 0.25 * knot + 0.30 * nail - 0.02
    H = np.clip(H * (0.25 + 0.75 * seam) + 0.0, 0, 1) if False else H * (0.45 + 0.55 * seam)
    L = (0.82 + 0.3 * tone) * (0.66 + 0.4 * rings) * (0.88 + 0.24 * g2) * (0.5 + 0.5 * seam) * (1 - 0.45 * knot)
    L = L * (1 - 0.5 * ring * (1 - nail)) * (1 + 0.3 * nail)
    R = 0.74 + 0.2 * g2 + 0.15 * (1 - seam) - 0.3 * nail
    pack('wood', H, L, R, cavity(H, (2, 8), (6.0, 2.5)), 0.012, tile)


def shingle():
    tile = 2.4; rows, cols = 6, 4
    out = np.zeros((N, N), np.int32)
    vv = VV * rows
    rg = np.random.default_rng(31)
    tone_t = rg.random((rows, cols)); len_t = rg.random((rows, cols))
    # a pixel shows the highest shingle whose (scalloped) lower edge is below it
    best_r = np.full((N, N), -1.0, np.float32)
    info = {}
    for dr in (1, 0, -1):
        rr = np.floor(vv) + dr
        x = UU * cols + 0.5 * (rr % 2)
        fx = x - np.floor(x)
        edge = rr - 0.34 * (1 - (2 * fx - 1) ** 2) ** 0.8 + 0.18 * (1 - 0.0)  # round-tabbed lower edge
        edge = rr + 0.2 - 0.36 * (1 - np.abs(2 * fx - 1) ** 2.2)
        ok = (vv >= edge) & (rr > best_r)
        best_r = np.where(ok, rr, best_r)
        info[dr] = (rr, fx, edge)
    rr = best_r
    x = UU * cols + 0.5 * (rr % 2)
    cidx = np.floor(x).astype(int) % cols
    fx = x - np.floor(x)
    ridx = rr.astype(int) % rows
    edge = rr + 0.2 - 0.36 * (1 - np.abs(2 * fx - 1) ** 2.2)
    y = vv - edge  # distance above the exposed lower edge (row units)
    tone = tone_t[ridx, cidx]
    grain = field('noise', 14, 2, seed=1, detail=5, rough=0.6, distortion=0.3)
    grain = grain[(RI + (cidx * 97) % N) % N, (CI + (ridx * 53) % N) % N]
    fine = field('noise', 90, 6, seed=2, detail=3)
    side = np.minimum(fx, 1 - fx)
    gapx = sstep(0.0, 0.035, side)
    thick = 1 - sstep(0.0, 1.0, y) * 0.85
    H = 0.22 + 0.7 * thick * gapx + 0.06 * (grain - 0.5) + 0.05 * (fine - 0.5)
    L = (0.7 + 0.5 * tone) * (0.72 + 0.4 * grain) * (0.88 + 0.24 * fine) * (0.55 + 0.45 * gapx)
    L = L * (0.78 + 0.22 * sstep(0.0, 0.5, y))  # shaded just above the overlapping row's lower edge
    ao_edge = 1 - 0.55 * (1 - sstep(0.0, 0.32, y))  # shadow cast on the course below the lap
    R = 0.8 + 0.18 * fine
    ao = cavity(H, (3, 12), (3.0, 2.0)) * ao_edge
    pack('shingle', H, L, R, ao, 0.02, tile)


def thatch():
    tile = 2.0; courses = 5
    t = (VV * courses) % 1.0
    strand = field('noise', 220, 7, seed=1, detail=3, rough=0.55, distortion=0.4)
    strand2 = field('noise', 90, 4, seed=2, detail=4)
    bundle = field('noise', 26, 5, seed=3, detail=2)
    wob = field('noise', 6, seed=4)
    ragged = (strand2 - 0.5) * 0.35 + (wob - 0.5) * 0.25
    tt = np.clip(t + ragged * (1 - t) * 0.6, 0, 1)
    profile = sstep(0.0, 0.18, tt) * (1 - 0.35 * tt)
    H = 0.2 + 0.45 * profile + 0.3 * (strand - 0.5) + 0.2 * (bundle - 0.5)
    L = (0.62 + 0.62 * strand) * (0.8 + 0.4 * bundle) * (0.78 + 0.22 * sstep(0.0, 0.22, tt))
    R = 0.92 + 0.08 * strand
    ao = cavity(H, (3, 14), (3.0, 2.0)) * (0.55 + 0.45 * sstep(0.0, 0.3, tt))
    pack('thatch', H, L, R, ao, 0.07, tile)


def turf():
    tile = 4.0
    blades = field('noise', 300, seed=1, detail=2, rough=0.6)
    blades2 = field('noise', 120, seed=2, detail=3)
    vor = field('voro', 24, seed=3)
    vid = field('vid', 24, seed=3)
    patch = field('noise', 5, seed=4, detail=4)
    clump = 1 - sstep(0.0, 0.7, vor)
    H = 0.25 * clump + 0.35 * blades + 0.25 * blades2 + 0.15 * vid
    L = (0.55 + 0.45 * blades) * (0.75 + 0.4 * clump) * (0.9 + 0.16 * vid) * (0.78 + 0.32 * patch)
    R = 0.86 + 0.1 * blades2
    pack('turf', norm(H), L, R, np.clip(0.55 + 0.45 * clump + 0.2 * blades, 0, 1), 0.07, tile)


def marble():
    tile = 4.8; n = 4
    sx = np.floor(UU * n).astype(int); sy = np.floor(VV * n).astype(int)
    fx = UU * n - np.floor(UU * n); fy = VV * n - np.floor(VV * n)
    tone = rnd_cells(n, n, 41)[sy, sx]
    d = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy)) * tile / n
    seam = sstep(0.0, 0.011, d)
    w1 = field('noise', 2, seed=1, detail=6, distortion=1.6)
    w2 = field('noise', 4, seed=2, detail=5, distortion=2.2)
    cloud = field('noise', 3, seed=3, detail=6)
    vein = 1 - sstep(0.0, 0.035, np.abs(w1 - 0.5))
    vein2 = (1 - sstep(0.0, 0.02, np.abs(w2 - 0.5))) * 0.6
    v = np.maximum(vein, vein2)
    H = 0.7 * seam + 0.3 - 0.04 * v
    L = (0.9 + 0.2 * tone) * (0.86 + 0.18 * cloud) * (1 - 0.34 * v) * (0.55 + 0.45 * seam)
    R = 0.34 + 0.18 * v + 0.12 * (1 - seam) + 0.1 * cloud
    pack('marble', H, L, R, cavity(H, (2, 6), (4.0, 2.0)), 0.006, tile)


def metal():
    tile = 1.5
    vor = field('voro', 13, seed=1)
    vid = field('vid', 13, seed=1)
    dent = sstep(0.0, 0.62, vor)  # 0 at the cell centre
    sc1 = field('noise', 300, 5, seed=2, detail=2)
    sc2 = field('noise', 4, 300, seed=3, detail=2)
    wear = field('noise', 7, seed=4, detail=5)
    H = 0.35 + 0.45 * dent * (0.6 + 0.4 * vid) + 0.08 * (sc1 + sc2 - 1)
    L = (0.88 + 0.16 * dent * (0.5 + 0.5 * vid)) * (0.92 + 0.1 * (sc1 + sc2 - 1)) * (0.84 + 0.3 * wear)
    R = 0.45 + 0.35 * wear * (1 - dent) + 0.15 * np.abs(sc1 - sc2)
    pack('metal', norm(H), L, R, np.clip(0.6 + 0.5 * dent, 0, 1), 0.006, tile)


def cloth():
    tile = 0.8; t = 64
    fu = UU * t; fv = VV * t
    iu = np.floor(fu); iv = np.floor(fv)
    over = ((iu + iv) % 2) == 0
    pu = fu - iu; pv = fv - iv
    warp = 0.5 + 0.5 * np.sin(math.pi * pu)   # thread running along v
    weft = 0.5 + 0.5 * np.sin(math.pi * pv)
    H = np.where(over, 0.55 + 0.4 * warp * (0.6 + 0.4 * np.sin(math.pi * pv)), 0.35 + 0.4 * weft * (0.6 + 0.4 * np.sin(math.pi * pu)))
    slub = field('noise', 60, 8, seed=1, detail=3)
    slub2 = field('noise', 8, 60, seed=2, detail=3)
    thr = np.where(over, slub, slub2)
    fuzz = field('noise', 200, seed=3, detail=2)
    L = (0.62 + 0.5 * H) * (0.8 + 0.4 * thr) * (0.92 + 0.16 * fuzz)
    R = 0.9 - 0.1 * thr
    pack('cloth', norm(H), L, R, np.clip(0.55 + 0.5 * H, 0, 1), 0.004, tile)


ALL = ['stone', 'rock', 'wood', 'shingle', 'thatch', 'turf', 'marble', 'metal', 'cloth']
for name in (only or ALL):
    globals()[name]()
print('[tex] done', flush=True)
