# Chambres Alcôve : modélisation et rendu photoréaliste (Blender / Cycles) en panoramas 360°
# Utilisation : pip install bpy, placez les textures et modèles .glb dans tools/assets, puis
#   python tools/chambres_blender.py suite entree,fenetre,salon public/img/chambres 3072 10
import bpy, bmesh, math, sys, os, random
from mathutils import Vector

ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets', '')
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
TYPE = args[0] if args else 'classique'
VIEWS = args[1].split(',') if len(args) > 1 else ['entree']
OUT = args[2] if len(args) > 2 else 'public/img/chambres'
RES = int(args[3]) if len(args) > 3 else 2048
SPP = int(args[4]) if len(args) > 4 else 48
os.makedirs(OUT, exist_ok=True)
random.seed(7)

L = {
    'classique': dict(W=5.2, D=6.2, H=3.0, acc=(0.18, 0.43, 0.66), rug='rug_blue', art='art_blue', bed=1.8, wall=(0.93, 0.91, 0.87)),
    'deluxe': dict(W=6.2, D=7.0, H=3.1, acc=(0.18, 0.43, 0.66), rug='rug_blue', art='art_blue', bed=2.0, wall=(0.92, 0.91, 0.89), balcony=1.6),
    'suite': dict(W=8.4, D=8.0, H=3.3, acc=(0.72, 0.56, 0.33), rug='rug_gold', art='art_gold', bed=2.0, wall=(0.94, 0.90, 0.84), lounge=True, balcony=1.8),
    'penthouse': dict(W=10.0, D=9.0, H=3.6, acc=(0.43, 0.35, 0.66), rug='rug_violet', art='art_violet', bed=2.1, wall=(0.91, 0.90, 0.92), lounge=True, glass=True, balcony=4.5),
}[TYPE]
W, D, H = L['W'], L['D'], L['H']

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

# ---------------------------------------------------------------- matériaux
def mat(name, color=(0.8, 0.8, 0.8), rough=0.5, metal=0.0, **kw):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    for k, v in kw.items():
        if k in b.inputs: b.inputs[k].default_value = v
    return m

def tex_mat(name, img, rough=0.6, scale=(1, 1), bump=None, roughimg=None, bump_strength=0.15):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (scale[0], scale[1], 1)
    nt.links.new(tc.outputs['UV'], mp.inputs['Vector'])
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(ASSETS + img)
    nt.links.new(mp.outputs['Vector'], t.inputs['Vector']); nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough
    if roughimg:
        r = nt.nodes.new('ShaderNodeTexImage'); r.image = bpy.data.images.load(ASSETS + roughimg); r.image.colorspace_settings.name = 'Non-Color'
        nt.links.new(mp.outputs['Vector'], r.inputs['Vector'])
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = .25; mr.inputs['To Max'].default_value = .7
        nt.links.new(r.outputs['Color'], mr.inputs['Value']); nt.links.new(mr.outputs['Result'], b.inputs['Roughness'])
    if bump:
        bt = nt.nodes.new('ShaderNodeTexImage'); bt.image = bpy.data.images.load(ASSETS + bump); bt.image.colorspace_settings.name = 'Non-Color'
        nt.links.new(mp.outputs['Vector'], bt.inputs['Vector'])
        bn = nt.nodes.new('ShaderNodeBump'); bn.inputs['Strength'].default_value = bump_strength
        nt.links.new(bt.outputs['Color'], bn.inputs['Height']); nt.links.new(bn.outputs['Normal'], b.inputs['Normal'])
    return m

def plaster(name, color):
    m = mat(name, color, 0.9)
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 60; n.inputs['Detail'].default_value = 8
    bn = nt.nodes.new('ShaderNodeBump'); bn.inputs['Strength'].default_value = 0.04
    nt.links.new(n.outputs['Fac'], bn.inputs['Height']); nt.links.new(bn.outputs['Normal'], b.inputs['Normal'])
    return m

