"""Procedural living room around the sofa (sofa at origin, back at y=+0.46, facing -Y).

Only NON-fabric props (floor, walls, rug, tables, lamps, art) so no unverified
DIAN fabric appears. Daylight: sun + Nishita sky through a left-wall window,
with a light portal to keep interior noise down.
"""
import math

import bpy
import bmesh
from mathutils import Vector

ROOM = dict(x0=-2.6, x1=2.6, y0=-4.2, y1=0.58, h=2.7, wall_t=0.15,
            win_y=(-2.9, -0.75), win_z=(0.30, 2.45))


# ------------------------------------------------------------------ helpers
def _mat(name, rgb, rough=0.6, metal=0.0, spec=0.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Specular IOR Level"].default_value = spec
    return m


def _noise_bump(m, scale, strength, distance=0.002, color_var=0.0, stretch=(1, 1, 1)):
    """Add object-space noise bump (and optional colour variation) to a material."""
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = stretch
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = 6
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = strength
    bp.inputs["Distance"].default_value = distance
    nt.links.new(nz.outputs["Fac"], bp.inputs["Height"])
    nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    if color_var:
        base = tuple(b.inputs["Base Color"].default_value)
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[6].default_value = base
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (1 - color_var, 1 - color_var, 1 - color_var, 1)
        ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
        nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], mix.inputs[7])
        nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    return m


def oak_floor():
    m = _mat("oak", (0.42, 0.29, 0.18), rough=0.42, spec=0.5)
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    br = nt.nodes.new("ShaderNodeTexBrick")
    br.offset = 0.37
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Brick Width"].default_value = 1.3
    br.inputs["Row Height"].default_value = 0.19
    br.inputs["Mortar Size"].default_value = 0.0012
    br.inputs["Mortar Smooth"].default_value = 0.2
    br.inputs["Bias"].default_value = 0.0
    br.inputs["Color1"].default_value = (0.50, 0.36, 0.23, 1)
    br.inputs["Color2"].default_value = (0.40, 0.28, 0.17, 1)
    br.inputs["Mortar"].default_value = (0.12, 0.08, 0.05, 1)
    nt.links.new(tc.outputs["Object"], br.inputs["Vector"])
    # grain: noise stretched along the plank length (x)
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.5, 40, 1)
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 6
    nz.inputs["Detail"].default_value = 8
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (0.78, 0.78, 0.78, 1)
    ramp.color_ramp.elements[1].position = 0.7
    ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1)
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    nt.links.new(br.outputs["Color"], mix.inputs[6])
    nt.links.new(ramp.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = 0.6
    bp.inputs["Distance"].default_value = 0.001
    bp.invert = True
    nt.links.new(br.outputs["Fac"], bp.inputs["Height"])
    nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def box(name, size, center, mat, bevel=0.0, rot=None):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    ob.location = center
    if rot:
        ob.rotation_euler = rot
    bpy.context.scene.collection.objects.link(ob)
    ob.data.materials.append(mat)
    if bevel:
        md = ob.modifiers.new("bev", "BEVEL")
        md.width = bevel
        md.segments = 3
        md.limit_method = "ANGLE"
        for p in me.polygons:
            p.use_smooth = True
        md.harden_normals = False
    return ob


def cyl(name, r, h, center, mat, verts=64, bevel=0.0, r_top=None):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts,
                          radius1=r, radius2=r if r_top is None else r_top, depth=h)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    ob.location = center
    bpy.context.scene.collection.objects.link(ob)
    ob.data.materials.append(mat)
    if bevel:
        md = ob.modifiers.new("bev", "BEVEL")
        md.width = bevel
        md.segments = 3
        md.limit_method = "ANGLE"
    return ob


