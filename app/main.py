from __future__ import annotations

import csv
import hashlib
import io
import json
import secrets
import time
from collections import Counter, defaultdict
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from openpyxl import Workbook
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.db import STATIC_DIR, UPLOAD_DIR, get_db, init_db
from app.hotspots import (
    CATEGORY_LABELS,
    VALID_CATEGORIES,
    VALID_SEVERITIES,
    VALID_STATUSES,
    haversine_distance_m,
    latest_snapshot,
    recalculate_hotspots,
)
from app.images import ImageValidationError, StoredImage, process_upload, remove_stored_image
from app.models import (
    AdminUser,
    AuditEvent,
    Hotspot,
    HotspotSnapshot,
    Recommendation,
    Report,
    ReportMedia,
    ReportStatusHistory,
    utcnow,
)
from app.security import create_token, verify_password, verify_token
from app.seed import bootstrap_database


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    bootstrap_database()
    yield


app = FastAPI(
    title="共建共享美好城市・城市共治线索地图",
    description="劳动实践城市问题线索上报、空间热点分析与处置建议平台",
    version="1.0.0",
    lifespan=lifespan,
)

STATIC_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")


security_scheme = HTTPBearer(auto_error=False)
RATE_BUCKETS: dict[str, list[float]] = defaultdict(list)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class StatusUpdate(BaseModel):
    status: Literal["pending", "verified", "processing", "resolved", "rejected", "duplicate"]
    note: str = Field(default="", max_length=1000)


class ReportPatch(BaseModel):
    description: str | None = Field(default=None, max_length=2000)
    severity: Literal["low", "medium", "high"] | None = None
    duplicate_of_report_id: int | None = None


class RecommendationUpdate(BaseModel):
    status: Literal["suggested", "accepted", "ignored", "completed"]
    note: str = Field(default="", max_length=500)


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat()


def _media_url(path: str) -> str:
    return f"/{path.lstrip('/')}"


def _first_media(report: Report) -> ReportMedia | None:
    return report.media[0] if report.media else None


def _serialize_media(media: ReportMedia) -> dict:
    return {
        "id": media.id,
        "url": _media_url(media.storage_path),
        "thumbnail_url": _media_url(media.thumbnail_path),
        "width": media.width,
        "height": media.height,
        "mime_type": media.mime_type,
    }


def _public_report(report: Report, *, include_coordinates: bool = False) -> dict:
    media = [_serialize_media(item) for item in report.media]
    payload = {
        "public_code": report.public_code,
        "category": report.category,
        "category_label": CATEGORY_LABELS.get(report.category, report.category),
        "description": report.description,
        "severity": report.severity,
        "status": report.status,
        "address_text": report.address_text,
        "reported_at": _iso(report.reported_at),
        "created_at": _iso(report.created_at),
        "is_demo": report.is_demo,
        "media": media,
        "thumbnail_url": media[0]["thumbnail_url"] if media else None,
    }
    if include_coordinates:
        payload["latitude"] = report.latitude_wgs84
        payload["longitude"] = report.longitude_wgs84
        payload["location_accuracy_m"] = report.location_accuracy_m
    return payload


def _admin_report(report: Report, *, details: bool = False) -> dict:
    media = [_serialize_media(item) for item in report.media]
    payload = {
        **_public_report(report, include_coordinates=True),
        "id": report.id,
        "possible_duplicate_of": report.duplicate_of_report_id,
        "media": media,
    }
    if details:
        payload["history"] = [
            {
                "id": item.id,
                "from_status": item.from_status,
                "to_status": item.to_status,
                "note": item.note,
                "created_at": _iso(item.created_at),
            }
            for item in report.history
        ]
    return payload


def _client_key(request: Request, device_id: str | None) -> str:
    raw = f"{request.client.host if request.client else 'unknown'}|{device_id or ''}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _enforce_rate_limit(key: str, limit: int = 5, window_seconds: int = 600) -> None:
    now = time.time()
    bucket = [stamp for stamp in RATE_BUCKETS[key] if now - stamp < window_seconds]
    if len(bucket) >= limit:
        raise HTTPException(status_code=429, detail="提交过于频繁，请稍后再试")
    bucket.append(now)
    RATE_BUCKETS[key] = bucket


