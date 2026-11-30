# Supplied artwork extraction

The four files in `source/` are byte-for-byte copies of the supplied PNGs.
Their original RGB pixels are never painted over, recolored, smoothed, or redrawn.
The atlas changes alpha only, using the explicit mask PNGs in `masks/`.

Rebuild from the original sheets:

```sh
python scripts/extract-provided-art.py
python scripts/verify-provided-art.py
```

Pillow 13 is the existing extraction dependency. The extraction script writes
`provided-art.recipe.json`, binary alpha masks, both QA contact sheets, and
`public/art/passengers/`. All source rectangles and foot anchors are explicit.
The public pack includes original files, SHA-256 provenance, and a standalone
`build-recipe.json` that can be passed to `scripts/build-atlas.py`.

Coverage:

- Twenty distinct supplied passenger appearances, assigned across the five
  existing passenger kinds and four appearance styles. The mother is cropped
  alone; the adjacent child is never included as part of the same NPC.
- Four direction stills for each appearance. Supplied businessman motion cells
  cover idle, walk, turn, board, alight, sway, hold, phone, read, sit, seated idle,
  sleep, rise, stumble, surprise, confused, and avoid. Four actual cells per
  direction are used except board/alight/sleep, which contain five visible cells
  despite the sheet's six-frame label.
- Real floor, window, wall, door, pole, strap, partition, luggage rack,
  advertisement, light, sign, emergency panel, bin and luggage crops.
- Standard and priority front chairs split into complementary base/back masks.
  One actual standard rear chair shell comes from the rear seated example.
- Actual object animations: door open, strap sway, pole sway, window travel,
  and light. Runtime use is controlled by the existing scene state.

Known source limits:

- Other nineteen appearances have standing views only, without complete matching
  walk or seated animation sets. The pack does not relabel businessman frames as
  those appearances. Missing clips remain missing in metadata.
- No unobscured complete rear chair base or priority rear shell exists in these
  crops. No mirrored or recolored replacement has been invented.
- Seated rear bodies are partially hidden by the source chair. Only visible
  subject pixels are extracted; hidden legs are not fabricated. Chair pixels
  are removed from body layers and the rear shell is a separate occluding layer.
- Source static bodies with integrated bags are explicitly marked
  `includesLuggage: true`, allowing the renderer to suppress duplicate luggage.
- The supplied sheets contain soft edge pixels and painted panel backgrounds.
  Masking removes panel/rule/text pixels and preserves enclosed suit/hair RGB.
  The floor and bin use explicit polygon masks because their gray surfaces
  overlap the checker background's colors.

QA images: `extraction-contact-sheet.png` shows the first frame of every clip on
contrasting backgrounds; `motion-frames-contact-sheet.png` shows every passenger
motion frame. The verification script checks all source hashes, every output
pixel against its source RGB and explicit alpha mask, nonempty body frames, and
a byte-exact archived rebuild.
