const CATEGORY_META = {
  garbage: {
    label: "垃圾堆积",
    short: "垃圾",
    description: "生活垃圾、海滩垃圾",
    color: "#b95b37",
    icon: "trash-2",
  },
  bike: {
    label: "共享单车摆放混乱",
    short: "单车",
    description: "乱停、倒伏、占道",
    color: "#28766a",
    icon: "bike",
  },
  ad: {
    label: "牛皮癣小广告",
    short: "广告",
    description: "违规张贴、反复出现",
    color: "#b98328",
    icon: "megaphone",
  },
  other: {
    label: "其他问题",
    short: "其他",
    description: "其他公共环境问题",
    color: "#536b78",
    icon: "circle-help",
  },
};

const STATUS_META = {
  pending: { label: "待核实", className: "status-pending" },
  verified: { label: "已核实", className: "status-verified" },
  processing: { label: "处理中", className: "status-processing" },
  resolved: { label: "已解决", className: "status-resolved" },
  rejected: { label: "已驳回", className: "status-rejected" },
  duplicate: { label: "疑似重复", className: "status-duplicate" },
};

const SEVERITY_META = {
  low: "轻微",
  medium: "一般",
  high: "严重",
};

const LEVEL_META = {
  high: { label: "高", className: "level-high" },
  medium: { label: "中", className: "level-medium" },
  low: { label: "低", className: "level-low" },
};

const DEFAULT_CENTER = [39.9348, 119.6032];
const LOCAL_MAP_URL = "/static/demo/city-map.png";
const LOCAL_MAP_BOUNDS = [
  [39.908, 119.555],
  [39.960, 119.645],
];
const MAP_TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const ONLINE_MAP_ENABLED = new URLSearchParams(window.location.search).get("online_map") === "1";

const state = {
  session: readSession(),
  deviceId: ensureDeviceId(),
  selectedCategory: "garbage",
  selectedSeverity: "medium",
  selectedFiles: [],
  previewUrls: [],
  selectedLat: DEFAULT_CENTER[0],
  selectedLng: DEFAULT_CENTER[1],
  selectedAccuracy: null,
  locationSource: "map_pin",
  reportMap: null,
  reportMarker: null,
  liveMap: null,
  publicMap: null,
  adminMap: null,
  publicMapCategory: "all",
  publicMapMode: "markers",
  publicMapQuery: "",
  selectedPublicHotspot: null,
  adminMapMode: "markers",
  publicMapData: { points: [], hotspots: [], stats: null },
  adminTab: "map",
  adminPage: 1,
  adminFilters: { category: "", status: "", q: "" },
  adminMapFilters: { category: "", status: "" },
  charts: [],
};

const appRoot = document.querySelector("#app");
const modalRoot = document.querySelector("#modal-root");
const toastRegion = document.querySelector("#toast-region");
let pageMotion = null;

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function stopPageMotion() {
  if (pageMotion) {
    pageMotion.revert();
    pageMotion = null;
  }
}

function animatePage(kind = "public") {
  if (!window.gsap) return;
  stopPageMotion();
  const mm = window.gsap.matchMedia();
  mm.add(
    {
      desktop: "(min-width: 760px)",
      reduce: "(prefers-reduced-motion: reduce)",
    },
    (context) => {
      const { desktop, reduce } = context.conditions;
      if (reduce) return;
      const tl = window.gsap.timeline({
        defaults: { ease: "power3.out" },
      });
      if (kind === "login") {
        tl.from(".login-aside", { x: -22, autoAlpha: 0, duration: 0.6 })
          .from(".login-form-wrap", { x: 18, autoAlpha: 0, duration: 0.55 }, "-=0.42");
        return;
      }
      if (kind === "admin") {
        tl.from(".admin-sidebar", { x: -20, autoAlpha: 0, duration: 0.55 }, 0)
          .from(".admin-topbar", { y: -12, autoAlpha: 0, duration: 0.45 }, 0.08)
          .from("#admin-content", { y: 12, autoAlpha: 0, duration: 0.45 }, 0.18);
        return;
      }
      tl.from(".public-header .header-inner", { y: -12, autoAlpha: 0, duration: 0.4 }, 0)
        .from(".page-heading", { y: 18, autoAlpha: 0, duration: 0.62 }, 0.06)
        .from(
          ".workspace-panel, .query-panel",
          {
            x: desktop ? -18 : 0,
            y: desktop ? 0 : 14,
            autoAlpha: 0,
            duration: 0.58,
          },
          0.18,
        )
        .from(
          ".map-workspace, .map-board, .ranking-panel",
          {
            x: desktop ? 18 : 0,
            y: desktop ? 0 : 14,
            autoAlpha: 0,
            duration: 0.58,
          },
          0.24,
        )
        .from(".method-note", { y: 9, autoAlpha: 0, duration: 0.34 }, 0.42);
    },
  );
  pageMotion = mm;
}

function animateItems(selector, options = {}) {
  if (!window.gsap || reducedMotion()) return;
  const targets = window.gsap.utils.toArray(selector);
  if (!targets.length) return;
  window.gsap.from(targets, {
    y: 12,
    autoAlpha: 0,
    duration: 0.46,
    ease: "power2.out",
    stagger: options.stagger ?? 0.055,
    delay: options.delay ?? 0,
    clearProps: "transform,opacity,visibility",
  });
}

function animateCounters(selector = "[data-count]") {
  const elements = [...document.querySelectorAll(selector)];
  if (!elements.length) return;
  if (!window.gsap || reducedMotion()) {
    elements.forEach((element) => {
      element.textContent = element.dataset.count;
    });
    return;
  }
  elements.forEach((element) => {
    const target = Number(element.dataset.count);
    if (!Number.isFinite(target)) return;
    const stateValue = { value: 0 };
    window.gsap.to(stateValue, {
      value: target,
      duration: 0.78,
      ease: "power2.out",
      onUpdate: () => {
        element.textContent = Math.round(stateValue.value);
      },
      onComplete: () => {
        element.textContent = element.dataset.count;
      },
    });
  });
}

function animateMapMarkers() {
  if (!window.gsap || reducedMotion()) return;
  const markers = document.querySelectorAll(".leaflet-marker-icon .marker-shell, .marker-cluster-custom");
  if (!markers.length) return;
  window.gsap.from(markers, {
    scale: 0.25,
    autoAlpha: 0,
    duration: 0.42,
    ease: "back.out(1.7)",
    stagger: 0.025,
    clearProps: "transform,opacity,visibility",
  });
}

function pulseElement(element) {
  if (!element || !window.gsap || reducedMotion()) return;
  window.gsap.fromTo(
    element,
    { scale: 0.96 },
    { scale: 1, duration: 0.3, ease: "back.out(2)" },
  );
}

function icon(name) {
  return `<i data-lucide="${name}" aria-hidden="true"></i>`;
}

