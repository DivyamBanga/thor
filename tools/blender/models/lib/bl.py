"""Blender-side helpers: scene reset, mesh from Geo, materials, AO bake, rig, glTF export."""
import bpy, numpy as np, os, math

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def to_b(a):
    a = np.asarray(a, float)
    return np.stack([a[..., 0], -a[..., 2], a[..., 1]], -1)

USED = {}

def make_object(name, geo, atlas, mats=None, chunk_filter=None, slot_of_chunk=None, offset=(0, 0, 0)):
    """Mesh from the (sub)set of chunks passing chunk_filter(chunk_index). slot_of_chunk(k)->material slot."""
    F = geo.F; keep = np.ones(len(F), bool)
    if chunk_filter is not None:
        keep = np.array([chunk_filter(k) for k in range(len(geo.chunks))])[geo.Fc]
    F = F[keep]; Fc = geo.Fc[keep]
    used = np.unique(F); remap = -np.ones(len(geo.V), int); remap[used] = np.arange(len(used))
    F = remap[F]
    me = bpy.data.meshes.new(name)
    V = to_b(geo.V[used] + np.asarray(offset, float))
    me.from_pydata(V.tolist(), [], F.tolist())
    me.update()
    uv = me.uv_layers.new(name='UVMap')
    uv.data.foreach_set('uv', atlas.uv[used][F.ravel()].astype(np.float32).ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    me.normals_split_custom_set_from_vertices(to_b(geo.N[used]).tolist())
    if mats:
        for m in mats: me.materials.append(m)
        if slot_of_chunk: me.polygons.foreach_set('material_index', np.array([slot_of_chunk(k) for k in Fc], np.int32))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    USED[name] = used
    return ob

def load_img(path, name, srgb):
    img = bpy.data.images.load(path, check_existing=False)
    img.name = name
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    return img

def pbr_material(name, base, normal=None, orm=None, normal_strength=1.0, emissive=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    if base:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = base; t.location = (-600, 300)
        nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
    if normal:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = normal; t.location = (-600, 0)
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = normal_strength
        nt.links.new(t.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if orm:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = orm; t.location = (-900, -300)
        sep = nt.nodes.new('ShaderNodeSeparateColor'); sep.location = (-600, -300)
        nt.links.new(t.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
        grp = bpy.data.node_groups.get('glTF Material Output')
        if not grp:
            grp = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
            grp.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        g = nt.nodes.new('ShaderNodeGroup'); g.node_tree = grp; g.location = (-300, -400)
        nt.links.new(sep.outputs['Red'], g.inputs['Occlusion'])
    if emissive:
        bsdf.inputs['Emission Color'].default_value = (*emissive, 1); bsdf.inputs['Emission Strength'].default_value = 1.0
    return m

def bake_ao(objs, size, dist=0.25, samples=32, margin=8):
    """Cycles AO bake into the objects' UV layout (all selected objects share one image).
    returns (size,size) float array, row 0 = bottom."""
    objs = objs if isinstance(objs, (list, tuple)) else [objs]
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = False
    sc.cycles.bake_type = 'AO'
    if not sc.world: sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = dist
    img = bpy.data.images.new('ao_bake', size, size, alpha=False, float_buffer=True)
    m = bpy.data.materials.new('aobake'); m.use_nodes = True
    tn = m.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = img
    m.node_tree.nodes.active = tn
    old = {}
    for ob in objs:
        old[ob.name] = list(ob.data.materials); ob.data.materials.clear(); ob.data.materials.append(m)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objs: ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type='AO', margin=margin, margin_type='EXTEND')
    arr = np.empty(size * size * 4, np.float32); img.pixels.foreach_get(arr)
    for ob in objs:
        ob.data.materials.clear()
        for o in old[ob.name]: ob.data.materials.append(o)
    return arr.reshape(size, size, 4)[..., 0].copy()

# ------------------------------------------------------------------ rig
def make_armature(joints, parents, tails=None):
    """joints: name -> three-coord head. parents: name -> parent name|None."""
    arm = bpy.data.armatures.new('Armature')
    ob = bpy.data.objects.new('Armature', arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    kids = {}
    for n, p in parents.items(): kids.setdefault(p, []).append(n)
    for n, h in joints.items():
        b = arm.edit_bones.new(n)
        b.head = to_b(h)
        if tails and n in tails: t = np.asarray(tails[n], float)
        elif n in kids: t = np.asarray(joints[kids[n][0]], float)
        else: t = np.asarray(h, float) + np.array([0, -0.08, 0])
        if np.linalg.norm(t - np.asarray(h)) < 0.02: t = np.asarray(h) + np.array([0, 0.05, 0])
        b.tail = to_b(t)
        eb[n] = b
    for n, p in parents.items():
        if p: eb[n].parent = eb[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob

def bind(ob, arm, W, names):
    """W (V, nb) weights; keep top 4, normalise, write vertex groups."""
    for n in names: ob.vertex_groups.new(name=n)
    W = np.asarray(W)
    top = np.argsort(-W, axis=1)[:, :4]
    for v in range(len(W)):
        ws = W[v, top[v]]; ws = np.where(ws < 0.01, 0, ws); s = ws.sum()
        if s <= 0: ws = np.array([1, 0, 0, 0.0]); s = 1
        ws = ws / s
        for k in range(4):
            if ws[k] > 0: ob.vertex_groups[int(top[v, k])].add([v], float(ws[k]), 'REPLACE')
    ob.parent = arm
    mod = ob.modifiers.new('Armature', 'ARMATURE'); mod.object = arm

def export_glb(path, objs, skins=False, extra=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=False, export_animations=False,
              export_skins=skins, export_yup=True, export_normals=True, export_texcoords=True, export_materials='EXPORT',
              export_cameras=False, export_lights=False)
    if extra: kw.update(extra)
    bpy.ops.export_scene.gltf(**kw)
