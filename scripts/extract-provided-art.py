#!/usr/bin/env python3
"""Replay the explicit extraction of the four supplied sheets. Never paints RGB.

Run from any directory: python scripts/extract-provided-art.py
Only masks change alpha. The JSON recipe contains every original crop and pivot.
"""
from collections import deque
import importlib.util
import json
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets'
NAMES = ['01_passenger_characters.png', '02_passenger_motions.png', '03_train_objects.png', '04_object_animations.png']
IMAGES = [Image.open(ASSETS / 'source' / name).convert('RGBA') for name in NAMES]
MASKS = [Image.new('L', image.size) for image in IMAGES]
EXTRA_MASKS = {}
recipe = {'version': 1, 'scale': 1, 'atlasWidth': 2048, 'sources': [], 'animations': []}
for i, name in enumerate(NAMES):
    recipe['sources'].extend([{'id': f'sheet{i+1}', 'file': f'source/{name}'}, {'id': f'mask{i+1}', 'file': f'masks/sheet{i+1}.png'}])


def silhouette(sheet, box, seated=False):
    """Border-connected background removal, confined to an explicit sprite cell.

    Sheet 1 has near-zero source alpha. Other sheets have painted backgrounds;
    dark subject outlines stop the flood, retaining enclosed dark suit/hair RGB.
    """
    x, y, w, h = box
    crop = IMAGES[sheet-1].crop((x, y, x+w, y+h))
    pixels = crop.load()
    mask = Image.new('L', (w, h), 255)
    out = mask.load()
    if sheet == 1:
        for yy in range(h):
            for xx in range(w):
                if pixels[xx, yy][3] < 110:
                    out[xx, yy] = 0
    else:
        border = [pixels[xx, 0] for xx in range(w)] + [pixels[xx, h-1] for xx in range(w)]
        bg = tuple(sorted(p[c] for p in border)[len(border)//2] for c in range(3))
        queue = deque()
        visited = set()
        def visit(xx, yy):
            if (xx, yy) in visited:
                return
            visited.add((xx, yy))
            p = pixels[xx, yy]
            background = max(abs(p[c]-bg[c]) for c in range(3)) < (50 if sheet == 3 else 21)
            if sheet == 3:
                background = min(p[:3]) > 158 and max(p[:3])-min(p[:3]) < 48
            if background or p[3] < 100:
                queue.append((xx, yy))
        for xx in range(w):
            visit(xx, 0); visit(xx, h-1)
        for yy in range(h):
            visit(0, yy); visit(w-1, yy)
        while queue:
            xx, yy = queue.popleft(); out[xx, yy] = 0
            for nx, ny in [(xx-1, yy), (xx+1, yy), (xx, yy-1), (xx, yy+1)]:
                if 0 <= nx < w and 0 <= ny < h:
                    visit(nx, ny)
    if sheet == 2:
        # The painted blue panel and white rules are not subject pixels.
        # Charcoal outlines delimit each scanline; retain original RGB inside.
        for yy in range(h):
            outline = [xx for xx in range(w) if max(pixels[xx, yy][:3]) < 76 and pixels[xx, yy][2]-pixels[xx, yy][0] < 16]
            for xx in range(w):
                out[xx, yy] = 255 if outline and min(outline) <= xx <= max(outline) else 0
    if seated:
        # Explicit chair-material alpha mask: the businessman wears charcoal,
        # chair pixels are blue. The body is retained, furniture drawn separately.
        for yy in range(h):
            for xx in range(w):
                r, g, b, a = pixels[xx, yy]
                if yy > 17 and b-r > 30 and b-g > 13:
                    out[xx, yy] = 0
    if sheet == 2:
        remaining={(xx,yy) for yy in range(h) for xx in range(w) if out[xx,yy]}
        while remaining:
            seed=remaining.pop(); component=[seed]; pending=[seed]
            while pending:
                xx,yy=pending.pop()
                for point in [(xx-1,yy),(xx+1,yy),(xx,yy-1),(xx,yy+1)]:
                    if point in remaining:
                        remaining.remove(point); component.append(point); pending.append(point)
            component_height=max(p[1] for p in component)-min(p[1] for p in component)+1
            if len(component)<5 or component_height<3:
                for xx,yy in component: out[xx,yy]=0
    if sheet==2 and seated and (660<=y<752 or y>=889):
        for yy in range(34,h):
            for xx in range(w): out[xx,yy]=0
    MASKS[sheet-1].paste(mask, (x, y))
    return mask


def clip(key, kind, direction, motion, boxes, sheet=1, variant=None, posture='standing', layer='body', scale=.65, seat=False, maskid=None, anchors=None, loop=True):
    frames = []
    for n, box in enumerate(boxes):
        silhouette(sheet, box, posture == 'seated')
        w, h = box[2:]
        # The rear chair's dark blue top survives the generic color mask.
        # Its measured first occluding scanline is y30 in these raw cells.
        # Only visible torso pixels above it are body; no hidden legs exist.
        rear_occluded = sheet == 2 and direction in ('west', 'south') and posture == 'seated' and (
            motion in ('seated-idle', 'sleep') or motion == 'sit' and n > 0 or motion == 'rise' and n < 3)
        if rear_occluded:
            ImageDraw.Draw(MASKS[1]).rectangle((box[0],box[1]+30,box[0]+w-1,box[1]+h-1),fill=0)
        frames.append({'id': f'{key}-{n}', 'source': f'sheet{sheet}', 'sourceRect': box, 'anchor': anchors[n] if anchors else [w//2, h-2], 'duration': 140,
                       'mask': {'source': maskid or f'mask{sheet}', 'sourceRect': box, 'channel': 'luminance'}})
    for n, frame in enumerate(frames):
        if sheet == 2 and direction in ('west', 'south') and posture == 'seated' and (motion in ('seated-idle', 'sleep') or motion == 'sit' and n > 0 or motion == 'rise' and n < 3):
            frame['seatContact'] = [19,30]
    animation = {'id': key, 'kind': kind, 'direction': direction, 'motion': motion, 'layer': layer, 'loop': loop, 'renderScale': scale,
                 'subjects': 1 if layer == 'body' else 0, 'includesSeat': seat, 'includesLuggage': False, 'frames': frames}
    if variant is not None: animation['variant'] = str(variant)
    if layer == 'body': animation['posture'] = posture
    recipe['animations'].append(animation)


# Twenty labeled source appearances, including the mother on her own. Celling
# excludes the adjacent child; no pair is ever registered as one passenger.
centres = [41, 198, 350, 501, 654, 802, 956, 1106, 1258, 1410]
mapping = {'働人': [0, 1, 11, 19], '若人': [2, 3, 18, 9], '老人': [4, 5, 14, 15], '休人': [6, 10, 13, 16], '客人': [7, 8, 17, 12]}
for kind, types in mapping.items():
    for variant, appearance in enumerate(types):
        col, row = appearance % 10, appearance // 10
        for direction, dx, dy in [('north', 0, 0), ('east', 88, 0), ('west', 0, 80), ('south', 88, 80)]:
            # Mother has one adult at either side of the separately visible child.
            box = [centres[col]+dx-17, 127+row*210+dy, 35, 73]
            clip(f'person-{appearance}-{kind}-{variant}-{direction}', kind, direction, 'idle', [box], variant=variant)
            # Audit actual source cells, including straps in front views of the
            # same integrated backpack. No unmatched bagless identity is used.
            baked_back = appearance in [7,9,18]
            baked_hand = appearance in [0,1,6,8,16,17] or appearance == 10 and direction == 'north'
            recipe['animations'][-1]['includesLuggage'] = baked_back or baked_hand
            if baked_back or baked_hand:
                recipe['animations'][-1]['luggageMode'] = 'back' if baked_back else 'hand'

# Actual 4-direction businessman motion cells. No invented motion for other
# appearances. In the supplied sheet several advertised 6F clips contain 4 cells.
groups = [
    ('idle', [275, 333, 391, 449], [144, 188, 232, 276], False),
    ('walk', [601, 659, 716, 774], [144, 188, 232, 276], False),
    ('turn', [927, 989, 1051, 1113], [144, 188, 232, 276], False),
    ('board', [1256, 1313, 1371, 1428, 1485], [144, 188, 232, 276], False),
    ('alight', [274, 329, 383, 437, 492], [364, 408, 452, 496], False),
    ('sway', [629, 688, 746, 804], [364, 408, 452, 496], False),
    ('hold', [946, 1010, 1074, 1138], [364, 408, 452, 496], False),
    ('phone', [1285, 1350, 1415, 1480], [364, 408, 452, 496], False),
    ('read', [269, 331, 393, 455], [576, 620, 664, 708], False),
    ('sit', [579, 642, 705, 768], [576, 620, 664, 708], True),
    ('seated-idle', [911, 974, 1037, 1100], [576, 620, 664, 708], True),
    ('sleep', [1238, 1299, 1361, 1422, 1483], [576, 620, 664, 708], True),
    ('rise', [263, 317, 370, 423], [800, 845, 889, 933], True),
    ('stumble', [523, 577, 631, 685], [800, 845, 889, 933], False),
    ('surprise', [794, 845, 896, 947], [800, 845, 889, 933], False),
    ('confused', [1055, 1106, 1157, 1208], [800, 845, 889, 933], False),
    ('avoid', [1327, 1382, 1437, 1492], [800, 845, 889, 933], False),
]
for motion, xs, ys, seated in groups:
    for direction, y in zip(['east', 'north', 'west', 'south'], ys):
        # Business idle has a larger supplied static pose already; use actual
        # animated idle as its clip, replacing that single-frame registration.
        if motion == 'idle':
            recipe['animations'] = [a for a in recipe['animations'] if not (a['kind']=='働人' and a.get('variant')=='0' and a['direction']==direction and a['motion']=='idle')]
        boxes = [[x-19, y, 38, 40] for x in xs]
        clip(f'business-{motion}-{direction}', '働人', direction, motion, boxes, sheet=2, variant=0,
             posture='seated' if seated else 'standing', scale=.84 if seated else 1.0, loop=motion not in ['sit','rise','board','alight','turn'])

# Equipment is cut from the supplied object sheet. All pivots are measured in
# the source crop, with scale applied by the renderer (RGB is never resampled).
equipment = [
    ('floor', [1201, 569, 118, 72], .5), ('window', [1158, 326, 86, 119], .65),
    ('wall', [1438, 323, 85, 134], .55), ('door', [663, 319, 84, 144], .5),
    ('pole', [266, 322, 21, 132], .55), ('strap', [534, 332, 31, 69], .35),
    ('partition', [16, 332, 70, 123], .65), ('rack', [18, 574, 93, 58], .7),
    ('advertisement', [389, 551, 85, 84], .5), ('light', [702, 570, 95, 65], .65),
    ('sign', [14, 749, 106, 43], .6), ('emergency', [644, 737, 51, 72], .6),
    ('bin', [1168, 737, 68, 74], .6), ('luggage', [418, 909, 40, 64], .65),
]
for kind, box, scale in equipment:
    clip(f'object-{kind}', kind, 'north', 'idle', [box], sheet=3, layer='equipment', scale=scale)
    if kind == 'bin':
        bin_mask=Image.new('L',(box[2],box[3])); ImageDraw.Draw(bin_mask).polygon([(4,15),(30,1),(65,13),(64,64),(31,73),(4,59)],fill=255)
        MASKS[2].paste(bin_mask,box[:2])
    if kind == 'floor':
        recipe['animations'][-1]['wallPlane'] = {'origin':[10,41],'horizontal':[40,19],'vertical':[52,-32]}
        floor_mask=Image.new('L',(box[2],box[3])); ImageDraw.Draw(floor_mask).polygon([(4,42),(73,2),(114,21),(53,66)],fill=255)
        # Floor tiling samples this complete plane. Check the actual explicit
        # mask independently of source alpha (original floor alpha is <255).
        interior=Image.new('L',(box[2],box[3]))
        ImageDraw.Draw(interior).polygon([(10,41),(50,60),(102,28),(62,9)],fill=255)
        for yy in range(box[3]):
            for xx in range(box[2]):
                if interior.getpixel((xx,yy)):
                    assert floor_mask.getpixel((xx,yy)) == 255, ('floor mask hole',xx,yy)
                    assert IMAGES[2].getpixel((box[0]+xx,box[1]+yy))[3] >= 220, ('floor source hole',xx,yy)
        MASKS[2].paste(floor_mask,box[:2])

# Split each supplied chair across a measured diagonal. Base/back masks are
# complementary: their union is exactly the extracted original chair alpha.
for variant, box in [('standard', [15, 115, 73, 99]), ('priority', [764, 110, 94, 110])]:
    original = silhouette(3, box)
    for part in ['base', 'back']:
        maskid = f'seat-{variant}-{part}'
        full = Image.new('L', IMAGES[2].size)
        local = original.copy(); pix = local.load()
        for y in range(box[3]):
            for x in range(box[2]):
                is_back = y < 35 + .39*x
                if is_back != (part == 'back'): pix[x,y] = 0
        full.paste(local, box[:2]); EXTRA_MASKS[maskid] = full
        recipe['sources'].append({'id': maskid, 'file': f'masks/{maskid}.png'})
        for direction in ['north']:
            clip(f'seat-{variant}-{direction}-{part}', 'seat', direction, part, [box], sheet=3,
                 layer='equipment', variant=variant, scale=.48, seat=True, maskid=maskid,
                 anchors=[[box[2]//2, box[3]-12]])

# Actual rear-facing chair shell from the supplied rear seated example.
# The passenger occludes its upper edge; only unobscured chair pixels are kept.
rear_box = [1182,572,68,39]
rear = Image.new('L', IMAGES[0].size)
rear_local = Image.new('L',(68,39))
ImageDraw.Draw(rear_local).polygon([(3,15),(12,11),(20,17),(63,2),(66,6),(66,30),(32,38),(2,29)],fill=255)
rear.paste(rear_local,rear_box[:2]); EXTRA_MASKS['seat-rear']=rear
recipe['sources'].append({'id':'seat-rear','file':'masks/seat-rear.png'})
clip('seat-standard-south-back','seat','south','back',[rear_box],sheet=1,layer='equipment',variant='standard',scale=.42,seat=True,maskid='seat-rear',anchors=[[34,40-2]])
recipe['animations'][-1]['offsetY']=-10

# Real source equipment motion cells. Labels are faithful to the available cells.
object_groups = [
    ('door', 'open', [63,147,232,317,402,487], 86, 76, 67, 1.1),
    ('strap', 'sway', [54,116,178,240,302,364,426,488], 223, 49, 61, .35),
    ('pole', 'sway', [586,638,689,741,793,845,896,947], 219, 18, 68, .8),
    ('window', 'travel', [62,124,186,248,310,372,434,496], 572, 59, 60, 1.25),
    ('light', 'idle', [57,140,223,306], 357, 76, 25, .65),
]
for kind, motion, xs, y, w, h, scale in object_groups:
    # The standard light is already represented by a still; source animation
    # occupies a separate direction to retain unique selection metadata.
    direction = 'east' if kind=='light' else 'north'
    clip(f'object-animation-{kind}-{motion}', kind, direction, motion, [[x-w//2,y,w,h] for x in xs], sheet=4, layer='equipment', scale=scale)
    if kind == 'strap': recipe['animations'][-1]['offsetY']=-3

# Supplemental recipes retain the existing extraction and add verified cutouts.
supplement_spec = importlib.util.spec_from_file_location('supplement', ROOT / 'scripts' / 'extract-supplement-art.py')
supplement = importlib.util.module_from_spec(supplement_spec); supplement_spec.loader.exec_module(supplement)
supplement.extend(recipe, ASSETS)

for i, mask in enumerate(MASKS): mask.save(ASSETS / 'masks' / f'sheet{i+1}.png')
for name, mask in EXTRA_MASKS.items(): mask.save(ASSETS / 'masks' / f'{name}.png')
path = ASSETS / 'provided-art.recipe.json'
path.write_text(json.dumps(recipe, ensure_ascii=False, indent=2)+'\n')
spec = importlib.util.spec_from_file_location('atlas_builder', ROOT / 'scripts' / 'build-atlas.py')
module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
metadata = module.build(path, ROOT / 'public' / 'art' / 'passengers')
supplement.qa(metadata, ASSETS, ROOT / 'public' / 'art' / 'passengers')
# Old generated masks are not provenance inputs for the current pack.
retained={Path(source['file']).name for source in metadata['sources']}
for stale in (ROOT/'public/art/passengers/originals').iterdir():
    if stale.is_file() and stale.name not in retained: stale.unlink()
coverage={'appearances':20,'clips':len(metadata['animations']),'frames':len(metadata['frames']),
    'motionOwner':{'kind':'働人','variant':'0'},
    'missing':['matching motion sets for other 19 appearances','unobscured rear chair base','priority rear chair shell','unoccluded seated rear lower body'],
    'provenance':'Source RGB unchanged; source alpha multiplied by explicit masks; source files preserved byte-exact'}
coverage.update(supplement.coverage(metadata))
(ASSETS/'coverage.json').write_text(json.dumps(coverage,ensure_ascii=False,indent=2)+'\n')

# A contact sheet on contrasting backgrounds makes halos and unwanted chair
# remnants visible without inventing any product graphics.
atlas = Image.open(ROOT / 'public/art/passengers/atlas.png')
frames = {f['id']: f for f in metadata['frames']}
tiles = []
for animation in metadata['animations']:
    f = frames[animation['frames'][0]]
    sprite = atlas.crop((f['x'],f['y'],f['x']+f['width'],f['y']+f['height']))
    tile = Image.new('RGBA',(150,120),'#aa9c8a'); tile.paste('#263d46',(75,0,150,100))
    sprite.thumbnail((140,85)); tile.alpha_composite(sprite,((150-sprite.width)//2,90-sprite.height))
    ImageDraw.Draw(tile).text((3,99),animation['id'][:24],fill='white')
    tiles.append(tile)
montage = Image.new('RGB',(150*8,120*((len(tiles)+7)//8)),'#273d45')
for i,tile in enumerate(tiles): montage.paste(tile,(i%8*150,i//8*120))
montage.save(ASSETS / 'extraction-contact-sheet.png')
motion_frames=[f for f in metadata['frames'] if f['source']=='sheet2']
contact=Image.new('RGB',(1280,80*((len(motion_frames)+15)//16)),'#a89b89')
draw=ImageDraw.Draw(contact)
for i,f in enumerate(motion_frames):
    x=i%16*80; y=i//16*80
    sprite=atlas.crop((f['x'],f['y'],f['x']+f['width'],f['y']+f['height']))
    contact.paste(sprite,(x+20,y+8),sprite)
    draw.text((x+1,y+55),f['id'].replace('business-','')[:13],fill='black')
contact.save(ASSETS / 'motion-frames-contact-sheet.png')
print(f"Extracted {len(metadata['animations'])} clips / {len(metadata['frames'])} frames; atlas {metadata['width']}x{metadata['height']}")
