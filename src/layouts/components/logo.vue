<template>
  <div
    class="h-60px flex-center cursor-default"
    :class="{ 'cursor-pointer': menu.drawer, 'w-full': menu.aside && !menu.drawer }"
    @click="openDrawer"
  >
    <div :key="menu.collapse.toString()" class="flex-center animate-bounce-in">
      <img class="w-26px" src="/favicon.svg" alt="logo">
      <span v-show="!menu.collapse" class="ml-8px text-20px text-$el-color-primary">
        vitesse plain pro
      </span>
    </div>
  </div>

  <el-drawer
    v-if="menu.drawer"
    v-model="showDrawer"
    class="menu-drawer"
    direction="ltr"
    size="230px"
    :with-header="false"
    append-to-body
  >
    <Menu />
  </el-drawer>

  <Menu v-else-if="!menu.aside" class="pl-15px" />
</template>

<script setup lang="ts">
import Menu from './menu/index.vue'

const themeStore = useThemeStore()
const { menu } = storeToRefs(themeStore)

const showDrawer = ref(false)

// 仅抽屉模式需要点击 logo 打开抽屉，避免侧边栏模式下误置 showDrawer，
// 导致之后切到抽屉模式时抽屉意外处于打开状态
function openDrawer() {
  if (menu.value.drawer) showDrawer.value = true
}
</script>

<style lang="scss">
.menu-drawer {
  &.dark {
    background: var(--el-layout-bg-color-dark);
  }

  .el-drawer__body {
    padding: 10px 0;
  }
}
</style>
