#!/usr/bin/env python3
"""Build bundled CacheBite pet packages from the UI design source images."""

from __future__ import annotations

import json
import shutil
from collections import deque
from pathlib import Path

from PIL import Image

try:
    import numpy as np
    from scipy import ndimage as ndi
except ImportError:  # pragma: no cover - fallback for environments without the deps
    np = None
    ndi = None


PROJECT_ROOT = Path(__file__).resolve().parents[1]
SOURCE_ROOT = PROJECT_ROOT / "docs" / "UI-plan" / "assets" / "pet"
OUTPUT_ROOT = PROJECT_ROOT / "src-tauri" / "resources" / "pets"
# Package id -> source art directory for the v1 keyed-frame pets. v2 retired
# them all (Bite is the only bundled mascot), so nothing is built from here;
# the source art and the keying helpers stay for reference.
PET_SOURCES: dict[str, str] = {}

# Bite: a 12-column sprite sheet plus the clip manifest that came with it.
BITE_SOURCE = SOURCE_ROOT / "bite"
BITE_ID = "bite"
ICON_ROOT = PROJECT_ROOT / "src-tauri" / "icons"
# Tray "refreshing" spin: the 16px icon turned in eight 45-degree steps.
TRAY_SPIN_STEPS = 8
STATE_SOURCES = {
    "idle": "idle",
    "idle_warn": "warn",
    "idle_critical": "critical",
    "idle_exhausted": "exhausted",
}
FRAME_COUNT = 4
FRAME_DURATION_MS = 240
# Bump when regenerated frame *content* changes without renaming files, so the
# app force-reinstalls stock pets over stale installed copies (see
# store::pets::should_preserve_installed).
PACKAGE_VERSION = 1
OUTPUT_SIZE = (512, 512)


def _as_opaque_rgba(source: Path) -> Image.Image:
    with Image.open(source) as image:
        return image.convert("RGBA").resize(OUTPUT_SIZE, Image.Resampling.LANCZOS)


def _clean_opaque_frame_numpy(rgba: Image.Image) -> Image.Image:
    pixels = np.asarray(rgba, dtype=np.uint8)
    rgb = pixels[:, :, :3].astype(np.int16)
    mn = rgb.min(axis=2)
    mx = rgb.max(axis=2)
    chroma = mx - mn

    bg_candidate = (mn >= 232) & (chroma <= 10)
    labels, _ = ndi.label(bg_candidate)

    if not labels.size:
        return rgba

    edge_labels = np.unique(
        np.concatenate(
            [labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]]
        )
    )
    background = bg_candidate & np.isin(labels, edge_labels)
    fringe_zone = ndi.binary_dilation(background, iterations=2) & ~background
    fringe = fringe_zone & (mn >= 215) & (chroma <= 14)

    alpha = np.full(mn.shape, 255, dtype=np.uint8)
    alpha[background] = 0
    if fringe.any():
        alpha[fringe] = np.clip((245 - mn[fringe]) * 16, 0, 255).astype(np.uint8)

    cleaned = pixels.copy()
    cleaned[:, :, 3] = alpha
    return Image.fromarray(cleaned, "RGBA")


def _neighbor_indices(index: int, width: int, height: int) -> tuple[int, ...]:
    row, col = divmod(index, width)
    neighbors = []
    if row > 0:
        neighbors.append(index - width)
    if row + 1 < height:
        neighbors.append(index + width)
    if col > 0:
        neighbors.append(index - 1)
    if col + 1 < width:
        neighbors.append(index + 1)
    return tuple(neighbors)


