"""3D Matt. Run through the shared queue:
python C:/Users/marve/.claude/blenderq/blenderq.py -b --factory-startup -P matt.py -- OUTDIR SIZE SAMPLES BRISTLES [moods]"""
import bpy, sys, math, os
import numpy as np
from mathutils import Vector
out, size, samples, count = sys.argv[sys.argv.index('--') + 1:][:4]
moods = sys.argv[sys.argv.index('--') + 5:] or ['calm', 'worried', 'panic']
size, samples, count = int(size), int(samples), int(count)
here = os.path.dirname(os.path.abspath(__file__))
W, H, CZ = 1.25, 0.90, 1.42
img = bpy.data.images.load(os.path.join(here, 'mask.png'))
iw, ih = img.size
mask = np.array(img.pixels[:]).reshape(ih, iw, -1)[:, :, 0]

def bend(mood, x, z, d):
    x, z, d = (np.asarray(a, float) for a in (x, z, d))
    X, Z, top = np.abs(x) / W, z / H, np.clip(z / H, 0, 1)
    if mood == 'calm':
        return np.stack([x * 1.02, d + .10 * Z**2 + .05 * X**2 + .06 * z, CZ + z * .97 - .07 * X**2], -1)
    if mood == 'worried':
        return np.stack([x * .97, d + .16 * z - .34 * X**3 * (.3 + top), CZ + z - .10 * X**2 * top], -1)
    return np.stack([x * (.94 + .06 * top), d - .10 * z + .16 * X**2, CZ + .08 + z * 1.1 + .24 * X**3 * top], -1)

def mat(name, color, rough=.5, attr=False, **kw):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    for k, v in kw.items(): b.inputs[k.replace('_', ' ')].default_value = v
    if attr:
        a = m.node_tree.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'tint'
        m.node_tree.links.new(a.outputs['Color'], b.inputs['Base Color'])
    return m

def mesh(name, v, f, m, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.materials.append(m)
    me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons)); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o

