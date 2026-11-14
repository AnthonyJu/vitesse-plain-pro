<template>
  <VChart
    autoresize
    layout-default
    :option="option"
    :init-options="{ renderer: 'svg' }"
    :theme="isDark ? 'dark' : 'light'"
  />
</template>

<script setup lang='ts'>
import type { EChartsOption } from 'echarts'

import { GridComponent, TooltipComponent } from 'echarts/components'

import { use } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import VChart from 'vue-echarts'
import maskImagePath from '@/assets/maskImage.png'

import wordCloudData from './data/wordCloud-data.json'
import 'echarts-wordcloud'

// echarts 6.1 起主包不再导出 wordCloud 系列类型，echarts-wordcloud 本身也不带类型声明，本地按用到的字段补声明
interface WordCloudSeries {
  type: 'wordCloud'
  sizeRange: [number, number]
  rotationRange: [number, number]
  gridSize: number
  shape: string
  keepAspect: boolean
  maskImage?: HTMLImageElement
  drawOutOfBound?: boolean
  layoutAnimation?: boolean
  textStyle?: { fontWeight?: string, color?: () => string }
  emphasis?: { textStyle?: { color?: string } }
  data?: Record<string, any>[]
}

// 收窄 EChartsOption 的 series 为 wordCloud 系列结构
type WordCloudEChartsOption = Omit<EChartsOption, 'series'> & {
  series: WordCloudSeries[]
}

use([TooltipComponent, SVGRenderer, GridComponent])

const option = ref<WordCloudEChartsOption>()

// 使用数据填充图片
const maskImage = new Image()
maskImage.src = maskImagePath
maskImage.onload = function () {
  initChart(maskImage)
}

// 数据初始化
function initChart(maskImage: HTMLImageElement) {
  option.value = {
    backgroundColor: 'transparent',
    grid: {
      top: 15,
      right: 15,
      bottom: 20,
      left: 30,
    },
    tooltip: {},
    series: [
      {
        type: 'wordCloud',
        sizeRange: [4, 150],
        rotationRange: [0, 0],
        gridSize: 0,
        shape: 'pentagon',
        maskImage,
        drawOutOfBound: false,
        layoutAnimation: true,
        keepAspect: true,
        textStyle: {
          fontWeight: 'bold',
          color() {
            return `rgb(${[
              Math.round(Math.random() * 200) + 50,
              Math.round(Math.random() * 50),
              Math.round(Math.random() * 50) + 50,
            ].join(',')})`
          },
        },
        emphasis: {
          textStyle: {
            color: '#528',
          },
        },
        data: wordCloudData,
      },
    ],
  }
}
</script>
