import * as geometryEngine from '@arcgis/core/geometry/geometryEngine'
import Polygon from '@arcgis/core/geometry/Polygon'
import SpatialReference from '@arcgis/core/geometry/SpatialReference'
import * as webMercatorUtils from '@arcgis/core/geometry/support/webMercatorUtils'

// 航线模式：S 形（蛇形）或井字（网格）
export type FlightPattern = 's-shape' | 'grid-shape'

// 相机参数：用于地面覆盖 / GSD 计算（单位沿用 drone-platform：mm、px）
export interface CameraParams {
  // 焦距 mm
  focalLengthMm: number
  // 传感器宽 mm
  sensorWidthMm: number
  // 传感器高 mm
  sensorHeightMm: number
  // 图像宽度像素（GSD 用）
  imageWidthPx: number
  // 图像高度像素
  imageHeightPx: number
}

// 规划入参（坐标均为 WGS84 [lng, lat]）
export interface PlanParams {
  // 任务区多边形外环（不闭合，函数内部不要求首尾重复）
  polygon: [number, number][]
  // 飞行高度 m
  altitude: number
  // 航向重叠率 0-1
  frontOverlap: number
  // 旁向重叠率 0-1
  sideOverlap: number
  // 飞行速度 m/s
  flightSpeed: number
  // 航线主方向（度，正北起顺时针，0 = 正北）
  flightDirectionDeg: number
  // 每条航线两端外延距离 m
  extensionCord: number
  // 航线模式
  flightPattern: FlightPattern
  camera: CameraParams
  // 可选：最大飞行距离 km，超出仅在结果中标记 exceedsLimit
  maxFlightDistanceKm?: number
  // 可选：最大飞行半径 km，任务区中心距默认地图中心超限标记 exceedsRadius
  maxFlightRadiusKm?: number
}

// 单个航点：type 区分外延点 / 进入任务区 / 离开任务区
export interface RouteWaypoint {
  coordinates: [number, number]
  type: 'waypoint' | 'enter' | 'exit'
}

// 规划结果：航点、拍照点与全部统计
export interface MissionResult {
  altitude: number
  // 任务区面积 m²
  areaSqMeters: string
  // 总里程 km（含航线间距转移段与外延段）
  flightDistance: string
  // 航线（条）数
  numOfStrips: number
  // 航线间距 m
  distBetweenLines: string
  // 预计飞行时长
  flightTime: string
  // 地面分辨率 cm/px
  groundResolution: string
  // 单张照片地面覆盖（m）
  footprint: { width: string, height: string }
  // 拍照间隔 m
  distBetweenImages: string
  // 拍照触发间隔 s
  photoIntervalSec: string
  // 预计拍照张数
  pictures: number
  // 里程超出最大飞行距离
  exceedsLimit: boolean
  // 任务区中心超出最大飞行半径
  exceedsRadius: boolean
  waypoints: RouteWaypoint[]
  photoPoints: [number, number][]
}

// Web Mercator（3857）米制参考系：WGS84 下直接按度做 buffer/intersect 会算错，
// 所有面积、间距、求交计算都必须先投影到 3857 米制
const MERCATOR_SR = new SpatialReference({ wkid: 3857 })
// 半径校验用的默认地图中心（与 hooks/arcgis/map.ts 的初始中心一致）
const DEFAULT_CENTER: [number, number] = [120.38, 36.06]

/**
 * 相机地面覆盖与 GSD 换算：footprint = (传感器尺寸 / 焦距) × 航高。
 * 传感器与焦距单位是 mm、航高是 m，mm 在分子分母约掉后直接得 m。
 */
function computeCameraGroundCoverage(altitudeM: number, camera: CameraParams) {
  const { focalLengthMm, sensorWidthMm, sensorHeightMm } = camera
  if (!focalLengthMm || focalLengthMm <= 0 || !sensorWidthMm || !sensorHeightMm)
    throw new Error('相机参数无效，无法计算地面覆盖')

  const width = (sensorWidthMm / focalLengthMm) * altitudeM
  const height = (sensorHeightMm / focalLengthMm) * altitudeM

  // 有像素尺寸才能估算 GSD（m/px），否则为 0
  let gsd = 0
  if (camera.imageWidthPx > 0)
    gsd = width / camera.imageWidthPx
  else if (camera.imageHeightPx > 0)
    gsd = height / camera.imageHeightPx

  return { width, height, gsd }
}

/** WGS84 经纬度 → Web Mercator 米制坐标（3857） */
function geoToMercator(geo: [number, number]): [number, number] {
  const [x, y] = webMercatorUtils.lngLatToXY(geo[0], geo[1])
  return [x, y]
}

/** Web Mercator 米制坐标 → WGS84 经纬度 */
function mercatorToGeo(m: [number, number]): [number, number] {
  const [lng, lat] = webMercatorUtils.xyToLngLat(m[0], m[1])
  return [lng, lat]
}

