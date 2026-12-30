"""3D Matt. Run through the shared queue:
python C:/Users/marve/.claude/blenderq/blenderq.py -b --factory-startup -P matt.py -- OUTDIR SIZE SAMPLES BRISTLES [moods]"""
import bpy, sys, math, os
import numpy as np
from mathutils import Vector
out, size, samples, count = sys.argv[sys.argv.index('--') + 1:][:4]
moods = sys.argv[sys.argv.index('--') + 5:] or ['calm', 'worried', 'panic']
size, samples, count = int(size), int(samples), int(count)
here = os.path.dirname(os.path.abspath(__file__))
C = dict(W=1.05, H=.90, r=.36, cz=1.12, thick=.13, eye=(.365, .355, -.08), pup=.27, mouth=-.53, cheek=(.77, -.43), limbs=.5)

def surf(mood, x, z):
    W, H = C['W'], C['H']; X, Z, top = np.abs(x) / W, z / H, np.clip(z / H, 0, 1)
    puff = -.16 * np.clip(1 - X**2, 0, 1) * np.clip(1 - Z**2, 0, 1)
    if mood == 'calm': return np.stack([x * (1 - .05 * Z), puff + .10 * z, C['cz'] + z - .05 * X**2], -1)
    if mood == 'worried':   # shrinks, corners droop forward
        return np.stack([x * (1 - .04 * Z), puff + .17 * z - .26 * X**3 * top, C['cz'] - .05 + z * .95 - .15 * X**3 * top - .03 * X**2], -1)
    return np.stack([x * (.96 + .04 * Z), puff - .06 * z + .12 * X**2 * top, C['cz'] + .06 + z * 1.05 + .24 * X**3 * top], -1)

def bend(n, x, z, d):
    x, z, d = np.broadcast_arrays(*(np.asarray(q, float) for q in (x, z, d))); e = 1e-3; p = surf(n, x, z)
    nr = np.cross(surf(n, x + e, z) - surf(n, x - e, z), surf(n, x, z + e) - surf(n, x, z - e)); nr = nr / np.maximum(np.linalg.norm(nr, axis=-1, keepdims=True), 1e-12)
    return p - nr * d[..., None]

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

def rounded(x, z, w, h, r):
    dx, dz = np.clip(np.abs(x) - (w - r), 0, None), np.clip(np.abs(z) - (h - r), 0, None)
    both = (dx > 0) & (dz > 0)
    k = np.where(both, np.maximum(dx, dz) / np.maximum(np.hypot(dx, dz), 1e-9), 1)
    return np.where(both, np.sign(x) * (w - r + dx * k), x), np.where(both, np.sign(z) * (h - r + dz * k), z)

