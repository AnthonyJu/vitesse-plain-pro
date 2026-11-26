<template>
  <div layout-default>
    <el-card shadow="hover" header="可拖拽跑马灯提示条 DraggableMarquee">
      <div class="mb-10px">
        提示条默认悬浮屏幕底部居中，按住条体可拖到任意位置；文本复制两份做 -50% 无缝循环滚动。
      </div>
      <el-switch v-model="show" active-text="显示跑马灯" />
      <div v-if="show" class="mt-15px w-400px">
        <el-input v-model="text" placeholder="跑马灯文本" clearable />
      </div>
      <DraggableMarquee v-if="show" :text="text || '系统维护中，请勿关闭页面'" />
    </el-card>
  </div>
</template>

<script setup lang="ts">
const show = ref(true)
const text = ref('系统演示期间禁止拍照，违者必究！')
</script>
