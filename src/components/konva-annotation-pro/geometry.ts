/**
 * 标注画布的几何与形状纯函数。
 *
 * 坐标模型只有两套，别处不要再换算：
 * - **图像逻辑像素**：Konva 子节点坐标与组件内部状态都用它（左上角为原点，范围 (0,0)-(W,H)）
 * - **归一化 0-1 坐标**：仅 getShapes() 导出时换算，方便持久化后随图片尺寸还原
 *
 * 所有函数都不碰 DOM 与 Konva，便于单独推理与复用。
 */

/** 点：图像像素坐标 [x, y] */
export type Point = [number, number]

/** 绘制工具类型：与基础版 enableDrawXxx 的能力一一对应，select 为选择/编辑模式 */
export type ToolType = 'point' | 'line' | 'rect' | 'circle' | 'polygon' | 'select'

/** 产生形状的绘制工具（select 只做选择编辑，不产生新形状） */
export type DrawTool = Exclude<ToolType, 'select'>

/** getShapes() 导出的形状数据（归一化坐标），type 判别具体形状 */
export interface PointShape { type: 'point', x: number, y: number }
export interface LineShape { type: 'line', points: number[] }
export interface RectShape { type: 'rect', x: number, y: number, width: number, height: number }
export interface CircleShape { type: 'circle', x: number, y: number, radius: number }
export interface PolygonShape { type: 'polygon', points: number[] }
export type ExportedShape = PointShape | LineShape | RectShape | CircleShape | PolygonShape

/** 内部形状记录：坐标为图像像素，id 与 Konva 节点一一对应 */
export interface ShapeRecord {
  id: string
  tool: DrawTool
  /** point/circle: cx, cy, radius；line: x1..y2；rect: x, y, width, height；polygon: 扁平顶点列 */
  points?: number[]
  x?: number
  y?: number
  width?: number
  height?: number
  radius?: number
}

/** 把数值收敛到指定区间。 */
export function clampNumber(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum)
}

/** 单个坐标点钳制到图像范围内。 */
export function clampPoint(x: number, y: number, imageWidth: number, imageHeight: number) {
  return { x: clampNumber(x, 0, imageWidth), y: clampNumber(y, 0, imageHeight) }
}

/** 拖拽起止两点 → 规范矩形（允许从任意方向拖）。 */
export function rectFromPoints(ax: number, ay: number, bx: number, by: number) {
  return {
    x: Math.min(ax, bx),
    y: Math.min(ay, by),
    width: Math.abs(bx - ax),
    height: Math.abs(by - ay),
  }
}

/** 把矩形整体钳制回图像内（拖动 / Transformer 变换后落地用）。 */
export function clampRect(
  rect: { x: number, y: number, width: number, height: number },
  imageWidth: number,
  imageHeight: number,
) {
  const width = clampNumber(rect.width, 0, imageWidth)
  const height = clampNumber(rect.height, 0, imageHeight)
  return {
    x: clampNumber(rect.x, 0, imageWidth - width),
    y: clampNumber(rect.y, 0, imageHeight - height),
    width,
    height,
  }
}

/** 圆心固定不动时按半径钳制：圆完整保留在图像内的最大半径。 */
export function clampCircleRadius(
  cx: number,
  cy: number,
  radius: number,
  imageWidth: number,
  imageHeight: number,
): number {
  const maxRadius = Math.min(cx, imageWidth - cx, cy, imageHeight - cy)
  return clampNumber(radius, 0, Math.max(maxRadius, 0))
}

/** 把圆整体钳制回图像内：圆心先夹回「半径留边」的可行域，再按圆心重算最大半径。 */
export function clampCircle(cx: number, cy: number, radius: number, imageWidth: number, imageHeight: number) {
  const maxCenterRadius = Math.min(imageWidth / 2, imageHeight / 2)
  const safeRadius = clampNumber(radius, 0, maxCenterRadius)
  const x = clampNumber(cx, safeRadius, imageWidth - safeRadius)
  const y = clampNumber(cy, safeRadius, imageHeight - safeRadius)
  return { x, y, radius: clampCircleRadius(x, y, safeRadius, imageWidth, imageHeight) }
}

