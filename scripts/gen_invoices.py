"""Generates the 25 synthetic test invoices: HTML -> PNG (headless Chrome) -> some get a 'phone photo' treatment.
Writes testset/images/inv-NN.png and testset/truth.json (what is PRINTED on each page, plus the planted mistake if any).
Every company, person and number is made up. Each page says so in its footer.

  python3 scripts/gen_invoices.py
"""
import json, os, random, subprocess, math
from datetime import date, timedelta
from PIL import Image, ImageFilter, ImageDraw, ImageEnhance
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC, IMG = os.path.join(ROOT, 'testset/src'), os.path.join(ROOT, 'testset/images')
os.makedirs(SRC, exist_ok=True); os.makedirs(IMG, exist_ok=True)
R = random.Random(16)
FOOT = 'SAMPLE INVOICE · synthetic test data · not a real business'

def money(x, cur, style='en'):
    s = f'{x:,.2f}'
    if style == 'eu': s = s.replace(',', '§').replace('.', ',').replace('§', '.')
    return s

def fmt_date(d, f):
    return {'iso': d.isoformat(), 'dmy': d.strftime('%d/%m/%Y'), 'long': d.strftime('%d %b %Y'), 'us': d.strftime('%b %-d, %Y'), 'dots': d.strftime('%d.%m.%Y')}[f]

# vendor, currency, tax label, rate, template, number style, date format, item catalogue
VENDORS = [
    ('Lantern Street Print House', 'PKR', 'Sales Tax', 18, 'modern', 'en', 'dmy', [('Business cards, 500 pcs', 4200), ('A4 flyers, full colour', 38), ('Roll-up banner 2x6 ft', 6500), ('Letterhead, 1000 sheets', 9800), ('Design revision', 2500)]),
    ('Halcyon Cloud Hosting', 'USD', None, 0, 'minimal', 'en', 'us', [('VPS 4 vCPU / 8 GB, monthly', 48), ('Managed backups', 12), ('Extra IPv4 address', 4.5), ('Support hours', 65), ('SSL certificate (1 yr)', 79)]),
    ('Sandgrain Interiors LLC', 'AED', 'VAT', 5, 'classic', 'en', 'long', [('Site measurement visit', 350), ('Linen curtains, per panel', 420), ('Wall shelf install', 275), ('Paint, per litre', 38), ('Labour, per hour', 120)]),
    ('Oasis Peak Logistics', 'SAR', 'VAT', 15, 'modern', 'en', 'iso', [('Riyadh to Jeddah freight, pallet', 640), ('Warehouse storage, per day', 85), ('Loading and unloading', 150), ('Packing materials', 47.5), ('Insurance cover', 210)]),
    ('Thistle & Pine Design', 'GBP', 'VAT', 20, 'minimal', 'en', 'long', [('Logo concepts', 450), ('Brand guideline document', 900), ('Social media templates', 35), ('Photo retouching, per image', 18), ('Project management', 55)]),
    ('Feldmark Studio GmbH', 'EUR', 'MwSt.', 19, 'classic', 'eu', 'dots', [('Fotoshooting, halber Tag', 680), ('Bildbearbeitung pro Bild', 14.5), ('Anfahrt', 45), ('Studiomiete pro Stunde', 75), ('Nutzungsrechte Web', 300)]),
    ('Chai Corner Cafe', 'PKR', 'GST', 16, 'receipt', 'en', 'dmy', [('Doodh patti', 120), ('Chicken sandwich', 450), ('Samosa (2)', 160), ('Fresh lime', 180), ('Club sandwich', 690), ('Mineral water', 90)]),
    ('Rangrez Tailoring', 'PKR', None, 0, 'hand', 'en', 'dmy', [('Shalwar kameez stitching', 2200), ('Waistcoat stitching', 3500), ('Alteration', 600), ('Piping and buttons', 450)]),
    ('Quickfix AC Services', 'PKR', None, 0, 'hand', 'en', 'dmy', [('AC general service', 3500), ('Gas refill R410', 6500), ('Capacitor replacement', 1800), ('Visit charges', 1000)]),
]

