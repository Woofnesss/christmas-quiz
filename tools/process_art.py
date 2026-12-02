"""Turns the raw 1280x720 art exports into the web-ready files in public/img.

Usage:  python3 tools/process_art.py <folder with the PNGs> <folder with the Character_Animation subfolders>
Re-run it whenever you re-export art. Characters are cleaned up, shrunk to 360x360 (half size) and packed into one strip per animation.
Needs:  pip install pillow numpy scipy
"""
import sys, os, json, glob
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

SRC = sys.argv[1] if len(sys.argv) > 1 else '.'
CHARS = sys.argv[2] if len(sys.argv) > 2 else os.path.join(SRC, 'Character_Animation')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'img')
os.makedirs(OUT, exist_ok=True)
manifest = {'stage': [1280, 720], 'sprites': {}, 'chars': {}}

# ---- static sprites: crop to the visible area and remember where they sit on the 1280x720 stage
STATIC = {
    'bg2': 'Background_2', 'bg4': 'Background_4', 'bg5': 'Background_5',
    'box': 'Question_Box', 'decor': 'Question_Box_Decor',
    'lights_off': 'Question_Box_lights_off', 'lights_on': 'Question_Box_lights_on',
    'present': 'Present', 'mark_o': 'O', 'mark_x': 'x', 'snowball': 'snowball', 'title': 'title',
}
for key, name in STATIC.items():
    p = os.path.join(SRC, name + '.png')
    if not os.path.exists(p):
        print('missing', p); continue
    im = Image.open(p).convert('RGBA')
    bb = im.getchannel('A').getbbox()
    if not bb:
        print('empty layer, skipped:', name); continue
    im.crop(bb).save(os.path.join(OUT, key + '.png'), optimize=True)
    manifest['sprites'][key] = {'file': key + '.png', 'x': bb[0], 'y': bb[1], 'w': bb[2]-bb[0], 'h': bb[3]-bb[1]}

# the three grey slot dots, cut out one by one
dots = Image.open(os.path.join(SRC, 'grey_dots.png')).convert('RGBA')
lab, n = ndi.label(np.array(dots.getchannel('A')) > 0, structure=np.ones((3, 3)))
objs = sorted(ndi.find_objects(lab), key=lambda s: s[1].start)
for i, (ys, xs) in enumerate(objs[:3]):
    bb = (xs.start, ys.start, xs.stop, ys.stop)
    dots.crop(bb).save(os.path.join(OUT, f'dot{i+1}.png'), optimize=True)
    manifest['sprites'][f'dot{i+1}'] = {'file': f'dot{i+1}.png', 'x': bb[0], 'y': bb[1], 'w': bb[2]-bb[0], 'h': bb[3]-bb[1]}

# buzzer screens are full-frame pictures
for key, name in {'buzzer_off': 'Buzzer_off', 'buzzer_ready': 'Buzzer_ready', 'buzzer_pressed': 'Buzzer_pressed'}.items():
    Image.open(os.path.join(SRC, name + '.png')).convert('RGB').save(os.path.join(OUT, key + '.jpg'), quality=88, optimize=True)
    manifest['sprites'][key] = {'file': key + '.jpg', 'x': 0, 'y': 0, 'w': 1280, 'h': 720}

# ---- characters
FILL_GOOD = np.array([253, 246, 251])      # the idle animation's body white

def clean_background(a):
    """A few frames were exported with a solid off-white background: make it transparent without
    eating the white hat trim or body (only regions connected to the frame edge are removed)."""
    if a[0, 0, 3] < 255:
        return a
    bg = a[0, 0, :3].astype(int)
    near = (np.abs(a[:, :, :3].astype(int) - bg).sum(axis=2) <= 12) & (a[:, :, 3] > 0)
    core = ndi.binary_erosion(near, iterations=4, border_value=1)
    lab, _ = ndi.label(core)
    edge = set(lab[0, :]) | set(lab[-1, :]) | set(lab[:, 0]) | set(lab[:, -1]); edge.discard(0)
    seed = np.isin(lab, list(edge))
    a[ndi.binary_dilation(seed, iterations=6) & near, 3] = 0
    return a

def unify_fill(a):
    """Later frames used a slightly different white: map it onto the idle body white."""
    rgb = a[:, :, :3].astype(int)
    for alt in ([253, 252, 249], [253, 252, 250]):
        m = (np.abs(rgb - np.array(alt)).sum(axis=2) <= 4) & (a[:, :, 3] > 0)
        a[m, :3] = FILL_GOOD
    return a

NAMES = {'Character+idle': 'idle', 'Answer': 'answer', 'Yes': 'yes', 'No': 'no', 'Throw': 'throw', 'Hit': 'hit'}
for folder, name in NAMES.items():
    files = sorted(glob.glob(os.path.join(CHARS, folder, '*.png')))
    strip = Image.new('RGBA', (360 * len(files), 360), (0, 0, 0, 0))     # one horizontal strip per animation
    for i, f in enumerate(files):
        a = np.array(Image.open(f).convert('RGBA'))
        a = unify_fill(clean_background(a))
        strip.paste(Image.fromarray(a).resize((360, 360), Image.LANCZOS), (i * 360, 0))
    strip = strip.quantize(colors=128, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    strip.save(os.path.join(OUT, f'char_{name}.png'), optimize=True)
    manifest['chars'][name] = {'n': len(files), 'file': f'char_{name}.png'}
    print(name, len(files), 'frames')

json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
print('done')
