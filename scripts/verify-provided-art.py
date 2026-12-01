#!/usr/bin/env python3
"""Verify provenance, original RGB, explicit alpha and atlas replayability."""
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / 'public/art/passengers'
recipe = json.loads((ROOT / 'assets/provided-art.recipe.json').read_text())
metadata = json.loads((PACK / 'atlas.json').read_text())
atlas = Image.open(PACK / 'atlas.png').convert('RGBA')
sources = {s['id']: Image.open(ROOT / 'assets' / s['file']).convert('RGBA') for s in recipe['sources']}
frames = {f['id']: f for f in metadata['frames']}
# Also check preserved source sheets that were deliberately not registered as
# frames (ambiguous or ghosted candidates must not become fake coverage).
for name, digest in json.loads((ROOT/'assets/supplement-source-hashes.json').read_text()).items():
    assert sha256((ROOT/'assets'/name).read_bytes()).hexdigest() == digest, name
for source in metadata['sources']:
    preserved = PACK / source['file']
    assert sha256(preserved.read_bytes()).hexdigest() == source['sha256'], source['id']
for animation in recipe['animations']:
    for frame in animation['frames']:
        x,y,w,h = frame['sourceRect']
        original = sources[frame['source']].crop((x,y,x+w,y+h))
        mask = frame['mask']; mx,my,mw,mh = mask['sourceRect']
        alpha = sources[mask['source']].crop((mx,my,mx+mw,my+mh)).convert('L')
        expected = original.copy()
        expected.putalpha(ImageChops.multiply(original.getchannel('A'),alpha))
        packed = frames[frame['id']]
        actual = atlas.crop((packed['x'],packed['y'],packed['x']+packed['width'],packed['y']+packed['height']))
        assert actual.tobytes() == expected.tobytes(), f"changed original RGB or alpha: {frame['id']}"
        if animation['layer'] == 'body':
            assert sum(a>100 for a in actual.getchannel('A').get_flattened_data())>=170, f"empty body: {frame['id']}"
spec = importlib.util.spec_from_file_location('builder',ROOT / 'scripts/build-atlas.py')
builder = importlib.util.module_from_spec(spec); spec.loader.exec_module(builder)
with TemporaryDirectory() as temporary:
    builder.build(PACK / 'build-recipe.json',temporary)
    for name in ['atlas.png','atlas.json','build-recipe.json']:
        assert (Path(temporary)/name).read_bytes()==(PACK/name).read_bytes(), f"non-replayable {name}"
print(f"PASS: {len(frames)} frames preserve original RGB/explicit alpha; all originals SHA-256 verified; byte-exact archived rebuild")