def make(i, vendor, planted):
    name, cur, taxl, rate, tpl, nstyle, dfmt, cat = vendor
    n = R.randint(1, 4) if tpl == 'hand' else R.randint(2, 6)
    items = R.sample(cat, min(n, len(cat)))
    lines = []
    for d, p in items:
        q = R.choice([1, 1, 2, 3, 4, 5, 10, 12, 25]) if p < 100 else R.choice([1, 1, 1, 2, 3])
        lines.append({'description': d, 'qty': q, 'unit_price': float(p), 'amount': round(q * p, 2)})
    sub = round(sum(l['amount'] for l in lines), 2)
    disc = round(sub * 0.05, 2) if R.random() < 0.2 and tpl not in ('hand', 'receipt') else 0.0
    tax = round((sub - disc) * rate / 100, 2) if rate else 0.0
    ship = float(R.choice([0, 0, 0, 250, 15])) if tpl in ('modern',) and cur in ('PKR', 'USD') else 0.0
    total = round(sub - disc + tax + ship, 2)
    issue = date(2026, R.randint(9, 11), R.randint(1, 28))
    due = issue + timedelta(days=R.choice([7, 14, 15, 30])) if tpl != 'receipt' else None
    inv_no = {'receipt': f'R-{R.randint(10000, 99999)}', 'hand': f'{R.randint(100, 999)}'}.get(tpl, f'INV-{issue.year}-{R.randint(100, 999):04d}')
    t = {'id': f'inv-{i:02d}', 'vendor': name, 'invoice_number': inv_no, 'issue_date': issue.isoformat(), 'due_date': due.isoformat() if due else None,
         'currency': cur, 'lines': lines, 'subtotal': sub, 'discount': disc, 'tax_rate': rate or None, 'tax': tax, 'shipping': ship, 'total': total,
         'template': tpl, 'photo': False, 'planted': None}
    # plant one mistake in what is printed. The truth file records the printed (wrong) value, because that's what a reader should extract.
    if planted == 'line_math':
        l = lines[R.randrange(len(lines))]; l['amount'] = round(l['amount'] + R.choice([100, 10, 50, 1000]) * (1 if cur == 'PKR' else 0.1 if l['amount'] < 100 else 1), 2)
        t['subtotal'] = round(sum(x['amount'] for x in lines), 2); sub = t['subtotal']
        t['tax'] = round((sub - disc) * rate / 100, 2) if rate else 0.0; t['total'] = round(sub - disc + t['tax'] + ship, 2)
        t['planted'] = {'kind': 'line_math', 'detail': f"{l['description']}: {l['qty']} x {l['unit_price']} printed as {l['amount']}"}
    elif planted == 'subtotal':
        t['subtotal'] = round(sub + R.choice([200, 500, 90, 1000]) * (1 if cur == 'PKR' else 0.1), 2)
        t['tax'] = round((t['subtotal'] - disc) * rate / 100, 2) if rate else 0.0; t['total'] = round(t['subtotal'] - disc + t['tax'] + ship, 2)
        t['planted'] = {'kind': 'subtotal', 'detail': f"lines add up to {sub}, subtotal printed as {t['subtotal']}"}
    elif planted == 'total':
        t['total'] = round(total + R.choice([100, 1000, 10, 0.9 * 100]) * (1 if cur == 'PKR' else 0.1), 2)
        t['planted'] = {'kind': 'total', 'detail': f"subtotal - discount + tax + shipping = {total}, total printed as {t['total']}"}
    elif planted == 'tax':
        t['tax'] = round(t['tax'] * 1.1 + 1, 2); t['total'] = round(sub - disc + t['tax'] + ship, 2)
        t['planted'] = {'kind': 'tax', 'detail': f"{rate}% of {round(sub - disc, 2)} is {tax}, tax printed as {t['tax']}"}
    elif planted == 'due_before_issue':
        d2 = issue - timedelta(days=R.choice([5, 12, 20])); t['due_date'] = d2.isoformat()
        t['planted'] = {'kind': 'due_before_issue', 'detail': f'due {d2} is before issue {issue}'}
    elif planted == 'missing_number':
        t['invoice_number'] = None
        t['planted'] = {'kind': 'missing_number', 'detail': 'no invoice number printed'}
    return t, nstyle, dfmt, taxl

