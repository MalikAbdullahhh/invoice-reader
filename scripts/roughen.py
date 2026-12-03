"""Makes a 'rough phone photo' copy of every test invoice: steeper angle, a shadow across the page, glare, blur,
small size and heavy JPEG compression, like a quick photo forwarded on a chat app. Same truth file, harder to read.
Writes testset/images/rough/inv-NN.jpg.   python3 scripts/roughen.py
"""
import json, os, random, subprocess, tempfile
from PIL import Image, ImageFilter, ImageDraw, ImageEnhance
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'testset/images/rough'); os.makedirs(OUT, exist_ok=True)

def coeffs(pa, pb):
    A = []
    for (x, y), (X, Y) in zip(pa, pb):
        A.append([X, Y, 1, 0, 0, 0, -x * X, -x * Y]); A.append([0, 0, 0, X, Y, 1, -y * X, -y * Y])
    return np.linalg.solve(np.array(A, float), np.array(pa, float).reshape(8)).tolist()

def rough(png, out, seed):
    r = random.Random(1000 + seed)
    im = Image.open(png).convert('RGB'); w, h = im.size
    pad = 120
    bg = Image.new('RGB', (w + pad * 2, h + pad * 2), r.choice([(96, 74, 55), (52, 55, 60), (150, 140, 125), (30, 32, 36)]))
    bg.paste(im, (pad, pad))
    bg = bg.rotate(r.uniform(-11, 11), resample=Image.BICUBIC, fillcolor=bg.getpixel((3, 3)))
    W, H = bg.size
    a, b = r.uniform(0.04, 0.10) * W, r.uniform(0.0, 0.05) * H
    bg = bg.transform((W, H), Image.PERSPECTIVE, coeffs([(0, 0), (W, 0), (W, H), (0, H)], [(a, b), (W - a * 0.4, 0), (W + a * 0.2, H), (-a * 0.2, H - b)]), Image.BICUBIC)
    arr = np.asarray(bg, np.float32)
    yy, xx = np.mgrid[0:H, 0:W]
    # a soft diagonal shadow (a hand or the phone) across part of the page
    k = r.uniform(-0.8, 0.8); c = r.uniform(0.35, 0.75) * W
    shade = 1 - 0.38 / (1 + np.exp(-(xx - (c + k * (yy - H / 2))) / 40))
    if r.random() < 0.5: shade = shade[:, ::-1]
    # glare spot
    gx, gy = r.uniform(0.2, 0.8) * W, r.uniform(0.15, 0.6) * H
    glare = 70 * np.exp(-(((xx - gx) / (0.16 * W)) ** 2 + ((yy - gy) / (0.10 * H)) ** 2))
    light = np.linspace(r.uniform(0.7, 0.85), 1.0, H)[:, None]
    arr = arr * (shade * light)[..., None] + glare[..., None]
    arr += np.random.default_rng(seed).normal(0, 7, arr.shape)
    bg = Image.fromarray(np.clip(arr, 0, 255).astype('uint8'))
    bg = bg.filter(ImageFilter.GaussianBlur(r.uniform(1.0, 1.6)))
    bg = ImageEnhance.Contrast(bg).enhance(r.uniform(0.75, 0.88))
    bg.thumbnail((r.choice([900, 1000, 1100]),) * 2, Image.LANCZOS)
    bg.save(out, quality=r.choice([38, 45, 52]))

truth = json.load(open(os.path.join(ROOT, 'testset/truth.json')))
with tempfile.TemporaryDirectory() as tmp:
    for i, t in enumerate(truth):
        src = os.path.join(ROOT, 'testset/src', t['id'] + '.html'); png = os.path.join(tmp, t['id'] + '.png')
        w, h = (520, 1100) if t['template'] == 'receipt' else (900, 1150 if t['template'] == 'hand' else 1200)
        subprocess.run(['google-chrome', '--headless=new', '--hide-scrollbars', '--virtual-time-budget=6000', f'--window-size={w},{h}', f'--screenshot={png}', 'file://' + src], capture_output=True)
        rough(png, os.path.join(OUT, t['id'] + '.jpg'), i)
        print(t['id'], end=' ', flush=True)
print()
