// WGS84 与 GCJ02（火星坐标系）互转：国内地图 API 需要 GCJ02，原始 GPS 数据是 WGS84

const PI = Math.PI
const SEMI_MAJOR_AXIS = 6378245.0 // 克拉索夫斯基椭球长半轴
const ECCENTRICITY = 0.006693421622965943 // 第一偏心率平方（与参考实现的 0.00669342162296594323 是同一个双精度值）

// 国内粗略边界，与 tianqiao_app/utils/coord.js 保持一致
const CHINA_BOUNDS = {
  minLng: 72.004,
  maxLng: 137.8347,
  minLat: 0.8293,
  maxLat: 55.8271,
}

// 判断坐标是否在国境外：境外点不做偏移，否则会被平移几百米
export function outOfChina(lng: number, lat: number): boolean {
  // 非有限值也按境外处理，避免 NaN 被带进转换公式
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return true
  return lng < CHINA_BOUNDS.minLng
    || lng > CHINA_BOUNDS.maxLng
    || lat < CHINA_BOUNDS.minLat
    || lat > CHINA_BOUNDS.maxLat
}

// 纬度偏移多项式：以 (105, 35) 为参考点，用三角函数拟合国内偏移场
function transformLat(x: number, y: number) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
  ret += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0
  ret += (20.0 * Math.sin(y * PI) + 40.0 * Math.sin(y / 3.0 * PI)) * 2.0 / 3.0
  ret += (160.0 * Math.sin(y / 12.0 * PI) + 320.0 * Math.sin(y * PI / 30.0)) * 2.0 / 3.0
  return ret
}

// 经度偏移多项式：与纬度公式共用参考点，系数不同
function transformLng(x: number, y: number) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
  ret += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0
  ret += (20.0 * Math.sin(x * PI) + 40.0 * Math.sin(x / 3.0 * PI)) * 2.0 / 3.0
  ret += (150.0 * Math.sin(x / 12.0 * PI) + 300.0 * Math.sin(x / 30.0 * PI)) * 2.0 / 3.0
  return ret
}

// WGS84 转 GCJ02：境外点必须先原样返回，境内再叠加偏移量
export function wgs84ToGcj02(lng: number, lat: number): [number, number] {
  if (outOfChina(lng, lat)) return [lng, lat]

  const dLat = transformLat(lng - 105.0, lat - 35.0)
  const dLng = transformLng(lng - 105.0, lat - 35.0)
  const radLat = lat / 180.0 * PI
  let magic = Math.sin(radLat)
  magic = 1 - ECCENTRICITY * magic * magic
  const sqrtMagic = Math.sqrt(magic)
  const gcjLng = lng + (dLng * 180.0) / (SEMI_MAJOR_AXIS / sqrtMagic * Math.cos(radLat) * PI)
  const gcjLat = lat + (dLat * 180.0) / ((SEMI_MAJOR_AXIS * (1 - ECCENTRICITY)) / (magic * sqrtMagic) * PI)
  return [gcjLng, gcjLat]
}

// GCJ02 反解 WGS84：先用一次反向偏移得到初值，再迭代逼近；1e-9 度的终止阈值足以保证误差 < 1e-6 度
export function gcj02ToWgs84(lng: number, lat: number): [number, number] {
  if (outOfChina(lng, lat)) return [lng, lat]

  const [gcjLng, gcjLat] = wgs84ToGcj02(lng, lat)
  // 偏移量变化平缓，直接用 GCJ02 点减去「正向偏移」作为第一次反解
  let wgsLng = lng - (gcjLng - lng)
  let wgsLat = lat - (gcjLat - lat)

  // 反复用正向转换校正残差，直到残差小于 1e-9 度（约 0.1 毫米）
  for (let i = 0; i < 10; i++) {
    const [checkLng, checkLat] = wgs84ToGcj02(wgsLng, wgsLat)
    const dLng = checkLng - lng
    const dLat = checkLat - lat
    wgsLng -= dLng
    wgsLat -= dLat
    if (Math.abs(dLng) < 1e-9 && Math.abs(dLat) < 1e-9) break
  }
  return [wgsLng, wgsLat]
}