def html(t, nstyle, dfmt, taxl):
    m = lambda x: money(x, t['currency'], nstyle)
    d = lambda s: fmt_date(date.fromisoformat(s), dfmt) if s else ''
    cur, tpl = t['currency'], t['template']
    rows = ''.join(f"<tr><td>{l['description']}</td><td class=n>{l['qty']}</td><td class=n>{m(l['unit_price'])}</td><td class=n>{m(l['amount'])}</td></tr>" for l in t['lines'])
    tot = [('Subtotal', t['subtotal'])] if t['subtotal'] is not None else []
    if t['discount']: tot.append(('Discount (5%)', -t['discount']))
    if t['tax_rate']: tot.append((f"{taxl} {t['tax_rate']}%", t['tax']))
    if t['shipping']: tot.append(('Delivery', t['shipping']))
    totrows = ''.join(f"<tr><td>{k}</td><td class=n>{m(v)}</td></tr>" for k, v in tot)
    num = t['invoice_number']
    fonts = '<link href="https://fonts.googleapis.com/css2?family=Caveat:wght@500;700&family=Inter:wght@400;600;800&family=IBM+Plex+Mono:wght@400;600&family=Libre+Baskerville:wght@400;700&display=swap" rel="stylesheet">'
    base = 'body{margin:0;background:#fff;color:#1d1d1f}.n{text-align:right;white-space:nowrap}table{border-collapse:collapse;width:100%}.foot{position:absolute;bottom:18px;left:0;right:0;text-align:center;font:11px Inter,sans-serif;color:#999;letter-spacing:.06em}'
    if tpl == 'modern':
        accent = R.choice(['#2B59C3', '#0F766E', '#B4420E', '#6D28D9'])
        return f'''<!doctype html><meta charset=utf-8>{fonts}<style>{base}body{{font:15px Inter,sans-serif;width:900px;height:1200px;position:relative}}
.top{{background:{accent};color:#fff;padding:44px 56px;display:flex;justify-content:space-between;align-items:flex-end}}.top h1{{margin:0;font-size:44px;font-weight:800;letter-spacing:-.02em}}.top b{{font-size:20px}}
.meta{{display:flex;justify-content:space-between;padding:32px 56px}}.meta div p{{margin:3px 0}}.lab{{color:#777;font-size:12px;text-transform:uppercase;letter-spacing:.08em}}
table{{margin:0 56px;width:calc(100% - 112px)}}th{{text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#777;border-bottom:2px solid {accent};padding:10px 6px}}th.n{{text-align:right}}td{{padding:12px 6px;border-bottom:1px solid #eee}}
.tot{{width:340px;margin:24px 56px 0 auto}}.tot td{{border:0;padding:6px}}.grand{{margin:8px 56px 0 auto;width:340px;display:flex;justify-content:space-between;background:#f4f5f7;padding:14px 12px;font-weight:800;font-size:20px}}</style>
<div class=top><div><h1>INVOICE</h1>{f"<div>No. {num}</div>" if num else ""}</div><div style="text-align:right"><b>{t['vendor']}</b><div>accounts@example.com</div></div></div>
<div class=meta><div><div class=lab>Bill to</div><p><b>Demo Retail (Pvt) Ltd</b></p><p>12 Sample Road</p></div><div style="text-align:right"><div class=lab>Issue date</div><p>{d(t['issue_date'])}</p><div class=lab style="margin-top:10px">Due date</div><p>{d(t['due_date'])}</p></div></div>
<table><tr><th>Description</th><th class=n>Qty</th><th class=n>Unit price</th><th class=n>Amount</th></tr>{rows}</table>
<table class=tot>{totrows}</table><div class=grand><span>Total due ({cur})</span><span>{m(t['total'])}</span></div><div class=foot>{FOOT}</div>'''
    if tpl == 'minimal':
        return f'''<!doctype html><meta charset=utf-8>{fonts}<style>{base}body{{font:15px Inter,sans-serif;width:900px;height:1200px;position:relative;padding:70px 80px;box-sizing:border-box}}
h1{{font-weight:600;font-size:22px;margin:0 0 60px}}.grid{{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px;margin-bottom:50px}}.grid span{{display:block;color:#888;font-size:12px;margin-bottom:4px}}
td,th{{padding:10px 0;border-bottom:1px solid #e5e5e5}}th{{font-weight:600;text-align:left;color:#888;font-size:12px}}th.n{{text-align:right}}.tot{{width:320px;margin:30px 0 0 auto}}.tot td{{border:0;padding:5px 0}}
.big{{margin-top:50px;font-size:46px;font-weight:600;letter-spacing:-.02em}}.big small{{display:block;font-size:13px;color:#888;font-weight:400;letter-spacing:0}}</style>
<h1>{t['vendor']}</h1><div class=grid><div><span>Invoice</span>{num or ''}</div><div><span>Issued</span>{d(t['issue_date'])}</div><div><span>Due</span>{d(t['due_date'])}</div><div><span>Billed to</span>Sample Customer Co.</div></div>
<table><tr><th>Item</th><th class=n>Qty</th><th class=n>Rate</th><th class=n>Amount</th></tr>{rows}</table><table class=tot>{totrows}</table>
<div class=big><small>Amount due</small>{cur} {m(t['total'])}</div><div class=foot>{FOOT}</div>'''
    if tpl == 'classic':
        return f'''<!doctype html><meta charset=utf-8>{fonts}<style>{base}body{{font:15px 'Libre Baskerville',serif;width:900px;height:1200px;position:relative;padding:60px 70px;box-sizing:border-box}}
.hd{{display:flex;justify-content:space-between;border-bottom:3px double #333;padding-bottom:20px}}.hd h1{{margin:0;font-size:28px}}.hd .r{{text-align:right}}.box{{border:1px solid #333;margin-top:28px}}
th,td{{border:1px solid #333;padding:9px 10px}}th{{background:#eee;font-size:13px}}.tot{{width:360px;margin:-1px 0 0 auto}}.tot td:first-child{{text-align:right}}.grand td{{font-weight:700;font-size:18px;background:#eee}}</style>
<div class=hd><div><h1>{t['vendor']}</h1><div>Tax invoice</div></div><div class=r>{f"<div>Invoice no: <b>{num}</b></div>" if num else ""}<div>Date: {d(t['issue_date'])}</div><div>Payment due: {d(t['due_date'])}</div></div></div>
<p style="margin-top:24px">Customer: Sample Customer Co.<br>Ref: test order</p>
<table class=box><tr><th style="text-align:left">Description</th><th>Qty</th><th>Unit price ({cur})</th><th>Amount ({cur})</th></tr>{rows}</table>
<table class=tot>{totrows}<tr class=grand><td>Total ({cur})</td><td class=n>{m(t['total'])}</td></tr></table><div class=foot>{FOOT}</div>'''
    if tpl == 'receipt':
        rrows = ''.join(f"<div class=ln><span>{l['qty']} x {l['description']}</span><span>{m(l['amount'])}</span></div><div class=sm>@ {m(l['unit_price'])}</div>" for l in t['lines'])
        rtot = ''.join(f"<div class=ln><span>{k}</span><span>{m(v)}</span></div>" for k, v in tot)
        return f'''<!doctype html><meta charset=utf-8>{fonts}<style>{base}body{{background:#fff;width:520px;height:1100px;position:relative;font:17px 'IBM Plex Mono',monospace}}.p{{padding:40px 44px}}h1{{text-align:center;font-size:24px;margin:0}}.c{{text-align:center}}
.ln{{display:flex;justify-content:space-between;gap:10px}}.sm{{font-size:14px;color:#555;margin-bottom:6px}}hr{{border:0;border-top:2px dashed #333;margin:14px 0}}.T{{font-size:22px;font-weight:600}}.foot{{font-size:10px}}</style>
<div class=p><h1>{t['vendor'].upper()}</h1><div class=c>Shop 4, Sample Market<br>Tel 000-0000000</div><hr><div>{f"Receipt: {num}" if num else ""}</div><div>Date: {d(t['issue_date'])}  19:42</div><hr>{rrows}<hr>{rtot}<hr>
<div class="ln T"><span>TOTAL {cur}</span><span>{m(t['total'])}</span></div><hr><div class=c>Thank you! Come again</div></div><div class=foot>{FOOT}</div>'''
    if tpl == 'hand':
        hrows = ''.join(f"<tr><td class=h>{l['description']}</td><td class='h n'>{l['qty']}</td><td class='h n'>{m(l['unit_price'])}</td><td class='h n'>{m(l['amount'])}</td></tr>" for l in t['lines'])
        hrows += '<tr><td>&nbsp;</td><td></td><td></td><td></td></tr>' * (6 - len(t['lines']))
        return f'''<!doctype html><meta charset=utf-8>{fonts}<style>{base}body{{width:900px;height:1150px;position:relative;background:#FFFDF4;font:15px Inter,sans-serif;padding:50px 60px;box-sizing:border-box}}
h1{{margin:0;text-align:center;font-size:34px;letter-spacing:.04em;color:#7A1F1F}}.c{{text-align:center;color:#7A1F1F}}.h{{font-family:Caveat,cursive;font-size:30px;color:#1B3A8C}}
.f{{display:flex;justify-content:space-between;margin:26px 0 14px}}.f span{{color:#7A1F1F}}th,td{{border:1.5px solid #7A1F1F;padding:4px 10px;height:46px}}th{{color:#7A1F1F;height:auto;padding:8px}}
.tot{{width:420px;margin:-1.5px 0 0 auto}}.stamp{{position:absolute;left:90px;bottom:120px;border:4px solid #B3261E;color:#B3261E;border-radius:50%;width:150px;height:150px;display:grid;place-items:center;transform:rotate(-14deg);font:700 22px Inter;opacity:.75;text-align:center}}</style>
<h1>{t['vendor'].upper()}</h1><div class=c>Sample Bazaar, Lahore · 0300-0000000</div>
<div class=f><div><span>Bill No. </span><span class=h>{num or ''}</span></div><div><span>Date </span><span class=h>{d(t['issue_date'])}</span></div></div>
<div class=f style="margin-top:0"><div><span>Name </span><span class=h>Sample Customer</span></div><div><span>Due </span><span class=h>{d(t['due_date'])}</span></div></div>
<table><tr><th>Particulars</th><th>Qty</th><th>Rate</th><th>Amount</th></tr>{hrows}</table>
<table class=tot><tr><td style="color:#7A1F1F">Total {cur}</td><td class='h n'>{m(t['total'])}</td></tr></table><div class=stamp>PAID<br>THANKS</div><div class=foot>{FOOT}</div>'''

