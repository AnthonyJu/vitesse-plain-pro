<template>
  <div class="relative full">
    <div id="region-map" full />

    <!-- 控制面板 -->
    <div class="absolute left-10px top-10px z-10 w-320px rounded-4px bg-black/70 p-12px text-13px text-white">
      <div class="mb-8px font-bold">
        2D 区域高亮（底图压暗 + 区域提亮）
      </div>
      <div class="flex gap-8px">
        <el-button size="small" type="primary" @click="doHighlight">
          高亮区域
        </el-button>
        <el-button size="small" @click="doClear">
          清除高亮
        </el-button>
      </div>
      <div class="mt-8px text-11px text-#aaa">
        原理：高亮组 = 底图副本 + 白色区域层(destination-in)，组 effect 提亮；主底图叠加 blur+grayscale 压暗。
        点击地图试试：hitTest 已排除遮罩层，点区域外不会误命中透明遮罩
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRegionHighlight } from '@/hooks/arcgis/region-highlight'
import { createTdtLayer } from '@/hooks/arcgis/tdt-zoom'

const { map, view } = useArcgis('region-map')

// 天地图影像 + 标注（WebTileLayer 才能被高亮组复制；项目内置 basemap 为矢量瓦片，无法复制）
const imgLayer = createTdtLayer(
  'https://t{s}.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={x}&TILECOL={y}&tk=c9e1d3593f3cc3065d6546f425957ec3',
  { id: 'tdt-img' },
)
const ciaLayer = createTdtLayer(
  'https://t{s}.tianditu.gov.cn/cia_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cia&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={x}&TILECOL={y}&tk=c9e1d3593f3cc3065d6546f425957ec3',
  { id: 'tdt-cia' },
)

// 硬编码的不规则多边形 rings（青岛附近，[lon, lat] 序列，首尾闭合）
const demoRings: number[][][] = [[
  [120.30, 36.02],
  [120.42, 36.00],
  [120.48, 36.06],
  [120.44, 36.14],
  [120.34, 36.16],
  [120.26, 36.10],
  [120.28, 36.04],
  [120.30, 36.02],
]]

const { highlight, clear, excludedLayers } = useRegionHighlight(map!, view!)

function doHighlight() {
  highlight(demoRings)
}

function doClear() {
  clear()
}

onMounted(() => {
  map!.basemap.baseLayers.addMany([imgLayer, ciaLayer])
  view!.when(() => {
    view!.goTo({ center: [120.37, 36.08], zoom: 11 }, { duration: 0 })
  })

  // 演示 hitTest 排除遮罩层：不排除时透明遮罩会拦截全部点击，业务图形永远点不到
  view!.on('click', (e) => {
    view!.hitTest(e, { exclude: excludedLayers as any }).then((res) => {
      // 底图瓦片在 basemap 中不参与命中，剩余即业务图形数量
      const graphics = res.results.filter(r => r.type === 'graphic')
      ElMessage.info(`命中 ${graphics.length} 个图形（遮罩层已排除）`)
    })
  })
})
</script>