def _get_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(security_scheme),
    db: Session = Depends(get_db),
) -> AdminUser:
    if credentials is None:
        raise HTTPException(status_code=401, detail="请先登录管理后台")
    username = verify_token(credentials.credentials)
    if username is None:
        raise HTTPException(status_code=401, detail="登录已过期，请重新登录")
    admin = db.query(AdminUser).filter(AdminUser.username == username, AdminUser.is_active.is_(True)).first()
    if admin is None:
        raise HTTPException(status_code=401, detail="管理员账号不可用")
    return admin


def _audit(
    db: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: int | None,
    actor_type: str = "admin",
    actor_id_hash: str | None = None,
    detail: dict | None = None,
) -> None:
    db.add(
        AuditEvent(
            actor_type=actor_type,
            actor_id_hash=actor_id_hash,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            detail_json=json.dumps(detail or {}, ensure_ascii=False),
        )
    )


def _report_query(db: Session, *, category: str | None, status: str | None, q: str | None):
    query = db.query(Report).filter(Report.is_deleted.is_(False))
    if category:
        query = query.filter(Report.category == category)
    if status:
        query = query.filter(Report.status == status)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Report.public_code.ilike(like),
                Report.address_text.ilike(like),
                Report.description.ilike(like),
            )
        )
    return query


def _build_stats(db: Session, *, include_rejected: bool = False) -> dict:
    query = db.query(Report).filter(Report.is_deleted.is_(False))
    if not include_rejected:
        query = query.filter(Report.status != "rejected")
    reports = query.all()
    category_counts = {category: 0 for category in CATEGORY_LABELS}
    status_counts = {status: 0 for status in VALID_STATUSES}
    for report in reports:
        category_counts[report.category] = category_counts.get(report.category, 0) + 1
        status_counts[report.status] = status_counts.get(report.status, 0) + 1

    daily: dict[str, int] = {}
    today = datetime.now(timezone.utc).date()
    for offset in range(29, -1, -1):
        daily[(today - timedelta(days=offset)).isoformat()] = 0
    for report in reports:
        value = report.reported_at
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        key = value.astimezone(timezone.utc).date().isoformat()
        if key in daily:
            daily[key] += 1

    snapshot = latest_snapshot(db)
    hotspot_count = (
        db.query(Hotspot).filter(Hotspot.snapshot_id == snapshot.id).count() if snapshot else 0
    )
    return {
        "total_reports": len(reports),
        "pending_reports": status_counts.get("pending", 0),
        "verified_reports": status_counts.get("verified", 0),
        "processing_reports": status_counts.get("processing", 0),
        "resolved_reports": status_counts.get("resolved", 0),
        "hotspot_count": hotspot_count,
        "category_counts": category_counts,
        "category_labels": CATEGORY_LABELS,
        "status_counts": status_counts,
        "daily_counts": [{"date": key, "count": value} for key, value in daily.items()],
        "sample_note": "统计基于公众上报线索，不代表城市问题总量。",
    }


@app.get("/", include_in_schema=False)
def index_page():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/admin", include_in_schema=False)
def admin_page():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
def health():
    return {"status": "ok", "time": datetime.now(timezone.utc).isoformat()}


