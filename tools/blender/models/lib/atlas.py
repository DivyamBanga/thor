"""UV packing, texture rasterisation by inverse mapping, procedural noise, PNG writing."""
import numpy as np, zlib, struct, time

# ------------------------------------------------------------------ colour helpers
def hexc(h):
    h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])

def mix(a, b, t):
    t = np.asarray(t)
    return a + (b - a) * (t[..., None] if t.ndim and np.ndim(a) > t.ndim - 0 else t)

def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

# ------------------------------------------------------------------ noise
def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + iz.astype(np.int64) * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF).astype(np.float32) / float(0xFFFFFF)

def vnoise(x, y, z=None, seed=0):
    """value noise in [0,1]; x,y,(z) arrays"""
    if z is None: z = np.zeros_like(x)
    ix = np.floor(x); iy = np.floor(y); iz = np.floor(z)
    fx = (x - ix).astype(np.float32); fy = (y - iy).astype(np.float32); fz = (z - iz).astype(np.float32)
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz)
    def h(a, b, c): return _hash(ix + a, iy + b, iz + c, seed)
    x00 = h(0, 0, 0) * (1 - fx) + h(1, 0, 0) * fx
    x10 = h(0, 1, 0) * (1 - fx) + h(1, 1, 0) * fx
    x01 = h(0, 0, 1) * (1 - fx) + h(1, 0, 1) * fx
    x11 = h(0, 1, 1) * (1 - fx) + h(1, 1, 1) * fx
    return (x00 * (1 - fy) + x10 * fy) * (1 - fz) + (x01 * (1 - fy) + x11 * fy) * fz

def vnoise2(x, y, seed=0):
    ix = np.floor(x); iy = np.floor(y)
    fx = (x - ix).astype(np.float32); fy = (y - iy).astype(np.float32)
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    z = np.zeros_like(ix)
    a = _hash(ix, iy, z, seed); b = _hash(ix + 1, iy, z, seed); c = _hash(ix, iy + 1, z, seed); d = _hash(ix + 1, iy + 1, z, seed)
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def fbm(x, y, z=None, oct=4, seed=0, lac=2.0, gain=0.5):
    a = 1.0; s = 0.0; tot = 0.0
    for o in range(oct):
        s = s + a * (vnoise(x, y, z, seed + o * 11) if z is not None else vnoise2(x, y, seed + o * 11))
        tot += a; a *= gain; x = x * lac; y = y * lac
        if z is not None: z = z * lac
    return s / tot

def hash1(a, seed=0):
    a = np.asarray(a)
    return _hash(np.floor(a), np.zeros_like(a), np.zeros_like(a), seed)

# ------------------------------------------------------------------ PNG
def write_png(path, arr):
    """arr (h,w,3|4) float 0..1 or uint8; row 0 = bottom of the UV space, so flip when writing."""
    if arr.dtype != np.uint8: arr = (np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)
    arr = arr[::-1]
    h, w, c = arr.shape
    raw = b''.join(b'\x00' + arr[y].tobytes() for y in range(h))
    def chunk(t, d):
        c_ = struct.pack('>I', len(d)) + t + d
        return c_ + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2 if c == 3 else 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b'')
    open(path, 'wb').write(png)

