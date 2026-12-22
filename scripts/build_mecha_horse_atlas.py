#!/usr/bin/env python3
"""
Build a unified, normalized 4x4 mecha horse sprite atlas from 4 horizontal 4-frame PNG sheets.

Features:
- Strips faint stray alpha noise (alpha <= threshold).
- Removes the bottom-right semi-transparent white AI watermark without touching opaque muzzle pixels.
- Splits each sheet horizontally using transparent alpha-column gaps (with equal-split width/cols fallback).
- Crops every frame to its tight alpha bounding box.
- Normalizes all 16 frames with ONE uniform global scale factor into identical cells.
- Aligns every frame using bottom-center pivot so hooves/belly share one baseline.
- Exports a clean WebP atlas and accompanying JSON metadata manifest.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any

from PIL import Image

SHEET_ORDER = ["run", "boost", "meteor_hit", "stunned"]
DEFAULT_CONFIG_RELATIVE = Path("assets") / "horse racing" / "sprite" / "horse-sprite-config.json"


def parse_args() -> argparse.Namespace:
    repo_root = Path(__file__).resolve().parent.parent
    local_config = repo_root / DEFAULT_CONFIG_RELATIVE
    default_config = (
        local_config
        if local_config.exists()
        else repo_root / "assets" / "horse racing" / "mecha-horse-atlas.json"
    )
    parser = argparse.ArgumentParser(description="Slice and pack mecha horse sprite sheets into a clean 4x4 atlas.")
    parser.add_argument("--config", type=Path, default=default_config, help="Path to input sprite config JSON.")
    parser.add_argument(
        "--input-dir",
        type=Path,
        default=repo_root / "assets" / "horse racing" / "sprite",
        help="Directory containing mecha_*.png source sheets.",
    )
    parser.add_argument(
        "--output-atlas",
        type=Path,
        default=repo_root / "assets" / "horse racing" / "mecha-horse-atlas.webp",
        help="Output WebP atlas file path.",
    )
    parser.add_argument(
        "--output-meta",
        type=Path,
        default=repo_root / "assets" / "horse racing" / "mecha-horse-atlas.json",
        help="Output atlas metadata JSON path.",
    )
    parser.add_argument("--cell-w", type=int, default=256, help="Normalized cell width in pixels.")
    parser.add_argument("--cell-h", type=int, default=224, help="Normalized cell height in pixels.")
    parser.add_argument("--pad-x", type=int, default=8, help="Horizontal cell padding on each side.")
    parser.add_argument("--pad-top", type=int, default=8, help="Top cell padding.")
    parser.add_argument("--pad-bottom", type=int, default=8, help="Bottom cell padding (baseline inset).")
    parser.add_argument("--alpha-threshold", type=int, default=12, help="Alpha threshold for noise filtering and splitting.")
    parser.add_argument("--webp-quality", type=int, default=92, help="WebP encoding quality (0-100).")
    return parser.parse_args()


def resolve_sheet_path(sheet_file: str, input_dir: Path, repo_root: Path) -> Path:
    basename = os.path.basename(sheet_file)
    candidate_in_dir = input_dir / basename
    if candidate_in_dir.exists():
        return candidate_in_dir
    candidate_rel = repo_root / sheet_file
    if candidate_rel.exists():
        return candidate_rel
    candidate_direct = Path(sheet_file)
    if candidate_direct.exists():
        return candidate_direct
    raise FileNotFoundError(f"Could not find sprite sheet '{sheet_file}' in '{input_dir}' or '{repo_root}'.")


def clean_sheet_image(im: Image.Image, alpha_threshold: int) -> tuple[Image.Image, dict[str, int]]:
    """Remove faint alpha noise and bottom-right semi-transparent white AI watermark."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    pixels = rgba.load()

    noise_removed = 0
    watermark_removed = 0

    wm_x0 = max(0, w - 160)
    wm_y0 = max(0, h - 160)

    for y in range(h):
        in_wm_y = y >= wm_y0
        for x in range(w):
            r, g, b, a = pixels[x, y]
            if a == 0:
                continue
            if a <= alpha_threshold:
                pixels[x, y] = (0, 0, 0, 0)
                noise_removed += 1
                continue
            if in_wm_y and x >= wm_x0 and r >= 248 and g >= 248 and b >= 248 and a < 210:
                pixels[x, y] = (0, 0, 0, 0)
                watermark_removed += 1

    return rgba, {"noisePixelsRemoved": noise_removed, "watermarkPixelsRemoved": watermark_removed}


