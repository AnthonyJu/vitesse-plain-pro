import { describe, expect, it } from 'vitest'
import { gcj02ToWgs84, outOfChina, wgs84ToGcj02 } from '@/utils/coord-transform'

const EARTH_RADIUS = 6371008.8

// 球面距离（米）：断言偏移量级而不是写死转换后的坐标
function distanceInMeters(lng1: number, lat1: number, lng2: number, lat2: number) {
  const toRad = (value: number) => value * Math.PI / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(a))
}

describe('coord-transform GCJ02 坐标转换', () => {
  it('天安门附近 WGS84 转 GCJ02 后偏移在 300~800 米量级', () => {
    const wgsLng = 116.397
    const wgsLat = 39.909
    expect(outOfChina(wgsLng, wgsLat)).toBe(false)

    const [gcjLng, gcjLat] = wgs84ToGcj02(wgsLng, wgsLat)
    const offset = distanceInMeters(wgsLng, wgsLat, gcjLng, gcjLat)
    expect(offset).toBeGreaterThan(300)
    expect(offset).toBeLessThan(800)
  })

  it('境外坐标（纽约）原样返回', () => {
    expect(outOfChina(-74.006, 40.7128)).toBe(true)
    expect(wgs84ToGcj02(-74.006, 40.7128)).toEqual([-74.006, 40.7128])
    expect(gcj02ToWgs84(-74.006, 40.7128)).toEqual([-74.006, 40.7128])
  })

  it('gCJ02 反解后再转回 GCJ02，往返误差小于 1e-5 度', () => {
    const wgsLng = 116.397
    const wgsLat = 39.909
    const [gcjLng, gcjLat] = wgs84ToGcj02(wgsLng, wgsLat)
    const [backLng, backLat] = gcj02ToWgs84(gcjLng, gcjLat)

    // 反解结果应贴近原始 WGS84，1e-6 度约 0.1 米
    expect(Math.abs(backLng - wgsLng)).toBeLessThan(1e-6)
    expect(Math.abs(backLat - wgsLat)).toBeLessThan(1e-6)

    const [roundLng, roundLat] = wgs84ToGcj02(backLng, backLat)
    expect(Math.abs(roundLng - gcjLng)).toBeLessThan(1e-5)
    expect(Math.abs(roundLat - gcjLat)).toBeLessThan(1e-5)
  })
})
