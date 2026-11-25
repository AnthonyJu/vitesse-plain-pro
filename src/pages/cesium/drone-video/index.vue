<template>
  <div class="relative h-full w-full">
    <!-- 暂时关闭地形，先保证投影渲染稳定不闪烁；贴高程另行处理 -->
    <CesiumMap :terrain="false" />

    <video
      ref="videoRef"
      style="display:none"
      crossorigin="anonymous"
      muted
      autoplay
      playsinline
    />

    <div
      v-if="status"
      class="absolute left-12px top-12px z-10 rounded-6px bg-black/60 px-12px py-6px text-12px text-white"
    >
      {{ status }}
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Viewer } from 'cesium'
import { Cartesian3, Math as CesiumMath } from 'cesium'
import Hls from 'hls.js'
import { useDroneProjection } from './composables/use-drone-projection'

const { onViewerReady } = useCesium()
const videoRef = ref<HTMLVideoElement>()
const status = ref('')

const droneConfig = {
  longitude: 120.074,
  latitude: 36.05,
  altitude: 500,
  heading: 0,
  pitch: -45,
  roll: 0,
  hfov: 60,
  vfov: 40,
} as const

let drone: ReturnType<typeof useDroneProjection> | null = null
let hls: Hls | null = null

const HLS_URL = 'http://video10.qtv.com.cn/aqdafzx2022/manifest.m3u8'

onViewerReady((viewer) => {
  flyToDrone(viewer)
  initVideo(viewer)
})

onUnmounted(() => {
  // 销毁 hls 实例，避免离开页面后仍持续拉流
  hls?.destroy()
  hls = null
  drone?.cleanup()
})

function flyToDrone(viewer: Viewer) {
  viewer.camera.setView({
    destination: Cartesian3.fromDegrees(
      droneConfig.longitude,
      droneConfig.latitude - 0.003,
      droneConfig.altitude + 1000,
    ),
    orientation: {
      heading: CesiumMath.toRadians(0),
      pitch: CesiumMath.toRadians(-35),
      roll: 0,
    },
  })
}

function initVideo(viewer: Viewer) {
  const video = videoRef.value!
  if (!video) {
    status.value = 'video 元素未就绪'
    return
  }

  function initProjection() {
    if (drone)
      drone.cleanup()
    drone = useDroneProjection({ viewer, videoElement: video!, config: droneConfig })
    drone.init()
    status.value = '已启动'
  }

  if (Hls.isSupported()) {
    hls = new Hls({ enableWorker: false })
    hls.loadSource(HLS_URL)
    hls.attachMedia(video)
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      status.value = '视频流就绪'
    })
    hls.on(Hls.Events.ERROR, (_e, d) => {
      if (d.fatal)
        status.value = `HLS 错误: ${d.type}`
    })
    video.addEventListener('canplay', initProjection, { once: true })
    video.play().catch(() => {
      status.value = '自动播放被阻止'
    })
  }
  else if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = HLS_URL
    video.addEventListener('canplay', initProjection, { once: true })
    video.play().catch(() => {})
  }
  else {
    status.value = '浏览器不支持 HLS'
  }
}
</script>