/** 多边形整体平移后钳制回图像内：先按包围盒算出允许位移量再移动，原数组不动。 */
export function translatePolygon(
  points: Point[],
  dx: number,
  dy: number,
  imageWidth: number,
  imageHeight: number,
): Point[] {
  const xs = points.map(point => point[0])
  const ys = points.map(point => point[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const maxX = Math.max(...xs)
  const maxY = Math.max(...ys)
  const clampedDx = clampNumber(dx, -minX, imageWidth - maxX)
  const clampedDy = clampNumber(dy, -minY, imageHeight - maxY)
  return points.map(point => [point[0] + clampedDx, point[1] + clampedDy] as Point)
}

/** 单个顶点钳制到图像内，返回新点集（顶点编辑拖动用）。 */
export function clampPolygonVertex(
  points: Point[],
  index: number,
  x: number,
  y: number,
  imageWidth: number,
  imageHeight: number,
): Point[] {
  const clamped = clampPoint(x, y, imageWidth, imageHeight)
  return points.map((point, position) => (position === index ? [clamped.x, clamped.y] as Point : point))
}

/** 屏幕坐标 → 图像坐标（stage 的 scale/position 反算）。 */
export function screenToImage(screenX: number, screenY: number, scale: number, offsetX: number, offsetY: number) {
  return { x: (screenX - offsetX) / scale, y: (screenY - offsetY) / scale }
}

/** 图像坐标 → 屏幕坐标（浮层定位、提示等场景用）。 */
export function imageToScreen(imageX: number, imageY: number, scale: number, offsetX: number, offsetY: number) {
  return { x: imageX * scale + offsetX, y: imageY * scale + offsetY }
}

/** 以某图像点为锚点缩放后，新的 stage 偏移：锚点下的图像坐标在屏幕上保持不动。 */
export function anchoredOffset(
  pointerX: number,
  pointerY: number,
  scale: number,
  nextScale: number,
  offsetX: number,
  offsetY: number,
) {
  return {
    x: pointerX - ((pointerX - offsetX) / scale) * nextScale,
    y: pointerY - ((pointerY - offsetY) / scale) * nextScale,
  }
}

/** 图像像素坐标 → 归一化 0-1 坐标（导出用）。 */
export function normalizeValue(value: number, dimension: number): number {
  return dimension > 0 ? Number((value / dimension).toFixed(4)) : 0
}

/** 归一化 0-1 坐标 → 图像像素坐标（未来回填数据用）。 */
export function denormalizeValue(value: number, dimension: number): number {
  return value * dimension
}

/** 矩形导出数据（归一化）。 */
export function normalizeRect(
  rect: { x: number, y: number, width: number, height: number },
  imageWidth: number,
  imageHeight: number,
): RectShape {
  return {
    type: 'rect',
    x: normalizeValue(rect.x, imageWidth),
    y: normalizeValue(rect.y, imageHeight),
    width: normalizeValue(rect.width, imageWidth),
    height: normalizeValue(rect.height, imageHeight),
  }
}

/** 圆导出数据（归一化：半径按宽度归一，圆保持正圆时纵横比还原才有意义）。 */
export function normalizeCircle(
  circle: { x: number, y: number, radius: number },
  imageWidth: number,
  imageHeight: number,
): CircleShape {
  return {
    type: 'circle',
    x: normalizeValue(circle.x, imageWidth),
    y: normalizeValue(circle.y, imageHeight),
    radius: normalizeValue(circle.radius, imageWidth),
  }
}

/** 扁平点列归一化（line / polygon 共用）。 */
export function normalizePoints(points: number[], imageWidth: number, imageHeight: number): number[] {
  const result: number[] = []
  for (let index = 0; index < points.length; index += 2)
    result.push(normalizeValue(points[index], imageWidth), normalizeValue(points[index + 1], imageHeight))
  return result
}

/** 太小的矩形视为误点，不落入结果。 */
export function isUsableRect(rect: { width: number, height: number }, minSize = 3): boolean {
  return rect.width >= minSize && rect.height >= minSize
}

/** 半径太小的圆视为误点。 */
export function isUsableCircle(radius: number, minSize = 3): boolean {
  return radius >= minSize
}

/** 顶点数不足的折线成不了多边形。 */
export function isUsablePolygon(points: Point[], minPoints = 3): boolean {
  return points.length >= minPoints
}

/** 两点距离（多边形闭合判定等用）。 */
export function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay)
}