# ------------------------------------------------------------------ packing / rasterising
class Atlas:
    def __init__(self, geo, size=2048, ppm=None, margin=6, fill=0.92):
        self.geo, self.S, self.margin = geo, size, margin
        self.ppm = ppm
        self._layout()

    def _layout(self):
        S, m = self.S, self.margin
        cs = self.geo.chunks
        for c in cs:
            P = c.P
            du = np.linalg.norm(P[:, 1:] - P[:, :-1], axis=2)   # (nv, nu-1)
            dv = np.linalg.norm(P[1:] - P[:-1], axis=2)         # (nv-1, nu)
            c.U = np.concatenate([[0], np.cumsum(du.mean(0))]); c.Vv = np.concatenate([[0], np.cumsum(dv.mean(1))])
            c.Wm = max(c.U[-1], 1e-4); c.Hm = max(c.Vv[-1], 1e-4)
        def try_pack(ppm):
            items = []
            for k, c in enumerate(cs):
                w = max(3, int(np.ceil(c.Wm * ppm * c.dens))); h = max(3, int(np.ceil(c.Hm * ppm * c.dens)))
                items.append((k, w, h))
            order = sorted(items, key=lambda t: -t[2])
            x = y = rowh = 0; pos = {}
            for k, w, h in order:
                if w + 2 * m > S or h + 2 * m > S: return None
                if x + w + 2 * m > S:
                    x = 0; y += rowh; rowh = 0
                if y + h + 2 * m > S: return None
                pos[k] = (x + m, y + m, w, h)
                x += w + 2 * m; rowh = max(rowh, h + 2 * m)
            return pos
        if self.ppm: lo = self.ppm; pos = try_pack(lo)
        else:
            lo, hi = 20.0, 3000.0; pos = None
            for _ in range(22):
                mid = (lo + hi) / 2; r = try_pack(mid)
                if r: lo, pos = mid, r
                else: hi = mid
            pos = try_pack(lo)
        assert pos, 'atlas pack failed'
        self.ppm = lo; self.pos = pos
        for k, c in enumerate(cs):
            c.rect = pos[k]
        # per-chunk-vertex UVs (flattened like Geo.assemble ordering)
        uv = []
        for k, c in enumerate(cs):
            x0, y0, w, h = c.rect
            u = (x0 + c.U / c.Wm * w) / S; v = (y0 + c.Vv / c.Hm * h) / S
            uu = np.broadcast_to(u[None, :], (c.nv, c.nu)); vv = np.broadcast_to(v[:, None], (c.nv, c.nu))
            uv.append(np.stack([uu, vv], -1).reshape(-1, 2))
        self.uv = np.concatenate(uv)
        area = sum(c.rect[2] * c.rect[3] for c in cs) / (S * S)
        print(f'atlas: {len(cs)} islands, {self.ppm:.0f} px/m, fill {area*100:.0f}%')

    def rasterise(self):
        """Per covered pixel maps. Returns dict of flat arrays plus 'pix' (flat index y*S+x)."""
        S = self.S
        pix, cols = [], {k: [] for k in ('P', 'N', 'pa', 'pb', 'reg', 'cid', 'um', 'vm', 'W', 'H', 'tag')}
        Nall = self.geo.N
        off = 0
        for k, c in enumerate(self.geo.chunks):
            x0, y0, w, h = c.rect
            xs = (np.arange(w) + 0.5) / w * c.Wm; ys = (np.arange(h) + 0.5) / h * c.Hm
            jf = np.interp(xs, c.U, np.arange(c.nu)); if_ = np.interp(ys, c.Vv, np.arange(c.nv))
            j0 = np.minimum(jf.astype(int), c.nu - 2); i0 = np.minimum(if_.astype(int), c.nv - 2)
            tj = (jf - j0)[None, :, None]; ti = (if_ - i0)[:, None, None]
            def bil(A):
                A = np.asarray(A)
                if A.ndim == 2: A = A[..., None]
                a = A[i0][:, j0]; b = A[i0][:, j0 + 1]; cc = A[i0 + 1][:, j0]; d = A[i0 + 1][:, j0 + 1]
                return (a * (1 - tj) + b * tj) * (1 - ti) + (cc * (1 - tj) + d * tj) * ti
            Nc = Nall[off:off + c.nv * c.nu].reshape(c.nv, c.nu, 3)
            Pm = bil(c.P); Nm = bil(Nc)
            # ids
            gx, gy = np.meshgrid(np.arange(w), np.arange(h))
            flat = ((y0 + gy) * S + (x0 + gx)).ravel()
            pix.append(flat)
            cols['P'].append(Pm.reshape(-1, 3)); cols['N'].append(Nm.reshape(-1, 3))
            cols['pa'].append(bil(c.pa).reshape(-1)); cols['pb'].append(bil(c.pb).reshape(-1))
            cols['reg'].append(np.full(w * h, c.region)); cols['tag'].append(np.full(w * h, c.tag)); cols['cid'].append(np.full(w * h, k))
            cols['um'].append(np.broadcast_to(xs[None, :], (h, w)).ravel()); cols['vm'].append(np.broadcast_to(ys[:, None], (h, w)).ravel())
            cols['W'].append(np.full(w * h, c.Wm)); cols['H'].append(np.full(w * h, c.Hm))
            off += c.nv * c.nu
        out = {k: np.concatenate(v) for k, v in cols.items()}
        out['pix'] = np.concatenate(pix)
        return out

def dilate(img, covered, iters=10):
    """fill uncovered pixels from neighbours (img (S,S,c), covered (S,S) bool)"""
    img = img.copy(); cov = covered.copy()
    for _ in range(iters):
        if cov.all(): break
        new = cov.copy()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            sh = np.roll(np.roll(cov, dy, 0), dx, 1); sv = np.roll(np.roll(img, dy, 0), dx, 1)
            take = sh & ~new
            img[take] = sv[take]; new |= take
        cov = new
    return img

def normal_from_height(h, mpt, strength=1.0):
    """h (S,S) in metres, mpt = metres per texel. Tangent-space normal, +Y = up in image (V) axis."""
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * mpt)
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * mpt)
    n = np.stack([-gx * strength, -gy * strength, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5

def bake_maps(atlas, evalfn, log=True):
    """evalfn(region_id, ctx dict) -> dict(color (n,3), rough (n), metal (n), height (n) in metres).
    Returns dict of (S,S,.) float32 arrays: albedo, rough, metal, height, covered"""
    t0 = time.time()
    S = atlas.S
    M = atlas.rasterise()
    n = len(M['pix'])
    alb = np.zeros((n, 3), np.float32); rough = np.full(n, 0.6, np.float32); metal = np.zeros(n, np.float32); hgt = np.zeros(n, np.float32)
    for r in np.unique(M['reg']):
        sel = np.nonzero(M['reg'] == r)[0]
        ctx = {k: (M[k][sel] if k != 'pix' else None) for k in M}
        o = evalfn(int(r), ctx)
        alb[sel] = o['color']; rough[sel] = o['rough']; metal[sel] = o['metal']; hgt[sel] = o['height']
        if log: print(f'  region {r}: {len(sel)} px  ({time.time()-t0:.1f}s)')
    covered = np.zeros(S * S, bool); covered[M['pix']] = True
    out = {}
    for name, arr in (('albedo', alb), ('rough', rough), ('metal', metal), ('height', hgt)):
        img = np.zeros((S * S, arr.shape[1] if arr.ndim > 1 else 1), np.float32)
        img[M['pix']] = arr.reshape(n, -1)
        out[name] = dilate(img.reshape(S, S, -1), covered.reshape(S, S))
    out['covered'] = covered.reshape(S, S)
    out['maps'] = M
    return out