def fabric(name, color, rough=0.95, sheen=0.6):
    m = mat(name, color, rough)
    b = m.node_tree.nodes['Principled BSDF']
    for k in ('Sheen Weight', 'Sheen'):
        if k in b.inputs: b.inputs[k].default_value = sheen
    nt = m.node_tree
    w = nt.nodes.new('ShaderNodeTexWave'); w.inputs['Scale'].default_value = 400; w.wave_type = 'BANDS'
    bn = nt.nodes.new('ShaderNodeBump'); bn.inputs['Strength'].default_value = 0.03
    nt.links.new(w.outputs['Fac'], bn.inputs['Height']); nt.links.new(bn.outputs['Normal'], b.inputs['Normal'])
    return m

def emit(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*color, 1); e.inputs['Strength'].default_value = strength
    o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0])
    return m

def glass(name):
    # verre transparent aux rayons d'ombre : la lumière du soleil entre dans la pièce
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    g = nt.nodes.new('ShaderNodeBsdfGlass'); g.inputs['Roughness'].default_value = 0.0
    t = nt.nodes.new('ShaderNodeBsdfTransparent')
    lp = nt.nodes.new('ShaderNodeLightPath')
    mx = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(lp.outputs['Is Shadow Ray'], mx.inputs['Fac']); nt.links.new(g.outputs[0], mx.inputs[1]); nt.links.new(t.outputs[0], mx.inputs[2])
    mx2 = nt.nodes.new('ShaderNodeMixShader'); mx2.inputs['Fac'].default_value = 0.85
    nt.links.new(mx.outputs[0], mx2.inputs[1]); nt.links.new(t.outputs[0], mx2.inputs[2])
    o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(mx2.outputs[0], o.inputs[0])
    return m

