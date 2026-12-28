#!/usr/bin/env python3
"""Generate boutique PWA & Apple touch icons for Tattoos by Helen."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Tuple

from PIL import Image, ImageDraw, ImageFont

# Palette
BG_IVORY = (250, 248, 245, 255)       # #FAF8F5
BG_CENTER = (255, 253, 249, 255)      # subtle luminous center
BG_EDGE = (242, 236, 229, 255)        # gentle warm linen edge
ROSEWOOD = (166, 143, 136, 255)       # #A68F88
ROSEWOOD_SOFT = (166, 143, 136, 150)
EVERGREEN = (36, 75, 60, 255)         # #244B3C
EVERGREEN_SOFT = (36, 75, 60, 210)
INK_WARM = (44, 41, 38, 255)          # #2C2926

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "icons"

FONT_CANDIDATES = [
    ("/System/Library/Fonts/Supplemental/Didot.ttc", 0),
    ("/System/Library/Fonts/Supplemental/Georgia.ttf", 0),
    ("/System/Library/Fonts/Supplemental/Times New Roman.ttf", 0),
    ("/System/Library/Fonts/Times.ttc", 0),
    ("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf", 0),
]

SIZES = (180, 192, 512)
MASTER_SIZE = 1024


def load_serif_font(pixel_size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path_str, index in FONT_CANDIDATES:
        path = Path(path_str)
        if path.exists():
            try:
                return ImageFont.truetype(str(path), size=pixel_size, index=index)
            except OSError:
                continue
    return ImageFont.load_default()


def build_ivory_canvas(size: int) -> Image.Image:
    """Create a warm #FAF8F5 ivory canvas with a whisper-subtle radial glow."""
    img = Image.new("RGBA", (size, size), BG_IVORY)
    px = img.load()
    cx = cy = size * 0.5
    max_r = size * 0.72
    for y in range(size):
        dy = y - cy
        for x in range(size):
            dx = x - cx
            t = min(1.0, math.hypot(dx, dy) / max_r)
            # Smooth easing so center stays clean #FAF8F5/#FFFDF9
            u = t * t
            r = int(round(BG_CENTER[0] * (1.0 - u) + BG_EDGE[0] * u))
            g = int(round(BG_CENTER[1] * (1.0 - u) + BG_EDGE[1] * u))
            b = int(round(BG_CENTER[2] * (1.0 - u) + BG_EDGE[2] * u))
            px[x, y] = (r, g, b, 255)
    return img


def bezier_point(
    p0: Tuple[float, float],
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    p3: Tuple[float, float],
    t: float,
) -> Tuple[float, float]:
    mt = 1.0 - t
    x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
    y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
    return (x, y)


