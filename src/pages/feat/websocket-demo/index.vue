<template>
  <div layout-default>
    <NoticeBar
      text="WebSocket 演示：默认连接公共 echo 服务，可在地址栏换成自己的 echo 服务；连不上时不会伪造成功状态"
    />

    <el-card class="mt-15px" shadow="hover" header="WebSocket 连接">
      <div class="flex flex-wrap items-center gap-10px">
        <el-input
          v-model="wsUrl"
          class="max-w-520px flex-1"
          placeholder="wss://your-host/ws"
          clearable
        />
        <el-button
          type="primary"
          :disabled="status === 'OPEN' || status === 'CONNECTING'"
          @click="handleConnect"
        >
          连接
        </el-button>
        <el-button :disabled="status === 'CLOSED'" @click="handleDisconnect">
          断开
        </el-button>
        <span class="ml-10px inline-flex items-center gap-6px">
          <span class="status-dot" :class="`status-dot--${status.toLowerCase()}`" />
          <span :class="`status-text--${status.toLowerCase()}`">{{ statusText }}</span>
        </span>
      </div>

      <el-alert
        v-if="showHint"
        class="mt-10px"
        type="warning"
        :closable="false"
        show-icon
        title="连接失败：公共 echo 服务可能限流或下线，换个 echo 服务地址再试"
      />

      <div class="mt-15px flex flex-wrap items-center gap-10px">
        <el-switch v-model="heartbeatEnabled" active-text="心跳（每 5s 发 ping）" />
        <span class="text-12px text-[var(--el-text-color-secondary)]">
          心跳在 pongTimeout（5s）内收不到回包会被判死并关闭连接，这是预期行为
        </span>
      </div>
    </el-card>

    <el-card class="mt-15px" shadow="hover" header="发送消息">
      <div class="flex items-center gap-10px">
        <el-input
          v-model="draft"
          class="flex-1"
          placeholder="输入消息，回车发送"
          @keyup.enter="sendMessage"
        />
        <el-button type="primary" @click="sendMessage">
          发送
        </el-button>
      </div>
      <p class="mt-10px text-12px text-[var(--el-text-color-secondary)]">
        未连接时发送的消息会进入 VueUse 的发送缓冲，连接建立后自动补发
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
import { useWs } from '@/hooks/use-websocket'

interface LogItem {
  id: number
  time: string
  type: 'recv' | 'send' | 'info'
  content: string
}

/** 公共 echo 服务，能验证收发与心跳；失效时页面会提示换地址 */
const DEFAULT_URL = 'wss://ws.postman-echo.com/raw'
/** 日志上限：避免长连接把 DOM 撑爆 */
const MAX_LOGS = 200

const wsUrl = ref(DEFAULT_URL)
const draft = ref('')
const heartbeatEnabled = ref(false)
const showHint = ref(false)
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

function formatPayload(payload: any) {
  return typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)
}

// immediate: false + autoConnect: false，连接与地址切换都由下方按钮控制
const { status, send, open, close } = useWs(wsUrl, {
  onMessage(payload) {
    // 心跳回包（与 ping 内容相同）会被 VueUse 内部消费，不会进到这里
    pushLog('recv', formatPayload(payload))
  },
  heartbeat: {
    message: 'ping',
    interval: 5000,
    pongTimeout: 5000,
    // 用 getter 读取开关，切换后无需重建连接
    enabled: () => heartbeatEnabled.value,
  },
  autoReconnect: {
    retries: 3,
    delay: 2000,
    onFailed() {
      showHint.value = true
      ElMessage.error('WebSocket 重连多次失败，换个 echo 服务再试')
    },
  },
})

const statusText = computed(() => {
  const map: Record<string, string> = {
    OPEN: '已连接',
    CONNECTING: '连接中',
    CLOSED: '未连接',
  }
  return map[status.value] ?? status.value
})

// 状态切换留痕，便于观察自动重连过程
watch(status, (value) => {
  if (value === 'OPEN') {
    showHint.value = false
    pushLog('info', '连接已建立')
  }
  else if (value === 'CLOSED') {
    pushLog('info', '连接已关闭')
  }
})

watch(heartbeatEnabled, (enabled) => {
  pushLog('info', enabled ? '心跳已开启：每 5s 发送 ping' : '心跳已关闭')
})

function handleConnect() {
  if (!/^wss?:\/\//i.test(wsUrl.value.trim())) {
    ElMessage.warning('请输入 ws:// 或 wss:// 地址')
    return
  }
  showHint.value = false
  pushLog('info', `开始连接 ${wsUrl.value.trim()}`)
  open()
}

function handleDisconnect() {
  close()
  pushLog('info', '已主动断开')
}

function sendMessage() {
  const text = draft.value.trim()
  if (!text)
    return

  const sent = send(text)
  pushLog('send', text)
  if (!sent)
    pushLog('info', '当前未连接，消息已进入发送缓冲，连接后自动补发')
  draft.value = ''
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

.status-dot--open {
  background-color: var(--el-color-success);
  box-shadow: 0 0 6px var(--el-color-success);
}

.status-dot--connecting {
  background-color: var(--el-color-warning);
}

.status-text--open {
  color: var(--el-color-success);
}

.status-text--connecting {
  color: var(--el-color-warning);
}

.status-text--closed {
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

.log-type--recv {
  color: var(--el-color-primary);
}

.log-type--send {
  color: var(--el-color-success);
}

.log-type--info {
  color: var(--el-text-color-secondary);
}

.log-content {
  word-break: break-all;
  white-space: pre-wrap;
}
</style>
