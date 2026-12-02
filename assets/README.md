# Artwork sources and unified characters

## Active character renderer

All twenty game identities now use `src/character-rig.ts`: a newly authored,
deterministic common articulated body with four directions, twelve-sample
animation cycles, seated/standing transitions, actions, reactions and independent
luggage. Source sheets informed clothing palettes and hair silhouettes; **no
source pixels are copied into the generated bodies**. Kind/style IDs and all
simulation data retain their meaning. The source atlas remains active for the
train and equipment, while its old passenger bodies are archived, not selected.
`character-rig-coverage.json` records the generated identities, directions, body
constants, actions and attachment conventions. Regenerate its evidence with:

```sh
npm test
npm run build
node scripts/verify-character-render.cjs
```

The browser check uses locally installed Playwright and Chromium; it makes no
external asset requests. Native 64×80 RGBA surfaces use nearest-neighbor display,
with a bounded shared sprite cache. The original sheets are design references,
not pending requirements for these new motions.

## Preserved supplied artwork extraction

The four original sheets in `source/`, eight additional sheets in
`source/supplement/`, and the v2 `source/supplement-v2/original.png` are
byte-for-byte copies of the supplied PNGs. All eight additional sheets were
visually inspected. Their README and the explicitly adopted v2 CODEX_TASK are
preserved beside the sources. Unregistered candidate sheets are not animations.

Within the preserved source atlas, original RGB pixels are never painted over, recolored, smoothed, or redrawn.
Only alpha changes, through the explicit generated masks in `masks/`.

```sh
python scripts/extract-provided-art.py
python scripts/verify-provided-art.py
python -m unittest discover -s tests -p 'test_*.py'
```

Pillow is the existing extraction dependency. The extractor replays the original
recipes, then `extract-supplement-art.py` adds manually bounded source06/source07
parts and one continuous v2 scenery panel. It writes the combined recipe,
explicit masks, coverage, contact sheets, and `public/art/passengers/`.
The public pack includes SHA-256 provenance and preserved originals for every
registered source; its standalone `build-recipe.json` also rebuilds the pack.
Unregistered original sheets remain in assets without additional public copies.

## Archived character / active equipment source coverage

The combined atlas has **20 appearances, 222 clips, 467 frames**. Fifty-nine
single-frame supplemental clips replace five older partial chair clips and add
fifty-four clips. There is no increase in claimed passenger motion coverage.

- Existing twenty passenger IDs and appearances remain. The mother is extracted
  alone. Four direction stills exist; only the original businessman has verified
  matching motion cells. No differently dressed candidate is assigned his or
  another passenger's ID.
- Original businessman clips retain their source RGB. Rear seated/sit/rise/sleep
  masks now explicitly remove the dark blue chair strip from raw scanline 30.
  On the affected frames, `seatContact: [19,30]` identifies the visible torso and
  chair occlusion boundary. It is **not** an anatomical hip or a foot position.
  Standing transition cells are not clipped by this seated-body correction.
- Real equipment stills and original door/strap/pole/window/light animation
  cells remain. Fixed equipment need not animate merely because a clip exists.
- Source06 supplies actual 1/2/5-width standard/priority cushions, dotted front backs,
  actual plain rear exteriors, under supports, and separate end sleeves. The
  same neutral sleeve source is shared by both upholstery variants. True rear
  panels replace the old partial rear shell. These are source drawings of rear
  surfaces; no front face is flipped to manufacture a rear surface. `seatSpan`
  distinguishes the measured 2/5-width source drawings without repeating the
  one-width outer border. Local masks isolate sloped parts whose crop rectangles
  overlap. Under-support planes register their actual lower foot envelope.
- Source07 supplies a separate window frame and glass. An unskewed, continuous
  neighborhood landscape panel comes from the v2 original. Its bounds exclude
  the grey gaps between candidate panels. The native frame/glass aperture bases
  are registered with `wallPlane` metadata; rendering can transform them with the
  wall and clip scenery independently.
- Source07 supplies independent backpack, briefcase, tote and suitcase views.
  This does not claim removal of integrated luggage from passenger artwork.
  `includesLuggage: true` still suppresses duplicate luggage on those bodies.
  `body-luggage-audit.json` records the actual idle clips and luggage mode.
  The audit additionally flags the uniform schoolgirl backpack and the black
  shoulder bag visible in the casual woman north view. Headphones and clothing
  shading are not treated as proof of a backpack.

## Masks and source geometry

Rectangles and window aperture polygons are explicit in the supplemental
extractor. The window frame's outer and inner polygons remove surrounding white
and cyan pixels without drawing a replacement frame. Glass retains original
alpha inside its measured quadrilateral. Each manually isolated seat cell keeps
its main connected source-alpha component (alpha >=45), excluding extreme
outside halo colors. This retains source bevels and outlines. Luggage masks
follow measured dark silhouette scanlines inside isolated source cells.

`wallPlane` records native origin/horizontal/vertical vectors. Cushion vectors
follow the original top plane, back vectors the front/rear panel plane, and
sleeve vectors use the measured ground edge. They are registration geometry,
not arbitrary image stretching or a change in physical aisle/seat dimensions.
The original floor uses the verified interior basis origin `[10,41]`, horizontal
`[40,19]`, vertical `[52,-32]`: all 2,316 sampled mask pixels are retained. Its
source alpha is naturally 231–250; no pixel is made artificially opaque. A
persistent assertion checks the source alpha and explicit mask separately.

`provided-art.recipe.json` records every selected rectangle and source anchor.
`supplement-frame-manifest.json` and `supplement-frames.csv` map every registered
supplemental frame to its clip, crop, source anchor, duration, direction, layer,
and measured plane. `supplement-source-hashes.json` covers all nine preserved
supplemental PNGs, including the sheets deliberately not registered.

## Historical source limits (resolved for runtime bodies by the new rig)

- The other nineteen existing appearances still lack verified complete matching
  walk, seated and action sets. The dense new sheets contain ghost exposures,
  overlapping cells and inconsistent label/order data. Their grids are not
  imported wholesale, and advertised counts are not treated as proof.
- The new roster and v2 bagless figures do not consistently match the existing
  twenty appearances' clothing/hair/head proportions. Identity-preserving
  bagless replacements and bag/hip attachment anchors remain unverified.
- Rear seated bodies have no visible lower legs behind the source chair. Only
  visible torso pixels are retained; hidden body parts are not fabricated.
- Three/four-width seat modules, further scenery types, source08 animation cells,
  v2 floor/connectors and ambiguous motions remain unregistered pending precise
  identity, boundary and anchor validation.

QA: `extraction-contact-sheet.png` shows the first frame of every clip;
`motion-frames-contact-sheet.png` shows all original passenger motion cells;
`supplement-contact-sheet.png` shows every registered supplemental part on two
contrasting backgrounds. Verification checks every output pixel against source
RGB and explicit alpha, every preserved source hash, and a byte-exact rebuild.
