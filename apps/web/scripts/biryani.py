"""
The biryani of the landing page: every grain, leaf and spice is modelled here and rendered with a clear background.

  blender -b -P apps/web/scripts/biryani.py -- <what> <pixels> <samples> <frames> <folder>

what: spoon (14 frames), plate (22), grain (one frame; its number 0 to 3 is the colour) or an ingredient (30): chilli, mint, cashew,
paneer, onion, anise, cardamom, peanut, lime. Then run pack_story.py. Made with Blender 5.3, on the processor.
"""
import bpy, math, random, sys
from mathutils import Vector, Matrix, Euler, noise
args = sys.argv[sys.argv.index("--") + 1:]; what, size, samples = args[0], int(args[1]), int(args[2]); frames = int(args[3]) if len(args) > 3 else 1
OUT = args[4].rstrip("/") + "/"
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; rnd = random.Random(7)
S.render.engine = "CYCLES"; S.cycles.device = "CPU"; S.cycles.samples = samples; S.cycles.use_denoising = True; S.cycles.max_bounces = 6; S.cycles.use_adaptive_sampling = True; S.cycles.adaptive_threshold = .03
S.render.film_transparent = True; S.render.image_settings.file_format = "PNG"; S.render.image_settings.color_mode = "RGBA"; S.render.use_persistent_data = True
try: S.view_settings.view_transform = "AgX"; S.view_settings.look = "AgX - Medium High Contrast"
except Exception as e: print("look", e)
S.view_settings.exposure = .35
def lin(h): return tuple(((int(h[i:i+2], 16) / 255) ** 2.2) for i in (1, 3, 5)) + (1,)
def mat(name, colour, rough=.5, sss=0, metal=0, coat=0, vary=None, scale=6, bump=0, bscale=40, radius=(1, .5, .25)):
    m = bpy.data.materials.new(name); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links; b = next(n for n in N if n.type == "BSDF_PRINCIPLED")
    I = b.inputs; I["Base Color"].default_value = lin(colour); I["Roughness"].default_value = rough; I["Metallic"].default_value = metal
    if sss: I["Subsurface Weight"].default_value = sss; I["Subsurface Radius"].default_value = radius; I["Subsurface Scale"].default_value = .05
    if coat: I["Coat Weight"].default_value = coat; I["Coat Roughness"].default_value = .12
    co = N.new("ShaderNodeTexCoord")
    if vary:
        t = N.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = scale; t.inputs["Detail"].default_value = 6; r = N.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].position = .35; r.color_ramp.elements[1].position = .65
        r.color_ramp.elements[0].color = lin(colour); r.color_ramp.elements[1].color = lin(vary); L.new(co.outputs["Object"], t.inputs["Vector"]); L.new(t.outputs[0], r.inputs[0]); L.new(r.outputs[0], I["Base Color"])
    if bump:
        t = N.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = bscale; t.inputs["Detail"].default_value = 5; u = N.new("ShaderNodeBump"); u.inputs["Strength"].default_value = bump; u.inputs["Distance"].default_value = .02; L.new(co.outputs["Object"], t.inputs["Vector"]); L.new(t.outputs[0], u.inputs["Height"]); L.new(u.outputs[0], I["Normal"])
    return m
def mesh(name, verts, faces, m, smooth=True, sub=0):
    d = bpy.data.meshes.new(name); d.from_pydata(verts, [], faces); d.update(); d.materials.append(m)
    if smooth: d.polygons.foreach_set("use_smooth", [True] * len(d.polygons))
    o = bpy.data.objects.new(name, d)
    if sub: k = o.modifiers.new("s", "SUBSURF"); k.levels = k.render_levels = sub
    return o
