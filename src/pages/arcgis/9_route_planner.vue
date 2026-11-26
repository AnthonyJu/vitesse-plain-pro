<template>
  <div class="h-full w-full flex">
    <!-- 地图 -->
    <div id="route-planner-map" class="relative min-w-0 flex-1" />

    <!-- 参数与结果面板 -->
    <div class="w-340px shrink-0 overflow-auto border-l-1px border-gray-200 bg-white p-12px">
      <div class="mb-10px text-15px font-bold">
        航线规划（ArcGIS 2D）
      </div>

      <div class="mb-10px flex gap-8px">
        <el-button size="small" :type="drawing ? 'warning' : 'primary'" @click="startDrawPolygon">
          {{ drawing ? '绘制中…' : '绘制地块' }}
        </el-button>
        <el-button size="small" :disabled="!polygon.length" @click="generate">
          生成航线
        </el-button>
      </div>

      <el-alert
        v-if="!polygon.length"
        title="点击「绘制地块」，在地图上圈选作业区域"
        type="info"
        :closable="false"
        class="mb-10px"
      />

      <el-form label-width="90px" size="small">
        <el-form-item label="飞行高度">
          <el-input-number v-model="form.altitude" :min="10" :max="500" :step="10" controls-position="right" />
          <span class="ml-6px text-12px color-gray-500">m</span>
        </el-form-item>
        <el-form-item label="飞行速度">
          <el-input-number v-model="form.flightSpeed" :min="1" :max="30" :step="1" controls-position="right" />
          <span class="ml-6px text-12px color-gray-500">m/s</span>
        </el-form-item>
        <el-form-item label="航线间距">
          <el-input-number v-model="form.routeSpacing" :min="1" :max="500" :step="5" controls-position="right" />
          <span class="ml-6px text-12px color-gray-500">m</span>
        </el-form-item>
        <el-form-item label="拍照间隔">
          <el-input-number v-model="form.photoSpacing" :min="1" :max="500" :step="5" controls-position="right" />
          <span class="ml-6px text-12px color-gray-500">m</span>
        </el-form-item>
      </el-form>

      <el-divider content-position="left">
        相机参数
      </el-divider>

      <el-form label-width="90px" size="small">
        <el-form-item label="焦距">
          <el-input-number v-model="form.camera.focalLengthMm" :min="1" controls-position="right" />
          <span class="ml-6px text-12px color-gray-500">mm</span>
        </el-form-item>
        <el-form-item label="传感器宽">
          <el-input-number v-model="form.camera.sensorWidthMm" :min="1" :step="0.1" controls-position="right" />
          <span class="ml-6px text-12px color-gray-500">mm</span>
        </el-form-item>
        <el-form-item label="传感器高">
          <el-input-number v-model="form.camera.sensorHeightMm" :min="1" :step="0.1" controls-position="right" />
          <span class="ml-6px text-12px color-gray-500">mm</span>
        </el-form-item>
        <el-form-item label="图像宽">
          <el-input-number v-model="form.camera.imageWidthPx" :min="1" :step="100" controls-position="right" />
          <span class="ml-6px text-12px color-gray-500">px</span>
        </el-form-item>
        <el-form-item label="图像高">
          <el-input-number v-model="form.camera.imageHeightPx" :min="1" :step="100" controls-position="right" />
          <span class="ml-6px text-12px color-gray-500">px</span>
        </el-form-item>
      </el-form>

      <template v-if="result">
        <el-divider content-position="left">
          规划结果
        </el-divider>
        <div class="stat">
          <span>地面分辨率 GSD</span><span>{{ result.groundResolution }} cm/px</span>
        </div>
        <div class="stat">
          <span>航点数</span><span>{{ result.waypoints.length }}</span>
        </div>
        <div class="stat">
          <span>总里程</span><span>{{ result.flightDistance }} km</span>
        </div>
        <div class="stat">
          <span>预计时长</span><span>{{ result.flightTime }}</span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { CameraParams, MissionResult } from './route-planner/generate-route'
