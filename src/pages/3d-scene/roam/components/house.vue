<template>
  <primitive v-if="scene" :object="scene" />
</template>

<script setup lang="ts">
import { useGLTF } from '@tresjs/cientos'
import { computed, onMounted } from 'vue'

// cientos 5.11 起返回 { state, isLoading, ... }，scene 从 state 上取
const { state } = await useGLTF('/static/models/glb/CesiumDrone.glb')
const scene = computed(() => state.value?.scene)
// const { camera } = useTresContext()

onMounted(() => {
  // // 设置相机初始位置（示例坐标，可根据需要调整）
  // const startPosition = new Vector3(10, 8, 12)
  // camera.value!.position.copy(startPosition)

  // 使用GSAP创建动画
  // const targetPosition = new Vector3(1280, 350, 480)
  // gsap.to(camera.value!.position, {
  //   x: targetPosition.x,
  //   y: targetPosition.y,
  //   z: targetPosition.z,
  //   duration: 3,
  //   ease: 'power2.inOut',
  // })
})
</script>