def tube(name, path, radius, m, sides=14, flat=1.0, sub=0):
    P = [Vector(p) for p in path]; n = len(P); V = []; up = Vector((0, 0, 1))
    for i, p in enumerate(P):
        t = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized(); a = t.cross(up); a = a.normalized() if a.length > .01 else Vector((1, 0, 0)); b = a.cross(t); r = radius(i / (n - 1))
        for k in range(sides): q = 2 * math.pi * k / sides; V.append(p + a * math.cos(q) * r + b * math.sin(q) * r * flat)
    F = [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k) for i in range(n - 1) for k in range(sides)]
    F += [tuple(range(sides))[::-1], tuple((n - 1) * sides + k for k in range(sides))]; return mesh(name, V, F, m, sub=sub)
def lathe(name, prof, m, seg=96):
    V = [(r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), z) for r, z in prof for k in range(seg)]
    F = [(i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k) for i in range(len(prof) - 1) for k in range(seg)]; return mesh(name, V, F, m)
def ball(name, m, fn, u=32, v=20):
    V = []; F = []
    for j in range(v + 1):
        for i in range(u): a = 2 * math.pi * i / u; b = math.pi * j / v; V.append(fn(Vector((math.sin(b) * math.cos(a), math.sin(b) * math.sin(a), math.cos(b))), a, b))
    for j in range(v):
        for i in range(u): F.append((j * u + i, (j + 1) * u + i, (j + 1) * u + (i + 1) % u, j * u + (i + 1) % u))
    return mesh(name, V, F, m)
def add(o, loc=(0, 0, 0), rot=(0, 0, 0), s=1, parent=None):
    c = o.copy(); S.collection.objects.link(c); c.location = loc; c.rotation_euler = rot; c.scale = (s, s, s) if not isinstance(s, tuple) else s
    if parent: c.parent = parent
    return c
# --- materials and ingredients
RICE = [mat("r0", "#fff0cf", .38, .55, radius=(1, .7, .35)), mat("r1", "#ffe9b0", .38, .5), mat("r2", "#ffc21f", .36, .45, radius=(1, .5, .05)), mat("r3", "#f58a0c", .36, .4, radius=(1, .35, .05))]
def grain(m): return ball("grain", m, lambda p, a, b: Vector((p.x * .54 , p.y * .084 * (1 - .25 * p.x * p.x) + .05 * p.x * p.x, p.z * .08 * (1 - .25 * p.x * p.x))), 12, 10)
GRAIN = [grain(m) for m in RICE]
def chilli():
    m = mat("chilli", "#c60a08", .22, .15, coat=.8, vary="#e52a0c", scale=2); path = [(-1 + 2 * t, .32 * math.sin(t * 2.6), .16 * math.sin(t * 4)) for t in [i / 30 for i in range(31)]]
    return [tube("chilli", path, lambda t: max(.004, .17 * (min(1, t * 9 + .35)) * (1 - t ** 2.6) ** .75), m, 18), tube("stem", [(-1.42 + .05 * i, -.13 + .012 * i, .10 - .011 * i) for i in range(10)], lambda t: .035 + .06 * t ** 4, mat("stem", "#5d8a1e", .5, vary="#7fae2c"), 10)]
def mint():
    m = mat("leaf", "#2f8a1c", .42, .25, coat=.15, vary="#4fae2a", scale=3, bump=.5, bscale=9, radius=(.3, 1, .1)); n, k = 40, 18; V = []
    for i in range(n + 1):
        t = i / n; w = .52 * math.sin(math.pi * t ** .8) ** .8 * (1 + .07 * (i % 4 < 2) * (t > .05))
        for j in range(k + 1): s = j / k * 2 - 1; vein = .035 * abs(math.sin((t * 9 - abs(s) * 2.2) * math.pi)); V.append((-1 + 2 * t, s * w, .28 * math.sin(t * math.pi) + .26 * abs(s) ** 1.4 * w - .05 * (abs(s) < .06) + vein * abs(s) + .06 * math.sin(t * 9 + s * 3)))
    F = [(i * (k + 1) + j, i * (k + 1) + j + 1, (i + 1) * (k + 1) + j + 1, (i + 1) * (k + 1) + j) for i in range(n) for j in range(k)]; o = mesh("mint", V, F, m); q = o.modifiers.new("t", "SOLIDIFY"); q.thickness = .015
    return [o, tube("mstem", [(-1.35 + .04 * i, 0, -.02 + .002 * i) for i in range(11)], lambda t: .03, mat("ms", "#6aa336", .5), 8)]
