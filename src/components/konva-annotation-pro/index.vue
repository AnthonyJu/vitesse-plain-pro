<template>
  <div class="konva-pro-wrap">
    <div
      :id="containerId"
      class="konva-pro-canvas"
      :class="{ 'is-selecting': tool === 'select', 'is-panning': spacePressed || panning }"
    />
    <!-- 缩放浮层：右上角显示当前缩放百分比 + 重置按钮 -->
    <div class="zoom-badge">
      <span>{{ Math.round(scale * 100) }}%</span>
      <el-button link size="small" title="重置缩放与位置" @click="resetView">
        <i class="i-carbon-reset" />
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { DrawTool, ExportedShape, Point, ShapeRecord, ToolType } from './geometry'
import Konva from 'konva'
import {
  anchoredOffset,
  clampCircle,
  clampCircleRadius,
  clampNumber,
  clampPoint,
  clampPolygonVertex,
  clampRect,
  distance,
  isUsableCircle,
  isUsablePolygon,
  isUsableRect,
  normalizeCircle,
  normalizePoints,
  normalizeRect,
  normalizeValue,
  rectFromPoints,
  screenToImage,
} from './geometry'

/**
 * Konva 标注组件（增强版）。
 *
 * 坐标模型：stage 挂 scale/position 负责缩放平移，**子节点坐标一律是图像逻辑像素**
 * （左上角 (0,0)，右下 (W,H)），绘制、编辑、导出都在同一坐标系里推理，
 * 只在 getShapes() 导出时归一化到 0-1。
 *
 * 交互模型：绘制工具下形状层不接收事件（点击穿透到舞台继续画），切到 select
 * 模式才能点选、移动、顶点编辑。平移用「按住空格 + 左键拖拽」或「中键拖拽」，
 * 不选「拖空白处平移」是因为它会和绘制工具的起笔冲突。
 * 形状移动不走 Konva 的 drag 引擎（避免它与舞台平移、事件冒泡打架），改为
 * mousedown 记起点、mousemove 手动位移、mouseup 落库的全自管方案。
 */
const props = defineProps({
  width: { type: Number, default: 500 },
  height: { type: Number, default: 500 },
  bgColor: { type: String, default: '#fff' },
  enableZoom: { type: Boolean, default: true },
  zoomStep: { type: Number, default: 1.1 },
  /** 缩放上下限，防止一手滑把图画没了 */
  minScale: { type: Number, default: 0.1 },
  maxScale: { type: Number, default: 10 },
})

const emit = defineEmits<{
  /** 形状集合有任何增删改时通知（携带归一化导出数据），外部据此刷新展示或持久化 */
  change: [shapes: ExportedShape[]]
  /** 选中变化时通知，null 表示取消选中 */
  select: [id: string | null]
}>()

/** 容器 id 用实例 uid 生成，同页多个实例时 DOM 不串 */
const containerId = `konva-pro-${getCurrentInstance()?.uid ?? 0}`

let stage: Konva.Stage | null = null
let bgLayer: Konva.Layer
let shapeLayer: Konva.Layer
let overlayLayer: Konva.Layer
let transformer: Konva.Transformer | null = null
/** 图像逻辑尺寸；背景图加载后取真实尺寸，未加载时以画布尺寸兜底 */
let imageWidth = props.width
let imageHeight = props.height

// ---------- 响应式状态 ----------
const scale = ref(1)
const spacePressed = ref(false)
const panning = ref(false)
/** 当前工具：select 为选择/编辑模式（默认），其余为绘制模式 */
const tool = ref<ToolType>('select')
/** 所有形状记录（图像像素坐标），驱动节点创建与导出 */
const shapes = ref<ShapeRecord[]>([])
const selectedId = ref<string | null>(null)

// ---------- 绘制/移动过程状态（非响应式，仅画布内部用） ----------
/** 拖拽画线/矩形/圆的起点（图像坐标） */
let drawStart: Point | null = null
/** 进行中的临时形状 */
let tempShape: Konva.Rect | Konva.Circle | Konva.Line | null = null
/** 多边形草稿顶点（图像坐标） */
let polygonDraft: Point[] = []
/** 平移起点（屏幕坐标）与开始时的 stage 位置 */
let panStart: { pointer: { x: number, y: number }, pos: { x: number, y: number } } | null = null
/** select 模式下手动移动形状的上下文：起点图像坐标 + 节点起始位置 */
let moveState: { node: Konva.Shape, record: ShapeRecord, start: Point, origX: number, origY: number } | null = null
/** 选中多边形的顶点手柄（挂在 overlayLayer，图像坐标） */
const vertexHandles: Konva.Circle[] = []