@app.post("/api/reports", status_code=201)
async def create_report(
    request: Request,
    category: str = Form(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    description: str = Form(default=""),
    severity: str = Form(default="medium"),
    location_accuracy_m: float | None = Form(default=None),
    location_source: str = Form(default="map_pin"),
    address_text: str = Form(default=""),
    reported_at: str = Form(default=""),
    images: list[UploadFile] = File(...),
    device_id: str | None = Header(default=None, alias="X-Device-Id"),
    db: Session = Depends(get_db),
):
    if category not in VALID_CATEGORIES:
        raise HTTPException(status_code=422, detail="线索类型无效")
    if severity not in VALID_SEVERITIES:
        raise HTTPException(status_code=422, detail="严重程度无效")
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise HTTPException(status_code=422, detail="经纬度超出有效范围")
    if not images or len(images) > 3:
        raise HTTPException(status_code=422, detail="每次需要上传 1 至 3 张照片")
    if len(description) > 2000 or len(address_text) > 255:
        raise HTTPException(status_code=422, detail="文字内容过长")

    actor_key = _client_key(request, device_id)
    _enforce_rate_limit(actor_key)
    parsed_reported_at = utcnow()
    if reported_at.strip():
        try:
            parsed_reported_at = datetime.fromisoformat(reported_at.replace("Z", "+00:00"))
            if parsed_reported_at.tzinfo is None:
                parsed_reported_at = parsed_reported_at.replace(tzinfo=timezone.utc)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="上报时间格式不正确") from exc

    stored_images: list[StoredImage] = []
    try:
        for upload in images:
            stored_images.append(await process_upload(upload))
    except ImageValidationError as exc:
        for stored in stored_images:
            remove_stored_image(stored)
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception:
        for stored in stored_images:
            remove_stored_image(stored)
        raise

    duplicates = (
        db.query(Report)
        .filter(
            Report.category == category,
            Report.is_deleted.is_(False),
            Report.status.notin_(["rejected", "duplicate"]),
            Report.reported_at >= parsed_reported_at - timedelta(hours=24),
        )
        .all()
    )
    possible_duplicate = None
    for existing in duplicates:
        distance = haversine_distance_m(
            latitude,
            longitude,
            existing.latitude_wgs84,
            existing.longitude_wgs84,
        )
        if distance <= 50:
            possible_duplicate = existing
            break

    public_code = f"QS-{datetime.now(timezone.utc):%y%m%d}-{secrets.token_hex(2).upper()}"
    report = Report(
        public_code=public_code,
        category=category,
        description=description.strip(),
        severity=severity,
        status="pending",
        latitude_wgs84=latitude,
        longitude_wgs84=longitude,
        location_accuracy_m=location_accuracy_m,
        location_source=location_source if location_source in {"gps", "map_pin", "manual"} else "map_pin",
        address_text=address_text.strip(),
        reported_at=parsed_reported_at,
        device_hash=actor_key,
        duplicate_of_report_id=possible_duplicate.id if possible_duplicate else None,
    )
    for stored in stored_images:
        report.media.append(
            ReportMedia(
                storage_path=stored.storage_path,
                thumbnail_path=stored.thumbnail_path,
                mime_type=stored.mime_type,
                width=stored.width,
                height=stored.height,
                size_bytes=stored.size_bytes,
                sha256=stored.sha256,
            )
        )
    db.add(report)
    db.flush()
    db.add(
        ReportStatusHistory(
            report_id=report.id,
            from_status=None,
            to_status="pending",
            note="公众上报",
        )
    )
    _audit(
        db,
        action="create_report",
        entity_type="report",
        entity_id=report.id,
        actor_type="public",
        actor_id_hash=actor_key,
        detail={"category": category, "possible_duplicate": bool(possible_duplicate)},
    )
    db.commit()
    db.refresh(report)
    return {
        "report": _public_report(report),
        "duplicate_warning": bool(possible_duplicate),
        "duplicate_of": possible_duplicate.public_code if possible_duplicate else None,
        "message": "线索已提交，等待管理员核实",
    }


@app.get("/api/reports/{public_code}")
def get_public_report(public_code: str, db: Session = Depends(get_db)):
    report = (
        db.query(Report)
        .filter(
            Report.public_code == public_code,
            Report.is_deleted.is_(False),
            Report.status != "rejected",
        )
        .first()
    )
    if report is None:
        raise HTTPException(status_code=404, detail="未找到该线索")
    return _public_report(report)


@app.get("/api/public/map-points")
def public_map_points(db: Session = Depends(get_db)):
    reports = (
        db.query(Report)
        .filter(
            Report.is_deleted.is_(False),
            Report.status.notin_(["rejected", "duplicate"]),
        )
        .order_by(Report.reported_at.desc())
        .limit(500)
        .all()
    )
    return [
        {
            "id": report.id,
            "category": report.category,
            "status": report.status,
            "latitude": round(report.latitude_wgs84, 3),
            "longitude": round(report.longitude_wgs84, 3),
            "address_text": report.address_text,
            "reported_at": _iso(report.reported_at),
            "is_demo": report.is_demo,
            "thumbnail_url": _media_url(report.media[0].thumbnail_path) if report.media else None,
        }
        for report in reports
    ]


@app.get("/api/public/stats")
def public_stats(db: Session = Depends(get_db)):
    return _build_stats(db)


