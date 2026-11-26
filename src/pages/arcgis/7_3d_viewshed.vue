<template>
  <div id="viewshed-map" full bg="light dark:dark" />
</template>

<script setup lang='ts'>
import Viewshed from '@arcgis/core/analysis/Viewshed'
import ViewshedAnalysis from '@arcgis/core/analysis/ViewshedAnalysis'
import ViewshedLayer from '@arcgis/core/layers/ViewshedLayer'

const { view, map } = useArcgis3D('viewshed-map')

const viewshedLayer = new ViewshedLayer({
  title: 'viewshedLayer',
  source: new ViewshedAnalysis(),
})
map.add(viewshedLayer)

onMounted(() => {
  // whenLayerView 依赖 view.map 已挂载（useArcgis3D 在其自身 onMounted 里赋值）；
  // 在 setup 顶层直接调用会与赋值竞争，标签页刷新路径下会抛 no-layerview-for-layer
  view.whenLayerView(viewshedLayer).then((layerView) => {
    layerView.interactive = true

    view.on('click', (e) => {
      const observer = e.mapPoint
      observer.z += 45

      const viewshed = new Viewshed({
        observer,
        farDistance: 1500,
        heading: 0,
        tilt: 90,
        horizontalFieldOfView: 360,
        verticalFieldOfView: 180,
      })

      viewshedLayer.source.viewsheds.add(viewshed)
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
