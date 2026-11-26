import type { MaybeRefOrGetter } from 'vue'

export interface UseVersionCheckOptions {
  /** 轮询间隔（毫秒），默认 5 分钟 */
  intervalMs?: number
  /** 是否开启定时轮询，支持响应式；关闭时仅保留手动 check */
  enabled?: MaybeRefOrGetter<boolean>
  /** 检测到新版本时回调；同一新签名只触发一次，签名再次变化才会再触发 */
  onNewVersion?: () => void
}

/** 脚本地址：只认 src，内联脚本不参与签名 */
const SCRIPT_SRC_RE = /<script\s[^>]*?src\s*=\s*["']([^"']+)["'][^>]*>/gi
/** link 需要先整段取出，再判断 rel 是否为 stylesheet，避免属性顺序影响匹配 */
const LINK_TAG_RE = /<link\s[^>]*>/gi
const REL_RE = /\brel\s*=\s*["']([^"']+)["']/i
const HREF_RE = /\bhref\s*=\s*["']([^"']+)["']/i

/**
 * 从首页 HTML 中提取所有脚本与样式资源地址，拼成签名。
 * 构建产物的文件名带 hash，hash 变化即代表发版，因此不需要解析页面其他内容。
 */
export function extractAssetSignature(html: string): string {
  const assets: string[] = []

  for (const match of html.matchAll(SCRIPT_SRC_RE))
    assets.push(match[1])

  for (const match of html.matchAll(LINK_TAG_RE)) {
    const tag = match[0]
    const rel = REL_RE.exec(tag)?.[1] ?? ''
    if (!/\bstylesheet\b/i.test(rel))
      continue
    const href = HREF_RE.exec(tag)?.[1]
    if (href)
      assets.push(href)
  }

  return assets.join('|')
}

/**
 * 拉取当前页面 HTML 并提取资源签名。
 * hash 路由下 pathname 始终是入口 HTML；no-store 绕过强缓存，否则永远读到旧版本。
 */
export async function fetchVersionSignature(): Promise<string> {
  const response = await fetch(location.pathname, { cache: 'no-store' })
  if (!response.ok)
    throw new Error(`获取页面 HTML 失败：${response.status}`)
  return extractAssetSignature(await response.text())
}

/**
 * 版本检测：首次拉取只记录基线，之后周期性比对资源签名。
 * 基线不随检测结果更新，这样「有新版本」状态会一直保留到用户刷新页面。
 */
export function useVersionCheck(options: UseVersionCheckOptions = {}) {
  const { intervalMs = 5 * 60_000, enabled = true, onNewVersion } = options

  const currentSignature = ref('')
  const hasNewVersion = ref(false)
  const lastCheckedAt = shallowRef<Date | null>(null)
  /** 首次加载时记录的签名；模拟发版会把它替换成伪造旧签名 */
  let baseline: string | null = null
  /** 已通知过的签名，避免同一新版本每轮询一次就触发一次回调 */
  let notifiedSignature: string | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  /** 单飞：定时器与手动检查共用同一个 Promise，避免并发拉取打乱基线 */
  let inflight: Promise<boolean> | null = null
  /** 卸载后仍在途的 fetch 不应再更新状态或触发回调 */
  let disposed = false

  async function runCheck(): Promise<boolean> {
    try {
      const signature = await fetchVersionSignature()
      if (disposed)
        return true
      lastCheckedAt.value = new Date()

      // 首次检查只记录基线，不把「自己」当成新版本
      if (baseline === null) {
        baseline = signature
        currentSignature.value = signature
        return true
      }

      if (signature === baseline) {
        // 回到基线（如服务端回滚）时清空通知记录，下次再发同一版本仍能触发
        hasNewVersion.value = false
        notifiedSignature = null
        return true
      }

      hasNewVersion.value = true
      if (signature !== notifiedSignature) {
        notifiedSignature = signature
        onNewVersion?.()
      }
      return true
    }
    catch (error) {
      console.warn('[useVersionCheck] 版本检测失败：', error)
      return false
    }
  }

  function check(): Promise<boolean> {
    if (inflight)
      return inflight
    inflight = runCheck().finally(() => {
      inflight = null
    })
    return inflight
  }

  function stop() {
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }

  function start() {
    stop()
    // 开启轮询时立即检查一次，避免等满一个间隔才有结果
    void check()
    timer = setInterval(() => {
      void check()
    }, intervalMs)
  }

  watch(() => toValue(enabled), (on) => {
    if (on)
      start()
    else
      stop()
  }, { immediate: true })

  onUnmounted(() => {
    disposed = true
    stop()
  })

  /** 仅供演示：把基线换成不存在的旧签名，下一次 check 必然判定出新版本 */
  function simulateOldVersion() {
    baseline = `simulated-old-${Date.now()}`
    currentSignature.value = baseline
    hasNewVersion.value = false
    notifiedSignature = null
  }

  return { currentSignature, hasNewVersion, lastCheckedAt, check, simulateOldVersion }
}