// ---------- 常量 ----------
/** 多边形点回起点的闭合判定半径（屏幕像素，用时除以 scale 换图像像素） */
const CLOSE_RADIUS = 12
/** 形状描边宽度（strokeScaleEnabled 关闭后即屏幕像素） */
const STROKE_WIDTH = 2
/** 选中高亮描边宽度 */
const SELECT_STROKE_WIDTH = 3
/** 各工具的默认颜色 */
const TOOL_COLORS: Record<DrawTool, string> = {
  point: '#409eff',
  line: '#67c23a',
  rect: '#e6a23c',
  circle: '#b882e6',
  polygon: '#409eff',
}

/** 屏幕坐标 → 图像坐标 */
function pointerInImage(): Point | null {
  const pos = stage?.getPointerPosition()
  if (!pos || !stage)
    return null
  const imagePoint = screenToImage(pos.x, pos.y, scale.value, stage.x(), stage.y())
  return [imagePoint.x, imagePoint.y]
}

/** 落点是否在图像范围内（越界落点直接忽略，保证数据永远在界内） */
function pointerInBounds(point: Point): boolean {
  return point[0] >= 0 && point[0] <= imageWidth && point[1] >= 0 && point[1] <= imageHeight
}

// ---------- 生命周期 ----------
onMounted(() => {
  initKonva()
  // 空格平移：键盘事件挂 window，画布失焦也能响应抬起，避免空格卡在「按住」状态
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('keyup', onKeyup)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('keyup', onKeyup)
  stage?.destroy()
  stage = null
})

function initKonva() {
  stage = new Konva.Stage({
    container: containerId,
    width: props.width,
    height: props.height,
  })
  bgLayer = new Konva.Layer({ listening: false })
  shapeLayer = new Konva.Layer()
  overlayLayer = new Konva.Layer()
  stage.add(bgLayer)
  stage.add(shapeLayer)
  stage.add(overlayLayer)

  // Transformer 只服务矩形：8 锚点、不可旋转；boundBoxFunc 只挡翻转与过小
  // （框的屏幕坐标含 stage 缩放，图像边界钳制放到 transformend 的图像坐标系里做才准确）
  transformer = new Konva.Transformer({
    rotateEnabled: false,
    keepRatio: false,
    flipEnabled: false,
    enabledAnchors: ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'],
    anchorSize: 9,
    anchorStroke: '#409eff',
    anchorFill: '#ffffff',
    borderStroke: '#409eff',
    // 变换中的外接框小于 4px 或出现翻转时回退上一帧，防止负宽高让宽高换算失效
    boundBoxFunc: (oldBox, newBox) =>
      (newBox.width < 4 || newBox.height < 4) ? oldBox : newBox,
  })
  shapeLayer.add(transformer)

  bindStageEvents()
}

function bindStageEvents() {
  if (!stage)
    return
  stage.on('wheel', onWheel)
  stage.on('mousedown', onStageMouseDown)
  stage.on('mousemove', onStageMouseMove)
  stage.on('mouseup', onStageMouseUp)
  stage.on('dblclick', onStageDblClick)
  stage.on('mouseleave', onStageMouseLeave)
  // 屏蔽画布内右键菜单，避免干扰编辑操作
  stage.on('contextmenu', (e: Konva.KonvaEventObject<PointerEvent>) => e.evt.preventDefault())
}

// ---------- 缩放与平移 ----------
/** 滚轮缩放：以光标为锚点，光标下的图像坐标在缩放前后保持不动 */
function onWheel(e: Konva.KonvaEventObject<WheelEvent>) {
  if (!props.enableZoom || !stage)
    return
  e.evt.preventDefault()
  const pointer = stage.getPointerPosition()
  if (!pointer)
    return
  const oldScale = scale.value
  const direction = e.evt.deltaY > 0 ? -1 : 1
  const nextScale = clampNumber(
    direction > 0 ? oldScale * props.zoomStep : oldScale / props.zoomStep,
    props.minScale,
    props.maxScale,
  )
  if (nextScale === oldScale)
    return
  const next = anchoredOffset(pointer.x, pointer.y, oldScale, nextScale, stage.x(), stage.y())
  stage.scale({ x: nextScale, y: nextScale })
  stage.position(next)
  scale.value = nextScale
  stage.batchDraw()
  updateHandleMetrics()
}

/** 重置缩放与位置到初始状态（浮层按钮） */
function resetView() {
  if (!stage)
    return
  stage.scale({ x: 1, y: 1 })
  stage.position({ x: 0, y: 0 })
  scale.value = 1
  stage.batchDraw()
  updateHandleMetrics()
}