def sheer(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    tr = nt.nodes.new('ShaderNodeBsdfTranslucent'); tr.inputs['Color'].default_value = (0.98, 0.95, 0.9, 1)
    tp = nt.nodes.new('ShaderNodeBsdfTransparent')
    df = nt.nodes.new('ShaderNodeBsdfDiffuse'); df.inputs['Color'].default_value = (0.95, 0.92, 0.86, 1)
    a = nt.nodes.new('ShaderNodeMixShader'); a.inputs['Fac'].default_value = 0.55
    nt.links.new(tr.outputs[0], a.inputs[1]); nt.links.new(tp.outputs[0], a.inputs[2])
    b = nt.nodes.new('ShaderNodeMixShader'); b.inputs['Fac'].default_value = 0.3
    nt.links.new(a.outputs[0], b.inputs[1]); nt.links.new(df.outputs[0], b.inputs[2])
    o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(b.outputs[0], o.inputs[0])
    return m

M = {
    'floor': tex_mat('parquet', 'hardwood2_diffuse.jpg', 0.45, (1.0, 1.0), bump='hardwood2_bump.jpg', roughimg='hardwood2_roughness.jpg', bump_strength=0.08),
    'wall': plaster('enduit', L['wall']),
    'accent': plaster('enduit_accent', tuple(c * 0.85 + a * 0.15 for c, a in zip(L['wall'], L['acc']))),
    'ceiling': plaster('plafond', (0.95, 0.94, 0.92)),
    'blue': mat('bleu', (0.09, 0.27, 0.48), 0.35, **{'Coat Weight': 0.4}),
    'wood': mat('noyer', (0.25, 0.14, 0.07), 0.35, **{'Coat Weight': 0.3}),
    'oak': mat('chene', (0.52, 0.36, 0.2), 0.45),
    'brass': mat('laiton', (0.83, 0.65, 0.38), 0.22, 1.0),
    'linen': fabric('lin', (0.93, 0.92, 0.89), 0.92, 0.4),
    'duvet': fabric('couette', (0.96, 0.95, 0.93), 0.9, 0.5),
    'throw': fabric('plaid', tuple(c * 0.7 for c in L['acc']), 0.85, 0.8),
    'head': fabric('tete_de_lit', (0.62, 0.53, 0.42), 0.9, 0.7),
    'stone': tex_mat('pierre', 'hardwood2_bump.jpg', 0.7, (3, 3)),
    'marble': mat('marbre', (0.9, 0.88, 0.85), 0.15, **{'Coat Weight': 0.6}),
    'black': mat('ecran', (0.01, 0.01, 0.012), 0.08, **{'Coat Weight': 1.0}),
    'shade': emit('abat_jour', (1.0, 0.82, 0.6), 6.0),
    'cove': emit('corniche', (1.0, 0.85, 0.65), 4.0),
    'glass': glass('verre'),
    'curtain': sheer('voilage'),
    'leaf': mat('feuille', (0.08, 0.22, 0.09), 0.5, **{'Subsurface Weight': 0.2}),
    'pot': mat('pot', (0.82, 0.77, 0.7), 0.6),
    'whitewash': plaster('chaux', (0.96, 0.95, 0.92)),
    'rail': mat('fer_bleu', (0.1, 0.3, 0.5), 0.35, 0.3),
}
M['rug'] = tex_mat('tapis', L['rug'] + '.jpg', 0.95)
M['art'] = tex_mat('tableau', L['art'] + '.jpg', 0.7)
stone = M['stone'].node_tree.nodes['Principled BSDF']; stone.inputs['Base Color'].default_value = (0.86, 0.82, 0.75, 1)

# ---------------------------------------------------------------- géométrie
def obj_from(bm, name, m):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    if m: o.data.materials.append(m)
    return o

def box(name, size, loc, m, bevel=0.0, seg=3, subsurf=0, rot=(0, 0, 0)):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    o = obj_from(bm, name, m); o.location = loc; o.rotation_euler = rot
    bpy.ops.object.select_all(action='DESELECT')
    uv_project(o)
    if bevel:
        b = o.modifiers.new('bev', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'
    if subsurf:
        s = o.modifiers.new('sub', 'SUBSURF'); s.levels = subsurf; s.render_levels = subsurf
    for p in o.data.polygons: p.use_smooth = bool(bevel or subsurf)
    return o

def uv_project(o):
    # projection cubique simple (coordonnées monde / 1 m)
    me = o.data
    if not me.uv_layers: me.uv_layers.new()
    uv = me.uv_layers.active.data
    for poly in me.polygons:
        n = poly.normal
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if abs(n.z) > max(abs(n.x), abs(n.y)): u, v = co.x, co.y
            elif abs(n.x) > abs(n.y): u, v = co.y, co.z
            else: u, v = co.x, co.z
            uv[li].uv = (u, v)

def cyl(name, r, h, loc, m, verts=48, r2=None, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=h)
    o = obj_from(bm, name, m); o.location = loc
    for p in o.data.polygons: p.use_smooth = True
    if bevel:
        b = o.modifiers.new('bev', 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'
    return o

def plane(name, w, h, loc, rot, m, uvscale=1.0):
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    for v in bm.verts: v.co.x *= w; v.co.y *= h
    o = obj_from(bm, name, m); o.location = loc; o.rotation_euler = rot
    me = o.data; me.uv_layers.new()
    for li, l in enumerate(me.loops):
        co = me.vertices[l.vertex_index].co
        me.uv_layers.active.data[li].uv = ((co.x / w + .5) * uvscale, (co.y / h + .5) * uvscale)
    return o

def boolean_cut(target, cutter):
    mod = target.modifiers.new('cut', 'BOOLEAN'); mod.operation = 'DIFFERENCE'; mod.object = cutter; mod.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target
    for o in bpy.context.selected_objects: o.select_set(False)
    target.select_set(True)
    bpy.ops.object.modifier_apply(modifier='cut')
    bpy.data.objects.remove(cutter, do_unlink=True)

def import_glb(file, target_w, loc, rot_z=0.0):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=ASSETS + file)
    new = [o for o in bpy.data.objects if o not in before]
    root = bpy.data.objects.new('grp_' + file, None); sc.collection.objects.link(root)
    for o in new:
        if o.parent is None: o.parent = root
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in new if o.type == 'MESH' for c in o.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    s = target_w / max(mx.x - mn.x, mx.y - mn.y)
    root.scale = (s, s, s)
    root.location = Vector(loc) - Vector(((mn.x + mx.x) / 2 * s, (mn.y + mx.y) / 2 * s, mn.z * s))
    bpy.context.view_layer.update()
    # rotation autour du centre posé au sol
    piv = bpy.data.objects.new('piv_' + file, None); sc.collection.objects.link(piv); piv.location = loc
    root.parent = piv; root.location = root.location - Vector(loc)
    piv.rotation_euler = (0, 0, rot_z)
    return piv

# ---------------------------------------------------------------- pièce
T = 0.2  # épaisseur des murs
box('sol', (W + 2 * T, D + 2 * T, 0.1), (0, 0, -0.05), M['floor'])
box('plafond', (W + 2 * T, D + 2 * T, 0.1), (0, 0, H + 0.05), M['ceiling'])
box('mur_gauche', (T, D, H), (-W / 2 - T / 2, 0, H / 2), M['accent'])
box('mur_droit', (T, D, H), (W / 2 + T / 2, 0, H / 2), M['wall'])
box('mur_entree', (W + 2 * T, T, H), (0, -D / 2 - T / 2, H / 2), M['wall'])
back = box('mur_fenetre', (W + 2 * T, T, H), (0, D / 2 + T / 2, H / 2), M['wall'])
# corniche lumineuse au plafond
for side in (-1, 1):
    box(f'corniche_{side}', (0.04, D - 0.6, 0.03), (side * (W / 2 - 0.35), 0, H - 0.12), M['cove'])
box('corniche_bois', (W - 0.5, D - 0.5, 0.08), (0, 0, H - 0.04), M['ceiling'])
# plinthes
for nm, sz, lc in [('pl_g', (0.02, D, 0.1), (-W / 2 + 0.01, 0, 0.05)), ('pl_d', (0.02, D, 0.1), (W / 2 - 0.01, 0, 0.05)), ('pl_e', (W, 0.02, 0.1), (0, -D / 2 + 0.01, 0.05))]:
    box(nm, sz, lc, M['wood'])

# baie : arc tunisien ou grande verrière
if L.get('glass'):
    ww, wh, wz = W - 1.4, H - 0.35, 0.02
    cut = box('cut', (ww, T * 3, wh), (0, D / 2 + T / 2, wz + wh / 2), None)
    boolean_cut(back, cut)
    for i in range(6):
        x = -ww / 2 + i * ww / 5
        box(f'meneau_{i}', (0.06, 0.12, wh), (x, D / 2 + 0.02, wz + wh / 2), M['wood'], bevel=0.01)
    box('traverse', (ww, 0.12, 0.08), (0, D / 2 + 0.02, wz + wh), M['wood'], bevel=0.01)
    plane('vitre', ww, wh, (0, D / 2 + 0.03, wz + wh / 2), (math.pi / 2, 0, 0), M['glass'])
    win = dict(w=ww, h=wh, z=wz)
else:
    ww = 2.6 if TYPE == 'classique' else 3.0
    wz = 0.05 if L.get('balcony') else 0.45
    wh = H - wz - 0.35
    r = ww / 2
    c1 = box('cut1', (ww, T * 3, wh - r), (0, D / 2 + T / 2, wz + (wh - r) / 2), None)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=64, radius1=r, radius2=r, depth=T * 3)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=__import__('mathutils').Matrix.Rotation(math.pi / 2, 3, 'X'))
    res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(0, 0, 1), clear_inner=True)
    edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    bmesh.ops.holes_fill(bm, edges=edges)
    c2 = obj_from(bm, 'cut2', None); c2.location = (0, D / 2 + T / 2, wz + wh - r - 0.01)
    boolean_cut(back, c1); boolean_cut(back, c2)
    # cadre bleu en arc
    bm = bmesh.new()
    prof = []
    for i in range(33):
        a = math.pi * i / 32
        prof.append((math.cos(a) * (r - 0.04), wz + wh - r + math.sin(a) * (r - 0.04)))
    pts = [(-r + 0.04, wz)] + [(-p[0], p[1]) for p in prof[::-1]][::-1] + [(r - 0.04, wz)]
    pts = [(r - 0.04, wz)] + prof + [(-r + 0.04, wz)]
    for i in range(len(pts) - 1):
        (x1, z1), (x2, z2) = pts[i], pts[i + 1]
        seg = box(f'cadre_{i}', (math.hypot(x2 - x1, z2 - z1) + 0.02, 0.1, 0.07), ((x1 + x2) / 2, D / 2 + 0.02, (z1 + z2) / 2), M['blue'])
        seg.rotation_euler = (0, -math.atan2(z2 - z1, x2 - x1), 0)
    box('meneau', (0.05, 0.08, wh - 0.05), (0, D / 2 + 0.02, wz + (wh - 0.05) / 2), M['blue'], bevel=0.008)
    if not L.get('balcony'):
        box('appui', (ww + 0.3, 0.38, 0.06), (0, D / 2 - 0.05, wz - 0.03), M['marble'], bevel=0.01)
    plane('vitre_bas', ww - 0.1, wh - r, (0, D / 2 + 0.05, wz + (wh - r) / 2), (math.pi / 2, 0, 0), M['glass'])
    win = dict(w=ww, h=wh, z=wz)

