// 轨迹回放两个版本（ArcGIS / Cesium）共用的演示航线
// 青岛沿海 8 个点，WGS84 [lng, lat]，按飞行顺序排列
export const DEMO_TRACK: [number, number][] = [
  [120.330, 36.055],
  [120.345, 36.068],
  [120.362, 36.075],
  [120.380, 36.083],
  [120.398, 36.078],
  [120.414, 36.066],
  [120.428, 36.052],
  [120.440, 36.036],
]

// 演示巡航高度（m）：两端页面用同一高度，回放观感一致
export const DEMO_TRACK_ALTITUDE = 300

/** 两点球面距离（m），小范围航线用半正矢公式足够 */
function haversineMeters(a: [number, number], b: [number, number]) {
  const rad = Math.PI / 180
  const dLat = (b[1] - a[1]) * rad
  const dLng = (b[0] - a[0]) * rad
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2
  return 6371000 * 2 * Math.asin(Math.sqrt(s))
}

// 累计里程（m），索引与 DEMO_TRACK 对齐；回放时按已行进里程决定已飞过的航点
export const DEMO_TRACK_CUMULATIVE: number[] = DEMO_TRACK.reduce<number[]>((acc, point, index) => {
  acc.push(index === 0 ? 0 : acc[index - 1] + haversineMeters(DEMO_TRACK[index - 1], point))
  return acc
}, [])

// 航线总长度（m）
export const DEMO_TRACK_TOTAL_METERS = DEMO_TRACK_CUMULATIVE[DEMO_TRACK_CUMULATIVE.length - 1]