function onKeydown(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null
  // 焦点在输入框时空格/删除是打字行为，不能劫持
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    return
  if (e.code === 'Space') {
    // 拦掉空格的默认滚动行为，按住即进入平移模式
    e.preventDefault()
    spacePressed.value = true
    return
  }
  if (e.key === 'Escape') {
    if (tool.value !== 'select')
      setTool('select')
    else
      selectShape(null)
    return
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId.value) {
    e.preventDefault()
    removeSelected()
  }
}

function onKeyup(e: KeyboardEvent) {
  if (e.code === 'Space')
    spacePressed.value = false
}

// ---------- 舞台鼠标事件 ----------
function onStageMouseDown(e: Konva.KonvaEventObject<MouseEvent>) {
  if (!stage)
    return
  // 中键（button=1）开始平移；空格按住时左键同样平移
  if (e.evt.button === 1 || (e.evt.button === 0 && spacePressed.value)) {
    e.evt.preventDefault()
    startPan()
    return
  }
  if (e.evt.button !== 0)
    return
  const pointer = pointerInImage()
  if (!pointer)
    return
  if (tool.value === 'select') {
    // 点到空白处（target 是 stage 本身）取消选中；形状与手柄的按下事件已 cancelBubble
    if (e.target === stage)
      selectShape(null)
    return
  }
  if (!pointerInBounds(pointer))
    return
  if (tool.value === 'polygon') {
    addPolygonDraftPoint(pointer)
    return
  }
  if (tool.value === 'point') {
    addShape('point', { x: pointer[0], y: pointer[1] })
    return
  }
  // 线/矩形/圆：记录拖拽起点，mousemove 中更新草稿
  drawStart = pointer
}

function startPan() {
  if (!stage)
    return
  const pointer = stage.getPointerPosition()
  if (!pointer)
    return
  panning.value = true
  panStart = { pointer: { x: pointer.x, y: pointer.y }, pos: { x: stage.x(), y: stage.y() } }
}

function onStageMouseMove(e: Konva.KonvaEventObject<MouseEvent>) {
  void e
  if (!stage)
    return
  // 平移优先：拖拽期间只动 stage
  if (panning.value && panStart) {
    const pointer = stage.getPointerPosition()
    if (!pointer)
      return
    stage.position({
      x: panStart.pos.x + (pointer.x - panStart.pointer.x),
      y: panStart.pos.y + (pointer.y - panStart.pointer.y),
    })
    stage.batchDraw()
    return
  }
  // 手动移动选中形状：按起点位移量推节点位置，再钳回图像内
  if (moveState) {
    const pointer = pointerInImage()
    if (!pointer)
      return
    moveState.node.position({
      x: moveState.origX + pointer[0] - moveState.start[0],
      y: moveState.origY + pointer[1] - moveState.start[1],
    })
    applyDragClamp(moveState.node, moveState.record)
    // 手动位移不触发 Konva drag 事件，Transformer 边框要手动跟上
    transformer?.forceUpdate()
    stage.batchDraw()
    return
  }
  if (!drawStart || tool.value === 'select')
    return
  const pointer = pointerInImage()
  if (!pointer)
    return
  if (tool.value === 'rect')
    updateRectDraft(pointer)
  else if (tool.value === 'circle')
    updateCircleDraft(pointer)
  else if (tool.value === 'line')
    updateLineDraft(pointer)
}

function onStageMouseUp() {
  // 平移结束
  if (panning.value) {
    panning.value = false
    panStart = null
    return
  }
  // 手动移动结束：几何落库，多边形还要按新顶点重建手柄
  if (moveState) {
    const { node, record } = moveState
    moveState = null
    syncRecordFromNode(node)
    if (record.tool === 'polygon')
      createVertexHandles(record)
    return
  }
  if (!drawStart)
    return
  drawStart = null
  commitTempShape()
}

/** 指针移出画布：放弃进行中的平移与拖拽草稿，避免留下半截状态 */
function onStageMouseLeave() {
  panning.value = false
  panStart = null
  drawStart = null
  tempShape?.destroy()
  tempShape = null
  stage?.batchDraw()
}

// ---------- 拖拽绘制草稿 ----------
/** 拖拽画矩形：草稿为虚线框，允许往任意方向拖 */
function updateRectDraft(pointer: Point) {
  if (!stage || !drawStart)
    return
  const end = clampPoint(pointer[0], pointer[1], imageWidth, imageHeight)
  const rect = rectFromPoints(drawStart[0], drawStart[1], end.x, end.y)
  if (tempShape) {
    tempShape.setAttrs({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })
  }
  else {
    tempShape = new Konva.Rect({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      stroke: TOOL_COLORS.rect,
      strokeWidth: STROKE_WIDTH,
      strokeScaleEnabled: false,
      dash: [6, 4],
      listening: false,
    })
    shapeLayer.add(tempShape)
  }
  stage.batchDraw()
}