function refreshIcons() {
  if (window.lucide?.createIcons) {
    window.lucide.createIcons({
      attrs: {
        "aria-hidden": "true",
      },
    });
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(value, withYear = true) {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    year: withYear ? "numeric" : undefined,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function currentRoute() {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  return raw.split("?")[0] || "/";
}

function readSession() {
  try {
    const raw = window.localStorage.getItem("city_admin_session");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSession(session) {
  state.session = session;
  if (session) {
    window.localStorage.setItem("city_admin_session", JSON.stringify(session));
  } else {
    window.localStorage.removeItem("city_admin_session");
  }
}

function ensureDeviceId() {
  let value = window.localStorage.getItem("city_device_id");
  if (!value) {
    value =
      window.crypto?.randomUUID?.() ||
      `device-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    window.localStorage.setItem("city_device_id", value);
  }
  return value;
}

function savedClueCodes() {
  try {
    const values = JSON.parse(window.localStorage.getItem("city_clue_codes") || "[]");
    return Array.isArray(values) ? values.filter(Boolean) : [];
  } catch {
    return [];
  }
}

function rememberClueCode(code) {
  if (!code) return;
  const values = savedClueCodes().filter((item) => item !== code);
  values.unshift(code);
  window.localStorage.setItem("city_clue_codes", JSON.stringify(values.slice(0, 20)));
}

function createCityModel(target, options = {}) {
  if (!window.ReferenceMapEngine) {
    window.__cityModelError = "ReferenceMapEngine is not available";
    return null;
  }
  try {
    return new window.ReferenceMapEngine(target, options);
  } catch (error) {
    window.__cityModelError = error?.stack || error?.message || String(error);
    console.warn("3D map unavailable", error);
    return null;
  }
}

async function api(path, options = {}) {
  const opts = { ...options };
  const headers = new Headers(opts.headers || {});
  const isForm = opts.body instanceof FormData;

  if (opts.body && !isForm && typeof opts.body !== "string") {
    headers.set("Content-Type", "application/json");
    opts.body = JSON.stringify(opts.body);
  }
  if (opts.auth) {
    if (!state.session?.access_token) {
      throw Object.assign(new Error("请先登录管理后台"), { status: 401 });
    }
    headers.set("Authorization", `Bearer ${state.session.access_token}`);
  }
  opts.headers = headers;

  const response = await fetch(path, opts);
  if (response.status === 204) return null;
  let payload = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    payload = await response.json();
  } else {
    payload = await response.text();
  }
  if (!response.ok) {
    if (response.status === 401 && opts.auth) {
      saveSession(null);
    }
    const message =
      typeof payload === "object" && payload?.detail
        ? Array.isArray(payload.detail)
          ? payload.detail.map((item) => item.msg || item).join("；")
          : payload.detail
        : typeof payload === "string" && payload
          ? payload
          : "请求失败，请稍后重试";
    throw Object.assign(new Error(message), { status: response.status, payload });
  }
  return payload;
}

function showToast(message, type = "info", timeout = 3600) {
  if (!toastRegion) return;
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = `${icon(type === "error" ? "circle-alert" : type === "warning" ? "triangle-alert" : "circle-check")}<span>${escapeHtml(message)}</span>`;
  toastRegion.append(toast);
  refreshIcons();
  if (window.gsap && !reducedMotion()) {
    window.gsap.fromTo(
      toast,
      { y: 10, autoAlpha: 0, scale: 0.985 },
      { y: 0, autoAlpha: 1, scale: 1, duration: 0.28, ease: "power3.out" },
    );
  }
  window.setTimeout(() => {
    if (window.gsap && !reducedMotion()) {
      window.gsap.to(toast, {
        y: 4,
        autoAlpha: 0,
        duration: 0.18,
        ease: "power2.in",
        onComplete: () => toast.remove(),
      });
    } else {
      toast.remove();
    }
  }, timeout);
}

function openModal(content, { compact = false } = {}) {
  modalRoot.innerHTML = `
    <div class="modal-backdrop" role="presentation">
      <section class="modal ${compact ? "compact" : ""}" role="dialog" aria-modal="true">
        ${content}
      </section>
    </div>
  `;
  const backdrop = modalRoot.querySelector(".modal-backdrop");
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) closeModal();
  });
  refreshIcons();
  if (window.gsap && !reducedMotion()) {
    window.gsap.fromTo(
      backdrop,
      { autoAlpha: 0 },
      { autoAlpha: 1, duration: 0.2, ease: "power1.out" },
    );
    window.gsap.fromTo(
      modalRoot.querySelector(".modal"),
      { y: 16, scale: 0.985, autoAlpha: 0 },
      { y: 0, scale: 1, autoAlpha: 1, duration: 0.36, ease: "power3.out" },
    );
  }
}

function closeModal() {
  modalRoot.innerHTML = "";
}

function cleanupVisuals() {
  state.charts.forEach((chart) => {
    try {
      chart.dispose();
    } catch {
      // Ignore disposed chart instances.
    }
  });
  state.charts = [];
  for (const key of ["reportMap", "liveMap", "publicMap", "adminMap"]) {
    if (state[key]) {
      try {
        if (typeof state[key].destroy === "function") state[key].destroy();
        else state[key].remove();
      } catch {
        // Ignore already removed map instances.
      }
      state[key] = null;
    }
  }
  state.reportMarker = null;
  state.previewUrls.forEach((url) => URL.revokeObjectURL(url));
  state.previewUrls = [];
}

function publicHeader(active) {
  const tabs = [
    ["/", "clipboard-pen-line", "上报线索"],
    ["/map", "map", "热区地图"],
    ["/mine", "notebook-tabs", "我的线索"],
    ["/query", "search-check", "查询进度"],
  ];
  return `
    <header class="public-header">
      <div class="header-inner">
        <a class="brand" href="#/" aria-label="返回上报线索首页">
          <span class="brand-mark">${icon("landmark")}</span>
          <span>
            <span class="brand-name">共建共享美好城市</span>
            <span class="brand-meta">城市共治线索地图 · 物联网 2401</span>
          </span>
        </a>
        <nav class="public-nav" aria-label="主导航">
          ${tabs
            .map(
              ([route, iconName, label]) => `
                <a class="nav-tab ${active === route ? "active" : ""}" href="#${route}">
                  ${icon(iconName)}
                  <span>${label}</span>
                </a>
              `,
            )
            .join("")}
        </nav>
        <span class="header-spacer"></span>
        <a class="admin-link" href="#/admin">
          ${icon("shield-check")}
          <span>管理入口</span>
        </a>
      </div>
    </header>
  `;
}

function createBaseMap(elementId, center = DEFAULT_CENTER, zoom = 14, options = {}) {
  const map = L.map(elementId, {
    zoomControl: options.zoomControl !== false,
    scrollWheelZoom: options.scrollWheelZoom ?? true,
    preferCanvas: true,
    maxZoom: 18,
  }).setView(center, zoom);
  L.imageOverlay(LOCAL_MAP_URL, LOCAL_MAP_BOUNDS, {
    opacity: 1,
    interactive: false,
    attribution: "本地示意底图",
  }).addTo(map);
  if (ONLINE_MAP_ENABLED) {
    L.tileLayer(MAP_TILE_URL, {
      maxZoom: 19,
      attribution: MAP_ATTRIBUTION,
      opacity: 0.94,
    }).addTo(map);
  }
  return map;
}

function categoryIcon(category, size = 34) {
  const meta = CATEGORY_META[category] || CATEGORY_META.other;
  return L.divIcon({
    className: "",
    html: `<div class="marker-shell ${category}" style="width:${size}px;height:${size}px">${icon(meta.icon)}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, -size + 5],
  });
}

function reportPinIcon() {
  return L.divIcon({
    className: "",
    html: `<div class="marker-shell report-pin">${icon("map-pin")}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 36],
    popupAnchor: [0, -30],
  });
}

function clusterIcon(cluster) {
  const count = cluster.getChildCount();
  const size = count >= 10 ? 48 : count >= 6 ? 42 : 36;
  return L.divIcon({
    className: "",
    html: `<div class="marker-cluster-custom ${count >= 10 ? "large" : ""}" style="width:${size}px;height:${size}px">${count}</div>`,
    iconSize: [size, size],
  });
}

function buildMarkerCluster() {
  return L.markerClusterGroup({
    showCoverageOnHover: false,
    maxClusterRadius: 54,
    iconCreateFunction: clusterIcon,
  });
}

function mapLegend() {
  return `
    <div class="map-legend" aria-label="地图图例">
      <span class="legend-item"><i class="legend-dot garbage"></i>垃圾</span>
      <span class="legend-item"><i class="legend-dot bike"></i>单车</span>
      <span class="legend-item"><i class="legend-dot ad"></i>广告</span>
      <span class="legend-item"><i class="legend-ring"></i>热区</span>
    </div>
  `;
}

function categoryOption(category, selected = false) {
  const meta = CATEGORY_META[category];
  return `
    <button
      type="button"
      class="category-option ${selected ? "active" : ""}"
      data-category="${category}"
      aria-pressed="${selected}"
    >
      <span class="category-icon ${category}">${icon(meta.icon)}</span>
      <span class="category-text">
        <strong>${meta.label}</strong>
        <small>${meta.description}</small>
      </span>
    </button>
  `;
}

function statusBadge(status) {
  const meta = STATUS_META[status] || { label: status, className: "" };
  return `<span class="status-badge ${meta.className}">${meta.label}</span>`;
}

function levelBadge(level) {
  const meta = LEVEL_META[level] || LEVEL_META.low;
  return `<span class="level-badge ${meta.className}">${meta.label}强度</span>`;
}

function confidenceBar(value) {
  const percent = Math.round(Math.max(0, Math.min(1, value || 0)) * 100);
  return `
    <span class="confidence" title="置信度 ${percent}%">
      <span class="confidence-bar"><span style="width:${percent}%"></span></span>
      ${percent}%
    </span>
  `;
}

function hotspotMiniList(hotspots) {
  if (!hotspots?.length) {
    return `<div class="empty-state">暂未形成热区</div>`;
  }
  return hotspots
    .slice(0, 4)
    .map(
      (hotspot, index) => `
        <div class="hotspot-mini">
          <span class="hotspot-rank">${index + 1}</span>
          <span class="category-icon ${hotspot.category}">${icon(CATEGORY_META[hotspot.category]?.icon || "circle-help")}</span>
          <span class="hotspot-mini-copy">
            <strong>${escapeHtml(hotspot.category_label)}</strong>
            <span>${hotspot.report_count} 条线索 · ${hotspot.radius_m.toFixed(0)} m 范围</span>
          </span>
          ${confidenceBar(hotspot.confidence)}
        </div>
      `,
    )
    .join("");
}

async function renderReportPage() {
  appRoot.innerHTML = `
    ${publicHeader("/")}
    <main class="public-main">
      <section class="page-heading">
        <div class="page-heading-copy">
          <div class="page-kicker">现场线索</div>
          <h1>把现场问题准确传达到处理端</h1>
          <p>照片与位置会保存在同一条线索中，管理员核实后进入处置流程。</p>
        </div>
        <div class="heading-note">${icon("shield-check")} 公开地图仅展示模糊位置</div>
      </section>

      <div class="workbench-grid">
        <section class="workspace-panel report-builder" aria-labelledby="report-title">
          <div class="panel-heading">
            <div>
              <h2 id="report-title">提交现场线索</h2>
              <p>带 * 的项目为提交所需信息</p>
            </div>
            <span class="status-badge status-pending">匿名上报</span>
          </div>

          <form id="report-form" novalidate>
            <div class="section-label"><span class="label-index">1</span>问题类型 *</div>
            <div class="category-grid" id="category-grid">
              ${categoryOption("garbage", true)}
              ${categoryOption("bike", false)}
              ${categoryOption("ad", false)}
            </div>

            <div class="section-label"><span class="label-index">2</span>现场照片 *</div>
            <label class="photo-drop" id="photo-drop" for="photo-input">
              <span class="photo-drop-content">
                <span class="drop-icon">${icon("camera")}</span>
                <strong>添加现场照片</strong>
                <span>1 至 3 张，支持 JPEG、PNG、WebP</span>
              </span>
              <input
                class="sr-only"
                id="photo-input"
                name="images"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                multiple
              />
            </label>
            <div class="photo-preview" id="photo-preview"></div>

            <div class="section-label"><span class="label-index">3</span>问题位置 *</div>
            <div class="location-block">
              <div id="report-map" class="form-map" aria-label="拖动地图选择问题位置"></div>
              <div class="location-toolbar">
                <div class="location-text">
                  <strong id="location-summary">正在定位地图中心</strong>
                  <span id="location-accuracy">可点击地图或拖动标记修正位置</span>
                </div>
                <button class="button compact secondary" type="button" id="locate-button">
                  ${icon("locate-fixed")} 获取当前位置
                </button>
              </div>
            </div>

            <div class="section-label"><span class="label-index">4</span>补充信息</div>
            <div class="form-grid">
              <div class="field full">
                <label for="address-text">地点描述</label>
                <input
                  id="address-text"
                  name="address_text"
                  maxlength="255"
                  placeholder="例如：金梦海湾海滩入口东侧"
                />
              </div>
              <div class="field full">
                <label for="description">问题说明</label>
                <textarea
                  id="description"
                  name="description"
                  maxlength="2000"
                  placeholder="简要说明现场情况、持续时间和影响范围"
                ></textarea>
              </div>
              <div class="field full">
                <label>严重程度</label>
                <div class="severity-group" id="severity-group">
                  <button type="button" class="severity-button" data-severity="low">轻微</button>
                  <button type="button" class="severity-button active" data-severity="medium">一般</button>
                  <button type="button" class="severity-button" data-severity="high">严重</button>
                </div>
              </div>
            </div>

            <div class="submit-row">
              <button class="button primary" type="submit" id="submit-report">
                ${icon("send")} 提交线索
              </button>
              <span class="form-note">照片上传后会清除拍摄设备信息。请勿上传无关的人脸或敏感资料。</span>
            </div>
          </form>
        </section>

        <aside class="map-workspace" aria-label="近期线索地图">
          <div class="map-workspace-header">
            <div class="panel-heading" style="margin:0">
              <div>
                <h2>近期上报分布</h2>
                <p id="map-updated-at">正在读取演示数据</p>
              </div>
            </div>
            <span class="live-status">实时</span>
          </div>
          <div class="map-stage">
            <div id="live-map" class="map-canvas"></div>
            ${mapLegend()}
          </div>
          <div class="map-summary" id="map-summary">
            <div class="map-summary-item"><strong>--</strong><span>有效线索</span></div>
            <div class="map-summary-item"><strong>--</strong><span>已核实</span></div>
            <div class="map-summary-item"><strong>--</strong><span>识别热区</span></div>
          </div>
          <div class="hotspot-preview-list">
            <div class="mini-section-head">
              <h3>重点热区</h3>
              <a href="#/map">查看完整地图</a>
            </div>
            <div id="hotspot-mini-list">
              <div class="loading-block"><span class="spinner"></span></div>
            </div>
          </div>
        </aside>
      </div>

      <div class="method-note">
        ${icon("info")}
        <span>热区由近期有效线索按空间距离、时间和状态加权识别。志愿者上报分布不等于问题总量，当前演示数据已做明确标识。</span>
      </div>
    </main>
  `;
  refreshIcons();
  animatePage("public");
  setupReportForm();
  await loadPublicPreview();
}

function setupReportForm() {
  state.selectedFiles = [];
  state.selectedAccuracy = null;
  state.locationSource = "map_pin";
  state.selectedLat = DEFAULT_CENTER[0];
  state.selectedLng = DEFAULT_CENTER[1];
  state.reportMap =
    createCityModel("report-map", {
      mode: "model",
      enableRotate: false,
      onPick: ({ lat, lon }) => {
        setReportLocation(lat, lon, null, "map_pin");
      },
    }) ||
    createBaseMap("report-map", DEFAULT_CENTER, 14, {
      scrollWheelZoom: false,
    });
  if (state.reportMap?.setReportPin) {
    state.reportMap.setReportPin(DEFAULT_CENTER[0], DEFAULT_CENTER[1]);
  } else {
    state.reportMarker = L.marker(DEFAULT_CENTER, {
      icon: reportPinIcon(),
      draggable: true,
    }).addTo(state.reportMap);
    state.reportMarker.on("dragend", () => {
      const point = state.reportMarker.getLatLng();
      setReportLocation(point.lat, point.lng, null, "manual", false);
    });
    state.reportMap.on("click", (event) => {
      setReportLocation(event.latlng.lat, event.latlng.lng, null, "map_pin");
    });
  }
  refreshIcons();

  document.querySelectorAll(".category-option").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedCategory = button.dataset.category;
      document.querySelectorAll(".category-option").forEach((item) => {
        item.classList.toggle("active", item === button);
        item.setAttribute("aria-pressed", item === button ? "true" : "false");
      });
      pulseElement(button);
    });
  });

  document.querySelectorAll(".severity-button").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedSeverity = button.dataset.severity;
      document.querySelectorAll(".severity-button").forEach((item) => {
        item.classList.toggle("active", item === button);
      });
    });
  });

  const photoInput = document.querySelector("#photo-input");
  const photoDrop = document.querySelector("#photo-drop");
  photoInput.addEventListener("change", () => {
    addSelectedFiles([...photoInput.files]);
    photoInput.value = "";
  });
  ["dragenter", "dragover"].forEach((type) => {
    photoDrop.addEventListener(type, (event) => {
      event.preventDefault();
      photoDrop.classList.add("dragging");
    });
  });
  ["dragleave", "drop"].forEach((type) => {
    photoDrop.addEventListener(type, (event) => {
      event.preventDefault();
      photoDrop.classList.remove("dragging");
    });
  });
  photoDrop.addEventListener("drop", (event) => {
    const files = [...event.dataTransfer.files].filter((file) => file.type.startsWith("image/"));
    addSelectedFiles(files);
  });

  document.querySelector("#locate-button").addEventListener("click", locateUser);
  document.querySelector("#report-form").addEventListener("submit", submitReport);
  setReportLocation(DEFAULT_CENTER[0], DEFAULT_CENTER[1], null, "map_pin", false);
}

function addSelectedFiles(files) {
  const valid = files
    .filter((file) => ["image/jpeg", "image/png", "image/webp"].includes(file.type))
    .filter((file) => file.size <= 10 * 1024 * 1024);
  if (valid.length !== files.length) {
    showToast("已忽略格式不支持或超过 10 MB 的文件", "warning");
  }
  state.selectedFiles = [...state.selectedFiles, ...valid].slice(0, 3);
  if (files.length + state.selectedFiles.length > 3) {
    showToast("单次最多上传 3 张照片", "warning");
  }
  renderPhotoPreview();
}

function renderPhotoPreview() {
  const preview = document.querySelector("#photo-preview");
  if (!preview) return;
  state.previewUrls.forEach((url) => URL.revokeObjectURL(url));
  state.previewUrls = state.selectedFiles.map((file) => URL.createObjectURL(file));
  preview.innerHTML = state.previewUrls
    .map(
      (url, index) => `
        <div class="photo-preview-item">
          <img src="${url}" alt="待上传照片 ${index + 1}" />
          <button type="button" data-remove-photo="${index}" aria-label="移除第 ${index + 1} 张照片">
            ${icon("x")}
          </button>
        </div>
      `,
    )
    .join("");
  preview.querySelectorAll("[data-remove-photo]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedFiles.splice(Number(button.dataset.removePhoto), 1);
      renderPhotoPreview();
    });
  });
  refreshIcons();
  animateItems(".photo-preview-item", { stagger: 0.05 });
}

function setReportLocation(lat, lng, accuracy, source, pan = true) {
  state.selectedLat = Number(lat);
  state.selectedLng = Number(lng);
  state.selectedAccuracy = accuracy;
  state.locationSource = source;
  if (state.reportMap?.setReportPin) {
    state.reportMap.setReportPin(lat, lng);
    if (pan) state.reportMap.panTo([lat, lng]);
  } else if (state.reportMarker && state.reportMap) {
    state.reportMarker.setLatLng([lat, lng]);
    if (pan) state.reportMap.panTo([lat, lng]);
  }
  const summary = document.querySelector("#location-summary");
  const accuracyText = document.querySelector("#location-accuracy");
  if (summary) {
    summary.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
  if (accuracyText) {
    const sourceLabel = source === "gps" ? "设备定位" : source === "manual" ? "人工修正" : "地图选点";
    accuracyText.textContent =
      accuracy != null
        ? `${sourceLabel} · 精度约 ${Math.round(accuracy)} 米`
        : `${sourceLabel} · 精度未提供`;
  }
}

function locateUser() {
  if (!navigator.geolocation) {
    showToast("当前浏览器不支持定位，请直接在地图上选点", "error");
    return;
  }
  const button = document.querySelector("#locate-button");
  button.disabled = true;
  button.innerHTML = `${icon("loader-circle")} 正在定位`;
  refreshIcons();
  navigator.geolocation.getCurrentPosition(
    (position) => {
      setReportLocation(
        position.coords.latitude,
        position.coords.longitude,
        position.coords.accuracy,
        "gps",
      );
      button.disabled = false;
      button.innerHTML = `${icon("locate-fixed")} 获取当前位置`;
      refreshIcons();
    },
    (error) => {
      button.disabled = false;
      button.innerHTML = `${icon("locate-fixed")} 获取当前位置`;
      refreshIcons();
      const message =
        error.code === error.PERMISSION_DENIED
          ? "定位权限被拒绝，请在地图上手动选点"
          : "定位失败，请在地图上手动选点";
      showToast(message, "warning");
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 },
  );
}

async function submitReport(event) {
  event.preventDefault();
  if (!state.selectedFiles.length) {
    showToast("请至少添加一张现场照片", "error");
    document.querySelector("#photo-drop")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const button = document.querySelector("#submit-report");
  button.disabled = true;
  button.innerHTML = `${icon("loader-circle")} 正在提交`;
  refreshIcons();

  const formData = new FormData();
  formData.append("category", state.selectedCategory);
  formData.append("latitude", String(state.selectedLat));
  formData.append("longitude", String(state.selectedLng));
  formData.append("severity", state.selectedSeverity);
  formData.append("location_source", state.locationSource);
  formData.append("location_accuracy_m", state.selectedAccuracy == null ? "" : String(state.selectedAccuracy));
  formData.append("address_text", document.querySelector("#address-text").value.trim());
  formData.append("description", document.querySelector("#description").value.trim());
  formData.append("reported_at", new Date().toISOString());
  state.selectedFiles.forEach((file) => formData.append("images", file, file.name));

  try {
    const result = await api("/api/reports", {
      method: "POST",
      body: formData,
      headers: { "X-Device-Id": state.deviceId },
    });
    showSubmissionSuccess(result);
  } catch (error) {
    showToast(error.message, "error", 5000);
  } finally {
    button.disabled = false;
    button.innerHTML = `${icon("send")} 提交线索`;
    refreshIcons();
  }
}

function showSubmissionSuccess(result) {
  const code = result.report.public_code;
  rememberClueCode(code);
  openModal(
    `
      <div class="modal-body">
        <div class="success-mark">${icon("check")}</div>
        <div class="success-content">
          <h2>线索已提交</h2>
          <p>管理员核实后会更新处理状态。</p>
          <span class="success-code">${escapeHtml(code)}</span>
          ${result.duplicate_warning ? `<p>该位置已有相似线索，管理员会合并核实。</p>` : ""}
          <div class="success-actions">
            <a class="button secondary" href="#/query">查询进度</a>
            <button class="button primary" type="button" data-close-modal>再报一条</button>
          </div>
        </div>
      </div>
    `,
    { compact: true },
  );
  modalRoot.querySelector("[data-close-modal]")?.addEventListener("click", () => {
    closeModal();
    renderReportPage();
  });
}

async function loadPublicPreview() {
  try {
    const [stats, hotspots, points] = await Promise.all([
      api("/api/public/stats"),
      api("/api/public/hotspots"),
      api("/api/public/map-points"),
    ]);
    state.publicMapData = {
      stats,
      hotspots: hotspots.hotspots || [],
      points: points || [],
    };
    const summary = document.querySelector("#map-summary");
    if (summary) {
      summary.innerHTML = `
        <div class="map-summary-item"><strong data-count="${stats.total_reports}">${stats.total_reports}</strong><span>有效线索</span></div>
        <div class="map-summary-item"><strong data-count="${stats.verified_reports + stats.processing_reports}">${stats.verified_reports + stats.processing_reports}</strong><span>已核实 / 处理中</span></div>
        <div class="map-summary-item"><strong data-count="${stats.hotspot_count}">${stats.hotspot_count}</strong><span>识别热区</span></div>
      `;
    }
    const updated = document.querySelector("#map-updated-at");
    if (updated) updated.textContent = `共 ${stats.total_reports} 条公开线索 · 含演示数据`;
    const mini = document.querySelector("#hotspot-mini-list");
    if (mini) mini.innerHTML = hotspotMiniList(state.publicMapData.hotspots);
    renderLiveMap();
    animateCounters("#map-summary [data-count]");
    animateItems("#hotspot-mini-list .hotspot-mini", { stagger: 0.055 });
  } catch (error) {
    const mini = document.querySelector("#hotspot-mini-list");
    if (mini) mini.innerHTML = `<div class="empty-state">地图数据暂不可用</div>`;
    showToast(error.message, "error");
  }
}

function renderLiveMap() {
  const container = document.querySelector("#live-map");
  if (!container) return;
  if (window.ReferenceMapEngine) {
    if (!state.liveMap) {
      state.liveMap = createCityModel("live-map", {
        mode: "markers",
        enableRotate: true,
        onHotspotClick: showPublicHotspotModal,
      });
    }
    state.liveMap?.setPoints?.(state.publicMapData.points || []);
    state.liveMap?.setHotspots?.(state.publicMapData.hotspots || []);
    state.liveMap?.setMode?.("markers");
    return;
  }
  if (!state.liveMap) {
    state.liveMap = createBaseMap("live-map", DEFAULT_CENTER, 13, {
      scrollWheelZoom: false,
    });
  }
  const cluster = buildMarkerCluster();
  const points = state.publicMapData.points || [];
  points.forEach((point) => {
    const marker = L.marker([point.latitude, point.longitude], {
      icon: categoryIcon(point.category),
    });
    marker.bindPopup(`
      <div class="map-popup">
        <h3>${escapeHtml(CATEGORY_META[point.category]?.label || point.category)}</h3>
        <p>${escapeHtml(point.address_text || "位置已模糊展示")}</p>
        <p>${formatDate(point.reported_at)} · ${STATUS_META[point.status]?.label || point.status}</p>
        ${point.thumbnail_url ? `<img src="${point.thumbnail_url}" alt="现场线索照片" loading="lazy" />` : ""}
      </div>
    `);
    cluster.addLayer(marker);
  });
  state.liveMap.addLayer(cluster);
  if (points.length) {
    const bounds = L.latLngBounds(points.map((point) => [point.latitude, point.longitude]));
    state.liveMap.fitBounds(bounds.pad(0.18), { maxZoom: 14 });
  }
  if (points.length && window.L.heatLayer) {
    const heat = L.heatLayer(
      points.map((point) => [point.latitude, point.longitude, point.status === "verified" ? 0.8 : 0.55]),
      {
        radius: 25,
        blur: 20,
        maxZoom: 17,
        minOpacity: 0.18,
      },
    );
    heat.addTo(state.liveMap);
  }
  refreshIcons();
  animateMapMarkers();
}

function showPublicHotspotModal(hotspot) {
  openModal(
    `
      <div class="modal-header">
        <h2>${escapeHtml(hotspot.category_label)}</h2>
        <button class="icon-button" type="button" data-close-modal aria-label="关闭">${icon("x")}</button>
      </div>
      <div class="modal-body">
        <div class="hotspot-modal-summary">
          ${levelBadge(hotspot.level)}
          <span>${hotspot.report_count} 条线索</span>
          <span>置信度 ${Math.round(hotspot.confidence * 100)}%</span>
          <span>${hotspot.radius_m.toFixed(0)} m 范围</span>
        </div>
        <p class="hotspot-modal-address">${escapeHtml(hotspot.summary?.representative_address || "热点区域")}</p>
        <div class="map-detail-evidence">${escapeHtml(hotspot.summary?.evidence?.join("；") || "")}</div>
        ${
          hotspot.recommendation
            ? `<div class="map-detail-action"><strong>建议处理</strong><span>${escapeHtml(hotspot.recommendation.action)}</span></div>`
            : ""
        }
      </div>
    `,
    { compact: true },
  );
  modalRoot.querySelector("[data-close-modal]")?.addEventListener("click", closeModal);
}

async function renderPublicMapPage() {
  appRoot.innerHTML = `
    ${publicHeader("/map")}
    <main class="public-main">
      <section class="page-heading">
        <div class="page-heading-copy">
          <div class="page-kicker">空间热点</div>
          <h1>近期被反复报告的位置</h1>
          <p>热区按问题类型分别分析，坐标已做模糊处理。</p>
        </div>
        <a class="button primary" href="#/">${icon("plus")} 上报新线索</a>
      </section>
      <div class="full-map-layout">
        <section class="map-board">
          <div class="filter-bar" id="public-map-filters">
            <div class="filter-pills">
              ${[
                ["all", "全部"],
                ["garbage", "垃圾堆积"],
                ["bike", "单车混乱"],
                ["ad", "违规广告"],
              ]
                .map(
                  ([key, label]) =>
                    `<button type="button" class="filter-pill ${state.publicMapCategory === key ? "active" : ""}" data-map-category="${key}">${label}</button>`,
                )
                .join("")}
            </div>
            <label class="hotspot-search">
              ${icon("search")}
              <input id="public-hotspot-search" type="search" placeholder="搜索热点或地点" autocomplete="off" />
            </label>
            <span class="header-spacer"></span>
            <span id="public-map-count" class="form-note">正在读取数据</span>
          </div>
          <div class="map-stage" style="height:min(620px,calc(100vh - 220px));min-height:420px">
            <div id="public-map" class="map-canvas"></div>
            ${mapLegend()}
            <div class="reference-view-tools" aria-label="地图视角">
              <button type="button" class="active" data-map-view="3d">3D 视图</button>
              <button type="button" data-map-view="2d">正射</button>
              <button type="button" data-map-view="reset">复位</button>
            </div>
            <div class="maplibre-credit">底图 © OpenStreetMap contributors · OpenFreeMap · MapLibre</div>
            <div id="public-hotspot-detail" class="map-detail-card hidden"></div>
          </div>
        </section>
        <aside class="ranking-panel">
          <div class="ranking-header">
            <h2>热区排序</h2>
            <p id="ranking-note">按时间衰减加权分数排序</p>
          </div>
          <div id="public-ranking-list" class="ranking-list">
            <div class="loading-block"><span class="spinner"></span></div>
          </div>
        </aside>
      </div>
      <section class="public-insight-panel">
        <div class="insight-panel-head">
          <div>
            <h2>近 30 天观察</h2>
            <p>上报趋势、类型构成和热点样本同步展示。</p>
          </div>
          <span class="status-badge status-verified">${icon("database")} 演示数据</span>
        </div>
        <div class="public-insight-grid">
          <div class="public-kpi-stack">
            <div><span>有效线索</span><strong data-count="0">--</strong></div>
            <div><span>参与类型</span><strong>3</strong></div>
            <div><span>形成热区</span><strong data-count="0">--</strong></div>
          </div>
          <div class="insight-chart-card">
            <div class="insight-chart-title"><strong>每日新增</strong><span>近 30 天</span></div>
            <div id="public-trend-chart" class="chart compact-chart"></div>
          </div>
          <div class="insight-chart-card">
            <div class="insight-chart-title"><strong>类型构成</strong><span>按有效线索</span></div>
            <div id="public-category-chart" class="chart compact-chart"></div>
          </div>
        </div>
      </section>
      <div class="method-note">
        ${icon("info")}
        <span>热区表示近期被多次报告的位置，不等同于城市问题总量。置信度同时考虑样本数、时间跨度、状态和定位精度。</span>
      </div>
    </main>
  `;
  refreshIcons();
  animatePage("public");
  await loadPublicMapPage();
  document.querySelectorAll("[data-map-category]").forEach((button) => {
    button.addEventListener("click", () => {
      state.publicMapCategory = button.dataset.mapCategory;
      document.querySelectorAll("[data-map-category]").forEach((item) => {
        item.classList.toggle("active", item === button);
      });
      renderPublicMapMarkers();
      renderPublicRanking();
    });
  });
  document.querySelector("#public-hotspot-search").addEventListener("input", (event) => {
    state.publicMapQuery = event.target.value.trim();
    renderPublicMapMarkers();
    renderPublicRanking();
  });
  document.querySelectorAll("[data-map-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const view = button.dataset.mapView;
      state.publicMap?.setView?.(view);
      document.querySelectorAll("[data-map-view]").forEach((item) => {
        item.classList.toggle(
          "active",
          item.dataset.mapView === (view === "reset" ? "3d" : view),
        );
      });
      pulseElement(button);
    });
  });
}

async function loadPublicMapPage() {
  try {
    const [hotspots, points, stats] = await Promise.all([
      api("/api/public/hotspots"),
      api("/api/public/map-points"),
      api("/api/public/stats"),
    ]);
    state.publicMapData = {
      hotspots: hotspots.hotspots || [],
      points: points || [],
      stats,
    };
    state.publicMap =
      createCityModel("public-map", {
        mode: state.publicMapMode,
        enableRotate: true,
        onHotspotClick: selectPublicHotspot,
      }) || createBaseMap("public-map", DEFAULT_CENTER, 13);
    renderPublicMapMarkers();
    renderPublicRanking();
    renderPublicInsights(stats);
  } catch (error) {
    document.querySelector("#public-ranking-list").innerHTML = `<div class="empty-state">地图数据暂不可用：${escapeHtml(error.message)}</div>`;
    showToast(error.message, "error");
  }
}

function filteredPublicPoints() {
  return (state.publicMapData.points || []).filter(
    (point) => state.publicMapCategory === "all" || point.category === state.publicMapCategory,
  );
}

function filteredPublicHotspots() {
  const query = state.publicMapQuery.toLowerCase();
  return (state.publicMapData.hotspots || []).filter((hotspot) => {
    if (state.publicMapCategory !== "all" && hotspot.category !== state.publicMapCategory) {
      return false;
    }
    if (!query) return true;
    const haystack = [
      hotspot.category_label,
      hotspot.summary?.representative_address,
      hotspot.summary?.evidence?.join(" "),
      `${hotspot.latitude},${hotspot.longitude}`,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}

function renderPublicMapMarkers() {
  if (!state.publicMap) return;
  const points = filteredPublicPoints();
  const hotspots = filteredPublicHotspots();
  if (state.publicMap.setPoints && state.publicMap.setHotspots) {
    state.publicMap.setPoints(points);
    state.publicMap.setHotspots(hotspots);
    state.publicMap.setMode(state.publicMapMode);
    const count = document.querySelector("#public-map-count");
    if (count) count.textContent = `${points.length} 个公开点位 · ${hotspots.length} 个热区`;
    return;
  }
  state.publicMap.eachLayer((layer) => {
    if (layer instanceof L.MarkerClusterGroup || layer instanceof L.Circle || layer instanceof L.HeatLayer) {
      state.publicMap.removeLayer(layer);
    }
  });
  const cluster = buildMarkerCluster();
  points.forEach((point) => {
    const marker = L.marker([point.latitude, point.longitude], {
      icon: categoryIcon(point.category),
    });
    marker.bindPopup(`
      <div class="map-popup">
        <h3>${escapeHtml(CATEGORY_META[point.category]?.label || point.category)}</h3>
        <p>${escapeHtml(point.address_text || "位置已模糊展示")}</p>
        <p>${formatDate(point.reported_at)}</p>
        ${point.thumbnail_url ? `<img src="${point.thumbnail_url}" alt="现场线索照片" loading="lazy" />` : ""}
      </div>
    `);
    cluster.addLayer(marker);
  });
  state.publicMap.addLayer(cluster);
  hotspots.forEach((hotspot) => {
    const color = CATEGORY_META[hotspot.category]?.color || "#536b78";
    const circle = L.circle([hotspot.latitude, hotspot.longitude], {
      radius: Math.min(hotspot.radius_m + 80, 420),
      color,
      weight: hotspot.level === "high" ? 2.5 : 1.6,
      opacity: 0.7,
      fillColor: color,
      fillOpacity: hotspot.level === "high" ? 0.14 : 0.08,
    });
    circle.bindPopup(`
      <div class="map-popup">
        <h3>${escapeHtml(hotspot.category_label)} · ${hotspot.report_count} 条</h3>
        <p>热区强度 ${LEVEL_META[hotspot.level]?.label || hotspot.level} · 置信度 ${Math.round(hotspot.confidence * 100)}%</p>
        <p>${escapeHtml(hotspot.summary?.evidence?.join("；") || "")}</p>
      </div>
    `);
    circle.addTo(state.publicMap);
  });
  if (points.length) {
    state.publicMap.fitBounds(
      L.latLngBounds(points.map((point) => [point.latitude, point.longitude])).pad(0.22),
      { maxZoom: 14 },
    );
  }
  const count = document.querySelector("#public-map-count");
  if (count) count.textContent = `${points.length} 条公开线索 · ${hotspots.length} 个热区`;
  refreshIcons();
  animateMapMarkers();
  animateItems(".ranking-list .hotspot-card", { stagger: 0.055 });
}

function selectPublicHotspot(hotspot) {
  state.selectedPublicHotspot = hotspot;
  const panel = document.querySelector("#public-hotspot-detail");
  if (panel) {
    panel.classList.remove("hidden");
    panel.innerHTML = `
      <button class="map-detail-close" type="button" aria-label="关闭热点详情">${icon("x")}</button>
      <span class="map-detail-kicker">${escapeHtml(hotspot.category_label)}</span>
      <h3>${escapeHtml(hotspot.summary?.representative_address || "热点区域")}</h3>
      <p>${hotspot.report_count} 条线索 · 置信度 ${Math.round(hotspot.confidence * 100)}% · ${hotspot.radius_m.toFixed(0)} m 范围</p>
      <div class="map-detail-evidence">${escapeHtml(hotspot.summary?.evidence?.join("；") || "")}</div>
      ${
        hotspot.recommendation
          ? `<div class="map-detail-action"><strong>建议处理</strong><span>${escapeHtml(hotspot.recommendation.action)}</span></div>`
          : ""
      }
    `;
    panel.querySelector(".map-detail-close").addEventListener("click", () => {
      panel.classList.add("hidden");
    });
    refreshIcons();
    if (window.gsap && !reducedMotion()) {
      window.gsap.fromTo(
        panel,
        { y: 10, autoAlpha: 0 },
        { y: 0, autoAlpha: 1, duration: 0.3, ease: "power3.out" },
      );
    }
  }
  state.publicMap?.flyToHotspot?.(hotspot);
}

function renderPublicInsights(stats) {
  const kpis = document.querySelectorAll(".public-kpi-stack strong");
  if (kpis.length >= 3) {
    kpis[0].dataset.count = stats.total_reports;
    kpis[2].dataset.count = stats.hotspot_count;
    animateCounters(".public-kpi-stack [data-count]");
  }
  if (!window.echarts) return;
  const trendElement = document.querySelector("#public-trend-chart");
  const categoryElement = document.querySelector("#public-category-chart");
  if (!trendElement || !categoryElement) return;
  const trendChart = window.echarts.init(trendElement);
  trendChart.setOption({
    animationDuration: 520,
    grid: { left: 30, right: 12, top: 18, bottom: 24 },
    tooltip: { trigger: "axis" },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: stats.daily_counts.map((item) => item.date.slice(5)),
      axisLine: { lineStyle: { color: "#cbd6ce" } },
      axisTick: { show: false },
      axisLabel: { color: "#748783", fontSize: 9, interval: 4 },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#e7ece8" } },
      axisLabel: { color: "#748783", fontSize: 9 },
    },
    series: [
      {
        type: "line",
        data: stats.daily_counts.map((item) => item.count),
        smooth: 0.25,
        symbol: "circle",
        symbolSize: 4,
        lineStyle: { width: 2.4, color: "#1b6153" },
        itemStyle: { color: "#d86b3e" },
        areaStyle: { color: "rgba(27,97,83,.08)" },
      },
    ],
  });
  const categoryChart = window.echarts.init(categoryElement);
  categoryChart.setOption({
    animationDuration: 520,
    grid: { left: 54, right: 14, top: 18, bottom: 22 },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#e7ece8" } },
      axisLabel: { color: "#748783", fontSize: 9 },
    },
    yAxis: {
      type: "category",
      data: ["垃圾", "单车", "广告"],
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: "#4d625e", fontSize: 10 },
    },
    series: [
      {
        type: "bar",
        barWidth: 14,
        data: [
          { value: stats.category_counts.garbage, itemStyle: { color: "#b95b37" } },
          { value: stats.category_counts.bike, itemStyle: { color: "#28766a" } },
          { value: stats.category_counts.ad, itemStyle: { color: "#b98328" } },
        ],
      },
    ],
  });
  state.charts.push(trendChart, categoryChart);
  animateItems(".public-insight-panel", { stagger: 0 });
}

function renderPublicRanking() {
  const list = document.querySelector("#public-ranking-list");
  if (!list) return;
  const hotspots = filteredPublicHotspots();
  const note = document.querySelector("#ranking-note");
  if (note) {
    const snapshot = state.publicMapData.stats?.hotspot_count;
    note.textContent = snapshot ? `最近计算形成 ${snapshot} 个热区` : "按时间衰减加权分数排序";
  }
  if (!hotspots.length) {
    list.innerHTML = `<div class="empty-state">当前筛选条件下暂无热区</div>`;
    return;
  }
  list.innerHTML = hotspots
    .map(
      (hotspot, index) => `
        <article class="hotspot-card" data-public-hotspot="${hotspot.id}" tabindex="0" role="button">
          <div class="hotspot-card-head">
            <div class="hotspot-title">
              <span class="hotspot-rank">${index + 1}</span>
              <span>
                <strong>${escapeHtml(hotspot.category_label)}</strong>
                <small>${hotspot.report_count} 条线索 · ${hotspot.radius_m.toFixed(0)} m</small>
              </span>
            </div>
            ${levelBadge(hotspot.level)}
          </div>
          <p class="hotspot-evidence">${escapeHtml(hotspot.summary?.evidence?.join("；") || "")}</p>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px">
            <span class="form-note">加权分数 ${hotspot.weighted_score.toFixed(2)}</span>
            ${confidenceBar(hotspot.confidence)}
          </div>
        </article>
      `,
    )
    .join("");
  list.querySelectorAll("[data-public-hotspot]").forEach((card) => {
    const activate = () => {
      const hotspot = filteredPublicHotspots().find(
        (item) => String(item.id) === card.dataset.publicHotspot,
      );
      if (hotspot) selectPublicHotspot(hotspot);
    };
    card.addEventListener("click", activate);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    });
  });
  animateItems(".ranking-list .hotspot-card", { stagger: 0.055 });
}

async function renderMinePage() {
  const codes = savedClueCodes();
  appRoot.innerHTML = `
    ${publicHeader("/mine")}
    <main class="public-main">
      <section class="page-heading">
        <div class="page-heading-copy">
          <div class="page-kicker">本机记录</div>
          <h1>我的上报线索</h1>
          <p>记录只保存在当前浏览器；清除站点数据后将无法恢复。</p>
        </div>
        <a class="button primary" href="#/">${icon("plus")} 继续上报</a>
      </section>
      <section class="mine-panel">
        ${
          codes.length
            ? `<div id="mine-list" class="mine-list"><div class="loading-block"><span class="spinner"></span></div></div>`
            : `<div class="empty-state mine-empty">${icon("notebook-tabs")}<h2>还没有本机上报记录</h2><p>提交成功后，线索编号会自动保存到这里。</p><a class="button primary" href="#/">上报第一条线索</a></div>`
        }
      </section>
    </main>
  `;
  refreshIcons();
  animatePage("public");
  if (!codes.length) return;
  const results = await Promise.allSettled(codes.map((code) => api(`/api/reports/${encodeURIComponent(code)}`)));
  const list = document.querySelector("#mine-list");
  if (!list) return;
  list.innerHTML = results
    .map((result, index) => {
      const code = codes[index];
      if (result.status !== "fulfilled") {
        return `
          <article class="mine-card unavailable">
            <div class="mine-card-copy">
              <span class="mine-code">${escapeHtml(code)}</span>
              <h3>暂时无法读取该线索</h3>
              <p>${escapeHtml(result.reason?.message || "可能已被管理员驳回或删除")}</p>
            </div>
            <button class="button compact" type="button" data-remove-code="${escapeHtml(code)}">移除记录</button>
          </article>
        `;
      }
      const report = result.value;
      return `
        <article class="mine-card">
          ${report.thumbnail_url ? `<img src="${report.thumbnail_url}" alt="线索照片" loading="lazy" />` : `<span class="mine-placeholder">${icon("image-off")}</span>`}
          <div class="mine-card-copy">
            <div class="mine-card-top">
              <span class="mine-code">${escapeHtml(report.public_code)}</span>
              ${statusBadge(report.status)}
            </div>
            <h3>${escapeHtml(CATEGORY_META[report.category]?.label || report.category)}</h3>
            <p>${escapeHtml(report.address_text || "位置已记录")} · ${formatDate(report.reported_at)}</p>
          </div>
          <div class="mine-card-actions">
            <button class="button compact secondary" type="button" data-query-code="${escapeHtml(report.public_code)}">${icon("search")} 查看进度</button>
            <button class="icon-button" type="button" data-remove-code="${escapeHtml(report.public_code)}" aria-label="移除本地记录">${icon("x")}</button>
          </div>
        </article>
      `;
    })
    .join("");
  refreshIcons();
  animateItems(".mine-card", { stagger: 0.055 });
  list.querySelectorAll("[data-query-code]").forEach((button) => {
    button.addEventListener("click", () => {
      window.location.hash = "/query";
      window.setTimeout(() => {
        const input = document.querySelector("#query-code");
        if (input) input.value = button.dataset.queryCode;
        document.querySelector("#query-form")?.requestSubmit();
      }, 80);
    });
  });
  list.querySelectorAll("[data-remove-code]").forEach((button) => {
    button.addEventListener("click", () => {
      const next = savedClueCodes().filter((code) => code !== button.dataset.removeCode);
      window.localStorage.setItem("city_clue_codes", JSON.stringify(next));
      renderMinePage();
    });
  });
}

async function renderQueryPage() {
  appRoot.innerHTML = `
    ${publicHeader("/query")}
    <main class="public-main">
      <section class="page-heading">
        <div class="page-heading-copy">
          <div class="page-kicker">上报回执</div>
          <h1>查询线索处理进度</h1>
          <p>输入提交成功后显示的线索编号。</p>
        </div>
      </section>
      <div class="query-shell">
        <section class="query-panel">
          <form class="query-form" id="query-form">
            <input
              class="filter-control"
              id="query-code"
              name="public_code"
              autocomplete="off"
              placeholder="例如：QS-261129-A1B2"
              aria-label="线索编号"
            />
            <button class="button primary" type="submit">${icon("search")} 查询</button>
          </form>
          <div class="query-result" id="query-result"></div>
        </section>
      </div>
    </main>
  `;
  refreshIcons();
  animatePage("public");
  document.querySelector("#query-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const code = document.querySelector("#query-code").value.trim();
    const result = document.querySelector("#query-result");
    if (!code) {
      showToast("请输入线索编号", "warning");
      return;
    }
    result.innerHTML = `<div class="loading-block"><span class="spinner"></span></div>`;
    try {
      const report = await api(`/api/reports/${encodeURIComponent(code)}`);
      result.innerHTML = renderQueryResult(report);
      refreshIcons();
      animateItems("#query-result .result-summary, #query-result .timeline-step", {
        stagger: 0.06,
      });
    } catch (error) {
      result.innerHTML = `
        <div class="empty-state">
          ${icon("file-question")}
          <p>${escapeHtml(error.message)}</p>
        </div>
      `;
      refreshIcons();
    }
  });
}

function renderQueryResult(report) {
  const statusOrder = ["pending", "verified", "processing", "resolved"];
  const currentIndex = statusOrder.indexOf(report.status);
  const timeline = statusOrder
    .map(
      (status, index) => `
        <div class="timeline-step ${currentIndex >= index ? "done" : ""}">
          <span class="timeline-dot"></span>
          <span>
            <strong>${STATUS_META[status].label}</strong>
            <span>${index === currentIndex ? "当前状态" : index < currentIndex ? "已完成" : "尚未到达"}</span>
          </span>
        </div>
      `,
    )
    .join("");
  return `
    <div class="result-summary">
      ${report.thumbnail_url ? `<img src="${report.thumbnail_url}" alt="线索照片" />` : ""}
      <div class="result-summary-copy">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <h2>${escapeHtml(CATEGORY_META[report.category]?.label || report.category)}</h2>
          ${statusBadge(report.status)}
        </div>
        <p class="form-note" style="margin:6px 0">编号 ${escapeHtml(report.public_code)} · ${escapeHtml(report.address_text || "位置已记录")}</p>
        <p style="margin:0;color:var(--ink-soft);font-size:12px">${escapeHtml(report.description || "未填写补充说明")}</p>
        ${report.is_demo ? `<span class="status-badge status-processing" style="margin-top:9px;display:inline-flex">演示数据</span>` : ""}
      </div>
    </div>
    ${
      ["rejected", "duplicate"].includes(report.status)
        ? `<div class="method-note">${icon("info")}<span>该线索当前标记为${escapeHtml(STATUS_META[report.status].label)}，如有疑问请联系管理员核实。</span></div>`
        : `<div class="timeline">${timeline}</div>`
    }
  `;
}

function renderAdminLogin() {
  appRoot.innerHTML = `
    <main class="admin-login-page">
      <div class="login-shell">
        <aside class="login-aside">
          <a class="brand" href="#/">
            <span class="brand-mark">${icon("landmark")}</span>
            <span>
              <span class="brand-name">共建共享美好城市</span>
              <span class="brand-meta">城市共治线索地图</span>
            </span>
          </a>
          <div>
            <h1>核实线索，识别重复出现的问题位置</h1>
            <p>管理端可查看原始坐标、照片和状态记录，并运行最近 30 天的空间热点分析。</p>
          </div>
          <span class="login-aside-footer">物联网 2401 班 · 蛋仔派对小队</span>
        </aside>
        <section class="login-form-wrap">
          <h2>管理后台登录</h2>
          <p>账号由项目管理员配置。</p>
          <form class="login-form" id="login-form">
            <div class="field">
              <label for="admin-username">账号</label>
              <input id="admin-username" name="username" autocomplete="username" required />
            </div>
            <div class="field">
              <label for="admin-password">密码</label>
              <input id="admin-password" name="password" type="password" autocomplete="current-password" required />
            </div>
            <button class="button primary" type="submit" id="login-submit">${icon("log-in")} 登录</button>
            <a class="button" href="#/">${icon("arrow-left")} 返回公开端</a>
          </form>
        </section>
      </div>
    </main>
  `;
  refreshIcons();
  animatePage("login");
  document.querySelector("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = document.querySelector("#login-submit");
    button.disabled = true;
    button.innerHTML = `${icon("loader-circle")} 正在登录`;
    refreshIcons();
    try {
      const result = await api("/api/admin/login", {
        method: "POST",
        body: {
          username: document.querySelector("#admin-username").value.trim(),
          password: document.querySelector("#admin-password").value,
        },
      });
      saveSession({
        access_token: result.access_token,
        username: result.username,
      });
      await renderAdminPage();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
      button.innerHTML = `${icon("log-in")} 登录`;
      refreshIcons();
    }
  });
}

function adminHeaderTitles() {
  return {
    map: ["线索地图总览", "查看最新上报、空间热区与处置优先级"],
    reports: ["线索列表", "筛选、核实并更新线索处理状态"],
    hotspots: ["热区与建议", "查看聚类证据并将建议交办给责任方"],
  };
}

async function renderAdminPage() {
  if (!state.session?.access_token) {
    renderAdminLogin();
    return;
  }
  appRoot.innerHTML = `
    <div class="admin-shell">
      <aside class="admin-sidebar">
        <a class="brand" href="#/">
          <span class="brand-mark">${icon("landmark")}</span>
          <span>
            <span class="brand-name">共建共享美好城市</span>
            <span class="brand-meta">城市共治线索地图</span>
          </span>
        </a>
        <nav class="sidebar-nav" aria-label="管理后台导航">
          <button class="sidebar-button ${state.adminTab === "map" ? "active" : ""}" data-admin-tab="map">
            ${icon("map")} 地图总览
          </button>
          <button class="sidebar-button ${state.adminTab === "reports" ? "active" : ""}" data-admin-tab="reports">
            ${icon("list-filter")} 线索列表
          </button>
          <button class="sidebar-button ${state.adminTab === "hotspots" ? "active" : ""}" data-admin-tab="hotspots">
            ${icon("radar")} 热区与建议
          </button>
        </nav>
        <span class="sidebar-spacer"></span>
        <div class="sidebar-session">
          <strong>${escapeHtml(state.session.username || "管理员")}</strong>
          <button class="button compact" type="button" id="logout-button" style="width:100%;background:transparent;color:#eaf3ef;border-color:rgba(255,255,255,.18)">
            ${icon("log-out")} 退出登录
          </button>
        </div>
      </aside>
      <main class="admin-main">
        <header class="admin-topbar">
          <div>
            <h1 id="admin-title">${adminHeaderTitles()[state.adminTab][0]}</h1>
            <p id="admin-subtitle">${adminHeaderTitles()[state.adminTab][1]}</p>
          </div>
          <div class="admin-actions">
            <button class="button compact" type="button" id="export-csv">${icon("file-down")} CSV</button>
            <button class="button compact" type="button" id="export-xlsx">${icon("sheet")} Excel</button>
            <button class="button compact secondary" type="button" id="recalculate-hotspots">
              ${icon("refresh-cw")} 重算热区
            </button>
          </div>
        </header>
        <section id="admin-content" class="admin-content">
          <div class="loading-block"><span class="spinner"></span></div>
        </section>
      </main>
    </div>
  `;
  refreshIcons();
  animatePage("admin");
  setupAdminShellEvents();
  await renderAdminTab();
}

function setupAdminShellEvents() {
  document.querySelectorAll("[data-admin-tab]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.adminTab = button.dataset.adminTab;
      const titles = adminHeaderTitles();
      document.querySelector("#admin-title").textContent = titles[state.adminTab][0];
      document.querySelector("#admin-subtitle").textContent = titles[state.adminTab][1];
      document.querySelectorAll("[data-admin-tab]").forEach((item) => {
        item.classList.toggle("active", item === button);
      });
      cleanupChartAndAdminMap();
      await renderAdminTab();
    });
  });
  document.querySelector("#logout-button").addEventListener("click", () => {
    saveSession(null);
    state.adminTab = "map";
    renderAdminLogin();
  });
  document.querySelector("#recalculate-hotspots").addEventListener("click", recalculateHotspots);
  document.querySelector("#export-csv").addEventListener("click", () => downloadExport("csv"));
  document.querySelector("#export-xlsx").addEventListener("click", () => downloadExport("xlsx"));
}

function cleanupChartAndAdminMap() {
  state.charts.forEach((chart) => {
    try {
      chart.dispose();
    } catch {
      // Ignore disposed charts.
    }
  });
  state.charts = [];
  if (state.adminMap) {
    try {
      if (typeof state.adminMap.destroy === "function") state.adminMap.destroy();
      else state.adminMap.remove();
    } catch {
      // Ignore removed maps.
    }
    state.adminMap = null;
  }
}

async function renderAdminTab() {
  if (state.adminTab === "map") await renderAdminMapTab();
  if (state.adminTab === "reports") await renderAdminReportsTab();
  if (state.adminTab === "hotspots") await renderAdminHotspotsTab();
}

function statCard(label, value, note, iconName, className = "") {
  return `
    <article class="stat-card">
      <div class="stat-card-top">
        <span>${label}</span>
        <span class="stat-icon ${className}">${icon(iconName)}</span>
      </div>
      <strong data-count="${value}">${value}</strong>
      <small>${note}</small>
    </article>
  `;
}

async function renderAdminMapTab() {
  const container = document.querySelector("#admin-content");
  try {
    const [stats, hotspots, reports] = await Promise.all([
      api("/api/admin/stats", { auth: true }),
      api("/api/admin/hotspots", { auth: true }),
      api("/api/admin/reports?per_page=100", { auth: true }),
    ]);
    container.innerHTML = `
      <div class="stats-grid">
        ${statCard("全部线索", stats.total_reports, "含演示数据", "inbox", "")}
        ${statCard("待核实", stats.pending_reports, "需要管理员处理", "clock-3", "warm")}
        ${statCard("处理中", stats.processing_reports, "已进入处置流程", "wrench", "blue")}
        ${statCard("已解决", stats.resolved_reports, "完成状态记录", "circle-check-big", "sand")}
      </div>
      <div class="admin-dashboard-grid">
        <section class="admin-map-board">
          <div class="admin-map-header">
            <div>
              <h2>精确点位与热区</h2>
              <span class="map-meta" id="admin-map-meta">正在载入 ${reports.total} 条线索</span>
            </div>
            <div class="table-filters">
              <select class="filter-control" id="admin-map-category">
                <option value="">全部类型</option>
                <option value="garbage">垃圾堆积</option>
                <option value="bike">单车混乱</option>
                <option value="ad">违规广告</option>
              </select>
              <select class="filter-control" id="admin-map-status">
                <option value="">全部状态</option>
                <option value="pending">待核实</option>
                <option value="verified">已核实</option>
                <option value="processing">处理中</option>
                <option value="resolved">已解决</option>
              </select>
            </div>
          </div>
          <div class="admin-map-shell">
            <div id="admin-map" class="admin-map"></div>
            ${mapLegend()}
            <div class="reference-view-tools" aria-label="地图视角">
              <button type="button" class="active" data-admin-map-view="3d">3D 视图</button>
              <button type="button" data-admin-map-view="2d">正射</button>
              <button type="button" data-admin-map-view="reset">复位</button>
            </div>
            <div class="maplibre-credit">底图 © OpenStreetMap contributors · OpenFreeMap · MapLibre</div>
          </div>
        </section>
        <aside class="admin-side-panel">
          <div class="side-panel-header">
            <div>
              <h2>热点优先级</h2>
              <p>${hotspots.hotspots?.length || 0} 个热区 · 样本加权排序</p>
            </div>
            ${icon("radar")}
          </div>
          <div class="admin-hotspot-list" id="admin-hotspot-summary">
            ${
              hotspots.hotspots?.length
                ? hotspots.hotspots
                    .map(
                      (hotspot) => `
                        <article class="admin-hotspot-item" data-focus-hotspot="${hotspot.id}">
                          <h3>
                            ${icon(CATEGORY_META[hotspot.category]?.icon || "circle-help")}
                            ${escapeHtml(hotspot.category_label)}
                            ${levelBadge(hotspot.level)}
                          </h3>
                          <p>${hotspot.report_count} 条线索 · 置信度 ${Math.round(hotspot.confidence * 100)}% · 分数 ${hotspot.weighted_score.toFixed(2)}</p>
                        </article>
                      `,
                    )
                    .join("")
                : `<div class="empty-state">暂无热区</div>`
            }
          </div>
        </aside>
      </div>
      <div class="chart-grid">
        <section class="chart-card">
          <h2>近 30 天上报趋势</h2>
          <p>按上报日期统计，不含已驳回线索</p>
          <div id="trend-chart" class="chart"></div>
        </section>
        <section class="chart-card">
          <h2>问题类型构成</h2>
          <p>当前数据库中三类线索数量</p>
          <div id="category-chart" class="chart"></div>
        </section>
      </div>
    `;
    refreshIcons();
    state.adminMap =
      createCityModel("admin-map", {
        mode: state.adminMapMode,
        enableRotate: true,
        onHotspotClick: showPublicHotspotModal,
      }) || createBaseMap("admin-map", DEFAULT_CENTER, 13);
    state.adminMapData = { reports: reports.items, hotspots: hotspots.hotspots || [] };
    renderAdminMapMarkers();
    renderAdminCharts(stats);
    animateCounters(".stat-card [data-count]");
    animateItems(".stat-card", { stagger: 0.07 });
    animateItems(".admin-hotspot-item", { stagger: 0.045, delay: 0.18 });
    document.querySelector("#admin-map-category").value = state.adminMapFilters.category;
    document.querySelector("#admin-map-status").value = state.adminMapFilters.status;
    document.querySelector("#admin-map-category").addEventListener("change", (event) => {
      state.adminMapFilters.category = event.target.value;
      renderAdminMapMarkers();
    });
    document.querySelector("#admin-map-status").addEventListener("change", (event) => {
      state.adminMapFilters.status = event.target.value;
      renderAdminMapMarkers();
    });
    document.querySelectorAll("[data-admin-map-view]").forEach((button) => {
      button.addEventListener("click", () => {
        const view = button.dataset.adminMapView;
        state.adminMap?.setView?.(view);
        document.querySelectorAll("[data-admin-map-view]").forEach((item) => {
          item.classList.toggle(
            "active",
            item.dataset.adminMapView === (view === "reset" ? "3d" : view),
          );
        });
        pulseElement(button);
      });
    });
    document.querySelectorAll("[data-focus-hotspot]").forEach((button) => {
      button.addEventListener("click", () => {
        const hotspot = state.adminMapData.hotspots.find(
          (item) => String(item.id) === button.dataset.focusHotspot,
        );
        if (!hotspot) return;
        if (state.adminMap.flyToHotspot) state.adminMap.flyToHotspot(hotspot);
        else state.adminMap.flyTo([hotspot.latitude, hotspot.longitude], 16, { duration: 0.7 });
      });
    });
  } catch (error) {
    container.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
    if (error.status === 401) renderAdminLogin();
  }
}

function renderAdminMapMarkers() {
  if (!state.adminMap || !state.adminMapData) return;
  const { reports, hotspots } = state.adminMapData;
  const filtered = reports.filter(
    (report) =>
      (!state.adminMapFilters.category || report.category === state.adminMapFilters.category) &&
      (!state.adminMapFilters.status || report.status === state.adminMapFilters.status),
  );
  if (state.adminMap.setPoints && state.adminMap.setHotspots) {
    state.adminMap.setPoints(filtered);
    state.adminMap.setHotspots(hotspots);
    state.adminMap.setMode(state.adminMapMode);
    const meta = document.querySelector("#admin-map-meta");
    if (meta) meta.textContent = `显示 ${filtered.length} 条线索 · ${hotspots.length} 个热区`;
    return;
  }
  state.adminMap.eachLayer((layer) => {
    if (layer instanceof L.MarkerClusterGroup || layer instanceof L.Circle) {
      state.adminMap.removeLayer(layer);
    }
  });
  const cluster = buildMarkerCluster();
  filtered.forEach((report) => {
    const marker = L.marker([report.latitude, report.longitude], {
      icon: categoryIcon(report.category),
    });
    marker.bindPopup(`
      <div class="map-popup">
        <h3>${escapeHtml(CATEGORY_META[report.category]?.label || report.category)}</h3>
        <p>${escapeHtml(report.address_text || "未填写地点")}</p>
        <p>${escapeHtml(report.public_code)} · ${STATUS_META[report.status]?.label || report.status}</p>
        <button class="button compact secondary" type="button" data-open-report="${report.id}">查看详情</button>
      </div>
    `);
    marker.on("popupopen", () => {
      document.querySelector(`[data-open-report="${report.id}"]`)?.addEventListener("click", () => {
        showReportDetail(report.id);
      });
    });
    cluster.addLayer(marker);
  });
  state.adminMap.addLayer(cluster);
  hotspots.forEach((hotspot) => {
    const color = CATEGORY_META[hotspot.category]?.color || "#536b78";
    L.circle([hotspot.latitude, hotspot.longitude], {
      radius: hotspot.radius_m,
      color,
      weight: 2,
      opacity: 0.7,
      fillColor: color,
      fillOpacity: 0.1,
    }).addTo(state.adminMap);
  });
  if (filtered.length) {
    state.adminMap.fitBounds(
      L.latLngBounds(filtered.map((report) => [report.latitude, report.longitude])).pad(0.22),
      { maxZoom: 14 },
    );
  }
  const meta = document.querySelector("#admin-map-meta");
  if (meta) meta.textContent = `显示 ${filtered.length} 条线索 · ${hotspots.length} 个热区`;
  refreshIcons();
  animateMapMarkers();
}

function renderAdminCharts(stats) {
  state.charts.forEach((chart) => chart.dispose());
  state.charts = [];
  const trendElement = document.querySelector("#trend-chart");
  const categoryElement = document.querySelector("#category-chart");
  if (!trendElement || !categoryElement || !window.echarts) return;
  const trendChart = echarts.init(trendElement);
  trendChart.setOption({
    animationDuration: 450,
    grid: { left: 34, right: 18, top: 24, bottom: 30 },
    tooltip: { trigger: "axis" },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: stats.daily_counts.map((item) => item.date.slice(5)),
      axisLine: { lineStyle: { color: "#d8e1dc" } },
      axisTick: { show: false },
      axisLabel: { color: "#748387", fontSize: 10, interval: 4 },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#edf2ee" } },
      axisLabel: { color: "#748387", fontSize: 10 },
    },
    series: [
      {
        type: "line",
        data: stats.daily_counts.map((item) => item.count),
        smooth: 0.2,
        symbol: "circle",
        symbolSize: 5,
        lineStyle: { width: 2.5, color: "#1c6658" },
        itemStyle: { color: "#1c6658" },
        areaStyle: { color: "rgba(28,102,88,.1)" },
      },
    ],
  });
  const categoryChart = echarts.init(categoryElement);
  const categories = ["garbage", "bike", "ad"];
  categoryChart.setOption({
    animationDuration: 450,
    grid: { left: 72, right: 22, top: 18, bottom: 22 },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#edf2ee" } },
      axisLabel: { color: "#748387", fontSize: 10 },
    },
    yAxis: {
      type: "category",
      data: categories.map((item) => CATEGORY_META[item].short),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: "#53666a", fontSize: 11 },
    },
    series: [
      {
        type: "bar",
        barWidth: 16,
        data: categories.map((item) => ({
          value: stats.category_counts[item] || 0,
          itemStyle: { color: CATEGORY_META[item].color, borderRadius: [0, 4, 4, 0] },
        })),
      },
    ],
  });
  state.charts.push(trendChart, categoryChart);
  animateItems(".chart-card", { stagger: 0.08 });
}

async function renderAdminReportsTab() {
  const container = document.querySelector("#admin-content");
  container.innerHTML = `<div class="loading-block"><span class="spinner"></span></div>`;
  try {
    const query = new URLSearchParams({
      page: String(state.adminPage),
      per_page: "20",
    });
    if (state.adminFilters.category) query.set("category", state.adminFilters.category);
    if (state.adminFilters.status) query.set("status", state.adminFilters.status);
    if (state.adminFilters.q) query.set("q", state.adminFilters.q);
    const result = await api(`/api/admin/reports?${query}`, { auth: true });
    container.innerHTML = `
      <section class="table-shell">
        <div class="table-toolbar">
          <div class="table-filters">
            <select class="filter-control" id="table-category">
              <option value="">全部类型</option>
              <option value="garbage" ${state.adminFilters.category === "garbage" ? "selected" : ""}>垃圾堆积</option>
              <option value="bike" ${state.adminFilters.category === "bike" ? "selected" : ""}>单车混乱</option>
              <option value="ad" ${state.adminFilters.category === "ad" ? "selected" : ""}>违规广告</option>
            </select>
            <select class="filter-control" id="table-status">
              <option value="">全部状态</option>
              ${Object.entries(STATUS_META)
                .map(
                  ([key, value]) =>
                    `<option value="${key}" ${state.adminFilters.status === key ? "selected" : ""}>${value.label}</option>`,
                )
                .join("")}
            </select>
            <input class="filter-control search" id="table-search" placeholder="编号、地点或说明" value="${escapeHtml(state.adminFilters.q)}" />
            <button class="button compact secondary" id="table-apply" type="button">${icon("filter")} 筛选</button>
            <button class="button compact" id="table-reset" type="button">重置</button>
          </div>
          <span class="form-note">共 ${result.total} 条</span>
        </div>
        <div class="table-scroll">
          ${
            result.items.length
              ? `<table class="data-table">
                  <thead>
                    <tr>
                      <th>照片</th>
                      <th>编号</th>
                      <th>类型</th>
                      <th>地点</th>
                      <th>状态</th>
                      <th>严重程度</th>
                      <th>上报时间</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${result.items
                      .map(
                        (report) => `
                          <tr data-report-row="${report.id}">
                            <td>${report.thumbnail_url ? `<img class="thumb" src="${report.thumbnail_url}" alt="线索照片" loading="lazy" />` : ""}</td>
                            <td><strong>${escapeHtml(report.public_code)}</strong>${report.is_demo ? `<span class="status-badge status-processing" style="margin-left:6px">演示</span>` : ""}</td>
                            <td>${escapeHtml(CATEGORY_META[report.category]?.label || report.category)}</td>
                            <td>${escapeHtml(report.address_text || "未填写")}</td>
                            <td>${statusBadge(report.status)}</td>
                            <td>${SEVERITY_META[report.severity] || report.severity}</td>
                            <td>${formatDate(report.reported_at)}</td>
                            <td class="actions"><button class="icon-button" type="button" aria-label="查看详情">${icon("chevron-right")}</button></td>
                          </tr>
                        `,
                      )
                      .join("")}
                  </tbody>
                </table>`
              : `<div class="table-empty">没有符合条件的线索</div>`
          }
        </div>
        <div class="pagination">
          <span>第 ${state.adminPage} 页</span>
          <button class="button compact" type="button" id="prev-page" ${state.adminPage <= 1 ? "disabled" : ""}>${icon("chevron-left")} 上一页</button>
          <button class="button compact" type="button" id="next-page" ${state.adminPage * 20 >= result.total ? "disabled" : ""}>下一页 ${icon("chevron-right")}</button>
        </div>
      </section>
    `;
    refreshIcons();
    animateItems("[data-report-row]", { stagger: 0.018 });
    document.querySelector("#table-apply").addEventListener("click", () => {
      state.adminFilters.category = document.querySelector("#table-category").value;
      state.adminFilters.status = document.querySelector("#table-status").value;
      state.adminFilters.q = document.querySelector("#table-search").value.trim();
      state.adminPage = 1;
      renderAdminReportsTab();
    });
    document.querySelector("#table-reset").addEventListener("click", () => {
      state.adminFilters = { category: "", status: "", q: "" };
      state.adminPage = 1;
      renderAdminReportsTab();
    });
    document.querySelectorAll("[data-report-row]").forEach((row) => {
      row.addEventListener("click", () => showReportDetail(Number(row.dataset.reportRow)));
    });
    document.querySelector("#prev-page").addEventListener("click", () => {
      if (state.adminPage > 1) {
        state.adminPage -= 1;
        renderAdminReportsTab();
      }
    });
    document.querySelector("#next-page").addEventListener("click", () => {
      state.adminPage += 1;
      renderAdminReportsTab();
    });
  } catch (error) {
    container.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
    if (error.status === 401) renderAdminLogin();
  }
}

async function showReportDetail(reportId) {
  try {
    const report = await api(`/api/admin/reports/${reportId}`, { auth: true });
    const media = report.media?.[0];
    openModal(`
      <div class="modal-header">
        <h2>${escapeHtml(report.public_code)}</h2>
        <button class="icon-button" type="button" data-close-modal aria-label="关闭">${icon("x")}</button>
      </div>
      <div class="modal-body">
        <div class="modal-grid">
          <div>
            ${media ? `<img class="detail-photo" src="${media.url}" alt="线索现场照片" />` : ""}
            ${report.media?.length > 1 ? `<div class="photo-preview" style="margin-top:8px">${report.media.slice(1).map((item) => `<div class="photo-preview-item"><img src="${item.thumbnail_url}" alt="线索照片" /></div>`).join("")}</div>` : ""}
          </div>
          <div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              ${statusBadge(report.status)}
              <span class="status-badge status-processing">${escapeHtml(CATEGORY_META[report.category]?.label || report.category)}</span>
              ${report.is_demo ? `<span class="status-badge status-pending">演示数据</span>` : ""}
            </div>
            <dl class="detail-list">
              <dt>地点</dt><dd>${escapeHtml(report.address_text || "未填写")}</dd>
              <dt>坐标</dt><dd>${report.latitude.toFixed(6)}, ${report.longitude.toFixed(6)}</dd>
              <dt>定位精度</dt><dd>${report.location_accuracy_m != null ? `${Math.round(report.location_accuracy_m)} 米` : "未提供"}</dd>
              <dt>严重程度</dt><dd>${SEVERITY_META[report.severity] || report.severity}</dd>
              <dt>上报时间</dt><dd>${formatDate(report.reported_at)}</dd>
            </dl>
            <p style="margin:0 0 12px;color:var(--ink-soft);font-size:12px">${escapeHtml(report.description || "未填写补充说明")}</p>
            <div class="modal-status-form">
              <label class="form-note" for="detail-status">更新处理状态</label>
              <select class="filter-control" id="detail-status">
                ${Object.entries(STATUS_META)
                  .map(
                    ([key, value]) =>
                      `<option value="${key}" ${report.status === key ? "selected" : ""}>${value.label}</option>`,
                  )
                  .join("")}
              </select>
              <textarea class="field textarea" id="detail-note" placeholder="处理说明（可选）" style="min-height:64px;padding:9px;border:1px solid var(--line);border-radius:6px"></textarea>
              <div class="modal-action-row">
                <button class="button primary compact" type="button" id="save-status">${icon("save")} 保存状态</button>
                <button class="button compact" type="button" data-close-modal>关闭</button>
              </div>
            </div>
          </div>
        </div>
        <div class="detail-history">
          <h3>状态记录</h3>
          ${
            report.history?.length
              ? report.history
                  .map(
                    (item) => `
                      <div class="history-row">
                        <span>${item.from_status ? `${STATUS_META[item.from_status]?.label || item.from_status} → ` : ""}${STATUS_META[item.to_status]?.label || item.to_status}${item.note ? ` · ${escapeHtml(item.note)}` : ""}</span>
                        <span>${formatDate(item.created_at)}</span>
                      </div>
                    `,
                  )
                  .join("")
              : `<span class="form-note">暂无状态记录</span>`
          }
        </div>
      </div>
    `);
    modalRoot.querySelector("[data-close-modal]")?.addEventListener("click", closeModal);
    modalRoot.querySelector("#save-status").addEventListener("click", async () => {
      const status = document.querySelector("#detail-status").value;
      const note = document.querySelector("#detail-note").value.trim();
      const button = document.querySelector("#save-status");
      button.disabled = true;
      button.innerHTML = `${icon("loader-circle")} 保存中`;
      refreshIcons();
      try {
        await api(`/api/admin/reports/${report.id}/status`, {
          method: "PATCH",
          auth: true,
          body: { status, note },
        });
        showToast("状态已更新");
        closeModal();
        if (state.adminTab === "reports") await renderAdminReportsTab();
        if (state.adminTab === "map") await renderAdminMapTab();
      } catch (error) {
        showToast(error.message, "error");
      } finally {
        button.disabled = false;
        button.innerHTML = `${icon("save")} 保存状态`;
        refreshIcons();
      }
    });
  } catch (error) {
    showToast(error.message, "error");
    if (error.status === 401) renderAdminLogin();
  }
}

async function renderAdminHotspotsTab() {
  const container = document.querySelector("#admin-content");
  container.innerHTML = `<div class="loading-block"><span class="spinner"></span></div>`;
  try {
    const data = await api("/api/admin/hotspots", { auth: true });
    const hotspots = data.hotspots || [];
    const snapshot = data.snapshot;
    container.innerHTML = `
      <div class="recommendation-layout">
        <section class="recommendation-list">
          ${
            hotspots.length
              ? hotspots
                  .map(
                    (hotspot) => `
                      <article class="recommendation-card">
                        <div class="recommendation-card-head">
                          <div>
                            <h2>${escapeHtml(hotspot.category_label)}</h2>
                            <p class="hotspot-meta">
                              ${hotspot.report_count} 条线索 · ${hotspot.radius_m.toFixed(0)} m 范围 · 置信度 ${Math.round(hotspot.confidence * 100)}%
                            </p>
                          </div>
                          ${levelBadge(hotspot.level)}
                        </div>
                        <div class="recommendation-body">
                          <div class="recommendation-box">
                            <strong>${icon("lightbulb")} 处置建议</strong>
                            <p>${escapeHtml(hotspot.recommendations?.[0]?.action || "暂无建议")}</p>
                          </div>
                          <div class="recommendation-box">
                            <strong>${icon("file-search")} 判断依据</strong>
                            <p>${escapeHtml(hotspot.recommendations?.[0]?.evidence || hotspot.summary?.evidence?.join("；") || "")}</p>
                          </div>
                        </div>
                        <div class="recommendation-actions">
                          <span class="recommendation-status">建议接收方：${escapeHtml(hotspot.recommendations?.[0]?.suggested_owner || "待分派")}</span>
                          ${
                            hotspot.recommendations?.[0]
                              ? `
                                <button class="button compact secondary" type="button" data-recommendation="${hotspot.recommendations[0].id}" data-rec-status="accepted">${icon("check")} 采纳</button>
                                <button class="button compact" type="button" data-recommendation="${hotspot.recommendations[0].id}" data-rec-status="ignored">${icon("x")} 忽略</button>
                              `
                              : ""
                          }
                        </div>
                      </article>
                    `,
                  )
                  .join("")
              : `<div class="empty-state">当前没有可展示的热区</div>`
          }
        </section>
        <aside class="snapshot-panel">
          <h2>本次分析</h2>
          ${
            snapshot
              ? `
                <div class="snapshot-row"><span>计算时间</span><strong>${formatDate(snapshot.calculated_at, false)}</strong></div>
                <div class="snapshot-row"><span>分析窗口</span><strong>${snapshot.parameters?.window_days || 30} 天</strong></div>
                <div class="snapshot-row"><span>空间阈值</span><strong>${snapshot.parameters?.eps_m || 250} 米</strong></div>
                <div class="snapshot-row"><span>最少样本</span><strong>${snapshot.parameters?.min_samples || 3} 条</strong></div>
                <div class="snapshot-row"><span>热区数量</span><strong>${snapshot.cluster_count}</strong></div>
              `
              : `<p class="form-note">尚未运行热点分析</p>`
          }
          <button class="button compact" type="button" id="snapshot-recalculate">${icon("refresh-cw")} 重新计算</button>
        </aside>
      </div>
    `;
    refreshIcons();
    animateItems(".recommendation-card", { stagger: 0.06 });
    document.querySelector("#snapshot-recalculate").addEventListener("click", recalculateHotspots);
    document.querySelectorAll("[data-recommendation]").forEach((button) => {
      button.addEventListener("click", async () => {
        const original = button.innerHTML;
        button.disabled = true;
        button.innerHTML = `${icon("loader-circle")} 保存`;
        refreshIcons();
        try {
          await api(`/api/admin/recommendations/${button.dataset.recommendation}`, {
            method: "PATCH",
            auth: true,
            body: { status: button.dataset.recStatus, note: "" },
          });
          showToast("建议状态已更新");
          await renderAdminHotspotsTab();
        } catch (error) {
          button.disabled = false;
          button.innerHTML = original;
          refreshIcons();
          showToast(error.message, "error");
        }
      });
    });
  } catch (error) {
    container.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
    if (error.status === 401) renderAdminLogin();
  }
}

async function recalculateHotspots() {
  const button = document.querySelector("#recalculate-hotspots");
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = `${icon("loader-circle")} 计算中`;
  refreshIcons();
  try {
    const result = await api("/api/admin/hotspots/recalculate?window_days=30", {
      method: "POST",
      auth: true,
    });
    showToast(`已重算 ${result.cluster_count} 个热区`);
    await renderAdminTab();
  } catch (error) {
    showToast(error.message, "error");
    if (error.status === 401) renderAdminLogin();
  } finally {
    button.disabled = false;
    button.innerHTML = original;
    refreshIcons();
  }
}

async function downloadExport(format) {
  const params = new URLSearchParams();
  if (state.adminFilters.category) params.set("category", state.adminFilters.category);
  if (state.adminFilters.status) params.set("status", state.adminFilters.status);
  if (state.adminFilters.q) params.set("q", state.adminFilters.q);
  try {
    const response = await fetch(`/api/admin/export.${format}?${params}`, {
      headers: { Authorization: `Bearer ${state.session.access_token}` },
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.detail || "导出失败");
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `city-clues.${format}`;
    link.click();
    URL.revokeObjectURL(objectUrl);
    showToast(`${format.toUpperCase()} 已导出`);
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function renderRoute() {
  stopPageMotion();
  cleanupVisuals();
  closeModal();
  const route = currentRoute();
  try {
    if (route === "/admin") {
      await renderAdminPage();
    } else if (route === "/map") {
      await renderPublicMapPage();
    } else if (route === "/mine") {
      await renderMinePage();
    } else if (route === "/query") {
      await renderQueryPage();
    } else {
      await renderReportPage();
    }
  } catch (error) {
    appRoot.innerHTML = `
      <main class="public-main">
        <div class="workspace-panel" style="padding:28px">
          <h1 style="margin:0;font-size:24px">页面暂时无法加载</h1>
          <p style="color:var(--ink-muted)">${escapeHtml(error.message)}</p>
          <button class="button primary" type="button" onclick="location.reload()">重新加载</button>
        </div>
      </main>
    `;
    refreshIcons();
  }
}

window.addEventListener("hashchange", renderRoute);
window.addEventListener("resize", () => {
  state.charts.forEach((chart) => {
    try {
      chart.resize();
    } catch {
      // Ignore resizing disposed charts.
    }
  });
  for (const map of [state.reportMap, state.liveMap, state.publicMap, state.adminMap]) {
    if (map?.getContainer?.()?.isConnected) {
      window.setTimeout(() => {
        if (map.getContainer?.()?.isConnected) {
          try {
            map.invalidateSize();
          } catch {
            // Ignore maps that were removed while the resize event was queued.
          }
        }
      }, 80);
    }
  }
});

renderRoute();
