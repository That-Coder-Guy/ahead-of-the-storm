# python tools/sheet.py out.png a.png b.png ...   → contact sheet, 2 columns
import sys
from PIL import Image
o, *f = sys.argv[1:]
im = [Image.open(x).convert('RGB') for x in f]
w = 900; h = int(im[0].height * w / im[0].width); c = 2 if len(im) > 1 else 1
s = Image.new('RGB', (w * c, h * ((len(im) + c - 1) // c)))
for i, a in enumerate(im): s.paste(a.resize((w, h), Image.LANCZOS), ((i % c) * w, (i // c) * h))
s.save(o)
