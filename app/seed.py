from __future__ import annotations

import io
import os
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image, ImageDraw
from sqlalchemy.orm import Session

from app.db import ROOT_DIR, SessionLocal
from app.hotspots import recalculate_hotspots
from app.images import StoredImage, process_image_bytes, process_local_image
from app.models import AdminUser, AuditEvent, Report, ReportMedia, ReportStatusHistory
from app.security import hash_password


DEMO_SOURCE_DIRS = {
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

DEMO_COLORS = {
    "garbage": (191, 101, 51),
    "bike": (36, 109, 95),
    "ad": (201, 139, 51),
}


def ensure_admin(db: Session) -> AdminUser:
    username = os.getenv("ADMIN_USERNAME", "admin")
    password = os.getenv("ADMIN_PASSWORD", "city2026")
    admin = db.query(AdminUser).filter(AdminUser.username == username).first()
    if admin is None:
        admin = AdminUser(
            username=username,
            password_hash=hash_password(password),
            is_active=True,
        )
        db.add(admin)
        db.commit()
        db.refresh(admin)
    return admin


def _fallback_demo_image(category: str) -> bytes:
    color = DEMO_COLORS.get(category, (60, 90, 105))
    image = Image.new("RGB", (1200, 800), (238, 242, 239))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 520, 1200, 800), fill=(196, 201, 194))
    draw.rectangle((0, 0, 1200, 70), fill=(24, 44, 51))
    for index in range(7):
        x = 140 + index * 150
        height = 120 + (index % 3) * 50
        draw.rectangle((x, 520 - height, x + 78, 520), fill=color)
        draw.rectangle((x + 12, 540 - height, x + 30, 560 - height), fill=(245, 225, 173))
    draw.ellipse((420, 250, 780, 610), fill=color)
    output = io.BytesIO()
    image.save(output, format="JPEG", quality=84)
    return output.getvalue()


def _demo_media(db: Session) -> dict[str, StoredImage]:
    cache: dict[str, StoredImage] = {}
    for category, preferred_path in DEMO_SOURCE_DIRS.items():
        local_demo = ROOT_DIR / "static" / "demo" / f"{category}.jpg"
        source = local_demo if local_demo.exists() else preferred_path
        if source.exists():
            stored = process_local_image(source)
        else:
            stored = process_image_bytes(_fallback_demo_image(category))
        cache[category] = stored
    return cache


def _category_clusters() -> list[dict]:
    return [
        {
            "category": "garbage",
            "center": (39.9191, 119.6261),
            "count": 9,
            "addresses": [
                "金梦海湾海滩东段",
                "金梦海湾沙滩入口",
                "滨海步道东侧",
                "海滩公共垃圾桶旁",
            ],
            "description": "沙滩边缘发现塑料包装和烟头，垃圾桶周边有散落垃圾。",
        },
        {
            "category": "garbage",
            "center": (39.9381, 119.6004),
            "count": 6,
            "addresses": [
                "海港区人民广场东侧",
                "人民广场公交站北侧",
                "广场绿化带边缘",
            ],
            "description": "人流较大区域垃圾清运不及时，纸杯和包装袋集中在休息区。",
        },
        {
            "category": "bike",
            "center": (39.9357, 119.5948),
            "count": 8,
            "addresses": [
                "河北大街公交站西侧",
                "商场南门人行道",
                "河北大街共享单车停放点",
            ],
            "description": "共享单车占用盲道和人行道，车辆倒伏并影响行人通行。",
        },
        {
            "category": "bike",
            "center": (39.9470, 119.6090),
            "count": 6,
            "addresses": [
                "学校南门东侧",
                "校园外公交站",
                "校门口非机动车停放区",
            ],
            "description": "放学时段共享单车集中堆放，停车框容量不足。",
        },
        {
            "category": "ad",
            "center": (39.9343, 119.5988),
            "count": 7,
            "addresses": [
                "公交站候车亭立柱",
                "商场外侧电线杆",
                "公共厕所外墙",
            ],
            "description": "公交站和电线杆上出现重复张贴的小广告，清理后再次出现。",
        },
        {
            "category": "ad",
            "center": (39.9215, 119.6195),
            "count": 6,
            "addresses": [
                "滨海步道公共设施",
                "景区停车场围栏",
                "海滩入口指示牌",
            ],
            "description": "景区入口公共设施上有多处违规张贴广告。",
        },
    ]