/** 水平扫描线与环（首尾闭合的米制坐标）求交，返回交点 x 值升序数组 */
function rayHorizontalIntersections(ring: [number, number][], y: number): number[] {
  const xs: number[] = []
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[i + 1]
    // 半开区间判定避免顶点重复计数
    if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
      const t = (y - y1) / (y2 - y1)
      xs.push(x1 + t * (x2 - x1))
    }
  }
  return xs.sort((a, b) => a - b)
}

/** 里程秒数格式化为「x分x秒 / x小时x分x秒」 */
function formatFlightTime(distanceM: number, speedMps: number) {
  const totalSec = speedMps > 0 ? distanceM / speedMps : 0
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = Math.floor(totalSec % 60)
  return h > 0 ? `${h}小时${m}分${s}秒` : `${m}分${s}秒`
}

// 大圆距离估算（km），用于最大飞行半径校验
function haversineKm(a: [number, number], b: [number, number]) {
  const rad = Math.PI / 180
  const dLat = (b[1] - a[1]) * rad
  const dLng = (b[0] - a[0]) * rad
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(s))
}

/**
 * 生成测区航线（S 形 / 井字），核心算法提炼自 drone-platform 的 generate-mission-route.ts：
 * 1. 任务区投影到 3857 米制后，以中心为原点旋转，使航线方向与 Y 轴对齐
 * 2. 按侧向间距做水平扫描线，与多边形求交取最左/最右交点构成一条条平行航线
 * 3. S 形按行奇偶反转方向（蛇形）；井字在 S 形基础上追加垂直方向航线
 * 4. 每条线按前向间距采样拍照点，两端按外延距离生成进入/离开航点
 * 全程纯数学计算（无 geometryEngine 求交），避免 WGS84 按度计算的误差。
 */