def _clean_opaque_frame_fallback(rgba: Image.Image) -> Image.Image:
    width, height = rgba.size
    source_pixels = list(rgba.get_flattened_data())
    total = width * height

    def candidate_at(index: int) -> bool:
        red, green, blue, _ = source_pixels[index]
        mn = min(red, green, blue)
        chroma = max(red, green, blue) - mn
        return mn >= 232 and chroma <= 10

    bg_candidate = bytearray(total)
    for index in range(total):
        bg_candidate[index] = 1 if candidate_at(index) else 0

    background = bytearray(total)
    queue: deque[int] = deque()

    for col in range(width):
        for index in (col, (height - 1) * width + col):
            if bg_candidate[index] and not background[index]:
                background[index] = 1
                queue.append(index)

    for row in range(height):
        for index in (row * width, row * width + (width - 1)):
            if bg_candidate[index] and not background[index]:
                background[index] = 1
                queue.append(index)

    while queue:
        index = queue.popleft()
        for neighbor in _neighbor_indices(index, width, height):
            if bg_candidate[neighbor] and not background[neighbor]:
                background[neighbor] = 1
                queue.append(neighbor)

    dilated = bytearray(background)
    frontier = bytearray(background)
    for _ in range(2):
        next_frontier = bytearray(total)
        for index, is_set in enumerate(frontier):
            if not is_set:
                continue
            for neighbor in _neighbor_indices(index, width, height):
                if not dilated[neighbor]:
                    dilated[neighbor] = 1
                    next_frontier[neighbor] = 1
        frontier = next_frontier

    cleaned_pixels = []
    for index, (red, green, blue, alpha) in enumerate(source_pixels):
        if background[index]:
            cleaned_pixels.append((red, green, blue, 0))
            continue

        if dilated[index]:
            mn = min(red, green, blue)
            chroma = max(red, green, blue) - mn
            if mn >= 215 and chroma <= 14:
                cleaned_pixels.append(
                    (
                        red,
                        green,
                        blue,
                        max(0, min(255, (245 - mn) * 16)),
                    )
                )
                continue

        cleaned_pixels.append((red, green, blue, alpha))

    cleaned = Image.new("RGBA", (width, height))
    cleaned.putdata(cleaned_pixels)
    return cleaned


def clean_opaque_frame(rgba: Image.Image) -> Image.Image:
    if np is not None and ndi is not None:
        return _clean_opaque_frame_numpy(rgba)
    return _clean_opaque_frame_fallback(rgba)


def keyed_frame(source: Path) -> Image.Image:
    """Resize a source frame and clean edge-connected bright backgrounds."""
    rgba = _as_opaque_rgba(source)
    if rgba.getchannel("A").getextrema() != (255, 255):
        return rgba
    return clean_opaque_frame(rgba)


def palette_frame(image: Image.Image) -> Image.Image:
    """Quantize a bundled frame to a 256-colour palette.

    Cuts the shipped PNGs to roughly a fifth of their truecolour size with no
    visible change at pet scale (frames render at 128px). Applied only to the
    bundle output, never to the source art under docs/UI-plan.
    """
    return image.quantize(colors=256, method=Image.Quantize.FASTOCTREE)


def iter_source_frames() -> list[Path]:
    sources = []
    for source in sorted(SOURCE_ROOT.rglob("*.png")):
        relative = source.relative_to(SOURCE_ROOT).parts
        if relative[:2] == ("cat", "critical"):
            continue
        sources.append(source)
    return sources


def cleanup_source_frames() -> None:
    for source in iter_source_frames():
        keyed_frame(source).save(source, format="PNG", optimize=True)


def animation(package_id: str, state: str, source_state: str) -> dict[str, object]:
    return {
        "type": "frames",
        "frames": [
            f"frames/{package_id}_{source_state}_{index:02}.png"
            for index in range(1, FRAME_COUNT + 1)
        ],
        "frameDurationMs": FRAME_DURATION_MS,
    }


