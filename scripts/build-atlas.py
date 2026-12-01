#!/usr/bin/env python3
"""Build a pixel-art atlas from explicit crops. Requires Pillow >= 13.

Usage: python scripts/build-atlas.py recipe.json output-directory
The original recipe can be rerun into the same output directory. The archived
build-recipe.json uses preserved originals and can build into a new directory.
No source rectangles, pivots, or animation states are inferred.
"""
import argparse
from collections import deque
from copy import deepcopy
from hashlib import sha256
from io import BytesIO
import json
import math
from pathlib import Path
import re
import shutil
from tempfile import NamedTemporaryFile

from PIL import Image, ImageChops

MAX_PIXELS = 16_777_216
DIRECTIONS = {"north", "east", "south", "west"}


def integer(value, label, minimum=0, maximum=4096):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"{label}: expected integer {minimum}..{maximum}")
    return value


def identifier(value, label):
    if not isinstance(value, str) or not re.fullmatch(r"[\w./:-]{1,100}", value):
        raise ValueError(f"{label}: expected a nonempty identifier")
    return value


def rect(value, size, label):
    if not isinstance(value, list) or len(value) != 4:
        raise ValueError(f"{label}: expected [x, y, width, height]")
    x, y, width, height = [integer(n, label, 0, max(size)) for n in value]
    if not width or not height or x + width > size[0] or y + height > size[1]:
        raise ValueError(f"{label}: outside image bounds")
    return x, y, width, height


def border_alpha(image, color, tolerance):
    """Only remove matching pixels connected to the crop's outside border."""
    image = image.copy()
    pixels = image.load()
    width, height = image.size
    queue = deque()
    visited = bytearray(width * height)

    def visit(x, y):
        at = y * width + x
        if visited[at]:
            return
        visited[at] = 1
        rgba = pixels[x, y]
        if rgba[3] == 0 or max(abs(rgba[i] - color[i]) for i in range(3)) <= tolerance:
            queue.append((x, y))

    for x in range(width):
        visit(x, 0)
        visit(x, height - 1)
    for y in range(height):
        visit(0, y)
        visit(width - 1, y)
    while queue:
        x, y = queue.popleft()
        rgba = pixels[x, y]
        pixels[x, y] = (rgba[0], rgba[1], rgba[2], 0)
        if x:
            visit(x - 1, y)
        if y:
            visit(x, y - 1)
        if x + 1 < width:
            visit(x + 1, y)
        if y + 1 < height:
            visit(x, y + 1)
    return image


