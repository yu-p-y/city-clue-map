from __future__ import annotations

import argparse
import base64
import json
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

import requests
import websocket


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    parser.add_argument("url")
    parser.add_argument("--width", type=int, default=1440)
    parser.add_argument("--height", type=int, default=1100)
    parser.add_argument("--output", default="browser-check.png")
    parser.add_argument("--wait", type=float, default=5.0)
    parser.add_argument("--admin", action="store_true")
    parser.add_argument("--admin-username", default="admin")
    parser.add_argument("--admin-password", default="city2026")
    parser.add_argument("--click-selector")
    args = parser.parse_args()

    targets = requests.get("http://127.0.0.1:9222/json/list", timeout=10).json()
    page = next(item for item in targets if item.get("type") == "page")
    ws = websocket.create_connection(page["webSocketDebuggerUrl"], timeout=20)
    available = []
    events = []
    next_id = 0

    def call(method: str, params: dict | None = None) -> dict:
        nonlocal next_id
        next_id += 1
        request_id = next_id
        ws.send(json.dumps({"id": request_id, "method": method, "params": params or {}}))
        while True:
            message = json.loads(ws.recv())
            if message.get("id") == request_id:
                return message
            events.append(message)

    call("Runtime.enable")
    call("Log.enable")
    call("Page.enable")
    call("Network.enable")
    call("Network.setCacheDisabled", {"cacheDisabled": True})
    call("Emulation.setDeviceMetricsOverride", {
        "width": args.width,
        "height": args.height,
        "deviceScaleFactor": 1,
        "mobile": args.width < 600,
    })
    call("Page.navigate", {"url": args.url})
    if args.admin:
        parsed = urlsplit(args.url)
        origin = f"{parsed.scheme}://{parsed.netloc}"
        login = requests.post(
            f"{origin}/api/admin/login",
            json={"username": args.admin_username, "password": args.admin_password},
            timeout=15,
        )
        login.raise_for_status()
        auth = login.json()
        session = json.dumps({
            "access_token": auth["access_token"],
            "username": auth["username"],
        }, ensure_ascii=False)
        call("Runtime.evaluate", {
            "expression": f"localStorage.setItem('city_admin_session', {json.dumps(session)}); location.reload();",
            "returnByValue": True,
        })
    deadline = time.time() + args.wait
    while time.time() < deadline:
        try:
            ws.settimeout(0.5)
            events.append(json.loads(ws.recv()))
        except websocket.WebSocketTimeoutException:
            pass
        except Exception:
            break
    if args.click_selector:
        call("Runtime.evaluate", {
            "expression": f"document.querySelector({json.dumps(args.click_selector)})?.click()",
            "returnByValue": True,
        })
        time.sleep(2)
    ws.settimeout(20)

    expression = """
    (() => {
      const bodyText = document.body.innerText || '';
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const mapMarkers = document.querySelectorAll('.leaflet-marker-icon').length;
      const mapTiles = [...document.querySelectorAll('.leaflet-tile')];
      const loadedTiles = mapTiles.filter((img) => img.complete && img.naturalWidth > 0).length;
      const chartCanvases = document.querySelectorAll('.chart canvas').length;
      const images = [...document.images];
      const loadedImages = images.filter((img) => img.complete && img.naturalWidth > 0).length;
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const headings = [...document.querySelectorAll('h1,h2')].slice(0, 10).map((item) => item.innerText.trim());
      return {
        title: document.title,
        headings,
        bodyPreview: bodyText.slice(0, 1600),
        viewport,
        mapMarkers,
        modelCanvases: document.querySelectorAll('.city-model-canvas').length,
        modelHud: document.querySelectorAll('.model-hud').length,
        maplibreCanvases: document.querySelectorAll('.maplibregl-canvas').length,
        mapTiles: mapTiles.length,
        loadedTiles,
        chartCanvases,
        images: images.length,
        loadedImages,
        horizontalOverflow: overflow,
        hasErrorPage: bodyText.includes('页面暂时无法加载'),
        gsapLoaded: Boolean(window.gsap),
      };
    })()
    """
    result = call("Runtime.evaluate", {
        "expression": expression,
        "returnByValue": True,
        "awaitPromise": True,
    })
    screenshot = call("Page.captureScreenshot", {"format": "png", "captureBeyondViewport": False})
    output = Path(args.output)
    output.write_bytes(base64.b64decode(screenshot["result"]["data"]))

    relevant_events = []
    for event in events:
        method = event.get("method")
        if method in {"Runtime.exceptionThrown", "Log.entryAdded"}:
            relevant_events.append(event)
    print(json.dumps({
        "dom": result.get("result", {}).get("result", {}).get("value"),
        "events": relevant_events,
        "screenshot": str(output.resolve()),
        "screenshot_bytes": output.stat().st_size,
    }, ensure_ascii=False, indent=2))
    ws.close()


if __name__ == "__main__":
    main()
