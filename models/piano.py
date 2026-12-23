"""Concert grand, in millimetres: 2740 long, 1570 wide, 88 separate keys.

    blender -b -P models/piano.py -- [export] [shots:side,keys,inside,front,top,pedals]

Origin: on the floor, under the middle of the keyboard's front edge.
X runs from bass to treble, Y away from the player, Z up.
Octave 165 mm, white keys 23.5, 243 strings on an overstrung iron plate.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import kit as k  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
k.reset()

M = {
    'lacquer': k.material('lacquer', '#070708', rough=0.09, coat=1.0),
    'plate': k.material('plate', '#cfa14e', metal=0.9, rough=0.36),
    'brass': k.material('brass', '#d8ad5c', metal=1.0, rough=0.18),
    'steel': k.material('steel', '#cfd2d6', metal=1.0, rough=0.24),
    'copper': k.material('copper', '#b8683f', metal=1.0, rough=0.32),
    'pin': k.material('pin', '#5d6470', metal=1.0, rough=0.3),
    'spruce': k.material('spruce', '#c79a63', rough=0.42, coat=0.35),
    'maple': k.material('maple', '#a9753f', rough=0.5),
    'ivory': k.material('ivory', '#f2f0ea', rough=0.22, coat=0.4),
    'ebony': k.material('ebony', '#0d0d0e', rough=0.3),
    'felt': k.material('felt', '#6d1414', rough=1.0),
    'damper': k.material('damper', '#111112', rough=0.35),
    'feltWhite': k.material('feltWhite', '#dcd8cc', rough=1.0),
    'gilt': k.material('gilt', '#d9b36a', metal=1.0, rough=0.25),
    'rubber': k.material('rubber', '#1a1a1b', rough=0.8),
}

piano = k.group('piano')
W = 785.0                                             # half of the case width
RIM_TOP, RIM_BOTTOM = 1000.0, 655.0
KEY_TOP = 735.0
HINGE_Y = 560.0                                       # where the front lid flap folds


# ---- Case outline ------------------------------------------------------------------
def spline(points, per=10):
    return [(p.x, p.y) for p in k.smooth_path([(x, y, 0) for x, y in points], per)]


bent_side = spline([(785, 720), (781, 860), (748, 1015), (668, 1180), (548, 1355), (420, 1540), (312, 1735), (228, 1940),
                    (165, 2140), (112, 2330), (38, 2505), (-85, 2640), (-255, 2720), (-430, 2740), (-590, 2712),
                    (-705, 2625), (-768, 2490), (-785, 2330)], 7)
rim_path = [(W, 0), (W, 60), (W, 120), (W, 150), (W, 180), (W, 210), (W, 240), (W, 270), (W, 300), (W, 330), (W, 360), (W, 520)] + bent_side + \
    [(-W, 1900), (-W, 1300), (-W, 700), (-W, 520), (-W, 360), (-W, 330), (-W, 300), (-W, 270), (-W, 240), (-W, 210), (-W, 180), (-W, 150), (-W, 120), (-W, 60), (-W, 0)]


def rim_height(y):
    """The arm sweeps down in an S from the case top to the key blocks."""
    t = min(max((y - 118) / (318 - 118), 0), 1)
    s = t * t * t * (t * (t * 6 - 15) + 10)
    front = min(max(y / 26, 0), 1)                    # rounded nose
    nose = -16 * (1 - math.sqrt(1 - (1 - front) ** 2))
    return 806 + (RIM_TOP - 806) * s + nose


def wall(path, thickness, z0, top, bevel=3.0, outward=0.0):
    """A wall that follows an open path; top is a number or a function of y."""
    n = len(path)
    offs = []
    for i, p in enumerate(path):
        a, b = Vector(path[max(i - 1, 0)]), Vector(path[min(i + 1, n - 1)])
        d = (b - a).normalized()
        offs.append(Vector((-d.y, d.x)))
    bm = bmesh.new()
    sections = []
    for p, inwards in zip(path, offs):
        zt = top(p[1]) if callable(top) else top
        b = bevel
        ring = [(-outward, z0), (-outward, zt - b), (-outward + b * 0.3, zt - b * 0.3), (-outward + b, zt),
                (thickness - b, zt), (thickness - b * 0.3, zt - b * 0.3), (thickness, zt - b), (thickness, z0)]
        sections.append([bm.verts.new((p[0] + inwards.x * o, p[1] + inwards.y * o, z)) for o, z in ring])
    for a, b in zip(sections, sections[1:]):
        k.bridge(bm, a, b)
    bm.faces.new(sections[0])
    bm.faces.new(list(reversed(sections[-1])))
    return bm


k.add('rim', wall(rim_path, 46, RIM_BOTTOM, rim_height, 3.2), M['lacquer'], piano, sharp=32)
inner_path = [p for p in rim_path if p[1] >= 330]
k.add('innerRim', wall([(x * (1 - 46 / W) if abs(x) > 700 else x, y) for x, y in inner_path], 58, 700, 884, 2, outward=-14), M['lacquer'], piano, sharp=32)
# A brass bead line where the case meets its base moulding.
k.add('baseMould', wall([(x * 1.0, y) for x, y in rim_path], 40, RIM_BOTTOM - 16, RIM_BOTTOM + 4, 4, outward=5), M['lacquer'], piano, sharp=32)

closed = rim_path + [(-W, 0)]
case_loop = [p for p in rim_path if p[1] >= 330]
inside = k.inset(case_loop, 60)
k.add('underside', k.slab(k.inset(case_loop, 20), 690, 700, 0), M['maple'], piano)
k.add('soundboard', k.slab(inside, 832, 842, 0), M['spruce'], piano)

# ---- Keybed, slip, blocks, stretcher, fallboard ----------------------------------------
k.add('keybed', k.slab([(-W + 2, -4), (W - 2, -4), (W - 2, 640), (-W + 2, 640)], 622, 662, 3), M['lacquer'], piano, sharp=30, weighted=True)
k.add('keySlip', k.slab(k.rrect(1478, 20, 6, seg=4, cy=-9), 655, 716, 5, 4), M['lacquer'], piano, sharp=30, weighted=True)
for s in (-1, 1):
    k.add(f'keyBlock{s}', k.slab(k.rrect(121, 166, 9, seg=5, cx=s * 676.5, cy=76), 655, 748, 6, 4), M['lacquer'], piano, sharp=30, weighted=True)


# Side profile of the fallboard: a hollow curve that turns up behind the keys.
fall = k.smooth_path([(0, 158, 744), (0, 166, 770), (0, 184, 806), (0, 200, 842), (0, 206, 876)], 6)
face = [(p.y, p.z) for p in fall]
fallboard = k.fillet(face + [(226, 876), (222, 812), (206, 744)], 0.0)
bm = k.slab(fallboard, -736, 736, 1.2)
bmesh.ops.transform(bm, matrix=Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), verts=bm.verts)
k.add('fallboard', bm, M['lacquer'], piano, sharp=30)
k.add('fallLip', k.sweep([(-735, 158, 746), (735, 158, 746)], 5.0, 16), M['lacquer'], piano)
k.add('nameFelt', k.slab(k.rrect(1226, 9, 1, seg=1, cy=153), 731, 735.6, 0.8), M['felt'], piano)
name = k.text('fallName', 'Hasan Arthur', 23, M['gilt'], piano, (0, 190.6, 823), (64, 0, 0), face='bold', spacing=0.98, depth=0.15)
k.add('stretcher', k.slab(k.rrect(1478, 112, 7, seg=4, cy=276), 868, 984, 5, 4), M['lacquer'], piano, sharp=30, weighted=True)
# Hinge line where the fallboard folds.
k.add('fallHinge', k.sweep([(-735, 214, 874), (735, 214, 874)], 3.2, 12), M['brass'], piano)

# ---- Iron plate --------------------------------------------------------------------------
PLATE = 900.0
BASS, NOTES = 20, 88


def key_x(n):
    """Centre of key n (1-88) across the keyboard."""
    return key_centres[n - 1]


WHITE = 1225.0 / 52
steps = ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#']
key_centres, key_names, white_left = [], [], []
whites = 0
for n in range(88):
    name_n = steps[n % 12]
    key_names.append(name_n)
    if '#' in name_n:
        white_left.append(None)
        key_centres.append(None)
    else:
        white_left.append(-612.5 + whites * WHITE)
        key_centres.append(-612.5 + (whites + 0.5) * WHITE)
        whites += 1


def group_unit(name_n, left_c):
    """Tails divide C-E into 5 and F-B into 7 equal parts, as on a real keyboard."""
    return (left_c, 3 * WHITE / 5) if name_n in ('C', 'C#', 'D', 'D#', 'E') else (left_c + 3 * WHITE, 4 * WHITE / 7)


tail = {}
for n in range(88):
    octave_c = -612.5 + (2 + 7 * ((n - 3) // 12)) * WHITE
    origin, unit = group_unit(key_names[n], octave_c)
    first = 0 if key_names[n] in ('C', 'C#', 'D', 'D#', 'E') else 5
    slot = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].index(key_names[n]) - first
    tail[n] = (origin + slot * unit, origin + (slot + 1) * unit)
    if key_centres[n] is None:
        key_centres[n] = (tail[n][0] + tail[n][1]) / 2


def string(n):
    """(front point, back point, speaking length, height) of note n."""
    if n <= BASS:
        t = (n - 1) / (BASS - 1)
        x, y, length, angle, z = -612 + 252 * t, 664 - 8 * t, 1850 - 440 * t, 9.4 - 3.2 * t, 934
    else:
        t = (n - BASS - 1) / (NOTES - BASS - 1)
        x, y = -322 + 928 * t, 652 - 62 * t
        length = 52 * 1.0522 ** (88 - n)
        angle, z = -9.0 * (1 - t) ** 1.6, 910
    d = Vector((math.sin(math.radians(angle)), math.cos(math.radians(angle))))
    back = 44 if n <= BASS else 46 + 0.055 * length
    return Vector((x, y)), Vector((x, y)) + d * (length + back), length, z, d


# The opening follows the hitch line of the treble, then the bass section to the tail.
treble_edge = [string(n)[1] - string(n)[4] * 30 for n in range(88, 35, -4)]
bass_edge = [string(n)[1] - string(n)[4] * 26 + Vector((22, 0)) for n in (20, 16, 12, 8, 4)]
opening = [(652, 640)] + [(652, treble_edge[0].y)] + [tuple(p) for p in treble_edge] + [(-190, 1540), (-176, 1880)] + [tuple(p) for p in bass_edge] + \
    [(-330, 2625), (-440, 2628), (-560, 2585), (-640, 2490), (-668, 2360), (-668, 1500), (-668, 660), (-400, 646), (-200, 636), (100, 622), (400, 606)]
opening = k.fillet(opening[::-1] if k.area(opening) < 0 else opening, 16, 3)
flange = [(x, y) for x, y in k.inset(case_loop, 64)]
flange = [(x, max(y, 338)) for x, y in flange]

# Round ports along the bent side, each inside a beaded rosette.
ports = [(560, 858, 33), (470, 1030, 37), (360, 1190, 38), (250, 1352, 38), (150, 1520, 36), (72, 1700, 34), (18, 1885, 32), (-22, 2070, 29), (-58, 2250, 26)]
wells = [(opening, None, 6)] + [(k.circle(r, 48, x, y), None, 4) for x, y, r in ports]
k.add('plate', k.plate(k.fillet(flange, 0), 872, PLATE, wells, bevel=5, steps=3), M['plate'], piano, sharp=34, weighted=True)
bead = k.lathe([(0, 2.6), (2.0, 2.2), (3.0, 0.4), (3.0, -1)], 10)
bead_first = None
for x, y, r in ports:
    k.add(f'rosette{int(x)}', k.lathe(k.soft([(r + 1, PLATE - 1), (r + 2.4, PLATE + 5), (r + 5, PLATE + 5.4), (r + 6.2, PLATE + 2.6), (r + 12.5, PLATE + 2.6), (r + 13.4, PLATE + 5), (r + 16, PLATE + 4.6), (r + 17.5, PLATE - 1)], 0.8), 56), M['plate'], piano, (x, y, 0))
    count = int(2 * math.pi * (r + 9.3) / 9.2)
    for i in range(count):
        a = 2 * math.pi * i / count
        at = (x + (r + 9.3) * math.cos(a), y + (r + 9.3) * math.sin(a), PLATE + 2.8)
        if bead_first is None:
            bead_first = k.add('bead', bead, M['plate'], piano, at)
        else:
            k.copy(bead_first, f'bead.{int(x)}.{i}', at)

# Cast lettering and a raised rib that follows the bent side.
k.text('castName', 'HASAN ARTHUR', 31, M['plate'], piano, (252, 1062, PLATE + 0.4), (0, 0, -53), face='bold', spacing=1.06, depth=1.8)
k.text('castPlace', 'DÜZCE 2023', 17, M['plate'], piano, (214, 1033, PLATE + 0.4), (0, 0, -53), spacing=1.2, depth=1.4)
rib = [(x, y, PLATE) for x, y in k.inset(case_loop, 104) if y > 700 and x > -330]
k.add('castRib', k.sweep(rib, 5.5, 12), M['plate'], piano)

# The tenor strings end on a lower web that passes under the bass strings.
web = [string(n)[1] for n in range(38, 20, -1)]
web_loop = [(p.x + 26, p.y - 26) for p in web] + [(p.x - 30, p.y + 46) for p in reversed(web)]
k.add('tenorWeb', k.slab(web_loop, 866, 892, 3), M['plate'], piano, sharp=34, weighted=True)


def strut(name, a, b, front=250, height=66, width=23):
    """A rib of the plate: a tall arch between the pin block and the rim, with a gusset in front."""
    a, b = Vector(a), Vector(b)
    length = (b - a).length
    end = min(180, length * 0.5)                      # the slope down to the rim; shorter on the treble ribs
    side = [(-front, 0), (length + 24, 0), (length + 24, 12.5), (length - end * 0.2, 20), (length - end, height * 0.84), (max(length * 0.55, 40) if length > 420 else length * 0.32, height),
            (min(110, length * 0.2), height), (0, height * 0.96), (-36, height * 0.7), (-90, 32), (-front + 40, 20), (-front, 12.5)]
    bm = k.slab(k.fillet(side, [2, 2, 3, 30, 60, 90, 60, 24, 40, 50, 30, 4], 5), -width / 2, width / 2, 5.5, 3)
    d = (b - a).normalized()
    bmesh.ops.transform(bm, matrix=Matrix(((d.x, 0, d.y, a.x), (d.y, 0, -d.x, a.y), (0, 1, 0, PLATE - 4), (0, 0, 0, 1))), verts=bm.verts)
    k.add(name, bm, M['plate'], piano, sharp=34, weighted=True)


def gap(n):
    """Midway between the strings of notes n and n + 1, front and back."""
    a, b = string(n), string(n + 1)
    return (a[0] + b[0]) / 2, (a[1] + b[1]) / 2


strut('strutBass', (-341, 655), (string(20)[1].x + 30, string(20)[1].y + 10), height=74)
for i, n in enumerate((37, 54, 71)):
    f, b = gap(n)
    strut(f'strut{i}', f, b)
strut('strutSpine', (-676, 662), (-684, 2380), front=250, height=60, width=20)
# The bar the treble strings press up against, and the ledge that carries the agraffes.
k.add('capoBar', k.sweep([(118, 634, 922), (380, 618, 922), (628, 603, 922)], 11, 20), M['plate'], piano)
k.add('agraffeLedge', k.slab(k.fillet([(-652, 640), (98, 606), (98, 634), (-330, 654), (-652, 672)], 4), 894, 906, 3), M['plate'], piano, sharp=34, weighted=True)
k.add('pinFelt', k.slab(k.fillet([(-650, 572), (640, 520), (640, 560), (-650, 612)], 4), 896, 904.5, 2), M['felt'], piano)
tail_felt = [(string(n)[1].x, string(n)[1].y - 34) for n in range(1, 21)]
k.add('tailFelt', k.slab([(x - 4, y - 12) for x, y in tail_felt] + [(x + 4, y + 12) for x, y in reversed(tail_felt)], 900, 929, 2), M['felt'], piano)

# ---- Bridges ----------------------------------------------------------------------------------
def bridge_line(notes, z):
    pts = [string(n)[0] + string(n)[4] * string(n)[2] for n in notes]
    return [(p.x, p.y, z) for p in pts]


def beam(name, path, width, z0, z1):
    left, right = [], []
    for i, p in enumerate(path):
        a, b = Vector(path[max(i - 1, 0)][:2]), Vector(path[min(i + 1, len(path) - 1)][:2])
        d = (b - a).normalized()
        left.append((p[0] - d.y * width / 2, p[1] + d.x * width / 2))
        right.append((p[0] + d.y * width / 2, p[1] - d.x * width / 2))
    k.add(name, k.slab(left + right[::-1], z0, z1, 2.5), M['maple'], piano, sharp=34, weighted=True)


beam('trebleBridge', k.smooth_path(bridge_line(range(88, 20, -4), 0), 3), 30, 840, 907)
beam('bassBridge', k.smooth_path(bridge_line(range(20, 0, -3), 0), 3), 30, 840, 931)

# ---- Strings, pins, agraffes, dampers: shared meshes, placed once per string ----------------------
unit = k.lathe([(1, 0), (1, 1)], 6)
unit_steel = k.add('string', unit, M['steel'], piano)
unit_steel.hide_render = True
wound = k.add('woundString', k.lathe([(1, 0), (1, 1)], 7), M['copper'], piano)
wound.hide_render = True
pin_bm = k.lathe(k.soft([(0, -6), (3.6, -6), (3.6, 4), (4.9, 4.4), (4.9, 5.6), (4.3, 6.1), (4.9, 6.6), (4.9, 7.8), (4.3, 8.3), (4.9, 8.8), (4.9, 10), (3.6, 10.6), (3.5, 21), (2.6, 23), (0, 23)], 0.3, 1), 12)
pin = k.add('tuningPin', pin_bm, M['pin'], piano)
pin.hide_render = True
agraffe = k.add('agraffe', k.slab(k.rrect(11, 5.5, 1.6, seg=2), 0, 20, 1.6, 2), M['brass'], piano)
agraffe.hide_render = True
hitch = k.add('hitchPin', k.lathe(k.soft([(1.9, -4), (1.9, 7), (0, 8)], 0.8, 2), 8), M['steel'], piano)
hitch.hide_render = True
head = k.merge(k.slab(k.rrect(9.4, 78, 1.6, seg=2), 13, 27, 1.8, 2), k.move(k.lathe([(0, 27), (1.3, 27), (1.3, 34), (0, 34)], 8), 0, -24, 0))
damper = k.add('damper', head, M['damper'], piano)
damper.hide_render = True
pad = k.add('damperFelt', k.slab(k.rrect(9, 74, 1.0, seg=1), 2.4, 13.2, 1.0, 1), M['feltWhite'], piano)
pad.hide_render = True


def wire(o, name, a, b, radius):
    a, b = Vector(a), Vector(b)
    d = b - a
    c = k.copy(o, name, a, scale=(radius, radius, d.length))
    c.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()


count = 0
for n in range(1, 89):
    f, b, length, z, d = string(n)
    per = 1 if n <= 8 else 2 if n <= 20 else 3
    spacing = 6.2 if n <= BASS else 4.1
    side = Vector((d.y, -d.x))
    bass = n <= BASS
    radius = (2.9 - 1.5 * (n - 1) / 19) if bass else 0.72 - 0.2 * (n - 21) / 67
    for s in range(per):
        off = side * ((s - (per - 1) / 2) * spacing)
        a, e = f + off, b + off
        zb = z
        # Tuning pins stand in staggered rows behind the stretcher.
        row = s if per > 1 else 0
        pin_y = 392 + row * 38 + (n % 2) * 17 + (34 if per == 1 else 0)
        pin_at = (a.x + (s - (per - 1) / 2) * 3.0, pin_y, PLATE + 2)
        k.copy(pin, f'tuningPin.{n}.{s}', pin_at, (0, 0, n * 31 + s * 70))
        wire(unit_steel, f'string.lead.{n}.{s}', (pin_at[0] + 4.4, pin_at[1], PLATE + 9), (a.x, a.y, zb), 0.55 if not bass else 0.75)
        if bass:
            lead, core = a + d * 34, a + d * (length - 26)
            wire(unit_steel, f'string.core.{n}.{s}', (a.x, a.y, zb), (e.x, e.y, zb), 0.8)
            wire(wound, f'woundString.{n}.{s}', (lead.x, lead.y, zb), (core.x, core.y, zb), radius)
        else:
            wire(unit_steel, f'string.{n}.{s}', (a.x, a.y, zb), (e.x, e.y, zb - 6), radius)
        k.copy(hitch, f'hitchPin.{n}.{s}', (e.x, e.y, zb - 12 if not bass else zb - 9))
        count += 1
    if n <= 54:
        k.copy(agraffe, f'agraffe.{n}', (f.x, f.y, z - 14), (0, 0, -math.degrees(math.atan2(d.x, d.y))))
    if n <= 68:
        # The damper line keeps a constant fraction of the speaking length.
        reach = 96 + (70 if bass else 58 * (68 - n) / 47)
        c = f + d * reach
        angle = -math.degrees(math.atan2(d.x, d.y))
        shrink = 1.0 if n < 40 else 1.0 - 0.45 * (n - 40) / 28
        k.copy(damper, f'damper.{n}', (c.x, c.y, z), (0, 0, angle), scale=(1, shrink, 1))
        k.copy(pad, f'damperFelt.{n}', (c.x, c.y, z), (0, 0, angle), scale=(1, shrink, 1))
print('STRINGS', count)

# Nose bolts with flared brass caps.
bolt = k.lathe(k.soft([(0, 0), (9, 0), (9, 4), (5.4, 8), (4.6, 30), (6, 42), (10.5, 52), (11, 57), (8.4, 58), (6.8, 54), (0, 52)], 1.4), 28)
bolt_first = None
for i, (x, y) in enumerate(((-560, 1180), (-520, 1640), (-470, 2110), (-262, 1180), (-218, 1700), (-120, 860), (60, 1000), (140, 780), (330, 760), (-700, 900), (-700, 1500), (-690, 2080))):
    z = PLATE if x < -650 else PLATE - 6
    if bolt_first is None:
        bolt_first = k.add('noseBolt', bolt, M['brass'], piano, (x, y, z))
    else:
        k.copy(bolt_first, f'noseBolt.{i}', (x, y, z))

# ---- Keys: the origin of every key is its balance point, so a press is one rotation ---------------
BALANCE = 236.0
GAP = 0.55
keys = k.group('keys', piano, (0, BALANCE, KEY_TOP - 22))
shared = {}


def white_key(left, right, tail_l, tail_r, cx):
    """Head, notched tail and a lip that overhangs the front."""
    head, end = 50.0, 158.0
    loop = [(left, 0), (right, 0), (right, head)]
    if tail_r < right - 0.1:
        loop += [(tail_r, head)]
    loop += [(tail_r, end), (tail_l, end)]
    if tail_l > left + 0.1:
        loop += [(tail_l, head)]
    loop += [(left, head)]
    radii = []
    for x, y in loop:
        radii.append(1.5 if y == 0 else 0.9 if y == head else 0.1)
    loop = k.fillet([(x - cx, y - BALANCE) for x, y in loop], radii, 3)
    top = k.slab(loop, 19.4, 22, 1.0, 3, bottom=0)
    body = k.slab(k.fillet([(left + 0.3 - cx, 2.2 - BALANCE), (right - 0.3 - cx, 2.2 - BALANCE), (right - 0.3 - cx, 49 - BALANCE), (left + 0.3 - cx, 49 - BALANCE)], 0.4, 1), 0, 19.6, 0.2, 1)
    return k.merge(top, body)


def black_key():
    """A tapered sharp: sloping front, rounded shoulders."""
    bm = bmesh.new()
    rings = []
    y0, y1 = 50.5 - BALANCE, 158 - BALANCE
    for z, half, front in ((8, 5.75, 0), (22, 5.6, 0.6), (31, 4.95, 5.6), (33.2, 4.4, 7.6), (34.2, 3.5, 9.4), (34.5, 2.2, 11.0)):
        loop = k.fillet([(-half, y0 + front), (half, y0 + front), (half, y1), (-half, y1)], [1.2, 1.2, 0.2, 0.2], 3)
        rings.append([bm.verts.new((x, y, z)) for x, y in loop])
    for a, b in zip(rings, rings[1:]):
        k.bridge(bm, a, b)
    bm.faces.new(rings[-1])
    bm.faces.new(list(reversed(rings[0])))
    return bm


for n in range(88):
    kind = key_names[n]
    at = (key_centres[n], 0, 0)
    if '#' in kind:
        shape = 'sharp'
        make = black_key
        mat = M['ebony']
    else:
        l, r = white_left[n] + GAP / 2, white_left[n] + WHITE - GAP / 2
        has_left = n > 0 and '#' in key_names[n - 1]
        has_right = n < 87 and '#' in key_names[n + 1]
        tl = tail[n][0] + 1.4 if has_left else l
        tr = tail[n][1] - 1.4 if has_right else r
        shape = f'{kind}{int(has_left)}{int(has_right)}'
        make = lambda l=l, r=r, tl=tl, tr=tr, c=key_centres[n]: white_key(l, r, tl, tr, c)  # noqa: E731
        mat = M['ivory']
    if shape not in shared:
        shared[shape] = k.add(f'key.{n + 1:02d}', make(), mat, keys, at, sharp=30, weighted=True)
        shared[shape].data.name = f'key-{shape.replace("#", "s")}'
    else:
        c = k.copy(shared[shape], f'key.{n + 1:02d}', at, parent=keys)
        m = c.modifiers.new('normals', 'WEIGHTED_NORMAL')
        m.weight, m.keep_sharp = 100, True
k.add('keyBedFelt', k.slab(k.rrect(1224, 150, 1, seg=1, cy=80), 700, 712, 0), M['felt'], piano)

# ---- Lid -------------------------------------------------------------------------------------
LID_ANGLE = 40.0
lid = k.group('lid', piano, (-W - 2, 0, RIM_TOP + 3), (0, -LID_ANGLE, 0))
over = k.inset([p for p in rim_path if p[1] >= 520], -7)
main = [(x + W + 2, max(y, HINGE_Y)) for x, y in over]
k.add('lidMain', k.slab(main, 0, 19, 4, 3), M['lacquer'], lid, sharp=30, weighted=True)
flap = [(0, HINGE_Y + 2), (2 * W + 9, HINGE_Y + 2), (2 * W + 9, HINGE_Y + 352), (0, HINGE_Y + 352)]
k.add('lidFlap', k.slab(k.fillet(flap, [1, 1, 8, 8]), 20.5, 39, 4, 3), M['lacquer'], lid, sharp=30, weighted=True)
for i, x in enumerate((160, 800, 1420)):
    k.add(f'flapHinge{i}', k.sweep([(x - 42, HINGE_Y - 1, 19.6), (x + 42, HINGE_Y - 1, 19.6)], 5, 14), M['brass'], lid)
for i, y in enumerate((760, 1480, 2160)):
    k.add(f'lidHinge{i}', k.sweep([(-W - 4, y - 55, RIM_TOP + 1), (-W - 4, y + 55, RIM_TOP + 1)], 6.5, 14), M['brass'], piano)

reach = 1300.0
top_at = Vector((-W - 2 + reach * math.cos(math.radians(LID_ANGLE)), 905, RIM_TOP + 2 + reach * math.sin(math.radians(LID_ANGLE))))
# The prop swings on a pin between two cheeks that are screwed to the inside of the rim.
rim_in = max(p[0] for p in rim_path if abs(p[1] - 905) < 60) - 46
foot_at = Vector((rim_in - 17, 905, 976))
axis = (top_at - foot_at).normalized()
length = (top_at - foot_at).length
prop = [foot_at + axis * length * t for t in (0.0, 0.03, 0.06, 0.12, 0.3, 0.5, 0.7, 0.88, 0.95, 0.97)]
k.add('lidProp', k.sweep(prop, lambda t: 9 + 7.5 * math.sin(math.pi * min(max(t * 1.02, 0.03), 0.97)) ** 0.6, 24), M['lacquer'], piano)
k.add('propFerrule', k.sweep([top_at - axis * 46, top_at + axis * 1], 11.5, 24), M['brass'], piano)
k.add('propFoot', k.sweep([foot_at - axis * 9, foot_at + axis * 44], 11.5, 24), M['brass'], piano)
k.add('propCup', k.lathe(k.soft([(0, 0), (26, 0), (26, 4), (17, 6), (15, 13), (0, 13)], 1), 36), M['brass'], piano, tuple(top_at), (0, 180 - LID_ANGLE, 0))
k.add('propPlate', k.slab(k.rrect(5, 74, 2, seg=3, cx=rim_in - 2.5, cy=905), 936, 992, 1), M['brass'], piano, sharp=30, weighted=True)
for s in (-1, 1):
    k.add(f'propCheek{s}', k.slab(k.rrect(32, 5, 2, seg=3, cx=rim_in - 18, cy=905 + s * 16), 956, 992, 1.4), M['brass'], piano, sharp=30, weighted=True)
k.add('propPin', k.sweep([foot_at + Vector((0, -21, 0)), foot_at + Vector((0, 21, 0))], 4.5, 16), M['steel'], piano)

# ---- Legs, casters, lyre ------------------------------------------------------------------------
def leg(name, x, y, turn):
    g = k.group(name, piano, (x, y, 0), (0, 0, turn))
    k.add(f'{name}Cap', k.slab(k.rrect(168, 168, 12, seg=4), 588, 645, 6, 3), M['lacquer'], g, sharp=30, weighted=True)
    k.add(f'{name}Neck', k.slab(k.rrect(140, 140, 14, seg=4), 560, 592, 10, 3), M['lacquer'], g, sharp=30, weighted=True)
    bm = bmesh.new()
    rings = []
    for z, w in ((566, 62), (540, 60), (470, 55), (300, 46), (170, 39.5), (150, 39), (146, 43), (140, 46), (122, 46), (116, 43), (112, 36), (96, 34)):
        rings.append([bm.verts.new((px, py, z)) for px, py in k.rrect(w * 2, w * 2, 7, seg=4)])
    for a, b in zip(rings, rings[1:]):
        k.bridge(bm, a, b)
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    k.add(f'{name}Post', bm, M['lacquer'], g, sharp=26)
    k.add(f'{name}Stem', k.lathe(k.soft([(0, 98), (24, 98), (24, 90), (17, 86), (17, 70), (0, 70)], 1.5), 36), M['brass'], g)
    fork = k.extrude_side(k.fillet([(-40, 76), (40, 76), (44, 60), (30, 32), (14, 32), (12, 58), (-12, 58), (-14, 32), (-30, 32), (-44, 60)], [6, 6, 6, 5, 5, 6, 6, 5, 5, 6]), -9, 9, 2)
    k.add(f'{name}Fork', fork, M['brass'], g, sharp=32, weighted=True)
    for s in (-1, 1):
        wheel = k.turn(k.lathe(k.soft([(6, -13), (30, -13), (37, -9), (38, 0), (37, 9), (30, 13), (24, 13), (22, 9), (12, 9), (10, 14), (0, 14)], 2), 56), 'Y', 90 * s)
        k.add(f'{name}Wheel{s}', wheel, M['brass'], g, (s * 40, 0, 38))
    k.add(f'{name}Axle', k.sweep([(-48, 0, 38), (48, 0, 38)], 6, 16), M['steel'], g)


leg('legBass', -655, 268, 0)
leg('legTreble', 655, 268, 0)
leg('legTail', -380, 2330, 0)

lyre = k.group('lyre', piano, (0, 330, 0))
for s in (-1, 1):
    k.add(f'lyrePost{s}', k.slab(k.rrect(44, 54, 6, seg=4, cx=s * 74), 168, 626, 3), M['lacquer'], lyre, sharp=30, weighted=True)
k.add('lyreTop', k.slab(k.rrect(270, 120, 8, seg=4), 604, 630, 6), M['lacquer'], lyre, sharp=30, weighted=True)
k.add('lyreBox', k.slab(k.rrect(262, 124, 9, seg=4), 96, 172, 7, 4), M['lacquer'], lyre, sharp=30, weighted=True)
k.add('lyreFoot', k.slab(k.rrect(284, 140, 9, seg=4), 74, 100, 7, 4), M['lacquer'], lyre, sharp=30, weighted=True)
for i, x in enumerate((-66, 0, 66)):
    g = k.group(f'pedal{i}', lyre, (x, -40, 118))
    path = k.smooth_path([(0, 20, 6), (0, -30, 6), (0, -62, 3), (0, -92, -5), (0, -128, -13), (0, -158, -15)], 6)
    widths = [8, 8, 8.4, 10, 14, 17.5, 18, 11]
    bm = bmesh.new()
    rings = []
    for j, p in enumerate(path):
        t = j / (len(path) - 1) * (len(widths) - 1)
        a = min(int(t), len(widths) - 2)
        w = widths[a] + (widths[a + 1] - widths[a]) * (t - a)
        rings.append([bm.verts.new((p.x + w * math.cos(q), p.y, p.z + 5.2 * math.sin(q))) for q in [2 * math.pi * m / 16 for m in range(16)]])
    for a, b in zip(rings, rings[1:]):
        k.bridge(bm, a, b)
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    k.add(f'pedalPlate{i}', bm, M['brass'], g, sharp=40)
    k.add(f'pedalCollar{i}', k.slab(k.rrect(27, 3.4, 1.2, seg=3, cy=-23.4), -5, 16, 1), M['damper'], g)
    k.add(f'pedalRod{i}', k.sweep([(x * 0.55, 0, 170), (x * 0.55, 0, 610)], 4.2, 14), M['brass'], lyre)
for s in (-1, 1):
    k.add(f'lyreBrace{s}', k.sweep([(s * 60, 66, 150), (s * 78, 330, 628)], 6, 14), M['brass'], lyre)

# ---- Output ------------------------------------------------------------------------------------
tri = k.triangles()
print('TRIANGLES', sum(tri.values()), 'unique', sum(len(m.loop_triangles) for m in k.bpy.data.meshes), sorted(tri.items(), key=lambda t: -t[1])[:10])

if 'export' in args:
    k.export(os.path.join(k.BUILD, 'piano.glb'))

if 'bake' in args:
    # Contact shading for the plate and the soundboard. Strings, dampers and pins shade
    # what is under them without being drawn into the map.
    objects = k.bpy.context.scene.objects
    above = [o for o in objects if o.name.split('.')[0] in {'string', 'woundString', 'damper', 'damperFelt', 'tuningPin', 'agraffe', 'hitchPin', 'noseBolt', 'capoBar'}]
    gone = [o for o in objects if o.name.startswith(('lid', 'flap', 'prop'))]
    k.occlusion(os.path.join(k.BUILD, 'piano-ao.png'), (-785, 330, 785, 2740), (1024, 1572), 130, unseen=above, hidden=gone)

shots = next((a.split(':', 1)[1].split(',') for a in args if a.startswith('shots:')), [])
if shots:
    k.studio((1400, 900), 64)
    k.softbox((2600, 1200, 3600), (0, 1200, 900), (3600, 1400), 26000)
    k.softbox((-3200, -1200, 2600), (0, 600, 800), (1200, 2600), 9000, '#dfe8ff')
    k.softbox((1200, -3400, 2400), (0, 300, 800), (2600, 900), 9000, '#ffe9d2')
    k.softbox((4200, 3200, 900), (0, 1500, 800), (900, 2400), 6000)
    floor = k.add('floor', k.slab([(-9000, -9000), (9000, -9000), (9000, 9000), (-9000, 9000)], -10, 0, 0), k.material('floor', '#141415', rough=0.35))
    views = {
        'side': ((5200, 300, 1750), (0, 1250, 850), 50),
        'keys': ((900, -900, 1500), (120, 220, 760), 42),
        'inside': ((760, -350, 1950), (-60, 1000, 880), 32),
        'front': ((0, -2900, 1300), (0, 300, 850), 45),
        'top': ((0, 1300, 5200), (0, 1301, 900), 50),
        'pedals': ((520, -900, 420), (0, 300, 190), 50),
        'macro': ((420, -170, 960), (120, 120, 740), 60),
        'harp': ((700, 300, 1500), (150, 900, 900), 40),
    }
    for s in shots:
        eye, target, lens = views[s]
        hidden = s == 'top'
        if hidden:
            for o in lid.children:
                o.hide_render = True
        k.shoot(os.path.join(k.BUILD, f'pn-{s}.png'), eye, target, lens)
        if hidden:
            for o in lid.children:
                o.hide_render = False
