import { onBeforeUnmount, onMounted } from 'vue'

export interface AutoScrollOptions {
  speed?: number // 恒定滚动速度（px/s）
  pauseBottom?: number // 到底后停留时长（毫秒）
  pauseTop?: number // 到顶后停留时长（毫秒）
  startDelay?: number // 挂载后延迟启动，给滚动容器留出渲染时间（毫秒）
}

interface ScrollSegment {
  startTop: number
  distance: number
  duration: number
  elapsed: number
  targetTop: number
  onDone: () => void
}

const MIN_DURATION = 5000 // 最短滚动时长，保留原实现的设计：短距离不加速，避免观感突变
const USER_DEVIATION = 5 // 实际滚动位置与预期偏差超过该值（px）视为用户介入
const USER_PAUSE_MS = 4000 // 用户介入后暂停多久再自动恢复

// 恒速自动滚动：按 px/s 反算时长，避免数据变多后越滚越快；用户拖动后自动暂停再恢复
export function useAutoScroll(
  getEl: () => HTMLElement | null | undefined,
  options: AutoScrollOptions = {},
) {
  let rafId: number | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let detectionEl: HTMLElement | null = null
  let scrollHandler: (() => void) | null = null
  let segment: ScrollSegment | null = null
  let direction: 1 | -1 = 1
  let expectedScrollTop = -1
  let running = false
  let paused = false
  let lastFrameTime = 0

  // 读取当前速度，滑块改速度后下一段滚动立即使用新值
  function getSpeed() {
    return Math.max(1, options.speed ?? 15)
  }

  // 时长只保留下限、不设上限：距离越长耗时越长，等效速度始终是 px/s
  function calcDuration(distance: number) {
    return Math.max(MIN_DURATION, (distance / getSpeed()) * 1000)
  }

  // 清理动画帧与所有延时任务，stop/pause/卸载都走这里，防止定时器泄漏
  function clearAnimation() {
    if (rafId != null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    segment = null
    lastFrameTime = 0
  }

  // 按时间差推进位置：expectedScrollTop 与实测值一致，用户拖动才能被检测出来
  function animate(timestamp: number) {
    rafId = null
    if (!running || paused || !segment) return

    const el = getEl()
    if (!el) {
      clearAnimation()
      return
    }

    if (!lastFrameTime) lastFrameTime = timestamp
    // 页面切到后台再回来时时间差可能很大，截断避免一帧跳过整段
    const delta = Math.min(timestamp - lastFrameTime, 100)
    lastFrameTime = timestamp

    segment.elapsed = Math.min(segment.elapsed + delta, segment.duration)
    const progress = segment.duration === 0 ? 1 : segment.elapsed / segment.duration
    expectedScrollTop = segment.startTop + segment.distance * progress
    el.scrollTop = expectedScrollTop

    if (segment.elapsed >= segment.duration) {
      expectedScrollTop = segment.targetTop
      const onDone = segment.onDone
      segment = null
      onDone()
      return
    }
    rafId = requestAnimationFrame(animate)
  }

  // 从当前位置匀速滚到目标位置；距离为 0 时直接回调，避免空转
  function scrollTo(targetTop: number, onDone: () => void) {
    const el = getEl()
    if (!el) {
      onDone()
      return
    }
    const startTop = el.scrollTop
    const distance = targetTop - startTop
    if (Math.abs(distance) < 1) {
      onDone()
      return
    }

    segment = {
      startTop,
      distance,
      duration: calcDuration(Math.abs(distance)),
      elapsed: 0,
      targetTop,
      onDone,
    }
    expectedScrollTop = startTop
    lastFrameTime = 0
    rafId = requestAnimationFrame(animate)
  }

  // 向下滚到底，停留 pauseBottom 后反向
  function scrollDown() {
    if (!running || paused) return
    const el = getEl()
    if (!el) return

    const maxTop = el.scrollHeight - el.clientHeight
    // 容器还没渲染出可滚动内容时稍后重试，避免首次启动直接退出
    if (maxTop <= 1) {
      timer = setTimeout(() => {
        if (running && !paused) scrollDown()
      }, 2000)
      return
    }

    direction = 1
    scrollTo(maxTop, () => {
      if (!running || paused) return
      timer = setTimeout(() => {
        if (running && !paused) scrollUp()
      }, options.pauseBottom ?? 4000)
    })
  }

  // 向上滚到顶，停留 pauseTop 后反向
  function scrollUp() {
    if (!running || paused) return
    const el = getEl()
    if (!el) return

    const maxTop = el.scrollHeight - el.clientHeight
    if (maxTop <= 1) {
      timer = setTimeout(() => {
        if (running && !paused) scrollUp()
      }, 2000)
      return
    }

    direction = -1
    scrollTo(0, () => {
      if (!running || paused) return
      timer = setTimeout(() => {
        if (running && !paused) scrollDown()
      }, options.pauseTop ?? 1000)
    })
  }

  // 用户拖动导致的暂停：暂停一段时间后从当前位置继续原方向
  function autoPause() {
    pause()
    timer = setTimeout(() => {
      if (running) resume()
    }, USER_PAUSE_MS)
  }

  // 监听滚动事件，用预期位置识别用户介入；已暂停时忽略自身回调
  function setupDetection() {
    const el = getEl()
    if (!el || el === detectionEl) return
    if (detectionEl && scrollHandler) detectionEl.removeEventListener('scroll', scrollHandler)

    detectionEl = el
    scrollHandler = () => {
      if (!running || paused || expectedScrollTop < 0) return
      if (Math.abs(el.scrollTop - expectedScrollTop) > USER_DEVIATION) autoPause()
    }
    el.addEventListener('scroll', scrollHandler, { passive: true })
  }

  // 启动：复位到顶部并进入向下滚动；容器没准备好时延迟重试
  function start() {
    clearAnimation()
    running = true
    paused = false
    direction = 1

    const el = getEl()
    if (!el) {
      timer = setTimeout(() => {
        if (running) start()
      }, 1500)
      return
    }

    setupDetection()
    el.scrollTop = 0
    expectedScrollTop = 0
    scrollDown()
  }

  // 停止：清空动画并复位状态，供卸载和外部控制使用
  function stop() {
    running = false
    paused = false
    expectedScrollTop = -1
    clearAnimation()
  }

  // 外部暂停：停在当前位置，直到调用 resume；用户介入的自动恢复走 autoPause
  function pause() {
    if (!running) return
    paused = true
    expectedScrollTop = -1
    clearAnimation()
  }

  // 恢复：从当前位置沿原方向继续，不回到顶部
  function resume() {
    clearAnimation()
    running = true
    paused = false

    const el = getEl()
    if (!el) {
      timer = setTimeout(() => {
        if (running && !paused) resume()
      }, 1500)
      return
    }

    setupDetection()
    expectedScrollTop = el.scrollTop
    if (direction === 1) scrollDown()
    else scrollUp()
  }

  onMounted(() => {
    // 等容器渲染完成再启动，el-table 这类组件挂载后才有滚动结构
    timer = setTimeout(() => {
      if (!running) start()
    }, options.startDelay ?? 1200)
  })

  onBeforeUnmount(() => {
    stop()
    if (detectionEl && scrollHandler) {
      detectionEl.removeEventListener('scroll', scrollHandler)
      detectionEl = null
      scrollHandler = null
    }
  })

  return {
    start,
    stop,
    pause,
    resume,
  }
}
