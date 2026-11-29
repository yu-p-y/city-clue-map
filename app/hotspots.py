from __future__ import annotations

import json
import math
from collections import defaultdict
from datetime import datetime, timedelta, timezone

import numpy as np
from sklearn.cluster import DBSCAN
from sqlalchemy.orm import Session

from app.models import Hotspot, HotspotSnapshot, Recommendation, Report


CATEGORY_LABELS = {
    "garbage": "垃圾堆积",
    "bike": "共享单车摆放混乱",
    "ad": "牛皮癣小广告",
    "other": "其他问题",
}
VALID_CATEGORIES = set(CATEGORY_LABELS)
VALID_STATUSES = {"pending", "verified", "processing", "resolved", "rejected", "duplicate"}
VALID_SEVERITIES = {"low", "medium", "high"}

STATUS_WEIGHTS = {
    "pending": 0.70,
    "verified": 1.00,
    "processing": 0.85,
    "resolved": 0.20,
}
SEVERITY_WEIGHTS = {"low": 0.70, "medium": 1.00, "high": 1.40}


def haversine_distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6_371_008.8
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(a))


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _report_weight(report: Report, now: datetime) -> float:
    age_days = max(0.0, (now - _as_utc(report.reported_at)).total_seconds() / 86400)
    time_weight = 0.5 ** (age_days / 14)
    status_weight = STATUS_WEIGHTS.get(report.status, 0.70)
    severity_weight = SEVERITY_WEIGHTS.get(report.severity, 1.0)
    return time_weight * status_weight * severity_weight


def _level(score: float, count: int) -> str:
    if score >= 4.0 and count >= 4:
        return "high"
    if score >= 2.2 and count >= 3:
        return "medium"
    return "low"