def draw_leaf(
    draw: ImageDraw.ImageDraw,
    base: Tuple[float, float],
    angle_rad: float,
    length: float,
    width: float,
    outline: Tuple[int, int, int, int],
    fill: Tuple[int, int, int, int],
    stroke: int,
) -> None:
    """Draw a slender botanical fine-line leaf with delicate center vein."""
    ca = math.cos(angle_rad)
    sa = math.sin(angle_rad)

    def to_world(lx: float, ly: float) -> Tuple[float, float]:
        return (base[0] + lx * ca - ly * sa, base[1] + lx * sa + ly * ca)

    steps = 22
    upper = []
    lower = []
    for i in range(steps + 1):
        t = i / steps
        upper.append(
            to_world(
                *bezier_point(
                    (0, 0),
                    (length * 0.28, -width),
                    (length * 0.72, -width * 0.85),
                    (length, 0),
                    t,
                )
            )
        )
        lower.append(
            to_world(
                *bezier_point(
                    (0, 0),
                    (length * 0.28, width),
                    (length * 0.72, width * 0.85),
                    (length, 0),
                    t,
                )
            )
        )

    polygon = upper + list(reversed(lower[1:-1]))
    draw.polygon(polygon, fill=fill)
    draw.line(upper, fill=outline, width=stroke, joint="curve")
    draw.line(lower, fill=outline, width=stroke, joint="curve")

    # Fine central vein
    vein_end = to_world(length * 0.80, 0)
    draw.line([base, vein_end], fill=outline, width=max(2, stroke // 2))


def draw_botanical_flourish(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    span: float,
    direction: int,
    stroke: int,
) -> None:
    """Draw a graceful mirrored botanical leaf sprig above (direction=-1) or below (+1)."""
    # Delicate curving stems radiating left and right from center dot
    for side in (-1, 1):
        p0 = (cx, cy)
        p1 = (cx + side * span * 0.32, cy - direction * span * 0.08)
        p2 = (cx + side * span * 0.68, cy + direction * span * 0.06)
        p3 = (cx + side * span, cy - direction * span * 0.14)
        stem_pts = [bezier_point(p0, p1, p2, p3, i / 30) for i in range(31)]
        draw.line(stem_pts, fill=ROSEWOOD, width=max(3, stroke - 1), joint="curve")

        # Outer terminal leaf
        tip_ang = math.atan2(stem_pts[-1][1] - stem_pts[-4][1], stem_pts[-1][0] - stem_pts[-4][0])
        draw_leaf(
            draw,
            stem_pts[-1],
            tip_ang,
            length=span * 0.29,
            width=span * 0.105,
            outline=EVERGREEN,
            fill=(36, 75, 60, 32),
            stroke=max(3, stroke - 1),
        )

        # Pair of side leaves along stem
        for t, ang_offset, leaf_len, leaf_w in (
            (0.42, -0.58 * side * direction, span * 0.27, span * 0.095),
            (0.72, 0.52 * side * direction, span * 0.24, span * 0.088),
        ):
            anchor = bezier_point(p0, p1, p2, p3, t)
            ahead = bezier_point(p0, p1, p2, p3, min(1.0, t + 0.06))
            tangent = math.atan2(ahead[1] - anchor[1], ahead[0] - anchor[0])
            draw_leaf(
                draw,
                anchor,
                tangent + ang_offset,
                length=leaf_len,
                width=leaf_w,
                outline=EVERGREEN,
                fill=(36, 75, 60, 26),
                stroke=max(3, stroke - 1),
            )

        # Tiny dusty-rosewood berry bud nestled by inner leaf
        bud_pt = bezier_point(p0, p1, p2, p3, 0.26)
        br = span * 0.032
        by = bud_pt[1] + direction * span * 0.085
        draw.ellipse(
            [bud_pt[0] - br, by - br, bud_pt[0] + br, by + br],
            fill=ROSEWOOD,
        )

    # Center blossom / diamond sprig accent
    leaf_up = -math.pi / 2 if direction < 0 else math.pi / 2
    draw_leaf(
        draw,
        (cx, cy),
        leaf_up,
        length=span * 0.28,
        width=span * 0.09,
        outline=ROSEWOOD,
        fill=(166, 143, 136, 36),
        stroke=max(3, stroke - 1),
    )

    dr = span * 0.038
    draw.ellipse([cx - dr, cy - dr, cx + dr, cy + dr], fill=EVERGREEN)


def render_master_icon() -> Image.Image:
    s = MASTER_SIZE
    img = build_ivory_canvas(s)
    overlay = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    cx = cy = s * 0.5

    # Delicate double fine-line medallion border kept cleanly inside maskable safe zone (r <= 0.40s)
    outer_r = s * 0.392
    inner_r = s * 0.366
    draw.ellipse(
        [cx - outer_r, cy - outer_r, cx + outer_r, cy + outer_r],
        outline=ROSEWOOD,
        width=7,
    )
    draw.ellipse(
        [cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r],
        outline=EVERGREEN,
        width=4,
    )

    # Subtle outer corner diamond accents at horizontal equator on the inner ring
    for side in (-1, 1):
        dx = cx + side * inner_r
        r_dot = 7
        draw.polygon(
            [
                (dx, cy - r_dot * 1.3),
                (dx + r_dot, cy),
                (dx, cy + r_dot * 1.3),
                (dx - r_dot, cy),
            ],
            fill=ROSEWOOD,
        )

    # Graceful botanical leaf flourishes above and below the monogram
    draw_botanical_flourish(draw, cx, s * 0.285, span=s * 0.145, direction=-1, stroke=4)
    draw_botanical_flourish(draw, cx, s * 0.715, span=s * 0.145, direction=1, stroke=4)

    # Classical serif monogram "H" centered precisely via ink bounding box
    font = load_serif_font(int(s * 0.42))
    glyph = "H"
    bbox = draw.textbbox((0, 0), glyph, font=font)
    gw = bbox[2] - bbox[0]
    gh = bbox[3] - bbox[1]
    tx = cx - gw / 2 - bbox[0]
    ty = cy - gh / 2 - bbox[1]

    # Subtle warm rosewood shadow offset for letterpress depth
    draw.text((tx + 2, ty + 3), glyph, font=font, fill=(166, 143, 136, 55))
    draw.text((tx, ty), glyph, font=font, fill=EVERGREEN)

    # Fine rosewood horizontal hairlines flanking the H waist
    rule_w = s * 0.055
    rule_gap = gw * 0.5 + s * 0.035
    for side in (-1, 1):
        x0 = cx + side * rule_gap
        x1 = cx + side * (rule_gap + rule_w)
        draw.line([(x0, cy), (x1, cy)], fill=ROSEWOOD_SOFT, width=3)

    # Tiny accent dots flanking rules
    dot_r = 4
    for side in (-1, 1):
        dx = cx + side * (rule_gap + rule_w + 14)
        draw.ellipse([dx - dot_r, cy - dot_r, dx + dot_r, cy + dot_r], fill=EVERGREEN_SOFT)

    return Image.alpha_composite(img, overlay).convert("RGB")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    master = render_master_icon()
    for size in SIZES:
        resized = master.resize((size, size), Image.Resampling.LANCZOS)
        out_path = OUT_DIR / f"icon-{size}.png"
        resized.save(out_path, format="PNG", optimize=True)
        print(f"Generated {out_path} ({size}x{size})")


if __name__ == "__main__":
    main()