/** 拖拽画圆：起点为圆心、指针距离为半径，实时钳制保证圆不出图像 */
function updateCircleDraft(pointer: Point) {
  if (!stage || !drawStart)
    return
  const end = clampPoint(pointer[0], pointer[1], imageWidth, imageHeight)
  const pointerDistance = distance(drawStart[0], drawStart[1], end.x, end.y)
  const radius = clampCircleRadius(drawStart[0], drawStart[1], pointerDistance, imageWidth, imageHeight)
  if (tempShape) {
    ;(tempShape as Konva.Circle).radius(radius)
  }
  else {
    tempShape = new Konva.Circle({
      x: drawStart[0],
      y: drawStart[1],
      radius,
      stroke: TOOL_COLORS.circle,
      strokeWidth: STROKE_WIDTH,
      strokeScaleEnabled: false,
      dash: [6, 4],
      listening: false,
    })
    shapeLayer.add(tempShape)
  }
  stage.batchDraw()
}

/** 拖拽画线：起点到当前指针的直线段 */
function updateLineDraft(pointer: Point) {
  if (!stage || !drawStart)
    return
  const end = clampPoint(pointer[0], pointer[1], imageWidth, imageHeight)
  if (tempShape) {
    ;(tempShape as Konva.Line).points([drawStart[0], drawStart[1], end.x, end.y])
  }
  else {
    tempShape = new Konva.Line({
      points: [drawStart[0], drawStart[1], end.x, end.y],
      stroke: TOOL_COLORS.line,
      strokeWidth: STROKE_WIDTH,
      strokeScaleEnabled: false,
      listening: false,
    })
    shapeLayer.add(tempShape)
  }
  stage.batchDraw()
}

/** 拖拽结束：把临时形状转成正式记录；太小的视为误点丢弃 */
function commitTempShape() {
  const shape = tempShape
  tempShape = null
  if (!shape)
    return
  if (tool.value === 'rect') {
    const rectShape = shape as Konva.Rect
    const rect = { x: rectShape.x(), y: rectShape.y(), width: rectShape.width(), height: rectShape.height() }
    shape.destroy()
    if (!isUsableRect(rect)) {
      stage?.batchDraw()
      return
    }
    addShape('rect', rect)
  }
  else if (tool.value === 'circle') {
    const radius = (shape as Konva.Circle).radius()
    shape.destroy()
    if (!isUsableCircle(radius)) {
      stage?.batchDraw()
      return
    }
    addShape('circle', { x: shape.x(), y: shape.y(), radius })
  }
  else if (tool.value === 'line') {
    const points = (shape as Konva.Line).points()
    shape.destroy()
    if (distance(points[0], points[1], points[2], points[3]) < 3) {
      stage?.batchDraw()
      return
    }
    addShape('line', { points })
  }
  stage?.batchDraw()
}

// ---------- 多边形 ----------
/** 点击加顶点；点回起点附近且顶点够 3 个时闭合提交 */
function addPolygonDraftPoint(pointer: Point) {
  if (!stage)
    return
  const first = polygonDraft[0]
  const nearFirst = first
    && polygonDraft.length >= 3
    && distance(first[0], first[1], pointer[0], pointer[1]) <= CLOSE_RADIUS / scale.value
  if (nearFirst) {
    commitPolygon()
    return
  }
  polygonDraft.push(pointer)
  redrawPolygonDraft()
}

/** 重画多边形草稿：折线 + 已落顶点的实心圆点 */
function redrawPolygonDraft() {
  if (!stage)
    return
  overlayLayer.destroyChildren()
  const flat = polygonDraft.flat()
  if (flat.length >= 4) {
    overlayLayer.add(new Konva.Line({
      points: flat,
      stroke: TOOL_COLORS.polygon,
      strokeWidth: STROKE_WIDTH,
      strokeScaleEnabled: false,
      closed: false,
      listening: false,
    }))
  }
  for (const point of polygonDraft) {
    overlayLayer.add(new Konva.Circle({
      x: point[0],
      y: point[1],
      radius: 4 / scale.value,
      fill: TOOL_COLORS.polygon,
      listening: false,
    }))
  }
  stage.batchDraw()
}

/** 双击闭合多边形：双击的两次 click 会在末尾留下重复顶点，先去重再提交 */
function onStageDblClick() {
  if (tool.value !== 'polygon' || polygonDraft.length === 0)
    return
  if (polygonDraft.length >= 2) {
    const last = polygonDraft[polygonDraft.length - 1]
    const prev = polygonDraft[polygonDraft.length - 2]
    // 与上一个顶点几乎重合才去重，避免误删真正的相邻顶点
    if (distance(last[0], last[1], prev[0], prev[1]) <= CLOSE_RADIUS / scale.value)
      polygonDraft.pop()
  }
  commitPolygon()
}

