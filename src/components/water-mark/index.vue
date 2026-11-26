<template>
  <!-- 全屏水印：fixed 铺满视口且 pointer-events-none，纯展示不挡页面操作 -->
  <!-- el-watermark 根节点自带内联 position:relative，须用 important 的 fixed 覆盖才能全屏 -->
  <el-watermark
    class="pointer-events-none inset-0 z-9999 fixed!"
    :content="watermarkContent"
    :font="{ color: 'rgba(128, 128, 128, 0.3)', fontSize }"
    :gap="[gap, gap]"
    :rotate="rotate"
  />
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  /** 水印文本，不传时取登录用户名 */
  content?: string
  /** 字号 px */
  fontSize?: number
  /** 水印间距 px */
  gap?: number
  /** 旋转角度 */
  rotate?: number
}>(), {
  fontSize: 16,
  gap: 160,
  rotate: -22,
})

const userStore = useUserStore()

// 文本优先级：显式传入 > 登录用户名 > 项目默认标识
const watermarkContent = computed(() => props.content || userStore.userInfo?.username || 'vitesse-pro')
</script>
