"""Modelling helpers shared by turntable.py and piano.py.

Everything is written in millimetres and scaled once (S), so a number in a model
script can be checked against a data sheet. Blender is Z-up; the glTF export
turns the result Y-up.
"""
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

S = 0.01  # 100 mm = 1 scene unit
HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, 'build')


# ---- Scene -----------------------------------------------------------------

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, metal=0.0, rough=0.5, coat=0.0, emit=None, emit_strength=0.0):
    """color is sRGB hex, as in the site's stylesheet."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*linear(color), 1)
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rough
    if coat:
        bsdf.inputs['Coat Weight'].default_value = coat
        bsdf.inputs['Coat Roughness'].default_value = 0.03
    if emit:
        bsdf.inputs['Emission Color'].default_value = (*linear(emit), 1)
        bsdf.inputs['Emission Strength'].default_value = emit_strength
    m.diffuse_color = (*linear(color), 1)
    return m


def linear(hex_color):
    h = hex_color.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out


def group(name, parent=None, at=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    o.location = [v * S for v in at]
    o.rotation_euler = [math.radians(a) for a in rot]
    return o


def add(name, bm, mat, parent=None, at=(0, 0, 0), rot=(0, 0, 0), sharp=38, weighted=False):
    """Turn a bmesh (in mm) into a shaded object."""
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.transform(Matrix.Scale(S, 4))
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.set_sharp_from_angle(angle=math.radians(sharp))
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    o.location = [v * S for v in at]
    o.rotation_euler = [math.radians(a) for a in rot]
    if weighted:
        # Large flat faces keep a flat normal; only the bevels bend the light.
        mod = o.modifiers.new('normals', 'WEIGHTED_NORMAL')
        mod.weight = 100
        mod.keep_sharp = True
    return o


def copy(o, name, at, rot=(0, 0, 0), parent=None, scale=None):
    """Linked duplicate: the same mesh, exported once and instanced."""
    c = bpy.data.objects.new(name, o.data)
    bpy.context.scene.collection.objects.link(c)
    c.parent = parent if parent is not None else o.parent
    c.location = [v * S for v in at]
    c.rotation_euler = [math.radians(a) for a in rot]
    if scale:
        c.scale = scale
    return c


def join(objects, name):
    bpy.context.view_layer.update()
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    objects[0].name = name
    return objects[0]


# ---- Outlines (closed 2D loops, counter-clockwise) --------------------------

def circle(r, seg=64, cx=0.0, cy=0.0):
    return [(cx + r * math.cos(2 * math.pi * i / seg), cy + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]


def rrect(w, d, r, seg=6, cx=0.0, cy=0.0):
    r = max(min(r, w / 2 - 1e-3, d / 2 - 1e-3), 1e-3)
    pts = []
    for (sx, sy, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + sx * (w / 2 - r) + r * math.cos(a), cy + sy * (d / 2 - r) + r * math.sin(a)))
    return pts


def fillet(points, radius, seg=5):
    """Round the corners of a polygon. radius: one number, or one per corner."""
    out, n = [], len(points)
    for i, p in enumerate(points):
        r = radius[i] if isinstance(radius, (list, tuple)) else radius
        a, b, c = Vector(points[i - 1]), Vector(p), Vector(points[(i + 1) % n])
        u, v = (a - b), (c - b)
        lu, lv = u.length, v.length
        if r <= 0 or lu < 1e-6 or lv < 1e-6:
            out.append(tuple(b))
            continue
        u.normalize()
        v.normalize()
        ang = u.angle(v)
        if ang > math.pi - 0.02:
            out.append(tuple(b))
            continue
        t = min(r / math.tan(ang / 2), lu * 0.49, lv * 0.49)
        r = t * math.tan(ang / 2)
        centre = b + (u + v).normalized() * (r / math.sin(ang / 2))
        s, e = b + u * t - centre, b + v * t - centre
        a0, a1 = math.atan2(s.y, s.x), math.atan2(e.y, e.x)
        d = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        for k in range(seg + 1):
            q = a0 + d * k / seg
            out.append((centre.x + r * math.cos(q), centre.y + r * math.sin(q)))
    return out


def area(loop):
    return sum(loop[i - 1][0] * p[1] - p[0] * loop[i - 1][1] for i, p in enumerate(loop)) / 2


def inset(loop, d):
    """Move every vertex of a loop inwards by d (negative: outwards)."""
    if abs(d) < 1e-9:
        return list(loop)
    sign = 1 if area(loop) > 0 else -1
    out, n = [], len(loop)
    for i, p in enumerate(loop):
        a, b, c = Vector(loop[i - 1]), Vector(p), Vector(loop[(i + 1) % n])
        e1, e2 = (b - a), (c - b)
        if e1.length < 1e-7:
            e1 = e2
        if e2.length < 1e-7:
            e2 = e1
        n1 = Vector((-e1.y, e1.x)).normalized() * sign
        n2 = Vector((-e2.y, e2.x)).normalized() * sign
        m = n1 + n2
        m = m / max(m.length_squared / 2, 0.35)
        out.append((b.x + m.x * d, b.y + m.y * d))
    return untangle(loop, out)


def untangle(loop, moved):
    """A corner tighter than the inset turns inside out, and such an outline is filled wrongly.
    Gather its vertices where the two neighbouring sides meet; their number stays the same."""
    n = len(loop)
    along = [Vector(loop[i]) - Vector(loop[i - 1]) for i in range(n)]
    flipped = [(Vector(moved[i]) - Vector(moved[i - 1])).dot(along[i]) < 0 for i in range(n)]
    if not any(flipped) or all(flipped):
        return moved
    out = list(moved)
    for first in range(n):
        if not flipped[first] or flipped[first - 1]:
            continue
        last = first
        while flipped[(last + 1) % n]:
            last += 1
        p, u = Vector(moved[first - 1]), along[first - 1].normalized()
        q, v = Vector(moved[last % n]), along[(last + 1) % n].normalized()
        cross = u.x * v.y - u.y * v.x
        at = (p + q) / 2 if abs(cross) < 1e-3 else p + u * (((q - p).x * v.y - (q - p).y * v.x) / cross)
        for i in range(first - 1, last + 1):
            out[i % n] = (at.x, at.y)
    return out


# ---- Solids ----------------------------------------------------------------

def bridge(bm, ring_a, ring_b):
    n = len(ring_a)
    for i in range(n):
        q = [ring_a[i - 1], ring_a[i], ring_b[i], ring_b[i - 1]]
        if len(set(q)) == 4:
            bm.faces.new(q)


def edge_profile(bevel, steps):
    """(inset, drop) pairs of a rounded edge, from the flat face outwards."""
    return [(bevel * (1 - math.sin(math.pi / 2 * k / steps)), bevel * (1 - math.cos(math.pi / 2 * k / steps)))
            for k in range(steps + 1)]


def slab(loop, z0, z1, bevel=0.6, steps=3, bottom=None, bm=None):
    """Extruded outline with rounded top (and bottom) edges."""
    bm = bm or bmesh.new()
    bottom = bevel if bottom is None else bottom
    levels = [(ins, z1 - drop) for ins, drop in edge_profile(bevel, steps)] if bevel else [(0, z1)]
    levels += [(ins, z0 + drop) for ins, drop in reversed(edge_profile(bottom, steps))] if bottom else [(0, z0)]
    rings = []
    for ins, z in levels:
        rings.append([bm.verts.new((x, y, z)) for x, y in inset(loop, ins)])
    bm.faces.new(rings[0])
    for a, b in zip(rings, rings[1:]):
        bridge(bm, a, b)
    bm.faces.new(list(reversed(rings[-1])))
    return bm


def plate(outer, z0, z1, wells, bevel=2.0, steps=4, floor=False):
    """A slab whose top has wells: (loop, depth, edge radius). Depth None goes right through.
    floor closes the underside, for parts that are seen from below."""
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z1 - drop)) for x, y in inset(outer, ins)] for ins, drop in edge_profile(bevel, steps)]
    rings.append([bm.verts.new((x, y, z0)) for x, y in outer])
    for a, b in zip(rings, rings[1:]):
        bridge(bm, a, b)
    fill = [bm.edges.get((rings[0][i - 1], rings[0][i])) for i in range(len(outer))]
    under = [bm.edges.get((rings[-1][i - 1], rings[-1][i])) for i in range(len(outer))]
    for loop, depth, r in wells:
        bottom = z0 if depth is None else z1 - depth
        # The lip rolls from the top face into the wall of the well.
        well = [[bm.verts.new((x, y, z1 - drop)) for x, y in inset(loop, -ins)] for ins, drop in edge_profile(r, 3)]
        well.append([bm.verts.new((x, y, bottom)) for x, y in loop])
        for a, b in zip(well, well[1:]):
            bridge(bm, a, b)
        if depth is not None:
            bm.faces.new(well[-1])
        else:
            under += [bm.edges.get((well[-1][i - 1], well[-1][i])) for i in range(len(loop))]
        fill += [bm.edges.get((well[0][i - 1], well[0][i])) for i in range(len(loop))]
    bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=fill, normal=(0, 0, 1))
    if floor:
        bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=under, normal=(0, 0, -1))
    return bm


def lathe(profile, seg=96, bm=None, arc=360.0):
    """Revolve (radius, z) points around Z. Radius 0 closes on the axis."""
    bm = bm or bmesh.new()
    full = abs(arc - 360) < 1e-6
    count = seg if full else seg + 1
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(math.radians(arc) * i / seg), r * math.sin(math.radians(arc) * i / seg), z))
                          for i in range(count)])
    for a, b in zip(rings, rings[1:]):
        for i in range(count if full else count - 1):
            j = (i + 1) % count
            q = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]
            q = list(dict.fromkeys(q))
            if len(q) >= 3:
                bm.faces.new(q)
    if not full:
        for i in (0, count - 1):
            bm.faces.new([ring[i % len(ring)] for ring in rings[:-1]])
    return bm


def soft(profile, radius, seg=3):
    """Round the inner corners of an open (r, z) profile."""
    out = [profile[0]]
    for i in range(1, len(profile) - 1):
        r = radius[i - 1] if isinstance(radius, (list, tuple)) else radius
        a, b, c = (Vector(p) for p in profile[i - 1:i + 2])
        u, v = a - b, c - b
        lu, lv = u.length, v.length
        if r <= 0 or lu < 1e-6 or lv < 1e-6:
            out.append(tuple(b))
            continue
        u.normalize()
        v.normalize()
        ang = u.angle(v)
        if ang > math.pi - 0.05 or ang < 0.02:
            out.append(tuple(b))
            continue
        t = min(r / math.tan(ang / 2), lu * 0.48, lv * 0.48)
        rr = t * math.tan(ang / 2)
        centre = b + (u + v).normalized() * (rr / math.sin(ang / 2))
        s, e = b + u * t - centre, b + v * t - centre
        a0, a1 = math.atan2(s.y, s.x), math.atan2(e.y, e.x)
        d = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        out += [(centre.x + rr * math.cos(a0 + d * k / seg), centre.y + rr * math.sin(a0 + d * k / seg)) for k in range(seg + 1)]
    out.append(profile[-1])
    return out


def knurl(r, z0, z1, teeth, depth=0.5, chamfer=0.6, bm=None):
    """A gripped ring: V-grooves along the axis, chamfered at both ends."""
    bm = bm or bmesh.new()
    n = teeth * 2
    rings = []
    for z, shrink, d in ((z0, chamfer, 0), (z0 + chamfer, 0, depth), (z1 - chamfer, 0, depth), (z1, chamfer, 0)):
        rings.append([bm.verts.new(((r - shrink - (d if i % 2 else 0)) * math.cos(2 * math.pi * i / n),
                                    (r - shrink - (d if i % 2 else 0)) * math.sin(2 * math.pi * i / n), z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        bridge(bm, a, b)
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return bm


def smooth_path(points, per=8):
    """Catmull-Rom through 3D points."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        for k in range(per):
            t = k / per
            a, b, c, d = p[i - 1:i + 3]
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    out.append(p[-2])
    return out


