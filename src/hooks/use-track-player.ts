import { along, length, lineString } from '@turf/turf'

// 回放轨迹点的坐标形式：[lng, lat]
type TrackPoint = [number, number]

// 位置回调携带的信息：经纬度 + 航向角（北为 0 顺时针）+ 进度 0-1
export interface TrackPlayerPosition {
  lng: number
  lat: number
  heading: number
  progress: number
}

// 由前后两点经纬度估算航向角（北为 0，顺时针增大）；小尺度下用平面近似足够
function calcHeading(from: TrackPoint, to: TrackPoint) {
  const dLng = to[0] - from[0]
  const dLat = to[1] - from[1]
  const deg = (Math.atan2(dLng, dLat) * 180) / Math.PI
  return (deg + 360) % 360
}

export interface TrackPlayerOptions {
  // 行进速度（m/s），默认 8
  speed?: MaybeRefOrGetter<number>
  // 每帧位置更新回调
  onUpdate?: (pos: TrackPlayerPosition) => void
  // 到达终点回调
  onDone?: () => void
}

/**
 * 轨迹回放 composable：requestAnimationFrame 驱动，turf.along 按里程插值航点。
 * 设计要点继承自 smart-agriculture 的 use-drone-animation：dt clamp 0.1 防后台切回跳帧、
 * 里程累加而非按帧数推进、pause/resume 重置时间基准避免暂停期间累积时长。
 */
export function useTrackPlayer(options: TrackPlayerOptions = {}) {
  let rafId = 0
  let lastTs = 0
  let paused = false
  let running = false
  let line: ReturnType<typeof lineString> | null = null
  let totalLength = 0
  let traveled = 0 // 已行进里程（m）
  let prevPos: TrackPoint | null = null
  const onUpdate = options.onUpdate
  const onDone = options.onDone

  const progress = ref(0)
  const elapsedSec = ref(0)
  const isRunning = ref(false)
  const isPaused = ref(false)

  function tick(ts: number) {
    if (!running)
      return

    // 首帧只建立时间基准，不产生位移，避免暂停恢复后按整段间隔跳变
    if (!lastTs) {
      lastTs = ts
      rafId = requestAnimationFrame(tick)
      return
    }

    // dt 上限 0.1s：标签页切走再切回时 rAF 停发，不 clamp 会瞬移并虚增用时
    const dt = Math.min((ts - lastTs) / 1000, 0.1)
    lastTs = ts

    if (!paused) {
      const speed = toValue(options.speed ?? 8)
      traveled += speed * dt
      elapsedSec.value += dt

      if (traveled >= totalLength) {
        // 补终帧：进度置满并把图标钉在终点
        const end = line!.geometry.coordinates[line!.geometry.coordinates.length - 1] as TrackPoint
        onUpdate?.({ lng: end[0], lat: end[1], heading: prevPos ? calcHeading(prevPos, end) : 0, progress: 1 })
        progress.value = 1
        running = false
        isRunning.value = false
        cancelAnimationFrame(rafId)
        rafId = 0
        onDone?.()
        return
      }

      // 按已行进里程在折线上插值出当前点，航向按相邻帧位移方向计算
      const point = along(line!, traveled, { units: 'meters' })
      const pos = point.geometry.coordinates as TrackPoint
      const heading = prevPos ? calcHeading(prevPos, pos) : 0
      prevPos = pos
      const p = traveled / totalLength
      progress.value = p
      onUpdate?.({ lng: pos[0], lat: pos[1], heading, progress: p })
    }

    rafId = requestAnimationFrame(tick)
  }

  // 开始回放：waypoints 为 [lng, lat] 数组，至少 2 个点
  function start(waypoints: TrackPoint[]) {
    if (waypoints.length < 2)
      return
    stop()
    line = lineString(waypoints)
    totalLength = length(line, { units: 'meters' })
    if (totalLength <= 0)
      return
    traveled = 0
    prevPos = null
    paused = false
    running = true
    isRunning.value = true
    isPaused.value = false
    progress.value = 0
    elapsedSec.value = 0
    lastTs = 0
    rafId = requestAnimationFrame(tick)
  }

  function pause() {
    paused = true
    isPaused.value = true
  }

  // 恢复时重置时间基准，避免暂停期间的时间差被算作位移
  function resume() {
    paused = false
    isPaused.value = false
    lastTs = 0
  }

  function stop() {
    running = false
    if (rafId)
      cancelAnimationFrame(rafId)
    rafId = 0
    lastTs = 0
    isRunning.value = false
    isPaused.value = false
  }

  onUnmounted(stop)

  return { start, pause, resume, stop, progress, elapsedSec, isRunning, isPaused }
}
