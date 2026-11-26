<template>
  <div
    v-if="text"
    ref="barRef"
    :style="{ left: `${x}px`, top: `${y}px` }"
    class="draggable-marquee fixed z-9999 flex select-none items-center gap-8px"
  >
    <span class="i-carbon-megaphone shrink-0 text-18px" />
    <!-- 滚动视口只露一条文本宽度，超出部分裁掉 -->
    <div class="marquee-viewport overflow-hidden">
      <!-- 轨道复制两份文本，整体位移 -50%（恰好一份文本宽）实现无缝循环 -->
      <div class="marquee-track w-max flex">
        <span v-for="i in 2" :key="i" class="marquee-item whitespace-nowrap">{{ text }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  /** 跑马灯文本 */
  text: string
}>()

const barRef = useTemplateRef<HTMLElement>('barRef')

// 条体宽高为固定值；初始位置（水平居中、贴屏幕底部）须同步算出，
// 若等挂载后再按实测尺寸赋值，首帧会先渲染在 (0,0) 再跳位
const BAR_WIDTH = 570
const BAR_HEIGHT = 56
const { width: winW, height: winH } = useWindowSize()
const { x, y } = useDraggable(barRef, {
  initialValue: { x: (winW.value - BAR_WIDTH) / 2, y: winH.value - BAR_HEIGHT - 40 },
  // 拖动时阻止默认行为，避免触摸设备上触发页面滚动/文本选中
  preventDefault: true,
})
</script>

<style lang="scss" scoped>
.draggable-marquee {
  height: 56px;
  padding: 0 16px;
  color: var(--el-color-warning);
  touch-action: none;
  cursor: grab;
  background: var(--el-color-warning-light-9);
  border: 1px solid var(--el-color-warning-light-5);
  border-radius: 4px;
  box-shadow: var(--el-box-shadow-light);

  &:active {
    cursor: grabbing;
  }
}

// 视口宽度即条体内固定展示区宽度，两份文本各占一半轨道、整体位移 -50%
$marquee-viewport: 500px;

.marquee-viewport {
  width: $marquee-viewport;
}

// 单份文本必须至少和视口一样宽：短文本时若一份铺不满视口，
// 每个循环末尾第二份已滚到最左、右边会露出空白（-50% 的位移量本身是对齐的）
.marquee-item {
  min-width: $marquee-viewport;
  padding-right: 60px;
}

.marquee-track {
  animation: marquee-scroll 12s linear infinite;
}

@keyframes marquee-scroll {
  to {
    transform: translateX(-50%);
  }
}
</style>