def photo(path, seed):
    rnd = random.Random(seed)
    im = Image.open(path).convert('RGB'); w, h = im.size
    pad = 160
    bg = Image.new('RGB', (w + pad * 2, h + pad * 2), rnd.choice([(118, 92, 66), (60, 64, 70), (180, 170, 150)]))
    noise = (np.random.default_rng(seed).normal(0, 9, (bg.size[1], bg.size[0], 1)).repeat(3, 2))
    bg = Image.fromarray(np.clip(np.asarray(bg, dtype=np.float32) + noise, 0, 255).astype('uint8'))
    shadow = Image.new('L', bg.size, 0); ImageDraw.Draw(shadow).rectangle([pad + 14, pad + 18, pad + w + 14, pad + h + 18], fill=120)
    bg.paste((20, 20, 20), mask=shadow.filter(ImageFilter.GaussianBlur(18)))
    bg.paste(im, (pad, pad))
    bg = bg.rotate(rnd.uniform(-6, 6), resample=Image.BICUBIC, expand=False, fillcolor=bg.getpixel((5, 5)))
    # perspective: pull one top corner in
    W, H = bg.size; dx = rnd.uniform(0.02, 0.06) * W
    coeffs = find_coeffs([(0, 0), (W, 0), (W, H), (0, H)], [(dx, rnd.uniform(0, 30)), (W - dx * 0.3, 0), (W, H), (0, H)])
    bg = bg.transform((W, H), Image.PERSPECTIVE, coeffs, Image.BICUBIC)
    # uneven light
    g = np.linspace(rnd.uniform(0.72, 0.85), 1.05, W)[None, :, None] * np.linspace(1.0, rnd.uniform(0.8, 0.95), H)[:, None, None]
    bg = Image.fromarray(np.clip(np.asarray(bg, dtype=np.float32) * g, 0, 255).astype('uint8'))
    bg = bg.filter(ImageFilter.GaussianBlur(rnd.uniform(0.4, 1.0)))
    bg = ImageEnhance.Contrast(bg).enhance(rnd.uniform(0.85, 0.95))
    bg.thumbnail((1400, 1400))
    bg.save(path.replace('.png', '.jpg'), quality=rnd.choice([62, 70, 78]))
    os.remove(path)