# voilages
def curtain(name, x, width):
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=60, y_segments=2, size=0.5)
    for v in bm.verts:
        v.co.x *= width; v.co.y *= (H - 0.25)
        v.co.z = math.sin(v.co.x / width * 2 * math.pi * 9) * 0.05
    o = obj_from(bm, name, M['curtain']); o.rotation_euler = (math.pi / 2, 0, 0)
    o.location = (x, D / 2 - 0.25, (H - 0.25) / 2 + 0.02)
    for p in o.data.polygons: p.use_smooth = True
side = win['w'] / 2 + 0.45
curtain('voile_g', -side, 0.95); curtain('voile_d', side, 0.95)
cyl('tringle', 0.015, win['w'] + 2.4, (0, D / 2 - 0.25, H - 0.2), M['brass'], verts=16).rotation_euler = (0, math.pi / 2, 0)

# ---------------------------------------------------------------- dehors : terrasse, mer, colline
bal = L.get('balcony', 0)
if bal:
    box('terrasse', (W + 3, bal, 0.1), (0, D / 2 + T + bal / 2, -0.05), M['stone'])
    yr = D / 2 + T + bal - 0.05
    n = int((W + 3) / 0.14)
    for i in range(n):
        box(f'bar_{i}', (0.025, 0.025, 1.0), (-(W + 3) / 2 + i * 0.14, yr, 0.5), M['rail'])
    box('main_courante', (W + 3, 0.06, 0.05), (0, yr, 1.02), M['rail'], bevel=0.01)
    box('muret', (W + 3, 0.15, 0.15), (0, yr, 0.075), M['whitewash'])
    if L.get('glass'):
        j = cyl('jacuzzi', 1.15, 0.7, (-W / 4, D / 2 + T + 2.2, 0.35), M['marble'], bevel=0.03)
        water = mat('eau_jacuzzi', (0.12, 0.55, 0.62), 0.02, **{'Transmission Weight': 0.7})
        cyl('eau', 1.0, 0.05, (-W / 4, D / 2 + T + 2.2, 0.66), water)
        for k, x in enumerate((W / 6, W / 6 + 1.1)):
            box(f'transat_{k}', (0.7, 1.9, 0.12), (x, D / 2 + T + 2.3, 0.35), M['linen'], bevel=0.04, subsurf=1)
            box(f'dossier_{k}', (0.7, 0.6, 0.1), (x, D / 2 + T + 1.45, 0.55), M['linen'], bevel=0.04, subsurf=1, rot=(-0.7, 0, 0))
            box(f'pieds_{k}', (0.6, 1.8, 0.26), (x, D / 2 + T + 2.3, 0.15), M['wood'], bevel=0.01)
        pot = cyl('olivier_pot', 0.35, 0.6, (W / 2 + 0.6, D / 2 + T + 0.8, 0.3), M['pot'])
