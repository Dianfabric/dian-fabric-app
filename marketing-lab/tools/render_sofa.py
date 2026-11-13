"""Render a sofa upholstered with a REAL fabric tile at a fixed physical scale.

No generative model touches the fabric: the tile pixels are mapped onto the
surface with UVs measured in millimetres, so weave, colour and repeat size are
the catalog photo's own. Only the sofa shape / lighting are synthetic.

Run with the bpy venv:
  .venv/Scripts/python.exe tools/render_sofa.py --tile out/X_tile.png \
      --tile-mm 65.7,64.2 --shot full|close|flat --out out/x.png [--samples 96]

Sofa dimensions are DESIGN ASSUMPTIONS (not measured), see SOFA below.
"""
import argparse
import json
import math
import os
import sys

import bpy  # must come before bmesh when bpy runs as a Python module
import bmesh
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

# ---- design assumptions (metres). Not measured from any real product. ----
SOFA = dict(
    W=2.20, D=0.92, leg_h=0.10,
    base_top=0.40,          # top of upholstered base under the seat cushions
    arm_w=0.17, arm_top=0.62,
    seat_t=0.15, seat_d=0.70,
    back_t=0.20, back_top=0.80,
    backc_t=0.17, backc_h=0.40,
)


def args():
    argv = sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--tile", required=True)
    ap.add_argument("--tile-mm", required=True, help="physical W,H of the tile in mm")
    ap.add_argument("--shot", default="full", choices=["full", "close", "flat", "room", "video"])
    ap.add_argument("--frames", default="", help="video: 'a-b' range or comma list of frame numbers")
    ap.add_argument("--out-dir", default="out/video", help="video: frame folder")
    ap.add_argument("--noise", type=float, default=0.02, help="adaptive sampling noise threshold")
    ap.add_argument("--device", default="CPU", choices=["CPU", "METAL", "CUDA", "OPTIX", "HIP", "ONEAPI"],
                    help="METAL on Apple Silicon Macs")
    ap.add_argument("--view", default="Standard", choices=["Standard", "AgX"])
    ap.add_argument("--sun", type=float, default=4.0)
    ap.add_argument("--sky", type=float, default=0.12)
    ap.add_argument("--cam", default="2.0,-3.3,1.05")
    ap.add_argument("--target", default="-0.45,0.05,0.75")
    ap.add_argument("--lens", type=float, default=24)
    ap.add_argument("--out", required=True)
    ap.add_argument("--res", default="1080,1350")
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--bump", type=float, default=0.35)
    ap.add_argument("--exposure", type=float, default=-0.25)
    ap.add_argument("--key", type=float, default=130.0, help="key light W")
    ap.add_argument("--fill", type=float, default=30.0, help="fill light W")
    return ap.parse_args(argv)


