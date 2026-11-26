export interface ThumbnailOptions {
  /** 输出范围 [xmin, ymin, xmax, ymax]；不传时从服务 fullExtent 按目标宽高比自动裁剪 */
  bbox?: [number, number, number, number]
  /** bbox 的空间参考 wkid，默认 4326；传服务原生投影 bbox 时必须显式指定 */
  bboxSR?: number
  /** 输出图宽（px），默认 400 */
  width?: number
  /** 输出图高（px），默认 300 */
  height?: number
  /** 输出格式，默认 png */
  format?: 'png' | 'jpg' | 'png8' | 'png24' | 'png32'
}

export interface ThumbnailInfo {
  /** 可直接用于 <img :src> 的 export URL */
  url: string
  /** 实际使用的 bbox（自动裁剪时为推导结果） */
  bbox: [number, number, number, number]
  /** bbox 的空间参考 wkid */
  bboxSR: number
}

// 服务元数据缓存：同服务的 fullExtent 不必反复请求
const metadataCache = new Map<string, { fullExtent?: ServiceFullExtent }>()

interface ServiceFullExtent {
  xmin: number
  ymin: number
  xmax: number
  ymax: number
  spatialReference?: { wkid?: number, latestWkid?: number }
}

interface ServiceMetadata {
  fullExtent?: ServiceFullExtent
}

/**
 * 拼接 ArcGIS MapServer export REST 出图地址，直接用于 <img :src>
 * @param serviceUrl MapServer 服务根地址（容忍尾斜杠）
 */
export async function buildExportThumbnailUrl(
  serviceUrl: string,
  options: ThumbnailOptions = {},
): Promise<ThumbnailInfo> {
  const { width = 400, height = 300, format = 'png' } = options

  // 统一去掉尾斜杠，避免拼出 //export
  const base = serviceUrl.replace(/\/+$/, '')

  let bbox = options.bbox
  let bboxSR = options.bboxSR ?? 4326

  if (!bbox) {
    // 先取服务元数据拿真实范围：大范围影像若直接用 fullExtent 全幅出小图会糊，
    // 需按目标宽高比在 fullExtent 里裁一个 bbox 再出图
    const fullExtent = await fetchFullExtent(base)
    if (fullExtent) {
      bboxSR = fullExtent.spatialReference?.latestWkid
        ?? fullExtent.spatialReference?.wkid
        ?? 4326
      bbox = cropToAspectRatio(fullExtent, width / height)
    }
    else {
      // 拿不到元数据时退化为全球范围
      bbox = [-180, -90, 180, 90]
    }
  }

  const params = new URLSearchParams({
    bbox: bbox.join(','),
    bboxSR: String(bboxSR),
    imageSR: String(bboxSR),
    size: `${width},${height}`,
    format,
    f: 'image',
  })

  return {
    url: `${base}/export?${params.toString()}`,
    bbox,
    bboxSR,
  }
}

// 拉取服务元数据（带缓存），返回 fullExtent 或 null
async function fetchFullExtent(base: string): Promise<ServiceFullExtent | null> {
  if (!metadataCache.has(base)) {
    try {
      const res = await fetch(`${base}?f=json`)
      const json = (await res.json()) as ServiceMetadata
      // 服务异常或无 fullExtent 时缓存空对象，避免同服务反复重试
      metadataCache.set(base, json.fullExtent ? json : {})
    }
    catch {
      return null
    }
  }
  const meta = metadataCache.get(base)
  return meta?.fullExtent ?? null
}

/**
 * 在 fullExtent 内按目标宽高比裁出最大的 bbox（以中心点为准），
 * 避免范围长宽比与出图尺寸不一致时画面被压扁
 */
function cropToAspectRatio(extent: ServiceFullExtent, aspect: number): [number, number, number, number] {
  const { xmin, ymin, xmax, ymax } = extent
  const width = xmax - xmin
  const height = ymax - ymin
  const centerX = (xmin + xmax) / 2
  const centerY = (ymin + ymax) / 2

  let w = width
  let h = width / aspect
  // 高度超界时改为以高度为准
  if (h > height) {
    h = height
    w = height * aspect
  }

  return [centerX - w / 2, centerY - h / 2, centerX + w / 2, centerY + h / 2]
}
