import { describe, expect, it } from 'vitest'
import { parseLngLat } from '@/utils/parse-lng-lat'

// 覆盖 parse-lng-lat 的对外语义：常规十进制、度分秒、中文标注、顺序纠正与多行错误
describe('parseLngLat 坐标文本解析', () => {
  it('解析常规「经度,纬度」', () => {
    const { points, issues } = parseLngLat('120.38,36.06')
    expect(issues).toHaveLength(0)
    expect(points).toHaveLength(1)
    expect(points[0].longitude).toBeCloseTo(120.38, 6)
    expect(points[0].latitude).toBeCloseTo(36.06, 6)
    expect(points[0].swapped).toBe(false)
  })

  it('解析度分秒与半球后缀', () => {
    const { points, issues } = parseLngLat(`120°22'48"E, 36°03'36"N`)
    expect(issues).toHaveLength(0)
    expect(points).toHaveLength(1)
    expect(points[0].longitude).toBeCloseTo(120.38, 6)
    expect(points[0].latitude).toBeCloseTo(36.06, 6)
  })

  it('解析中文「东经/北纬」标注', () => {
    const { points, issues } = parseLngLat('东经120.38 北纬36.06')
    expect(issues).toHaveLength(0)
    expect(points).toHaveLength(1)
    expect(points[0].longitude).toBeCloseTo(120.38, 6)
    expect(points[0].latitude).toBeCloseTo(36.06, 6)
  })

  it('自动纠正颠倒的经纬度顺序', () => {
    const { points, issues } = parseLngLat('36.06 120.38')
    expect(issues).toHaveLength(0)
    expect(points).toHaveLength(1)
    expect(points[0].longitude).toBeCloseTo(120.38, 6)
    expect(points[0].latitude).toBeCloseTo(36.06, 6)
    expect(points[0].swapped).toBe(true)
  })

  it('多行文本逐行解析，非法行单独报错', () => {
    const { points, issues } = parseLngLat(`120.38,36.06
这一行不是坐标
121.5,31.2`)

    expect(points).toHaveLength(2)
    expect(points[0].longitude).toBeCloseTo(120.38, 6)
    expect(points[1].longitude).toBeCloseTo(121.5, 6)
    expect(issues).toHaveLength(1)
    expect(issues[0].line).toBe(2)
    expect(issues[0].message).toContain('未识别到经纬度数字')
  })
})