def cashew():
    m = mat("cashew", "#f3cf8e", .35, .35, coat=.2, vary="#dc9a45", scale=1.6, bump=.12, bscale=14); path = [(.8 * math.cos(a), .8 * math.sin(a), 0) for a in [math.pi * (.02 + .96 * i / 26) for i in range(27)]]
    return [tube("cashew", path, lambda t: .34 * math.sin(math.pi * (.06 + .88 * t)) ** .5 * (1.12 - .3 * t), m, 20, .85)]
def paneer():
    m = mat("paneer", "#fff0d0", .5, .45, vary="#e8a13a", scale=1.5, bump=.25, bscale=7); bpy.ops.mesh.primitive_cube_add(size=1.35); o = bpy.context.object; o.data.materials.append(m); o.scale = (1, .9, .72); b = o.modifiers.new("b", "BEVEL"); b.width = .13; b.segments = 5; s = o.modifiers.new("s", "SUBSURF"); s.render_levels = 3; d = o.modifiers.new("d", "DISPLACE"); t = bpy.data.textures.new("pt", "CLOUDS"); t.noise_scale = .5; d.texture = t; d.strength = .09
    o.data.polygons.foreach_set("use_smooth", [True] * 6); bpy.context.collection.objects.unlink(o); return [o]
def onion():
    m = mat("fried", "#8a3f0d", .3, .2, coat=.5, vary="#d07a20", scale=2.5); out = []
    for k in range(3):
        ph = k * 2.1; path = [((.95 - .16 * k) * math.cos(a) * (1 + .1 * math.sin(3 * a + ph)), (.8 - .15 * k) * math.sin(a), .22 * math.sin(2 * a + ph) + .1 * k) for a in [(.25 + 5.3 * i / 60) + ph for i in range(61)]]; out.append(tube("on", path, lambda t: .075 * (1 - .5 * abs(2 * t - 1) ** 6), m, 8, 2.1))
    return out
def anise():
    m = mat("anise", "#6b2f12", .45, .05, vary="#95502a", scale=5, bump=.4, bscale=18); seed = mat("seed", "#b4551c", .12, coat=1); out = []
    for k in range(8):
        a = k * math.pi / 4 + rnd.uniform(-.06, .06); R = Matrix.Rotation(a, 4, "Z"); L = rnd.uniform(.85, 1.02)
        for side in (-1, 1): 
            o = ball("petal", m, lambda p, i, j: Vector((.12 + (p.x + 1) / 2 * L, side * (.045 + .1 * abs(p.y) * (1 - ((p.x + .1)) ** 2 * .75)), p.z * .17 * (1 - .8 * max(0, p.x) ** 2) + .1 * ((p.x + 1) / 2) ** 2)), 20, 12); o.matrix_world = R; out.append(o)
        o = ball("seed", seed, lambda p, i, j: Vector((.5 + p.x * .13, p.y * .055, .08 + p.z * .09)), 14, 10); o.matrix_world = R; out.append(o)
    return out
def cardamom():
    m = mat("card", "#8da852", .55, .15, vary="#b9c878", scale=2, bump=.2, bscale=20); return [ball("card", m, lambda p, a, b: Vector((p.x * .42 * (1 + .07 * abs(math.cos(a * 4.5))), p.y * .42 * (1 + .07 * abs(math.cos(a * 4.5))), p.z * 1.0)), 90, 26)]
