<template>
  <div class="relative full">
    <div id="tdt-zoom-map" full />

    <!-- 状态面板 -->
    <div class="absolute left-10px top-10px z-10 rounded-4px bg-black/70 p-12px text-12px text-white">
      <div class="mb-6px font-bold">
        天地图超 18 级缩放（底图锁 18 级，视图扩到 24 级）
      </div>
      <div>当前 zoom：{{ currentZoom }}</div>
      <div>底图 tileInfo 上限：18 级（19+ 级放大显示，不再请求瓦片）</div>
      <div>视图最大 zoom：24 级</div>
      <div class="mt-6px text-#aaa">
        放大到 19 级以上，Network 面板里 tianditu 请求会停止，画面由 18 级瓦片放大
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { watch } from '@arcgis/core/core/reactiveUtils'
import { createTdtLayer, extendViewLods } from '@/hooks/arcgis/tdt-zoom'

const currentZoom = ref(0)

// 天地图影像 + 标注双图层；tileInfo 锁 0-18 级
const imgLayer = createTdtLayer(
  'https://t{s}.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={x}&TILECOL={y}&tk=c9e1d3593f3cc3065d6546f425957ec3',
  { id: 'tdt-img' },
)
const ciaLayer = createTdtLayer(
  'https://t{s}.tianditu.gov.cn/cia_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cia&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={x}&TILECOL={y}&tk=c9e1d3593f3cc3065d6546f425957ec3',
  { id: 'tdt-cia' },
)

const { map, view } = useArcgis('tdt-zoom-map')

onMounted(() => {
  map.basemap.baseLayers.addMany([imgLayer, ciaLayer])

  // 视图 LOD 扩到 24 级：19 级以上靠放大 18 级瓦片，缩放手感平滑且不再请求瓦片
  view.when(() => {
    extendViewLods(view as any, 24, 18)
  })

  // 展示当前 zoom
  watch(() => (view as any).zoom, (z: number) => {
    currentZoom.value = Math.round(z * 10) / 10
  }, { initial: true })
})
</script>

<style lang='scss' scoped>
::v-deep(.el-scrollbar__view) {
  width: 100%;
  height: 100%;
}
</style>
