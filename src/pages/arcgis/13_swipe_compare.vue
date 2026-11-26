<template>
  <div class="relative full">
    <div id="swipe-map" full />

    <!-- Swipe 不渲染 DOM（部件挂 view.ui），组件实例放模板任意位置即可 -->
    <ArcgisSwipe
      :view="view"
      :leading-layers="leadingLayers"
      :trailing-layers="trailingLayers"
      :position="50"
      @position-change="p => position = p"
    />

    <!-- 控制面板：左右各选一个卫星影像年份，拖动分隔线对比 -->
    <div class="absolute left-10px top-10px z-10 w-320px rounded-4px bg-black/70 p-12px text-13px text-white">
      <div class="mb-8px font-bold">
        卷帘对比（Swipe Widget）
      </div>
      <div class="mb-8px flex items-center gap-6px">
        <span class="w-36px text-right">左侧</span>
        <el-select v-model="leftId" class="flex-1" placeholder="选图层">
          <el-option v-for="l in rasterOptions" :key="l.id" :label="l.label" :value="l.id" />
        </el-select>
      </div>
      <div class="mb-8px flex items-center gap-6px">
        <span class="w-36px text-right">右侧</span>
        <el-select v-model="rightId" class="flex-1" placeholder="选图层">
          <el-option v-for="l in rasterOptions" :key="l.id" :label="l.label" :value="l.id" />
        </el-select>
      </div>
      <div>分隔线位置：{{ position }}%</div>
      <div class="mt-6px text-11px text-#aaa">
        图层 id 加 L-/R- 前缀防左右冲突；切换组合时组件内部 destroy 旧 Swipe 再重建；
        同一年份不能同时选在两侧
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import WebTileLayer from '@arcgis/core/layers/WebTileLayer'
import ArcgisSwipe from '@/components/arcgis-swipe/index.vue'

const { view } = useArcgis('swipe-map')

// EOX 公开 Sentinel-2 无云卫星瓦片（无需 key），不同年份天然适合卷帘对比
const RASTER_BASE = 'https://tiles.maps.eox.at/wmts/1.0.0/{layer}/default/g/{level}/{row}/{col}.jpg'

// 候选影像：id 是短名，创建图层时再加 L-/R- 前缀
const rasterOptions = [
  { id: 's2cloudless-2018_3857', label: '卫星影像 2018' },
  { id: 's2cloudless-2019_3857', label: '卫星影像 2019' },
  { id: 's2cloudless-2020_3857', label: '卫星影像 2020' },
]

// 左右选中项（存短 id）
const leftId = ref('')
const rightId = ref('')

// 卷帘位置（从组件 positionChange 事件回读）
const position = ref(50)

// 按 L-/R- 前缀创建图层：同一短 id 允许同时出现在左右两侧而互不冲突
function createSideLayer(shortId: string, side: 'L' | 'R') {
  return new WebTileLayer({
    id: `${side}-${shortId}`,
    title: `${side === 'L' ? '左' : '右'}-${shortId}`,
    urlTemplate: RASTER_BASE.replace('{layer}', shortId),
  })
}

// 左右图层列表变化 → 销毁旧图层并重建（组件内部重建 Swipe）
// shallowRef：ArcGIS 对象不能深度响应化（UnwrapRef 会破坏其类型与性能）
const leadingLayers = shallowRef<__esri.Layer[]>([])
const trailingLayers = shallowRef<__esri.Layer[]>([])

// 已挂到 map 的图层池，切换时清理，避免 map 上残留废弃图层
const layerPool: __esri.Layer[] = []

function clearPool() {
  layerPool.forEach((l) => {
    view?.map?.remove(l)
    l.destroy()
  })
  layerPool.length = 0
}

// 选中变化时：清理旧图层 → 按前缀新建 → 更新 leading/trailing 触发组件重建 Swipe
watch([leftId, rightId], ([l, r]) => {
  if (!view?.map) return
  clearPool()

  if (l) {
    const layer = createSideLayer(l, 'L')
    layerPool.push(layer)
    view.map.add(layer)
    leadingLayers.value = [layer]
  }
  else {
    leadingLayers.value = []
  }

  if (r) {
    const layer = createSideLayer(r, 'R')
    layerPool.push(layer)
    view.map.add(layer)
    trailingLayers.value = [layer]
  }
  else {
    trailingLayers.value = []
  }
})

onBeforeUnmount(clearPool)
</script>
