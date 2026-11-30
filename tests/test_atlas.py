"""Synthetic fixtures stay in temporary directories; no product asset is invented."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
import os
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image

SPEC = importlib.util.spec_from_file_location("build_atlas", Path(__file__).resolve().parents[1] / "scripts" / "build-atlas.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class AtlasTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        Image.new("RGBA", (7, 7), (40, 60, 80, 255)).save(self.root / "source.png")
        self.recipe = {"version": 1, "sources": [{"id": "source", "file": "source.png"}],
            "animations": [{"id": "generic/south/idle", "kind": "generic", "direction": "south", "motion": "idle",
                "loop": True, "layer": "body", "subjects": 1, "includesSeat": False, "includesLuggage": False,
                "frames": [{"id": "idle-0", "source": "source", "sourceRect": [0, 0, 7, 7], "anchor": [3, 7], "duration": 120}]}]}

    def build(self, recipe=None, output="output"):
        path = self.root / "recipe.json"
        path.write_text(json.dumps(self.recipe if recipe is None else recipe), encoding="utf-8")
        return MODULE.build(path, self.root / output)

    def frame(self, metadata, index=0, output="output"):
        frame = metadata["frames"][index]
        with Image.open(self.root / output / "atlas.png") as atlas:
            return atlas.crop((frame["x"], frame["y"], frame["x"] + frame["width"], frame["y"] + frame["height"]))

    def test_border_transparency_keeps_enclosed_black_and_original_alpha(self):
        image = Image.new("RGBA", (7, 7), (2, 2, 2, 255))
        for n in range(1, 6):
            for point in [(n, 1), (n, 5), (1, n), (5, n)]:
                image.putpixel(point, (200, 20, 40, 255))
        image.putpixel((3, 3), (0, 0, 0, 128))
        image.save(self.root / "source.png")
        original = (self.root / "source.png").read_bytes()
        self.recipe["sources"][0]["background"] = {"color": "#000000", "tolerance": 2}
        metadata = self.build()
        frame = self.frame(metadata)
        self.assertEqual(frame.getpixel((0, 0))[3], 0)
        self.assertEqual(frame.getpixel((3, 3)), (0, 0, 0, 128))
        self.assertEqual(frame.getpixel((1, 3))[3], 255)
        source = metadata["sources"][0]
        self.assertEqual(source["sha256"], sha256(original).hexdigest())
        self.assertEqual((source["width"], source["height"]), (7, 7))
        self.assertEqual((self.root / "output" / source["file"]).read_bytes(), original)
        self.assertEqual((self.root / "source.png").read_bytes(), original)

    def test_explicit_mask_multiplies_alpha_and_nearest_scale_repeats_pixels(self):
        image = Image.new("RGBA", (2, 1), (20, 40, 60, 128))
        image.putpixel((1, 0), (90, 30, 10, 255))
        image.save(self.root / "source.png")
        mask = Image.new("L", (2, 1)); mask.putdata([128, 0]); mask.save(self.root / "mask.png")
        self.recipe["sources"].append({"id": "mask", "file": "mask.png"})
        self.recipe["scale"] = 3
        frame = self.recipe["animations"][0]["frames"][0]
        frame.update({"sourceRect": [0, 0, 2, 1], "anchor": [1, 1], "mask": {"source": "mask", "sourceRect": [0, 0, 2, 1], "channel": "luminance"}})
        metadata = self.build()
        result = self.frame(metadata)
        self.assertEqual(result.size, (6, 3))
        for y in range(3):
            for x in range(3):
                self.assertEqual(result.getpixel((x, y)), (20, 40, 60, 64))
                self.assertEqual(result.getpixel((x + 3, y))[3], 0)
        self.assertEqual(len(metadata["sources"]), 2)
        frame["mask"]["channel"] = "alpha"
        metadata = self.build()
        self.assertEqual(self.frame(metadata).getpixel((4, 1))[3], 255, "explicit alpha uses the mask's alpha, not luminance")

    def test_animation_anchors_align_with_padding_and_rebuild_is_reproducible(self):
        image = Image.new("RGBA", (7, 5))
        image.paste((0, 0, 220, 255), (0, 0, 2, 3)); image.paste((220, 0, 0, 255), (3, 0, 7, 5))
        image.save(self.root / "source.png")
        self.recipe["scale"] = 2
        animation = self.recipe["animations"][0]
        animation.update({"variant": "2", "posture": "standing"})
        animation["frames"] = [
            {"id": "blue", "source": "source", "sourceRect": [0, 0, 2, 3], "anchor": [1, 3], "duration": 80},
            {"id": "red", "source": "source", "sourceRect": [3, 0, 4, 5], "anchor": [3, 5], "duration": 160}]
        metadata = self.build()
        self.assertEqual([(f["width"], f["height"], f["pivotX"], f["pivotY"]) for f in metadata["frames"]], [(8, 10, 6, 10)] * 2)
        self.assertEqual(self.frame(metadata).getpixel((4, 4)), (0, 0, 220, 255))
        self.assertEqual(self.frame(metadata).getpixel((0, 0))[3], 0)
        self.assertEqual([f["duration"] for f in metadata["frames"]], [80, 160])
        self.assertEqual(metadata["animations"][0]["posture"], "standing")
        self.assertEqual(metadata["animations"][0]["subjects"], 1)
        before = [(self.root / "output" / name).read_bytes() for name in ["atlas.png", "atlas.json"]]
        self.build()
        self.assertEqual(before, [(self.root / "output" / name).read_bytes() for name in ["atlas.png", "atlas.json"]])
        replay = MODULE.build(self.root / "output" / "build-recipe.json", self.root / "replayed")
        self.assertEqual(metadata, replay)
        self.assertEqual(before[0], (self.root / "replayed" / "atlas.png").read_bytes())

    def test_invalid_rectangles_ids_duration_anchors_masks_and_limits_are_rejected(self):
        cases = []
        def case(change):
            recipe = deepcopy(self.recipe); change(recipe); cases.append(recipe)
        case(lambda r: r["animations"][0]["frames"][0].update(sourceRect=[6, 0, 2, 7]))
        case(lambda r: r["animations"][0]["frames"].append(deepcopy(r["animations"][0]["frames"][0])))
        case(lambda r: r["sources"].append(deepcopy(r["sources"][0])))
        case(lambda r: r["animations"][0]["frames"][0].update(duration=0))
        case(lambda r: r["animations"][0]["frames"][0].update(duration=float("inf")))
        case(lambda r: r["animations"][0]["frames"][0].update(duration=True))
        case(lambda r: r["animations"][0]["frames"][0].update(anchor=[8, 7]))
        case(lambda r: r["animations"][0]["frames"][0].update(anchor=[3.5, 7]))
        case(lambda r: r["animations"][0]["frames"][0].update(source={}))
        case(lambda r: r["animations"][0].update(loop="yes"))
        case(lambda r: r["animations"][0].update(subjects=-1))
        case(lambda r: r["animations"][0].update(includesSeat="false"))
        case(lambda r: r.update(atlasWidth=3))
        case(lambda r: r["animations"][0]["frames"][0].update(mask={"source": "source", "sourceRect": [0, 0, 2, 2], "channel": "alpha"}))
        for index, recipe in enumerate(cases):
            with self.subTest(index=index), self.assertRaises(ValueError):
                self.build(recipe, f"invalid-{index}")
        self.assertFalse(any(self.root.glob("invalid-*")), "validation must precede output creation")

    def test_body_one_and_equipment_zero_subjects_roundtrip_through_runtime_contract(self):
        self.recipe["animations"][0]["frames"][0]["duration"] = 10
        equipment = deepcopy(self.recipe["animations"][0])
        equipment.update(id="seat/north/base", kind="seat", direction="north", motion="base", layer="equipment",
                         subjects=0, includesSeat=True, includesLuggage=False)
        equipment["frames"][0].update(id="seat-base", duration=10000)
        self.recipe["animations"].append(equipment)
        metadata = self.build()
        self.assertEqual([clip["subjects"] for clip in metadata["animations"]], [1, 0])
        result = subprocess.run(["node", "--input-type=module", "-e",
            "import fs from 'node:fs'; import {parseSceneAtlas} from './src/scene-animation.ts';"
            "const pack=parseSceneAtlas(JSON.parse(fs.readFileSync(process.argv[1],'utf8')));"
            "if(!pack)throw Error('pipeline output rejected by runtime');"
            "console.log(JSON.stringify(pack.animations.map(clip=>[clip.kind,clip.subjects])));",
            str(self.root / "output" / "atlas.json")],
            cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(result.stdout), [["generic", 1], ["seat", 0]])

    def test_repeated_large_crops_are_rejected_before_crop_or_mask_allocation(self):
        Image.new("RGBA", (4, 4), (20, 30, 40, 255)).save(self.root / "source.png")
        self.recipe["animations"][0]["frames"] = [
            {"id": f"frame-{index}", "source": "source", "sourceRect": [0, 0, 4, 4], "anchor": [0, 0], "duration": 100}
            for index in range(3)]
        allocations = []
        original = Image.Image.crop
        def tracked_crop(image, box):
            allocations.append((box[2] - box[0]) * (box[3] - box[1]))
            return original(image, box)
        for scale in [1, 2]:
            self.recipe["scale"] = scale
            with self.subTest(scale=scale), patch.object(MODULE, "MAX_PIXELS", 20), patch.object(Image.Image, "crop", tracked_crop):
                with self.assertRaisesRegex(ValueError, "raw frames"):
                    self.build()
                self.assertEqual(allocations, [], "reject the excessive clip before retaining any image crops")
        self.assertFalse((self.root / "output").exists())

    def test_outputs_cannot_overwrite_inputs_or_follow_output_symlinks(self):
        source = (self.root / "source.png").read_bytes()
        self.recipe["sources"][0]["file"] = "atlas.png"
        (self.root / "atlas.png").write_bytes(source)
        with self.assertRaisesRegex(ValueError, "overwrite"):
            self.build(output=".")
        self.assertEqual((self.root / "atlas.png").read_bytes(), source)
        self.recipe["sources"][0]["file"] = "source.png"
        (self.root / "output").mkdir()
        (self.root / "output" / "atlas.png").symlink_to(self.root / "source.png")
        with self.assertRaises(ValueError):
            self.build()
        self.assertEqual((self.root / "source.png").read_bytes(), source)
        (self.root / "output" / "atlas.png").unlink()
        os.link(self.root / "source.png", self.root / "output" / "atlas.png.tmp")
        self.build()
        self.assertEqual((self.root / "source.png").read_bytes(), source, "an existing hard-linked temporary filename is never truncated")


if __name__ == "__main__":
    unittest.main()
