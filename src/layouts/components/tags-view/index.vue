<template>
  <div
    :style="{ height: `${themeStore.tagsView.height}px` }"
    class="layout-shadow relative flex-items px-15px"
  >
    <el-scrollbar
      ref="scrollbarRef"
      class="mt-12px flex-1"
      view-class="h-full"
      @wheel.prevent="onHandleScroll"
    >
      <VueDraggable
        v-model="allTags"
        :animation="150"
        filter=".el-tag__close"
        :force-fallback="true"
        class="h-full flex-items gap-10px pb-12px"
        item-key="fullPath"
        @start="isDragging = true"
        @end="onDragEnd"
      >
        <el-tag
          v-for="tag in allTags"
          :key="tag.meta.isKeepAlive ? (tag.keepAliveName ?? tag.name) : tag.fullPath"
          :closable="!tag.meta.isAffix"
          size="large"
          :effect="tag.fullPath === route.fullPath ? 'dark' : 'plain'"
          class="cursor-pointer"
          :class="{ draggable: !tag.meta.isAffix }"
          @click="onTagClick(tag)"
          @close="tagsViewStore.closeTag(tag.fullPath!)"
          @contextmenu.prevent="handleContextMenu(tag, $event)"
        >
          <i v-if="tag.meta.icon" :class="tag.meta.icon" />
          <span class="select-none px-5px">{{ tag.meta.title }}</span>
        </el-tag>
      </VueDraggable>
    </el-scrollbar>
    <el-button
      class="my-12px ml-15px"
      type="primary"
      size="default"
      :icon="Refresh"
      @click="tagsViewStore.refreshTag"
    >
      刷新
    </el-button>
    <Contextmenu
      ref="contextmenuRef"
      :dropdown="dropdown"
      @contextmenu-click="onContextmenuClick"
    />
  </div>
</template>

<script setup lang="ts">
import type { ScrollbarInstance } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import { VueDraggable } from 'vue-draggable-plus'
import Contextmenu from './components/context-menu.vue'

const router = useRouter()

const themeStore = useThemeStore()

const tagsViewStore = useTagsViewStore()
const { allTags, activeTag } = storeToRefs(tagsViewStore)

// 鼠标滚轮事件，横向滚动
const scrollbarRef = ref<ScrollbarInstance>()
// 鼠标滚轮事件，横向滚动（deltaY 为标准属性，wheelDelta 在 Firefox 下不存在）
function onHandleScroll(e: WheelEvent) {
  scrollbarRef.value!.wrapRef!.scrollLeft += e.deltaY / 4
}

// 拖拽状态
const isDragging = ref(false)
function onDragEnd() {
  setTimeout(() => {
    isDragging.value = false
  }, 100)
}

function onTagClick(tag: RouteItem) {
  if (isDragging.value) return
  router.push(tag.fullPath!)
}

// 右键菜单功能
const dropdown = ref({ x: 0, y: 0 })
const contextmenuRef = useTemplateRef<typeof Contextmenu>('contextmenuRef')
function handleContextMenu(tag: RouteItem, e: MouseEvent) {
  const { clientX, clientY } = e
  dropdown.value.x = clientX
  dropdown.value.y = clientY
  contextmenuRef.value!.openContextmenu(tag.fullPath!)
}
function onContextmenuClick(id: number, fullPath: string) {
  switch (id) {
    case 0:
      themeStore.fullScreen = !themeStore.fullScreen
      break
    case 1:
      tagsViewStore.closeRightTags(fullPath)
      break
    case 2:
      tagsViewStore.closeOtherTags(fullPath)
      break
    case 3:
      tagsViewStore.closeAllTags()
      break
  }
}

// 监听路由变化，添加标签
const route = useRoute()
watch(
  route,
  () => {
    tagsViewStore.addTag(route)
  },
  { deep: true, immediate: true },
)

// 监听当前激活的标签，滚动到当前标签
watch(
  activeTag,
  async (val) => {
    if (val?.activeType === 'route') {
      await nextTick()
      await new Promise(resolve => setTimeout(resolve, 500))
      scrollbarRef.value?.update()
    }

    const index = allTags.value.findIndex(tag => tag.fullPath === activeTag.value?.fullPath)
    if (index === -1) return
    const el = document.querySelector(`.draggable:nth-child(${index + 1})`)
    if (el) {
      scrollbarRef.value?.scrollTo({
        left: (el as HTMLElement).offsetLeft,
        behavior: 'smooth',
      })
    }
  },
  { deep: true, immediate: true },
)

// 监听标签变化，更新滚动条
watch(
  allTags,
  () => {
    nextTick(() => {
      setTimeout(() => {
        scrollbarRef.value?.update()
      }, 500)
    })
  },
  { deep: true },
)
</script>