def seed_demo_data(db: Session, *, force: bool = False) -> None:
    if not force and db.query(Report).count() > 0:
        return

    rng = random.Random(42)
    media_cache = _demo_media(db)
    now = datetime.now(timezone.utc)
    created_reports: list[Report] = []

    for cluster in _category_clusters():
        center_lat, center_lon = cluster["center"]
        for index in range(cluster["count"]):
            jitter_lat = rng.uniform(-0.00075, 0.00075)
            jitter_lon = rng.uniform(-0.0010, 0.0010)
            days_ago = rng.uniform(0.3, 27.5)
            status_roll = rng.random()
            if status_roll > 0.92:
                status = "resolved"
            elif status_roll > 0.70:
                status = "processing"
            elif status_roll > 0.42:
                status = "verified"
            else:
                status = "pending"
            severity = rng.choices(["low", "medium", "high"], weights=[2, 5, 3])[0]
            report = Report(
                public_code=f"DEMO-{cluster['category'][:2].upper()}-{len(created_reports) + 1:03d}",
                category=cluster["category"],
                description=cluster["description"],
                severity=severity,
                status=status,
                latitude_wgs84=center_lat + jitter_lat,
                longitude_wgs84=center_lon + jitter_lon,
                location_accuracy_m=round(rng.uniform(8, 38), 1),
                location_source="gps",
                address_text=cluster["addresses"][index % len(cluster["addresses"])],
                reported_at=now - timedelta(days=days_ago),
                is_demo=True,
            )
            stored = media_cache[cluster["category"]]
            report.media.append(
                ReportMedia(
                    storage_path=stored.storage_path,
                    thumbnail_path=stored.thumbnail_path,
                    width=stored.width,
                    height=stored.height,
                    size_bytes=stored.size_bytes,
                    sha256=stored.sha256,
                )
            )
            db.add(report)
            created_reports.append(report)

    if created_reports:
        created_reports[3].status = "resolved"
        created_reports[4].status = "rejected"
        created_reports[8].status = "duplicate"

    # A few isolated reports show why a single point should not become a high-confidence hotspot.
    noise_points = [
        ("garbage", 39.9292, 119.5821, "建设大街东段绿化带"),
        ("bike", 39.9502, 119.5892, "社区北门非机动车区"),
        ("ad", 39.9280, 119.6120, "城市道路配电箱"),
    ]
    for category, lat, lon, address in noise_points:
        report = Report(
            public_code=f"DEMO-{category[:2].upper()}-N{len(created_reports) + 1:02d}",
            category=category,
            description="孤立线索，样本不足，暂不构成高置信热区。",
            severity="medium",
            status="pending",
            latitude_wgs84=lat,
            longitude_wgs84=lon,
            location_accuracy_m=28,
            location_source="map_pin",
            address_text=address,
            reported_at=now - timedelta(days=rng.uniform(1, 12)),
            is_demo=True,
        )
        stored = media_cache[category]
        report.media.append(
            ReportMedia(
                storage_path=stored.storage_path,
                thumbnail_path=stored.thumbnail_path,
                width=stored.width,
                height=stored.height,
                size_bytes=stored.size_bytes,
                sha256=stored.sha256,
            )
        )
        db.add(report)
        created_reports.append(report)

    db.commit()
    if len(created_reports) > 8:
        created_reports[5].duplicate_of_report_id = created_reports[0].id
        created_reports[8].duplicate_of_report_id = created_reports[0].id
        db.commit()
    for report in created_reports:
        if report.status != "pending":
            db.add(
                ReportStatusHistory(
                    report_id=report.id,
                    from_status="pending",
                    to_status=report.status,
                    note="演示数据自动生成的状态记录",
                )
            )
    db.add(
        AuditEvent(
            actor_type="system",
            action="seed_demo_data",
            entity_type="report",
            entity_id=None,
            detail_json=f'{{"reports": {len(created_reports)}}}',
        )
    )
    db.commit()
    recalculate_hotspots(db)


def bootstrap_database() -> None:
    with SessionLocal() as db:
        ensure_admin(db)
        if os.getenv("SEED_DEMO", "true").lower() in {"1", "true", "yes"}:
            seed_demo_data(db)