@app.get("/api/public/hotspots")
def public_hotspots(db: Session = Depends(get_db)):
    snapshot = latest_snapshot(db)
    if snapshot is None:
        return {"snapshot": None, "hotspots": []}
    hotspots = (
        db.query(Hotspot)
        .filter(Hotspot.snapshot_id == snapshot.id)
        .order_by(Hotspot.weighted_score.desc())
        .all()
    )
    hotspot_ids = [hotspot.id for hotspot in hotspots]
    recommendation_map: dict[int, Recommendation] = {}
    if hotspot_ids:
        recommendation_rows = (
            db.query(Recommendation)
            .filter(Recommendation.hotspot_id.in_(hotspot_ids))
            .order_by(Recommendation.priority.desc())
            .all()
        )
        for item in recommendation_rows:
            recommendation_map.setdefault(item.hotspot_id, item)
    return {
        "snapshot": {
            "id": snapshot.id,
            "calculated_at": _iso(snapshot.calculated_at),
            "parameters": json.loads(snapshot.parameters_json),
            "cluster_count": snapshot.cluster_count,
            "report_count": snapshot.report_count,
        },
        "hotspots": [
            {
                "id": hotspot.id,
                "category": hotspot.category,
                "category_label": CATEGORY_LABELS.get(hotspot.category, hotspot.category),
                "latitude": round(hotspot.center_latitude_wgs84, 3),
                "longitude": round(hotspot.center_longitude_wgs84, 3),
                "radius_m": hotspot.radius_m,
                "report_count": hotspot.report_count,
                "weighted_score": hotspot.weighted_score,
                "confidence": hotspot.confidence,
                "level": hotspot.level,
                "first_reported_at": _iso(hotspot.first_reported_at),
                "last_reported_at": _iso(hotspot.last_reported_at),
                "summary": json.loads(hotspot.summary_json),
                "recommendation": (
                    {
                        "suggested_owner": recommendation_map[hotspot.id].suggested_owner,
                        "priority": recommendation_map[hotspot.id].priority,
                        "action": recommendation_map[hotspot.id].action,
                    }
                    if hotspot.id in recommendation_map
                    else None
                ),
            }
            for hotspot in hotspots
        ],
    }


@app.post("/api/admin/login")
def admin_login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    admin = db.query(AdminUser).filter(AdminUser.username == payload.username).first()
    if admin is None or not admin.is_active or not verify_password(payload.password, admin.password_hash):
        raise HTTPException(status_code=401, detail="账号或密码错误")
    admin.last_login_at = utcnow()
    _audit(
        db,
        action="admin_login",
        entity_type="admin_user",
        entity_id=admin.id,
        actor_type="admin",
        actor_id_hash=hashlib.sha256(payload.username.encode("utf-8")).hexdigest()[:32],
    )
    db.commit()
    return {
        "access_token": create_token(admin.username),
        "token_type": "bearer",
        "username": admin.username,
        "expires_in": 8 * 3600,
    }