def sweep(path, radius, seg=16, caps=True, bm=None):
    """A tube along a path. radius: a number, or a function of 0-1 along it."""
    bm = bm or bmesh.new()
    path = [Vector(p) for p in path]
    tangent = (path[1] - path[0]).normalized()
    side = tangent.cross(Vector((0, 0, 1)))
    if side.length < 1e-3:
        side = tangent.cross(Vector((0, 1, 0)))
    side.normalize()
    rings = []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        side = (side - t * side.dot(t)).normalized()
        up = side.cross(t)
        r = radius(i / (len(path) - 1)) if callable(radius) else radius
        rings.append([bm.verts.new(p + side * (r * math.cos(2 * math.pi * k / seg)) + up * (r * math.sin(2 * math.pi * k / seg)))
                      for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        bridge(bm, a, b)
    if caps:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return bm


def extrude_side(loop_xz, y0, y1, bevel=0.4, steps=2):
    """An outline in the XZ plane, extruded along Y with rounded edges."""
    bm = slab(loop_xz, y0, y1, bevel, steps)
    bmesh.ops.transform(bm, matrix=Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1))), verts=bm.verts)
    return bm


def turn(bm, axis, degrees):
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.radians(degrees), 4, axis), verts=bm.verts)
    return bm


def move(bm, x=0, y=0, z=0):
    bmesh.ops.translate(bm, vec=(x, y, z), verts=bm.verts)
    return bm


