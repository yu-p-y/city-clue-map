from pathlib import Path

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "static" / "demo"

SOURCES = {
    "bike": Path(
        r"D:\课程学业\劳动实践\ppt素材\部分三整理共享单车清理牛皮藓广告图片"
    )
    / "MVIMG_20261116_155259.jpg",
    "ad": Path(
        r"D:\课程学业\劳动实践\ppt素材\部分三整理共享单车清理牛皮藓广告图片"
    )
    / "MVIMG_20261116_161034.jpg",
    "garbage": Path(
        r"D:\课程学业\劳动实践\ppt素材\部分四海边清理垃圾照片及视频"
    )
    / "MVIMG_20261116_162226.jpg",
}


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name, source in SOURCES.items():
        if not source.exists():
            print(f"skip missing source: {source}")
            continue
        image = Image.open(source)
        image = ImageOps.exif_transpose(image).convert("RGB")
        image.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
        target = OUTPUT / f"{name}.jpg"
        image.save(target, "JPEG", quality=82, optimize=True)
        print(f"created {target} ({target.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
