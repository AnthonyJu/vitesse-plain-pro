<script setup lang="ts">
// 卷帘对比组件：管理 Swipe 的创建/销毁/重建；分隔线拖动由 Swipe 自带交互完成
import { watch as esriWatch } from '@arcgis/core/core/reactiveUtils'
import Swipe from '@arcgis/core/widgets/Swipe'

const props = defineProps<{
  view: __esri.MapView | null
  // 卷帘左侧（leading）图层集合
  leadingLayers: __esri.Layer[]
  // 卷帘右侧（trailing）图层集合
  trailingLayers: __esri.Layer[]
  // 初始分隔线位置（百分比 0-100）
  position?: number
}>()

const emit = defineEmits<{
  // 拖动分隔线时向外同步位置（百分比）
  positionChange: [position: number]
}>()

let swipe: Swipe | null = null
// esriWatch 返回的 handle，只依赖 remove 方法
let positionWatch: { remove: () => void } | null = null

// 重建 Swipe：图层组合变化时必须先 destroy 旧实例再 new（原实现踩坑点，
// 直接改 leadingLayers/trailingLayers collection 在多场景下不稳定）
function rebuild() {
  if (!props.view) return

  // 清理旧实例与其上的 watch
  positionWatch?.remove()
  positionWatch = null
  swipe?.destroy()
  swipe = null

  // 两侧都为空时不挂 Swipe，避免出现空白卷帘
  if (!props.leadingLayers.length && !props.trailingLayers.length) return

  swipe = new Swipe({
    view: props.view,
    leadingLayers: props.leadingLayers,
    trailingLayers: props.trailingLayers,
    position: props.position ?? 50,
  })
  props.view.ui.add(swipe)

  // viewModel.position 是分隔线实时位置（百分比），拖动时向外抛出
  positionWatch = esriWatch(() => swipe!.viewModel.position, (p: number) => {
    emit('positionChange', Math.round(p))
  })
}

// 图层组合或视图变化时重建；position 仅作为初始值，拖动后的位置由 Swipe 自己维护。
// 不能 deep：ArcGIS Layer 是 Accessor 实例，深遍历其 getter/setter 会无限递归（爆栈），
// 而且页面每次都是整体替换数组，浅监听引用变化已足够。
watch(
  () => [props.view, props.leadingLayers, props.trailingLayers] as const,
  () => rebuild(),
  { immediate: true },
)

onBeforeUnmount(() => {
  positionWatch?.remove()
  positionWatch = null
  swipe?.destroy()
  swipe = null
})
</script>

<template>
  <!-- Swipe 是挂到 view.ui 的部件，组件本身不渲染 DOM -->
  <span v-show="false" />
</template>
