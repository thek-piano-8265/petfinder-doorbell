"""Crop the credited photos for the site. Usage: python tools/photos.py <folder with originals>"""
import sys, json, pathlib
from PIL import Image
src = pathlib.Path(sys.argv[1]); out = pathlib.Path(__file__).resolve().parents[1] / "site/photos"
# centre x, centre y, height as fractions of the original; portrait 3:4
C = {"milo":(.45,.5,.98),"kuih":(.47,.55,.9),"atok":(.74,.57,.85),"satay":(.44,.5,.98),"kicap":(.55,.38,.72),"santan":(.38,.5,1),"boba":(.47,.5,1),"kapas":(.5,.6,.8),"oyen":(.3,.62,.76),"tompok":(.48,.52,.96),"kopi":(.4,.6,.75),"belang":(.45,.5,.98)}
for n, (cx, cy, h) in C.items():
    im = Image.open(src / f"{n}.jpg"); W, H = im.size; hh = H * h; ww = min(W, hh * .75); hh = ww / .75
    x = min(max(cx * W - ww / 2, 0), W - ww); y = min(max(cy * H - hh / 2, 0), H - hh)
    im.crop((int(x), int(y), int(x + ww), int(y + hh))).resize((720, 960), Image.LANCZOS).save(out / f"{n}.webp", quality=82, method=6)
(out / "credits.json").write_text((src / "credits.json").read_text(encoding="utf8"), encoding="utf8")