# ---------------------------------------------------------------- geometry
def piping(name, size, center, r, uv_tile, mat, tube=0.0035, rot=None):
    """Welt cord along the top and bottom seams (45-degree line of the rounding)."""
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    k = r / math.sqrt(2)
    ex, ey, cr = hx - r + k, hy - r + k, k            # rounded-rect half extents, corner radius
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    ring = 10
    for zs in (1, -1):
        z = zs * (hz - r + k)
        path = []
        for cx, cy, a0 in ((ex - cr, ey - cr, 0), (-(ex - cr), ey - cr, 90), (-(ex - cr), -(ey - cr), 180), (ex - cr, -(ey - cr), 270)):
            for i in range(9):
                a = math.radians(a0 + 90 * i / 8)
                path.append(Vector((cx + cr * math.cos(a), cy + cr * math.sin(a), z)))
        path.append(path[0].copy())
        rings, s_acc, svals = [], 0.0, []
        for i, p in enumerate(path):
            if i:
                s_acc += (p - path[i - 1]).length
            svals.append(s_acc)
            t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            out = Vector((t.y, -t.x, 0)).normalized()
            if out.dot(Vector((p.x, p.y, 0))) < 0:
                out = -out
            up = Vector((0, 0, 1))
            rings.append([bm.verts.new(p + (out * math.cos(2 * math.pi * j / ring) + up * math.sin(2 * math.pi * j / ring)) * tube)
                          for j in range(ring)])
        for i in range(len(rings) - 1):
            for j in range(ring):
                j2 = (j + 1) % ring
                f = bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j2], rings[i][j2]))
                for lp, (si, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    lp[uv].uv = (svals[si] / uv_tile[0], jj * (2 * math.pi * tube / ring) / uv_tile[1])
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    ob.location = center
    if rot:
        ob.rotation_euler = rot
    ob.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def rounded_box(name, size, center, r, bulge=0.0, cuts=None, uv_tile=(0.1, 0.1), wrinkle=0.0):
    """Rounded box built from a subdivided cube; UVs are arc-length in metres
    divided by the tile size, so 1 UV unit == 1 physical tile."""
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    ix, iy, iz = hx - r, hy - r, hz - r
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 2 * hx, v.co.y * 2 * hy, v.co.z * 2 * hz))
    seg = 0.012  # ~12 mm edges
    n = cuts or max(8, int(max(size) / seg))
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=n, use_grid_fill=True)
    bm.verts.index_update()
    bm.faces.index_update()
    bm.normal_update()
    # face side (by original cube face) before deformation
    side = {}
    for f in bm.faces:
        nrm = f.normal
        ax = max(range(3), key=lambda i: abs(nrm[i]))
        side[f.index] = (ax, 1 if nrm[ax] > 0 else -1)
    orig = {v.index: v.co.copy() for v in bm.verts}
    inner = (ix, iy, iz)
    for v in bm.verts:
        c = v.co.copy()
        q = Vector([max(-inner[i], min(inner[i], c[i])) for i in range(3)])
        d = c - q
        if d.length > 1e-9:
            v.co = q + d.normalized() * r
        # pillow bulge on the two largest faces (outward, zero at edges)
        if bulge:
            for i in range(3):
                if abs(c[i]) >= (hx, hy, hz)[i] - 1e-6 and (hx, hy, hz)[i] == min(hx, hy, hz):
                    o = [j for j in range(3) if j != i]
                    a = (c[o[0]] / (hx, hy, hz)[o[0]]) ** 2
                    b = (c[o[1]] / (hx, hy, hz)[o[1]]) ** 2
                    v.co[i] += math.copysign(bulge * (1 - a) * (1 - b), c[i])
    if wrinkle:
        # low-frequency, few-mm surface undulation so cushions are not CG-perfect
        from mathutils import noise
        bm.normal_update()
        for v in bm.verts:
            p = v.co * 9.0 + Vector((center[0], center[1], center[2])) * 3.0
            v.co += v.normal * wrinkle * noise.noise(p)
    bm.normal_update()
    uv = bm.loops.layers.uv.new("UVMap")

    def arc(vi, oax):
        # arc-length coordinate (m) along axis oax: flat part 1:1, rounding by
        # the swept angle (0..45 deg) * r, so the fabric is not stretched there
        x = orig[vi][oax]
        inner_o = inner[oax]
        if abs(x) <= inner_o:
            return x
        ang = math.atan2(abs(x) - inner_o, r)
        return math.copysign(inner_o + r * ang, x)

    for f in bm.faces:
        ax, sgn = side[f.index]
        if ax == 2:      # top/bottom: u = x, v = +y (fabric wraps front edge continuously)
            ua, va, us, vs = 0, 1, 1, (1 if sgn > 0 else -1)
        elif ax == 1:    # front/back: u = x, v = z (warp vertical)
            ua, va, us, vs = 0, 2, (-sgn), 1
        else:            # sides: u = y, v = z
            ua, va, us, vs = 1, 2, sgn, 1
        for lp in f.loops:
            vi = lp.vert.index
            u = us * arc(vi, ua) / uv_tile[0]
            vv = vs * arc(vi, va) / uv_tile[1]
            lp[uv].uv = (u, vv)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    ob.location = center
    bpy.context.scene.collection.objects.link(ob)
    return ob


def leg(name, x, y, mat):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.018, depth=SOFA["leg_h"], location=(x, y, SOFA["leg_h"] / 2), vertices=32)
    ob = bpy.context.active_object
    ob.name = name
    ob.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return ob