def merge(*parts):
    """Combine bmeshes that share a material into one."""
    base = parts[0]
    for part in parts[1:]:
        me = bpy.data.meshes.new('tmp')
        part.to_mesh(me)
        part.free()
        base.from_mesh(me)
        bpy.data.meshes.remove(me)
    return base


_fonts = {}


def text(name, body, size, mat, parent=None, at=(0, 0, 0), rot=(0, 0, 0), align='CENTER', face='text', spacing=1.0, depth=0.0):
    """Printed (depth 0) or raised lettering in the site's own typeface. size: cap height in mm."""
    if face not in _fonts:
        _fonts[face] = bpy.data.fonts.load(os.path.join(BUILD, f'archivo-{face}.ttf'))
    c = bpy.data.curves.new(name, 'FONT')
    c.body = body
    c.font = _fonts[face]
    c.size = size * S / 0.686  # Archivo's cap height is 0.686 em
    c.align_x = align
    c.align_y = 'CENTER'
    c.space_character = spacing
    c.resolution_u = 3
    c.extrude = depth * S
    o = bpy.data.objects.new(name, c)
    bpy.context.scene.collection.objects.link(o)
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    me.materials.clear()
    me.materials.append(mat)
    t = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(t)
    t.parent = parent
    t.location = [v * S for v in at]
    t.rotation_euler = [math.radians(a) for a in rot]
    return t