else:
    box('terrasse_basse', (W + 8, 3, 0.1), (0, D / 2 + T + 1.5, -3.0), M['stone'])

sea = plane('mer', 600, 600, (0, D / 2 + 300, -4.0), (0, 0, 0), None)
seam = mat('mer', (0.01, 0.09, 0.17), 0.12, **{'IOR': 1.33})
nt = seam.node_tree; b = nt.nodes['Principled BSDF']
wv = nt.nodes.new('ShaderNodeTexWave'); wv.inputs['Scale'].default_value = 1.2; wv.inputs['Distortion'].default_value = 6; wv.inputs['Detail'].default_value = 6
tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.05, 0.12, 1)
nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], wv.inputs['Vector'])
bn = nt.nodes.new('ShaderNodeBump'); bn.inputs['Strength'].default_value = 0.25
nt.links.new(wv.outputs['Fac'], bn.inputs['Height']); nt.links.new(bn.outputs['Normal'], b.inputs['Normal'])
sea.data.materials.append(seam)
# colline et maisons blanches de Sidi Bou Saïd au loin


# ---------------------------------------------------------------- mobilier
acc = L['acc']
bw, bl = L['bed'], 2.15
bx, by = -W / 2 + bl / 2 + 0.06, (-D * 0.16 if L.get('lounge') else -0.1)
box('sommier', (bl, bw, 0.3), (bx, by, 0.15), M['wood'], bevel=0.02)
box('matelas', (bl - 0.06, bw - 0.04, 0.24), (bx, by, 0.42), M['linen'], bevel=0.06, subsurf=1)
duv = box('couette', (bl - 0.55, bw + 0.08, 0.1), (bx + 0.27, by, 0.56), M['duvet'], bevel=0.05, subsurf=2)
d = duv.modifiers.new('plis', 'DISPLACE'); tx = bpy.data.textures.new('plis', 'CLOUDS'); tx.noise_scale = 0.35; d.texture = tx; d.strength = 0.025
box('plaid', (0.6, bw + 0.14, 0.04), (bx + bl / 2 - 0.42, by, 0.62), M['throw'], bevel=0.02, subsurf=1)
box('tete_de_lit', (0.14, bw + 0.6, 1.35), (-W / 2 + 0.08, by, 0.7), M['head'], bevel=0.05, subsurf=1)
for k, off in enumerate((-bw / 4, bw / 4)):
    p = box(f'oreiller_{k}', (0.34, bw / 2 - 0.12, 0.17), (bx - bl / 2 + 0.33, by + off, 0.64), M['linen'], bevel=0.07, subsurf=2, rot=(0, -0.35, 0))
    p2 = box(f'coussin_{k}', (0.12, 0.42, 0.42), (bx - bl / 2 + 0.55, by + off * 0.55, 0.72), M['throw'], bevel=0.05, subsurf=2, rot=(0, -0.3, 0))