# ---------------------------------------------------------------- materials
def fabric_material(tile_path, bump):
    m = bpy.data.materials.new("fabric")
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(os.path.abspath(tile_path))
    tex.image.colorspace_settings.name = "sRGB"
    tex.interpolation = "Cubic"
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "UVMap"
    nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    nt.links.new(tex.outputs["Color"], bw.inputs["Color"])
    bp = nt.nodes.new("ShaderNodeBump")
    bp.inputs["Strength"].default_value = bump
    bp.inputs["Distance"].default_value = 0.0006
    nt.links.new(bw.outputs["Val"], bp.inputs["Height"])
    nt.links.new(bp.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.92
    bsdf.inputs["Specular IOR Level"].default_value = 0.25
    bsdf.inputs["Sheen Weight"].default_value = 0.25
    bsdf.inputs["Sheen Roughness"].default_value = 0.5
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m


def plain_material(name, rgb, rough=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    return m


# ---------------------------------------------------------------- scene
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.view_settings.view_transform = "Standard"   # no tone-mapping colour shifts
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.0
    sc.render.image_settings.file_format = "PNG"
    sc.render.film_transparent = False
    return sc


def world(sc, strength, rgb=(1, 1, 1)):
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*rgb, 1)
    bg.inputs["Strength"].default_value = strength
    sc.world = w


def camera(sc, loc, target, lens=50, ortho=None):
    cd = bpy.data.cameras.new("cam")
    cd.lens = lens
    cd.sensor_width = 36
    if ortho:
        cd.type = "ORTHO"
        cd.ortho_scale = ortho
    cam = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(cam)
    cam.location = loc
    d = Vector(target) - Vector(loc)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    return cam


def area_light(sc, loc, target, size, energy, rgb=(1, 1, 1)):
    ld = bpy.data.lights.new("key", "AREA")
    ld.shape = "RECTANGLE"
    ld.size = size
    ld.size_y = size * 0.7
    ld.energy = energy
    ld.color = rgb
    ob = bpy.data.objects.new("key", ld)
    sc.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def build_sofa(fab, tile_m):
    S = SOFA
    W, D = S["W"], S["D"]
    objs = []
    # base (under seat cushions), between arms
    base_h = S["base_top"] - S["leg_h"]
    objs.append(rounded_box("base", (W - 2 * S["arm_w"] + 0.04, D, base_h),
                            (0, 0, S["leg_h"] + base_h / 2), 0.015, uv_tile=tile_m))
    # arms
    arm_h = S["arm_top"] - S["leg_h"]
    for sx in (-1, 1):
        x = sx * (W / 2 - S["arm_w"] / 2)
        objs.append(rounded_box(f"arm{sx}", (S["arm_w"], D, arm_h), (x, 0, S["leg_h"] + arm_h / 2), 0.045,
                                uv_tile=tile_m))
    # back frame
    inner_w = W - 2 * S["arm_w"]
    bf_h = S["back_top"] - S["base_top"] - 0.08
    objs.append(rounded_box("backframe", (inner_w + 0.02, S["back_t"], bf_h),
                            (0, D / 2 - S["back_t"] / 2, S["base_top"] + bf_h / 2), 0.04, uv_tile=tile_m))
    # seat cushions (2)
    cw = inner_w / 2 - 0.004
    sy = -D / 2 + S["seat_d"] / 2 + 0.005
    for i, sx in enumerate((-1, 1)):
        c = (sx * (cw / 2 + 0.002), sy, S["base_top"] + S["seat_t"] / 2)
        objs.append(rounded_box(f"seat{i}", (cw, S["seat_d"], S["seat_t"]), c, 0.05,
                                bulge=0.012, uv_tile=tile_m, wrinkle=0.0025))
        piping(f"seatpipe{i}", (cw, S["seat_d"], S["seat_t"]), c, 0.05, tile_m, fab)
    # back cushions (2), leaning back ~10 degrees
    for i, sx in enumerate((-1, 1)):
        y = D / 2 - S["back_t"] - S["backc_t"] / 2 + 0.03
        z = S["base_top"] + S["seat_t"] + S["backc_h"] / 2 - 0.01
        ob = rounded_box(f"backc{i}", (cw, S["backc_t"], S["backc_h"]), (sx * (cw / 2 + 0.002), y, z), 0.06,
                         bulge=0.015, uv_tile=tile_m, wrinkle=0.003)
        ob.rotation_euler = (math.radians(-10), 0, 0)
        objs.append(ob)
    for ob in objs:
        ob.data.materials.append(fab)
    wood = plain_material("walnut", (0.12, 0.07, 0.04), 0.45)
    for sx in (-1, 1):
        for syy in (-1, 1):
            leg(f"leg{sx}{syy}", sx * (W / 2 - 0.06), syy * (D / 2 - 0.06), wood)
    return objs


def studio(sc):
    # seamless cyclorama: floor + curved wall, warm light grey (neutral-ish)
    me = bpy.data.meshes.new("cyc")
    bm = bmesh.new()
    R = 1.2
    verts_prof = [(y, 0.0) for y in (-6, -3, 0, 0.8)]
    for i in range(1, 21):
        a = math.pi / 2 * i / 20
        verts_prof.append((0.8 + R * math.sin(a), R - R * math.cos(a)))
    verts_prof.append((0.8 + R, 6.0))
    rows = []
    for x in (-8, 8):
        rows.append([bm.verts.new((x, y + 0.4, z)) for (y, z) in verts_prof])
    for j in range(len(verts_prof) - 1):
        bm.faces.new((rows[0][j], rows[1][j], rows[1][j + 1], rows[0][j + 1]))
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new("cyc", me)
    sc.collection.objects.link(ob)
    ob.data.materials.append(plain_material("backdrop", (0.62, 0.60, 0.57), 0.9))
    return ob


def px_per_mm_at(sc, cam, p0, p1):
    """Projected pixel distance between two world points / their mm distance."""
    bpy.context.view_layer.update()  # refresh camera matrix before projecting
    rx, ry = sc.render.resolution_x, sc.render.resolution_y
    a = world_to_camera_view(sc, cam, Vector(p0))
    b = world_to_camera_view(sc, cam, Vector(p1))
    dpx = math.hypot((a.x - b.x) * rx, (a.y - b.y) * ry)
    return dpx / ((Vector(p0) - Vector(p1)).length * 1000), (a.x * rx, (1 - a.y) * ry)


# ---------------------------------------------------------------- video
# Push-in from the approved living-room framing to the approved close-up framing.
# 24 fps, 6 s: frames 0-11 hold (copy of 12), 12-119 move, 120-143 hold (copy of 119).
FPS, N_FRAMES, MOVE = 24, 144, (12, 119)
V_START = dict(cam=Vector((1.30, -2.95, 1.0)), tgt=Vector((-0.05, 0.05, 0.62)), lens=27.0, fstop=8.0)
V_END = dict(cam=Vector((-0.74, -0.895, 0.635)), tgt=Vector((-0.84, -0.455, 0.475)), lens=50.0, fstop=5.6)
V_CTRL = Vector((0.45, -1.15, 0.90))        # Bezier control point: swing right of the coffee table
V_FOCUS_END = Vector((-0.74, -0.455, 0.475))  # flat band of the seat cushion front (same as close shot)


def video_t(f):
    f = min(max(f, MOVE[0]), MOVE[1])
    t = (f - MOVE[0]) / (MOVE[1] - MOVE[0])
    return t * t * t * (t * (6 * t - 15) + 10)   # smootherstep: gentle start and stop


def video_camera(sc, cam, f):
    s = video_t(f)
    p = (1 - s) ** 2 * V_START["cam"] + 2 * (1 - s) * s * V_CTRL + s ** 2 * V_END["cam"]
    tgt = V_START["tgt"].lerp(V_END["tgt"], s)
    cam.location = p
    cam.rotation_euler = (tgt - p).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = V_START["lens"] + (V_END["lens"] - V_START["lens"]) * s
    cam.data.dof.use_dof = True
    cam.data.dof.aperture_fstop = V_START["fstop"] + (V_END["fstop"] - V_START["fstop"]) * s
    bpy.context.view_layer.update()
    focus = V_START["tgt"].lerp(V_FOCUS_END, s)
    cam.data.dof.focus_distance = -(cam.matrix_world.inverted() @ focus).z
    return s


def render_video(sc, a, fab, tile_m, meta):
    import room_living
    build_sofa(fab, tile_m)
    room_living.build(sc, sun_strength=a.sun, sky_strength=a.sky)
    sc.view_settings.view_transform = a.view
    sc.view_settings.exposure = a.exposure
    sc.cycles.max_bounces = 6
    sc.cycles.diffuse_bounces = 3
    sc.cycles.glossy_bounces = 2
    sc.cycles.sample_clamp_indirect = 6.0
    sc.cycles.adaptive_threshold = a.noise
    sc.cycles.seed = 0                      # fixed noise pattern -> less shimmer between frames
    sc.render.use_persistent_data = True    # keep BVH/textures between frames
    cam = camera(sc, tuple(V_START["cam"]), tuple(V_START["tgt"]), lens=V_START["lens"])
    if a.frames:
        if "-" in a.frames:
            lo, hi = (int(v) for v in a.frames.split("-"))
            frames = list(range(lo, hi + 1))
        else:
            frames = [int(v) for v in a.frames.split(",")]
    else:
        frames = list(range(MOVE[0], MOVE[1] + 1))
    os.makedirs(a.out_dir, exist_ok=True)
    meta.update({"view": a.view, "exposure": a.exposure, "fps": FPS, "n_frames": N_FRAMES, "move": MOVE,
                 "samples": a.samples, "noise": a.noise})
    with open(os.path.join(a.out_dir, "video.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=1)
    import time
    for f in frames:
        path = os.path.abspath(os.path.join(a.out_dir, f"f{f:04d}.png"))
        if os.path.exists(path):
            continue
        s = video_camera(sc, cam, f)
        t0 = time.time()
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        print(f"FRAME {f} s={s:.3f} lens={cam.data.lens:.1f} {time.time() - t0:.1f}s", flush=True)


def main():
    a = args()
    tile_mm = [float(v) for v in a.tile_mm.split(",")]
    tile_m = (tile_mm[0] / 1000, tile_mm[1] / 1000)
    rx, ry = (int(v) for v in a.res.split(","))
    sc = reset()
    if a.device != "CPU":
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = a.device
        prefs.get_devices()
        used = []
        for d in prefs.devices:
            d.use = d.type == a.device
            if d.use:
                used.append(d.name)
        if not used:
            raise SystemExit(f"no {a.device} device found: {[(d.name, d.type) for d in prefs.devices]}")
        sc.cycles.device = "GPU"
        print("GPU devices:", used, flush=True)
    sc.render.resolution_x, sc.render.resolution_y = rx, ry
    sc.render.resolution_percentage = 100
    sc.cycles.samples = a.samples
    sc.cycles.use_denoising = True
    sc.cycles.use_adaptive_sampling = True
    fab = fabric_material(a.tile, a.bump)
    meta = {"tile": a.tile, "tile_mm": tile_mm, "shot": a.shot, "res": [rx, ry], "sofa_assumed_m": SOFA}

    if a.shot == "flat":
        # calibration: flat panel, orthographic, uniform white light -> pixel == albedo
        world(sc, 1.0)
        span = 0.12  # 120 mm field of view
        ob = rounded_box("panel", (0.4, 0.4, 0.01), (0, 0, 0), 0.001, cuts=4, uv_tile=tile_m)
        ob.data.materials.append(fab)
        fab.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0.0
        fab.node_tree.nodes["Principled BSDF"].inputs["Sheen Weight"].default_value = 0.0
        fab.node_tree.nodes["Bump"].inputs["Strength"].default_value = 0.0
        camera(sc, (0, 0, 1.0), (0, 0, 0), ortho=span)
        sc.render.resolution_y = rx
        meta["px_per_mm"] = rx / (span * 1000)
    elif a.shot == "video":
        render_video(sc, a, fab, tile_m, meta)
        return
    elif a.shot == "room":
        import room_living
        build_sofa(fab, tile_m)
        room_living.build(sc, sun_strength=a.sun, sky_strength=a.sky)
        sc.view_settings.view_transform = a.view
        sc.view_settings.exposure = a.exposure
        sc.cycles.max_bounces = 8
        sc.cycles.diffuse_bounces = 4
        sc.cycles.glossy_bounces = 3
        sc.cycles.sample_clamp_indirect = 6.0
        cam = camera(sc, tuple(float(v) for v in a.cam.split(",")),
                     tuple(float(v) for v in a.target.split(",")), lens=a.lens)
        tgt = Vector((-0.5, -SOFA["D"] / 2, SOFA["base_top"] + SOFA["seat_t"] / 2))
        ppm, c = px_per_mm_at(sc, cam, tgt + Vector((-0.05, 0, 0)), tgt + Vector((0.05, 0, 0)))
        meta.update({"view": a.view, "exposure": a.exposure, "sun": a.sun, "sky": a.sky, "cam": a.cam,
                     "target": a.target, "lens": a.lens, "px_per_mm_seat_front": ppm, "seat_front_px": c})
        sc.render.filepath = os.path.abspath(a.out)
        bpy.ops.render.render(write_still=True)
        with open(os.path.splitext(a.out)[0] + ".json", "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=1)
        room_living.fabric_mask_pass(sc, fab, os.path.abspath(os.path.splitext(a.out)[0] + "_mask.png"))
        print(json.dumps(meta))
        return
    else:
        build_sofa(fab, tile_m)
        studio(sc)
        world(sc, 0.35, (0.95, 0.97, 1.0))
        sc.view_settings.exposure = a.exposure
        area_light(sc, (-2.2, -2.6, 2.6), (0, 0, 0.4), 2.4, a.key, (1.0, 0.98, 0.95))
        area_light(sc, (2.8, -1.5, 1.6), (0, 0, 0.5), 2.0, a.fill, (0.97, 0.98, 1.0))
        meta["exposure"] = a.exposure
        if a.shot == "full":
            cam = camera(sc, (-2.35, -3.35, 1.25), (0.05, 0.05, 0.45), lens=42)
        else:
            # close-up of the left seat cushion front face + arm, ~0.45 m away
            tgt = (-0.84, -SOFA["D"] / 2 + 0.005, SOFA["base_top"] + SOFA["seat_t"] / 2)
            cam = camera(sc, (tgt[0] + 0.10, tgt[1] - 0.44, tgt[2] + 0.16), tgt, lens=50)
            # measurement point: middle of the FLAT band of the seat cushion front face
            mp = Vector((-0.74, -SOFA["D"] / 2 + 0.005, SOFA["base_top"] + SOFA["seat_t"] / 2))
            bpy.context.view_layer.update()
            cd = cam.data
            cd.dof.use_dof = True
            cd.dof.focus_distance = -(cam.matrix_world.inverted() @ mp).z  # focus plane through mp
            cd.dof.aperture_fstop = 5.6
            ppm, c = px_per_mm_at(sc, cam, mp + Vector((-0.02, 0, 0)), mp + Vector((0.02, 0, 0)))
            meta["focus_point_px"] = c
            meta["px_per_mm_at_focus_horizontal"] = ppm
            ppv, _ = px_per_mm_at(sc, cam, mp + Vector((0, 0, -0.015)), mp + Vector((0, 0, 0.015)))
            meta["px_per_mm_at_focus_vertical"] = ppv
        # rough px/mm on the seat front face at sofa centre-left for the full shot
        if a.shot == "full":
            tgt = Vector((-0.5, -SOFA["D"] / 2, SOFA["base_top"] + SOFA["seat_t"] / 2))
            ppm, c = px_per_mm_at(sc, sc.camera, tgt + Vector((-0.05, 0, 0)), tgt + Vector((0.05, 0, 0)))
            meta["px_per_mm_seat_front"] = ppm
            meta["seat_front_px"] = c
    sc.render.filepath = os.path.abspath(a.out)
    bpy.ops.render.render(write_still=True)
    with open(os.path.splitext(a.out)[0] + ".json", "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1)
    print(json.dumps(meta))


if __name__ == "__main__":
    main()
