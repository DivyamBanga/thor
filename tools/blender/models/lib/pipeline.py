"""Geo -> atlas textures -> Blender mesh -> AO bake -> material -> (rig) -> GLB."""
import os, sys, time, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import bl, atlas as A

def textures(geo, evalfn, size, outdir, name, ppm=None, margin=6, normal_strength=1.0, ao_dist=0.2, ao_samples=24, bake=True,
             obj_factory=None, aoscale=1.0):
    """Builds PNGs name_basecolor/normal/orm.png in outdir. Returns (atlas, object-without-material for AO)"""
    geo.assemble()
    at = A.Atlas(geo, size, ppm=ppm, margin=margin)
    t0 = time.time()
    maps = A.bake_maps(at, evalfn)
    print(f'texture eval {time.time()-t0:.1f}s')
    mpt = 1.0 / at.ppm
    # note: islands may be scaled by chunk.dens -> metres per texel differs; height is stored in metres so gradient uses per-pixel density
    dens = np.ones(size * size, np.float32)
    for c in geo.chunks:
        x0, y0, w, h = c.rect
        dens.reshape(size, size)[y0:y0 + h, x0:x0 + w] = c.dens
    dens = dens.reshape(size, size)
    dens = A.dilate(dens[..., None], maps['covered'])[..., 0]
    h = maps['height'][..., 0]
    nm = A.normal_from_height(h, mpt / dens, normal_strength)
    ao = np.ones((size, size), np.float32)
    ob = obj_factory(at)
    if bake:
        t0 = time.time()
        ao = bl.bake_ao(ob, size, dist=ao_dist, samples=ao_samples)
        print(f'ao bake {time.time()-t0:.1f}s')
        ao = np.clip(1 - (1 - ao) * aoscale, 0, 1)
    orm = np.stack([ao, maps['rough'][..., 0], maps['metal'][..., 0]], -1)
    os.makedirs(outdir, exist_ok=True)
    paths = {}
    for k, arr in (('basecolor', maps['albedo']), ('normal', nm), ('orm', orm)):
        p = os.path.join(outdir, f'{name}_{k}.png'); A.write_png(p, arr); paths[k] = p
    return at, paths
