"""Direct-drive turntable with an S-shaped tonearm, in millimetres.

    blender -b -P models/turntable.py -- [export] [shots: top,three,arm,shell,front,strobe]

Origin: the spindle, on the plinth's top surface. X right, Y back, Z up.
Sizes follow a published data sheet for this class of deck: plinth 453 x 353,
platter 332, tonearm effective length 230, overhang 15, offset angle 22 degrees.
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

# ---- Materials ---------------------------------------------------------------
M = {
    'plinth': k.material('plinth', '#8f8f92', metal=1.0, rough=0.42),
    'body': k.material('body', '#101011', rough=0.62),
    'rubber': k.material('rubber', '#0c0c0d', rough=0.85),
    'alu': k.material('alu', '#d9d8d5', metal=1.0, rough=0.27),
    'chrome': k.material('chrome', '#f2f2f2', metal=1.0, rough=0.07),
    'black': k.material('black', '#141415', rough=0.38),
    'satin': k.material('satin', '#1b1b1d', metal=0.6, rough=0.45),
    'platter': k.material('platter', '#77777b', metal=1.0, rough=0.33),
    'dots': k.material('dots', '#f4f4f2', metal=0.9, rough=0.2),
    'felt': k.material('felt', '#161617', rough=1.0),
    'vinyl': k.material('vinyl', '#08080a', rough=0.24, coat=0.6),
    'label': k.material('label', '#e9e8e4', rough=0.62),
    'ink': k.material('ink', '#f1f1ef', rough=0.6),
    'inkDark': k.material('inkDark', '#17171a', rough=0.6),
    'gold': k.material('gold', '#d9b36a', metal=1.0, rough=0.22),
    'lens': k.material('lens', '#5a120a', rough=0.15, emit='#ff4b2b', emit_strength=1.0),
    'led33': k.material('led33', '#3a0d07', rough=0.3, emit='#ff4b2b', emit_strength=1.0),
    'led45': k.material('led45', '#3a0d07', rough=0.3),
    'lamp': k.material('lamp', '#fff1d8', rough=0.2, emit='#ffe2b0', emit_strength=1.0),
    'wireRed': k.material('wireRed', '#b3231c', rough=0.45),
    'wireBlue': k.material('wireBlue', '#1f4fa8', rough=0.45),
    'wireGreen': k.material('wireGreen', '#1f7a3a', rough=0.45),
    'wireWhite': k.material('wireWhite', '#e6e4dd', rough=0.45),
}

deck = k.group('deck')

# ---- Layout (from the spindle) -----------------------------------------------
PLINTH = (46.5, -0.5)                 # centre of the 453 x 353 top
PIVOT = (198.2, 83.5)                 # 215 mm from the spindle = 230 - 15 overhang
BASE = (192.5, 75.0)
START, SPEED33, SPEED45 = (-148.5, -150.5), (-110.5, -163.5), (-85.5, -163.5)
POWER, ADAPTOR, LAMP = (-158, -106), (-145, 141), (84, -160)
FADER, RESET = (241.5, -72.5), (207, -112)
REST_YAW = -9.6


def local(p, a, z=0.0):
    """Arm coordinates: a along the pivot-stylus line, p to its right."""
    return (p, -a, z)


# ---- Plinth --------------------------------------------------------------------
def shift(loop, c):
    return [(x + c[0], y + c[1]) for x, y in loop]


outline = shift(k.rrect(453, 353, 9, seg=8), PLINTH)
wells = [
    (shift(k.rrect(45, 38, 2.4, seg=4), START), 2.2, 0.5),
    (shift(k.rrect(24, 8.6, 1.4, seg=3), SPEED33), 2.0, 0.4),
    (shift(k.rrect(24, 8.6, 1.4, seg=3), SPEED45), 2.0, 0.4),
    (k.circle(20.6, 72, *ADAPTOR), 7.0, 0.8),
    (k.circle(8.4, 40, *LAMP), 5.0, 0.6),
    (shift(k.rrect(23, 125, 1.6, seg=4), FADER), 5.0, 0.7),
    (k.circle(5.6, 32, *RESET), 1.6, 0.4),
]
k.add('plinthTop', k.plate(outline, -15, 0, wells, bevel=1.8), M['plinth'], deck, sharp=30, weighted=True)
# A shadow gap, then the damped lower body.
k.add('plinthGap', k.slab(shift(k.rrect(447, 347, 7, seg=6), PLINTH), -17, -14, 0), M['rubber'], deck)
k.add('plinthBody', k.slab(shift(k.rrect(452, 352, 9, seg=8), PLINTH), -62, -16.2, 1.6), M['body'], deck, sharp=30, weighted=True)

for i, (sx, sy) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
    at = (PLINTH[0] + sx * 183, PLINTH[1] + sy * 133, 0)
    k.add(f'foot{i}', k.knurl(31, -84, -70, 88, depth=0.7, chamfer=1.4), M['black'], deck, at)
    k.add(f'footRing{i}', k.lathe(k.soft([(0, -70), (29.5, -70), (29.5, -65.5), (27, -65.5), (27, -61.8), (0, -61.8)], 0.5), 72), M['alu'], deck, at)
    k.add(f'footPad{i}', k.lathe(k.soft([(0, -88), (27, -88), (27, -83.8), (0, -83.8)], 1.0), 48), M['rubber'], deck, at)

# ---- Platter: turns with everything on it ----------------------------------------
platter = k.group('platter', deck)
rim = [(118, 3.0), (164.6, 3.0), (166, 3.9), (166, 5.0), (157.2, 17.4), (155.8, 18.0), (152.6, 18.0), (152.2, 17.2), (0, 17.2)]
k.add('platterBody', k.lathe(k.soft(rim, 0.5), 240), M['platter'], platter, sharp=28)
# Strobe dots: under the lamp each row stands still at one speed: +6, +3.3, 0 and -3.3 %.
face_a, face_b = Vector((166, 5.0)), Vector((157.2, 17.4))
along = face_b - face_a
tilt = math.atan2(face_a.x - face_b.x, face_b.y - face_a.y)
dot = k.lathe([(1.42, -0.05), (1.36, 0.2), (0.86, 0.54), (0, 0.66)], 14)
first = None
for row, count in enumerate((186, 180, 174, 170)):
    mid = face_a + along * ((row + 0.5) / 4 * 0.9 + 0.05)
    for i in range(count):
        a = 360 * i / count
        spot = (mid.x * math.cos(math.radians(a)), mid.x * math.sin(math.radians(a)), mid.y)
        # Lay the dome on the sloping rim, then carry it round.
        rot = (0, 90 - math.degrees(tilt), a)
        if first is None:
            first = k.add('dot', dot, M['dots'], platter, spot, rot)
        else:
            k.copy(first, f'dot.{row}.{i}', spot, rot)

k.add('slipmat', k.lathe(k.soft([(0, 17.2), (148.5, 17.2), (148.5, 18.8), (0, 18.8)], 0.5), 160), M['felt'], platter)

# ---- Record: a raised rim, recessed grooves, a thicker label -----------------------
record = k.group('record', platter)
lp = [(3.65, 18.85), (149.6, 18.85), (150.6, 19.5), (150.6, 20.3), (149.7, 21.0), (148.0, 21.0), (146.6, 20.62),
      (62.0, 20.62), (59.5, 20.7), (54.0, 20.7), (52.6, 21.0), (51.3, 20.75), (50.6, 20.75), (3.65, 20.75)]
k.add('vinyl', k.lathe(k.soft(lp, 0.35, 2), 256), M['vinyl'], record, sharp=25)
label = k.lathe([(50.0, 20.76), (49.8, 20.86), (3.65, 20.86)], 160)
uv = label.loops.layers.uv.new('UVMap')
for f in label.faces:
    for loop in f.loops:
        loop[uv].uv = (0.5 + loop.vert.co.x / 100, 0.5 + loop.vert.co.y / 100)
k.add('label', label, M['label'], record)
k.add('spindle', k.lathe(k.soft([(4.6, 17), (4.6, 21.4), (3.55, 22.2), (3.55, 28.9), (2.2, 31.1), (0, 31.5)], 0.7), 40), M['chrome'], platter)

# ---- Controls ------------------------------------------------------------------
k.add('startButton', k.slab(shift(k.rrect(42.4, 35.4, 1.6, seg=4), (0, 0)), -2, 3.0, 0.9), M['alu'], deck, (*START, 0), sharp=30, weighted=True)
k.text('startText', 'START · STOP', 1.7, M['inkDark'], deck, (START[0], START[1], 3.03), spacing=1.12)
for name, at, body in (('speed33', SPEED33, '33'), ('speed45', SPEED45, '45')):
    k.add(name, k.slab(k.rrect(22.8, 7.4, 1.0, seg=3), -1.8, 1.5, 0.5), M['black'], deck, (*at, 0), sharp=30, weighted=True)
    k.text(f'{name}Text', body, 2.4, M['ink'], deck, (at[0] - 6, at[1], 1.53))
    k.add(f'{name}Led', k.slab(k.rrect(7, 1.6, 0.8, seg=4), 1.4, 1.62, 0.1, 1), M[f'led{body}'], deck, (at[0] + 5, at[1], 0))

power = k.group('power', deck, (*POWER, 0))
k.add('powerCollar', k.lathe(k.soft([(0, 0), (16.4, 0), (16.4, 1.6), (14.6, 2.4), (0, 2.4)], 0.4), 72), M['satin'], power)
k.add('powerBody', k.lathe(k.soft([(0, 2.4), (13.8, 2.4), (13.8, 13.2), (13.0, 14.2), (0, 14.2)], 0.5), 96), M['alu'], power)
k.add('powerCap', k.knurl(12.7, 14.2, 19.4, 60, depth=0.35, chamfer=0.7), M['black'], power)
k.add('powerDish', k.lathe(k.soft([(11.4, 19.42), (10.9, 19.42), (10.3, 19.0), (0, 19.0)], 0.2), 64), M['satin'], power)
k.add('powerMark', k.slab(k.rrect(1.1, 6.4, 0.5, seg=3, cy=7.4), 19.3, 19.52, 0.08, 1), M['ink'], power, rot=(0, 0, -38))
# The strobe looks at the platter from the side of the power knob.
to_spindle = math.degrees(math.atan2(-POWER[1], -POWER[0]))
strobe = k.group('strobe', power, rot=(0, 0, to_spindle))
hood = k.slab(k.fillet([(9, -7), (17.6, -5.4), (17.6, 5.4), (9, 7)], 1.4), 3.4, 13.2, 0.7)
k.add('strobeHood', hood, M['black'], strobe, sharp=30, weighted=True)
lens = k.slab(k.rrect(8.6, 6.4, 1.2, seg=4), 0, 0.7, 0.3)
k.turn(lens, 'Y', 90)
k.add('strobeLens', lens, M['lens'], strobe, (17.5, 0, 8.3))

k.add('adaptor', k.lathe(k.soft([(3.7, -6.8), (19.1, -6.8), (19.1, 0.4), (17.6, 1.6), (9, 2.6), (6.2, 2.6), (4.6, 1.2), (3.7, 1.2), (3.7, -6.8)], 0.35), 96), M['alu'], deck, (*ADAPTOR, 0))

lamp = k.group('lamp', deck, (*LAMP, 0))
k.add('lampSleeve', k.lathe(k.soft([(0, -4.8), (7.2, -4.8), (7.2, 1.0), (6.2, 1.6), (6.2, 33.2), (5.4, 34), (3.4, 34), (3.2, 32.8), (0, 32.8)], 0.4), 56), M['alu'], lamp)
# The head looks at the lead-in groove: a lit slot round the sleeve and a hooded lens in its middle.
lamp_head = k.group('lampHead', lamp, (0, 0, 28.6), (0, 0, math.degrees(math.atan2(-116 - LAMP[1], 86 - LAMP[0]))))
slot = k.lathe(k.soft([(5.4, -3.1), (6.32, -3.1), (6.32, 2.7), (5.4, 2.7), (5.4, -3.1)], 0.25), 48, arc=230)
k.add('lampSlot', k.turn(slot, 'Z', -115), M['lamp'], lamp_head, sharp=30)
for z in (-3.5, 3.1):
    k.add(f'lampBand{z}', k.lathe(k.soft([(5.4, z - 0.5), (6.5, z - 0.5), (6.5, z + 0.5), (5.4, z + 0.5), (5.4, z - 0.5)], 0.2), 48), M['satin'], lamp_head)
hood = k.lathe(k.soft([(1.9, 5.0), (2.9, 5.0), (2.9, 9.4), (2.3, 9.4), (1.9, 7.6), (1.9, 5.0)], 0.2), 32)
k.add('lampHood', k.turn(hood, 'Y', 90), M['black'], lamp_head, sharp=30)
bulb = k.lathe([(0, 5.0), (1.9, 5.0), (1.9, 6.9), (1.3, 7.7), (0, 8.1)], 24)
k.add('lampBulb', k.turn(bulb, 'Y', 90), M['lamp'], lamp_head)

k.add('lampButton', k.lathe(k.soft([(0, -0.4), (3.3, -0.4), (3.3, 1.5), (2.8, 2.0), (0, 1.8)], 0.3), 40), M['satin'], deck, (LAMP[0] + 15.5, LAMP[1] - 5, 0))
k.add('lampButtonRing', k.lathe(k.soft([(3.7, -0.4), (4.9, -0.4), (4.9, 0.35), (3.7, 0.35), (3.7, -0.4)], 0.15), 40), M['black'], deck, (LAMP[0] + 15.5, LAMP[1] - 5, 0))
k.add('resetButton', k.lathe(k.soft([(0, -1.5), (4.9, -1.5), (4.9, 1.3), (4.2, 1.8), (0, 1.5)], 0.35), 48), M['alu'], deck, (*RESET, 0))
k.text('resetText', 'RESET', 1.25, M['inkDark'], deck, (RESET[0], RESET[1] - 9, 0.03), spacing=1.1)

# Pitch fader: scale plate, slot, rail and a knob with a white index line.
fx, fy = FADER
k.add('faderScale', k.plate(k.rrect(21.6, 123.4, 1.2, seg=3), -5, -3.4, [(k.rrect(3.2, 104, 1.5, seg=4), 1.4, 0.2)], bevel=0.3, steps=2), M['black'], deck, (fx, fy, 0), sharp=30, weighted=True)
k.add('faderRail', k.sweep([(0, -51, -4.4), (0, 51, -4.4)], 0.7, 10), M['chrome'], deck, (fx, fy, 0))
ticks = []
for i in range(-8, 9):
    major = i % 2 == 0
    w = 4.4 if major else 2.6
    for side in (-1, 1):
        ticks.append(k.move(k.slab(k.rrect(w, 0.42 if i else 0.9, 0.1, seg=1), -3.4, -3.36, 0), side * (4.4 + w / 2), i * 6.0))
k.add('faderTicks', k.merge(*ticks), M['ink'], deck, (fx, fy, 0))
for i in (-8, -4, 4, 8):
    k.text(f'faderNumber{i}', str(abs(i)), 1.7, M['ink'], deck, (fx - 9.6, fy + i * 6.0 + 2.1, -3.35))
k.text('faderText', 'PITCH ADJ.', 1.25, M['inkDark'], deck, (fx, fy - 67.6, 0.03), spacing=1.1)
knob_side = k.fillet([(-7.0, -2.2), (7.0, -2.2), (6.0, 6.4), (2.4, 7.6), (0, 5.6), (-2.4, 7.6), (-6.0, 6.4)], [0.4, 0.4, 1.1, 0.9, 1.6, 0.9, 1.1])
knob = k.slab(knob_side, -9.4, 9.4, 0.7)
# Side outline runs along the fader, width across it.
bmesh.ops.transform(knob, matrix=Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), verts=knob.verts)
fader = k.group('faderKnob', deck, (fx, fy, 0))
k.add('faderCap', knob, M['alu'], fader, sharp=32, weighted=True)
k.add('faderLine', k.slab(k.rrect(16.6, 0.9, 0.2, seg=1), 5.55, 5.95, 0), M['ink'], fader)

k.text('brand', 'Hasan Arthur', 4.3, M['inkDark'], deck, (112, -149.5, 0.03), align='LEFT', face='bold', spacing=0.97)
k.text('model', 'DIRECT DRIVE TURNTABLE SYSTEM   HA-2023', 1.55, M['inkDark'], deck, (112.2, -157.2, 0.03), align='LEFT', spacing=1.12)

# ---- Tonearm base (fixed) -----------------------------------------------------------
base = k.group('armBase', deck, (*BASE, 0))
k.add('baseDisc', k.lathe(k.soft([(0, 0), (62, 0), (62, 1.0), (60.8, 1.9), (47.5, 1.9), (46.2, 1.2), (0, 1.2)], 0.4), 180), M['black'], base)
k.add('heightRing', k.knurl(43.5, 1.2, 7.4, 150, depth=0.45, chamfer=0.7), M['satin'], base)
k.add('heightDial', k.lathe(k.soft([(42.6, 7.4), (42.0, 8.0), (37.5, 10.4), (0, 10.4)], 0.4), 160), M['black'], base)
marks = []
for i in range(61):
    long = i % 10 == 0
    m = k.slab(k.rrect(3.0 if long else 1.7, 0.34, 0.08, seg=1), 0, 0.05, 0)
    k.turn(m, 'Y', 28.1)
    k.move(m, 40.0 if long else 40.6, 0, 9.16 if long else 8.82)
    k.turn(m, 'Z', -150 + i * 4)
    marks.append(m)
k.add('heightMarks', k.merge(*marks), M['ink'], base)
for i in range(7):
    a = math.radians(-150 + i * 40 + 5)
    k.text(f'heightNumber{i}', str(i), 1.8, M['ink'], base, (39.6 * math.cos(a), 39.6 * math.sin(a), 9.4), (0, 0, math.degrees(a) + 90))
k.add('basePlate', k.lathe(k.soft([(0, 10.4), (35.5, 10.4), (35.5, 14.6), (34.4, 15.6), (0, 15.6)], 0.5), 140), M['alu'], base, sharp=30)
for a in (35, 155, 275):
    x, y = 30 * math.cos(math.radians(a)), 30 * math.sin(math.radians(a))
    k.add(f'baseScrew{a}', k.lathe(k.soft([(0, 15.4), (2.3, 15.4), (2.3, 16.5), (1.9, 16.9), (1.25, 16.9), (1.25, 16.0), (0, 16.0)], 0.12, 1), 24), M['satin'], base, (x, y, 0))

# Height lock lever.
k.add('lockLever', k.slab(k.fillet([(0, -3.4), (17, -2.2), (17, 2.2), (0, 3.4)], [3, 2, 2, 3]), 3.2, 6.2, 0.7), M['black'], base, (45, 26, 0), (0, 0, 28), sharp=30, weighted=True)

Z = 42.0                                            # height of the arm's axis
yoke = k.group('yoke', base, (PIVOT[0] - BASE[0], PIVOT[1] - BASE[1], 0), (0, 0, -31))
# The bridge: two legs and a crown that carries the upper pivot screw.
arch_out = [(-27, 15.4), (-27, 24), (-24.5, 50), (-13, 63), (13, 63), (24.5, 50), (27, 24), (27, 15.4), (19.6, 15.4), (19.6, 26), (18.6, 47), (9.5, 56), (-9.5, 56), (-18.6, 47), (-19.6, 26), (-19.6, 15.4)]
arch = k.extrude_side(k.fillet(arch_out, [0.2, 3, 5, 7, 7, 5, 3, 0.2, 0.2, 3, 5, 6, 6, 5, 3, 0.2]), -6.5, 6.5, 0.9, 3)
k.add('yokeArch', arch, M['alu'], yoke, sharp=32, weighted=True)
for sx in (-1, 1):
    k.add(f'yokeFoot{sx}', k.slab(k.rrect(13, 19, 2.5, seg=4), 15.2, 18.6, 0.8), M['alu'], yoke, (sx * 23.4, 0, 0), sharp=30, weighted=True)
    for sy in (-1, 1):
        k.add(f'yokeScrew{sx}{sy}', k.lathe(k.soft([(0, 18.5), (1.9, 18.5), (1.9, 19.8), (1.1, 19.8), (1.1, 19.0), (0, 19.0)], 0.12, 1), 20), M['satin'], yoke, (sx * 24.6, sy * 6.8, 0))
k.add('pivotTop', k.lathe(k.soft([(0, 62.6), (5.6, 62.6), (5.6, 65.2), (4.9, 65.9), (0, 65.9)], 0.3), 48), M['chrome'], yoke)
k.add('pivotSlot', k.slab(k.rrect(8.2, 1.1, 0.2, seg=1), 65.85, 66.0, 0), M['rubber'], yoke, rot=(0, 0, 24))
k.add('pivotPost', k.lathe(k.soft([(0, 15.4), (9.5, 15.4), (9.5, 19), (6.4, 21), (6.4, 25), (0, 25)], 0.5), 48), M['alu'], yoke)

# Anti-skate dial.
skate = k.group('antiSkate', base, (43, 3, 0))
k.add('skatePost', k.lathe(k.soft([(0, 7), (10.5, 7), (10.5, 20), (9.6, 21), (0, 21)], 0.5), 60), M['alu'], skate)
k.add('skateDial', k.knurl(9.4, 21, 27.6, 40, depth=0.5, chamfer=0.6), M['black'], skate)
k.add('skateMark', k.slab(k.rrect(0.8, 5.2, 0.3, seg=2, cy=5.2), 27.55, 27.72, 0.05, 1), M['ink'], skate, rot=(0, 0, 50))

# Cueing lever and the lift that carries the arm.
cue = k.group('cue', base, (39, -24, 0))
k.add('cueBlock', k.slab(k.rrect(13, 11, 2, seg=4), 6, 23, 1.0), M['alu'], cue, rot=(0, 0, -35), sharp=30, weighted=True)
lever = k.group('cueLever', cue, (0, 0, 19), (0, 0, -35))
k.add('cueAxle', k.turn(k.lathe(k.soft([(0, -9.2), (3.4, -9.2), (3.4, 9.2), (0, 9.2)], 0.4), 32), 'X', 90), M['chrome'], lever)
k.add('cueRod', k.sweep(k.smooth_path([(0, -7.6, 0), (8, -7.6, 6), (17, -7.6, 15), (22, -7.6, 21)], 5), 1.5, 14), M['chrome'], lever)
k.add('cueTip', k.sweep([(20.6, -7.6, 19.3), (22, -7.6, 21), (30, -7.6, 30.6), (31, -7.6, 31.8)], lambda t: 2.9 if 0.02 < t < 0.98 else 2.3, 20), M['black'], lever)
lift = k.group('lift', deck, (*PIVOT, 0))
band = k.lathe(k.soft([(28.6, 33.2), (33.4, 33.2), (33.4, 35.0), (32.6, 36.2), (29.4, 36.2), (28.6, 35.0), (28.6, 33.2)], 0.4), 40, arc=74)
k.add('liftArc', k.turn(band, 'Z', -158), M['rubber'], lift, sharp=30)
k.add('liftPost', k.lathe(k.soft([(0, 10.6), (3.4, 10.6), (3.4, 22), (2.1, 22.6), (2.1, 33.6), (0, 33.6)], 0.3), 32), M['chrome'], lift, (31 * math.sin(math.radians(-31)), -31 * math.cos(math.radians(-31)), 0))

# Arm rest with its clip, under the parked tube.
rest = k.group('armRest', deck, (*PIVOT, 0), (0, 0, REST_YAW))
k.add('restPost', k.slab(k.rrect(9, 7, 1.6, seg=3, cx=6.6, cy=-54), 1.6, 33.5, 0.8), M['black'], rest, sharp=30, weighted=True)
cradle = k.fillet([(-2.4, 31), (15.6, 31), (15.6, 46.6), (12.6, 46.6), (12.6, 41), (11.8, 37.2), (6.6, 35.6), (1.4, 37.2), (0.6, 41), (0.6, 44.4), (-2.4, 44.4)], [1.5, 1.5, 1.3, 0.8, 1, 3, 3, 3, 1, 0.8, 1.2])
k.add('restCradle', k.extrude_side(cradle, -57.2, -50.8, 0.6), M['black'], rest, sharp=32, weighted=True)

# ---- Tonearm (yaw) -----------------------------------------------------------------
arm = k.group('arm', deck, (*PIVOT, 0), (0, 0, REST_YAW))
k.add('gimbalRing', k.move(k.turn(k.lathe(k.soft([(12.4, -4.6), (16.4, -4.6), (16.4, 4.6), (12.4, 4.6), (12.4, -4.6)], 0.6), 80), 'X', 90), 0, 0, Z), M['alu'], arm, sharp=30)
for sx in (-1, 1):
    cap = k.turn(k.lathe(k.soft([(0, 0), (3.6, 0), (3.6, 2.2), (3.1, 2.7), (0, 2.7)], 0.25), 32), 'Y', 90 * sx)
    k.add(f'gimbalScrew{sx}', cap, M['chrome'], arm, (sx * 16.0, 0, Z))
k.add('gimbalAxis', k.merge(k.lathe([(0, 24.6), (3, 24.6), (3, 27), (0, 27)], 24), k.lathe([(0, 57), (3, 57), (3, 60.5), (0, 60.5)], 24)), M['chrome'], arm)

pitch = k.group('armPitch', arm, (0, 0, Z))
OFFSET = 22.0
tan = math.tan(math.radians(OFFSET))
shell_back = 56.0                                    # from the stylus to the end of the collar
a_end = 230 - shell_back * math.cos(math.radians(OFFSET))
curve = [(0.0, 8), (0.2, 22), (1.2, 36), (4.4, 52), (10.6, 69), (18.6, 86), (25.8, 102), (30.8, 118), (32.6, 133), (30.9, 148),
         ((230 - 162) * tan, 162), ((230 - a_end) * tan, a_end)]
tube = k.smooth_path([local(p, a, -1.0 * (a / 230)) for p, a in curve], 9)
k.add('armTube', k.sweep(tube, 4.7, 28), M['chrome'], pitch, sharp=50)
along_arm = lambda bm: k.turn(bm, 'X', 90)  # noqa: E731  lathe axis Z -> -Y, towards the stylus
hub = [(0, -15), (6.4, -15), (8.6, -13), (8.6, 9), (7.4, 12), (6.6, 20), (5.6, 21), (5.6, 27), (0, 27)]
k.add('armHub', along_arm(k.lathe(k.soft(hub, 0.6), 64)), M['alu'], pitch, sharp=30)
k.add('armHubBand', along_arm(k.knurl(8.8, -8, 5, 56, depth=0.3, chamfer=0.5)), M['satin'], pitch)
k.add('armStub', along_arm(k.lathe(k.soft([(0, -68), (4.4, -68), (4.4, -14), (0, -14)], 0.6), 40)), M['chrome'], pitch)
threads = along_arm(k.lathe([(4.4 + (0.32 if i % 2 else 0), -66 + i * 0.7) for i in range(18)], 32))
k.add('armThread', threads, M['chrome'], pitch, sharp=70)

weight = k.group('counterweight', pitch)
k.add('weightDial', along_arm(k.lathe(k.soft([(4.8, -27), (14.4, -27), (15.4, -28), (15.4, -33.4), (4.8, -33.4)], 0.4), 90)), M['black'], weight)
dial = []
for i in range(40):
    long = i % 5 == 0
    m = k.move(k.slab(k.rrect(0.34, 3.0 if long else 1.8, 0.08, seg=1), 0, 0.05, 0), 0, 1.2 if long else 1.8, 15.42)
    k.turn(m, 'Y', i * 9)
    dial.append(k.move(m, 0, 29.8, 0))
k.add('weightTicks', k.merge(*dial), M['ink'], weight)
k.add('weightGrip', along_arm(k.knurl(16.6, -44, -33.6, 84, depth=0.45, chamfer=0.6)), M['satin'], weight)
k.add('weightBody', along_arm(k.lathe(k.soft([(4.8, -44), (16.2, -44), (16.4, -45), (16.4, -54.4), (15.2, -56), (10.2, -56), (9.6, -57), (9.6, -61.4), (8.8, -62.2), (4.8, -62.2)], 0.5), 96)), M['chrome'], weight, sharp=30)

# ---- Headshell and cartridge; the stylus tip is this group's origin in plan --------------
shell = k.group('headshell', pitch, local(0, 230), (0, 0, -OFFSET))
TIP = 20.72 - Z                                      # touches the grooves when the arm is level
plan = k.fillet([(-5.6, -12), (5.6, -12), (9.2, -6.5), (9.2, 11), (6.6, 19), (6.6, 38), (-6.6, 38), (-6.6, 19), (-9.2, 11), (-9.2, -6.5)], [1.6, 1.6, 2.5, 3, 4, 0.6, 0.6, 4, 3, 2.5])
holes = [(k.rrect(3.0, 13, 1.45, seg=5, cx=sx * 6.35 * 0.93, cy=1.0), None, 0.3) for sx in (-1, 1)]
holes += [(k.circle(2.5, 28, 0, y), None, 0.35) for y in (15.5, 23.0, 30.5)]
k.add('shellPlate', k.plate(plan, -0.6, 2.7, holes, bevel=0.7, floor=True), M['black'], shell, sharp=32, weighted=True)
web = k.fillet([(24, -0.4), (38, -0.4), (38, -6.6), (35.5, -6.6), (31, -4.4), (27, -1.4)], [0.2, 0.2, 0.6, 1.5, 4, 1.5])
gusset = k.slab(web, -5.0, 5.0, 0.5)
bmesh.ops.transform(gusset, matrix=Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), verts=gusset.verts)
k.add('shellWeb', gusset, M['black'], shell, sharp=32, weighted=True)
lift_path = k.smooth_path([(8.2, 3.4, 1.4), (12.5, 2.6, 1.2), (18, 0.6, 1.3), (23, -2.2, 3.0), (26, -4.4, 5.8), (27, -5.4, 8.0)], 6)
k.add('fingerLift', k.sweep(lift_path, lambda t: 1.55 - 0.45 * t, 14), M['black'], shell)
collar = [(0, -37.4), (5.7, -37.4), (5.7, -44.6), (0, -44.6)]
k.add('shellCollar', along_arm(k.lathe(k.soft(collar, 0.5), 56)), M['alu'], shell, (0, 0, -1.0))
k.add('shellNut', along_arm(k.knurl(6.7, -54.6, -44.8, 46, depth=0.55, chamfer=0.7)), M['alu'], shell, (0, 0, -1.0))
k.add('shellNutRing', along_arm(k.lathe(k.soft([(0, -57.4), (5.8, -57.4), (5.8, -54.4), (0, -54.4)], 0.4), 48)), M['chrome'], shell, (0, 0, -1.0))

for sx in (-1, 1):
    head = k.lathe(k.soft([(0, 2.5), (1.95, 2.5), (1.95, 3.9), (1.65, 4.2), (1.0, 4.2), (1.0, 3.2), (0, 3.2)], 0.12, 2), 24)
    k.add(f'cartScrew{sx}', head, M['chrome'], shell, (sx * 6.35 * 0.93, 1.0, 0))


def side_part(name, loop_yz, half, mat, bevel=0.4, x=0.0):
    bm = k.slab(k.fillet(loop_yz, 0.6, 3), -half, half, bevel)
    bmesh.ops.transform(bm, matrix=Matrix(((0, 0, 1, x), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), verts=bm.verts)
    return k.add(name, bm, mat, shell, sharp=32, weighted=True)


side_part('cartCap', [(-7.2, -0.7), (9.0, -0.7), (9.0, -4.8), (-7.8, -4.8)], 8.6, M['satin'])
side_part('cartBody', [(-8.4, -4.6), (9.6, -4.6), (9.6, -13.2), (3.0, -14.8), (-6.4, -15.6), (-10.4, -14.2)], 7.9, M['black'])
for sx in (-1, 1):
    side_part(f'cartInlay{sx}', [(9.3, -7.0), (9.3, -12.9), (3.0, -14.4), (-3.0, -14.9), (2.4, -12.0)], 0.18, M['alu'], 0.1, x=sx * 7.95)
# Nameplate on the slanted front.
front_a, front_b = Vector((-8.45, -5.2)), Vector((-10.35, -13.8))
lean = math.degrees(math.atan2(front_a.x - front_b.x, front_a.y - front_b.y))
name_plate = k.group('namePlate', shell, (0, (front_a.x + front_b.x) / 2 - 0.05, (front_a.y + front_b.y) / 2), (90 - lean, 0, 0))
k.add('plateFace', k.slab(k.rrect(13.4, 7.8, 0.7, seg=3), -0.1, 0.55, 0.15, 2), M['gold'], name_plate, sharp=30, weighted=True)
k.text('plateText', 'HA', 3.2, M['inkDark'], name_plate, (0, 0.6, 0.58), face='bold', spacing=0.95)
k.add('plateIndex', k.slab(k.rrect(0.5, 1.6, 0.1, seg=1, cy=-2.8), 0.55, 0.6, 0), M['inkDark'], name_plate)
# Suspension, cantilever and diamond.
side_part('stylusHolder', [(-3.4, -14.8), (8.6, -13.0), (8.6, -14.8), (5.4, -17.2), (1.6, -17.4), (-3.4, -16.0)], 3.2, M['label'], 0.3)
side_part('stylusJoint', [(1.4, -16.0), (4.6, -16.0), (4.6, -18.4), (1.4, -18.2)], 1.3, M['rubber'], 0.4)
k.add('cantilever', k.sweep([(0, 4.4, -17.2), (0, 0.9, TIP + 1.75), (0, -0.7, TIP + 1.1)], lambda t: 0.56 - 0.16 * t, 14), M['chrome'], shell)
k.add('diamond', k.lathe([(0, TIP), (0.08, TIP + 0.03), (0.34, TIP + 0.7), (0.34, TIP + 1.5), (0, TIP + 1.55)], 12), M['chrome'], shell)

for i, (x, z, mat) in enumerate(((-3.4, -6.4, 'wireWhite'), (3.4, -6.4, 'wireRed'), (-3.4, -11.0, 'wireBlue'), (3.4, -11.0, 'wireGreen'))):
    pin = along_arm(k.lathe(k.soft([(0, -14.4), (0.66, -14.4), (0.66, -9.4), (0, -9.4)], 0.2, 2), 14))
    k.add(f'pin{i}', pin, M['gold'], shell, (x, 0, z))
    k.add(f'clip{i}', k.sweep([(x, 12.4, z), (x, 17.0, z)], 0.95, 12), M['gold'], shell)
    sag = -1.8 if z < -8 else 0.6
    wire = k.smooth_path([(x, 16.6, z), (x * 1.05, 20.5, z + sag * 0.3), (x * 0.95, 25.0, z + 2.8 + sag), (x * 0.6, 29.5, -4.6), (x * 0.35, 34.0, -4.4), (x * 0.3, 38.0, -3.4)], 6)
    k.add(f'wire{i}', k.sweep(wire, 0.62, 10), M[mat], shell)

# ---- Output -----------------------------------------------------------------------
tri = k.triangles()
print('TRIANGLES', sum(tri.values()), sorted(tri.items(), key=lambda t: -t[1])[:12])

if 'export' in args:
    k.export(os.path.join(k.BUILD, 'turntable.glb'))

if 'bake' in args:
    # Contact shading for the plinth's top: the arm moves, so it is left out.
    moving = [o for o in arm.children_recursive if o.type == 'MESH']
    k.occlusion(os.path.join(k.BUILD, 'turntable-ao.png'), (-180, -177, 273, 176), (1024, 798), 46, hidden=moving)

shots = next((a.split(':', 1)[1].split(',') for a in args if a.startswith('shots:')), [])
if shots:
    k.studio((1400, 900), 72)
    k.softbox((-300, 500, 700), (0, 0, 0), (1100, 420), 900)
    k.softbox((700, -100, 420), (120, 0, 0), (300, 900), 260, '#ffe9d2')
    k.softbox((-700, -350, 300), (0, 0, 0), (300, 700), 160, '#dfe8ff')
    k.softbox((100, -900, 900), (60, 0, 0), (1000, 300), 420)
    playing = 'play' in args
    if playing:
        arm.rotation_euler.z = math.radians(-33)
    out = lambda n: os.path.join(k.BUILD, f'tt-{n}.png')  # noqa: E731
    views = {
        'top': ((46, -1, 1500), (46, 0, 0), 85, None),
        'three': ((-260, -760, 560), (52, -10, -10), 52, None),
        'arm': ((420, -190, 230), (180, 30, 26), 58, None),
        'back': ((330, 330, 210), (190, 70, 26), 60, None),
        'shell': ((-90, -270, 75), (135, -115, 34), 85, None),
        'front': ((-330, -420, 190), (-110, -120, 0), 60, None),
    }
    for s in shots:
        eye, target, lens, stop = views[s]
        if s == 'shell':
            k.bpy.context.view_layer.update()
            c = shell.matrix_world.translation / k.S
            eye, target = (c.x - 95, c.y - 62, 58), (c.x + 6, c.y + 8, 32)
        k.shoot(out(s), eye, target, lens, stop)
