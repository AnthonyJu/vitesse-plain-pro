import type MapView from '@arcgis/core/views/MapView'
import TileInfo from '@arcgis/core/layers/support/TileInfo'
import WebTileLayer from '@arcgis/core/layers/WebTileLayer'

// 天地图 Web 墨卡托标准瓦片参数（0-18 级，官方服务上限）
const TDT_TILE_SIZE = 256
const TDT_ORIGIN = { x: -20037508.342787, y: 20037508.342787 }
// 初始分辨率：赤道周长 / 256 像素，每级翻倍
const TDT_BASE_RESOLUTION = 156543.033928
const TDT_BASE_SCALE = 591657527.591555

/** 生成天地图 0~maxLevel 级的标准 LOD 表 */
function buildLods(maxLevel: number) {
  return Array.from({ length: maxLevel + 1 }, (_, level) => ({
    level,
    levelValue: String(level),
    resolution: TDT_BASE_RESOLUTION / 2 ** level,
    scale: TDT_BASE_SCALE / 2 ** level,
  }))
}

/** 构造锁死在 0-18 级的天地图 tileInfo：19+ 级不产生瓦片请求 */
export function createTdtTileInfo(maxLevel = 18) {
  return new TileInfo({
    dpi: 96,
    size: [TDT_TILE_SIZE, TDT_TILE_SIZE],
    origin: { spatialReference: { wkid: 3857 }, ...TDT_ORIGIN },
    spatialReference: { wkid: 3857 },
    lods: buildLods(maxLevel),
  })
}

/**
 * 创建天地图底图（WebTileLayer），tileInfo 锁死 0-18 级。
 * urlTemplate 用 {level}/{row}/{col} 占位（WebTileLayer 约定），兼容 {z}/{x}/{y} 写法自动替换。
 */
export function createTdtLayer(
  urlTemplate: string,
  options: { maxLevel?: number, subDomains?: string[], id?: string } = {},
) {
  const { maxLevel = 18, subDomains = ['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7'], id } = options
  const template = urlTemplate
    // 天地图习惯写法 https://t{s}.xxx，子域已带字母前缀，替换时要把 t 一并吃掉，
    // 否则会拼成 tt1.xxx 这种不存在的域名
    .replace(/t\{s\}\./g, '{subDomain}.')
    // 剩余的 {s} 是通用写法；ArcGIS WebTileLayer 只认 {subDomain}
    .replace(/\{s\}/g, '{subDomain}')
    .replace(/\{z\}/g, '{level}')
    .replace(/\{x\}/g, '{row}')
    .replace(/\{y\}/g, '{col}')
  return new WebTileLayer({
    urlTemplate: template,
    subDomains,
    tileInfo: createTdtTileInfo(maxLevel),
    ...(id ? { id } : {}),
  })
}

/**
 * 把 MapView 的缩放约束扩展到 0~maxViewLevel 级（默认 24）。
 *
 * 关键设计：底图 tileInfo 只声明 0-18 级，view 的 lods 却扩到 24 级——
 * 19 级以上视图照常缩放，但瓦片请求按 tileInfo 的 18 级上限截断，
 * 由 ArcGIS 把 18 级瓦片放大显示。直接给 view 设 maxZoom 而 lods 不够会导致
 * 缩放步进卡住；给底图 tileInfo 声明 19+ 级则会真实请求不存在的瓦片（404）。
 */
export function extendViewLods(view: MapView, maxViewLevel = 24, maxTileLevel = 18) {
  const lods = buildLods(maxViewLevel)
  // 超出底图上限的层级继续放，保证缩放手感平滑；瓦片请求仍由 tileInfo 截断
  view.constraints = {
    ...view.constraints,
    lods: lods as any,
    maxZoom: maxViewLevel,
    minZoom: 0,
  }
  // 记录底图上限，供演示页展示
  ;(view as any).__maxTileLevel = maxTileLevel
}