/** 多边形提交：顶点数足够才落形状，草稿清干净 */
function commitPolygon() {
  const draft = polygonDraft
  clearPolygonDraft()
  if (!isUsablePolygon(draft))
    return
  addShape('polygon', { points: draft.flat() })
}

/** 清空多边形草稿与预览节点 */
function clearPolygonDraft() {
  polygonDraft = []
  overlayLayer.destroyChildren()
  stage?.batchDraw()
}

// ---------- 形状管理 ----------
/** 新增形状：写入记录 + 创建节点（节点创建时即绑定交互事件） */
function addShape(toolType: DrawTool, attrs: Omit<ShapeRecord, 'id' | 'tool'>) {
  const id = `shape_${Date.now()}_${Math.floor(Math.random() * 10000)}`
  const record: ShapeRecord = { id, tool: toolType, ...attrs }
  shapes.value = [...shapes.value, record]
  const node = createShapeNode(record)
  shapeLayer.add(node)
  stage?.batchDraw()
  emitChange()
}

/** 按 Konva 节点 id 反查形状记录 */
function findRecord(id: string): ShapeRecord | undefined {
  return shapes.value.find(record => record.id === id)
}

/** 依据记录创建 Konva 节点，并绑定选中/移动事件 */
function createShapeNode(record: ShapeRecord): Konva.Shape {
  const strokeColor = TOOL_COLORS[record.tool]
  const common = {
    id: record.id,
    stroke: strokeColor,
    strokeWidth: STROKE_WIDTH,
    strokeScaleEnabled: false,
    name: 'konva-pro-shape',
  }
  let node: Konva.Shape
  switch (record.tool) {
    case 'point':
      node = new Konva.Circle({ ...common, x: record.x, y: record.y, radius: 5, fill: strokeColor })
      break
    case 'circle':
      node = new Konva.Circle({ ...common, x: record.x, y: record.y, radius: record.radius })
      break
    case 'rect':
      node = new Konva.Rect({ ...common, x: record.x, y: record.y, width: record.width, height: record.height, fill: 'rgba(0,0,0,0)' })
      break
    case 'line':
      node = new Konva.Line({ ...common, points: record.points, hitStrokeWidth: 10 })
      break
    case 'polygon':
      node = new Konva.Line({ ...common, points: record.points, closed: true, hitStrokeWidth: 10 })
      break
  }
  bindShapeEvents(node)
  return node
}

/**
 * 形状节点的选中与手动移动入口。
 *
 * 只响应 select 模式的左键按下；空格/中键按下时直接放行给舞台平移
 *（节点此时也不可拖，见 updateLayerListening，二者不会打架）。
 */
function bindShapeEvents(node: Konva.Shape) {
  node.on('mousedown', (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (tool.value !== 'select' || spacePressed.value || e.evt.button !== 0)
      return
    e.cancelBubble = true
    const pointer = pointerInImage()
    const record = findRecord(node.id())
    if (!pointer || !record)
      return
    if (selectedId.value !== node.id())
      selectShape(node.id())
    // 记录移动起点与节点起始位置（线/多边形节点恒在原点，位移全在 points 里）
    moveState = { node, record, start: pointer, origX: node.x(), origY: node.y() }
  })
}

/**
 * 手动移动中的边界钳制：按记录类型把节点位置限制在图像范围内。
 * 只做「越界回退」，不主动前推，避免和位移计算打架。
 */
function applyDragClamp(node: Konva.Shape, record: ShapeRecord) {
  if (record.tool === 'rect') {
    const shape = node as Konva.Rect
    const clamped = clampRect(
      { x: shape.x(), y: shape.y(), width: shape.width(), height: shape.height() },
      imageWidth,
      imageHeight,
    )
    shape.setAttrs({ x: clamped.x, y: clamped.y })
  }
  else if (record.tool === 'circle') {
    const shape = node as Konva.Circle
    const clamped = clampCircle(shape.x(), shape.y(), shape.radius(), imageWidth, imageHeight)
    shape.setAttrs({ x: clamped.x, y: clamped.y })
  }
  else if (record.tool === 'point') {
    node.position(clampPoint(node.x(), node.y(), imageWidth, imageHeight))
  }
  else if (record.tool === 'line' || record.tool === 'polygon') {
    // 线/多边形的数据在 points（相对节点位置），按点集包围盒钳制节点位移
    const points = (node as Konva.Line).points()
    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (let index = 0; index < points.length; index += 2) {
      minX = Math.min(minX, points[index])
      maxX = Math.max(maxX, points[index])
      minY = Math.min(minY, points[index + 1])
      maxY = Math.max(maxY, points[index + 1])
    }
    node.position({
      x: clampNumber(node.x(), -minX, imageWidth - maxX),
      y: clampNumber(node.y(), -minY, imageHeight - maxY),
    })
  }
}