def peanut():
    m = mat("shell", "#dcb478", .62, .15, vary="#b98546", scale=4, bump=.35, bscale=22)
    def f(p, a, b): z = p.z; w = (.40 - .13 * math.exp(-(z / .22) ** 2)); r = math.sqrt(max(0, 1 - z ** 6)) * w; ridge = 1 + .035 * abs(math.sin(a * 5)) + .03 * abs(math.sin(z * 11 + math.sin(a * 5))); return Vector((math.cos(a) * r * ridge + .10 * z * z, math.sin(a) * r * ridge, z * 1.02))
    return [ball("shell", m, f, 80, 60)]
def lime():
    peel = mat("peel", "#5f9c1a", .32, .2, coat=.35, vary="#86bd2b", scale=3, bump=.35, bscale=60); flesh = mat("flesh", "#cfe37a", .12, .7, coat=1, vary="#b4d455", scale=9, bump=.5, bscale=16, radius=(.6, 1, .2)); pith = mat("pith", "#f6f7dd", .5, .4); out = []
    def half(p, a, b): z = min(0, p.z); return Vector((p.x, p.y, z * 1.02)) if p.z < 0 else Vector((p.x * 1, p.y * 1, 0))
    out.append(ball("peel", peel, half, 64, 40)); out.append(lathe("pith", [(0, .004), (.955, .012), (.985, .006), (1, 0)], pith))
    for k in range(10):
        a0 = k * math.pi / 5 + .05; a1 = (k + 1) * math.pi / 5 - .05; n = 8; V = [(.07 * math.cos((a0 + a1) / 2), .07 * math.sin((a0 + a1) / 2), .02)]; 
        for r, z in ((.35, .075), (.62, .08), (.82, .06), (.87, .012)): V += [(r * math.cos(a0 + (a1 - a0) * i / n), r * math.sin(a0 + (a1 - a0) * i / n), z if 0 < i < n else .015) for i in range(n + 1)]
        F = [(0, 1 + i, 2 + i) for i in range(n)] + [(1 + q * (n + 1) + i, 1 + (q + 1) * (n + 1) + i, 2 + (q + 1) * (n + 1) + i, 2 + q * (n + 1) + i) for q in range(3) for i in range(n)]; out.append(mesh("seg", V, F, flesh, sub=1))
    return out
KINDS = dict(chilli=chilli, mint=mint, cashew=cashew, paneer=paneer, onion=onion, anise=anise, cardamom=cardamom, peanut=peanut, lime=lime)
made = {}
def put(kind, loc, rot, s, parent=None):
    parts = made.setdefault(kind, KINDS[kind]()); e = bpy.data.objects.new(kind, None); S.collection.objects.link(e)
    for p in parts: c = p.copy(); S.collection.objects.link(c); c.parent = e; c.matrix_parent_inverse = Matrix()
    e.location = loc; e.rotation_euler = rot; e.scale = (s, s, s)
    if parent: e.parent = parent
    return e
def tilt(normal, spin, wobble=0): 
    q = Vector((0, 0, 1)).rotation_difference(normal); e = (q.to_matrix() @ Matrix.Rotation(spin, 3, "Z") @ Euler((rnd.uniform(-wobble, wobble), rnd.uniform(-wobble, wobble), 0)).to_matrix()).to_euler(); return e
def heap(rx, ry, h, count, length, parent=None, z0=0, garnish=()):
    def z(x, y): r = min(1, math.hypot(x / rx, y / ry)); return z0 + h * (1 - r ** 2.3) ** .75 + .05 * h * noise.noise(Vector((x * 4, y * 4, 3)))
    def nor(x, y): e = .02; return Vector((z(x - e, y) - z(x + e, y), z(x, y - e) - z(x, y + e), 2 * e)).normalized()
    base = ball("base", mat("base", "#c98a1c", .6), lambda p, a, b: Vector((p.x * rx * .97, p.y * ry * .97, (z(p.x * rx * .97, p.y * ry * .97) - .02) if p.z >= 0 else z0 - .02)), 48, 40); base = add(base, parent=parent)
    for i in range(count):
        a = rnd.uniform(0, 2 * math.pi); r = math.sqrt(rnd.random()) * 1.02; x, y = r * math.cos(a) * rx, r * math.sin(a) * ry; k = noise.noise(Vector((x * 1.6 + 5, y * 1.6, 1))); w = [.62, .22, .1, .06] if k < .02 else [.12, .22, .36, .30]
        g = GRAIN[rnd.choices(range(4), w)[0]]; add(g, (x, y, z(x, y) + rnd.uniform(-.006, .035)), tilt(nor(x, y), rnd.uniform(0, 6.28), .42), length * rnd.uniform(.82, 1.12), parent)
    for kind, x, y, s, spin, lift in garnish: put(kind, (x, y, z(x, y) + lift), tilt(nor(x, y), spin, .25), s, parent)
