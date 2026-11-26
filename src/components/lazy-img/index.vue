<template>
  <!-- 根节点继承外部 class，loading 态由 v-loading 指令盖在图片容器上 -->
  <div v-loading="loading" class="lazy-img full overflow-hidden" :class="attrs.class" :style="attrs.style">
    <img
      v-show="!failed"
      :src="src"
      alt="lazy-img"
      class="full object-cover"
      v-bind="imgAttrs"
      :class="imgClass"
      @load="loading = false"
      @error="handleError"
    >
    <!-- 加载失败时兜底占位，img 本体隐藏避免裂图图标 -->
    <div v-if="failed" class="full flex-center bg-$el-fill-color-light text-12px text-$el-text-color-secondary">
      <span class="i-carbon-image-break mr-4px text-16px" />
      加载失败
    </div>
  </div>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false })

const props = defineProps<{
  /** 图片地址 */
  src: string
  /** 透传给 img 的额外 class */
  imgClass?: string
}>()

const attrs = useAttrs()

// 父级传入的 class/style 是容器布局意图（尺寸、圆角等），必须落在根节点；
// 其余属性（alt、loading 等）才是 img 自己的，不能一起透传给根节点
const imgAttrs = computed(() => {
  const rest: Record<string, unknown> = { ...attrs }
  delete rest.class
  delete rest.style
  return rest
})

const loading = ref(true)
const failed = ref(false)

// src 变化时重置状态，重新进入加载态
watch(() => props.src, () => {
  loading.value = true
  failed.value = false
})

function handleError() {
  loading.value = false
  failed.value = true
}
</script>
