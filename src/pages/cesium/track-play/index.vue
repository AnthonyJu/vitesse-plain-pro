<template>
  <div class="relative h-full w-full">
    <CesiumMap class="h-full w-full" />

    <!-- 回放控制条 -->
    <div class="track-panel">
      <div class="mb-8px text-15px font-bold">
        轨迹回放（Cesium 3D）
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
import type { Entity, Viewer } from 'cesium'
import type { TrackPlayerPosition } from '@/hooks/use-track-player'
import {
  Cartesian3,
  Math as CesiumMath,
  Color,
  ConstantPositionProperty,
  ConstantProperty,
  PolylineDashMaterialProperty,
  VerticalOrigin,
} from 'cesium'
import FlyDot from '@/assets/cesium/fly-dot-active.svg'
import { DEMO_TRACK, DEMO_TRACK_ALTITUDE, DEMO_TRACK_CUMULATIVE, DEMO_TRACK_TOTAL_METERS } from '@/constants/demo-track'
import { useTrackPlayer } from '@/hooks/use-track-player'

const { onViewerReady } = useCesium('cesiumId')

// 速度档位与 ArcGIS 版保持一致，便于对比两套底座的回放效果
const speedOptions = [
  { label: '1x', value: 25 },
  { label: '2x', value: 50 },
  { label: '4x', value: 100 },
  { label: '8x', value: 200 },
]
const speed = ref(200)

let viewer: Viewer | undefined
let flownEntity: Entity | undefined
let planeEntity: Entity | undefined

// 起点坐标复用，重置时不需要重新换算
const startPosition = Cartesian3.fromDegrees(DEMO_TRACK[0][0], DEMO_TRACK[0][1], DEMO_TRACK_ALTITUDE)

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

/** 按已行进里程拼出「已过航点 + 当前插值点」，保证轨迹连续且点数量可控 */
function buildFlownPositions(traveled: number, lng: number, lat: number) {
  const positions: Cartesian3[] = []
  for (let i = 0; i < DEMO_TRACK.length; i++) {
    if (DEMO_TRACK_CUMULATIVE[i] > traveled)
      break
    positions.push(Cartesian3.fromDegrees(DEMO_TRACK[i][0], DEMO_TRACK[i][1], DEMO_TRACK_ALTITUDE))
  }
  positions.push(Cartesian3.fromDegrees(lng, lat, DEMO_TRACK_ALTITUDE))
  return positions
}

/** 每帧只改 entity 的 position / rotation / positions 属性，不增删实体 */
function handleUpdate(pos: TrackPlayerPosition) {
  if (!planeEntity?.position || !planeEntity.billboard || !flownEntity?.polyline)
    return

  planeEntity.position = new ConstantPositionProperty(
    Cartesian3.fromDegrees(pos.lng, pos.lat, DEMO_TRACK_ALTITUDE),
  )

  // billboard.rotation 逆时针为正，而 heading 是正北起顺时针，故取负值
  planeEntity.billboard.rotation = new ConstantProperty(CesiumMath.toRadians(-pos.heading))

  const traveled = pos.progress * DEMO_TRACK_TOTAL_METERS
  flownEntity.polyline.positions = new ConstantProperty(buildFlownPositions(traveled, pos.lng, pos.lat))
}

/** 播放前把飞行器与已飞轨迹复位到起点 */
function resetVisuals() {
  if (planeEntity?.position && planeEntity.billboard) {
    planeEntity.position = new ConstantPositionProperty(startPosition)
    planeEntity.billboard.rotation = new ConstantProperty(0)
  }
  if (flownEntity?.polyline)
    flownEntity.polyline.positions = new ConstantProperty([startPosition, startPosition])
}

function play() {
  if (!viewer)
    return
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

onViewerReady((v) => {
  viewer = v

  // 完整航线：灰色虚线，与已飞的青色实线区分
  v.entities.add({
    polyline: {
      positions: DEMO_TRACK.map(([lng, lat]) => Cartesian3.fromDegrees(lng, lat, DEMO_TRACK_ALTITUDE)),
      width: 3,
      material: new PolylineDashMaterialProperty({ color: Color.GRAY.withAlpha(0.9) }),
    },
  })

  // 已飞轨迹：初始零长度，回放中持续替换 positions
  flownEntity = v.entities.add({
    polyline: {
      positions: [startPosition, startPosition],
      width: 6,
      material: Color.CYAN,
    },
  })

  // 飞行器图标：rotation 随 heading 更新
  planeEntity = v.entities.add({
    position: startPosition,
    billboard: {
      image: FlyDot,
      scale: 1.1,
      verticalOrigin: VerticalOrigin.CENTER,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  })

  // 默认全局视角看不到演示航线，初始飞到航线上方
  const centerLng = DEMO_TRACK.reduce((sum, p) => sum + p[0], 0) / DEMO_TRACK.length
  const centerLat = DEMO_TRACK.reduce((sum, p) => sum + p[1], 0) / DEMO_TRACK.length
  v.camera.flyTo({
    destination: Cartesian3.fromDegrees(centerLng, centerLat, 12000),
    orientation: {
      heading: 0,
      pitch: CesiumMath.toRadians(-60),
      roll: 0,
    },
    duration: 1.5,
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