def build_package(package_id: str, source_pet: str) -> None:
    package_root = OUTPUT_ROOT / package_id
    if package_root.exists():
        shutil.rmtree(package_root)
    frames_root = package_root / "frames"
    frames_root.mkdir(parents=True)

    for state, source_state in STATE_SOURCES.items():
        sources = sorted((SOURCE_ROOT / source_pet / source_state).glob("*.png"))
        if len(sources) != FRAME_COUNT:
            raise ValueError(
                f"expected {FRAME_COUNT} PNG frames for {source_pet}/{source_state}, "
                f"found {len(sources)}"
            )
        for index, source in enumerate(sources, start=1):
            destination = frames_root / f"{package_id}_{source_state}_{index:02}.png"
            palette_frame(keyed_frame(source)).save(
                destination, format="PNG", optimize=True
            )

    manifest = {
        "id": package_id,
        "displayName": package_id.title(),
        "version": PACKAGE_VERSION,
        "defaultSize": {"width": 128, "height": 128},
        "animations": {
            state: animation(package_id, state, source_state)
            for state, source_state in STATE_SOURCES.items()
        },
        "states": {state: state for state in STATE_SOURCES},
    }
    (package_root / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )


def build_bite() -> None:
    """Slice the Bite sheet into per-frame PNGs and map every clip to them.

    The asset protocol scope only serves `pets/*/frames/*.png`, so the sheet is
    cut into files rather than shipped whole. Clip frame lists keep their
    repeats: the manifest plays a clip by walking its list.
    """
    sprite = json.loads((BITE_SOURCE / "clips.json").read_text(encoding="utf-8"))
    width, height = sprite["frameWidth"], sprite["frameHeight"]
    columns = sprite["columns"]
    package_root = OUTPUT_ROOT / BITE_ID
    if package_root.exists():
        shutil.rmtree(package_root)
    frames_root = package_root / "frames"
    frames_root.mkdir(parents=True)
    with Image.open(BITE_SOURCE / "Bite-sprites.webp") as sheet:
        rgba = sheet.convert("RGBA")
        for index in range(sprite["frameCount"]):
            left, top = (index % columns) * width, (index // columns) * height
            frame = rgba.crop((left, top, left + width, top + height))
            palette_frame(frame).save(
                frames_root / f"{BITE_ID}_{index:02}.png", format="PNG", optimize=True
            )
    animations = {
        clip: {
            "type": "frames",
            "frames": [f"frames/{BITE_ID}_{index:02}.png" for index in spec["frames"]],
            "frameDurationMs": round(1000 / spec["fps"]),
        }
        for clip, spec in sprite["clips"].items()
    }
    manifest = {
        "id": BITE_ID,
        "displayName": "Bite",
        "version": PACKAGE_VERSION,
        "defaultSize": {"width": 128, "height": 128},
        "animations": animations,
        "states": {
            "idle": "idle",
            "idle_warn": "warn",
            "idle_critical": "critical",
            "idle_exhausted": "critical",
            "sleep": "sleep",
            "dragging": "drag",
        },
    }
    # LF on every platform: the repo pins JSON to LF (.gitattributes, Prettier),
    # and `write_text` would emit CRLF on Windows.
    with open(
        package_root / "manifest.json", "w", encoding="utf-8", newline="\n"
    ) as out:
        out.write(json.dumps(manifest, indent=2) + "\n")


def build_tray_icons() -> None:
    """Copy the 16px tray icon and render its eight-step refresh spin."""
    with Image.open(BITE_SOURCE / "tray-16.png") as icon:
        rgba = icon.convert("RGBA")
        rgba.save(ICON_ROOT / "tray-bite-16.png", format="PNG", optimize=True)
        for step in range(TRAY_SPIN_STEPS):
            turned = rgba.rotate(-step * 360 / TRAY_SPIN_STEPS, Image.Resampling.BICUBIC)
            turned.save(
                ICON_ROOT / f"tray-bite-spin-{step}.png", format="PNG", optimize=True
            )


def main() -> None:
    for package_id, source_pet in PET_SOURCES.items():
        build_package(package_id, source_pet)
    build_bite()
    build_tray_icons()


if __name__ == "__main__":
    main()
