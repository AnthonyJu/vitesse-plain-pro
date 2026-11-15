<template>
  <!-- 距离标签 Entity 直接挂在 Cesium Viewer 上，无模板内容 -->
  <div class="hidden" />
</template>

<script setup lang="ts">
import * as Cesium from 'cesium'

const { positions } = defineProps<{
  positions: [Cesium.Cartesian3, Cesium.Cartesian3]
}>()

const { viewer } = useCesium()

// 计算航线中心点
const center = computed(() => Cesium.Cartesian3.midpoint(positions[0], positions[1], new Cesium.Cartesian3()))
// 计算航程
const distance = computed(() => `${Cesium.Cartesian3.distance(positions[0], positions[1]).toFixed(2)} m`)

let entity: Cesium.Entity | undefined

// viewer 就绪后创建标签实体
watch(viewer, (v) => {
  if (!v) return
  entity = v.entities.add({
    position: center.value,
    label: {
      text: distance.value,
      font: '16px',
      fillColor: Cesium.Color.WHITE,
      showBackground: true,
      backgroundColor: Cesium.Color.BLACK,
      distanceDisplayCondition: new Cesium.DistanceDisplayCondition(10, 10000),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  })
}, { immediate: true })

// 航线变化时同步标签位置与文本
watchEffect(() => {
  if (!entity) return
  entity.position = new Cesium.ConstantPositionProperty(center.value)
  entity.label!.text = new Cesium.ConstantProperty(distance.value)
})

onBeforeUnmount(() => {
  const v = viewer.value
  if (entity && v && !v.isDestroyed()) v.entities.remove(entity)
})
</script>
