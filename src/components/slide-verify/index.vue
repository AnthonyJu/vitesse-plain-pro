<template>
  <el-dialog
    v-model="visible"
    title="安全验证"
    width="340px"
    align-center
    class="slide-verify-wrap-dialog"
    :close-on-click-modal="false"
    @closed="handleClosed"
  >
    <div relative flex-center>
      <SlideVerify
        ref="verifyRef"
        :l="42"
        :r="10"
        :w="300"
        :h="160"
        :imgs="slideImgs"
        slider-text="向右拖动滑块填充拼图"
        @again="handleAgain"
        @fail="ElMessage.error('验证未通过，请重试')"
        @success="handleSuccess"
      />
      <!-- 成功提示条盖在画布下沿，视觉上紧跟滑块落位 -->
      <div
        v-show="isSuccess"
        class="absolute bottom-58px h-40px w-full flex-center bg-$el-color-success text-#fff"
      >
        <span class="i-carbon-checkmark mr-4px text-16px" />
        验证成功
      </div>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import type { SlideVerifyInstance } from 'vue3-slide-verify'
import { ElMessage } from 'element-plus'
import SlideVerify from 'vue3-slide-verify'
import 'vue3-slide-verify/dist/style.css'

const props = withDefaults(defineProps<{
  /** 背景图列表（本地引入的图片地址），不传时库会用远程图源，离线环境必传 */
  imgs?: string[]
}>(), {
  imgs: () => [],
})

const emit = defineEmits<{
  /** 验证通过后触发（延迟至弹窗关闭时，避免父级跳流程时弹窗还没关） */
  (e: 'success'): void
}>()
const visible = defineModel<boolean>({ default: false })
const verifyRef = useTemplateRef<SlideVerifyInstance>('verifyRef')

// 库的 imgs prop 是可选数组，这里给空数组兜底，避免传 undefined 触发库内随机取图异常
const slideImgs = computed(() => (props.imgs.length ? props.imgs : undefined))

// 检测到自动化操作（again）时提示并重置拼图
function handleAgain() {
  ElMessage.error('检测到非人为操作，请重试')
  verifyRef.value?.refresh()
}

// 验证成功后不能立即 emit：父级常在 success 里关弹窗/跳流程，
// 立即触发会撞上 dialog 关闭动画，延迟留出视觉确认时间再走后续流程
const isSuccess = ref(false)
function handleSuccess() {
  isSuccess.value = true
  setTimeout(() => {
    visible.value = false
  }, 300)
}

// 弹窗完全关闭后：emit success（若有）并重置验证组件状态，下次打开是全新拼图
function handleClosed() {
  if (isSuccess.value) {
    emit('success')
    isSuccess.value = false
  }
  verifyRef.value?.refresh()
}
</script>

<style lang="scss">
/* dialog 内容需要收紧内边距让画布贴边，作用在弹窗全局节点上，不能 scoped */
.slide-verify-wrap-dialog {
  .el-dialog__header {
    padding-bottom: 0;
  }

  .el-dialog__body {
    padding: 12px;
  }

  .slide-verify-slider-mask-item {
    top: -1px;
  }
}
</style>