def _confidence(count: int, days: int, accuracy_values: list[float], statuses: list[str]) -> float:
    verified_ratio = sum(1 for item in statuses if item in {"verified", "processing"}) / max(1, count)
    median_accuracy = sorted(accuracy_values)[len(accuracy_values) // 2] if accuracy_values else 50
    accuracy_bonus = max(0.0, min(0.12, (60 - median_accuracy) / 500))
    value = 0.18 + min(0.32, count * 0.055) + min(0.18, days * 0.035)
    value += verified_ratio * 0.16 + accuracy_bonus
    return round(min(0.96, value), 2)


def _owner_for(category: str) -> str:
    return {
        "garbage": "属地街道办 / 环卫部门",
        "bike": "共享单车运营企业 / 城管部门",
        "ad": "城管部门 / 公共设施权属单位",
        "other": "属地街道办",
    }.get(category, "属地街道办")


def _recommendation(category: str, count: int, days: int, score: float, texts: str) -> tuple[str, str, str]:
    low = texts.lower()
    if category == "garbage":
        actions = ["核查垃圾桶容量与溢满情况，按样本时间分布提高清运频次。"]
        if days >= 3:
            actions.append("将该点位纳入定点巡查，评估增设垃圾桶或调整清运时段。")
        if any(word in low for word in ["海滩", "景区", "公园", "夜市", "市场", "公交站"]):
            actions.append("在客流高峰前增加巡查，评估设置分类垃圾桶和文明提示牌。")
        code = "GARBAGE-FREQUENCY"
    elif category == "bike":
        actions = ["将热区坐标和时间分布发送给共享单车运营方，要求增加清运与摆放频次。"]
        if any(word in low for word in ["公交站", "地铁", "商场", "校门", "景区", "人行道"]):
            actions.append("评估增设停车框、电子围栏或禁止停放告示牌。")
        if days >= 3:
            actions.append("将该点位加入重点巡查清单，并设置规范停放提示。")
        code = "BIKE-OPERATOR"
    elif category == "ad":
        actions = ["安排集中清除，并核实公共设施权属单位的管理责任。"]
        if days >= 3:
            actions.append("建立定期巡检和拍照留证机制，避免清理后反复张贴。")
        if any(word in low for word in ["公交站", "电线杆", "公厕", "墙体", "楼道"]):
            actions.append("评估设置便民信息栏或规范张贴区，减少随处张贴。")
        code = "AD-REMOVAL"
    else:
        actions = ["建议管理员现场核实后分派至相应责任单位。"]
        code = "GENERAL"

    priority = "high" if score >= 4.0 or count >= 6 else "medium" if score >= 2.2 else "low"
    return " ".join(actions), priority, code


def recalculate_hotspots(
    db: Session,
    window_days: int = 30,
    eps_m: float = 250,
    min_samples: int = 3,
) -> HotspotSnapshot:
    now = datetime.now(timezone.utc)
    window_start = now - timedelta(days=window_days)
    reports = (
        db.query(Report)
        .filter(
            Report.is_deleted.is_(False),
            Report.status.notin_(["rejected", "duplicate"]),
            Report.reported_at >= window_start,
        )
        .order_by(Report.reported_at.asc())
        .all()
    )

    parameters = {
        "window_days": window_days,
        "eps_m": eps_m,
        "min_samples": min_samples,
        "time_half_life_days": 14,
        "status_weights": STATUS_WEIGHTS,
        "severity_weights": SEVERITY_WEIGHTS,
    }
    snapshot = HotspotSnapshot(
        category="all",
        algorithm_version="dbscan-1.0",
        parameters_json=json.dumps(parameters, ensure_ascii=False),
        window_start=window_start,
        window_end=now,
        report_count=len(reports),
    )
    db.add(snapshot)
    db.flush()

    grouped: dict[str, list[Report]] = defaultdict(list)
    for report in reports:
        grouped[report.category].append(report)

    cluster_total = 0
    for category, category_reports in grouped.items():
        if len(category_reports) < min_samples:
            continue
        coords = np.radians(
            [[report.latitude_wgs84, report.longitude_wgs84] for report in category_reports]
        )
        labels = DBSCAN(
            eps=eps_m / 6_371_008.8,
            min_samples=min_samples,
            metric="haversine",
        ).fit_predict(coords)

        for label in sorted(set(labels)):
            if label == -1:
                continue
            members = [
                report for report, point_label in zip(category_reports, labels) if point_label == label
            ]
            weights = [_report_weight(report, now) for report in members]
            total_weight = max(0.001, sum(weights))
            center_lat = sum(report.latitude_wgs84 * weight for report, weight in zip(members, weights)) / total_weight
            center_lon = sum(report.longitude_wgs84 * weight for report, weight in zip(members, weights)) / total_weight
            radius = max(
                haversine_distance_m(center_lat, center_lon, report.latitude_wgs84, report.longitude_wgs84)
                for report in members
            )
            unique_days = len({_as_utc(report.reported_at).date() for report in members})
            accuracy_values = [
                report.location_accuracy_m
                for report in members
                if report.location_accuracy_m is not None
            ]
            statuses = [report.status for report in members]
            score = round(sum(weights), 2)
            confidence = _confidence(len(members), unique_days, accuracy_values, statuses)
            level = _level(score, len(members))
            recent = max(members, key=lambda report: _as_utc(report.reported_at))
            first = min(_as_utc(report.reported_at) for report in members)
            last = max(_as_utc(report.reported_at) for report in members)
            summary = {
                "report_ids": [report.id for report in members],
                "unique_reporting_days": unique_days,
                "representative_address": recent.address_text,
                "median_accuracy_m": sorted(accuracy_values)[len(accuracy_values) // 2]
                if accuracy_values
                else None,
                "evidence": [
                    f"{window_days}天内{len(members)}条有效线索",
                    f"覆盖{unique_days}个不同日期",
                    f"最近一次上报距分析时间约{max(0, int((now - last).total_seconds() / 86400))}天",
                ],
            }
            hotspot = Hotspot(
                snapshot_id=snapshot.id,
                category=category,
                center_latitude_wgs84=round(center_lat, 6),
                center_longitude_wgs84=round(center_lon, 6),
                radius_m=round(min(800, radius), 1),
                report_count=len(members),
                weighted_score=score,
                confidence=confidence,
                level=level,
                first_reported_at=first,
                last_reported_at=last,
                representative_report_id=recent.id,
                summary_json=json.dumps(summary, ensure_ascii=False),
            )
            db.add(hotspot)
            db.flush()
            combined_text = " ".join(
                f"{report.address_text} {report.description}" for report in members
            )
            action, priority, rule_code = _recommendation(
                category, len(members), unique_days, score, combined_text
            )
            db.add(
                Recommendation(
                    hotspot_id=hotspot.id,
                    suggested_owner=_owner_for(category),
                    priority=priority,
                    action=action,
                    evidence="；".join(summary["evidence"]),
                    confidence=round(max(0.2, confidence - 0.03), 2),
                    rule_code=rule_code,
                )
            )
            cluster_total += 1

    snapshot.cluster_count = cluster_total
    db.commit()
    db.refresh(snapshot)
    return snapshot


def latest_snapshot(db: Session) -> HotspotSnapshot | None:
    return db.query(HotspotSnapshot).order_by(HotspotSnapshot.calculated_at.desc()).first()
