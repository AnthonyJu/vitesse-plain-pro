<template>
  <div layout-default>
    <el-card shadow="hover" header="复制文本 CopyText">
      <div class="mb-10px">
        文本超出 maxWidth 截断（悬浮有 title 提示），点击复制图标复制到剪贴板；空值显示 '--' 且无复制图标；图标支持 Tab 聚焦后回车触发。
      </div>
      <div class="flex flex-col gap-10px">
        <div class="flex items-center gap-8px">
          <span class="w-90px text-right">正常值：</span>
          <CopyText text="https://github.com/antfu/vitesse" :max-width="260" />
        </div>
        <div class="flex items-center gap-8px">
          <span class="w-90px text-right">超长文本：</span>
          <CopyText text="https://github.com/antfu/vitesse/blob/main/packages/create-vite/README.md" :max-width="200" />
        </div>
        <div class="flex items-center gap-8px">
          <span class="w-90px text-right">空值：</span>
          <CopyText :text="empty" />
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
const empty = ref('')
</script>
