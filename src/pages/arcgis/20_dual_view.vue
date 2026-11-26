<template>
  <div class="relative full">
    <!-- 两个容器都常驻 DOM：非激活视图 container 置 null 由 ArcGIS 暂停渲染 -->
    <div id="dual-view-3d" class="full" :class="{ 'pointer-events-none! absolute! opacity-0': currentMode !== '3d' }" />
    <div id="dual-view-2d" class="full" :class="{ 'pointer-events-none! absolute! opacity-0': currentMode !== '2d' }" />

    <!-- 切换按钮 -->
    <div class="absolute right-10px top-10px z-10 flex overflow-hidden rounded-4px">
      <button
        v-for="m in ['2d', '3d']"
        :key="m"
        class="cursor-pointer border-none bg-black/70 px-16px py-8px text-13px text-white"
        :class="{ 'bg-#1677ff!': currentMode === m }"
        @click="dual.switchMode(m as DualViewMode)"
      >
        {{ m.toUpperCase() }}
      </button>
    </div>

    <!-- 说明 -->
    <div class="absolute left-10px top-10px z-10 rounded-4px bg-black/70 p-12px text-12px text-white">
      <div class="mb-6px font-bold">
        2D/3D 双视图共享同一 Map（图层自动同步）
      </div>
      <div>当前模式：{{ currentMode.toUpperCase() }}</div>
      <div>点击地图添加的点：切换模式后仍然存在（图层共享）</div>
      <div class="mt-6px text-#aaa">
        arcView 是 Proxy 代理，业务代码统一拿它，切模式无需重新绑定
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { DualViewMode } from '@/hooks/arcgis/dual-view'
import Point from '@arcgis/core/geometry/Point'
import Graphic from '@arcgis/core/Graphic'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol'
import { useArcgisDualView } from '@/hooks/arcgis/dual-view'

const dual = useArcgisDualView({
  container2d: 'dual-view-2d',
  container3d: 'dual-view-3d',
  center: [120.38, 36.06],
  zoom: 13,
  tilt: 60,
})

const { arcView, map } = dual
// mode 是 shallowRef，模板里解构会丢响应性，单独取值
const currentMode = computed(() => dual.mode.value)

// 点击地图打点：graphics 层挂在 map 上，2D/3D 切换后依然可见
;(arcView as any).on('click', (e: any) => {
  ;(map as any).graphics.add(new Graphic({
    geometry: new Point({ x: e.mapPoint.longitude, y: e.mapPoint.latitude, spatialReference: { wkid: 4326 } }),
    symbol: new SimpleMarkerSymbol({
      color: [226, 119, 40],
      size: 10,
      outline: { color: [255, 255, 255], width: 2 },
    }),
  }))
})

onUnmounted(() => {
  dual.destroy()
})
</script>

<style lang='scss' scoped>
::v-deep(.el-scrollbar__view) {
  width: 100%;
  height: 100%;
}
</style>