import Point from '@arcgis/core/geometry/Point'
import Polyline from '@arcgis/core/geometry/Polyline'
import SpatialReference from '@arcgis/core/geometry/SpatialReference'
import * as webMercatorUtils from '@arcgis/core/geometry/support/webMercatorUtils'
import Graphic from '@arcgis/core/Graphic'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol'
import TextSymbol from '@arcgis/core/symbols/TextSymbol'
import { ElMessage } from 'element-plus'
import { generateRoute } from './route-planner/generate-route'

// 表单里给的是直观的「间距」，generateRoute 需要「重叠率」，提交前换算
interface FormState {
  altitude: number
  flightSpeed: number
  routeSpacing: number
  photoSpacing: number
  camera: CameraParams
}

const form = reactive<FormState>({
  altitude: 200,
  flightSpeed: 10,
  routeSpacing: 40,
  photoSpacing: 30,
  // 默认值取常见全画幅相机（索尼 ILCE-7R）
  camera: {
    focalLengthMm: 35,
    sensorWidthMm: 35.8,
    sensorHeightMm: 23.9,
    imageWidthPx: 7360,
    imageHeightPx: 4912,
  },
})

const arcgis = useArcgis('route-planner-map')
const { map, view } = arcgis

// 任务区多边形（WGS84），generateRoute 只认经纬度
const polygon = ref<[number, number][]>([])
// 最近一次规划结果
const result = ref<MissionResult>()
// 是否处于绘制状态，仅用于按钮文案与置灰
const drawing = ref(false)

// 航线图形单独放一层，重算时整层替换，不动 sketch 的地块图层
const routeLayer = new GraphicsLayer({ title: '航线' })
map.add(routeLayer)

const sketch = useSketch(arcgis, undefined, onSketchComplete)

/**
 * sketch 返回的环是视图坐标系。本项目 2D 视图固定用 Web Mercator 底图，
 * 这里显式处理 WGS84 / Web Mercator 两种；其他坐标系直接报错，避免静默算出错误航线。
 */
function ringToWgs84(ring: number[][], sr: __esri.SpatialReference): [number, number][] {
  if (sr.wkid === 4326)
    return ring.map(([x, y]) => [x, y] as [number, number])

  if (sr.isWebMercator)
    return ring.map(([x, y]) => webMercatorUtils.xyToLngLat(x, y) as [number, number])

  throw new Error(`暂不支持 ${sr.wkid} 坐标系的视图`)
}

/** 去掉 sketch 自动闭合的重复末点，避免质心/面积计算被重复点轻微带偏 */
function normalizeRing(ring: [number, number][]): [number, number][] {
  if (ring.length < 2)
    return ring
  const [firstLng, firstLat] = ring[0]
  const [lastLng, lastLat] = ring[ring.length - 1]
  const closed = Math.abs(firstLng - lastLng) < 1e-9 && Math.abs(firstLat - lastLat) < 1e-9
  return closed ? ring.slice(0, -1) : ring
}

/** 绘制完成后取外环 → 生成航线并飞到结果范围 */
function onSketchComplete(geometry: __esri.Geometry) {
  if (geometry.type !== 'polygon')
    return

  drawing.value = false
  const poly = geometry as __esri.Polygon

  let ring: [number, number][]
  try {
    ring = normalizeRing(ringToWgs84(poly.rings[0], poly.spatialReference))
  }
  catch (e: any) {
    ElMessage.error(e?.message || '地块坐标转换失败')
    return
  }
  if (ring.length < 3) {
    ElMessage.warning('地块至少需要 3 个顶点')
    return
  }

  polygon.value = ring
  generate()
  if (poly.extent)
    view.goTo(poly.extent.expand(1.2))
}

/** 每次重新绘制前清掉旧地块与旧航线，避免图层叠加 */
function startDrawPolygon() {
  sketch.layer.removeAll()
  routeLayer.removeAll()
  polygon.value = []
  result.value = undefined
  drawing.value = true
  sketch.viewModel!.create('polygon')
}

