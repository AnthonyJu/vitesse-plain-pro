<template>
  <div class="relative h-full w-full">
    <div id="ptz-sector-map" full bg="light dark:dark" />

    <!-- mock 云台面板 -->
    <div class="panel">
      <div class="mb-8px text-13px font-bold">Mock 云台（塔高 {{ height }}m）</div>

      <div class="mb-4px text-12px">方位角 p：{{ ptz.p }}°</div>
      <el-slider v-model="ptz.p" :min="0" :max="360" :step="1" />

      <div class="mb-4px mt-8px text-12px">俯仰角 t：{{ ptz.t }}°</div>
      <el-slider v-model="ptz.t" :min="10" :max="89" :step="1" />

      <div class="mb-4px mt-8px text-12px">变倍 z：{{ ptz.z }}</div>
      <el-slider v-model="ptz.z" :min="1" :max="20" :step="1" />

      <div class="mb-4px mt-8px text-12px">可视半径：{{ visibleRadius.toFixed(0) }}m</div>

      <!-- 拖拽结束 hook 回传的完整 PTZ，接真实设备时直接拿这个对象调接口 -->
      <div class="mt-8px rounded-4px bg-white/10 p-6px text-12px">
        <div class="mb-2px text-#aaa">最近一次返回（onPtzChange）</div>
        <code>{{ lastPtz ? JSON.stringify(lastPtz) : '拖拽扇形后显示' }}</code>
      </div>

      <div class="mt-12px flex items-center justify-between">
        <span class="text-12px">跟随扇形拖拽</span>
        <el-switch v-model="draggable" />
      </div>

      <div class="mt-12px flex gap-8px">
        <el-button size="small" type="primary" @click="redraw">重绘</el-button>
        <el-button size="small" @click="onClear">清空</el-button>
      </div>
    </div>

    <!-- PTZ 指令下发日志 -->
    <div class="log-panel">
      <div class="mb-4px text-12px font-bold">PTZ 指令日志</div>
      <div
        v-for="(log, i) in logs"
        :key="logs.length - i"
        class="text-11px leading-18px"
        :class="log.err ? 'text-red' : ''"
      >
        {{ log.msg }}
      </div>
      <div v-if="!logs.length" class="text-11px text-gray">
        拖拽扇形或调节滑块后这里记录模拟下发记录
      </div>
    </div>
  </div>
</template>

<script setup lang='ts'>
import type { Ptz } from '@/hooks/arcgis/draw-sector'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer'

const { view, map } = useArcgis('ptz-sector-map')

// mock 云台状态：p 方位角 / t 俯仰角 / z 变倍
const ptz = ref<Ptz>({ p: 45, t: 30, z: 1 })
// 观测塔高（米）
const height = 30
// 是否启用扇形拖拽
const draggable = ref(true)
// 模拟下发日志
const logs = ref<Array<{ msg: string, err?: boolean }>>([])

// 可视半径按俯仰角实时换算，与扇形一致
const visibleRadius = computed(() => getVisibleDistance(ptz.value.t, height))

// 扇形专用图层
const sectorLayer = new GraphicsLayer({ title: 'ptz-sector' })
map.add(sectorLayer)

const { draw, clear, onPtzChange, onDragStart, setDraggable } = useDrawSector({
  view,
  layer: sectorLayer,
  ptz,
  observer: { position: [120.38, 36.06], height },
  viewAngle: 32,
})

// 记录一条模拟下发日志，保留最近 8 条
function pushLog(msg: string, err = false) {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  logs.value.unshift({ msg: `[${time}] ${msg}`, err })
  if (logs.value.length > 8)
    logs.value.pop()
}

// 拖拽开始置位：抑制面板 watch 因 hook 回写 ptz.p 触发的"面板下发"日志
const isSectorDragging = ref(false)

onDragStart.value = () => {
  isSectorDragging.value = true
}

// 拖拽结束拿到完整 PTZ：真实场景在这里调 setPtz(接口)，mock 场景只记录并展示
const lastPtz = ref<Ptz>()
onPtzChange.value = (next) => {
  isSectorDragging.value = false
  lastPtz.value = next
  pushLog(`SET p=${next.p} t=${next.t} z=${next.z}（拖拽返回）`)
}

// 面板拖动方位角滑块也模拟下发，与真实数据流一致；
// 拖拽扇形时 hook 会同步写 ptz.p，用 isSectorDragging 区分来源避免刷屏
watch(() => ptz.value.p, (p, old) => {
  if (old === undefined || isSectorDragging.value)
    return
  pushLog(`SET wPanPos=${p}（面板下发）`)
})

// 日志初始提示
onMounted(() => {
  // 初始视野必须放大：默认 zoom 13 时 141m 的扇形只有 7px 半径，既看不见也拖不到
  view.goTo({ center: [120.38, 36.06], zoom: 18 }, { duration: 0 })
  pushLog('云台在线，初始 p=45 t=30 z=1')
  draw()
  setDraggable(true)
})

// 开关联动拖拽
watch(draggable, v => setDraggable(v))

// 面板手动重绘（t/z 变化由 hook 内部 watch 自动重画）
function redraw() {
  draw()
  pushLog(`REDRAW radius=${visibleRadius.value.toFixed(0)}m`)
}

function onClear() {
  clear()
  pushLog('清空扇形')
}
</script>

<style lang='scss' scoped>
.panel {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 10;
  width: 260px;
  padding: 12px;
  color: #fff;
  background: rgb(0 0 0 / 70%);
  border-radius: 6px;
}

.log-panel {
  position: absolute;
  right: 12px;
  bottom: 40px;
  z-index: 10;
  width: 300px;
  max-height: 180px;
  padding: 10px;
  overflow: hidden;
  color: #fff;
  background: rgb(0 0 0 / 70%);
  border-radius: 6px;
}
</style>
