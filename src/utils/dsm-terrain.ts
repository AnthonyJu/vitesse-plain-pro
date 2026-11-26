import type { TerrainProvider } from 'cesium'
import {
  Math as CesiumMath,
  CesiumTerrainProvider,
  CustomHeightmapTerrainProvider,
  EllipsoidTerrainProvider,
  GeographicTilingScheme,
} from 'cesium'

/** heightgrid 元数据：elevation.json 描述高程网格范围与分辨率 */
export interface ElevationMeta {
  west: number
  south: number
  east: number
  north: number
  width: number
  height: number
  /** 无效值，采样命中时按 0 处理 */
  noData?: number
  /** 行序：north-first（默认）或 south-first */
  rowOrder?: 'north-first' | 'south-first'
  /** bin 存储类型：true 为 float32，false/缺省为 int16（大端序） */
  float32?: boolean
}

export type TerrainFormat = 'quantized-mesh' | 'heightgrid'

export interface ResolveResult {
  /** 实际可用的地形 Provider */
  provider: TerrainProvider
  /** 探测出的格式 */
  format: TerrainFormat
  /** 归一化后的服务根路径 */
  root: string
  /** heightgrid 时的元数据，quantized-mesh 时为 undefined */
  meta?: ElevationMeta
}

// 去掉尾部斜杠，保证拼接 meta/layer 路径时不出现双斜杠
export function normalizeTerrainUrl(url: string) {
  return (url || '').trim().replace(/\/+$/, '')
}

/**
 * 安全拉取 JSON：SPA 服务器会把不存在的路径回退成 index.html（content-type: text/html，
 * 内容以 "<" 开头），必须拒绝——否则 HTML 会被当地形 JSON 解析，报错难查。
 */
async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!res.ok)
      return null

    const ct = (res.headers.get('content-type') || '').toLowerCase()
    const text = (await res.text()).trim()

    // HTML 回退页两种特征：content-type 标注 text/html，或正文以 "<" 开头，命中即视为无效
    if (!text || text.startsWith('<') || ct.includes('text/html'))
      return null

    return JSON.parse(text) as T
  }
  catch {
    return null
  }
}

// 拉取二进制（elevation.bin），同样拒绝 HTML 回退
async function fetchBinary(url: string): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch(url)
    if (!res.ok)
      return null
    const ct = (res.headers.get('content-type') || '').toLowerCase()
    if (ct.includes('text/html'))
      return null
    return await res.arrayBuffer()
  }
  catch {
    return null
  }
}

/**
 * 探测 url 指向的地形格式：
 * - quantized-mesh（CTB）：layer.json 存在
 * - heightgrid：elevation.json 存在且 width/height 有效
 * 两者都探测不到时抛错，由上层降级（如 EllipsoidTerrainProvider）。
 */
export async function resolveTerrainProvider(url: string): Promise<ResolveResult> {
  const root = normalizeTerrainUrl(url)
  if (!root)
    throw new Error('地形服务 url 为空')

  // 先探测 quantized-mesh（layer.json），再探测 heightgrid（elevation.json）
  const layer = await fetchJson<{ format?: string, tiles?: unknown[] }>(`${root}/layer.json`)
  if (layer) {
    const provider = await CesiumTerrainProvider.fromUrl(root)
    return { provider, format: 'quantized-mesh', root }
  }

  const meta = await fetchJson<ElevationMeta>(`${root}/elevation.json`)
  if (!meta || typeof meta.width !== 'number' || typeof meta.height !== 'number')
    throw new Error(`未探测到有效地形服务（layer.json / elevation.json 均不可用）: ${root}`)

  const buf = await fetchBinary(`${root}/elevation.bin`)
  if (!buf)
    throw new Error(`elevation.bin 不可用: ${root}`)

  const metaCopy = { ...meta }
  const provider = await createHeightgridProvider(metaCopy, buf)
  return { provider, format: 'heightgrid', root, meta: metaCopy }
}

/** 双线性插值采样高程网格：范围外返回 0，网格内按 u/v 加权四个角点 */
function sampleGrid(meta: ElevationMeta, grid: Float32Array, lon: number, lat: number) {
  const { west, south, east, north, width, height } = meta
  if (lon < west || lon > east || lat < south || lat > north)
    return 0

  const u = (lon - west) / (east - west)
  // v 以北为 0 计（网格默认 north-first 行序）
  const v = (north - lat) / (north - south)
  const x = Math.max(0, Math.min(width - 1, u * (width - 1)))
  const y = Math.max(0, Math.min(height - 1, v * (height - 1)))

  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = Math.min(width - 1, x0 + 1)
  const y1 = Math.min(height - 1, y0 + 1)
  const fx = x - x0
  const fy = y - y0

  const h00 = grid[y0 * width + x0]
  const h10 = grid[y0 * width + x1]
  const h01 = grid[y1 * width + x0]
  const h11 = grid[y1 * width + x1]
  return h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy
}

/**
 * heightgrid → CustomHeightmapTerrainProvider：每个瓦片 65x65 采样点，
 * 回调里把瓦片矩形换算成经纬度逐点采样高程网格。
 * elevation.bin 支持 int16 / float32 两种存储，按 meta.float32 或容量自动判别。
 */
async function createHeightgridProvider(meta: ElevationMeta, buf: ArrayBuffer): Promise<TerrainProvider> {
  // float32（4 字节/点）优先按容量判别；int16 为 2 字节/点，需大端序读取
  const isFloat32 = meta.float32 === true || buf.byteLength === meta.width * meta.height * 4
  const grid = isFloat32
    ? new Float32Array(buf)
    : decodeInt16Grid(buf, meta.width * meta.height)

  if (grid.length < meta.width * meta.height)
    throw new Error(`elevation.bin 长度与 meta 不符：${buf.byteLength}B / ${meta.width}x${meta.height}`)

  const tilingScheme = new GeographicTilingScheme()
  const tileW = 65
  const tileH = 65

  return new CustomHeightmapTerrainProvider({
    width: tileW,
    height: tileH,
    tilingScheme,
    callback(x: number, y: number, level: number) {
      const rect = tilingScheme.tileXYToRectangle(x, y, level)
      const heights = new Float32Array(tileW * tileH)
      for (let row = 0; row < tileH; row++) {
        // 行序自北向南，纬度从 rect.north lerp 到 rect.south
        const lat = CesiumMath.toDegrees(CesiumMath.lerp(rect.north, rect.south, row / (tileH - 1)))
        for (let col = 0; col < tileW; col++) {
          const lon = CesiumMath.toDegrees(CesiumMath.lerp(rect.west, rect.east, col / (tileW - 1)))
          heights[row * tileW + col] = sampleGrid(meta, grid, lon, lat)
        }
      }
      return heights
    },
  })
}

// int16 网格解码：DSM 导出常用大端序，逐点换算成 float（增益可加在 meta 上，这里默认 1）
function decodeInt16Grid(buf: ArrayBuffer, count: number): Float32Array {
  const view = new DataView(buf)
  const out = new Float32Array(count)
  for (let i = 0; i < count; i++)
    out[i] = view.getInt16(i * 2, false)
  return out
}

/** 降级到椭球地形（无地形） */
export function createEllipsoidProvider(): TerrainProvider {
  return new EllipsoidTerrainProvider()
}

/** heightgrid 元数据摘要，供上层展示范围/分辨率 */
export function describeMeta(meta: ElevationMeta) {
  return {
    extent: `${meta.west}, ${meta.south} ~ ${meta.east}, ${meta.north}`,
    resolution: `${meta.width} x ${meta.height}`,
    cellCount: meta.width * meta.height,
  }
}