def build(recipe_path, output_directory):
    recipe_path = Path(recipe_path).resolve()
    if recipe_path.stat().st_size > 1_000_000:
        raise ValueError("recipe exceeds 1 MB")
    recipe = json.loads(recipe_path.read_text(encoding="utf-8"))
    if not isinstance(recipe, dict) or type(recipe.get("version")) is not int or recipe["version"] != 1:
        raise ValueError("recipe version must be 1")
    scale = integer(recipe.get("scale", 1), "scale", 1, 8)
    atlas_width = integer(recipe.get("atlasWidth", 1024), "atlasWidth", 1, 4096)
    definitions = recipe.get("sources")
    animations = recipe.get("animations")
    if not isinstance(definitions, list) or not 1 <= len(definitions) <= 64:
        raise ValueError("sources must contain 1..64 entries")
    if not isinstance(animations, list) or not 1 <= len(animations) <= 1024:
        raise ValueError("animations must contain 1..1024 entries")
    sources = {}
    source_pixels = 0
    for definition in definitions:
        if not isinstance(definition, dict):
            raise ValueError("invalid source")
        source_id = identifier(definition.get("id"), "source.id")
        if source_id in sources:
            raise ValueError(f"duplicate source ID: {source_id}")
        filename = definition.get("file")
        if not isinstance(filename, str) or not filename:
            raise ValueError("source.file must be a path")
        path = (recipe_path.parent / filename).resolve()
        if not path.is_file() or path.stat().st_size > 64_000_000:
            raise ValueError(f"source is missing or exceeds 64 MB: {source_id}")
        with Image.open(path) as original:
            source_pixels += original.width * original.height
            if source_pixels > MAX_PIXELS * 2 or max(original.size) > 16384:
                raise ValueError(f"source exceeds pixel limit: {source_id}")
            image = original.convert("RGBA")
        background = definition.get("background")
        if background is not None:
            if not isinstance(background, dict) or not isinstance(background.get("color"), str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", background["color"]):
                raise ValueError("background.color must be #RRGGBB")
            integer(background.get("tolerance", 0), "background.tolerance", 0, 255)
        digest = sha256(path.read_bytes()).hexdigest()
        sources[source_id] = {"path": path, "image": image, "sha256": digest, "background": background}

    frame_ids, animation_ids, selectors = set(), set(), set()
    prepared, animation_metadata = [], []
    prepared_pixels = 0
    for animation in animations:
        if not isinstance(animation, dict):
            raise ValueError("invalid animation")
        animation_id = identifier(animation.get("id"), "animation.id")
        if animation_id in animation_ids:
            raise ValueError(f"duplicate animation ID: {animation_id}")
        animation_ids.add(animation_id)
        kind = identifier(animation.get("kind"), "animation.kind")
        motion = identifier(animation.get("motion"), "animation.motion")
        layer = identifier(animation.get("layer"), "animation.layer")
        direction = animation.get("direction")
        if not isinstance(direction, str) or direction not in DIRECTIONS or type(animation.get("loop")) is not bool:
            raise ValueError("animation requires a cardinal direction and boolean loop")
        variant = animation.get("variant")
        if variant is not None:
            identifier(variant, "animation.variant")
        posture = animation.get("posture")
        if posture is not None and posture not in ("standing", "seated"):
            raise ValueError("animation.posture must be standing or seated")
        if "subjects" in animation:
            integer(animation["subjects"], "animation.subjects", 0, 10)
        for flag in ("includesSeat", "includesLuggage"):
            if flag in animation and type(animation[flag]) is not bool:
                raise ValueError(f"animation.{flag} must be boolean")
        for field in ("renderScale", "offsetX", "offsetY"):
            if field in animation and (type(animation[field]) not in (int, float) or not math.isfinite(animation[field]) or abs(animation[field]) > 100 or field == "renderScale" and animation[field] <= 0):
                raise ValueError(f"animation.{field} must be a finite render transform")
        plane = animation.get("wallPlane")
        if plane is not None:
            if not isinstance(plane, dict) or set(plane) != {"origin", "horizontal", "vertical"}:
                raise ValueError("wallPlane requires origin/horizontal/vertical pairs")
            for vector in plane.values():
                if not isinstance(vector, list) or len(vector) != 2 or any(type(n) not in (int, float) or not math.isfinite(n) or abs(n) > 4096 for n in vector):
                    raise ValueError("wallPlane vectors must be finite coordinate pairs")
            if abs(plane["horizontal"][0] * plane["vertical"][1] - plane["horizontal"][1] * plane["vertical"][0]) < 1:
                raise ValueError("wallPlane basis must be invertible")
        seat_span = animation.get("seatSpan", 1)
        integer(seat_span, "seatSpan", 1, 8)
        luggage_mode = animation.get("luggageMode")
        if luggage_mode is not None and luggage_mode not in ("back", "hand"):
            raise ValueError("luggageMode must be back or hand")
        selector = (kind, direction, motion, layer, variant, posture, seat_span)
        if selector in selectors:
            raise ValueError("duplicate kind/direction/motion/layer/variant selector")
        selectors.add(selector)
        frames = animation.get("frames")
        if not isinstance(frames, list) or not 1 <= len(frames) <= 512:
            raise ValueError("animation.frames must contain 1..512 entries")
        # Preflight the entire clip before allocating any crops or alpha masks.
        # A clip may repeat one large source hundreds of times, so the source
        # budget alone does not bound the images retained by `group` below.
        raw_pixels = 0
        for frame in frames:
            if not isinstance(frame, dict):
                raise ValueError("invalid frame")
            source = sources.get(identifier(frame.get("source"), "frame.source"))
            if source is None:
                raise ValueError("frame references an unknown source")
            _, _, width, height = rect(frame.get("sourceRect"), source["image"].size, "sourceRect")
            raw_pixels += width * height * scale * scale
            if prepared_pixels + raw_pixels > MAX_PIXELS:
                raise ValueError("raw frames exceed total pixel limit")
        group = []
        for frame in frames:
            if not isinstance(frame, dict):
                raise ValueError("invalid frame")
            frame_id = identifier(frame.get("id"), "frame.id")
            if frame_id in frame_ids:
                raise ValueError(f"duplicate frame ID: {frame_id}")
            frame_ids.add(frame_id)
            if len(frame_ids) > 2048:
                raise ValueError("atlas exceeds 2048 frames")
            source = sources.get(identifier(frame.get("source"), "frame.source"))
            if source is None:
                raise ValueError("frame references an unknown source")
            x, y, width, height = rect(frame.get("sourceRect"), source["image"].size, "sourceRect")
            anchor = frame.get("anchor")
            if not isinstance(anchor, list) or len(anchor) != 2:
                raise ValueError("anchor must be [x, y] relative to its crop")
            ax = integer(anchor[0], "anchor.x", 0, width)
            ay = integer(anchor[1], "anchor.y", 0, height)
            seat_contact = frame.get("seatContact")
            if seat_contact is not None:
                if not isinstance(seat_contact, list) or len(seat_contact) != 2:
                    raise ValueError("seatContact must be [x,y] relative to source crop")
                integer(seat_contact[0], "seatContact.x", 0, width)
                integer(seat_contact[1], "seatContact.y", 0, height)
            duration = integer(frame.get("duration"), "duration (ms)", 10, 10_000)
            image = source["image"].crop((x, y, x + width, y + height))
            background = source["background"]
            if background:
                color = tuple(int(background["color"][i:i + 2], 16) for i in (1, 3, 5))
                image = border_alpha(image, color, background.get("tolerance", 0))
            mask = frame.get("mask")
            if mask is not None:
                if not isinstance(mask, dict) or mask.get("channel") not in ("alpha", "luminance"):
                    raise ValueError("mask requires source/sourceRect and explicit alpha or luminance channel")
                mask_source = sources.get(identifier(mask.get("source"), "mask.source"))
                if mask_source is None:
                    raise ValueError("mask references an unknown source")
                mx, my, mw, mh = rect(mask.get("sourceRect"), mask_source["image"].size, "mask.sourceRect")
                if (mw, mh) != (width, height):
                    raise ValueError("mask dimensions must match the crop")
                mask_image = mask_source["image"].crop((mx, my, mx + mw, my + mh))
                alpha = mask_image.getchannel("A") if mask["channel"] == "alpha" else mask_image.convert("L")
                image.putalpha(ImageChops.multiply(image.getchannel("A"), alpha))
            group.append((image, ax, ay, frame, duration))
        left = max(item[1] for item in group)
        top = max(item[2] for item in group)
        width = left + max(image.width - ax for image, ax, _, _, _ in group)
        height = top + max(image.height - ay for image, _, ay, _, _ in group)
        if width * scale > atlas_width or width * height * scale * scale > MAX_PIXELS:
            raise ValueError("aligned frame exceeds atlas dimensions or pixel limit")
        prepared_pixels += width * height * scale * scale * len(group)
        if prepared_pixels > MAX_PIXELS:
            raise ValueError("frames exceed total pixel limit")
        for image, ax, ay, frame, duration in group:
            aligned = Image.new("RGBA", (width, height))
            aligned.paste(image, (left - ax, top - ay))
            if scale != 1:
                aligned = aligned.resize((width * scale, height * scale), Image.Resampling.NEAREST)
            prepared.append((aligned, {"id": frame["id"], "pivotX": left * scale, "pivotY": top * scale,
                "duration": duration, "source": frame["source"], "sourceRect": frame["sourceRect"], "sourceAnchor": frame["anchor"], **({"seatContact": frame["seatContact"]} if "seatContact" in frame else {})}))
        clip = {"id": animation_id, "kind": kind, "direction": direction, "motion": motion,
                "loop": animation["loop"], "layer": layer, "frames": [frame["id"] for frame in frames]}
        if variant is not None:
            clip["variant"] = variant
        if posture is not None:
            clip["posture"] = posture
        for flag in ("subjects", "includesSeat", "includesLuggage"):
            if flag in animation:
                clip[flag] = animation[flag]
        for field in ("renderScale", "offsetX", "offsetY"):
            if field in animation:
                clip[field] = animation[field]
        if plane is not None:
            clip["wallPlane"] = plane
        if "seatSpan" in animation:
            clip["seatSpan"] = seat_span
        if luggage_mode is not None:
            clip["luggageMode"] = luggage_mode
        animation_metadata.append(clip)

    x, y, row_height, used_width = 0, 0, 0, 0
    placements = []
    for image, metadata in prepared:
        if x and x + image.width > atlas_width:
            x, y, row_height = 0, y + row_height + 1, 0
        placements.append((image, {**metadata, "x": x, "y": y, "width": image.width, "height": image.height}))
        used_width = max(used_width, x + image.width)
        row_height = max(row_height, image.height)
        x += image.width + 1
    used_height = y + row_height
    if used_height > 8192 or used_width * used_height > MAX_PIXELS:
        raise ValueError("packed atlas exceeds size limit")
    atlas = Image.new("RGBA", (used_width, used_height))
    for image, frame in placements:
        atlas.paste(image, (frame["x"], frame["y"]))

    output = Path(output_directory).resolve()
    original_paths = {}
    for source_id, source in sources.items():
        suffix = source["path"].suffix.lower() or ".bin"
        original_paths[source_id] = Path("originals") / (source["sha256"] + suffix)
    targets = [output / name for name in ("atlas.png", "atlas.json", "build-recipe.json")]
    targets += [output / path for path in original_paths.values()]
    inputs = {recipe_path, *(source["path"] for source in sources.values())}
    if any(target.resolve() in inputs for target in targets):
        raise ValueError("output would overwrite a source image or input recipe")
    if (output / "originals").is_symlink() or any(target.is_symlink() for target in targets):
        raise ValueError("output targets must not be symbolic links")
    for source_id, relative in original_paths.items():
        target = output / relative
        if target.exists() and sha256(target.read_bytes()).hexdigest() != sources[source_id]["sha256"]:
            raise ValueError("preserved original has unexpected contents")
    output.mkdir(parents=True, exist_ok=True)
    (output / "originals").mkdir(exist_ok=True)
    for source_id, relative in original_paths.items():
        if not (output / relative).exists():
            shutil.copyfile(sources[source_id]["path"], output / relative)
    archive_recipe = deepcopy(recipe)
    for source in archive_recipe["sources"]:
        source["file"] = original_paths[source["id"]].as_posix()
    metadata = {"version": 1, "image": "atlas.png", "width": used_width, "height": used_height,
                "scale": scale, "frames": [frame for _, frame in placements], "animations": animation_metadata,
                "sources": [{"id": source_id, "file": original_paths[source_id].as_posix(), "sha256": source["sha256"],
                             "width": source["image"].width, "height": source["image"].height} for source_id, source in sources.items()]}
    png = BytesIO()
    atlas.save(png, format="PNG")
    for name, data in [("atlas.png", png.getvalue()), ("atlas.json", (json.dumps(metadata, ensure_ascii=False, indent=2) + "\n").encode()),
                       ("build-recipe.json", (json.dumps(archive_recipe, ensure_ascii=False, indent=2) + "\n").encode())]:
        # Exclusive temporary files cannot truncate an input through an existing
        # hard link or stale, predictable .tmp path.
        with NamedTemporaryFile(dir=output, prefix="." + name + ".", delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(data)
        try:
            temporary.replace(output / name)
        finally:
            temporary.unlink(missing_ok=True)
    return metadata


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recipe", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    try:
        metadata = build(args.recipe, args.output)
    except (ValueError, OSError, Image.DecompressionBombError) as error:
        parser.exit(2, f"atlas build failed: {error}\n")
    print(f"Built {len(metadata['frames'])} frames, {metadata['width']}x{metadata['height']} pixels")


if __name__ == "__main__":
    main()