# ---- Studio preview ---------------------------------------------------------

def studio(resolution=(1400, 900), samples=96, background='#0b0b0c'):
    """Dark studio with softboxes, close to the lighting the site uses."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA'):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type == kind
            sc.cycles.device = 'GPU'
            break
        except TypeError:
            continue
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = resolution
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    world = bpy.data.worlds.new('studio')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (*linear(background), 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    sc.world = world


def softbox(at, target, size, power, color='#ffffff'):
    light = bpy.data.lights.new('softbox', 'AREA')
    light.shape = 'RECTANGLE'
    light.size, light.size_y = size[0] * S, size[1] * S
    light.energy = power
    light.color = linear(color)
    o = bpy.data.objects.new('softbox', light)
    bpy.context.scene.collection.objects.link(o)
    o.location = [v * S for v in at]
    o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    return o


def shoot(path, eye, target, lens=50, fstop=None):
    cam = bpy.data.cameras.new('cam')
    cam.lens = lens
    cam.clip_start = 0.01
    o = bpy.data.objects.new('cam', cam)
    bpy.context.scene.collection.objects.link(o)
    o.location = [v * S for v in eye]
    d = Vector(target) - Vector(eye)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    if fstop:
        cam.dof.use_dof = True
        cam.dof.focus_distance = d.length * S
        cam.dof.aperture_fstop = fstop
    bpy.context.scene.camera = o
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(o)


def occlusion(path, box, size, reach, unseen=(), hidden=()):
    """Contact shading of the model seen from straight above, as a greyscale map over
    box = (x0, y0, x1, y1). unseen objects still cast occlusion; hidden ones do not."""
    sc = bpy.context.scene
    studio(size, 48)
    # Compiling the GPU kernel for the occlusion node takes longer than the whole bake on the CPU.
    sc.cycles.device = 'CPU'
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    m = bpy.data.materials.new('occlusion')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
    ao.samples = 4
    ao.inputs['Distance'].default_value = reach * S
    glow = nt.nodes.new('ShaderNodeEmission')
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(ao.outputs['Color'], glow.inputs['Color'])
    nt.links.new(glow.outputs[0], out.inputs[0])
    bpy.context.view_layer.material_override = m
    before = {o: (o.visible_camera, o.hide_render) for o in sc.objects}
    for o in unseen:
        o.visible_camera = False
    for o in hidden:
        o.hide_render = True
    cam = bpy.data.cameras.new('above')
    cam.type = 'ORTHO'
    x0, y0, x1, y1 = box
    cam.ortho_scale = max(x1 - x0, y1 - y0) * S
    o = bpy.data.objects.new('above', cam)
    sc.collection.objects.link(o)
    o.location = ((x0 + x1) / 2 * S, (y0 + y1) / 2 * S, 60)
    cam.clip_end = 200
    sc.camera = o
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.context.view_layer.material_override = None
    bpy.data.objects.remove(o)
    for o, (seen, off) in before.items():
        o.visible_camera, o.hide_render = seen, off


def triangles(root=None):
    total = {}
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            o.data.calc_loop_triangles()
            total[o.name] = len(o.data.loop_triangles)
    return total


def export(path, objects=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects or bpy.context.scene.objects:
        if o.type in {'MESH', 'EMPTY'}:
            o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True,
        export_yup=True, export_normals=True, export_tangents=False, export_animations=False,
        export_cameras=False, export_lights=False, export_extras=True,
    )
