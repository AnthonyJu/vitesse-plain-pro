<template>
  <div class="h-full w-full flex">
    <!-- 地图 -->
    <div id="route-draw-map" class="relative min-w-0 flex-1" />

    <!-- 航点列表 -->
    <div class="w-360px flex flex-col shrink-0 border-l-1px border-gray-200 bg-white">
      <div class="p-12px pb-8px">
        <div class="mb-10px text-15px font-bold">
          航线绘制（ArcGIS 2D）
        </div>
        <div class="flex gap-8px">
          <el-button size="small" :type="drawing ? 'warning' : 'primary'" @click="startDraw">
            {{ drawing ? '绘制中…' : '绘制航线' }}
          </el-button>
          <el-button size="small" :disabled="!waypoints.length" @click="clearAll">
            清空
          </el-button>
        </div>
        <div class="mt-8px text-12px color-gray-500">
          共 {{ waypoints.length }} 个航点，点击表格行定位并高亮
        </div>
      </div>

      <div class="min-h-0 flex-1 px-12px pb-12px">
        <el-table
          :data="waypoints"
          height="100%"
          highlight-current-row
          size="small"
          border
          @row-click="onRowClick"
        >
          <el-table-column prop="index" label="序号" width="60" align="center" />
          <el-table-column label="经度">
            <template #default="{ row }">
              {{ row.lng.toFixed(6) }}
            </template>
          </el-table-column>
          <el-table-column label="纬度">
            <template #default="{ row }">
              {{ row.lat.toFixed(6) }}
            </template>
          </el-table-column>
        </el-table>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import Point from '@arcgis/core/geometry/Point'
import * as webMercatorUtils from '@arcgis/core/geometry/support/webMercatorUtils'
import Graphic from '@arcgis/core/Graphic'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol'
import TextSymbol from '@arcgis/core/symbols/TextSymbol'
import { ElMessage } from 'element-plus'

interface WaypointRow {
  index: number
  lng: number
  lat: number
}

const arcgis = useArcgis('route-draw-map')
const { map, view } = arcgis

const waypoints = ref<WaypointRow[]>([])
const drawing = ref(false)

// 航点编号与行点击高亮各自一层，清空时只清业务图形，不影响 sketch 的绘制状态
const labelLayer = new GraphicsLayer({ title: '航点编号' })
const highlightLayer = new GraphicsLayer({ title: '航点高亮' })
map.addMany([labelLayer, highlightLayer])

// 复用同一个高亮图形，点击不同行只改 geometry，避免反复增删导致闪烁
const highlightGraphic = new Graphic({
  symbol: new SimpleMarkerSymbol({
    style: 'circle',
    size: 20,
    color: [239, 68, 68, 0.15],
    outline: { color: [239, 68, 68, 1], width: 2 },
  }),
})

const sketch = useSketch(arcgis, undefined, onSketchComplete)

/**
 * sketch 的顶点是视图坐标系。本项目 2D 视图固定用 Web Mercator 底图，
 * 这里只处理 WGS84 / Web Mercator，其他坐标系直接报错以免表格显示错误坐标。
 */
function toWgs84([x, y]: number[], sr: __esri.SpatialReference): [number, number] {
  if (sr.wkid === 4326)
    return [x, y]

  if (sr.isWebMercator)
    return webMercatorUtils.xyToLngLat(x, y) as [number, number]

  throw new Error(`暂不支持 ${sr.wkid} 坐标系的视图`)
}

/** 绘制完成：顶点入表并逐点标注序号 */
function onSketchComplete(geometry: __esri.Geometry) {
  if (geometry.type !== 'polyline')
    return

  drawing.value = false
  const polyline = geometry as __esri.Polyline
  const path = polyline.paths[0]
  if (!path?.length) {
    ElMessage.warning('未获取到有效航点')
    return
  }

  try {
    waypoints.value = path.map((point, index) => {
      const [lng, lat] = toWgs84(point, polyline.spatialReference)
      return { index: index + 1, lng, lat }
    })
  }
  catch (e: any) {
    ElMessage.error(e?.message || '航点坐标转换失败')
    return
  }
  renderLabels()

  if (polyline.extent)
    view.goTo(polyline.extent.expand(1.3))
}

/** 航点编号：数字落在顶点上方，白字黑描边保证影像底图上可读 */
function renderLabels() {
  labelLayer.removeAll()
  const graphics = waypoints.value.map((waypoint) => {
    return new Graphic({
      geometry: new Point({ longitude: waypoint.lng, latitude: waypoint.lat }),
      symbol: new TextSymbol({
        text: String(waypoint.index),
        color: [255, 255, 255, 1],
        haloColor: [0, 0, 0, 0.85],
        haloSize: 1.2,
        yoffset: 12,
        font: { size: 11, family: 'sans-serif', weight: 'bold' },
      }),
    })
  })
  labelLayer.addMany(graphics)
}

/** 每次重新绘制前清空旧航点、编号和高亮 */
function startDraw() {
  sketch.viewModel!.cancel()
  sketch.layer.removeAll()
  labelLayer.removeAll()
  highlightLayer.removeAll()
  waypoints.value = []
  drawing.value = true
  sketch.viewModel!.create('polyline')
}

/** 点击表格行：地图定位到该点并放置高亮圈 */
function onRowClick(row: WaypointRow) {
  view.goTo({ center: [row.lng, row.lat], zoom: 17 })
  highlightGraphic.geometry = new Point({ longitude: row.lng, latitude: row.lat })
  highlightLayer.removeAll()
  highlightLayer.add(highlightGraphic)
}

/** 清空绘制结果（保留底图与视图位置） */
function clearAll() {
  sketch.viewModel!.cancel()
  sketch.layer.removeAll()
  labelLayer.removeAll()
  highlightLayer.removeAll()
  waypoints.value = []
  drawing.value = false
}
</script>