/** 移动/变换结束：把节点当前几何写回记录（含钳制），并同步节点属性 */
function syncRecordFromNode(node: Konva.Shape) {
  const record = findRecord(node.id())
  if (!record)
    return
  if (record.tool === 'rect') {
    const shape = node as Konva.Rect
    // Transformer 用 scale 表达缩放，落地时换算回宽高并复位，否则数据会带着隐藏 scale
    const width = shape.width() * shape.scaleX()
    const height = shape.height() * shape.scaleY()
    shape.scaleX(1)
    shape.scaleY(1)
    const clamped = clampRect({ x: shape.x(), y: shape.y(), width, height }, imageWidth, imageHeight)
    if (!isUsableRect(clamped)) {
      // 缩得太小视为误操作：节点摆回记录值，画布与数据保持一致
      shape.setAttrs({ x: record.x!, y: record.y!, width: record.width!, height: record.height! })
    }
    else {
      record.x = clamped.x
      record.y = clamped.y
      record.width = clamped.width
      record.height = clamped.height
      shape.setAttrs({ x: clamped.x, y: clamped.y, width: clamped.width, height: clamped.height })
    }
  }
  else if (record.tool === 'circle') {
    const shape = node as Konva.Circle
    const clamped = clampCircle(shape.x(), shape.y(), shape.radius(), imageWidth, imageHeight)
    record.x = clamped.x
    record.y = clamped.y
    record.radius = clamped.radius
    shape.setAttrs({ x: clamped.x, y: clamped.y, radius: clamped.radius })
  }
  else if (record.tool === 'point') {
    const clamped = clampPoint(node.x(), node.y(), imageWidth, imageHeight)
    record.x = clamped.x
    record.y = clamped.y
    node.position(clamped)
  }
  else if (record.tool === 'line') {
    const points = (node as Konva.Line).points()
    // 线的 points 是相对节点位置的偏移，拖动后把偏移并入点集再复位节点
    const merged = [points[0] + node.x(), points[1] + node.y(), points[2] + node.x(), points[3] + node.y()]
    node.position({ x: 0, y: 0 })
    if (distance(merged[0], merged[1], merged[2], merged[3]) < 3) {
      ;(node as Konva.Line).points(record.points)
    }
    else {
      record.points = [
        clampNumber(merged[0], 0, imageWidth),
        clampNumber(merged[1], 0, imageHeight),
        clampNumber(merged[2], 0, imageWidth),
        clampNumber(merged[3], 0, imageHeight),
      ]
      ;(node as Konva.Line).points(record.points)
    }
  }
  else if (record.tool === 'polygon') {
    const points = (node as Konva.Line).points()
    const moved: Point[] = []
    for (let index = 0; index < points.length; index += 2)
      moved.push([points[index] + node.x(), points[index + 1] + node.y()])
    node.position({ x: 0, y: 0 })
    // translatePolygon 会按包围盒把整体钳回图像内
    const clampedPoints = translatePolygonSafe(moved)
    record.points = clampedPoints.flat()
    ;(node as Konva.Line).points(record.points)
  }
  emitChange()
}