export function generateRoute(params: PlanParams): MissionResult {
  const {
    polygon,
    altitude,
    frontOverlap,
    sideOverlap,
    flightSpeed,
    flightDirectionDeg,
    extensionCord,
    flightPattern,
    camera,
  } = params
  if (polygon.length < 3)
    throw new Error('任务区多边形至少需要 3 个点')

  // 相机地面覆盖 → 前向间距（拍照间隔）与侧向间距（航线间距）
  const camCoverage = computeCameraGroundCoverage(altitude, camera)
  const forwardSpacing = camCoverage.height * (1 - frontOverlap)
  const sideSpacing = camCoverage.width * (1 - sideOverlap)
  if (forwardSpacing <= 0 || sideSpacing <= 0)
    throw new Error('重叠率参数无效，航线间距为零')

  // 任务区投影到 3857 米制，取环质心（顶点均值）为旋转原点
  const ringM: [number, number][] = polygon.map(geoToMercator)
  const pivotM = ringM.reduce(
    (acc, p) => [acc[0] + p[0] / ringM.length, acc[1] + p[1] / ringM.length],
    [0, 0],
  ) as [number, number]

  // 旋转角 = 航线方向（弧度）：旋转后航线方向与局部 +Y 对齐，扫描线沿 X 方向
  const dirRad = flightDirectionDeg * (Math.PI / 180)
  const cos = Math.cos(dirRad)
  const sin = Math.sin(dirRad)
  // 正向旋转（米制局部坐标）：x' = x·cosθ − y·sinθ, y' = x·sinθ + y·cosθ
  const ringPlanar: [number, number][] = ringM.map(([x, y]) => {
    const dx = x - pivotM[0]
    const dy = y - pivotM[1]
    return [dx * cos - dy * sin, dx * sin + dy * cos]
  })

  // 局部坐标下的包围盒
  const xsAll = ringPlanar.map(p => p[0])
  const ysAll = ringPlanar.map(p => p[1])
  const minX = Math.min(...xsAll)
  const maxX = Math.max(...xsAll)
  const minY = Math.min(...ysAll)
  const maxY = Math.max(...ysAll)
  const spanY = maxY - minY

  // 按侧向间距生成扫描线行数（区域过窄时至少保证 1 条中心线）
  const rowCount = Math.max(1, Math.round(spanY / sideSpacing))
  const stepY = spanY / rowCount

  // 逐行求交生成平行航线（局部坐标 [起点, 终点]）
  const hStrips: [number, number, number][] = []
  for (let i = 0; i < rowCount; i++) {
    const y = maxY - stepY / 2 - i * stepY
    const xs = rayHorizontalIntersections(ringPlanar, y)
    if (xs.length < 2)
      continue
    // 取最左/最右交点，与 drone-platform 的 lineIntersect 首尾取点一致
    hStrips.push([xs[0], xs[xs.length - 1], y])
  }
  // 长度小于拍照间距的航线没有作业价值，过滤掉
  const hFiltered = hStrips.filter(([x1, x2]) => x2 - x1 >= forwardSpacing)

  // 井字模式：在 S 形基础上追加垂直方向航线
  const vStrips: [number, number, number][] = []
  if (flightPattern === 'grid-shape') {
    const spanX = maxX - minX
    const colCount = Math.max(1, Math.round(spanX / sideSpacing))
    const stepX = spanX / colCount
    // 垂直扫描线：交换 x/y 复用同一求交逻辑
    for (let i = 0; i < colCount; i++) {
      const x = maxX - stepX / 2 - i * stepX
      const ys = rayHorizontalIntersections(ringPlanar.map(([px, py]) => [py, px] as [number, number]), x)
      if (ys.length < 2)
        continue
      vStrips.push([ys[0], ys[ys.length - 1], x])
    }
    const vFiltered = vStrips.filter(([y1, y2]) => y2 - y1 >= forwardSpacing)

    // 垂直线的 [x1, x2, y] 语义是 [下端, 上端, x]，转回统一的 [起点x, 终点x, y] 形式
    hFiltered.push(...vFiltered.map(([y1, y2, x]) => [x, x, y2 - y1 >= 0 ? y1 : y2] as [number, number, number]))
  }

  // 组装航点与拍照点
  const waypoints: RouteWaypoint[] = []
  const photoPoints: [number, number][] = []
  // 里程估算沿用参考实现：航线长 + 行间转移 + 两端外延
  let flightDistance = Math.max(0, hFiltered.length - 1) * sideSpacing

  hFiltered.forEach(([x1, x2, y], index) => {
    const length = x2 - x1
    flightDistance += length + extensionCord * 2

    // 拍照点沿线按前向间距采样（不含首尾端点，与参考实现一致）
    const photoCount = Math.floor(length / forwardSpacing)
    for (let k = 1; k <= photoCount; k++) {
      const px = x1 + k * forwardSpacing
      // 反变换回经纬度：先逆旋转再加回原点
      const mx = pivotM[0] + px * cos + y * sin
      const my = pivotM[1] - px * sin + y * cos
      photoPoints.push(mercatorToGeo([mx, my]))
    }

    // 蛇形奇偶行反转方向：偶数行从左到右，奇数行从右到左（井字的垂直线同理）
    const reversed = index % 2 === 1
    const sx = reversed ? x2 : x1
    const ex = reversed ? x1 : x2
    // 起点指向终点的单位方向（±1，沿 X 轴）
    const dir = ex >= sx ? 1 : -1

    // 外延：起终点向外延长 extensionCord，形成 waypoint → enter → exit → waypoint 序列
    if (extensionCord > 0) {
      const pts: [number, number][] = [
        [sx - dir * extensionCord, y],
        [sx, y],
        [ex, y],
        [ex + dir * extensionCord, y],
      ]
      pts.forEach((p, pi) => {
        const mx = pivotM[0] + p[0] * cos + p[1] * sin
        const my = pivotM[1] - p[0] * sin + p[1] * cos
        waypoints.push({
          coordinates: mercatorToGeo([mx, my]),
          type: pi === 1 ? 'enter' : pi === 2 ? 'exit' : 'waypoint',
        })
      })
    }
    else {
      const pts: [number, number][] = [[sx, y], [ex, y]]
      pts.forEach((p, pi) => {
        const mx = pivotM[0] + p[0] * cos + p[1] * sin
        const my = pivotM[1] - p[0] * sin + p[1] * cos
        waypoints.push({ coordinates: mercatorToGeo([mx, my]), type: pi === 0 ? 'enter' : 'exit' })
      })
    }
  })

  // 任务区面积：geodesicArea 在椭球上计算（m²），比平面面积更准
  const polygon4326 = new Polygon({
    rings: [[...polygon, polygon[0]]],
    spatialReference: SpatialReference.WGS84,
  })
  const areaSqMeters = Math.abs(geometryEngine.geodesicArea(polygon4326, 'square-meters'))

  // 超限校验：里程上限 + 任务区中心距默认地图中心的最大飞行半径
  const centerGeo = polygon.reduce(
    (acc, p) => [acc[0] + p[0] / polygon.length, acc[1] + p[1] / polygon.length],
    [0, 0],
  ) as [number, number]
  const distanceKm = flightDistance / 1000
  const exceedsLimit = params.maxFlightDistanceKm != null && distanceKm > params.maxFlightDistanceKm
  const exceedsRadius = params.maxFlightRadiusKm != null
    && haversineKm(DEFAULT_CENTER, centerGeo) > params.maxFlightRadiusKm

  return {
    altitude,
    areaSqMeters: areaSqMeters.toFixed(2),
    flightDistance: distanceKm.toFixed(2),
    numOfStrips: hFiltered.length,
    distBetweenLines: sideSpacing.toFixed(2),
    flightTime: formatFlightTime(flightDistance, flightSpeed),
    groundResolution: (camCoverage.gsd * 100).toFixed(2),
    footprint: {
      width: camCoverage.width.toFixed(2),
      height: camCoverage.height.toFixed(2),
    },
    distBetweenImages: forwardSpacing.toFixed(2),
    photoIntervalSec: (forwardSpacing / flightSpeed).toFixed(2),
    pictures: photoPoints.length,
    exceedsLimit,
    exceedsRadius,
    waypoints,
    photoPoints,
  }
}

// 3857 参考系导出：页面层把 WGS84 坐标构造 Graphic 时可复用
export { MERCATOR_SR }
