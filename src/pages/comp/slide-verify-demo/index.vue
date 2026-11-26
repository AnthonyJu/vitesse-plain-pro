<template>
  <div layout-default>
    <el-card shadow="hover" header="滑块拼图验证 SlideVerify">
      <div class="mb-10px">
        基于 vue3-slide-verify 封装的受控弹窗组件：v-model 控制显隐，验证成功后延迟 300ms 关闭弹窗并触发 success，弹窗关闭时自动重置拼图。
      </div>
      <el-button type="primary" @click="show = true">
        点击弹出验证
      </el-button>
      <SlideVerify v-model="show" :imgs="verifyImgs" @success="handleSuccess" />
    </el-card>
  </div>
</template>

<script setup lang="ts">
import Img1 from '@/assets/image-comparison/1.png'
import Img2 from '@/assets/image-comparison/2.png'

const show = ref(false)
// 库内置图源是 picsum 远程图，离线环境会挂，演示页传本地图片
const verifyImgs = [Img1, Img2]

function handleSuccess() {
  ElMessage.success('验证通过')
}
</script>