# ------------------------------------------------------------------ room
def build(sc, sun_strength=4.0, sky_strength=0.12):
    R = ROOM
    plaster = _noise_bump(_mat("plaster", (0.84, 0.81, 0.76), rough=0.92, spec=0.3), 60, 0.08, color_var=0.03)
    ceiling = _mat("ceiling", (0.88, 0.87, 0.85), rough=0.95, spec=0.2)
    trim = _mat("trim", (0.86, 0.84, 0.80), rough=0.6)
    frame = _mat("window_frame", (0.07, 0.065, 0.06), rough=0.45, metal=0.3)
    rug = _noise_bump(_mat("rug", (0.74, 0.71, 0.66), rough=1.0, spec=0.2), 300, 0.5, distance=0.003, color_var=0.06)
    trav = _noise_bump(_mat("travertine", (0.78, 0.72, 0.63), rough=0.55), 18, 0.15, color_var=0.10, stretch=(1, 4, 1))
    oak = oak_floor()
    oak_light = _noise_bump(_mat("oak_furn", (0.55, 0.40, 0.26), rough=0.4), 6, 0.05, color_var=0.15, stretch=(1, 1, 30))
    black = _mat("black_metal", (0.025, 0.025, 0.025), rough=0.35, metal=0.8)
    ceramic = _mat("ceramic", (0.42, 0.36, 0.30), rough=0.25)
    paper = _mat("paper_shade", (0.90, 0.88, 0.83), rough=0.9, spec=0.2)
    books = [_mat("book1", (0.55, 0.50, 0.42), 0.7), _mat("book2", (0.20, 0.22, 0.21), 0.7),
             _mat("book3", (0.78, 0.74, 0.66), 0.7)]
    canvas = _noise_bump(_mat("canvas", (0.85, 0.82, 0.76), rough=0.9), 400, 0.15)
    art1 = _mat("art_ochre", (0.60, 0.42, 0.25), rough=0.85)
    art2 = _mat("art_char", (0.16, 0.17, 0.16), rough=0.85)

    W, D, H, t = R["x1"] - R["x0"], R["y1"] - R["y0"], R["h"], R["wall_t"]
    cx, cy = (R["x0"] + R["x1"]) / 2, (R["y0"] + R["y1"]) / 2
    floor = box("floor", (W + 1, D + 1, 0.02), (cx, cy, -0.01), oak)
    box("ceiling", (W + 1, D + 1, 0.02), (cx, cy, H + 0.01), ceiling)
    box("wall_back", (W + 2 * t, t, H), (cx, R["y1"] + t / 2, H / 2), plaster)
    box("wall_right", (t, D, H), (R["x1"] + t / 2, cy, H / 2), plaster)
    box("wall_front", (W + 2 * t, t, H), (cx, R["y0"] - t / 2, H / 2), plaster)
    # left wall with window hole
    wy0, wy1 = R["win_y"]
    wz0, wz1 = R["win_z"]
    xL = R["x0"] - t / 2
    box("wall_l_front", (t, wy0 - R["y0"], H), (xL, (R["y0"] + wy0) / 2, H / 2), plaster)
    box("wall_l_back", (t, R["y1"] - wy1, H), (xL, (wy1 + R["y1"]) / 2, H / 2), plaster)
    box("wall_l_low", (t, wy1 - wy0, wz0), (xL, (wy0 + wy1) / 2, wz0 / 2), plaster)
    box("wall_l_high", (t, wy1 - wy0, H - wz1), (xL, (wy0 + wy1) / 2, (wz1 + H) / 2), plaster)
    # window frame (outer + mullion + transom), slim black steel
    fw = 0.045
    for (sy, sz, py, pz) in (((wy1 - wy0), fw, (wy0 + wy1) / 2, wz0 + fw / 2),
                             ((wy1 - wy0), fw, (wy0 + wy1) / 2, wz1 - fw / 2),
                             (fw, wz1 - wz0, wy0 + fw / 2, (wz0 + wz1) / 2),
                             (fw, wz1 - wz0, wy1 - fw / 2, (wz0 + wz1) / 2),
                             (fw * 0.7, wz1 - wz0, (wy0 + wy1) / 2, (wz0 + wz1) / 2),
                             ((wy1 - wy0), fw * 0.7, (wy0 + wy1) / 2, wz0 + 0.72 * (wz1 - wz0))):
        box("win_frame", (0.06, sy, sz), (R["x0"] - 0.02, py, pz), frame)
    # baseboards
    box("base_back", (W, 0.015, 0.08), (cx, R["y1"] - 0.0075, 0.04), trim)
    box("base_right", (0.015, D, 0.08), (R["x1"] - 0.0075, cy, 0.04), trim)

    # rug, coffee table, styling
    box("rug", (2.7, 1.9, 0.012), (0.0, -0.95, 0.006), rug, bevel=0.004)
    cyl("ct_base", 0.17, 0.34, (-0.20, -1.38, 0.012 + 0.17), trav, bevel=0.01)
    cyl("ct_top", 0.38, 0.045, (-0.20, -1.38, 0.012 + 0.34 + 0.0225), trav, bevel=0.008)
    top_z = 0.012 + 0.34 + 0.045
    cyl("vase", 0.06, 0.22, (-0.06, -1.30, top_z + 0.11), ceramic, r_top=0.045, bevel=0.01)
    bz = top_z
    for i, (bw, bd, bh, rz) in enumerate(((0.26, 0.19, 0.03, 0.15), (0.24, 0.17, 0.025, -0.05), (0.21, 0.15, 0.022, 0.3))):
        box(f"book{i}", (bw, bd, bh), (-0.34, -1.44, bz + bh / 2), books[i], bevel=0.002, rot=(0, 0, rz))
        bz += bh
    # side table + table lamp (right)
    cyl("side_table", 0.21, 0.52, (1.42, -0.08, 0.26), oak_light, bevel=0.01)
    cyl("lamp_base", 0.08, 0.20, (1.42, -0.08, 0.52 + 0.10), ceramic, r_top=0.03, bevel=0.01)
    cyl("lamp_shade", 0.17, 0.20, (1.42, -0.08, 0.52 + 0.20 + 0.08), paper, r_top=0.12)
    # floor lamp (left back corner)
    cyl("fl_base", 0.15, 0.02, (-1.62, 0.22, 0.01), black, bevel=0.004)
    cyl("fl_pole", 0.012, 1.50, (-1.62, 0.22, 0.77), black)
    cyl("fl_shade", 0.21, 0.30, (-1.62, 0.22, 1.62), paper, r_top=0.17)
    # wall art above sofa
    ay = R["y1"] - 0.02
    box("art_frame", (1.12, 0.03, 0.78), (0.0, ay, 1.55), oak_light, bevel=0.003)
    box("art_canvas", (1.04, 0.012, 0.70), (0.0, ay - 0.02, 1.55), canvas)
    box("art_block", (0.36, 0.006, 0.44), (0.24, ay - 0.029, 1.47), art1)
    c = cyl("art_disc", 0.14, 0.006, (-0.20, ay - 0.029, 1.66), art2)
    c.rotation_euler = (math.radians(90), 0, 0)

    # ---- light: sky + sun through the window, portal at the opening
    w = bpy.data.worlds.new("sky")
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_disc = False
    sky.sun_elevation = math.radians(32)
    sky.sun_rotation = math.radians(200)
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = sky_strength
    sc.world = w

    sd = bpy.data.lights.new("sun", "SUN")
    sd.energy = sun_strength
    sd.angle = math.radians(1.2)
    sd.color = (1.0, 0.965, 0.92)
    sun = bpy.data.objects.new("sun", sd)
    sc.collection.objects.link(sun)
    direction = Vector((0.82, 0.14, -0.56)).normalized()   # light travels into the room (+x)
    sun.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    pd = bpy.data.lights.new("portal", "AREA")
    pd.shape = "RECTANGLE"
    pd.size = wy1 - wy0
    pd.size_y = wz1 - wz0
    pd.cycles.is_portal = True
    portal = bpy.data.objects.new("portal", pd)
    sc.collection.objects.link(portal)
    portal.location = (R["x0"] - 0.01, (wy0 + wy1) / 2, (wz0 + wz1) / 2)
    # area light emits along local -Z; point it into the room (+x)
    portal.rotation_euler = Vector((1, 0, 0)).to_track_quat("-Z", "Y").to_euler()
    return floor


def fabric_mask_pass(sc, fabric_mat, out_path):
    """Cheap second render: fabric = white, everything else black (for colour stats)."""
    white = bpy.data.materials.new("mask_w")
    white.use_nodes = True
    nt = white.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 1.0
    o = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(em.outputs["Emission"], o.inputs["Surface"])
    black = bpy.data.materials.new("mask_b")
    black.use_nodes = True
    bb = black.node_tree.nodes["Principled BSDF"]
    bb.inputs["Base Color"].default_value = (0, 0, 0, 1)
    bb.inputs["Specular IOR Level"].default_value = 0
    for ob in sc.objects:
        if ob.type != "MESH":
            continue
        is_fab = any(s.material == fabric_mat for s in ob.material_slots)
        for s in ob.material_slots:
            s.material = white if is_fab else black
    for ob in sc.objects:
        if ob.type == "LIGHT":
            ob.hide_render = True
    sc.world = None
    sc.cycles.samples = 4
    sc.cycles.use_denoising = False
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.exposure = 0
    sc.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
