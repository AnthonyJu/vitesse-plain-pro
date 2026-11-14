export const tsStr = `import { codeToHtml } from 'shikiji'

/**
 * @description: Syntax highlighter
 * @param {string} str code string
 * @param {string} lang language
 * @param {string} container container selector
 * @return { html: Ref<string> } html: highlight HTML string
 */
export function useSyntaxHighlighter(str: string, lang: string, container?: string) {
  const html = ref('')

  onMounted(() => {
    codeToHtml(str, {
      lang,
      theme: 'vitesse-dark',
    })
      .then((value) => {
        html.value = value

        if (!container) return

        const el = document.querySelector(container)
        if (el) el.innerHTML = value
      })
  })

  return {
    html,
  }
}`

export const vueStr = `<template>
  <div id="vue" />
</template>

<route lang='yaml'>
meta:
  name: 语法高亮
</route>

<script setup lang='ts'>
import { vueStr } from './data/highlight'

useSyntaxHighlighter(vueStr, 'vue', '#vue')
</script>
`

export const countUpStr = `<CountUp ref="countUpRef" :end-val="data.count">
  <template v-if="data.prefix" #prefix>
    <span class="mr-10px text-#fff text-14px">{{ data.prefix }}</span>
  </template>
  <template v-if="data.suffix" #suffix>
    <span class="text-#fff ml-10px text-14px">{{ data.suffix }}</span>
  </template>
</CountUp>`

export const cropperjsStr = `<template>
  <div class="mx-auto h-300px w-300px">
    <img id="image" class="max-w-100%" src="@/assets/cropper_avatar.png">
  </div>
</template>

<script setup lang='ts'>
import Cropper from 'cropperjs'

const cropper = ref<Cropper>()
const previewImage = ref('')

// v2 是 Web Component 实现（cropper-canvas/cropper-image/cropper-selection）
onMounted(() => {
  cropper.value = new Cropper(document.getElementById('image') as HTMLImageElement)

  const selection = cropper.value.getCropperSelection()!
  selection.aspectRatio = 1
  selection.initialCoverage = 0.6
  selection.movable = true
  selection.resizable = true

  // 监听 selection 的 change 事件生成剪裁结果
  selection.addEventListener('change', async () => {
    const canvas = await selection.$toCanvas({ width: 150 })
    previewImage.value = canvas.toDataURL('image/jpeg')
  })
})
</script>
`

export const tourDemoStr = `<template>
  <el-button type="primary" @click="open = true">开始漫游</el-button>
  <el-divider />
  <el-space>
    <el-button ref="ref1">上传文件</el-button>
    <el-button ref="ref2" type="primary">保存</el-button>
    <el-button ref="ref3" :icon="MoreFilled" />
    <!-- 子组件漫游也是支持的 -->
  </el-space
  <el-tour v-model="open">
    <el-tour-step :target="ref1?.$el" title="上传文件">
      <img
        src="https://element-plus.org/images/element-plus-logo.svg"
        alt="tour.png"
      >
      <div>把想要上传的文件放在这</div>
    </el-tour-step>
    <el-tour-step
      :target="ref2?.$el"
      title="保存"
      description="保存你的更改"
    />
    <el-tour-step
      :target="ref3?.$el"
      title="其他选项"
      description="点击查看其他选项"
    />
  </el-tour>
</template>

<script setup lang='ts'>
import { MoreFilled } from '@element-plus/icons-vue'
import type { ButtonInstance } from 'element-plus'

const open = ref(false)
const ref1 = ref<ButtonInstance>()
const ref2 = ref<ButtonInstance>()
const ref3 = ref<ButtonInstance>()
</script>
`
export const qrcodeStr
  = `<template>
  <input v-model="text" type="text" />
  <img :src="qrcode" alt="QR Code" />
</template>

<script setup lang='ts'>
import { ref } from 'vue'
import { useQRCode } from '@vueuse/integrations/useQRCode'

const text = ref('https://www.baidu.com/')
const qrcode = useQRCode(text)
</script>
`
export const printjsStr = `<template>
  <div id="demo1" class="mb-10px">
    这是一条需要打印的内容
  </div>
</template>

<script setup lang='ts'>
import { print } from 'print-js'

onMounted(() => {
  print({
    printable: 'demo1',
    type: 'html',
    targetStyles: ['*'],
  })
})
</script>
`

export const soundStr
  = `<script setup lang='ts'>

var sound = new Howl({
  src: ['sound.mp3']
});

sound.play();

</script>`
