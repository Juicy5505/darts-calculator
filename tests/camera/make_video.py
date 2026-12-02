"""Synthetic phone-camera video of a dartboard seen at an angle, with darts landing."""
import numpy as np, math, json, sys
VARIANT = sys.argv[1] if len(sys.argv) > 1 else 'a'
from PIL import Image, ImageDraw

W, H, FPS = 640, 480, 10
ORDER = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5]
S, SC, C = 800, 2.0, 400  # flat board image, 2 px per mm

def pt(r, a):  # board mm polar (a = degrees clockwise from top) -> flat px
    return (C + r*SC*math.sin(math.radians(a)), C - r*SC*math.cos(math.radians(a)))

def wedge(d, r, a0, a1, fill):
    d.polygon([(C, C)] + [pt(r, a) for a in np.linspace(a0, a1, 14)], fill=fill)

flat = Image.new('RGB', (S, S), (120, 110, 95))  # wall
d = ImageDraw.Draw(flat)
d.ellipse([C-225*SC, C-225*SC, C+225*SC, C+225*SC], fill=(25, 25, 25))
for i in range(20):
    a0, a1 = i*18 - 9, i*18 + 9
    dark, light = (30, 30, 30), (235, 225, 195)
    red, green = (200, 40, 40), (30, 140, 70)
    wedge(d, 170, a0, a1, red if i % 2 == 0 else green)
    wedge(d, 162, a0, a1, dark if i % 2 == 0 else light)
    wedge(d, 107, a0, a1, red if i % 2 == 0 else green)
    wedge(d, 99, a0, a1, dark if i % 2 == 0 else light)
d.ellipse([C-15.9*SC, C-15.9*SC, C+15.9*SC, C+15.9*SC], fill=(30, 140, 70))
d.ellipse([C-6.35*SC, C-6.35*SC, C+6.35*SC, C+6.35*SC], fill=(200, 40, 40))

def homog(src, dst):
    A = []; b = []
    for (x, y), (u, v) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -x*u, -y*u]); b.append(u)
        A.append([0, 0, 0, x, y, 1, -x*v, -y*v]); b.append(v)
    h = np.linalg.solve(np.array(A, float), np.array(b, float))
    return np.append(h, 1).reshape(3, 3)

def ap(Hm, x, y):
    p = Hm @ np.array([x, y, 1.0]); return p[0]/p[2], p[1]/p[2]

# Camera view: board seen from low-left, tilted (strong perspective)
board_cal = [(0, -170), (170, 0), (0, 170), (-170, 0)]
img_cal = [(338, 62), (535, 236), (318, 430), (128, 250)] if VARIANT == 'a' else [(300, 95), (470, 210), (330, 400), (175, 225)]
H_b2i = homog(board_cal, img_cal)
H_i2b = np.linalg.inv(H_b2i)
# PIL PERSPECTIVE wants output(image px) -> input(flat px): flat = board*SC + C
F = np.array([[SC, 0, C], [0, SC, C], [0, 0, 1.0]]) @ H_i2b
F /= F[2, 2]
coeffs = F.flatten()[:8].tolist()
base = flat.transform((W, H), Image.PERSPECTIVE, coeffs, Image.BILINEAR)

def board_pos(number, r):
    a = ORDER.index(number) * 18
    return (r*math.sin(math.radians(a)), -r*math.cos(math.radians(a)))

def draw_dart(img, bx, by, angle_deg):
    """Realistic proportions at ~1.4 px/mm: thin point, thick barrel, shaft, wide flight."""
    dd = ImageDraw.Draw(img)
    tx, ty = ap(H_b2i, bx, by)
    a = math.radians(angle_deg); ux, uy = math.cos(a), math.sin(a); nx, ny = -uy, ux
    P = lambda t: (tx + t*ux, ty + t*uy)
    dd.line([P(0), P(14)], fill=(185, 185, 190), width=3)        # steel point
    dd.line([P(14), P(44)], fill=(90, 90, 100), width=9)         # tungsten barrel
    dd.line([P(44), P(64)], fill=(20, 20, 20), width=5)          # shaft
    fx, fy = P(64); gx, gy = P(104)
    dd.polygon([(fx, fy), (gx + 22*nx, gy + 22*ny), (gx, gy), (gx - 22*nx, gy - 22*ny)], fill=(40, 90, 220))  # flight

darts = {
    'd1': (board_pos(20, 103), -60, 'T20'),
    'd2': (board_pos(19, 130), -75, '19'),
    'd3': (board_pos(18, 166), -50, 'D18'),
    'd4': ((1.5, 1.0), -65, 'Bull50'),
    'd5': (board_pos(5, 60), -55, '5 (miss)'),
    'd6': (board_pos(17, 103), -70, 'T17'),
    'd7': (board_pos(20, 115), -60, '20'),
}
timeline = []  # list of (frame_start, set_of_darts, occluded)
def seg(n, ds, occ=False): timeline.extend([(set(ds), occ)] * n)
seg(30, [])
seg(25, ['d1']); seg(25, ['d1', 'd2']); seg(25, ['d1', 'd2', 'd3'])
seg(4, ['d1', 'd2', 'd3'], True); seg(16, [], True)   # person walks up, pulls darts
seg(25, [])
seg(25, ['d4']); seg(25, ['d4', 'd5']); seg(25, ['d4', 'd5', 'd6'])
seg(25, [])                                            # darts pulled quickly, nobody blocking
seg(30, ['d7'])
seg(60, ['d7'])

rng = np.random.default_rng(1)
frames = []
for ds, occ in timeline:
    im = base.copy()
    for k in ['d1','d2','d3','d4','d5','d6','d7']:
        if k in ds:
            (bx, by), ang, _ = darts[k]; draw_dart(im, bx, by, ang)
    if occ:
        ImageDraw.Draw(im).rectangle([180, 40, 470, 480], fill=(60, 50, 80))
    if VARIANT == 'b': im = im.rotate(90, expand=True)
    arr = np.asarray(im).astype(np.float32) + rng.normal(0, 2.0, np.asarray(im).shape)
    frames.append(np.clip(arr, 0, 255).astype(np.uint8))

OUT = 'board.y4m' if VARIANT == 'a' else 'board_b.y4m'
if VARIANT == 'b':
    img_cal = [(y, W - 1 - x) for x, y in img_cal]   # rotate(90) maps (x,y) -> (y, W-1-x)
    W, H = H, W
with open(OUT, 'wb') as f:
    f.write(f'YUV4MPEG2 W{W} H{H} F{FPS}:1 Ip A1:1 C420jpeg\n'.encode())
    for a in frames:
        r, g, b = [a[..., i].astype(np.float32) for i in range(3)]
        y = 0.299*r + 0.587*g + 0.114*b
        u = -0.169*r - 0.331*g + 0.5*b + 128
        v = 0.5*r - 0.419*g - 0.081*b + 128
        sub = lambda p: p.reshape(H//2, 2, W//2, 2).mean(axis=(1, 3))
        f.write(b'FRAME\n')
        for plane in (y, sub(u), sub(v)):
            f.write(np.clip(plane, 0, 255).astype(np.uint8).tobytes())

Image.fromarray(frames[110 - 25]).save('frame_3darts_%s.png' % VARIANT)
json.dump([[x/W, y/H] for x, y in img_cal], open('cal_%s.json' % VARIANT, 'w'))
print('frames', len(frames), 'seconds', len(frames)/FPS)