for s in (-1, 1):
    ny = by + s * (bw / 2 + 0.42)
    box(f'chevet_{s}', (0.5, 0.5, 0.55), (-W / 2 + 0.32, ny, 0.275), M['wood'], bevel=0.012)
    box(f'poignee_{s}', (0.02, 0.22, 0.015), (-W / 2 + 0.58, ny, 0.42), M['brass'])
    cyl(f'pied_lampe_{s}', 0.07, 0.3, (-W / 2 + 0.3, ny, 0.7), M['brass'], r2=0.04)
    cyl(f'abat_jour_{s}', 0.17, 0.26, (-W / 2 + 0.3, ny, 0.98), M['shade'], r2=0.13)
    lp = bpy.data.lights.new(f'lampe_{s}', 'POINT'); lp.energy = 35; lp.color = (1.0, 0.78, 0.55); lp.shadow_soft_size = 0.12
    lo = bpy.data.objects.new(f'lampe_{s}', lp); lo.location = (-W / 2 + 0.32, ny, 0.98); sc.collection.objects.link(lo)
# tableau
box('cadre_tableau', (0.04, 1.3, 0.95), (-W / 2 + 0.02, by, 1.95), M['brass'], bevel=0.008)
plane('tableau', 1.2, 0.85, (-W / 2 + 0.045, by, 1.95), (math.pi / 2, 0, math.pi / 2), M['art'])
# tapis
plane('tapis', 2.6, 3.4, (bx + 0.7, by, 0.006), (0, 0, math.pi / 2), M['rug'])
# meuble télé et écran
box('meuble_tv', (0.45, 2.0, 0.5), (W / 2 - 0.25, by, 0.25), M['oak'], bevel=0.01)
box('ecran', (0.04, 1.4, 0.8), (W / 2 - 0.04, by, 1.38), M['black'], bevel=0.006)
# bureau près de la fenêtre + chaise
dx, dy = W / 2 - 0.4, D / 2 - 1.5
box('plateau_bureau', (0.65, 1.3, 0.04), (dx, dy, 0.76), M['oak'], bevel=0.008)
for k, (ox, oy) in enumerate([(-0.28, -0.58), (-0.28, 0.58), (0.28, -0.58), (0.28, 0.58)]):
    box(f'pied_bureau_{k}', (0.04, 0.04, 0.74), (dx + ox, dy + oy, 0.37), M['brass'])
