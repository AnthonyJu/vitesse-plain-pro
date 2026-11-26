import type { MaybeRefOrGetter } from 'vue'
import { useWebSocket } from '@vueuse/core'

export interface WsHeartbeatOptions {
  /** 心跳内容：函数形式每次发送前重新取值，适合放动态 token/时间戳 */
  message: string | (() => string)
  /** 心跳间隔（毫秒），默认 30s */
  interval?: number
  /** 等待回包超时（毫秒），默认 5s */
  pongTimeout?: number
  /** 是否启用心跳，默认 true；做成响应式是为了调用方能运行中开关 */
  enabled?: MaybeRefOrGetter<boolean>
}

export interface WsAutoReconnectOptions {
  /** 最大重连次数，默认 3；负数为无限重连（VueUse 语义） */
  retries?: number
  /** 重连延迟（毫秒），默认 2s */
  delay?: number
  /** 重连次数耗尽后的回调，通常在这里给出换地址/稍后重试的提示 */
  onFailed?: () => void
}

export interface UseWsOptions {
  /** 收到消息时回调：第二个参数保留原始 MessageEvent（含 origin 等信息） */
  onMessage?: (data: any, raw: MessageEvent) => void
  heartbeat?: WsHeartbeatOptions
  autoReconnect?: WsAutoReconnectOptions
}

/**
 * WebSocket 封装：在 VueUse useWebSocket 上补齐 JSON 解析、可配心跳与重连失败回调。
 * 注意：服务端在 pongTimeout 内不回任何消息时，连接会被判定为已死并主动 close，
 * 这是「假连接」的预期处理，随后是否重连取决于 autoReconnect 配置。
 */
export function useWs(url: MaybeRefOrGetter<string>, options: UseWsOptions = {}) {
  const { onMessage, heartbeat, autoReconnect } = options

  const { status, data, send, open, close, ws } = useWebSocket(url, {
    // 连接时机交给调用方（页面按钮），地址编辑过程中不自动建连
    immediate: false,
    autoConnect: false,
    heartbeat: heartbeat
      ? {
          message: heartbeat.message,
          pongTimeout: heartbeat.pongTimeout ?? 5000,
          // 默认调度器固定 1s，这里换成可配间隔；enabled 为假时跳过本次发送
          scheduler: cb => useIntervalFn(() => {
            if (heartbeat.enabled === undefined || toValue(heartbeat.enabled))
              cb()
          }, heartbeat.interval ?? 30_000, { immediate: false }),
        }
      : false,
    autoReconnect: autoReconnect
      ? {
          retries: autoReconnect.retries ?? 3,
          delay: autoReconnect.delay ?? 2000,
          onFailed: autoReconnect.onFailed,
        }
      : false,
    onMessage(_ws, event) {
      // 业务消息多为 JSON；解析失败（纯文本）时把原始字符串传出，调用方仍能拿到 event
      let payload: any = event.data
      if (typeof event.data === 'string') {
        try {
          payload = JSON.parse(event.data)
        }
        catch {
          payload = event.data
        }
      }
      onMessage?.(payload, event)
    },
  })

  return { status, data, send, open, close, ws }
}