def split_horizontal_frames(
    rgba: Image.Image, cols: int, alpha_threshold: int
) -> tuple[str, list[tuple[int, int, int, int]]]:
    """Split a horizontal sprite sheet by transparent alpha-column gaps with equal-split fallback."""
    w, h = rgba.size
    alpha_bytes = rgba.getchannel("A").tobytes()
    col_max = [0] * w
    for y in range(h):
        row_off = y * w
        row = alpha_bytes[row_off : row_off + w]
        for x, val in enumerate(row):
            if val > col_max[x]:
                col_max[x] = val

    min_run_width = max(16, w // (cols * 16))
    runs: list[tuple[int, int]] = []
    in_run = False
    start_x = 0
    for x, val in enumerate(col_max):
        if val > alpha_threshold and not in_run:
            start_x = x
            in_run = True
        elif val <= alpha_threshold and in_run:
            if x - start_x >= min_run_width:
                runs.append((start_x, x))
            in_run = False
    if in_run and (w - start_x) >= min_run_width:
        runs.append((start_x, w))

    if len(runs) == cols:
        return "alpha-gap", [(x0, 0, x1, h) for x0, x1 in runs]

    # Fallback: equal width division
    boxes = [
        (round(i * w / cols), 0, round((i + 1) * w / cols), h)
        for i in range(cols)
    ]
    return "equal-split-fallback", boxes


def crop_tight_alpha(frame_im: Image.Image, alpha_threshold: int) -> tuple[Image.Image, tuple[int, int, int, int]]:
    mask = frame_im.getchannel("A").point(lambda p: 255 if p > alpha_threshold else 0)
    bbox = mask.getbbox()
    if bbox is None:
        return frame_im.copy(), (0, 0, frame_im.width, frame_im.height)
    return frame_im.crop(bbox), bbox


def main() -> int:
    args = parse_args()
    repo_root = Path(__file__).resolve().parent.parent

    if not args.config.exists():
        print(f"ERROR: Config file not found: {args.config}", file=sys.stderr)
        return 1

    with args.config.open("r", encoding="utf-8") as fh:
        raw_cfg: dict[str, Any] = json.load(fh)

    sheets_cfg: dict[str, Any] = raw_cfg.get("sheets") or {}
    ordered_names = [name for name in SHEET_ORDER if name in sheets_cfg]
    for extra in sheets_cfg:
        if extra not in ordered_names:
            ordered_names.append(extra)

    if not ordered_names:
        print("ERROR: No sheets defined in config JSON.", file=sys.stderr)
        return 1

    cols = max(int(sheets_cfg[name].get("cols", 4)) for name in ordered_names)
    rows = len(ordered_names)

    # Pass 1: clean, split, and tight-crop all frames to find global max dimensions
    sliced_rows: list[tuple[str, dict[str, Any], list[dict[str, Any]]]] = []
    slice_report: dict[str, Any] = {}
    max_w = 1
    max_h = 1

    for row_idx, state_name in enumerate(ordered_names):
        spec = sheets_cfg[state_name]
        sheet_cols = int(spec.get("cols", cols))
        sheet_path = resolve_sheet_path(spec["file"], args.input_dir, repo_root)
        print(f"Processing [{row_idx}] {state_name}: {sheet_path}")

        with Image.open(sheet_path) as src_im:
            src_size = src_im.size
            cleaned_im, clean_stats = clean_sheet_image(src_im, args.alpha_threshold)

        method, col_boxes = split_horizontal_frames(cleaned_im, sheet_cols, args.alpha_threshold)
        print(f"  -> split method: {method} ({len(col_boxes)} frames), cleaned={clean_stats}")

        frames_data: list[dict[str, Any]] = []
        frame_reports: list[dict[str, Any]] = []
        for col_idx, (sx0, sy0, sx1, sy1) in enumerate(col_boxes):
            strip = cleaned_im.crop((sx0, sy0, sx1, sy1))
            cropped, local_bbox = crop_tight_alpha(strip, args.alpha_threshold)
            cw, ch = cropped.size
            if cw > max_w:
                max_w = cw
            if ch > max_h:
                max_h = ch
            abs_bbox = [
                sx0 + local_bbox[0],
                sy0 + local_bbox[1],
                sx0 + local_bbox[2],
                sy0 + local_bbox[3],
            ]
            frames_data.append(
                {
                    "col": col_idx,
                    "image": cropped,
                    "rawBox": [sx0, sy0, sx1, sy1],
                    "tightBbox": abs_bbox,
                    "tightSize": [cw, ch],
                }
            )
            frame_reports.append(
                {
                    "frame": col_idx,
                    "rawColumnRange": [sx0, sx1],
                    "tightBbox": abs_bbox,
                    "rawSize": [cw, ch],
                }
            )

        sliced_rows.append((state_name, spec, frames_data))
        slice_report[state_name] = {
            "sourceFile": os.path.basename(sheet_path),
            "sourceSize": list(src_size),
            "method": method,
            "cleanStats": clean_stats,
            "frames": frame_reports,
        }

    # Pass 2: compute uniform global scale factor and composite onto 4x4 atlas
    avail_w = args.cell_w - 2 * args.pad_x
    avail_h = args.cell_h - args.pad_top - args.pad_bottom
    if avail_w <= 0 or avail_h <= 0:
        print("ERROR: Padding leaves no space inside normalized cell.", file=sys.stderr)
        return 1

    scale = min(avail_w / max_w, avail_h / max_h)
    baseline_y = args.cell_h - args.pad_bottom
    atlas_w = args.cell_w * cols
    atlas_h = args.cell_h * rows
    atlas = Image.new("RGBA", (atlas_w, atlas_h), (0, 0, 0, 0))

    print(f"Global max tight frame: {max_w}x{max_h} -> uniform scale: {scale:.6f}")
    print(f"Atlas canvas: {atlas_w}x{atlas_h} ({cols}x{rows} cells of {args.cell_w}x{args.cell_h}), baselineY={baseline_y}")

    states_meta: dict[str, Any] = {}
    for row_idx, (state_name, spec, frames_data) in enumerate(sliced_rows):
        row_report = slice_report[state_name]["frames"]
        for item, report_item in zip(frames_data, row_report):
            col_idx = item["col"]
            crop_im: Image.Image = item["image"]
            new_w = max(1, round(crop_im.width * scale))
            new_h = max(1, round(crop_im.height * scale))
            resized = crop_im.resize((new_w, new_h), Image.Resampling.LANCZOS)

            cell_x = col_idx * args.cell_w
            cell_y = row_idx * args.cell_h
            dx = cell_x + round((args.cell_w - new_w) / 2)
            dy = cell_y + baseline_y - new_h
            atlas.alpha_composite(resized, (dx, dy))

            report_item["scaledSize"] = [new_w, new_h]
            report_item["atlasPlacement"] = [dx, dy, dx + new_w, dy + new_h]
            report_item["cellBottomMargin"] = args.cell_h - (dy - cell_y + new_h)

        # Build clean state metadata matching the state machine schema
        state_entry: dict[str, Any] = {
            "row": row_idx,
            "fps": spec.get("fps", 8),
        }
        if "introFrames" in spec or "loopFrames" in spec:
            state_entry["introFrames"] = list(spec.get("introFrames", [0, 1]))
            state_entry["loopFrames"] = list(spec.get("loopFrames", [2, 3]))
            state_entry["loop"] = True
        else:
            state_entry["frames"] = list(range(len(frames_data)))
            state_entry["loop"] = bool(spec.get("loop", True))
        if "next" in spec:
            state_entry["next"] = spec["next"]
        states_meta[state_name] = state_entry

    # Save outputs
    args.output_atlas.parent.mkdir(parents=True, exist_ok=True)
    args.output_meta.parent.mkdir(parents=True, exist_ok=True)

    atlas.save(args.output_atlas, format="WEBP", quality=args.webp_quality, method=6)
    atlas_bytes = args.output_atlas.stat().st_size

    try:
        atlas_rel = args.output_atlas.resolve().relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        atlas_rel = args.output_atlas.as_posix()

    pivot_x = round(args.cell_w / 2)
    pivot_y = baseline_y
    meta = {
        "atlas": atlas_rel,
        "width": atlas_w,
        "height": atlas_h,
        "cols": cols,
        "rows": rows,
        "cellWidth": args.cell_w,
        "cellHeight": args.cell_h,
        "anchor": raw_cfg.get("anchor", "bottom-center"),
        "pivot": {
            "x": pivot_x,
            "y": pivot_y,
            "u": pivot_x / args.cell_w,
            "v": pivot_y / args.cell_h,
        },
        "baselineY": baseline_y,
        "scale": round(scale, 8),
        "globalMaxTightSize": [max_w, max_h],
        "sliceMode": raw_cfg.get("sliceMode", "alpha-gap-split-then-normalize-cells"),
        "states": states_meta,
        "sliceReport": slice_report,
    }

    with args.output_meta.open("w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2)
        fh.write("\n")

    print(f"Saved atlas: {args.output_atlas} ({atlas_bytes:,} bytes)")
    print(f"Saved metadata: {args.output_meta}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
