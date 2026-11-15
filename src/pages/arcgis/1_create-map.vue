<template>
  <div id="map" full bg="light dark:dark" />
</template>

<script setup lang='ts'>
import Point from '@arcgis/core/geometry/Point'
import Graphic from '@arcgis/core/Graphic'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol'
import { ElMessage } from 'element-plus'

const arcgis = useArcgis('map')

onMounted(() => {
  const point = new Point({
    x: 120.38,
    y: 36.06,
    spatialReference: { wkid: 4326 },
  })
  arcgis.view?.graphics.add(new Graphic({
    geometry: point,
    symbol: new SimpleMarkerSymbol({
      color: [226, 119, 40],
      outline: {
        color: [255, 255, 255],
        width: 2,
      },
    }),
  }))

  // 点击地图做 hitTest，演示图形命中检测
  arcgis.view!.on('click', (e) => {
    arcgis.view?.hitTest(e).then((res) => {
      ElMessage.info(`命中 ${res.results.length} 个图形`)
    })
  })
})
</script>

<style lang='scss' scoped>
::v-deep(.el-scrollbar__view) {
  width: 100%;
  height: 100%;
}
</style>
