import type MapView from '@arcgis/core/views/MapView'
import { watch } from '@arcgis/core/core/reactiveUtils'
import Graphic from '@arcgis/core/Graphic'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer'
import GroupLayer from '@arcgis/core/layers/GroupLayer'
import WebTileLayer from '@arcgis/core/layers/WebTileLayer'

// region-highlight 选项
interface RegionHighlightOptions {
  // 主底图的压暗滤镜；不传则使用 blur(8px) grayscale(1)
  dimEffect?: string
}

// GeoJSON 面要素或 ArcGIS rings（number[][][] = polygon 的多环坐标）
type RegionInput = { features: Array<{ geometry: { type: string, coordinates: number[][][] } } | { geometry: { type: 'MultiPolygon', coordinates: number[][][][] } }> } | number[][][]

// 高亮组内的白色遮罩层 id，hitTest 排除时也要用它
export const REGION_MASK_LAYER_ID = 'region-highlight-mask'

/**
 * 2D 区域高亮（官方「底图压暗 + 区域提亮」方案，原理来自 jinan_tianqiao 项目）：
 *
 * 组成：GroupLayer(effect: brightness(1.25)) = [底图副本(WebTileLayer 复制), 白色区域 GraphicsLayer(blendMode: 'destination-in')]
 * - 白色面用 destination-in 混合后，组内底图副本只在区域内部保留，其余变透明
 * - 组整体提亮 1.25 倍，视觉上「区域亮、外部暗」
 * - 主底图叠加 dimEffect 压暗，突出对比
 *
 * 关键约束：遮罩层/高亮组带 effect 与 blendMode，在 2D 渲染引擎中走独立合成通道，
 * 命中检测顺序在所有普通图层之上——透明区域也会拦截业务点击，
 * 因此业务侧 hitTest 必须 exclude 遮罩层（excludedLayers 返回的就是它）。
 */
export function useRegionHighlight(
  map: __esri.Map,
  view: MapView,
  options: RegionHighlightOptions = {},
) {
  const dimEffect = options.dimEffect ?? 'blur(8px) grayscale(1)'

  // 白色区域层：blendMode destination-in 实现「组内只保留区域内部的底图」
  const maskLayer = new GraphicsLayer({
    id: REGION_MASK_LAYER_ID,
    blendMode: 'destination-in',
  })

  // 底图副本列表：highlight 时复制主底图的 WebTileLayer（tile 服务可复制，矢量 basemap 不支持）
  const baseLayerCopies: WebTileLayer[] = []

  // 高亮组：默认隐藏，加入 basemap baseLayers（结构上位于业务图层之下，合成不遮盖上层业务图形）
  const highlightGroup = new GroupLayer({
    layers: [maskLayer],
    visible: false,
    effect: 'brightness(1.25)',
  })
  map.basemap.baseLayers.add(highlightGroup)

  // 底图副本跟随主底图显隐：主底图藏则副本藏，保持视觉一致
  const visibilityWatches: { remove: () => void }[] = []

  // 从主底图克隆 WebTileLayer 副本（含标注层），并把副本放进高亮组
  function cloneBaseLayers() {
    // 先清掉上一次的副本与 watch，重复 highlight 不叠加
    baseLayerCopies.forEach((l) => {
      highlightGroup.remove(l)
      l.destroy()
    })
    baseLayerCopies.length = 0
    visibilityWatches.forEach(w => w.remove())
    visibilityWatches.length = 0

    map.basemap.baseLayers.forEach((base) => {
      // 仅 WebTileLayer 支持 URL 级复制；其他类型（如 VectorTileLayer）跳过
      const wt = base as WebTileLayer
      if (!wt.urlTemplate) return

      const copy = new WebTileLayer({
        urlTemplate: wt.urlTemplate,
        subDomains: wt.subDomains,
        tileInfo: wt.tileInfo,
        id: `${wt.id}-highlight-copy`,
      })
      baseLayerCopies.push(copy)

      // 副本插入在白色遮罩层之前（destination-in 要求先底图后遮罩）
      highlightGroup.add(copy, 0)
      // 跟随主底图显隐
      visibilityWatches.push(
        watch(() => base.visible, (v) => {
          copy.visible = v
        }, { initial: true }),
      )
    })
  }

  // 把 GeoJSON 或 rings 转成白色面 Graphic 加入遮罩层
  function addRegionGraphics(input: RegionInput) {
    // rings 直传：number[][][]
    if (Array.isArray(input)) {
      maskLayer.add(new Graphic({
        geometry: { type: 'polygon', rings: input, spatialReference: { wkid: 4326 } } as any,
        symbol: { type: 'simple-fill', color: [255, 255, 255, 1], outline: null } as any,
      }))
      return
    }

    // GeoJSON：MultiPolygon 与 Polygon 分别展开
    input.features.forEach((f) => {
      const coords = f.geometry.coordinates
      if (f.geometry.type === 'Polygon') {
        addRings(coords as number[][][])
      }
      else if (f.geometry.type === 'MultiPolygon') {
        (coords as number[][][][]).forEach(p => addRings(p))
      }
    })
  }

  function addRings(polygon: number[][][]) {
    maskLayer.add(new Graphic({
      geometry: { type: 'polygon', rings: polygon, spatialReference: { wkid: 4326 } } as any,
      symbol: { type: 'simple-fill', color: [255, 255, 255, 1], outline: null } as any,
    }))
  }

  /**
   * 开启高亮。入参为 GeoJSON FeatureCollection（Polygon/MultiPolygon）或 rings。
   * 主底图必须为 WebTileLayer（如天地图），ArcGIS 内置 basemap 无法复制。
   */
  function highlight(geojsonOrRings: RegionInput) {
    // 重复调用前先清旧区域，支持「换区域重新高亮」
    maskLayer.removeAll()
    addRegionGraphics(geojsonOrRings)

    // 底图副本要在 highlight 时克隆：此前底图可能尚未加载完（basemap 异步解析）
    cloneBaseLayers()

    // 主底图压暗 + 显示高亮组
    map.basemap.baseLayers.forEach((base) => {
      (base as WebTileLayer).effect = dimEffect as any
    })
    highlightGroup.visible = true
  }

  // 清除高亮：恢复主底图效果并隐藏高亮组（副本与遮罩保留，便于再次 highlight 复用）
  function clear() {
    map.basemap.baseLayers.forEach((base) => {
      (base as WebTileLayer).effect = null as any
    })
    highlightGroup.visible = false
  }

  onBeforeUnmount(() => {
    visibilityWatches.forEach(w => w.remove())
    highlightGroup.destroy()
  })

  return {
    highlight,
    clear,
    /**
     * hitTest 时必须排除的图层：[遮罩层]。
     * 遮罩层走独立合成通道，透明区域也会拦截业务点击（原实现踩坑点）。
     * 高亮组的底图副本在 basemap 内不参与命中。
     */
    excludedLayers: [maskLayer] as __esri.Layer[],
  }
}
