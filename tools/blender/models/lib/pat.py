"""Procedural pattern kit (numpy). Every function takes per-pixel arrays and returns arrays."""
import numpy as np
from atlas import vnoise, vnoise2, fbm, hash1, hexc, sstep

def L(a, b, t):
    """lerp colours a,b (3,) by t (n,)"""
    t = np.asarray(t, np.float32)[:, None]
    return np.asarray(a, np.float32)[None] * (1 - t) + np.asarray(b, np.float32)[None] * t

def col(h, n):
    return np.tile(hexc(h).astype(np.float32), (n, 1))

def fract(x): return x - np.floor(x)

def weave(um, vm, pitch=0.0045):
    """plain-weave height 0..1 along island axes (warp along v)"""
    return 0.5 + 0.5 * np.sin(um / pitch * np.pi * 2) * np.sin(vm / pitch * np.pi * 2)

def twill(um, vm, pitch=0.004):
    t = fract((um + vm) / pitch)
    return 0.5 + 0.5 * np.sin(t * np.pi * 2)

def scales(um, vm, W, w=0.034, h=0.034, over=0.6, seed=0):
    """Overlapping lamellar scales hanging downward; island v runs UP (rows built bottom to top).
    Returns height 0..1, shadow 0..1 (cast under the rim), rim highlight 0..1, per-scale random."""
    ncol = np.maximum(np.round(W / w), 4)
    cw = W / ncol
    y = vm / h
    row = np.floor(y); fy = y - row
    xA = um / cw + (row % 2) * 0.5; colA = np.floor(xA); fxA = xA - colA - 0.5
    rowB = row + 1
    xB = um / cw + (rowB % 2) * 0.5; colB = np.floor(xB); fxB = xB - colB - 0.5
    cB = np.sqrt(np.clip(1 - (2 * fxB) ** 2, 0, 1))
    rim_y = 1 - over * cB                       # fy of the rim edge of the scale above
    useB = fy >= rim_y
    fx = np.where(useB, fxB, fxA)
    dome = np.sqrt(np.clip(1 - (2 * fx) ** 2, 0, 1))
    dtop = np.where(useB, 2 - fy, 1 - fy)
    height = np.clip(dtop / (1 + over), 0, 1) * (0.72 + 0.28 * dome)
    dist = (rim_y - fy)                          # >0 below the rim edge (on the scale underneath)
    shadow = np.where(useB, 0.0, np.exp(-np.maximum(dist, 0) / 0.10)) * (cB > 0.05)
    rim = np.where(useB, np.exp(-np.maximum(fy - rim_y, 0) / 0.05), 0.0)
    side = np.clip((np.abs(2 * fx) - 0.82) * 6, 0, 1)
    rid = hash1((np.where(useB, rowB, row) * 131 + np.where(useB, colB, colA)) % 997.0, seed)
    return height.astype(np.float32), np.clip(shadow + side * 0.6, 0, 1), np.clip(rim, 0, 1), rid

def grain(P, sc=1.0, seed=0):
    """fine leather-like cellular grain 0..1"""
    n = vnoise(P[:, 0] * 380 * sc, P[:, 1] * 380 * sc, P[:, 2] * 380 * sc, seed)
    n2 = vnoise(P[:, 0] * 190 * sc, P[:, 1] * 190 * sc, P[:, 2] * 190 * sc, seed + 5)
    return np.abs(n - 0.5) * 2 * 0.5 + np.abs(n2 - 0.5) * 2 * 0.5

def stitches(um, vm, dist, pitch=0.0085, width=0.0016, length=0.0055):
    """dashed stitch line at distance `dist` from the vm=0 edge; returns mask 0..1"""
    line = np.abs(vm - dist) < width
    dash = fract(um / pitch) < (length / pitch)
    return (line & dash).astype(np.float32)

def streaks(um, vm, fu, fv, seed=0, oct=3):
    """anisotropic noise: thin along u, long along v (strands run along v)"""
    return fbm(um * fu, vm * fv, None, oct=oct, seed=seed, lac=2.1)

def gauss(x, c, s): return np.exp(-((x - c) / s) ** 2)

def ellipse_mask(dx, dy, rx, ry, soft=0.15):
    d = np.sqrt((dx / rx) ** 2 + (dy / ry) ** 2)
    return 1 - sstep(1 - soft, 1 + soft, d)
