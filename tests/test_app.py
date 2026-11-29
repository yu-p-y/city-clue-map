from __future__ import annotations

import io
import os
import tempfile
from pathlib import Path

from PIL import Image


TEST_ROOT = Path(tempfile.mkdtemp(prefix="city-clue-tests-"))
os.environ["DATABASE_URL"] = f"sqlite:///{(TEST_ROOT / 'test.db').as_posix()}"
os.environ["CITYCLUE_UPLOAD_DIR"] = str(TEST_ROOT / "uploads")
os.environ["SEED_DEMO"] = "false"
os.environ["SECRET_KEY"] = "test-only-secret"
os.environ["ADMIN_USERNAME"] = "admin"
os.environ["ADMIN_PASSWORD"] = "test-password"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def image_bytes() -> bytes:
    output = io.BytesIO()
    Image.new("RGB", (640, 420), (211, 223, 216)).save(output, format="JPEG")
    return output.getvalue()


def submit_report(client: TestClient, *, category: str = "garbage", lat: float = 39.934, lon: float = 119.603):
    return client.post(
        "/api/reports",
        headers={"X-Device-Id": f"device-{lat}-{lon}-{category}"},
        data={
            "category": category,
            "latitude": str(lat),
            "longitude": str(lon),
            "description": "测试现场线索",
            "severity": "medium",
            "location_accuracy_m": "12",
            "location_source": "gps",
            "address_text": "测试地点",
        },
        files={"images": ("scene.jpg", image_bytes(), "image/jpeg")},
    )


def auth_headers(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/admin/login",
        json={"username": "admin", "password": "test-password"},
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_report_submission_and_admin_flow():
    with TestClient(app) as client:
        response = submit_report(client)
        assert response.status_code == 201, response.text
        payload = response.json()["report"]
        assert payload["status"] == "pending"
        assert payload["media"][0]["thumbnail_url"].startswith("/uploads/")

        public_detail = client.get(f"/api/reports/{payload['public_code']}")
        assert public_detail.status_code == 200
        assert "latitude" not in public_detail.json()

        unauthorized = client.get("/api/admin/reports")
        assert unauthorized.status_code == 401

        headers = auth_headers(client)
        reports = client.get("/api/admin/reports", headers=headers)
        assert reports.status_code == 200
        report_id = reports.json()["items"][0]["id"]
        update = client.patch(
            f"/api/admin/reports/{report_id}/status",
            headers=headers,
            json={"status": "verified", "note": "现场核实"},
        )
        assert update.status_code == 200
        assert update.json()["status"] == "verified"


def test_hotspot_clustering_and_recommendations():
    with TestClient(app) as client:
        headers = auth_headers(client)
        points = [
            (39.9360, 119.5950),
            (39.9361, 119.5952),
            (39.9359, 119.5949),
            (39.9362, 119.5951),
        ]
        for index, (lat, lon) in enumerate(points):
            response = client.post(
                "/api/reports",
                headers={"X-Device-Id": f"cluster-device-{index}"},
                data={
                    "category": "bike",
                    "latitude": str(lat),
                    "longitude": str(lon),
                    "description": "共享单车占用盲道",
                    "severity": "high",
                    "location_accuracy_m": "8",
                    "location_source": "gps",
                    "address_text": "河北大街公交站",
                },
                files={"images": ("bike.jpg", image_bytes(), "image/jpeg")},
            )
            assert response.status_code == 201, response.text

        recalc = client.post("/api/admin/hotspots/recalculate?window_days=30", headers=headers)
        assert recalc.status_code == 200
        hotspots = client.get("/api/admin/hotspots", headers=headers)
        assert hotspots.status_code == 200
        bike_hotspots = [
            item for item in hotspots.json()["hotspots"] if item["category"] == "bike"
        ]
        assert bike_hotspots
        assert bike_hotspots[0]["recommendations"][0]["rule_code"] == "BIKE-OPERATOR"


def test_invalid_image_rejected_and_export_available():
    with TestClient(app) as client:
        invalid = client.post(
            "/api/reports",
            headers={"X-Device-Id": "invalid-image-device"},
            data={
                "category": "ad",
                "latitude": "39.93",
                "longitude": "119.60",
                "description": "invalid",
                "severity": "low",
                "address_text": "测试",
            },
            files={"images": ("bad.jpg", b"not-an-image", "image/jpeg")},
        )
        assert invalid.status_code == 422

        headers = auth_headers(client)
        exported = client.get("/api/admin/export.csv", headers=headers)
        assert exported.status_code == 200
        assert "编号" in exported.content.decode("utf-8-sig")
