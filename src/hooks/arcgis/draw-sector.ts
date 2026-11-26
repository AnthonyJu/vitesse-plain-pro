import type { Ref } from 'vue'
import Circle from '@arcgis/core/geometry/Circle'
import Point from '@arcgis/core/geometry/Point'
import Polygon from '@arcgis/core/geometry/Polygon'
import Graphic from '@arcgis/core/Graphic'
import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol'

export interface Ptz {
  /** 方位角，北 0° 顺时针 0-360 */
  p: number
  /** 俯仰角，水平 0 向下为正 */
  t: number
  /** 变倍 */
  z: number
}

export interface DrawSectorOptions {
  /** 地图视图 */
  view: __esri.MapView
  /** 扇形图层，由外部创建传入，便于与底座图层树统一管理 */
  layer: __esri.GraphicsLayer
  /** mock 云台状态，拖拽/面板任一方变更时另一侧联动 */
  ptz: Ref<Ptz>
  /** 观测点坐标 [lng, lat] 与离地高度（米），默认青岛浮标位置、30m 塔高 */
  observer?: { position: [number, number], height?: number }
  /** 固定扇形半径（米）；不传则按俯仰角公式动态计算可视半径 */
  radius?: number
  /** 视场角（度），扇形张角 = viewAngle * 2 */
  viewAngle?: number
}

const DEFAULT_VIEW_ANGLE = 32

// 扇形填充样式
const sectorSymbol = new SimpleFillSymbol({
  color: [0, 170, 255, 0.25],
  outline: new SimpleLineSymbol({
    color: [0, 170, 255, 0.9],
    width: 1.5,
  }),
})

/**
 * 可视半径：观测高度 / tan((俯仰角 - 垂直半视场角))，来源 xc-video-fusion getVisibleDistance。
 * 俯仰角 ≤ vView 时相机接近水平，tan 趋于 0 会爆半径，故按 vView + 1 兜底；
 * 接近 90° 时 tan 趋于无穷，clamp 到 89。
 */
export function getVisibleDistance(tiltPos: number, height: number, vView = 18) {
  const angle = tiltPos <= vView ? vView + 1 : tiltPos > 89 ? 89 : tiltPos
  return height / Math.tan(((angle - vView) * Math.PI) / 180)
}

/**
 * 视频可视域扇形：按云台 p/t 实时画出可视范围，拖拽扇形改朝向（模拟下发 PTZ）。
 * 仅支持 2D MapView（拖拽角度基于屏幕坐标计算）。
 */