def find_coeffs(pa, pb):
    A = []
    for (x, y), (X, Y) in zip(pa, pb):
        A.append([X, Y, 1, 0, 0, 0, -x * X, -x * Y]); A.append([0, 0, 0, X, Y, 1, -y * X, -y * Y])
    A = np.array(A, dtype=float); B = np.array(pa, dtype=float).reshape(8)
    return np.linalg.solve(A, B).tolist()

# 25 invoices: 15 clean, 10 with one planted mistake. 8 get the phone-photo treatment.
PLANT = ['line_math', 'line_math', 'subtotal', 'subtotal', 'total', 'total', 'tax', 'due_before_issue', 'missing_number', 'tax']
plan = [None] * 15 + PLANT
R.shuffle(plan)
vend_order = [VENDORS[i % len(VENDORS)] for i in range(25)]
R.shuffle(vend_order)
photos = set(R.sample(range(1, 26), 8))
truth = []
for i in range(1, 26):
    v = vend_order[i - 1]; p = plan[i - 1]
    # these mistakes need the field to exist on that template
    if p == 'tax' and not v[3]: v = VENDORS[2]
    if p == 'due_before_issue' and v[4] == 'receipt': v = VENDORS[0]
    if p == 'subtotal' and v[4] == 'hand': v = VENDORS[4]
    t, ns, df, tl = make(i, v, p)
    if t['template'] == 'hand':  # the handwritten bills print only lines and a total
        t['subtotal'] = None if p != 'subtotal' else t['subtotal']
    src = os.path.join(SRC, f"{t['id']}.html"); open(src, 'w').write(html(t, ns, df, tl))
    out = os.path.join(IMG, f"{t['id']}.png")
    w, h = (520, 1100) if t['template'] == 'receipt' else (900, 1150 if t['template'] == 'hand' else 1200)
    subprocess.run(['google-chrome', '--headless=new', '--hide-scrollbars', '--virtual-time-budget=6000', f'--window-size={w},{h}', f'--screenshot={out}', 'file://' + src], capture_output=True)
    if i in photos:
        photo(out, i); t['photo'] = True; t['image'] = f"{t['id']}.jpg"
    else:
        t['image'] = f"{t['id']}.png"
    truth.append(t)
    print(t['id'], t['template'], t['currency'], 'photo' if t['photo'] else '     ', t['planted']['kind'] if t['planted'] else 'clean')
json.dump(truth, open(os.path.join(ROOT, 'testset/truth.json'), 'w'), indent=1)
