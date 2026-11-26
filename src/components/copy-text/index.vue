<template>
  <span class="copy-text max-w-full inline-flex items-center gap-4px overflow-hidden">
    <!-- title 原生提示兜底长文本被截断的场景 -->
    <span
      class="min-w-0 truncate"
      :title="trimmedText || undefined"
      :style="maxWidth ? { maxWidth: `${maxWidth}px` } : undefined"
    >{{ trimmedText || '--' }}</span>
    <!-- 有值才给复制入口；用 span+tabindex 保证键盘可访问 -->
    <el-tooltip v-if="trimmedText" content="复制" placement="top">
      <span
        class="i-carbon-copy shrink-0 cursor-pointer text-$el-color-primary hover:opacity-75"
        role="button"
        tabindex="0"
        aria-label="复制"
        @click.stop="handleCopy"
        @keydown.enter.prevent="handleCopy"
      />
    </el-tooltip>
  </span>
</template>

<script setup lang="ts">
const props = defineProps<{
  /** 待展示/复制的文本 */
  text?: string | null
  /** 文本区域最大宽度 px，超出截断显示省略号 */
  maxWidth?: number
}>()

const { copy } = useClipboard({ legacy: true })

// 展示区与复制按钮共用同一份判空结果：纯空白也算空值，避免出现图标却复制不出内容
const trimmedText = computed(() => props.text?.trim() ?? '')

// legacy 模式兜底非安全上下文（http 环境）下 navigator.clipboard 缺失
async function handleCopy() {
  if (!trimmedText.value)
    return
  await copy(trimmedText.value)
  ElMessage.success('复制成功')
}
</script>