export function useDrawSector({
  view,
  layer,
  ptz,
  observer = { position: [120.38, 36.06], height: 30 },
  radius,
  viewAngle = DEFAULT_VIEW_ANGLE,
}: DrawSectorOptions) {
  const height = observer.height ?? 30

  // 观测点圆心坐标
  const point: [number, number] = observer.position

  // 以观测点为圆心的 360 点辅助圆，扇形 rings 由它 slice 而来，避免手算 geodesic 坐标
  let circle: __esri.Circle | undefined

  // 当前扇形 graphic
  let sectorGraphic: __esri.Graphic | undefined

  // 拖拽状态：是否进行中、拖拽期间算出的新方位角
  let isDragging = false
  let draggingAngle = 0
  // 圆心对应的屏幕坐标，拖拽中作为角度计算的参考原点
  let centerScreen: { x: number, y: number }

  // 拖拽事件句柄，跟随开关启停
  let dragHandle: __esri.WatchHandle | undefined

  // 拖拽结束回调：把拖拽算出的完整 PTZ 交回调用方（接真实设备时在此调 setPtz 接口）
  const onPtzChange = ref<((ptz: Ptz) => void) | undefined>()
  // 拖拽开始回调，页面用它区分"扇形拖拽"与"面板操作"两类 ptz.p 来源
  const onDragStart = ref<(() => void) | undefined>()

  // 屏幕坐标求方位角：北 0° 顺时针递增（参考 angle-of-two-points.ts，
  // 屏幕坐标系 y 向下为正，"北"取 y-1 方向，无需再做 180° 翻转）
  function getAngleOfTwoPoints(cur: { x: number, y: number }, cen: { x: number, y: number }) {
    if (cur.x === cen.x && cur.y === cen.y)
      return 0

    // 固定向量 oa 指向屏幕上方（北），ob 由圆心指向光标
    const oa = { x: 0, y: -1 }
    const ob = { x: cur.x - cen.x, y: cur.y - cen.y }

    // 点积定夹角大小，叉积定方向：叉积 >0 表示 ob 在 oa 顺时针侧
    const dot = oa.x * ob.x + oa.y * ob.y
    const cos = dot / (Math.sqrt(oa.x ** 2 + oa.y ** 2) * Math.sqrt(ob.x ** 2 + ob.y ** 2))
    let angle = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI
    const cross = oa.x * ob.y - oa.y * ob.x
    if (cross < 0)
      angle = 360 - angle

    return angle % 360
  }

  // 按方位角生成扇形 rings：复制整圆坐标使首尾相接，跨 0/360 截断时仍能连续 slice（原实现注释）
  function getPoints(startAngle: number, endAngle: number) {
    // 保证开始角度始终小于结束角度
    const start = startAngle < endAngle ? startAngle : endAngle
    const end = startAngle < endAngle ? endAngle : startAngle

    // 复制一份圆环坐标，使起始角到结束角之间的坐标都能在环内取到
    const rings = circle!.rings[0].concat(circle!.rings[0])

    // 起始角为负说明扇形跨 0°，从补位后的前半段截取；否则直接按度数下标截取
    const newRings: number[][] = start < 0
      ? rings.slice(360 + Math.round(start), 360 + Math.round(end))
      : rings.slice(Math.round(start), Math.round(end))

    // 末尾加圆心闭合扇形
    newRings.push(point)
    return [newRings]
  }

  // 以中心角为基准重画扇形（viewAngle 为半张角）
  function drawSector(angle: number) {
    if (!circle || !layer.visible)
      return

    if (sectorGraphic)
      layer.remove(sectorGraphic)

    sectorGraphic = new Graphic({
      geometry: new Polygon({
        rings: getPoints(angle - viewAngle, angle + viewAngle),
        spatialReference: { wkid: 4326 },
      }),
      symbol: sectorSymbol,
      attributes: { _type_: 'sector' },
    })
    layer.add(sectorGraphic)
  }

  // 初始化/重置辅助圆：geodesic 保证半径按米计算在大比例尺下不变形
  function setSectorCircle() {
    // 固定半径优先；否则按俯仰角算可视半径（塔高 / 视线俯角的水平交点距离）
    const r = radius ?? getVisibleDistance(ptz.value.t, height)
    circle = new Circle({
      center: new Point({ longitude: point[0], latitude: point[1], spatialReference: { wkid: 4326 } }),
      radius: r,
      geodesic: true,
      numberOfPoints: 360,
      radiusUnit: 'meters',
    })
  }

  // 俯仰变化需要重算可视半径：重建辅助圆再重画扇形
  function drawByPtz() {
    if (!layer.visible)
      return
    setSectorCircle()
    drawSector(ptz.value.p)
  }

  // 云台面板驱动：p 变化只重画朝向，t 变化重算半径（拖拽中由拖拽逻辑接管，跳过）
  watch(() => ptz.value.p, (p) => {
    if (!isDragging && circle)
      drawSector(p)
  })
  watch(() => ptz.value.t, () => {
    if (!isDragging && circle)
      drawByPtz()
  })

  // 按光标方位角更新扇形朝向并同步回 ptz（已由 useThrottleFn 节流）
  function updateSector(e: __esri.ViewDragEvent) {
    draggingAngle = getAngleOfTwoPoints(e, centerScreen)
    // 同步回面板，模拟"拖拽即下发 PTZ"的数据流
    ptz.value.p = Number(draggingAngle.toFixed(1))
    if (sectorGraphic) {
      sectorGraphic.geometry = new Polygon({
        rings: getPoints(draggingAngle - viewAngle, draggingAngle + viewAngle),
        spatialReference: { wkid: 4326 },
      })
    }
  }

  // 节流后的拖拽更新：drag update 事件频率远高于重绘成本，连续重建 Polygon 会卡顿
  const throttledUpdateSector = useThrottleFn(updateSector, 50)

  function onDrawSector(e: __esri.ViewDragEvent) {
    // 只处理左键拖拽
    if (e.button !== 0)
      return

    if (e.action === 'start') {
      // 命中检测决定这次拖拽是否作用于扇形
      view.hitTest(e).then((res) => {
        const graphic = (res.results as __esri.GraphicHit[])[0]?.graphic
        if (graphic?.attributes?._type_ === 'sector') {
          e.stopPropagation() // 拦截底图的地图拖拽
          isDragging = true
          centerScreen = view.toScreen(circle!.center)
          view.container!.style.cursor = 'grabbing'
          onDragStart.value?.()
        }
      })
    }
    else if (e.action === 'update' && isDragging) {
      e.stopPropagation()
      throttledUpdateSector(e)
    }
    else if (e.action === 'end' && isDragging) {
      isDragging = false
      view.container!.style.cursor = 'grab'
      // 拖拽结束视为一次 PTZ 指令下达时机：回传完整 p/t/z，调用方直接拿去发接口
      onPtzChange.value?.({
        p: Number(draggingAngle.toFixed(1)),
        t: ptz.value.t,
        z: ptz.value.z,
      })
    }
  }

  // 开关扇形拖拽：启用时挂 view 的 drag 监听，关闭时移除
  function setDraggable(drag?: boolean) {
    const on = !!drag
    dragHandle?.remove()
    dragHandle = on ? view.on('drag', onDrawSector) : undefined

    // 手型提示跟随开关状态
    if (sectorGraphic)
      sectorGraphic.attributes.cursor = on ? 'grab' : 'default'
    if (view.container)
      view.container.style.cursor = on ? 'grab' : 'default'
  }

  /** 绘制/重绘扇形（读取当前 ptz），首次调用时建立辅助圆 */
  function draw() {
    if (!layer.visible)
      layer.visible = true
    drawByPtz()
  }

  /** 清空扇形与辅助状态 */
  function clear() {
    layer.removeAll()
    sectorGraphic = undefined
    circle = undefined
  }

  // 组件卸载时移除拖拽监听与图层内容，避免泄漏
  onBeforeUnmount(() => {
    dragHandle?.remove()
    layer.removeAll()
  })

  return {
    /** 手动绘制扇形 */
    draw,
    /** 清空 */
    clear,
    /** 拖拽结束回调引用：onPtzChange.value = (ptz) => {}，ptz 为 { p, t, z } */
    onPtzChange,
    /** 拖拽开始回调引用：onDragStart.value = () => {} */
    onDragStart,
    /** 开关扇形拖拽 */
    setDraggable,
  }
}

// 导出样式供演示页图例复用
export { sectorSymbol }
