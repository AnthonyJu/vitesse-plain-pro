<template>
  <div class="relative h-full w-full">
    <div id="track-play-map" class="h-full w-full" />

    <!-- 回放控制条 -->
    <div class="track-panel">
      <div class="mb-8px text-15px font-bold">
        轨迹回放（ArcGIS 2D）
      </div>

      <div class="mb-8px flex gap-6px">
        <el-button size="small" type="primary" :disabled="isRunning" @click="play">
          播放
        </el-button>
        <el-button size="small" :disabled="!isRunning || isPaused" @click="pause">
          暂停
        </el-button>
        <el-button size="small" :disabled="!isPaused" @click="resume">
          继续
        </el-button>
        <el-button size="small" :disabled="!isRunning && !isPaused" @click="handleStop">
          停止
        </el-button>
      </div>

      <el-progress :percentage="percent" :show-text="false" :stroke-width="8" />

      <div class="mt-4px flex justify-between text-12px color-gray-500">
        <span>已用时长 {{ elapsedText }}</span>
        <span>{{ percent }}%</span>
      </div>

      <div class="mt-10px flex items-center gap-8px">
        <span class="text-12px color-gray-600">速度档位</span>
        <el-select v-model="speed" size="small" class="w-110px">
          <el-option v-for="opt in speedOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { TrackPlayerPosition } from '@/hooks/use-track-player'
import Point from '@arcgis/core/geometry/Point'
import Polyline from '@arcgis/core/geometry/Polyline'
import SpatialReference from '@arcgis/core/geometry/SpatialReference'
import Graphic from '@arcgis/core/Graphic'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol'
import { DEMO_TRACK, DEMO_TRACK_CUMULATIVE, DEMO_TRACK_TOTAL_METERS } from '@/constants/demo-track'
import { useTrackPlayer } from '@/hooks/use-track-player'

const { map, view } = useArcgis('track-play-map')

// 速度档位：1x = 25 m/s，最高 8x，演示航线约 12km，8x 下 1 分钟内飞完
const speedOptions = [
  { label: '1x', value: 25 },
  { label: '2x', value: 50 },
  { label: '4x', value: 100 },
  { label: '8x', value: 200 },
]
const speed = ref(200)

const fullLayer = new GraphicsLayer({ title: '完整航线' })
const flownLayer = new GraphicsLayer({ title: '已飞轨迹' })
const planeLayer = new GraphicsLayer({ title: '飞行器' })
map.addMany([fullLayer, flownLayer, planeLayer])

// 完整航线：灰色虚线作为底稿，未飞部分保持可读
fullLayer.add(new Graphic({
  geometry: new Polyline({ paths: [DEMO_TRACK], spatialReference: SpatialReference.WGS84 }),
  symbol: new SimpleLineSymbol({ color: [148, 163, 184, 0.9], width: 2, style: 'dash' }),
}))

// 飞行器图标只创建一次，回放时只改 geometry
const planeGraphic = new Graphic({
  geometry: new Point({ longitude: DEMO_TRACK[0][0], latitude: DEMO_TRACK[0][1] }),
  symbol: new SimpleMarkerSymbol({
    style: 'circle',
    size: 14,
    color: [34, 211, 238, 1],
    outline: { color: [255, 255, 255, 1], width: 2 },
  }),
})
planeLayer.add(planeGraphic)

// 已飞轨迹首帧才创建，停止时移除重置
let flownGraphic: Graphic | null = null

const { start, pause, resume, stop, progress, elapsedSec, isRunning, isPaused } = useTrackPlayer({
  speed,
  onUpdate: handleUpdate,
})

const percent = computed(() => Math.round(progress.value * 100))

const elapsedText = computed(() => formatElapsed(elapsedSec.value))

/** 秒数格式化为 mm:ss */
function formatElapsed(seconds: number) {
  const total = Math.floor(seconds)
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

/**
 * 每帧回调：飞行器只更新 geometry；已飞轨迹按「已过航点 + 当前插值点」重建，
 * 航点数只有 8 个，重建成本远低于逐帧追加坐标
 */
function handleUpdate(pos: TrackPlayerPosition) {
  planeGraphic.geometry = new Point({ longitude: pos.lng, latitude: pos.lat })

  const traveled = pos.progress * DEMO_TRACK_TOTAL_METERS
  const path: [number, number][] = []
  for (let i = 0; i < DEMO_TRACK.length; i++) {
    if (DEMO_TRACK_CUMULATIVE[i] > traveled)
      break
    path.push(DEMO_TRACK[i])
  }
  path.push([pos.lng, pos.lat])

  const geometry = new Polyline({ paths: [path], spatialReference: SpatialReference.WGS84 })
  if (!flownGraphic) {
    flownGraphic = new Graphic({
      geometry,
      symbol: new SimpleLineSymbol({ color: [34, 211, 238, 1], width: 4 }),
    })
    flownLayer.add(flownGraphic)
  }
  else {
    flownGraphic.geometry = geometry
  }
}

/** 播放前重置视觉状态，保证从起点重新开始 */
function resetVisuals() {
  planeGraphic.geometry = new Point({ longitude: DEMO_TRACK[0][0], latitude: DEMO_TRACK[0][1] })
  if (flownGraphic) {
    flownLayer.remove(flownGraphic)
    flownGraphic = null
  }
}

function play() {
  resetVisuals()
  start(DEMO_TRACK)
}

/** 停止：hook 的 stop 不重置进度与用时，这里一并归零 */
function handleStop() {
  stop()
  progress.value = 0
  elapsedSec.value = 0
  resetVisuals()
}

onMounted(() => {
  view.when(() => {
    const geometry = new Polyline({ paths: [DEMO_TRACK], spatialReference: SpatialReference.WGS84 })
    if (geometry.extent)
      view.goTo(geometry.extent.expand(1.4), { duration: 0 })
  })
})
</script>

<style lang="scss" scoped>
.track-panel {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 10;
  width: 300px;
  padding: 12px;
  background: rgb(255 255 255 / 94%);
  border-radius: 6px;
  box-shadow: 0 2px 10px rgb(0 0 0 / 18%);
}
</style>
