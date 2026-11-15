<template>
  <CesiumMap />
</template>

<script setup lang="ts">
import { useCesium } from '@/composables/use-cesium'

// 基础地图：CesiumMap 内部已初始化 Viewer，需要扩展时在此取 viewer
const { onViewerReady } = useCesium('cesiumId')

onViewerReady(() => {
  // viewer 就绪，可在此挂自定义逻辑
})
</script>