cyl('lampe_bureau', 0.08, 0.02, (dx + 0.05, dy + 0.45, 0.79), M['brass'])
import_glb('SheenChair.glb', 0.62, (dx - 0.62, dy, 0), rot_z=-math.pi / 2)
# fauteuil près de la fenêtre
import_glb('ChairDamaskPurplegold.glb', 0.75, (-W / 2 + 1.1, D / 2 - 1.0, 0), rot_z=math.pi * 0.85)
# plante
cyl('pot_plante', 0.24, 0.5, (W / 2 - 0.45, D / 2 - 0.45, 0.25), M['pot'], r2=0.19, bevel=0.01)
for i in range(16):
    a = i * 2.4; h = 0.7 + random.uniform(0, 0.6)
    lf = box(f'feuille_{i}', (0.1, 0.42, 0.015), (W / 2 - 0.45 + math.cos(a) * 0.15, D / 2 - 0.45 + math.sin(a) * 0.15, 0.5 + h), M['leaf'], bevel=0.008, rot=(random.uniform(-0.8, 0.8), random.uniform(-0.5, 0.5), a))
    cyl(f'tige_{i}', 0.008, h, (W / 2 - 0.45 + math.cos(a) * 0.08, D / 2 - 0.45 + math.sin(a) * 0.08, 0.5 + h / 2), M['leaf'], verts=6)
# salon
if L.get('lounge'):
    lx, ly = W / 2 - 2.3, -D / 2 + 2.3
    import_glb('GlamVelvetSofa.glb' if TYPE == 'suite' else 'SheenWoodLeatherSofa.glb', 2.3, (lx, ly - 0.9, 0), rot_z=0)
    box('table_basse', (1.2, 0.7, 0.05), (lx, ly + 0.35, 0.4), M['marble'], bevel=0.01)
    box('pied_table', (1.0, 0.5, 0.36), (lx, ly + 0.35, 0.19), M['wood'], bevel=0.01)
    cyl('vase', 0.08, 0.3, (lx + 0.3, ly + 0.35, 0.58), M['blue'], r2=0.05)
    plane('tapis_salon', 2.6, 1.9, (lx, ly + 0.1, 0.006), (0, 0, 0), M['rug'])
# armoire
ax0 = (W / 2 - 1.65 + (-W / 2 + 1.5)) / 2
aw = min(1.8, (W / 2 - 1.65) - (-W / 2 + 1.5) - 0.1)
box('armoire', (aw, 0.62, 2.45), (ax0, -D / 2 + 0.32, 1.225), M['oak'], bevel=0.01)
for k in (-1, 1):
    box(f'porte_armoire_{k}', (aw / 2 - 0.02, 0.02, 2.35), (ax0 + k * aw / 4, -D / 2 + 0.64, 1.225), M['oak'], bevel=0.004)
    box(f'poignee_armoire_{k}', (0.02, 0.03, 0.35), (ax0 + k * 0.05, -D / 2 + 0.665, 1.2), M['brass'])
# portes d'entrée et salle de bain
box('porte', (1.0, 0.06, 2.2), (W / 2 - 1.1, -D / 2 + 0.03, 1.1), M['blue'], bevel=0.01)
cyl('poignee_porte', 0.02, 0.14, (W / 2 - 0.72, -D / 2 + 0.1, 1.05), M['brass']).rotation_euler = (math.pi / 2, 0, 0)
box('porte_sdb', (0.9, 0.05, 2.15), (-W / 2 + 1.0, -D / 2 + 0.025, 1.075), M['oak'], bevel=0.01)
# spots au plafond
for k, (x, y) in enumerate([(-W / 4, -D / 4), (W / 4, -D / 4), (-W / 4, D / 4), (W / 4, D / 4), (0, 0)]):
    cyl(f'spot_{k}', 0.06, 0.01, (x, y, H - 0.005), M['shade'])
    al = bpy.data.lights.new(f'spot_{k}', 'SPOT'); al.energy = 70; al.color = (1.0, 0.86, 0.68); al.spot_size = 1.6; al.spot_blend = 0.8; al.shadow_soft_size = 0.05
    so = bpy.data.objects.new(f'spot_{k}', al); so.location = (x, y, H - 0.03); sc.collection.objects.link(so)

