<template>
  <div id="visible-area-map" class="relative full" bg="light dark:dark">
    <!-- 结果面板 -->
    <div class="panel absolute left-10px top-10px w-300px p-12px">
      <div class="mb-8px text-15px font-bold">
        真实视域分析
      </div>

      <el-form label-width="70px" label-position="left" size="small">
        <el-form-item label="经度">
          <el-input-number
            v-model="form.x"
            :precision="6"
            :step="0.001"
            :min="-180"
            :max="180"
            class="w-full"
            controls-position="right"
          />
        </el-form-item>
        <el-form-item label="纬度">
          <el-input-number
            v-model="form.y"
            :precision="6"
            :step="0.001"
            :min="-90"
            :max="90"
            class="w-full"
            controls-position="right"
          />
        </el-form-item>
        <el-form-item label="观测高度">
          <el-input-number
            v-model="form.z"
            :step="5"
            :min="1"
            :max="500"
            class="w-full"
            controls-position="right"
          />
        </el-form-item>
        <el-form-item label="理论半径">
          <el-input-number
            v-model="form.r"
            :step="100"
            :min="100"
            :max="10000"
            class="w-full"
            controls-position="right"
          />
        </el-form-item>
      </el-form>

      <div class="mb-8px flex gap-8px">
        <el-button size="small" :type="picking ? 'warning' : 'default'" @click="togglePick">
          {{ picking ? '点击地图选点中…' : '选点' }}
        </el-button>
        <el-button size="small" type="primary" :disabled="calculating" @click="start">
          开始分析
        </el-button>
      </div>

      <el-alert v-if="picking" title="在地图上点击选取观测点" type="info" :closable="false" class="mb-8px" />

      <!-- 采样进度提示 -->
      <el-alert
        v-if="calculating"
        :title="`正在逐度采样（360 方位），约需 30 秒，已进行 ${elapsed}s`"
        type="warning"
        :closable="false"
        class="mb-8px"
      />

      <template v-if="areaSize">
        <div class="result-line">
          <span>可视面积</span><span>{{ formatArea }}</span>
        </div>
        <div class="result-line">
          <span>实际半径</span><span>{{ actualRadius }} m</span>
        </div>
        <div class="result-line">
          <span>面积比</span><span>{{ areaRatio }}%</span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang='ts'>
import Color from '@arcgis/core/Color'
import Point from '@arcgis/core/geometry/Point'
import Polygon from '@arcgis/core/geometry/Polygon'
import Graphic from '@arcgis/core/Graphic'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer'
import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol'
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol'
import { ElMessage } from 'element-plus'
import { useVisibleArea } from '@/hooks/arcgis/visible-area'

const { map, view } = useArcgis3D('visible-area-map')

const { rings, areaSize, actualRadius, calculating, getVisibleArea } = useVisibleArea()

const form = reactive({
  x: 120.384,
  y: 36.066,
  z: 45,
  r: 1000,
})

// 选点模式：开启后地图点击写入观测点坐标
const picking = ref(false)

// 已采样耗时（秒），给 loading 提示用
const elapsed = ref(0)
let elapsedTimer: ReturnType<typeof setInterval> | null = null

const resultLayer = new GraphicsLayer({
  title: '视域结果',
  elevationInfo: {
    mode: 'on-the-ground',
  },
})
map.add(resultLayer)

// 面积展示：超 1 平方公里换算
const formatArea = computed(() => {
  const size = Number(areaSize.value)
  if (!size) return ''
  return size > 1_000_000 ? `${(size / 1_000_000).toFixed(2)} km²` : `${(size / 1000).toFixed(1)} 千m²`
})

// 可视面积与理论圆面积（πr²）的比值
const areaRatio = computed(() => {
  const size = Number(areaSize.value)
  if (!size || !form.r) return '0'
  return ((size / (Math.PI * form.r ** 2)) * 100).toFixed(1)
})

// 切换地图选点模式
function togglePick() {
  picking.value = !picking.value
}

// 点击地图取观测点：坐标回填表单，同时画标记点便于核对
view.on('click', (e) => {
  if (!picking.value) return
  e.stopPropagation()
  picking.value = false

  const p = e.mapPoint
  form.x = Number(p.longitude!.toFixed(6))
  form.y = Number(p.latitude!.toFixed(6))

  drawObserver(p.longitude!, p.latitude!)
})

// 在结果图层画观测点标记
function drawObserver(lng: number, lat: number) {
  resultLayer.graphics.add(new Graphic({
    geometry: new Point({ longitude: lng, latitude: lat }),
    symbol: {
      type: 'simple-marker',
      color: new Color([255, 0, 0]),
      size: 10,
      outline: { color: new Color([255, 255, 255]), width: 2 },
    } as __esri.SimpleMarkerSymbolProperties,
  }))
}

// 开始分析：清空旧结果 → 调 hook → 把真实可视 rings 画到主图
async function start() {
  resultLayer.removeAll()
  elapsed.value = 0
  elapsedTimer = setInterval(() => elapsed.value++, 1000)

  try {
    await getVisibleArea(form.x, form.y, form.z, form.r)

    if (!rings.value.length) {
      ElMessage.warning('未得到有效可视范围，请调整观测点或半径')
      return
    }

    drawObserver(form.x, form.y)
    resultLayer.graphics.add(new Graphic({
      geometry: new Polygon({ rings: rings.value, spatialReference: { wkid: 4326 } }),
      symbol: new SimpleFillSymbol({
        color: new Color([0, 255, 120, 0.35]),
        outline: new SimpleLineSymbol({
          color: new Color([0, 255, 120]),
          width: 1.5,
        }),
      }),
    }))
    ElMessage.success('分析完成')
  }
  catch (err: any) {
    ElMessage.error(err?.message || '分析失败')
  }
  finally {
    if (elapsedTimer) {
      clearInterval(elapsedTimer)
      elapsedTimer = null
    }
  }
}

// 页面卸载时清理计时器
onBeforeUnmount(() => {
  if (elapsedTimer) {
    clearInterval(elapsedTimer)
    elapsedTimer = null
  }
})
</script>

<style lang='scss' scoped>
.panel {
  background: rgb(255 255 255 / 92%);
  border-radius: 4px;
  box-shadow: 0 2px 8px rgb(0 0 0 / 20%);
}

:deep(.el-input-number) {
  width: 100%;
}

.result-line {
  display: flex;
  justify-content: space-between;
  padding: 4px 0;
  font-size: 13px;

  span:first-child {
    color: #909399;
  }

  span:last-child {
    font-weight: 600;
  }
}
</style>
