<template>
  <div class="relative h-full w-full">
    <CesiumMap :terrain="false" />

    <!-- 探测面板 -->
    <div class="panel">
      <div class="mb-8px text-13px font-bold">DSM 地形双格式探测</div>

      <el-input
        v-model="url"
        size="small"
        placeholder="输入地形服务根 url"
        :disabled="loading"
        @keyup.enter="probeAndApply"
      />

      <div class="mt-8px flex flex-wrap gap-6px">
        <el-button size="small" type="primary" :loading="loading" @click="probeAndApply">
          探测并应用
        </el-button>
        <el-button size="small" :disabled="loading" @click="runMockProbe">
          模拟探测流程
        </el-button>
        <el-button size="small" :disabled="loading" @click="resetTerrain">
          恢复椭球
        </el-button>
      </div>

      <!-- 探测结果 -->
      <div v-if="result" class="mt-10px text-12px leading-20px">
        <div>状态：<span :class="result.ok ? 'text-green' : 'text-red'">{{ result.ok ? '成功' : '失败' }}</span></div>
        <template v-if="result.ok">
          <div>格式：{{ result.format === 'quantized-mesh' ? 'quantized-mesh（CTB）' : 'heightgrid（elevation）' }}</div>
          <div v-if="result.extent">范围：{{ result.extent }}</div>
          <div v-if="result.resolution">分辨率：{{ result.resolution }}</div>
        </template>
        <div v-else class="text-red">原因：{{ result.reason }}</div>
      </div>

      <!-- 状态流转（mock 流程展示） -->
      <div v-if="steps.length" class="mt-10px border-t border-white/20 pt-6px text-11px leading-18px">
        <div v-for="(s, i) in steps" :key="i">
          {{ s }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { TerrainProvider } from 'cesium'
import { Rectangle } from 'cesium'
import {
  createEllipsoidProvider,
  describeMeta,
  resolveTerrainProvider,
} from '@/utils/dsm-terrain'

const url = ref('')
const loading = ref(false)

// 探测结果卡片
const result = ref<{
  ok: boolean
  format?: string
  extent?: string
  resolution?: string
  reason?: string
}>()

// 状态流转日志（mock 流程与真实探测共用）
const steps = ref<string[]>([])

// 推一条状态流转记录，保留最近 6 条
function pushStep(msg: string) {
  steps.value.push(msg)
  if (steps.value.length > 6)
    steps.value.shift()
}

// 真实探测：resolveTerrainProvider 内部完成 layer.json / elevation.json 双格式探测
async function probeAndApply() {
  if (!url.value.trim()) {
    ElMessage.warning('请输入地形服务 url')
    return
  }

  loading.value = true
  result.value = undefined
  steps.value = []

  const { onViewerReady } = useCesium()

  // onViewerReady 回调形式获取 viewer
  onViewerReady((viewer) => {
    pushStep(`探测 ${url.value} ...`)

    // 探测成功则切换 provider，失败 ElMessage 提示并降级椭球
    resolveTerrainProvider(url.value)
      .then((res) => {
        applyProvider(viewer, res.provider)
        const meta = res.meta ? describeMeta(res.meta) : undefined
        result.value = {
          ok: true,
          format: res.format,
          extent: meta?.extent,
          resolution: meta?.resolution,
        }
        pushStep(`探测成功：${res.format}，已切换 terrainProvider`)
        ElMessage.success(`地形应用成功（${res.format}）`)
      })
      .catch((e: Error) => {
        viewer.terrainProvider = createEllipsoidProvider()
        result.value = { ok: false, reason: e.message }
        pushStep(`探测失败：${e.message}，已降级椭球`)
        ElMessage.error(`地形探测失败，已降级：${e.message}`)
      })
      .finally(() => {
        loading.value = false
      })
  })
}

// 应用 provider 并开启地形深度检测
function applyProvider(
  viewer: { terrainProvider: TerrainProvider, scene: { globe: { depthTestAgainstTerrain: boolean } } },
  provider: TerrainProvider,
) {
  viewer.terrainProvider = provider
  viewer.scene.globe.depthTestAgainstTerrain = true
}

// 恢复椭球（关闭地形）
function resetTerrain() {
  const { onViewerReady } = useCesium()
  onViewerReady((viewer) => {
    viewer.terrainProvider = createEllipsoidProvider()
    viewer.scene.globe.depthTestAgainstTerrain = false
    result.value = { ok: true, format: 'EllipsoidTerrainProvider（无地形）' }
    pushStep('已恢复椭球地形')
  })
}

/**
 * 模拟探测流程：无真实服务时用假数据走一遍状态流转，
 * 展示 layer.json → elevation.json → elevation.bin 的探测顺序与失败降级路径
 */
function runMockProbe() {
  steps.value = []
  result.value = undefined
  loading.value = true

  const mock = [
    'GET layer.json → 404（非 quantized-mesh）',
    'GET elevation.json → 200 content-type: application/json',
    '校验 meta：width=512 height=512 范围有效',
    'GET elevation.bin → 200 content-type: application/octet-stream（512KB int16）',
    '构建 CustomHeightmapTerrainProvider（65x65 瓦片采样）',
    '应用 terrainProvider，开启 depthTestAgainstTerrain',
  ]

  // 依次推入流转步骤，节奏模拟网络请求
  mock.forEach((msg, i) => {
    setTimeout(() => {
      pushStep(msg)
      if (i === mock.length - 1) {
        result.value = {
          ok: true,
          format: 'heightgrid',
          extent: '120.30, 36.00 ~ 120.46, 36.12',
          resolution: '512 x 512',
        }
        ElMessage.success('模拟探测完成（未改动真实 viewer）')
        loading.value = false
      }
    }, 400 * (i + 1))
  })
}

// 兜底：初始视角飞到青岛区域，与扇形演示保持一致
onMounted(() => {
  const { onViewerReady } = useCesium()
  onViewerReady((viewer) => {
    viewer.camera.flyTo({
      destination: Rectangle.fromDegrees(120.2, 35.9, 120.6, 36.2),
      duration: 0,
    })
  })
})
</script>

<style lang='scss' scoped>
.panel {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 10;
  width: 320px;
  padding: 12px;
  color: #fff;
  background: rgb(0 0 0 / 70%);
  border-radius: 6px;
}
</style>