# ---------------------------------------------------------------- ciel et soleil
world = bpy.data.worlds.new('ciel'); sc.world = world; world.use_nodes = True
wn = world.node_tree; bg = wn.nodes['Background']
sky = wn.nodes.new('ShaderNodeTexSky')
for t in ('NISHITA', 'MULTIPLE_SCATTERING', 'SINGLE_SCATTERING', 'HOSEK_WILKIE'):
    try: sky.sky_type = t; break
    except Exception: pass
SUN_EL, SUN_AZ = math.radians(22), math.radians(200)
for attr, v in (('sun_elevation', SUN_EL), ('sun_rotation', SUN_AZ), ('altitude', 40), ('air_density', 1.0), ('dust_density', 2.0)):
    if hasattr(sky, attr):
        try: setattr(sky, attr, v)
        except Exception: pass
wn.links.new(sky.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 0.35
sun = bpy.data.lights.new('soleil', 'SUN'); sun.energy = 3.2; sun.angle = math.radians(1.2); sun.color = (1.0, 0.9, 0.78)
so = bpy.data.objects.new('soleil', sun); sc.collection.objects.link(so)
so.rotation_euler = (math.pi / 2 - SUN_EL, 0, SUN_AZ - math.pi / 2)
# portail de lumière dans la baie (échantillonnage du ciel plus propre)
pl = bpy.data.lights.new('portail', 'AREA'); pl.shape = 'RECTANGLE'; pl.size = win['w']; pl.size_y = win['h']
try: pl.cycles.is_portal = True
except Exception: pass
po = bpy.data.objects.new('portail', pl); po.location = (0, D / 2 - 0.02, win['z'] + win['h'] / 2); po.rotation_euler = (-math.pi / 2, 0, 0); sc.collection.objects.link(po)

# ---------------------------------------------------------------- rendu
sc.render.engine = 'CYCLES'
cy = sc.cycles
cy.device = 'CPU'; cy.samples = SPP; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.02
cy.use_denoising = True
try: cy.denoiser = 'OPENIMAGEDENOISE'
except Exception: pass
cy.max_bounces = 8; cy.diffuse_bounces = 4; cy.glossy_bounces = 3; cy.transmission_bounces = 6; cy.transparent_max_bounces = 8
cy.sample_clamp_indirect = 8
try: cy.use_light_tree = True
except Exception: pass
sc.render.resolution_x = RES; sc.render.resolution_y = RES // 2; sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 90
try:
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
except Exception:
    try: sc.view_settings.view_transform = 'Filmic'
    except Exception: pass
sc.view_settings.exposure = 0.35
sc.render.threads_mode = 'AUTO'

cam_d = bpy.data.cameras.new('cam'); cam_d.type = 'PANO'
for owner in (cam_d, getattr(cam_d, 'cycles', None)):
    if owner is not None and hasattr(owner, 'panorama_type'):
        owner.panorama_type = 'EQUIRECTANGULAR'
cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam

VP = {
    'entree': ((W / 2 - 1.1, -D / 2 + 0.9, 1.6), 90),
    'lit': ((bx + bl / 2 + 1.0, by - 0.3, 1.55), 180),
    'fenetre': ((0.2, D / 2 - 1.6, 1.55), 90),
    'salon': ((W / 2 - 2.3, -D / 2 + 3.4, 1.55), -90),
    'terrasse': ((W / 6 - 0.6, D / 2 + T + 1.2, 1.6), 90),
}
for v in VIEWS:
    loc, yaw = VP[v]
    cam.location = loc
    cam.rotation_euler = (math.pi / 2, 0, math.radians(yaw) - math.pi / 2)
    sc.render.filepath = f'{OUT}/{TYPE}-{v}.jpg'
    bpy.ops.render.render(write_still=True)
    print('RENDU', sc.render.filepath, flush=True)
