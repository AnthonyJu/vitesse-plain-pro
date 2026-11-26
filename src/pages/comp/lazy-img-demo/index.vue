<template>
  <div layout-default>
    <el-card shadow="hover" header="懒加载图片 LazyImg">
      <div class="mb-10px">
        图片加载中显示 loading 占位，@load/@error 都会关闭 loading；加载失败兜底显示「加载失败」占位；attrs 直接透传给 img 标签。
      </div>
      <div class="flex gap-15px">
        <div class="w-300px">
          <div class="mb-5px">正常图片：</div>
          <LazyImg
            :src="imgUrl"
            class="h-200px rounded-default"
            img-class="hover:scale-105 transition"
          />
        </div>
        <div class="w-300px">
          <div class="mb-5px">错误地址（展示失败占位）：</div>
          <LazyImg
            src="https://invalid.domain/not-exist.png"
            class="h-200px rounded-default"
            alt="error demo"
          />
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
const imgUrl = ref('https://picsum.photos/600/400')
</script>