def light(kind, loc, energy, sz, colour, target=(0, 0, 0)):
    d = bpy.data.lights.new("l", kind); d.energy = energy; d.color = lin(colour)[:3]; d.size = sz; o = bpy.data.objects.new("l", d); S.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
def camera(loc, target, lens): c = bpy.data.cameras.new("c"); c.lens = lens; o = bpy.data.objects.new("c", c); S.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); S.camera = o; return o
w = bpy.data.worlds.new("w"); S.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND"); bg.inputs[0].default_value = lin("#ffd9a8"); bg.inputs[1].default_value = .4
light("AREA", (-4, -2.5, 5), 520, 2.5, "#fff1dc"); light("AREA", (4.5, -3, 2.5), 130, 3, "#ffd3a6"); light("AREA", (1.5, 4.5, 3.5), 420, 2, "#ffe0b0")
S.render.resolution_x = S.render.resolution_y = size
def shoot(name): S.render.filepath = OUT + name; bpy.ops.render.render(write_still=True)
if what in KINDS or what == "grain":
    if what == "grain": e = add(GRAIN[frames % 4], s=2.1); frames = 1
    else: e = put(what, (0, 0, 0), (0, 0, 0), {"lime": 1.0, "anise": .95}.get(what, 1))
    camera((0, -6.2, 2.6), (0, 0, 0), 72); base = Euler({"lime": (.7, .2, 0), "anise": (.55, .1, 0), "cashew": (.5, 0, 0), "onion": (.4, 0, 0), "mint": (.35, 0, .3), "peanut": (.15, 1.25, .25), "cardamom": (.15, 1.2, .3)}.get(what, (.2, 0, .3))).to_matrix(); axis = Vector((.35, .25, 1)).normalized()
    for f in range(frames): e.rotation_euler = (Matrix.Rotation(2 * math.pi * f / frames, 3, axis) @ base).to_euler(); shoot(f"{what}-{f:02d}.png")
