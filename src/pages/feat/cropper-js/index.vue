<template>
  <div layout-default>
    <NoticeBar
      text="🎉图片剪裁组件cropperjs（v2 Web Component），地址：https://github.com/fengyuanchen/cropperjs，点击前往"
      link="https://github.com/fengyuanchen/cropperjs"
    />
    <el-card class="mt-15px" shadow="hover" header="图片剪裁：简单示例">
      <el-row :gutter="10">
        <el-col :xs="24" :sm="24" :md="24" :lg="12" :xl="12">
          <div class="mx-auto h-300px w-300px">
            <img id="image" class="max-w-100%" src="@/assets/cropper_avatar.png">
          </div>
        </el-col>
        <el-col :xs="24" :sm="24" :md="24" :lg="12" :xl="12">
          <div class="mb-10px">预览</div>
          <div class="flex items-end">
            <div>
              <div class="h-150px w-150px overflow-hidden rounded-full">
                <img v-if="preview_150" class="full" :src="preview_150">
              </div>
              <div class="text-center">150x150</div>
            </div>
            <div class="mx-20px">
              <div class="h-100px w-100px overflow-hidden rounded-full">
                <img v-if="preview_100" class="full" :src="preview_100">
              </div>
              <div class="text-center">100x100</div>
            </div>
            <div>
              <div class="h-50px w-50px overflow-hidden rounded-full">
                <img v-if="preview_50" class="full" :src="preview_50">
              </div>
              <div class="text-center">50x50</div>
            </div>
          </div>
        </el-col>
      </el-row>

      <div class="my-10px">代码</div>
      <CodeBlock :code="cropperjsStr" lang="html" />
    </el-card>
  </div>
</template>

<script setup lang='ts'>
import Cropper from 'cropperjs'
import { cropperjsStr } from '../data/highlight'

const cropper = ref<Cropper>()
const preview_150 = ref('')
const preview_100 = ref('')
const preview_50 = ref('')

// v2 无内置 preview 属性：监听 selection 的 change 事件重新生成各尺寸预览图
// 生成剪裁结果有一定开销，防抖避免拖动过程中频繁执行
const updatePreviews = useDebounceFn(async () => {
  const selection = cropper.value?.getCropperSelection()
  if (!selection) return

  const [canvas150, canvas100, canvas50] = await Promise.all([
    selection.$toCanvas({ width: 150 }),
    selection.$toCanvas({ width: 100 }),
    selection.$toCanvas({ width: 50 }),
  ])
  preview_150.value = canvas150.toDataURL('image/jpeg')
  preview_100.value = canvas100.toDataURL('image/jpeg')
  preview_50.value = canvas50.toDataURL('image/jpeg')
}, 200)

onMounted(() => {
  // v2 是 Web Component 实现（cropper-canvas/cropper-image/cropper-selection），
  // 通过返回实例上的元素对象完成配置
  cropper.value = new Cropper(document.getElementById('image') as HTMLImageElement)

  const canvas = cropper.value.getCropperCanvas()!
  canvas.background = false

  const selection = cropper.value.getCropperSelection()!
  selection.aspectRatio = 1
  selection.initialCoverage = 0.6
  selection.movable = true
  selection.resizable = true
  selection.zoomable = true
  selection.addEventListener('change', updatePreviews)
  updatePreviews()
})

onBeforeUnmount(() => {
  cropper.value?.destroy()
})
</script>
