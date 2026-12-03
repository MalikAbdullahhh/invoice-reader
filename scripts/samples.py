"""Copies the test invoices into public/samples (full size, rough versions, and thumbnails) for the demo page."""
import json, os, shutil
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
for d in ('public/samples/rough', 'public/samples/thumbs'): os.makedirs(P(d), exist_ok=True)
for t in json.load(open(P('testset/truth.json'))):
    src = P('testset/images', t['image'])
    im = Image.open(src).convert('RGB')
    if t['image'].endswith('.png'):  # keep the clean PNGs small: they compress well as high-quality JPEG
        im.save(P('public/samples', t['id'] + '.jpg'), quality=90)
    else:
        shutil.copy(src, P('public/samples', t['image']))
    shutil.copy(P('testset/images/rough', t['id'] + '.jpg'), P('public/samples/rough', t['id'] + '.jpg'))
    th = im.copy(); th.thumbnail((220, 800)); th.save(P('public/samples/thumbs', t['id'] + '.jpg'), quality=80)
print('ok')
