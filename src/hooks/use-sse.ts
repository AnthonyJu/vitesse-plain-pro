import type { Ref } from 'vue'

export interface UseSSEOptions<T> {
  /** 事件到达时回调：JSON 负载已解析，解析失败按纯文本原样传出 */
  onMessage: (payload: T) => void
  /** 连接出错时回调（浏览器不会给出具体失败原因） */
  onError?: (error: Event) => void
  /** 是否自动重连，默认 true */
  autoReconnect?: boolean
  /** 重连基础延迟（毫秒），实际按指数退避 */
  reconnectDelayMs?: number
}

/** 退避上限：后端长时间不可用时，重连间隔封顶 30s */
const MAX_RECONNECT_DELAY_MS = 30_000

/**
 * SSE 连接封装：指数退避重连 + 主动关闭接管 + 组件卸载清理。
 * 单向推送场景（日志、指标）比 WebSocket 简单，纯 HTTP 也能穿过大多数代理。
 */
export function useSSE<T>(url: Ref<string | null>, options: UseSSEOptions<T>) {
  const connected = ref(false)
  let source: EventSource | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  /** 已尝试的重连次数，onopen 成功后归零，保证恢复后从最小延迟重新开始 */
  let attempt = 0
  /** 组件卸载标记：卸载后禁止任何定时器再发起连接 */
  let closed = false

  function clearReconnect() {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  /** 主动断开：清掉重连定时器并关闭连接，EventSource 的原生重连也一并停止 */
  function close() {
    clearReconnect()
    if (source) {
      source.close()
      source = null
    }
    connected.value = false
  }

  // connect 与 scheduleReconnect 互相调用，用函数声明靠提升消除「定义前使用」
  function connect() {
    close()
    if (!url.value || closed)
      return

    source = new EventSource(url.value)

    source.onopen = () => {
      connected.value = true
      attempt = 0
    }

    source.onmessage = (event: MessageEvent<string>) => {
      try {
        options.onMessage(JSON.parse(event.data) as T)
      }
      catch {
        // 非 JSON 负载（如服务端逐行推送的纯文本日志）按原样传出
        options.onMessage(event.data as unknown as T)
      }
    }

    source.onerror = (error) => {
      connected.value = false
      options.onError?.(error)
      // EventSource 自带重连会忽略业务侧 close，这里先显式关闭接管，再走自己的退避重连
      source?.close()
      source = null
      scheduleReconnect()
    }
  }

  function scheduleReconnect() {
    if (closed || options.autoReconnect === false)
      return
    // 指数退避，避免后端不可用时把请求打成风暴
    const delay = Math.min((options.reconnectDelayMs ?? 1000) * 2 ** attempt, MAX_RECONNECT_DELAY_MS)
    attempt += 1
    clearReconnect()
    reconnectTimer = setTimeout(connect, delay)
  }

  // 地址变 null 断开、变新值自动连接；immediate 让首次传值也生效
  watch(url, (next) => {
    if (next)
      connect()
    else
      close()
  }, { immediate: true })

  onUnmounted(() => {
    // 先置标记再关闭，防止 close 期间或之后 onerror 又排一个重连
    closed = true
    close()
  })

  return { connected, close, reconnect: connect }
}
