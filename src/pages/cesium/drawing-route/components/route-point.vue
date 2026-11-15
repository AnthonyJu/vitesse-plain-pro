<template>
  <!-- 航点与垂线以 Entity 形式挂在 Cesium Viewer 上 -->
  <DistanceLabel v-if="positions" :positions="positions" />
</template>

<script setup lang="ts">
import * as Cesium from 'cesium'
import FlyDotActive from '@/assets/cesium/fly-dot-active.svg'
import FlyDot from '@/assets/cesium/fly-dot.svg'
import DistanceLabel from './distance-label.vue'

const { position } = defineProps<{
  position: Cesium.Cartesian3
}>()

const { viewer } = useCesium()
const image = ref(FlyDot)
const dashMaterial = new Cesium.PolylineDashMaterialProperty({ color: Cesium.Color.WHITE })

const positions = ref<[Cesium.Cartesian3, Cesium.Cartesian3]>()

let pointEntity: Cesium.Entity | undefined
let dropLineEntity: Cesium.Entity | undefined
let hoverHandler: Cesium.ScreenSpaceEventHandler | undefined

// viewer 就绪后创建航点与垂线实体，并注册悬停切换图标
watch(viewer, (v) => {
  if (!v) return
  pointEntity = v.entities.add({
    name: 'route-point',
    position,
    billboard: {
      image: image.value,
      heightReference: Cesium.HeightReference.NONE,
      pixelOffset: new Cesium.Cartesian2(0, -19),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  })
  dropLineEntity = v.entities.add({
    polyline: {
      positions: positions.value,
      width: 3,
      material: dashMaterial,
      show: false,
    },
  })

  hoverHandler = new Cesium.ScreenSpaceEventHandler(v.scene.canvas)
  hoverHandler.setInputAction((movement: Cesium.ScreenSpaceEventHandler.MotionEvent) => {
    const picked = v.scene.pick(movement.endPosition)
    image.value = picked && picked.id === pointEntity ? FlyDotActive : FlyDot
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE)
}, { immediate: true })

// 计算航点到地表的垂线
watchEffect(() => {
  const v = viewer.value
  if (!v) return
  // 获取地表法向量（单位向量，朝天），反向得到朝地面的方向并构建射线
  const normal = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(position)
  const downDirection = Cesium.Cartesian3.negate(normal, new Cesium.Cartesian3())
  const ray = new Cesium.Ray(position, downDirection)
  // 获取射线与地表的交点
  const intersection = v.scene.globe.pick(ray, v.scene) as Cesium.Cartesian3
  positions.value = [position, intersection]
})

// position / 图标状态变化时同步实体
watchEffect(() => {
  if (pointEntity) {
    pointEntity.position = new Cesium.ConstantPositionProperty(position)
    pointEntity.billboard!.image = new Cesium.ConstantProperty(image.value)
  }
  if (dropLineEntity && positions.value) {
    dropLineEntity.polyline!.positions = new Cesium.ConstantProperty(positions.value)
  }
})

onBeforeUnmount(() => {
  hoverHandler?.destroy()
  const v = viewer.value
  if (v && !v.isDestroyed()) {
    pointEntity && v.entities.remove(pointEntity)
    dropLineEntity && v.entities.remove(dropLineEntity)
  }
})
</script>
