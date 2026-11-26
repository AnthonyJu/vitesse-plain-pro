<template>
  <div layout-default>
    <NoticeBar
      text="版本检测：轮询入口 HTML，比对 script / stylesheet 资源签名。首次加载只记录基线，之后签名变化才触发新版本提示"
    />

    <el-card class="mt-15px" shadow="hover" header="版本检测状态">
      <div class="flex flex-wrap items-center gap-12px">
        <span class="status-dot" :class="hasNewVersion ? 'status-dot--warn' : 'status-dot--ok'" />
        <span :class="hasNewVersion ? 'status-text--warn' : 'status-text--ok'">
          {{ hasNewVersion ? '检测到新版本' : '已是最新版本' }}
        </span>
        <el-tag :type="hasNewVersion ? 'warning' : 'success'" size="small">
          {{ hasNewVersion ? '有新版本' : '最新' }}
        </el-tag>
        <el-tag v-if="isSimulated" type="danger" size="small">
          基线已被模拟替换
        </el-tag>
      </div>

      <div class="mt-15px">
        <div class="mb-6px text-12px text-[var(--el-text-color-secondary)]">
          当前签名（基线，首次加载时记录；模拟发版后会被替换为伪造旧签名，刷新页面恢复）
        </div>
        <div class="flex items-center gap-10px">
          <code class="signature" :title="currentSignature">{{ signaturePreview }}</code>
          <el-button size="small" :disabled="!currentSignature" @click="handleCopy">
            复制
          </el-button>
        </div>
      </div>

      <div class="mt-10px text-12px text-[var(--el-text-color-secondary)]">
        上次检查时间：{{ lastCheckedText }}
      </div>

      <div class="mt-15px flex flex-wrap items-center gap-12px">
        <el-switch v-model="pollingEnabled" active-text="定时轮询（每 5 秒）" />
        <el-button type="primary" :loading="checking" @click="handleCheck">
          立即检查
        </el-button>
        <el-button type="warning" :loading="checking" @click="handleSimulate">
          模拟服务端发版
        </el-button>
      </div>

      <el-alert
        class="mt-10px"
        type="info"
        :closable="false"
        show-icon
        title="模拟发版：把 hook 内部基线替换成 simulated-old-xxx，下一次检查与服务端真实签名不同，从而触发新版本回调；仅用于演示，不影响真实服务端"
      />
    </el-card>

    <el-card class="mt-15px" shadow="hover">
      <template #header>
        <div class="flex-bc">
          <span>触发记录（{{ logs.length }}/{{ MAX_LOGS }}）</span>
          <el-button size="small" @click="clearLogs">
            清空记录
          </el-button>
        </div>
      </template>
      <div ref="logBoxRef" class="log-box">
        <p v-if="!logs.length" class="text-[var(--el-text-color-secondary)]">
          暂无记录
        </p>
        <div v-for="item in logs" :key="item.id" class="log-line">
          <span class="log-time">{{ item.time }}</span>
          <span class="log-content">{{ item.content }}</span>
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { useVersionCheck } from '@/hooks/use-version-check'

interface LogItem {
  id: number
  time: string
  content: string
}

/** 记录上限，防止长时间轮询堆积 */
const MAX_LOGS = 100

const pollingEnabled = ref(true)
const checking = ref(false)
const logs = ref<LogItem[]>([])
const logBoxRef = ref<HTMLElement | null>(null)
let logId = 0

function formatTime() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false })
}

function pushLog(content: string) {
  logs.value.push({ id: ++logId, time: formatTime(), content })
  if (logs.value.length > MAX_LOGS)
    logs.value.splice(0, logs.value.length - MAX_LOGS)
}

const { currentSignature, hasNewVersion, lastCheckedAt, check, simulateOldVersion } = useVersionCheck({
  intervalMs: 5000,
  enabled: pollingEnabled,
  onNewVersion() {
    pushLog('检测到新版本：服务端资源签名已变化，可以在此提示用户刷新页面')
    ElMessage.warning('检测到新版本，请刷新页面')
  },
})

const signaturePreview = computed(() => {
  if (!currentSignature.value)
    return '尚未获取'
  return currentSignature.value.length > 100
    ? `${currentSignature.value.slice(0, 100)}...`
    : currentSignature.value
})

const isSimulated = computed(() => currentSignature.value.startsWith('simulated-old-'))

const lastCheckedText = computed(() => lastCheckedAt.value
  ? lastCheckedAt.value.toLocaleString('zh-CN', { hour12: false })
  : '尚未检查')

const { copy, isSupported } = useClipboard()

async function handleCopy() {
  if (!currentSignature.value)
    return
  if (!isSupported.value) {
    ElMessage.warning('当前环境不支持剪贴板')
    return
  }
  await copy(currentSignature.value)
  ElMessage.success('签名已复制')
}

async function handleCheck() {
  checking.value = true
  const ok = await check()
  checking.value = false
  pushLog(ok ? '手动检查完成' : '手动检查失败：无法拉取入口 HTML')
}

async function handleSimulate() {
  simulateOldVersion()
  pushLog('已把内部基线替换为伪造旧签名，下一次检查应判定出新版本')
  await handleCheck()
}

function clearLogs() {
  logs.value = []
}

// 新记录追加后滚到底部，保持最新内容可见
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

.status-dot--ok {
  background-color: var(--el-color-success);
  box-shadow: 0 0 6px var(--el-color-success);
}

.status-dot--warn {
  background-color: var(--el-color-warning);
  box-shadow: 0 0 6px var(--el-color-warning);
}

.status-text--ok {
  color: var(--el-color-success);
}

.status-text--warn {
  color: var(--el-color-warning);
}

.signature {
  flex: 1;
  padding: 4px 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  white-space: nowrap;
  background-color: var(--el-fill-color-light);
  border-radius: 4px;
}

.log-box {
  height: 320px;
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

.log-content {
  word-break: break-all;
  white-space: pre-wrap;
}
</style>
