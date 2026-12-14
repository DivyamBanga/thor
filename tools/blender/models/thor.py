"""Blender (headless) build of Thor. usage: blender -b --factory-startup --python thor.py -- <outdir> [--fast]"""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, 'lib'))
import numpy as np, bpy
import bl, pipeline
import thor_geo, thor_rig
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
outdir = os.path.abspath(args[0]) if args else os.path.join(HERE, 'out')
fast = '--fast' in args
SIZE = 1024 if fast else 2048
bl.reset()
g = thor_geo.build()
if fast:
    import thor_tex_flat as tex
else:
    import thor_tex as tex
holder = {}
def factory(at):
    ob = bl.make_object('thor', g, at); holder['ob'] = ob; return ob
at, paths = pipeline.textures(g, tex.evaluate, SIZE, outdir, 'thor', obj_factory=factory, bake=not fast, ao_dist=0.18, ao_samples=16 if fast else 40,
                              normal_strength=1.0)
ob = holder['ob']
tris = len(g.F)
print('TRIANGLES', tris, 'VERTS', len(g.V))
mat = bl.pbr_material('thor', bl.load_img(paths['basecolor'], 'thor_basecolor', True), bl.load_img(paths['normal'], 'thor_normal', False), bl.load_img(paths['orm'], 'thor_orm', False))
ob.data.materials.clear(); ob.data.materials.append(mat)
W = thor_rig.all_weights(g)[bl.USED['thor']]
arm = bl.make_armature(thor_rig.JOINTS, thor_rig.PARENTS)
bl.bind(ob, arm, W, thor_rig.NAMES)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(outdir, 'thor.blend'))
bl.export_glb(os.path.join(outdir, 'thor_raw.glb'), [ob, arm], skins=True)
import json
json.dump(dict(joints={k: list(v) for k, v in thor_rig.JOINTS.items()}, parents=thor_rig.PARENTS), open(os.path.join(outdir, 'thor_joints.json'), 'w'))
print('EXPORTED')