if what == "plate":
    S.render.resolution_y = int(size * .72); dark = mat("glaze", "#2a0a18", .28, coat=.7, vary="#3d1024", scale=4); gold = mat("gold", "#e0a637", .2, metal=1)
    add(lathe("plate", [(0, .02), (1.35, .02), (1.62, .07), (2.02, .27), (2.09, .30), (2.10, .275), (2.02, .235), (1.6, .0), (1.2, -.06), (0, -.06)], dark)); add(lathe("rim", [(2.045, .285), (2.08, .312), (2.115, .29), (2.10, .262)], gold))
    garnish = [("paneer", -.55, -.55, .23, .4, .07), ("paneer", .5, -.72, .22, 1.3, .06), ("paneer", .1, .25, .23, 2.2, .07), ("paneer", .85, .1, .2, .9, .06), ("paneer", -.95, .15, .2, .2, .06), ("mint", -.12, -.32, .3, .5, .13), ("mint", .05, -.2, .27, 2.4, .16), ("mint", -.3, -.12, .25, 4.1, .14), ("chilli", .35, -.35, .34, .7, .1), ("chilli", -.75, -.2, .3, 2.6, .1), ("onion", .3, -.05, .24, 1, .08), ("onion", -.35, .4, .24, 3, .07), ("onion", .7, -.45, .2, 5, .07), ("onion", -.2, -.85, .2, 2, .06), ("cashew", -.35, -.75, .15, 1, .05), ("cashew", .62, .42, .15, 3, .05), ("cashew", .2, -.95, .14, 4, .05), ("anise", -.68, -.78, .17, 0, .06), ("cardamom", .95, -.4, .1, 1, .05), ("paneer", -.1, -1.02, .21, 2.9, .06), ("mint", .42, -.98, .2, 3.6, .09), ("mint", -.88, -.5, .2, 1.1, .09), ("cashew", -.55, -1.0, .13, 2, .05), ("chilli", .05, -.68, .26, 3.4, .09), ("onion", .98, -.72, .16, 2, .05), ("onion", -1.05, -.45, .16, 3, .05)]
    heap(1.42, 1.42, .74, 5200, .2, z0=.03, garnish=garnish); put("lime", (1.52, -.78, .22), (-.5, .5, .5), .27); put("lime", (1.68, -.35, .24), (-.75, .1, 1.4), .25)
    
    if frames == 1: camera((0, -7.2, 4.7), (0, -.02, .22), 62); shoot("plate.png")
    else:
        S.render.resolution_y = size; c = camera((0, -8.4, 1), (0, 0, .2), 62)
        for f in range(frames):
            t = f / (frames - 1); e = math.radians(14 + 74 * t); a = math.radians(-90 - 50 + 50 * t); q = Vector((8.4 * math.cos(e) * math.cos(a), 8.4 * math.cos(e) * math.sin(a), 8.4 * math.sin(e) + .2)); c.location = q; c.rotation_euler = (Vector((0, 0, .2)) - q).to_track_quat("-Z", "Y").to_euler(); shoot(f"orbit-{f:02d}.png")
if what == "spoon":
    brass = mat("brass", "#dfa63c", .2, metal=1, bump=.05, bscale=5); root = bpy.data.objects.new("root", None); S.collection.objects.link(root)
    prof = [(0, -.42), (.3, -.40), (.6, -.30), (.85, -.12), (.97, .02), (1, .06), (.985, .075), (.95, .03), (.82, -.09), (.58, -.255), (.3, -.35), (0, -.37)]; b = add(lathe("bowl", prof, brass), s=(1.25, .92, 1), parent=root)
    add(tube("handle", [(1.16 + 2.5 * t, 0, .05 + .8 * t ** 1.25) for t in [i / 40 for i in range(41)]], lambda t: .085 + .09 * (1 - t) ** 5 + .06 * math.sin(max(0, t - .72) / .28 * math.pi * .72), brass, 20, .42), parent=root)
    heap(1.16, .84, .62, 2300, .2, root, -.02, [("paneer", -.32, -.28, .25, .4, .08), ("paneer", .42, -.12, .23, 1.2, .07), ("paneer", .02, .3, .22, 2, .06), ("mint", .02, -.12, .32, .5, .15), ("mint", .16, .02, .28, 2.5, .18), ("chilli", -.55, -.02, .33, 1.9, .1), ("onion", .22, -.42, .22, 1, .07), ("onion", -.1, .1, .22, 3, .09), ("cashew", -.02, -.5, .15, 1, .06), ("cashew", .7, .12, .14, 3, .05), ("anise", .62, -.32, .15, .3, .06)])
    root.rotation_euler = (.12, -.5, -.32); camera((.3, -8.6, 2.6), (.95, 0, .52), 58)
    if frames == 1: shoot("spoon.png")
    else:
        c = S.camera; T = Vector((.95, 0, .52))
        for f in range(frames):
            t = f / (frames - 1); e = math.radians(6 + 50 * t); a = math.radians(-90 - 22 + 60 * t); q = T + Vector((8.7 * math.cos(e) * math.cos(a), 8.7 * math.cos(e) * math.sin(a), 8.7 * math.sin(e))); c.location = q; c.rotation_euler = (T - q).to_track_quat("-Z", "Y").to_euler(); shoot(f"turn-{f:02d}.png")