/** 平移多边形并钳回图像内（dx/dy 为 0 时即原地钳制） */
function translatePolygonSafe(points: Point[]): Point[] {
  const xs = points.map(point => point[0])
  const ys = points.map(point => point[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const maxX = Math.max(...xs)
  const maxY = Math.max(...ys)
  return points.map(point => [
    clampNumber(point[0], point[0] - minX, point[0] + (imageWidth - maxX)),
    clampNumber(point[1], point[1] - minY, point[1] + (imageHeight - maxY)),
  ] as Point)
}

// ---------- 选中与顶点编辑 ----------
/** 选中/取消选中：原地改样式（不重建层），矩形挂 Transformer，多边形挂顶点手柄 */
function selectShape(id: string | null) {
  if (selectedId.value === id)
    return
  const prevNode = selectedId.value ? stage?.findOne(`#${selectedId.value}`) : null
  if (prevNode)
    applySelectionStyle(prevNode, false)
  selectedId.value = id
  clearVertexHandles()
  transformer?.nodes([])
  if (id) {
    const node = stage?.findOne(`#${id}`)
    const record = findRecord(id)
    if (node)
      applySelectionStyle(node, true)
    if (node && record?.tool === 'rect')
      transformer?.nodes([node])
    if (record?.tool === 'polygon')
      createVertexHandles(record)
  }
  stage?.batchDraw()
  emit('select', id)
}

/** 选中态样式：加粗描边；矩形再叠加淡填充，与未选中区分 */
function applySelectionStyle(node: Konva.Node, selected: boolean) {
  const update: { strokeWidth: number, fill?: string } = { strokeWidth: selected ? SELECT_STROKE_WIDTH : STROKE_WIDTH }
  if (node.className === 'Rect')
    update.fill = selected ? 'rgba(64, 158, 255, 0.08)' : 'rgba(0, 0, 0, 0)'
  node.setAttrs(update)
}

/** 记录层面删除形状，并清理关联的选中态 */
function removeRecord(id: string) {
  const node = stage?.findOne(`#${id}`)
  if (node) {
    transformer?.nodes([])
    node.destroy()
  }
  shapes.value = shapes.value.filter(record => record.id !== id)
  if (selectedId.value === id) {
    selectedId.value = null
    clearVertexHandles()
    emit('select', null)
  }
  stage?.batchDraw()
  emitChange()
}

/** 删除当前选中的形状（Delete 键 / 外部调用） */
function removeSelected() {
  if (selectedId.value)
    removeRecord(selectedId.value)
}

/**
 * 为选中的多边形创建可拖顶点手柄；传 null 清空。
 *
 * 手柄坐标是图像像素（与形状同坐标系，缩放平移自动跟随），半径/描边按
 * 1/scale 反算，保证屏幕上大小恒定。
 */
function createVertexHandles(record: ShapeRecord | null) {
  clearVertexHandles()
  if (!record || record.tool !== 'polygon' || !stage)
    return
  const points = record.points!
  for (let index = 0; index < points.length; index += 2) {
    const handle = new Konva.Circle({
      x: points[index],
      y: points[index + 1],
      radius: 6 / scale.value,
      fill: '#ffffff',
      stroke: TOOL_COLORS.polygon,
      strokeWidth: 2 / scale.value,
      draggable: true,
      onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => onVertexDragMove(e, record, index / 2),
      onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => onVertexDragEnd(e),
      onDblClick: (e: Konva.KonvaEventObject<MouseEvent>) => onVertexDblClick(e, record, index / 2),
    })
    vertexHandles.push(handle)
    overlayLayer.add(handle)
  }
  stage.batchDraw()
}

/** 清空顶点手柄 */
function clearVertexHandles() {
  vertexHandles.forEach(handle => handle.destroy())
  vertexHandles.length = 0
  overlayLayer?.batchDraw()
}

/** 缩放/重置后按新 scale 反算手柄视觉尺寸，保持屏幕大小恒定 */
function updateHandleMetrics() {
  for (const handle of vertexHandles) {
    handle.radius(6 / scale.value)
    handle.strokeWidth(2 / scale.value)
  }
  overlayLayer?.batchDraw()
}

/** 顶点拖动中：节点位置即图像坐标，钳制后实时写回记录与多边形节点 */
function onVertexDragMove(e: Konva.KonvaEventObject<DragEvent>, record: ShapeRecord, vertexIndex: number) {
  const handle = e.target
  const clamped = clampPoint(handle.x(), handle.y(), imageWidth, imageHeight)
  handle.position(clamped)
  const points: Point[] = flatToPoints(record.points!)
  record.points = clampPolygonVertex(points, vertexIndex, clamped.x, clamped.y, imageWidth, imageHeight).flat()
  stage?.findOne<Konva.Line>(`#${record.id}`)?.points(record.points)
  stage?.batchDraw()
}

/** 顶点拖动结束：数据已在 move 中实时写回，这里只通知外部 */
function onVertexDragEnd(_e: Konva.KonvaEventObject<DragEvent>) {
  void _e
  emitChange()
}

/** 双击顶点删除：少于 3 个顶点的多边形不成形，拒绝删除 */
function onVertexDblClick(_e: Konva.KonvaEventObject<MouseEvent>, record: ShapeRecord, vertexIndex: number) {
  void _e
  const points = flatToPoints(record.points!)
  if (points.length <= 3)
    return
  record.points = points.filter((_, index) => index !== vertexIndex).flat()
  stage?.findOne<Konva.Line>(`#${record.id}`)?.points(record.points)
  // 顶点数变了，重建手柄让序号与删除后的点集对齐
  createVertexHandles(record)
  emitChange()
}

/** 扁平点列 → 点对数组 */
function flatToPoints(flat: number[]): Point[] {
  const points: Point[] = []
  for (let index = 0; index < flat.length; index += 2)
    points.push([flat[index], flat[index + 1]])
  return points
}

// ---------- 工具切换 ----------
/** 切换工具：清掉进行中的草稿与选中态，形状层按新工具决定是否接收事件 */
function setTool(next: ToolType) {
  if (tool.value === next)
    return
  tool.value = next
  drawStart = null
  tempShape?.destroy()
  tempShape = null
  moveState = null
  clearPolygonDraft()
  selectShape(null)
  updateLayerListening()
}

/** 切换工具后按需开关形状层命中：绘制时穿透到舞台，select 时才可点选 */
function updateLayerListening() {
  shapeLayer.listening(tool.value === 'select')
  stage?.batchDraw()
}

// ---------- 公共 API（与基础版兼容 + 新增） ----------
/** 设定背景图（与基础版 addBg 兼容）：加载后按图像真实尺寸设定逻辑坐标系 */
function addBg(imageUrl: string) {
  const imageObj = new Image()
  imageObj.onload = () => {
    imageWidth = imageObj.naturalWidth || props.width
    imageHeight = imageObj.naturalHeight || props.height
    bgLayer.destroyChildren()
    bgLayer.add(new Konva.Image({
      x: 0,
      y: 0,
      image: imageObj,
      width: imageWidth,
      height: imageHeight,
    }))
    bgLayer.batchDraw()
  }
  imageObj.onerror = () => {
    console.warn('[konva-annotation-pro] 背景图加载失败', imageUrl)
  }
  imageObj.src = imageUrl
}

/** 以下 API 与基础版同名：切到对应绘制工具 */
function enableDrawPoint() {
  setTool('point')
}

function enableDrawLine() {
  setTool('line')
}

function enableDrawRect() {
  setTool('rect')
}

function enableDrawCircle() {
  setTool('circle')
}

function enableDrawPolygon() {
  setTool('polygon')
}

/** 进入选择/编辑模式（新增） */
function enableSelect() {
  setTool('select')
}

/** 清空画布形状（与基础版 clear 兼容）；resetView 为 true 时同时重置缩放与位置 */
function clear(options?: { resetView?: boolean }) {
  shapes.value = []
  selectedId.value = null
  transformer?.nodes([])
  clearVertexHandles()
  clearPolygonDraft()
  // destroyChildren 会连 Transformer 一起清掉，需重新挂回
  shapeLayer.destroyChildren()
  shapeLayer.add(transformer!)
  stage?.batchDraw()
  if (options?.resetView)
    resetView()
  emitChange()
}

/** 导出所有形状（归一化 0-1 坐标），方便持久化 */
function getShapes(): ExportedShape[] {
  return shapes.value.map(record => exportShape(record))
}

/** 单条记录 → 归一化导出数据 */
function exportShape(record: ShapeRecord): ExportedShape {
  switch (record.tool) {
    case 'point':
      return { type: 'point', x: normalizeValue(record.x!, imageWidth), y: normalizeValue(record.y!, imageHeight) }
    case 'circle':
      return normalizeCircle({ x: record.x!, y: record.y!, radius: record.radius! }, imageWidth, imageHeight)
    case 'rect':
      return normalizeRect(
        { x: record.x!, y: record.y!, width: record.width!, height: record.height! },
        imageWidth,
        imageHeight,
      )
    case 'line':
      return { type: 'line', points: normalizePoints(record.points!, imageWidth, imageHeight) }
    case 'polygon':
      return { type: 'polygon', points: normalizePoints(record.points!, imageWidth, imageHeight) }
  }
}

/** 导出当前画布为 dataURL（含背景与形状） */
function getDataURL(): string {
  return stage?.toDataURL({ pixelRatio: 2 }) ?? ''
}

/** 形状集合变化时对外通知（携带归一化数据） */
function emitChange() {
  emit('change', getShapes())
}

defineExpose({
  // 与基础版兼容的 API
  addBg,
  enableDrawPoint,
  enableDrawLine,
  enableDrawRect,
  enableDrawCircle,
  enableDrawPolygon,
  clear,
  // 新增 API
  enableSelect,
  setTool,
  removeSelected,
  getShapes,
  getDataURL,
  resetView,
  // 响应式状态（外部展示当前工具/缩放用，defineExpose 会自动解包 ref）
  tool,
  scale,
})
</script>

<style lang="scss" scoped>
.konva-pro-wrap {
  position: relative;
  overflow: hidden;
}

.konva-pro-canvas {
  cursor: crosshair;

  &.is-selecting {
    cursor: default;
  }

  // 平移进行中或空格按住时给出抓手提示；放在最后让两条规则同时命中时优先生效
  &.is-panning {
    cursor: grab;
  }
}

// 缩放浮层：钉在右上角，不随画布缩放
.zoom-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  gap: 2px;
  align-items: center;
  padding: 2px 8px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  background: rgb(255 255 255 / 85%);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}
</style>
