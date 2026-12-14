"""Numpy geometry kit. All coordinates are three.js style (x right, y up, character faces -z).
Every surface is a rectilinear grid chunk (nv rows x nu cols), which keeps UV islands rectangular
and lets the texture rasteriser sample them by inverse mapping."""
import numpy as np

def nrm(v, eps=1e-12):
    l = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(l, eps)

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def catmull(pts, n):
    """Centripetal-ish uniform Catmull-Rom through pts (k,d) -> n samples."""
    pts = np.asarray(pts, float)
    k = len(pts)
    if k == 2:
        t = np.linspace(0, 1, n)[:, None]
        return pts[0] * (1 - t) + pts[1] * t
    ext = np.vstack([2 * pts[0] - pts[1], pts, 2 * pts[-1] - pts[-2]])
    s = np.linspace(0, k - 1, n)
    i = np.minimum(s.astype(int), k - 2)
    t = (s - i)[:, None]
    p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t ** 2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)

def table(rows):
    """rows: list of [y, a, b, ...]. returns f(y)->array of the remaining columns, Catmull-Rom smooth."""
    r = np.asarray(rows, float)
    def f(y):
        y = np.atleast_1d(np.asarray(y, float))
        out = np.empty((len(y), r.shape[1] - 1))
        yc = np.clip(y, r[0, 0], r[-1, 0])
        i = np.clip(np.searchsorted(r[:, 0], yc, side='right') - 1, 0, len(r) - 2)
        t = ((yc - r[i, 0]) / (r[i + 1, 0] - r[i, 0]))[:, None]
        p1 = r[i, 1:]; p2 = r[i + 1, 1:]
        p0 = r[np.maximum(i - 1, 0), 1:]; p3 = r[np.minimum(i + 2, len(r) - 1), 1:]
        out = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t ** 2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)
        return out
    return f

def rotmat(axis, ang):
    a = nrm(np.asarray(axis, float)); c, s = np.cos(ang), np.sin(ang)
    x, y, z = a
    return np.array([[c + x*x*(1-c), x*y*(1-c) - z*s, x*z*(1-c) + y*s],
                     [y*x*(1-c) + z*s, c + y*y*(1-c), y*z*(1-c) - x*s],
                     [z*x*(1-c) - y*s, z*y*(1-c) + x*s, c + z*z*(1-c)]])

def frame_from(axis, ref=(0, 0, -1)):
    """orthonormal (n, b) perpendicular to axis"""
    a = nrm(np.asarray(axis, float)); r = np.asarray(ref, float)
    if abs(np.dot(a, nrm(r))) > 0.95: r = np.array([1.0, 0, 0])
    n = nrm(r - a * np.dot(r, a)); b = np.cross(a, n)
    return n, b

class Chunk:
    pass