/**
 * 间距 → 重叠率：overlap = 1 - 间距 / 单张覆盖边长。
 * 覆盖边长按「(传感器尺寸 / 焦距) × 航高」估算，与 generateRoute 内部口径一致。
 */
function computeOverlaps() {
  const { focalLengthMm, sensorWidthMm, sensorHeightMm } = form.camera
  const coverWidth = (sensorWidthMm / focalLengthMm) * form.altitude
  const coverHeight = (sensorHeightMm / focalLengthMm) * form.altitude
  return {
    sideOverlap: clampRatio(1 - form.routeSpacing / coverWidth),
    frontOverlap: clampRatio(1 - form.photoSpacing / coverHeight),
  }
}

// 重叠率限制在 0~0.95：负数会让航线反向，1 会导致间距为零
function clampRatio(value: number) {
  return Math.min(0.95, Math.max(0, Number(value.toFixed(4))))
}

/** 调用核心算法并把结果画到地图 */
function generate() {
  if (polygon.value.length < 3) {
    ElMessage.warning('请先绘制地块')
    return
  }

  try {
    const { frontOverlap, sideOverlap } = computeOverlaps()
    const res = generateRoute({
      polygon: polygon.value,
      altitude: form.altitude,
      frontOverlap,
      sideOverlap,
      flightSpeed: form.flightSpeed,
      // 方向与外延不在表单内，取常用默认值：正北、两端各外延 50m
      flightDirectionDeg: 0,
      extensionCord: 50,
      flightPattern: 's-shape',
      camera: { ...form.camera },
    })
    result.value = res
    renderResult(res)
    fitToRoute(res)
  }
  catch (e: any) {
    ElMessage.error(e?.message || '航线生成失败')
  }
}

/** 航线 + 航点 marker + 编号 + 起终点特殊标记 */
function renderResult(res: MissionResult) {
  routeLayer.removeAll()

  const graphics: Graphic[] = []
  const positions = res.waypoints.map(w => w.coordinates)

  graphics.push(new Graphic({
    geometry: new Polyline({ paths: [positions], spatialReference: SpatialReference.WGS84 }),
    symbol: new SimpleLineSymbol({ color: [250, 204, 21, 0.95], width: 2.5 }),
  }))

  res.waypoints.forEach((waypoint, index) => {
    const isStart = index === 0
    const isEnd = index === res.waypoints.length - 1
    const [lng, lat] = waypoint.coordinates

    graphics.push(new Graphic({
      geometry: new Point({ longitude: lng, latitude: lat }),
      symbol: new SimpleMarkerSymbol({
        style: 'circle',
        size: isStart || isEnd ? 12 : 6,
        color: isStart ? [34, 197, 94, 1] : isEnd ? [239, 68, 68, 1] : [96, 165, 250, 0.9],
        outline: { color: [255, 255, 255, 0.9], width: 1 },
      }),
    }))

    graphics.push(new Graphic({
      geometry: new Point({ longitude: lng, latitude: lat }),
      symbol: new TextSymbol({
        text: isStart ? '起点' : isEnd ? '终点' : String(index + 1),
        color: [255, 255, 255, 1],
        haloColor: [0, 0, 0, 0.8],
        haloSize: 1,
        yoffset: isStart || isEnd ? 14 : 10,
        font: { size: isStart || isEnd ? 12 : 10, family: 'sans-serif', weight: 'bold' },
      }),
    }))
  })

  routeLayer.addMany(graphics)
}

/** 视图缩放到航线范围，便于直接查看结果 */
function fitToRoute(res: MissionResult) {
  const geometry = new Polyline({
    paths: [res.waypoints.map(w => w.coordinates)],
    spatialReference: SpatialReference.WGS84,
  })
  if (geometry.extent)
    view.goTo(geometry.extent.expand(1.2))
}
</script>

<style lang="scss" scoped>
.stat {
  display: flex;
  justify-content: space-between;
  padding: 4px 0;
  font-size: 13px;
  color: #606266;

  span:last-child {
    font-weight: 600;
    color: #303133;
  }
}
</style>