@app.get("/api/admin/reports")
def admin_reports(
    category: str | None = Query(default=None),
    status: str | None = Query(default=None),
    q: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=20, ge=1, le=100),
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    query = _report_query(db, category=category, status=status, q=q)
    total = query.count()
    reports = (
        query.order_by(Report.reported_at.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )
    return {
        "items": [_admin_report(report) for report in reports],
        "total": total,
        "page": page,
        "per_page": per_page,
    }


@app.get("/api/admin/reports/{report_id}")
def admin_report_detail(
    report_id: int,
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    report = db.query(Report).filter(Report.id == report_id, Report.is_deleted.is_(False)).first()
    if report is None:
        raise HTTPException(status_code=404, detail="线索不存在")
    return _admin_report(report, details=True)


@app.patch("/api/admin/reports/{report_id}/status")
def update_report_status(
    report_id: int,
    payload: StatusUpdate,
    admin: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    report = db.query(Report).filter(Report.id == report_id, Report.is_deleted.is_(False)).first()
    if report is None:
        raise HTTPException(status_code=404, detail="线索不存在")
    old_status = report.status
    if old_status != payload.status:
        report.status = payload.status
        report.updated_at = utcnow()
        db.add(
            ReportStatusHistory(
                report_id=report.id,
                from_status=old_status,
                to_status=payload.status,
                admin_user_id=admin.id,
                note=payload.note.strip(),
            )
        )
        _audit(
            db,
            action="update_report_status",
            entity_type="report",
            entity_id=report.id,
            detail={"from": old_status, "to": payload.status, "note": payload.note},
        )
        db.commit()
        db.refresh(report)
    return _admin_report(report, details=True)


@app.patch("/api/admin/reports/{report_id}")
def patch_report(
    report_id: int,
    payload: ReportPatch,
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    report = db.query(Report).filter(Report.id == report_id, Report.is_deleted.is_(False)).first()
    if report is None:
        raise HTTPException(status_code=404, detail="线索不存在")
    changes: dict[str, object] = {}
    if payload.description is not None:
        report.description = payload.description.strip()
        changes["description"] = report.description
    if payload.severity is not None:
        report.severity = payload.severity
        changes["severity"] = payload.severity
    if payload.duplicate_of_report_id is not None:
        report.duplicate_of_report_id = payload.duplicate_of_report_id
        changes["duplicate_of_report_id"] = payload.duplicate_of_report_id
    report.updated_at = utcnow()
    _audit(
        db,
        action="patch_report",
        entity_type="report",
        entity_id=report.id,
        detail=changes,
    )
    db.commit()
    db.refresh(report)
    return _admin_report(report, details=True)


@app.delete("/api/admin/reports/{report_id}", status_code=204)
def soft_delete_report(
    report_id: int,
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    report = db.query(Report).filter(Report.id == report_id, Report.is_deleted.is_(False)).first()
    if report is None:
        raise HTTPException(status_code=404, detail="线索不存在")
    report.is_deleted = True
    report.updated_at = utcnow()
    _audit(db, action="soft_delete_report", entity_type="report", entity_id=report.id)
    db.commit()
    return Response(status_code=204)


@app.post("/api/admin/hotspots/recalculate")
def recalculate_admin_hotspots(
    window_days: int = Query(default=30, ge=7, le=180),
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    snapshot = recalculate_hotspots(db, window_days=window_days)
    _audit(
        db,
        action="recalculate_hotspots",
        entity_type="hotspot_snapshot",
        entity_id=snapshot.id,
        detail={"window_days": window_days, "cluster_count": snapshot.cluster_count},
    )
    db.commit()
    return {
        "snapshot_id": snapshot.id,
        "cluster_count": snapshot.cluster_count,
        "report_count": snapshot.report_count,
        "calculated_at": _iso(snapshot.calculated_at),
    }


def _hotspot_payload(hotspot: Hotspot, recommendations: list[Recommendation]) -> dict:
    summary = json.loads(hotspot.summary_json or "{}")
    return {
        "id": hotspot.id,
        "category": hotspot.category,
        "category_label": CATEGORY_LABELS.get(hotspot.category, hotspot.category),
        "latitude": hotspot.center_latitude_wgs84,
        "longitude": hotspot.center_longitude_wgs84,
        "radius_m": hotspot.radius_m,
        "report_count": hotspot.report_count,
        "weighted_score": hotspot.weighted_score,
        "confidence": hotspot.confidence,
        "level": hotspot.level,
        "first_reported_at": _iso(hotspot.first_reported_at),
        "last_reported_at": _iso(hotspot.last_reported_at),
        "summary": summary,
        "recommendations": [
            {
                "id": item.id,
                "suggested_owner": item.suggested_owner,
                "priority": item.priority,
                "action": item.action,
                "evidence": item.evidence,
                "confidence": item.confidence,
                "status": item.status,
                "rule_code": item.rule_code,
            }
            for item in recommendations
        ],
    }


@app.get("/api/admin/hotspots")
def admin_hotspots(
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    snapshot = latest_snapshot(db)
    if snapshot is None:
        return {"snapshot": None, "hotspots": []}
    hotspots = (
        db.query(Hotspot)
        .filter(Hotspot.snapshot_id == snapshot.id)
        .order_by(Hotspot.weighted_score.desc())
        .all()
    )
    hotspot_ids = [hotspot.id for hotspot in hotspots]
    recommendations = (
        db.query(Recommendation).filter(Recommendation.hotspot_id.in_(hotspot_ids)).all()
        if hotspot_ids
        else []
    )
    grouped: dict[int, list[Recommendation]] = defaultdict(list)
    for recommendation in recommendations:
        grouped[recommendation.hotspot_id].append(recommendation)
    return {
        "snapshot": {
            "id": snapshot.id,
            "algorithm_version": snapshot.algorithm_version,
            "parameters": json.loads(snapshot.parameters_json),
            "window_start": _iso(snapshot.window_start),
            "window_end": _iso(snapshot.window_end),
            "calculated_at": _iso(snapshot.calculated_at),
            "cluster_count": snapshot.cluster_count,
            "report_count": snapshot.report_count,
        },
        "hotspots": [
            _hotspot_payload(hotspot, grouped.get(hotspot.id, []))
            for hotspot in hotspots
        ],
    }


@app.patch("/api/admin/recommendations/{recommendation_id}")
def update_recommendation(
    recommendation_id: int,
    payload: RecommendationUpdate,
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    recommendation = db.query(Recommendation).filter(Recommendation.id == recommendation_id).first()
    if recommendation is None:
        raise HTTPException(status_code=404, detail="建议不存在")
    recommendation.status = payload.status
    recommendation.updated_at = utcnow()
    _audit(
        db,
        action="update_recommendation",
        entity_type="recommendation",
        entity_id=recommendation.id,
        detail={"status": payload.status, "note": payload.note},
    )
    db.commit()
    return {
        "id": recommendation.id,
        "status": recommendation.status,
        "updated_at": _iso(recommendation.updated_at),
    }


@app.get("/api/admin/stats")
def admin_stats(_: AdminUser = Depends(_get_admin), db: Session = Depends(get_db)):
    return _build_stats(db, include_rejected=True)


@app.get("/api/admin/export.csv")
def export_csv(
    category: str | None = Query(default=None),
    status: str | None = Query(default=None),
    q: str | None = Query(default=None),
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    reports = _report_query(db, category=category, status=status, q=q).order_by(Report.reported_at.desc()).all()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["编号", "类型", "状态", "严重程度", "地址", "纬度", "经度", "上报时间", "照片", "演示数据"])
    for report in reports:
        writer.writerow(
            [
                report.public_code,
                CATEGORY_LABELS.get(report.category, report.category),
                report.status,
                report.severity,
                report.address_text,
                report.latitude_wgs84,
                report.longitude_wgs84,
                _iso(report.reported_at),
                _media_url(report.media[0].storage_path) if report.media else "",
                "是" if report.is_demo else "否",
            ]
        )
    content = "\ufeff" + output.getvalue()
    return StreamingResponse(
        iter([content]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="city-clues.csv"'},
    )


@app.get("/api/admin/export.xlsx")
def export_xlsx(
    category: str | None = Query(default=None),
    status: str | None = Query(default=None),
    q: str | None = Query(default=None),
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    reports = _report_query(db, category=category, status=status, q=q).order_by(Report.reported_at.desc()).all()
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "线索统计"
    headers = ["编号", "类型", "状态", "严重程度", "地址", "纬度", "经度", "上报时间", "照片", "演示数据"]
    sheet.append(headers)
    for report in reports:
        sheet.append(
            [
                report.public_code,
                CATEGORY_LABELS.get(report.category, report.category),
                report.status,
                report.severity,
                report.address_text,
                report.latitude_wgs84,
                report.longitude_wgs84,
                _iso(report.reported_at),
                _media_url(report.media[0].storage_path) if report.media else "",
                "是" if report.is_demo else "否",
            ]
        )
    for column in sheet.columns:
        width = min(40, max(12, max(len(str(cell.value or "")) for cell in column) + 2))
        sheet.column_dimensions[column[0].column_letter].width = width
    output = io.BytesIO()
    workbook.save(output)
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="city-clues.xlsx"'},
    )


@app.get("/api/admin/audit-events")
def audit_events(
    limit: int = Query(default=50, ge=1, le=200),
    _: AdminUser = Depends(_get_admin),
    db: Session = Depends(get_db),
):
    events = db.query(AuditEvent).order_by(AuditEvent.created_at.desc()).limit(limit).all()
    return [
        {
            "id": event.id,
            "actor_type": event.actor_type,
            "action": event.action,
            "entity_type": event.entity_type,
            "entity_id": event.entity_id,
            "detail": json.loads(event.detail_json or "{}"),
            "created_at": _iso(event.created_at),
        }
        for event in events
    ]