def ball(loc, scale, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = scale; o.data.materials.append(m); bpy.ops.object.shade_smooth(); return o

def tube(pts, r, m):
    c = bpy.data.curves.new('tube', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 6; c.use_fill_caps = True; c.resolution_u = 16
    s = c.splines.new('BEZIER'); s.bezier_points.add(len(pts) - 1)
    for p, q in zip(s.bezier_points, pts):
        p.co = q; p.handle_left_type = p.handle_right_type = 'AUTO'
    o = bpy.data.objects.new('tube', c); bpy.context.collection.objects.link(o); c.materials.append(m)
    for q in (pts[0], pts[-1]): ball(q, (r, r, r), m)
    return o

def rounded(x, z, w, h, r=.16):
    dx, dz = np.clip(np.abs(x) - (w - r), 0, None), np.clip(np.abs(z) - (h - r), 0, None)
    both = (dx > 0) & (dz > 0)
    k = np.where(both, np.maximum(dx, dz) / np.maximum(np.hypot(dx, dz), 1e-9), 1)
    return np.where(both, np.sign(x) * (w - r + dx * k), x), np.where(both, np.sign(z) * (h - r + dz * k), z)

def build(mood):
    rng = np.random.default_rng(7)
    rubber = mat('rubber', (.035, .028, .024), .5); red = mat('mitten', (.62, .025, .018), .45)
    white, black = mat('eye', (.92, .90, .85), .12, Coat_Weight=1.0), mat('pupil', (.004, .004, .005), .08)
    coir = mat('coir', (.5, .3, .1), .85, attr=True)
    dark = mat('brow', (.045, .022, .010), .8)
    water = mat('sweat', (.16, .55, .95), .04, Coat_Weight=1.0, Transmission_Weight=.35)
    # rubber backing
    nx, nz = 72, 52
    gx, gz = np.meshgrid(np.linspace(-W - .05, W + .05, nx), np.linspace(-H - .05, H + .05, nz))
    gx, gz = rounded(gx.ravel(), gz.ravel(), W + .05, H + .05, .2)
    v = np.concatenate([bend(mood, gx, gz, 0 * gx), bend(mood, gx, gz, 0 * gx + .10)])
    n = nx * nz; f = []
    for j in range(nz - 1):
        for i in range(nx - 1):
            a = j * nx + i; f += [(a, a + 1, a + nx + 1, a + nx), (n + a, n + a + nx, n + a + nx + 1, n + a + 1)]
    edge = [*range(nx), *[j * nx + nx - 1 for j in range(1, nz)], *[(nz - 1) * nx + i for i in range(nx - 2, -1, -1)], *[j * nx for j in range(nz - 2, 0, -1)]]
    f += [(a, n + a, n + b, b) for a, b in zip(edge, edge[1:] + edge[:1])]
    mesh('backing', v.tolist(), f, rubber)
    # bristles: one thin three-sided spike each
    x, z = rounded(rng.uniform(-W, W, count), rng.uniform(-H, H, count), W, H)
    tx, tz = x + rng.normal(0, .013, count), z + rng.normal(0, .013, count)
    L, th, r = rng.uniform(.10, .165, count), rng.uniform(0, 6.283, count), rng.uniform(.0045, .008, count)
    vs = np.empty((count, 4, 3))
    for k in range(3): vs[:, k] = bend(mood, x + r * np.cos(th + k * 2.094), z + r * np.sin(th + k * 2.094), 0 * x + .005)
    vs[:, 3] = bend(mood, tx, tz, -L)
    b = np.arange(count)[:, None] * 4
    faces = np.concatenate([b + [0, 1, 3], b + [1, 2, 3], b + [2, 0, 3]]).astype(np.int32)
    me = bpy.data.meshes.new('coir'); me.vertices.add(count * 4); me.vertices.foreach_set('co', vs.ravel())
    me.loops.add(faces.size); me.loops.foreach_set('vertex_index', faces.ravel())
    me.polygons.add(len(faces)); me.polygons.foreach_set('loop_start', np.arange(len(faces), dtype=np.int32) * 3)
    me.update(calc_edges=True); me.validate(); me.materials.append(coir)
    px = np.clip(((x + W) / (2 * W) * iw).astype(int), 0, iw - 1); pz = np.clip(((z + H) / (2 * H) * ih).astype(int), 0, ih - 1)
    ink = mask[pz, px][:, None] > .5
    c = np.where(ink, [.022, .010, .005], [.74, .43, .15]) * rng.uniform(.62, 1.4, (count, 1))
    col = np.ones((count, 4, 4)); col[:, :, :3] = c[:, None, :]; col[:, :3, :3] *= .45
    a = me.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', col.ravel())
    bpy.context.collection.objects.link(bpy.data.objects.new('coir', me))
    P = lambda x, z, d: Vector(bend(mood, x, z, d).tolist())
    # face
    big = {'calm': 1.0, 'worried': 1.08, 'panic': 1.22}[mood]
    look = {'calm': (.0, -.02), 'worried': (.13, .05), 'panic': (0, 0)}[mood]
    pup = {'calm': .155, 'worried': .115, 'panic': .062}[mood]
    for s in (-1, 1):
        k = big * (1.1 if mood == 'panic' and s > 0 else 1)
        ex, ez = .37 * s * (1.1 if mood == 'panic' else 1), .33
        e = P(ex, ez, -.17); ball(e, (.33 * k, .20 * k, .36 * k), white)
        o = Vector((look[0] - .05 * s * (mood == 'calm'), 0, look[1]))
        y = -.20 * k * math.sqrt(max(.05, 1 - (o.x / (.33 * k))**2 - (o.z / (.36 * k))**2))
        ball(e + o + Vector((0, y + .012, 0)), (pup, .035, pup * 1.12), black)
        ball(e + o + Vector((-.05, y - .024, .055)) if mood != 'panic' else e + o + Vector((-.02, y - .024, .022)), (pup * .27, .012, pup * .27), white)
        bz = {'calm': .47, 'worried': .50, 'panic': .62}[mood] * 1.0
        tilt = {'calm': -.02, 'worried': .13, 'panic': .15}[mood]
        base = e + Vector((0, -.12, bz))
        tube([base + Vector((-.24 * s, 0, tilt)), base + Vector((0, -.02, .05)), base + Vector((.24 * s, .02, -tilt))], .052, dark)
    if mood == 'calm':
        tube([P(-.24, -.17, -.21), P(0, -.27, -.23), P(.24, -.17, -.21)], .034, black)
    elif mood == 'worried':
        tube([P(-.30 + .12 * i, -.20 + (.045 if i % 2 else -.045), -.22) for i in range(6)], .036, black)
    else:
        mouth = P(0, -.24, -.16); throat = mat('mouth', (.16, .008, .01), .4); tongue = mat('tongue', (.75, .10, .10), .3)
        ball(mouth, (.36, .07, .25), black); ball(mouth + Vector((0, -.03, 0)), (.315, .06, .205), throat)
        ball(mouth + Vector((0, -.065, -.11)), (.19, .045, .085), tongue)
        ball(mouth + Vector((0, -.07, .135)), (.21, .035, .05), white)
    # limbs
    for s in (-1, 1):
        a = P(1.24 * s, -.05, .05)
        if mood == 'calm': pts = [a, a + Vector((.30 * s, -.05, -.22)), a + Vector((.24 * s, -.14, -.58))]
        elif mood == 'worried': pts = [a, a + Vector((.34 * s, -.22, -.12)), P(.93 * s, .02, -.42)]
        else: pts = [a, a + Vector((.46 * s, -.10, .18)), a + Vector((.42 * s, -.16, .98 if s > 0 else .88))]
        tube(pts, .062, rubber); h = pts[-1]
        ball(h, (.165, .13, .18), red); ball(h + Vector((-.12 * s, -.05, .06)), (.06, .06, .105), red, (0, -.6 * s, 0))
        if mood == 'panic':
            for q in (-.09, 0, .09): ball(h + Vector((q, 0, .17 - abs(q) * .4)), (.048, .048, .115), red, (0, q * 4, 0))
        l = P(.55 * s, -H, .05); foot = Vector(((.60 if mood != 'worried' else .42) * s, -.05, .07))
        tube([l + Vector((0, 0, .05)), (l + foot) / 2 + Vector((.05 * s * (mood != 'worried'), 0, 0)), foot], .07, rubber)
        ball(foot + Vector((.03 * s, -.13, .0)), (.20, .31, .12), red)
    # sweat
    drops = {'calm': [], 'worried': [(1.02, .62, -.30, .10, 0), (-1.0, .30, -.30, .075, 0)],
             'panic': [(1.32, 1.18, -.2, .12, -.7), (-1.30, 1.22, -.2, .11, .7), (.82, 1.42, -.2, .09, -.35), (-.78, 1.46, -.2, .10, .35), (1.05, .45, -.3, .10, 0)]}[mood]
    for dx, dz, dd, r, ro in drops:
        o = ball(P(0, 0, dd) + Vector((dx, 0, dz)), (1, 1, 1), water, (0, -ro, 0))
        for vert in o.data.vertices:
            t = max(0, vert.co.z); vert.co.x *= (1 - t)**.6 if t < 1 else 0; vert.co.y *= (1 - t)**.6 if t < 1 else 0; vert.co.z = vert.co.z + t * .9
        o.scale = (r, r, r)

def area(loc, power, sz, color, target=(0, 0, 1.4)):
    l = bpy.data.lights.new('a', 'AREA'); l.energy = power; l.size = sz; l.color = color
    o = bpy.data.objects.new('a', l); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); bpy.context.collection.objects.link(o)

for mood in moods:
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    build(mood)
    area((-3.2, -4.2, 5.0), 420, 2.2, (1, .93, .82)); area((4.2, -3.6, 2.2), 120, 3.0, (.80, .88, 1)); area((2.4, 3.6, 4.2), 520, 1.6, (1, .80, .55)); area((-3, 3, 2.5), 260, 1.6, (.7, .82, 1))
    cd = bpy.data.cameras.new('c'); cd.lens = 78; cam = bpy.data.objects.new('c', cd); cam.location = (-1.9, -8.6, 2.35)
    cam.rotation_euler = (Vector((0, 0, 1.50)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); bpy.context.collection.objects.link(cam)
    s = bpy.context.scene; s.camera = cam; s.render.engine = 'CYCLES'; s.cycles.samples = samples; s.cycles.use_denoising = True
    pr = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            pr.compute_device_type = t; pr.get_devices()
            for dv in pr.devices: dv.use = dv.type == t
            s.cycles.device = 'GPU'; break
        except TypeError: pass
    if s.world is None: s.world = bpy.data.worlds.new('w')
    s.world.use_nodes = True
    bg = next((n for n in s.world.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg: bg.inputs[0].default_value = (.55, .60, .70, 1); bg.inputs[1].default_value = .35
    s.render.film_transparent = True; s.render.resolution_x = size; s.render.resolution_y = int(size * .92); s.render.resolution_percentage = 100
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'; s.view_settings.exposure = .25
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    s.render.filepath = os.path.join(os.path.abspath(out), f'matt-{mood}.png'); bpy.ops.render.render(write_still=True)
    print('RENDERED', mood, flush=True)
