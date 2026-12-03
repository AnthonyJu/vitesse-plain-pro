<br>
<p align='center'>
  <img src="https://vitesse-plain.netlify.app/favicon.svg" width="50" alt="vitesse-plain-pro">
  <p align='center'>Vitesse Plain Pro</p>
</p>

<br>

<p align='center'>
  <a href="https://vitesse-plain-pro.netlify.app/">在线 Demo</a>
  ·
  <a href="https://github.com/AnthonyJu/vitesse-plain">基础模板 vitesse-plain</a>
</p>

<br>

## 简介

基于 [vitesse-plain](https://github.com/AnthonyJu/vitesse-plain) 的后台管理增强模板：保留完整的管理后台外壳（布局、登录、菜单与按钮权限、多标签页、keep-alive），在其上沉淀项目中反复用到的组件二次封装、组合式函数和第三方库集成示例，并提供 ArcGIS、Cesium、Three.js 的 GIS / 3D 场景演示页。

既可以直接作为中后台项目的起步工程，也可以按目录取用单个组件或示例。

预置账号（前端模拟登录，见 `src/api/login.ts`）：

| 用户名 | 密码 | 角色 |
| --- | --- | --- |
| admin | 123456 | admin |
| user | 123456 | user |

## 技术栈

Vue 3（Composition API + `<script setup>`）· Vite 8 · TypeScript 6 · Pinia 4 · Vue Router 5（hash 模式）· Element Plus · UnoCSS · SCSS · Vitest

| 领域 | 方案 |
| --- | --- |
| 2D GIS | [ArcGIS Maps SDK for JavaScript](https://developers.arcgis.com/javascript/)（`@arcgis/core` 4.x） |
| 3D GIS | [Cesium](https://cesium.com/platform/cesiumjs/)（原生 API） |
| 3D 渲染 | [Three.js](https://threejs.org/) + [TresJS](https://tresjs.org/) |
| 图表 | [ECharts 6](https://echarts.apache.org/) + vue-echarts |
| 视频 | xgplayer（HLS / FLV）、Jessibuca、EasyPlayer、大华 / 海康 Web SDK |
| 工具 | VueUse、axios、dayjs、turf、GSAP |

## 快速开始

环境要求：Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`，包管理器 pnpm 11（`packageManager` 已锁定版本）。

```bash
pnpm install    # 安装依赖，postinstall 会同步 GIS 静态资源并安装 git hooks
pnpm dev        # 启动开发服务器，默认 http://localhost:5005
```

端口、接口地址等由根目录 `.env` 控制，见下方[环境变量](#环境变量)。

## 功能总览

### 后台外壳

- 文件路由 + `vite-plugin-vue-layouts` 布局系统，侧边栏支持折叠与抽屉模式
- 菜单即路由：`src/router/routes.ts` 是菜单唯一数据源，支持多级菜单、路由参数、详情页
- 权限：前端控制（按角色过滤路由树）与后端控制两种模式，按钮级 `v-auth` 指令
- 多标签页 TagsView、页面缓存（keep-alive）、全屏模式、主题与 footer 配置

### J 组件（Element Plus 二次封装）

`src/components/j-components/`：JTable、JTablePro、JForm、JDialog、JPagination、JSelect、JDatePicker，由 `unplugin-vue-components` 自动注册，演示见「J 组件」菜单。

### 业务组件封装

图片对比、代码高亮块、滚动通知栏、Konva 标注增强、复制文本、懒加载图片、滑块验证、全屏水印、跑马灯提示条、可拖拽面板。

分片上传、Leafer / Konva 基础标注为 TODO 页面，已有 `slice-uploader` 等 hooks 可参考。

### 功能示例

无限滚动（表格 / 图表轮播）、数字滚动、图片剪裁、拖拽布局、音频播放器、页面打印、二维码生成、SSE、WebSocket 封装、版本更新检测、坐标解析与转换、恒速自动滚动。

视频播放器覆盖 XgPlayer、Jessibuca、EasyPlayer、大华 SDK、海康 SDK 五种接入方式。

### 3D 场景

Three.js / TresJS 室内漫游、全景、瓦片全景（Marzipano）、Photo Sphere Viewer 全景标注。

### Cesium

基础展示、加载 GeoJSON、模型加载、航线绘制（可拖拽航点与距离标注）、航线规划、无人机视频投影、DSM 地形探测、轨迹回放。

### ArcGIS

创建地图、自定义弹窗、两种圆弧绘制方式、特征缩减（点聚合）、地址搜索、3D 可视域分析、相机视角控制、2D 航线规划 / 绘制 / 轨迹回放、云台可视域扇形、图层树、图层卷帘对比、区域高亮、真实地形视域分析、影像缩略图直出、天地图超 18 级缩放、2D / 3D 双视图。

### Vue-ECharts

基础饼图、水球图（echarts-liquidfill）、词云（echarts-wordcloud）。

## 目录结构

```
vitesse-plain-pro
├── .github/workflows/       # CI：lint / typecheck / 单测 + 构建
├── config/                  # Vite 配置拆分（plugins / build / server）与各插件配置
├── docs/                    # 提交规范
├── public/                  # 静态资源；libs/ 下 GIS 资源由 postinstall 同步，不入库
├── scripts/                 # GIS 资源同步、提交信息校验
├── src/
│   ├── api/                 # 接口层（axios 实例见 src/utils/request.ts）
│   ├── assets/
│   ├── components/          # 业务组件、错误页、J 组件二次封装
│   ├── constants/
│   ├── directive/           # v-auth 按钮权限指令
│   ├── hooks/               # 组合式函数，hooks/arcgis/ 为地图能力封装
│   ├── layouts/             # 后台布局（侧边栏 / 头部 / 标签页 / 内容区）
│   ├── locales/             # i18n 语言包，默认 zh-CN
│   ├── modules/             # main.ts 自动装配 router / pinia / i18n / nprogress
│   ├── pages/               # 文件路由，按菜单域分目录
│   ├── router/              # 路由组装、权限过滤、菜单数据源
│   ├── store/               # Pinia：user / menu / theme / tags-view / common-data
│   ├── styles/
│   ├── types/
│   └── utils/               # request、validate、坐标转换、DSM 地形等
├── test/                    # Vitest 单测
├── .env                     # 环境变量
├── eslint.config.js
├── netlify.toml
├── uno.config.ts
└── vite.config.ts
```

## 环境变量

配置在根目录 `.env`：

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `VITE_PORT` | 开发服务器端口 | `5005` |
| `VITE_BASE_URL` | 部署基础路径 | `/` |
| `VITE_OUT_DIR` | 构建输出目录 | `dist` |
| `VITE_REDIRECT_PATH` | 登录后默认跳转路由 | `/home` |
| `API_BASE_URL` | 开发代理的 API 前缀 | `/api` |
| `VITE_API_URL` | 后端 API 地址 | — |
| `VITE_FRONTEND_CTRL_ROUTER` | `true` 前端控制路由权限，`false` 从后端获取菜单 | `true` |

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 启动开发服务器 |
| `pnpm build` | 生产构建 |
| `pnpm build-zip` | 构建并打包为 zip |
| `pnpm preview` | 预览构建产物 |
| `pnpm lint` | ESLint 检查并修复 |
| `pnpm lint:style` | Stylelint 检查并修复 |
| `pnpm typecheck` | `vue-tsc` 类型检查 |
| `pnpm test` | Vitest watch 模式 |
| `pnpm test:unit` | Vitest 单测 |
| `pnpm sizecheck` | 构建体积分析 |
| `pnpm up` | 交互式升级依赖（taze） |

提交前由 `simple-git-hooks` 执行 lint-staged 与提交信息校验，规范见 [docs/commit-convention.md](./docs/commit-convention.md)。

## GIS 静态资源

Cesium 与 ArcGIS 的 Workers、字体、符号等资源无法打进 bundle，默认配置又指向官方 CDN，内网环境会缺失。`scripts/sync-gis-assets.js` 在 **postinstall** 阶段把它们从 npm 包同步到 `public/libs/cesium|arcgis`（已 gitignore）：

- Cesium：`window.CESIUM_BASE_URL = './libs/cesium/'`
- ArcGIS：`esriConfig.assetsPath = './libs/arcgis/assets/'`

升级这两个包后无需手工拷贝资源，重新 `pnpm install` 即可对齐版本。若页面资源 404，先确认 postinstall 是否执行。

## 构建与部署

```bash
pnpm build      # 产物输出到 VITE_OUT_DIR（默认 dist）
```

仓库自带 [Netlify](https://www.netlify.com/) 配置（`netlify.toml`）：构建命令 `pnpm run netlify`，发布目录 `dist`，并已配置 SPA 重定向。部署到子路径时修改 `.env` 中的 `VITE_BASE_URL`。

## 相关仓库

- [vitesse-plain](https://github.com/AnthonyJu/vitesse-plain) — 同一技术栈的基础模板
- [vitesse-plain-base](https://github.com/AnthonyJu/vitesse-plain-base) — 从本工程瘦身出的纯净基座（仅后台外壳，无演示页面）

## License

[MIT](./LICENSE)
