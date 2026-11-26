<template>
  <div class="relative full">
    <div id="layer-tree-map" full />

    <!-- 左侧图层树面板 -->
    <div class="absolute left-10px top-10px z-10 w-300px rounded-4px bg-black/70 p-12px text-13px text-white">
      <div class="mb-8px font-bold">
        图层树控制（懒加载 + 缓存复用）
      </div>
      <el-scrollbar max-height="420px">
        <ArcgisLayerTree ref="treeRef" :layers="layerTree" :map="map" @layer-error="onLayerError" />
      </el-scrollbar>
      <div class="mt-8px text-11px text-#aaa">
        勾选才创建图层入 map；取消勾选仅隐藏不销毁（再勾选秒开）；勾选超过 5 层提示性能警告；「错误服务」演示失败自动取消勾选
      </div>
      <el-button v-if="failedId" class="mt-6px" size="small" type="warning" @click="retryFailed">
        重试「{{ failedLabel }}」
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { LayerTreeItem } from '@/components/arcgis-layer-tree/index.vue'
import Point from '@arcgis/core/geometry/Point'
import Graphic from '@arcgis/core/Graphic'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol'

const { map } = useArcgis('layer-tree-map')

const treeRef = ref<{ setChecked: (id: string, checked: boolean) => void }>()

// 最近加载失败的图层，供「重试」演示
const failedId = ref('')
const failedLabel = ref('')

// 本地 mock 图形层内容（graphics 类型叶子）
function buildLocalPoints(layer: __esri.GraphicsLayer) {
  Array.from({ length: 20 }).forEach(() => {
    layer.add(new Graphic({
      geometry: new Point({
        x: 120.1 + Math.random() * 0.6,
        y: 35.8 + Math.random() * 0.5,
        spatialReference: { wkid: 4326 },
      }),
      symbol: new SimpleMarkerSymbol({
        color: [226, 119, 40],
        size: 10,
        outline: { color: [255, 255, 255], width: 2 },
      }),
    }))
  })
}

// 图层树配置：分组 + 各类型叶子；「错误服务」url 故意不可达，演示失败自动回退
// 注：World_Cities 服务端是 FeatureServer，GeoJSONLayer 可直接消费（esriJS 自动走 GeoJSON 接口）
const layerTree: LayerTreeItem[] = [
  {
    id: 'group-online',
    label: '在线服务',
    children: [
      {
        id: 'world-cities',
        label: '世界城市（FeatureServer）',
        type: 'geojson',
        url: 'https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/World_Cities/FeatureServer/0',
      },
      {
        id: 'usgs-quakes',
        label: '近 24h 地震（GeoJSON）',
        type: 'geojson',
        url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson',
      },
    ],
  },
  {
    id: 'group-local',
    label: '本地数据',
    children: [
      {
        id: 'local-points',
        label: '本地随机点（Graphics）',
        type: 'graphics',
        build: buildLocalPoints,
      },
      {
        id: 'broken-service',
        label: '错误服务（演示失败）',
        type: 'geojson',
        url: 'https://this.domain.not.exist.broken/invalid.geojson',
      },
    ],
  },
]

// 失败回退：组件已自动取消勾选并 ElMessage 提示，这里记录状态供「重试」按钮
function onLayerError(id: string, label: string) {
  failedId.value = id
  failedLabel.value = label
}

// 重试：先从 map 移除坏层并销毁，再重新勾选触发组件内重新创建（懒加载）
function retryFailed() {
  const id = failedId.value
  const bad = map?.findLayerById(id)
  if (bad) {
    map!.remove(bad)
    bad.destroy()
  }
  failedId.value = ''
  failedLabel.value = ''
  treeRef.value?.setChecked(id, true)
}
</script>
