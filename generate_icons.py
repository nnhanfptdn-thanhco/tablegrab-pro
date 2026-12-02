#!/usr/bin/env python3
"""Generate crisp 32-bit RGBA PNG icons (16, 48, 128) for TableGrab Pro.

Uses Python standard library only (zlib, struct, pathlib).
"""

from __future__ import annotations

import struct
import sys
import zlib
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def make_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def encode_rgba_png(width: int, height: int, pixels: list[tuple[int, int, int, int]]) -> bytes:
    """Encode flat list of RGBA tuples into a valid PNG byte stream."""
    raw_rows = bytearray()
    for y in range(height):
        raw_rows.append(0)  # Filter type 0 (None)
        row_start = y * width
        for x in range(width):
            r, g, b, a = pixels[row_start + x]
            raw_rows.extend((r, g, b, a))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), level=9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + make_chunk(b"IHDR", ihdr)
        + make_chunk(b"IDAT", idat)
        + make_chunk(b"IEND", b"")
    )


def blend_pixel(
    bg: tuple[int, int, int, int],
    fg: tuple[int, int, int, int],
) -> tuple[int, int, int, int]:
    fa = fg[3] / 255.0
    ba = bg[3] / 255.0
    out_a = fa + ba * (1.0 - fa)
    if out_a <= 0:
        return (0, 0, 0, 0)
    r = int(round((fg[0] * fa + bg[0] * ba * (1.0 - fa)) / out_a))
    g = int(round((fg[1] * fa + bg[1] * ba * (1.0 - fa)) / out_a))
    b = int(round((fg[2] * fa + bg[2] * ba * (1.0 - fa)) / out_a))
    return (r, g, b, int(round(out_a * 255)))


def render_icon(size: int) -> bytes:
    """Render an indigo-to-emerald rounded badge with a crisp white table grid."""
    pixels: list[tuple[int, int, int, int]] = []
    radius = size * 0.22
    pad = size * 0.04
    inner_min = pad
    inner_max = size - pad

    # Table grid box inside the badge
    gx0 = size * 0.22
    gx1 = size * 0.78
    gy0 = size * 0.24
    gy1 = size * 0.76
    stroke = max(1.0, size * 0.065)

    # Grid lines inside the table
    header_y = gy0 + (gy1 - gy0) * 0.34
    row2_y = gy0 + (gy1 - gy0) * 0.67
    col_x = gx0 + (gx1 - gx0) * 0.44

    for y in range(size):
        py = y + 0.5
        for x in range(size):
            px = x + 0.5

            # Rounded rectangle signed distance for outer badge
            cx = min(max(px, inner_min + radius), inner_max - radius)
            cy = min(max(py, inner_min + radius), inner_max - radius)
            dist = ((px - cx) ** 2 + (py - cy) ** 2) ** 0.5 - radius

            if dist > 0.75:
                pixels.append((0, 0, 0, 0))
                continue

            alpha = 255 if dist < -0.75 else int(round(max(0.0, min(1.0, 0.5 - dist / 1.5)) * 255))

            # Smooth diagonal gradient from indigo (#4f46e5) to emerald (#10b981)
            t = max(0.0, min(1.0, (px + py) / (2.0 * size)))
            bg_r = int(round(79 + (16 - 79) * t))
            bg_g = int(round(70 + (185 - 70) * t))
            bg_b = int(round(229 + (129 - 229) * t))
            color = (bg_r, bg_g, bg_b, alpha)

            # Draw crisp white table frame and internal dividers
            in_bounds = gx0 <= px <= gx1 and gy0 <= py <= gy1
            if in_bounds and alpha > 10:
                is_border = (
                    abs(px - gx0) <= stroke * 0.65
                    or abs(px - gx1) <= stroke * 0.65
                    or abs(py - gy0) <= stroke * 0.65
                    or abs(py - gy1) <= stroke * 0.65
                )
                is_header_band = gy0 <= py <= header_y
                is_row2 = abs(py - row2_y) <= stroke * 0.48
                is_col = abs(px - col_x) <= stroke * 0.48

                if is_border:
                    color = blend_pixel(color, (255, 255, 255, 250))
                elif is_header_band:
                    color = blend_pixel(color, (255, 255, 255, 225))
                elif is_row2 or is_col:
                    color = blend_pixel(color, (255, 255, 255, 210))
                else:
                    color = blend_pixel(color, (255, 255, 255, 42))

            pixels.append(color)

    return encode_rgba_png(size, size, pixels)


def verify_png(path: Path, expected_size: int) -> tuple[int, int]:
    data = path.read_bytes()
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError(f"{path} is not a valid PNG signature")
    width, height = struct.unpack(">II", data[16:24])
    if (width, height) != (expected_size, expected_size):
        raise ValueError(f"{path} dimensions {(width, height)} != {(expected_size, expected_size)}")
    return width, height


def main() -> int:
    icons_dir = Path(__file__).resolve().parent / "extension" / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)

    for size in (16, 48, 128):
        out_path = icons_dir / f"icon{size}.png"
        out_path.write_bytes(render_icon(size))
        w, h = verify_png(out_path, size)
        print(f"Generated and verified {out_path.name}: {w}x{h} ({out_path.stat().st_size} bytes)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
