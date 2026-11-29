# 共建共享美好城市・城市共治线索地图

劳动实践项目的可运行 Web MVP，支持公众上传照片与定位、管理员核实线索、空间热点聚类和处置建议。

## 功能

- 三类线索：垃圾堆积、共享单车摆放混乱、牛皮癣小广告
- 公开端：照片上传、地图选点、设备定位、线索编号查询
- 管理端：登录、地图总览、筛选、状态流转、热区重算、建议采纳、CSV/Excel 导出
- 图片处理：格式与大小校验、压缩、缩略图、清除 EXIF
- 空间分析：按类型分组、Haversine 距离、DBSCAN 聚类、14 天时间半衰期权重
- 建议规则：根据类型、重复天数、样本数量、地址关键词生成可解释建议
- 演示数据：脚本自动生成并标记 `is_demo=true`
- 视觉方向：城市导视系统，深市政绿、信号橙、冷雾灰底
- 动效：GSAP 页面入场、地图标记揭示、数字增长、弹窗、提示和交互反馈，并遵循 `prefers-reduced-motion`
- 3D 地图：MapLibre GL JS + OpenFreeMap 真实矢量底图、OSM 建筑白模、热点环和点位标记
- 地图工具：3D 视图、正射视图、视角复位、热点搜索和热点详情
- 公开数据：近 30 天趋势、类型构成、热点证据与公开处置建议
- 我的线索：当前浏览器保存最近 20 个上报编号并查询处理进度

## 启动

当前环境已安装依赖；新环境执行：

```powershell
python -m pip install -r requirements.txt
```

启动：

```powershell
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

打开：

- 公开端：<http://127.0.0.1:8000/>
- 管理端：<http://127.0.0.1:8000/#/admin>
- API 文档：<http://127.0.0.1:8000/docs>

地图使用与参考页一致的 MapLibre GL JS + OpenFreeMap `liberty` 矢量样式。MapLibre 载入 OpenFreeMap 的 OpenMapTiles 数据后，关闭原始建筑挤出层，重新绘制浅灰白模建筑，并将底图标注过滤为中文。道路、绿地、水系和真实地名均来自在线矢量底图。

运行浏览器需要能够访问 `tiles.openfreemap.org`。MapLibre 运行库已经本地化，不依赖 unpkg CDN。

地图默认视图为倾斜 58°、方位角 -20° 的 3D 视角，可通过“3D 视图”“正射”“复位”切换。热点使用圆形 GeoJSON 面、虚线边界和中文标签叠加，点击热点可查看线索数量、加权分、半径和公开处置建议。

默认管理员账号：

- 用户名：`admin`
- 密码：`city2026`

生产或公网部署前必须通过环境变量修改 `ADMIN_PASSWORD` 和 `SECRET_KEY`。

## 数据与算法

演示数据默认在首次启动时生成，覆盖多个问题区域、孤立点、已解决和疑似重复线索。所有演示线索在前端显示“演示数据”标记。

热点算法：

1. 默认分析最近 30 天有效线索，排除已驳回、重复、删除和已解决线索。
2. 按问题类型分别进行 DBSCAN 聚类，默认 `eps=250m`、`min_samples=3`。
3. 每条线索按时间衰减、状态和严重程度加权。
4. 热区置信度综合样本数、上报天数、状态质量和定位精度。
5. 生成建议时保留规则编号、证据、建议接收方和置信度。

本系统识别的是“近期被反复报告的公众线索位置”，不等同于城市问题总量。志愿者活动范围、重复上报和曝光差异都会影响结果。

## 页面截图

- [公开端与 MapLibre 地图](final-maplibre-report.png)
- [公开热区地图](final-maplibre-map.png)
- [热区详情](final-maplibre-hotspot.png)
- [管理地图](final-maplibre-admin.png)

## 测试

```powershell
python -m pytest -q
```

## 目录

```text
app/
  main.py        API 与页面入口
  models.py      SQLAlchemy 数据模型
  images.py      图片安全处理和缩略图
  hotspots.py    DBSCAN、权重和建议规则
  seed.py        演示数据与管理员初始化
  security.py    密码哈希和登录令牌
static/
  index.html     单页应用入口
  app.js         公开端、管理端和地图交互
  styles.css     响应式工作台样式
  vendor/        MapLibre、Leaflet 回退、ECharts、Lucide 本地依赖
data/
  app.db         SQLite（运行时生成）
  uploads/       压缩后的现场照片
```

## 注意事项

- 公开地图使用模糊坐标，管理端展示原始坐标。
- 照片在服务端重新编码，不保留 EXIF。
- 默认密码和开发 `SECRET_KEY` 仅用于课堂演示。
- 真实部署应增加 HTTPS、数据库备份、数据保留期限、内容审核和正式隐私政策。
