"""Record crate in millimetres: 12 mm birch ply, stained black, finger-jointed corners.

    blender -b -P models/crate.py -- [export] [shots:three,front,corner,inside]

Origin: on the floor, under the middle of the crate. X to the right, Y away from the viewer,
Z up. Inside it measures 326 x 330, like a shop crate for about sixty 12-inch sleeves.
The sleeves, the year dividers and the card in the brass frame are built by the page
(src/three/crate.js), because they come from the release list.
The numbers in src/three/crateMotion.js must match INNER_*, FLOOR, FRONT and BACK.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
from mathutils import Matrix  # noqa: E402

import kit as k  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
k.reset()

M = {
    'stain': k.material('stain', '#1b1a1b', rough=0.55),
    # Stain got into the cut edges too. The two tones must differ: the build merges equal materials,
    # and the page draws the veneers of each along its own axis.
    'plyX': k.material('plyX', '#6d563f', rough=0.62),  # cut edges of boards that face sideways
    'plyY': k.material('plyY', '#6d5640', rough=0.62),  # cut edges of boards that face the viewer
    'brass': k.material('brass', '#c79a4a', metal=1.0, rough=0.3),
    'slot': k.material('slot', '#171310', rough=0.8),
    'rubber': k.material('rubber', '#141415', rough=0.85),
}

INNER_W, INNER_D = 326.0, 330.0
T = 12.0                    # board thickness
FEET = 8.0
FLOOR = 32.0                # top of the bottom board: where the sleeves stand
FRONT, BACK = 170.0, 268.0  # height of the front and the back above the floor
FINGER = 20.0

crate = k.group('crate')
half_w, half_d = INNER_W / 2, INNER_D / 2


# ---- Boards ----------------------------------------------------------------------
def board(name, loop, holes, matrix, ply, soft=0.7):
    """A board from its outline: faces are stained, everything that was cut shows the ply."""
    bm = bmesh.new()
    fill = {1: [], -1: []}
    for outline, sign in [(loop, 1)] + [(hole, -1) for hole in holes]:
        radius = soft if sign == 1 else 3.2  # a hand hole is rounded over
        steps = 2 if sign == 1 else 4
        levels = [(ins, T / 2 - drop) for ins, drop in k.edge_profile(radius, steps)]
        levels += [(ins, -z) for ins, z in reversed(levels)]
        rings = [[bm.verts.new((x, y, z)) for x, y in k.inset(outline, ins * sign)] for ins, z in levels]
        for a, b in zip(rings, rings[1:]):
            k.bridge(bm, a, b)
        for side, ring in ((1, rings[0]), (-1, rings[-1])):
            fill[side] += [bm.edges.get((ring[i - 1], ring[i])) for i in range(len(ring))]
    for side, edges in fill.items():
        bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=edges, normal=(0, 0, side))
    bm.normal_update()
    for face in bm.faces:
        # The stain runs over the lower edges, which nobody sanded back.
        under = face.calc_center_median().y < FEET + 1
        face.material_index = 0 if abs(face.normal.z) > 0.98 or under else 1
    bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    o = k.add(name, bm, M['stain'], crate, sharp=30, weighted=True)
    o.data.materials.append(M[ply])
    return o


def fingers(x, out, height, first):
    """The toothed edge of a board, from bottom to top. `out` is where the teeth reach;
    boards that meet at a corner take turns (`first` starts with a tooth)."""
    points, z, tooth = [], FEET, first
    while z < height - 0.1:
        top = min(z + FINGER, height)
        if height - top < FINGER * 0.4:
            top = height
        points += [(out if tooth else x, z), (out if tooth else x, top)]
        z, tooth = top, not tooth
    return points


def clean(points):
    out = []
    for p in points:
        if not out or math.dist(p, out[-1]) > 1e-6:
            out.append(p)
    return out


def crosswise(name, y, height):
    right = fingers(half_w, half_w + T, height, True)
    loop = clean(right + [(-x, z) for x, z in reversed(right)])
    # Local x, y, thickness -> world x, z, y
    matrix = Matrix(((1, 0, 0, 0), (0, 0, 1, y), (0, 1, 0, 0), (0, 0, 0, 1)))
    return board(name, loop, [], matrix, 'plyY')


crosswise('front', -half_d - T / 2, FRONT)
crosswise('back', half_d + T / 2, BACK)

# The side drops from back to front in one S, like the arm of the piano.
sweep = []
for i in range(25):
    t = i / 24
    ease = t * t * t * (t * (6 * t - 15) + 10)
    sweep.append((78 - 176 * t, BACK + (FRONT - BACK) * ease))
back_edge = fingers(half_d, half_d + T, BACK, False)
front_edge = [(-y, z) for y, z in fingers(half_d, half_d + T, FRONT, False)]
side_loop = clean(back_edge + sweep + list(reversed(front_edge)))
grip = k.rrect(104, 31, 15.4, seg=10, cx=74, cy=203)
for name, sx in (('left', -1), ('right', 1)):
    matrix = Matrix(((0, 0, 1, sx * (half_w + T / 2)), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    board(name, side_loop, [grip], matrix, 'plyX')

bottom = k.slab(k.rrect(INNER_W + 1, INNER_D + 1, 0.5, seg=1), FLOOR - 9, FLOOR, 0.3, 1)
k.add('bottom', bottom, M['stain'], crate, weighted=True)
for sx in (-1, 1):
    for sy in (-1, 1):
        foot = k.lathe(k.soft([(0, FEET + 0.5), (13, FEET + 0.5), (11.5, 0), (0, 0)], 1.2, 3), 28)
        k.add(f'foot{sx}{sy}', foot, M['rubber'], crate, (sx * (half_w - 12), sy * (half_d - 12), 0))
        # A block carries the foot below the raised bottom board.
        k.add(f'block{sx}{sy}', k.slab(k.rrect(34, 34, 1, seg=1), FEET, FLOOR - 9, 0.4, 1), M['stain'], crate, (sx * (half_w - 17), sy * (half_d - 17), 0))

# ---- Card frame: folded brass, two slotted screws ------------------------------------
CARD_Z = 92.0
frame = k.group('cardFrame', crate, (0, -half_d - T, CARD_Z), (90, 0, 0))
opening = k.rrect(96, 34, 1.2, seg=3)
k.add('frame', k.plate(k.rrect(140, 46, 5, seg=8), 0, 2.4, [(opening, None, 0.8)], bevel=0.8, steps=3), M['brass'], frame, weighted=True)
# The lower lip rolls forward: this is where a finger pulls the drawer, or the crate.
lip = k.smooth_path([(-46, -20.6, 1.6), (-20, -20.9, 3.6), (0, -21, 4.2), (20, -20.9, 3.6), (46, -20.6, 1.6)], 6)
k.add('lip', k.sweep(lip, lambda t: 0.7 + 1.1 * math.sin(math.pi * t), 12), M['brass'], frame)
for sx in (-1, 1):
    turn = 24 if sx < 0 else -61
    head = k.lathe(k.soft([(0, 4.2), (2.6, 3.95), (4.1, 2.9), (4.3, 2.3), (0, 2.3)], 0.5, 3), 32)
    k.add(f'screw{sx}', head, M['brass'], frame, (sx * 59, 0, 0))
    k.add(f'slot{sx}', k.slab(k.rrect(7.6, 0.95, 0.2, seg=1), 3.2, 4.27, 0), M['slot'], frame, (sx * 59, 0, 0), (0, 0, turn))

# ---- Output -----------------------------------------------------------------------
tri = k.triangles()
print('TRIANGLES', sum(tri.values()), sorted(tri.items(), key=lambda t: -t[1])[:8])

if 'export' in args:
    k.export(os.path.join(k.BUILD, 'crate.glb'))

shots = next((a.split(':', 1)[1].split(',') for a in args if a.startswith('shots:')), [])
if shots:
    k.add('ground', k.slab(k.rrect(9000, 9000, 1, seg=1), -4, 0, 0), k.material('ground', '#141416', rough=0.9))
    k.studio((1400, 900), 72)
    k.softbox((-700, 900, 1100), (0, 0, 120), (1100, 520), 1500)
    k.softbox((1000, -300, 800), (0, 0, 120), (300, 900), 420, '#ffe9d2')
    k.softbox((-1200, -500, 500), (0, 0, 120), (300, 800), 260, '#dfe8ff')
    k.softbox((100, -1500, 900), (0, 0, 120), (1300, 300), 700)
    views = {
        'three': ((-620, -1250, 760), (0, 0, 120), 62, None),
        'front': ((-120, -700, 210), (0, -150, 95), 60, None),
        'corner': ((-330, -430, 260), (-165, -165, 110), 60, None),
        'inside': ((60, -620, 900), (0, 20, 100), 60, None),
    }
    for s in shots:
        eye, target, lens, stop = views[s]
        k.shoot(os.path.join(k.BUILD, f'cr-{s}.png'), eye, target, lens, stop)
