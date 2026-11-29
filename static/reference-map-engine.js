(function () {
  const CATEGORY_COLORS = {
    garbage: "#d97a45",
    bike: "#2f8f93",
    ad: "#7c6aa6",
    other: "#6c7c84",
  };
  const CENTER = [119.596, 39.934];
  const PITCH = 58;
  const BEARING = -20;
  const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

  function circlePolygon(lng, lat, radiusM, steps = 64) {
    const coords = [];
    const dLat = radiusM / 111320;
    const dLng = radiusM / (111320 * Math.cos((lat * Math.PI) / 180));
    for (let index = 0; index < steps; index += 1) {
      const angle = (index / steps) * Math.PI * 2;
      coords.push([lng + dLng * Math.cos(angle), lat + dLat * Math.sin(angle)]);
    }
    coords.push(coords[0]);
    return {
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [coords] },
    };
  }

  function pointsGeo(points) {
    return {
      type: "FeatureCollection",
      features: points.map((point) => ({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [Number(point.longitude), Number(point.latitude)],
        },
        properties: {
          category: point.category,
          address: point.address_text || "",
        },
      })),
    };
  }

  function hotspotsGeo(hotspots) {
    const features = hotspots.map((hotspot) => ({
      ...circlePolygon(
        Number(hotspot.longitude),
        Number(hotspot.latitude),
        Math.max(60, Number(hotspot.radius_m) || 80),
      ),
      properties: {
        id: hotspot.id,
        count: hotspot.report_count,
        score: Number(hotspot.weighted_score).toFixed(2),
        radius: Math.round(Number(hotspot.radius_m) || 0),
        category: hotspot.category,
        color: CATEGORY_COLORS[hotspot.category] || CATEGORY_COLORS.other,
        label:
          (hotspot.level === "high" ? "高" : hotspot.level === "medium" ? "中" : "低") +
          " · " +
          hotspot.report_count +
          " 条",
        action: hotspot.recommendation?.action || "",
        address: hotspot.summary?.representative_address || "",
        hotspotId: hotspot.id,
      },
    }));
    return { type: "FeatureCollection", features };
  }

  class ReferenceMapEngine {
    constructor(target, options = {}) {
      this.container =
        typeof target === "string"
          ? document.getElementById(target) || document.querySelector(target)
          : target;
      if (!this.container) throw new Error("MapLibre container not found");
      this.options = options;
      this.mode = options.mode || "markers";
      this.pendingPoints = [];
      this.pendingHotspots = [];
      this.pendingPin = null;
      this.loaded = false;
      this.destroyed = false;

      this.map = new maplibregl.Map({
        container: this.container,
        style: STYLE_URL,
        center: CENTER,
        zoom: options.zoom || 15.7,
        pitch: PITCH,
        bearing: BEARING,
        antialias: true,
        attributionControl: false,
      });
      this.map.addControl(
        new maplibregl.ScaleControl({ unit: "metric", maxWidth: 90 }),
        "bottom-right",
      );
      this.map.dragRotate.enable();
      this.map.touchZoomRotate.enableRotation();

      this.map.on("load", () => this._onLoad());
      this.map.on("click", (event) => {
        this.options.onPick?.({
          lat: event.lngLat.lat,
          lon: event.lngLat.lng,
        });
      });
    }

    _onLoad() {
      if (this.destroyed) return;
      this.loaded = true;
      this._addBuildings();
      this._chineseOnly();
      this._addPoints(this.pendingPoints);
      this._addHotspots(this.pendingHotspots);
      if (this.pendingPin) {
        this.setReportPin(this.pendingPin.lat, this.pendingPin.lon);
      }
      if (this.map.getLayer("hotspot-fill")) {
        this.map.on("click", "hotspot-fill", (event) => {
          const feature = event.features?.[0];
          if (!feature) return;
          const hotspot = this.pendingHotspots.find(
            (item) => String(item.id) === String(feature.properties.hotspotId),
          );
          if (hotspot) this.options.onHotspotClick?.(hotspot);
        });
        this.map.on("mouseenter", "hotspot-fill", () => {
          this.map.getCanvas().style.cursor = "pointer";
        });
        this.map.on("mouseleave", "hotspot-fill", () => {
          this.map.getCanvas().style.cursor = "";
        });
      }
      if (!this.options.noIntro) {
        this.map.jumpTo({ pitch: 20, bearing: 0 });
        this.map.easeTo({ pitch: PITCH, bearing: BEARING, duration: 1400 });
      }
    }

    _addBuildings() {
      try {
        if (!this.map.getSource("openmaptiles")) return;
        this.map.getStyle().layers.forEach((layer) => {
          if (layer.type === "fill-extrusion") {
            this.map.setLayoutProperty(layer.id, "visibility", "none");
          }
          if (layer.id === "building" || layer.id === "building-outline") {
            this.map.setLayoutProperty(layer.id, "visibility", "none");
          }
        });
        if (!this.map.getLayer("building-3d-boost")) {
          this.map.addLayer({
            id: "building-3d-boost",
            type: "fill-extrusion",
            source: "openmaptiles",
            "source-layer": "building",
            minzoom: 13.5,
            paint: {
              "fill-extrusion-color": [
                "interpolate",
                ["linear"],
                ["coalesce", ["get", "render_height"], 8],
                5,
                "#f1f4f6",
                18,
                "#e6ecef",
                45,
                "#d9e2e6",
                90,
                "#c9d4da",
              ],
              "fill-extrusion-height": [
                "*",
                ["coalesce", ["get", "render_height"], 8],
                1.55,
              ],
              "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
              "fill-extrusion-opacity": 1,
            },
          });
        }
      } catch (error) {
        console.warn("building boost skipped", error);
      }
    }

    _chineseOnly() {
      const zh = ["coalesce", ["get", "name:nonlatin"], ["get", "name"]];
      this.map.getStyle().layers.forEach((layer) => {
        if (
          layer.type !== "symbol" ||
          layer.id === "hotspot-label" ||
          !layer.layout
        ) {
          return;
        }
        const textField = layer.layout["text-field"];
        if (textField && JSON.stringify(textField).includes("nonlatin")) {
          this.map.setLayoutProperty(layer.id, "text-field", zh);
        }
      });
      if (this.map.getLayer("label_other")) {
        this.map.setLayoutProperty("label_other", "visibility", "none");
      }
    }

    _addPoints(points) {
      const data = pointsGeo(points);
      if (this.map.getSource("points")) {
        this.map.getSource("points").setData(data);
      } else {
        this.map.addSource("points", { type: "geojson", data });
        this.map.addLayer({
          id: "points-dot",
          type: "circle",
          source: "points",
          paint: {
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 13, 2.6, 17, 5],
            "circle-color": [
              "match",
              ["get", "category"],
              "garbage",
              CATEGORY_COLORS.garbage,
              "bike",
              CATEGORY_COLORS.bike,
              "ad",
              CATEGORY_COLORS.ad,
              CATEGORY_COLORS.other,
            ],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 1.2,
            "circle-opacity": 0.95,
          },
        });
      }
      this._applyVisibility();
    }

    _addHotspots(hotspots) {
      const data = hotspotsGeo(hotspots);
      if (this.map.getSource("hotspots")) {
        this.map.getSource("hotspots").setData(data);
      } else {
        this.map.addSource("hotspots", { type: "geojson", data });
        this.map.addLayer({
          id: "hotspot-fill",
          type: "fill",
          source: "hotspots",
          paint: { "fill-color": ["get", "color"], "fill-opacity": 0.1 },
        });
        this.map.addLayer({
          id: "hotspot-line",
          type: "line",
          source: "hotspots",
          paint: {
            "line-color": ["get", "color"],
            "line-width": 1.6,
            "line-dasharray": [3, 2],
            "line-opacity": 0.85,
          },
        });
        this.map.addLayer({
          id: "hotspot-label",
          type: "symbol",
          source: "hotspots",
          layout: {
            "text-field": ["get", "label"],
            "text-font": ["Noto Sans Regular"],
            "text-size": 11,
            "text-offset": [0, -1.4],
            "text-anchor": "bottom",
            "text-allow-overlap": true,
          },
          paint: {
            "text-color": "#16232b",
            "text-halo-color": "#ffffff",
            "text-halo-width": 1.2,
          },
        });
      }
      this._applyVisibility();
    }

    _applyVisibility() {
      const layers = ["points-dot", "hotspot-fill", "hotspot-line", "hotspot-label"];
      layers.forEach((layerId) => {
        if (!this.map.getLayer(layerId)) return;
        const visible =
          this.mode === "markers" ||
          (this.mode === "heat" && layerId.startsWith("hotspot"));
        this.map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
      });
    }

    setPoints(points = []) {
      this.pendingPoints = points;
      if (this.loaded) this._addPoints(points);
    }

    setHotspots(hotspots = []) {
      this.pendingHotspots = hotspots;
      if (this.loaded) this._addHotspots(hotspots);
    }

    setMode(mode) {
      this.mode = mode || "markers";
      this._applyVisibility();
    }

    setView(mode) {
      if (mode === "reset") {
        this.map.flyTo({
          center: CENTER,
          zoom: 15.7,
          pitch: PITCH,
          bearing: BEARING,
          duration: 900,
        });
        return;
      }
      this.map.easeTo({
        pitch: mode === "3d" ? PITCH : 0,
        bearing: mode === "3d" ? BEARING : 0,
        duration: 700,
      });
    }

    setReportPin(lat, lon) {
      this.pendingPin = { lat, lon };
      if (!this.loaded) return;
      const data = {
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties: {},
      };
      if (this.map.getSource("report-pin")) {
        this.map.getSource("report-pin").setData(data);
        return;
      }
      this.map.addSource("report-pin", { type: "geojson", data });
      this.map.addLayer({
        id: "report-pin-halo",
        type: "circle",
        source: "report-pin",
        paint: {
          "circle-radius": 19,
          "circle-color": "#d86b3e",
          "circle-opacity": 0.18,
          "circle-stroke-color": "#d86b3e",
          "circle-stroke-width": 1.4,
        },
      });
      this.map.addLayer({
        id: "report-pin-dot",
        type: "circle",
        source: "report-pin",
        paint: {
          "circle-radius": 7,
          "circle-color": "#173f39",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2.5,
        },
      });
    }

    panTo(target) {
      const lng = Array.isArray(target) ? target[1] : target.lon;
      const lat = Array.isArray(target) ? target[0] : target.lat;
      this.map.easeTo({ center: [lng, lat], duration: 350 });
    }

    flyToHotspot(hotspot) {
      this.map.easeTo({
        center: [Number(hotspot.longitude), Number(hotspot.latitude)],
        zoom: Math.max(this.map.getZoom(), 16),
        duration: 700,
      });
    }

    zoomBy(factor) {
      this.map.easeTo({
        zoom: this.map.getZoom() + (factor < 1 ? 0.6 : -0.6),
        duration: 220,
      });
    }

    resetView() {
      this.setView("reset");
    }

    destroy() {
      this.destroyed = true;
      this.map.remove();
      this.container.innerHTML = "";
    }
  }

  window.ReferenceMapEngine = ReferenceMapEngine;
})();
