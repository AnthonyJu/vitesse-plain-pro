<template>
  <!-- 起飞点 Entity 直接挂在 Cesium Viewer 上，无模板内容 -->
  <div class="hidden" />
</template>

<script setup lang="ts">
import * as Cesium from 'cesium'
import TakeOffActive from '@/assets/cesium/take-off-active.svg'
import TakeOffPointImg from '@/assets/cesium/take-off.svg'

const { position } = defineProps<{
  position?: Cesium.Cartesian3
}>()

const { viewer } = useCesium()
const image = ref(TakeOffPointImg)

let entity: Cesium.Entity | undefined
let hoverHandler: Cesium.ScreenSpaceEventHandler | undefined

// viewer 与 position 就绪后创建起飞点实体
watchEffect(() => {
  const v = viewer.value
  if (!v || !position || entity) return
  entity = v.entities.add({
    name: 'take-off-point',
    position,
    billboard: {
      image: image.value,
      heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  })

  // 悬停切换图标
  hoverHandler = new Cesium.ScreenSpaceEventHandler(v.scene.canvas)
  hoverHandler.setInputAction((movement: Cesium.ScreenSpaceEventHandler.MotionEvent) => {
    const picked = v.scene.pick(movement.endPosition)
    image.value = picked && picked.id === entity ? TakeOffActive : TakeOffPointImg
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE)
})

// position 变化时同步实体位置
watchEffect(() => {
  if (entity && position) entity.position = new Cesium.ConstantPositionProperty(position)
})

// 图标状态变化时同步 billboard
watchEffect(() => {
  if (entity) entity.billboard!.image = new Cesium.ConstantProperty(image.value)
})

onBeforeUnmount(() => {
  hoverHandler?.destroy()
  const v = viewer.value
  if (entity && v && !v.isDestroyed()) v.entities.remove(entity)
})
</script>