def build(n):
    c = C; W, H, r0 = c['W'], c['H'], c['r']; rng = np.random.default_rng(7)
    img = bpy.data.images.load(os.path.join(here, 'mask-matt.png'), check_existing=True); iw, ih = img.size
    mask = np.array(img.pixels[:]).reshape(ih, iw, -1)[:, :, 0]
    rubber = mat('rubber', (.035, .028, .024), .5); red = mat('mitten', (.62, .025, .018), .45)
    white, black = mat('eye', (.95, .93, .89), .08, Coat_Weight=1.0), mat('pupil', (.004, .003, .003), .05, Coat_Weight=1.0)
    iris = mat('iris', (.16, .055, .015), .12, Coat_Weight=1.0); glint = mat('glint', (1, 1, 1), .2, Emission_Strength=1.6, Emission_Color=(1, 1, 1, 1))
    coir = mat('coir', (.5, .3, .1), .85, attr=True); ink_m = mat('ink', (.02, .010, .006), .35)
    nx, nz = 110, 90; b = .045
    gx, gz = np.meshgrid(np.linspace(-W - b, W + b, nx), np.linspace(-H - b, H + b, nz)); gx, gz = rounded(gx.ravel(), gz.ravel(), W + b, H + b, r0 + b)
    v = np.concatenate([bend(n, gx, gz, 0 * gx), bend(n, gx, gz, 0 * gx + c['thick'])]); m = nx * nz; f = []
    for j in range(nz - 1):
        for i in range(nx - 1):
            a = j * nx + i; f += [(a, a + 1, a + nx + 1, a + nx), (m + a, m + a + nx, m + a + nx + 1, m + a + 1)]
    edge = [*range(nx), *[j * nx + nx - 1 for j in range(1, nz)], *[(nz - 1) * nx + i for i in range(nx - 2, -1, -1)], *[j * nx for j in range(nz - 2, 0, -1)]]
    f += [(a, m + a, m + q, q) for a, q in zip(edge, edge[1:] + edge[:1])]; mesh('backing', v.tolist(), f, rubber)
    x, z = rounded(rng.uniform(-W, W, count), rng.uniform(-H, H, count), W, H, r0)
    tx, tz = x + rng.normal(0, .014, count), z + rng.normal(0, .014, count)
    L, th, r = rng.uniform(.10, .155, count), rng.uniform(0, 6.283, count), rng.uniform(.0045, .0075, count); vs = np.empty((count, 4, 3))
    for k in range(3): vs[:, k] = bend(n, x + r * np.cos(th + k * 2.094), z + r * np.sin(th + k * 2.094), 0 * x + .005)
    vs[:, 3] = bend(n, tx, tz, -L)
    q = np.arange(count)[:, None] * 4; faces = np.concatenate([q + [0, 1, 3], q + [1, 2, 3], q + [2, 0, 3]]).astype(np.int32)
    me = bpy.data.meshes.new('coir'); me.vertices.add(count * 4); me.vertices.foreach_set('co', vs.ravel())
    me.loops.add(faces.size); me.loops.foreach_set('vertex_index', faces.ravel()); me.polygons.add(len(faces)); me.polygons.foreach_set('loop_start', np.arange(len(faces), dtype=np.int32) * 3)
    me.update(calc_edges=True); me.materials.append(coir)
    px = np.clip(((x + W) / (2 * W) * iw).astype(int), 0, iw - 1); pz = np.clip(((z + H) / (2 * H) * ih).astype(int), 0, ih - 1)
    base = np.where(mask[pz, px][:, None] > .5, [.022, .010, .005], [.78, .47, .18])
    cx, cy = c['cheek']; blush = np.exp(-(((np.abs(x) - cx) / .15)**2 + ((z - cy) / .10)**2)**1.5)[:, None]   # cheeks are dyed into the coir
    col3 = (base * (1 - blush) + np.array([.85, .13, .09]) * blush) * rng.uniform(.66, 1.35, (count, 1))
    col = np.ones((count, 4, 4)); col[:, :, :3] = col3[:, None, :]; col[:, :3, :3] *= .5
    a = me.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', col.ravel()); bpy.context.collection.objects.link(bpy.data.objects.new('coir', me))
    P = lambda x, z, d: Vector(bend(n, x, z, d).tolist())
    R, sx, ez = c['eye']; pu = {'calm': c['pup'], 'worried': .205, 'panic': .10}[n]; lx, lz = {'calm': (0, .01), 'worried': (.085, .05), 'panic': (0, .01)}[n]
    if n == 'panic': R *= 1.07; sx += .03
    water = mat('sweat', (.16, .55, .95), .04, Coat_Weight=1.0, Transmission_Weight=.35)
    for s in (-1, 1):
        e = P(sx * s, ez, -.13); ball(e, (R, R * .62, R * 1.06), white); D = R * .62
        off = Vector((-.035 * s * (n == 'calm') + lx, 0, lz)); y = lambda dx, dz, g=0: -D * math.sqrt(max(.03, 1 - (dx / R)**2 - (dz / (R * 1.06))**2)) - g
        def disc(dx, dz, rad, m, g):   # a disc that hugs the eyeball
            vv, ff, K, M = [], [], 8, 48
            for i in range(K + 1):
                for j in range(M):
                    t = rad * i / K; X = dx + t * math.cos(j * 2 * math.pi / M); Z = dz + 1.08 * t * math.sin(j * 2 * math.pi / M); vv.append(tuple(e + Vector((X, y(X, Z, g), Z))))
            for i in range(K):
                for j in range(M): ff.append((i * M + j, i * M + (j + 1) % M, (i + 1) * M + (j + 1) % M, (i + 1) * M + j))
            mesh('disc', vv, ff, m)
        disc(off.x, lz, pu, iris, .004); disc(off.x, lz + .01, pu * .80, black, .008)
        disc(off.x - pu * .30, lz + pu * .38, pu * .27, glint, .012); disc(off.x + pu * .34, lz - pu * .36, pu * .13, glint, .012)
        inner, outer, lift = {'calm': (.03, -.01, .075), 'worried': (.085, -.05, .07), 'panic': (.10, -.05, .10)}[n]
        o = e + Vector((0, -.07, R * 1.06 + lift)); w = .09 if n == 'calm' else .115
        tube([o + Vector((-w * s, 0, inner)), o + Vector((0, -.01, (inner + outer) / 2 + .022)), o + Vector((w * s, .01, outer))], .028, ink_m)
    mz, w = c['mouth'], .115
    if n == 'calm': tube([P(-w, mz + .02, -.19), P(0, mz - .045, -.19), P(w, mz + .02, -.19)], .023, ink_m)
    elif n == 'worried': tube([P(-.15 + .06 * i, mz + (.022 if i % 2 else -.022), -.19) for i in range(6)], .023, ink_m)
    else:
        q = P(0, mz - .03, -.15); ball(q, (.185, .06, .165), ink_m); ball(q + Vector((0, -.025, 0)), (.155, .05, .135), mat('throat', (.16, .008, .01), .4))
        ball(q + Vector((0, -.055, -.07)), (.095, .035, .055), mat('tongue', (.80, .13, .13), .3))
    for s in (-1, 1):
        a = P((W - .02) * s, -.18, .06); mid = None
        if n == 'calm': h = a + Vector((.17 * s, -.10, -.12))
        elif n == 'worried': h = P(.47 * s, -.50, -.30); mid = a + Vector((.13 * s, -.30, -.16))
        else: h = a + Vector((.27 * s, -.10, .60 if s > 0 else .52)); mid = a + Vector((.25 * s, -.05, .12))
        tube([a, mid or (a + h) / 2 + Vector((.05 * s, 0, .03)), h], .062, rubber)
        ball(h, (.135, .115, .145), red); up = n != 'calm'
        ball(h + Vector((-.10 * s, -.04, .07 if not up else .05)), (.05, .05, .08), red, (0, -.7 * s, 0))
        l = P(.42 * s, -H + .03, .06); foot = Vector((l.x + (.03 if n != 'worried' else -.06) * s, l.y - .03, .10)); tube([l, foot], .075, rubber); ball(foot + Vector((.02 * s, -.10, 0)), (.18, .25, .12), red)
    for dx, dz, rr, ro in {'calm': [], 'worried': [(.93, .62, .085, 0), (-.93, .30, .065, 0)], 'panic': [(1.04, 1.14, .10, -.6), (-1.04, 1.16, .095, .6), (.55, 1.27, .08, -.3), (-.52, 1.29, .085, .3)]}[n]:
        o = ball(P(0, 0, -.28) + Vector((dx, 0, dz)), (1, 1, 1), water, (0, -ro, 0))
        for vert in o.data.vertices:
            t = min(1, max(0, vert.co.z)); vert.co.x *= (1 - t)**.6; vert.co.y *= (1 - t)**.6; vert.co.z += t * .9
        o.scale = (rr, rr, rr)

def area(loc, power, sz, color, target=(0, 0, 1.4)):
    l = bpy.data.lights.new('a', 'AREA'); l.energy = power; l.size = sz; l.color = color
    o = bpy.data.objects.new('a', l); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); bpy.context.collection.objects.link(o)

for mood in moods:
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    build(mood)
    area((-3.2, -4.2, 5.0), 420, 2.2, (1, .93, .82)); area((4.2, -3.6, 2.2), 120, 3.0, (.80, .88, 1)); area((2.4, 3.6, 4.2), 520, 1.6, (1, .80, .55)); area((-3, 3, 2.5), 260, 1.6, (.7, .82, 1))
    cd = bpy.data.cameras.new('c'); cd.lens = 94; cam = bpy.data.objects.new('c', cd); cam.location = (-1.9, -8.6, 2.35)
    cam.rotation_euler = (Vector((0, 0, 1.22)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); bpy.context.collection.objects.link(cam)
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
