from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "static" / "demo" / "city-map.png"
FONT_PATH = Path(r"C:\Windows\Fonts\msyh.ttc")


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = [
        Path(r"C:\Windows\Fonts\msyhbd.ttc") if bold else FONT_PATH,
        FONT_PATH,
        Path(r"C:\Windows\Fonts\simhei.ttf"),
    ]
    for candidate in candidates:
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default()


def draw_road(draw: ImageDraw.ImageDraw, points: list[tuple[int, int]], width: int) -> None:
    draw.line(points, fill=(192, 201, 195), width=width + 5, joint="curve")
    draw.line(points, fill=(250, 251, 248), width=width, joint="curve")


def label(
    draw: ImageDraw.ImageDraw,
    xy: tuple[int, int],
    text: str,
    size: int = 22,
    color: tuple[int, int, int] = (61, 78, 77),
    pill: bool = False,
) -> None:
    image_font = font(size, bold=size >= 24)
    box = draw.textbbox((0, 0), text, font=image_font)
    width = box[2] - box[0]
    height = box[3] - box[1]
    if pill:
        draw.rounded_rectangle(
            (xy[0] - 9, xy[1] - 5, xy[0] + width + 9, xy[1] + height + 8),
            radius=7,
            fill=(255, 255, 255, 225),
            outline=(215, 224, 218),
        )
    draw.text(xy, text, font=image_font, fill=color)


def main() -> None:
    random.seed(18)
    width, height = 1800, 1200
    image = Image.new("RGB", (width, height), (233, 238, 234))
    draw = ImageDraw.Draw(image, "RGBA")

    # Urban blocks.
    for row in range(8):
        for col in range(10):
            x = 80 + col * 155 + random.randint(-8, 8)
            y = 80 + row * 120 + random.randint(-6, 6)
            w = 120 + random.randint(-10, 18)
            h = 82 + random.randint(-8, 15)
            fill = random.choice([(225, 231, 224), (229, 234, 225), (222, 229, 224)])
            draw.rounded_rectangle((x, y, x + w, y + h), radius=4, fill=fill)

    # Parks.
    draw.rounded_rectangle((100, 500, 360, 720), radius=26, fill=(204, 224, 198, 190))
    draw.rounded_rectangle((1110, 150, 1330, 330), radius=24, fill=(204, 224, 198, 180))
    draw.rounded_rectangle((1380, 540, 1570, 690), radius=20, fill=(204, 224, 198, 175))

    # Coast and sea.
    coastline = [
        (1650, 0),
        (1605, 110),
        (1580, 250),
        (1540, 390),
        (1500, 520),
        (1510, 650),
        (1570, 790),
        (1660, 920),
        (1800, 980),
        (1800, 0),
    ]
    draw.polygon(coastline, fill=(201, 220, 227))
    draw.line(coastline[1:-2], fill=(154, 190, 202), width=5, joint="curve")
    for offset in range(35, 260, 38):
        draw.arc((1490 + offset, 510, 1800 + offset, 1000), 205, 325, fill=(175, 205, 214), width=2)

    # Main roads with outlines.
    draw_road(draw, [(0, 280), (260, 292), (560, 270), (860, 304), (1210, 292), (1600, 330)], 18)
    draw_road(draw, [(0, 650), (280, 635), (620, 660), (940, 630), (1250, 650), (1660, 700)], 20)
    draw_road(draw, [(250, 0), (280, 180), (305, 410), (320, 650), (340, 900), (380, 1200)], 18)
    draw_road(draw, [(760, 0), (748, 210), (770, 420), (760, 690), (790, 980), (820, 1200)], 18)
    draw_road(draw, [(1210, 0), (1190, 220), (1220, 430), (1200, 670), (1240, 930), (1260, 1200)], 16)
    draw_road(draw, [(0, 950), (310, 930), (640, 960), (1020, 930), (1380, 955), (1660, 1010)], 16)

    # Secondary roads.
    for x in [120, 450, 650, 900, 1040, 1350, 1500]:
        draw.line((x, 40, x + random.randint(-30, 30), 1160), fill=(248, 250, 247), width=7)
    for y in [180, 410, 520, 780, 850, 1080]:
        draw.line((40, y, 1620, y + random.randint(-30, 30)), fill=(248, 250, 247), width=7)

    # Rail line and subtle city features.
    rail_points = [(0, 1080), (260, 1070), (520, 1090), (820, 1068), (1120, 1084), (1430, 1060), (1650, 1088)]
    draw.line(rail_points, fill=(144, 155, 151), width=4)
    for start in range(20, 1650, 42):
        segment = next(
            (
                (a, b)
                for a, b in zip(rail_points, rail_points[1:])
                if a[0] <= start <= b[0]
            ),
            None,
        )
        if segment:
            a, b = segment
            ratio = (start - a[0]) / max(1, b[0] - a[0])
            y = a[1] + ratio * (b[1] - a[1])
            draw.line((start, y - 5, start + 5, y + 5), fill=(144, 155, 151), width=2)

    # Landmarks.
    draw.ellipse((600, 628, 662, 690), fill=(228, 217, 185), outline=(188, 170, 123), width=3)
    draw.rectangle((1010, 258, 1090, 315), fill=(224, 218, 197), outline=(185, 177, 155), width=2)
    draw.rectangle((1335, 760, 1388, 828), fill=(224, 218, 197), outline=(185, 177, 155), width=2)

    # Labels.
    label(draw, (930, 38), "海港区", 38, (47, 75, 68))
    label(draw, (550, 700), "人民广场", 24, (58, 77, 72), True)
    label(draw, (705, 310), "河北大街", 20, (105, 119, 114), True)
    label(draw, (820, 650), "建设大街", 18, (108, 122, 117), True)
    label(draw, (1005, 370), "校园片区", 21, (58, 77, 72), True)
    label(draw, (1435, 710), "滨海步道", 20, (45, 91, 105), True)
    label(draw, (1320, 915), "金梦海湾", 27, (45, 91, 105), True)
    label(draw, (1610, 490), "渤 海", 30, (92, 139, 154), True)
    label(draw, (80, 820), "城市绿地", 18, (63, 96, 62))
    label(draw, (1115, 350), "城市公园", 17, (63, 96, 62))
    label(draw, (50, 1110), "示意底图 · 经纬度仍使用 WGS84", 16, (124, 134, 130))

    # Fine block outlines to add map texture.
    for x in range(30, 1600, 52):
        for y in range(30, 1180, 52):
            if (x + y) % 3 == 0:
                draw.point((x, y), fill=(205, 214, 208, 80))

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    image.save(OUTPUT, "PNG", optimize=True)
    print(f"created {OUTPUT} ({OUTPUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