class Geo:
    def __init__(self):
        self.chunks = []

    # ---------------------------------------------------------------- core
    def grid(self, P, wrap=False, region=0, part='', pa=None, pb=None, hint=None, sgn=None, name='',
             dens=1.0, island=None, tag=0):
        """P: (nv, nu, 3). wrap: columns close into a ring (seam column is duplicated here).
        pa/pb: optional (nv, nu) per-vertex params handed to the texture functions."""
        P = np.asarray(P, float)
        nv, nu = P.shape[:2]
        if pa is None: pa = np.repeat(np.linspace(0, 1, nv)[:, None], nu, 1)
        pbn = pb is None
        if pbn: pb = np.repeat(np.linspace(0, 1, nu, endpoint=not wrap)[None, :], nv, 0)
        pa = np.asarray(pa, float); pb = np.asarray(pb, float)
        if wrap:
            P = np.concatenate([P, P[:, :1]], 1); pa = np.concatenate([pa, pa[:, :1]], 1)
            pb = np.concatenate([pb, (np.ones((nv, 1)) if pbn else pb[:, :1])], 1)
            nu += 1
        c = Chunk()
        c.P, c.wrap, c.region, c.part, c.name, c.dens, c.tag = P, wrap, region, part, name or part, dens, tag
        c.pa, c.pb = pa, pb
        c.nv, c.nu = nv, nu
        # face normals (raw) to pick orientation
        dj = P[:-1, 1:] - P[:-1, :-1] + P[1:, 1:] - P[1:, :-1]
        di = P[1:, :-1] - P[:-1, :-1] + P[1:, 1:] - P[:-1, 1:]
        fn = np.cross(dj, di)
        cen = (P[:-1, :-1] + P[1:, 1:]) * 0.5
        if sgn is None:
            if hint is not None:
                sgn = 1 if np.sum(fn * np.asarray(hint, float)) >= 0 else -1
            else:
                if wrap: ref = P[:, :-1].mean(1)[:, None, :]; ref = (ref[:-1] + ref[1:]) * 0.5
                else: ref = P.reshape(-1, 3).mean(0)
                sgn = 1 if np.sum(fn * (cen - ref)) >= 0 else -1
        c.sgn = sgn
        self.chunks.append(c)
        return c

    # ---------------------------------------------------------------- primitives
    def loft(self, rings, **kw):
        """rings: sequence of (n,3) closed cross-sections (same n)."""
        return self.grid(np.stack([np.asarray(r, float) for r in rings]), wrap=True, **kw)

    def tube(self, path, radii, nu=8, n=None, cap0=True, cap1=True, twist=0.0, wobble=None, **kw):
        """Tube along a Catmull-Rom path. radii: scalar, list of scalars or list of (a,b) (ellipse)
        at the control points. n: samples along the path. twist: total radians of twist."""
        path = np.asarray(path, float)
        n = n or max(4, len(path) * 3)
        pts = catmull(path, n)
        k = len(path)
        r = np.asarray(radii, float)
        if r.ndim == 0: r = np.full((k, 2), float(r))
        elif r.ndim == 1: r = np.stack([r, r], 1) if len(r) == k else np.stack([np.interp(np.linspace(0, 1, k), np.linspace(0, 1, len(r)), r)] * 2, 1)
        rr = catmull(r, n)
        tg = nrm(np.gradient(pts, axis=0))
        # parallel transport frames
        e1, _ = frame_from(tg[0])
        F = []
        for i in range(n):
            if i > 0:
                ax = np.cross(tg[i - 1], tg[i]); s = np.linalg.norm(ax)
                if s > 1e-9: e1 = rotmat(ax, np.arctan2(s, np.dot(tg[i - 1], tg[i]))) @ e1
            e1 = nrm(e1 - tg[i] * np.dot(e1, tg[i]))
            F.append((e1, np.cross(tg[i], e1)))
        ang = np.linspace(0, 2 * np.pi, nu, endpoint=False)
        rings = []
        for i in range(n):
            e1, e2 = F[i]
            a = ang + twist * i / (n - 1)
            w = 1.0 if wobble is None else wobble(i / (n - 1), a)
            rings.append(pts[i] + (e1[None] * (np.cos(a) * rr[i, 0] * w)[:, None] + e2[None] * (np.sin(a) * rr[i, 1] * w)[:, None]))
        out = []
        if cap0:
            c0 = pts[0] - tg[0] * rr[0].mean() * 0.35
            out = [np.repeat(c0[None], nu, 0), pts[0][None] + (rings[0] - pts[0][None]) * 0.72 - tg[0] * rr[0].mean() * 0.18]
        out += rings
        if cap1:
            c1 = pts[-1] + tg[-1] * rr[-1].mean() * 0.35
            out += [pts[-1][None] + (rings[-1] - pts[-1][None]) * 0.72 + tg[-1] * rr[-1].mean() * 0.18, np.repeat(c1[None], nu, 0)]
        P = np.stack(out)
        nvp = len(out); off0 = 2 if cap0 else 0
        pa = np.zeros((nvp, nu)); 
        s_ = np.linspace(0, 1, n)
        pa[off0:off0 + n] = s_[:, None]
        if cap0: pa[:off0] = 0
        if cap1: pa[off0 + n:] = 1
        return self.grid(P, wrap=True, pa=pa, **kw)

    def superq(self, center, half, power=2.0, rot=None, nlat=10, nlon=16, ypole=1, **kw):
        """Superellipsoid; half = (a,b,c) half extents along local x,y,z; rot 3x3 local->world."""
        phi = np.linspace(-np.pi / 2, np.pi / 2, nlat + 1)   # latitude along local y
        th = np.linspace(0, 2 * np.pi, nlon, endpoint=False)
        e = 2.0 / power
        sp = lambda x: np.sign(x) * np.abs(x) ** e
        cp = sp(np.cos(phi))[:, None]; sy = sp(np.sin(phi))[:, None]
        x = half[0] * cp * sp(np.cos(th))[None]; z = half[2] * cp * sp(np.sin(th))[None]
        y = np.repeat(half[1] * sy, nlon, 1)
        P = np.stack([x, y, z], -1)
        if rot is not None: P = P @ np.asarray(rot).T
        P = P + np.asarray(center, float)
        return self.grid(P, wrap=True, **kw)

    def lathe(self, origin, axis, prof, nu=16, scale_xz=(1, 1), **kw):
        """Revolve profile [(h, r), ...] (Catmull-Rom smoothed by caller) around axis from origin."""
        a = nrm(np.asarray(axis, float)); n, b = frame_from(a)
        ang = np.linspace(0, 2 * np.pi, nu, endpoint=False)
        rings = []
        for h, r in prof:
            rings.append(np.asarray(origin, float) + a * h + r * (n[None] * np.cos(ang)[:, None] * scale_xz[0] + b[None] * np.sin(ang)[:, None] * scale_xz[1]))
        return self.loft(rings, **kw)

    def sheet(self, f, nv, nu, wrap=False, **kw):
        """f(u, v) -> (...,3) with u,v arrays of shape (nv, nu); u across columns, v down rows."""
        u = np.linspace(0, 1, nu, endpoint=not wrap)[None, :].repeat(nv, 0)
        v = np.linspace(0, 1, nv)[:, None].repeat(nu, 1)
        return self.grid(f(u, v), wrap=wrap, **kw)

    # ---------------------------------------------------------------- assemble
    def assemble(self):
        V, N, F, reg, part, pa, pb, cid, ci, Fc = [], [], [], [], [], [], [], [], [], []
        off = 0
        for k, c in enumerate(self.chunks):
            nv, nu = c.nv, c.nu
            idx = np.arange(nv * nu).reshape(nv, nu)
            a, b, cc, d = idx[:-1, :-1].ravel(), idx[:-1, 1:].ravel(), idx[1:, 1:].ravel(), idx[1:, :-1].ravel()
            Pf = c.P.reshape(-1, 3)
            # split on the shorter diagonal
            d1 = np.linalg.norm(Pf[a] - Pf[cc], axis=1); d2 = np.linalg.norm(Pf[b] - Pf[d], axis=1)
            t1 = np.where((d1 <= d2)[:, None], np.stack([a, b, cc], 1), np.stack([a, b, d], 1))
            t2 = np.where((d1 <= d2)[:, None], np.stack([a, cc, d], 1), np.stack([b, cc, d], 1))
            T = np.concatenate([t1, t2])
            if c.sgn < 0: T = T[:, ::-1]
            # drop degenerate
            cr = np.cross(Pf[T[:, 1]] - Pf[T[:, 0]], Pf[T[:, 2]] - Pf[T[:, 0]])
            keep = np.linalg.norm(cr, axis=1) > 1e-10
            T = T[keep]; cr = cr[keep]
            # smooth normals merged by position within the chunk
            key = np.round(Pf * 2e4).astype(np.int64)
            _, inv = np.unique(key, axis=0, return_inverse=True)
            inv = inv.ravel()
            acc = np.zeros((inv.max() + 1, 3))
            for j in range(3): np.add.at(acc, inv[T[:, j]], cr)
            n_ = nrm(acc[inv])
            V.append(Pf); N.append(n_); F.append(T + off); Fc.append(np.full(len(T), k))
            reg.append(np.full(len(Pf), c.region)); part.append(np.full(len(Pf), k))
            pa.append(c.pa.reshape(-1)); pb.append(c.pb.reshape(-1)); cid.append(np.full(len(Pf), k))
            off += len(Pf)
        self.V = np.concatenate(V); self.N = np.concatenate(N); self.F = np.concatenate(F)
        self.reg = np.concatenate(reg); self.chunk_of = np.concatenate(part)
        self.pa = np.concatenate(pa); self.pb = np.concatenate(pb); self.Fc = np.concatenate(Fc)
        return self
