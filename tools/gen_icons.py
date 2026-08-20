#!/usr/bin/env python3
"""Generate PNG app icons for Grow a Tree (no PIL needed — pure stdlib).

Draws a rounded emerald tile with a stylized tree: trunk + canopy of
overlapping circles, plus a subtle gradient and a ground line.

Usage:  python tools/gen_icons.py
Output: favicon-192.png, favicon-512.png, apple-touch-icon.png (180x180)
"""
import math
import os
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def make_png(width, height, pixels):
    """pixels: list of rows, each row a list of (r,g,b,a) tuples."""
    raw = b""
    for row in pixels:
        raw += b"\x00"  # filter type 0 (None)
        for r, g, b, a in row:
            raw += struct.pack("4B", r, g, b, a)
    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        c += struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        return c
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", ihdr)
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    return png


def rounded_rect_mask(w, h, radius):
    """Return True-mask for a rounded rectangle spanning the tile."""
    mask = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            # corner distance check
            cx = min(x, w - 1 - x)
            cy = min(y, h - 1 - y)
            if cx >= radius or cy >= radius:
                mask[y][x] = True
            else:
                dx = radius - cx
                dy = radius - cy
                mask[y][x] = (dx * dx + dy * dy) <= radius * radius
    return mask


def draw_icon(size):
    w = h = size
    # background gradient (emerald, dark bottom-left -> bright top-right)
    bg = [[(0, 0, 0, 0)] * w for _ in range(h)]
    mask = rounded_rect_mask(w, h, int(size * 0.22))
    c_top = (0x2E, 0xCC, 0x71)
    c_bot = (0x0E, 0x2A, 0x18)
    for y in range(h):
        t = y / (h - 1)
        for x in range(w):
            if not mask[y][x]:
                continue
            # diagonal light: brighter toward top-right
            d = (x / w) * 0.45 + (1 - y / h) * 0.55
            r = int(c_top[0] * d + c_bot[0] * (1 - d))
            g = int(c_top[1] * d + c_bot[1] * (1 - d))
            b = int(c_top[2] * d + c_bot[2] * (1 - d))
            bg[y][x] = (r, g, b, 255)

    def set4(y, x, rgb, a=255):
        if 0 <= y < h and 0 <= x < w and mask[y][x]:
            bg[y][x] = (int(rgb[0]), int(rgb[1]), int(rgb[2]), a)

    # ground line
    gy = int(h * 0.78)
    ground = (0x8D, 0x5A, 0x2B)
    for x in range(int(w * 0.14), int(w * 0.86)):
        for y in range(gy, min(h, gy + int(h * 0.06))):
            set4(y, x, ground)

    # trunk (tapered)
    trunk_c = (0x5A, 0x3A, 0x22)
    cx0 = w / 2
    trunk_w = int(size * 0.075)
    for y in range(int(h * 0.5), gy):
        t = (y - h * 0.5) / (gy - h * 0.5)
        tw = trunk_w * (1 - t * 0.25)
        for x in range(int(cx0 - tw), int(cx0 + tw) + 1):
            if 0 <= x < w and mask[y][x]:
                # simple bark shading
                shade = 1 - (abs(x - cx0) / max(tw, 1)) * 0.3
                set4(y, x, (int(trunk_c[0] * shade), int(trunk_c[1] * shade), int(trunk_c[2] * shade)))

    # canopy: cluster of circles (a few greens)
    greens = [
        (0x2E, 0xCC, 0x71), (0x27, 0xAE, 0x60), (0x1F, 0x8F, 0x4E),
        (0x3D, 0xE0, 0x82), (0x22, 0x9B, 0x58),
    ]
    blobs = [
        (0.50, 0.34, 0.30), (0.30, 0.46, 0.24), (0.70, 0.46, 0.24),
        (0.42, 0.60, 0.20), (0.58, 0.60, 0.20), (0.50, 0.22, 0.26),
        (0.26, 0.58, 0.16), (0.74, 0.58, 0.16), (0.50, 0.46, 0.22),
    ]
    for (bx, by, br) in blobs:
        px = int(bx * w)
        py = int(by * h)
        pr = int(br * size)
        for y in range(max(0, py - pr), min(h, py + pr + 1)):
            for x in range(max(0, px - pr), min(w, px + pr + 1)):
                dx = x - px
                dy = y - py
                if dx * dx + dy * dy <= pr * pr and mask[y][x]:
                    # lit top-left, shaded bottom-right
                    lum = 1 - ((dx + dy) / (pr * 2 + 1)) * 0.35
                    c = greens[(x * 7 + y * 13) % len(greens)]
                    r = min(255, int(c[0] * lum))
                    g = min(255, int(c[1] * lum))
                    b = min(255, int(c[2] * lum))
                    set4(y, x, (r, g, b))

    # soft inner shadow at the very edge for a polished look
    for y in range(h):
        for x in range(w):
            if not mask[y][x]:
                continue
            edge = min(x, w - 1 - x, y, h - 1 - y)
            if edge < int(size * 0.045):
                f = 0.25 * (1 - edge / (size * 0.045))
                r, g, b, a = bg[y][x]
                bg[y][x] = (int(r * (1 - f)), int(g * (1 - f)), int(b * (1 - f)), a)
    return bg


def write(name, size):
    png = make_png(size, size, draw_icon(size))
    path = os.path.join(OUT_DIR, name)
    with open(path, "wb") as f:
        f.write(png)
    print("wrote", path, len(png), "bytes")


if __name__ == "__main__":
    write("favicon-192.png", 192)
    write("favicon-512.png", 512)
    write("apple-touch-icon.png", 180)
