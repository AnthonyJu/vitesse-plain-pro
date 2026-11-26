<template>
  <div layout-default>
    <NoticeBar
      text="SSE 演示：本页需要真实 SSE 服务才能收到消息；指数退避重连、主动关闭接管等语义见 src/hooks/use-sse.ts 源码注释"
    />

    <el-card class="mt-15px" shadow="hover" header="SSE 连接">
      <div class="flex flex-wrap items-center gap-10px">
        <el-input
          v-model="urlInput"
          class="max-w-520px flex-1"
          placeholder="https://your-host/sse"
          clearable
          @keyup.enter="handleConnect"
        />
        <el-button type="primary" :disabled="connected" @click="handleConnect">
          连接
        </el-button>
        <el-button :disabled="!connected && !url" @click="handleDisconnect">
          断开
        </el-button>
        <span class="ml-10px inline-flex items-center gap-6px">
          <span class="status-dot" :class="connected ? 'status-dot--on' : 'status-dot--off'" />
          <span :class="connected ? 'status-text--on' : 'status-text--off'">
            {{ connected ? '已连接' : '未连接' }}
          </span>
        </span>
      </div>
      <p class="mt-10px text-12px text-[var(--el-text-color-secondary)]">
        示例地址：https://your-host/sse（地址需支持 text/event-stream，连接失败属于预期）
      </p>
    </el-card>

    <el-card class="mt-15px" shadow="hover">
      <template #header>
        <div class="flex-bc">
          <span>消息日志（{{ logs.length }}/{{ MAX_LOGS }}）</span>
          <el-button size="small" @click="clearLogs">
            清空日志
          </el-button>
        </div>
      </template>
      <div ref="logBoxRef" class="log-box">
        <p v-if="!logs.length" class="text-[var(--el-text-color-secondary)]">
          暂无消息
        </p>
        <div v-for="item in logs" :key="item.id" class="log-line">
          <span class="log-time">{{ item.time }}</span>
          <span class="log-type" :class="`log-type--${item.type}`">{{ item.type }}</span>
          <span class="log-content">{{ item.content }}</span>
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { useSSE } from '@/hooks/use-sse'

interface LogItem {
  id: number
  time: string
  type: 'message' | 'error' | 'info'
  content: string
}

/** 日志上限：长连接可能持续推送，保留最近 200 条防止 DOM 无限增长 */
const MAX_LOGS = 200

const urlInput = ref('')
const url = ref<string | null>(null)
const logs = ref<LogItem[]>([])
const logBoxRef = ref<HTMLElement | null>(null)
let logId = 0

function formatTime() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false })
}

function pushLog(type: LogItem['type'], content: string) {
  logs.value.push({ id: ++logId, time: formatTime(), type, content })
  if (logs.value.length > MAX_LOGS)
    logs.value.splice(0, logs.value.length - MAX_LOGS)
}

// 主动关闭由 close() 接管，重连由 hook 内部按指数退避调度
const { connected, close, reconnect } = useSSE<unknown>(url, {
  onMessage(payload) {
    // 对象格式化后便于阅读；纯文本按原样展示
    pushLog('message', typeof payload === 'string' ? payload : JSON.stringify(payload))
  },
  onError() {
    pushLog('error', 'SSE 连接出错，将按指数退避自动重连')
  },
  autoReconnect: true,
  reconnectDelayMs: 1000,
})

function handleConnect() {
  const next = urlInput.value.trim()
  if (!next) {
    ElMessage.warning('请输入 SSE 地址')
    return
  }

  // EventSource 对非法地址会同步抛错，这里先拦成可读提示
  try {
    const parsed = new URL(next)
    if (!['http:', 'https:'].includes(parsed.protocol))
      throw new Error('invalid protocol')
  }
  catch {
    ElMessage.error('请输入合法的 http(s) 地址')
    return
  }

  pushLog('info', `开始连接 ${next}`)
  // 地址没变时 watch 不会触发，需要手动 reconnect
  if (url.value === next)
    reconnect()
  else
    url.value = next
}

function handleDisconnect() {
  url.value = null
  close()
  pushLog('info', '已主动断开')
}

function clearLogs() {
  logs.value = []
}

// 新消息追加后滚到底部，保持最新内容可见
watch(() => logs.value.length, async () => {
  await nextTick()
  if (logBoxRef.value)
    logBoxRef.value.scrollTop = logBoxRef.value.scrollHeight
})
</script>

<style lang="scss" scoped>
.status-dot {
  width: 8px;
  height: 8px;
  background-color: var(--el-text-color-placeholder);
  border-radius: 50%;
}

.status-dot--on {
  background-color: var(--el-color-success);
  box-shadow: 0 0 6px var(--el-color-success);
}

.status-text--on {
  color: var(--el-color-success);
}

.status-text--off {
  color: var(--el-text-color-secondary);
}

.log-box {
  height: 420px;
  padding: 10px;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  background-color: var(--el-fill-color-light);
  border-radius: 6px;
}

.log-line {
  display: flex;
  gap: 8px;
  padding: 2px 0;
}

.log-time {
  flex: none;
  color: var(--el-text-color-secondary);
}

.log-type {
  flex: none;
  width: 60px;
}

.log-type--message {
  color: var(--el-color-primary);
}

.log-type--error {
  color: var(--el-color-danger);
}

.log-type--info {
  color: var(--el-text-color-secondary);
}

.log-content {
  word-break: break-all;
  white-space: pre-wrap;
}
</style>
