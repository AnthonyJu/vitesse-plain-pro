<template>
  <div layout-default>
    <el-card shadow="hover" header="可拖拽面板 useDraggablePanel">
      <div class="mb-10px">
        组合式函数：style 绑面板根节点、headerRef 绑标题栏，只有按住标题栏才能拖动；默认钳制在视口边界内不拖丢。
      </div>
      <el-button type="primary" @click="visible = !visible">
        {{ visible ? '隐藏面板' : '显示面板' }}
      </el-button>
      <div
        v-if="visible"
        ref="draggable-panel"
        :style="style"
        class="z-999 w-240px overflow-hidden rounded-default bg-$el-bg-color shadow-[var(--el-box-shadow)]"
      >
        <div
          ref="draggable-panel-header"
          class="panel-header flex-bc select-none bg-$el-fill-color-light px-12px py-8px text-14px"
        >
          可拖拽面板
          <span class="i-carbon-grab text-14px text-$el-text-color-secondary" />
        </div>
        <div class="px-12px py-10px text-13px">
          按住标题栏拖动我试试，坐标：( {{ Math.round(x) }}, {{ Math.round(y) }} )
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
// 面板与标题栏的 ref 由 hook 显式接收，避免 hook 内用字符串魔法 ID 查 DOM
const panelRef = useTemplateRef<HTMLElement>('draggable-panel')
const headerRef = useTemplateRef<HTMLElement>('draggable-panel-header')

const { x, y, style } = useDraggablePanel(panelRef, headerRef, {
  initialX: 120,
  initialY: 120,
  bounds: true,
})

const visible = ref(true)
</script>

<style lang="scss" scoped>
// 拖拽反馈与分隔线放样式里，避免一串 Uno 类名超出 eslint 的行长限制
.panel-header {
  cursor: grab;
  border-bottom: 1px solid var(--el-border-color-lighter);

  &:active {
    cursor: grabbing;
  }
}
</style>
