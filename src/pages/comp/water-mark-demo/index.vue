<template>
  <div layout-default>
    <el-card shadow="hover" header="全屏水印 WaterMark">
      <div class="mb-10px">
        水印组件：全屏 fixed 覆盖（不响应鼠标事件），content 不传时取登录用户名。开关打开后拖动页面任意位置观察水印。
      </div>
      <el-switch
        v-model="show"
        active-text="显示水印"
        inactive-text="隐藏水印"
      />
      <div v-if="show" class="mt-15px flex flex-wrap items-center gap-15px">
        <span>水印文本：</span>
        <el-input v-model="content" placeholder="不填则用登录用户名" class="w-220px" clearable />
        <span>间距：</span>
        <el-input-number v-model="gap" :min="60" :max="300" :step="20" />
        <span>旋转角：</span>
        <el-input-number v-model="rotate" :min="-90" :max="90" :step="5" />
      </div>
      <WaterMark v-if="show" :content="content || undefined" :gap="gap" :rotate="rotate" />
    </el-card>
  </div>
</template>

<script setup lang="ts">
const show = ref(false)
const content = ref('')
const gap = ref(160)
const rotate = ref(-22)
</script>
