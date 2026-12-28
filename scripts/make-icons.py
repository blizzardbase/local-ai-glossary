#!/usr/bin/env python3
"""Write the PWA icons as PNGs with no image library.

A small hand rolled PNG writer: zlib and struct are both in the standard
library, so this needs nothing installed. The mark is a dark academic red
ground with a lighter square opening, matching the header mark in the app.
"""
import pathlib
import struct
import sys
import zlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "icons"

GROUND = (26, 24, 22)      # near black paper
INK = (138, 31, 31)        # the accent red
PAPER = (250, 249, 247)


def png(width, height, pixels):
    """pixels: list of rows, each a list of (r,g,b)."""
    raw = b"".join(
        b"\x00" + b"".join(bytes(px) for px in row) for row in pixels
    )

    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def draw(size, inset_ratio):
    """Rounded red plate on dark ground, with a paper coloured square cut out.

    inset_ratio pads the artwork so a maskable icon survives being cropped to
    a circle by Android.
    """
    pad = int(size * inset_ratio)
    plate0, plate1 = pad, size - pad
    plate = plate1 - plate0
    radius = int(plate * 0.22)

    # the opening: a square hole in the upper left of the plate
    hole0 = plate0 + int(plate * 0.24)
    hole1 = plate0 + int(plate * 0.56)

    # the bar: a thick stroke along the bottom of the plate
    bar_y0 = plate0 + int(plate * 0.68)
    bar_y1 = plate0 + int(plate * 0.80)
    bar_x0 = plate0 + int(plate * 0.24)
    bar_x1 = plate0 + int(plate * 0.76)

    rows = []
    for y in range(size):
        row = []
        for x in range(size):
            inside = plate0 <= x < plate1 and plate0 <= y < plate1
            if inside and radius:
                # knock the corners off
                cx = None
                if x < plate0 + radius and y < plate0 + radius:
                    cx, cy = plate0 + radius, plate0 + radius
                elif x >= plate1 - radius and y < plate0 + radius:
                    cx, cy = plate1 - radius - 1, plate0 + radius
                elif x < plate0 + radius and y >= plate1 - radius:
                    cx, cy = plate0 + radius, plate1 - radius - 1
                elif x >= plate1 - radius and y >= plate1 - radius:
                    cx, cy = plate1 - radius - 1, plate1 - radius - 1
                if cx is not None and (x - cx) ** 2 + (y - cy) ** 2 > radius * radius:
                    inside = False
            if not inside:
                row.append(GROUND)
                continue
            if hole0 <= x < hole1 and hole0 <= y < hole1:
                row.append(PAPER)
            elif bar_x0 <= x < bar_x1 and bar_y0 <= y < bar_y1:
                row.append(PAPER)
            else:
                row.append(INK)
        rows.append(row)
    return rows


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = [
        ("icon-180.png", 180, 0.06),
        ("icon-192.png", 192, 0.06),
        ("icon-512.png", 512, 0.06),
        ("maskable-512.png", 512, 0.18),
    ]
    for name, size, inset in jobs:
        data = png(size, size, draw(size, inset))
        (OUT / name).write_bytes(data)
        print("wrote %s  %d x %d  %d bytes" % (name, size, size, len(data)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
