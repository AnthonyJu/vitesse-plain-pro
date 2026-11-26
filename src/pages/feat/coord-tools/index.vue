<template>
  <div layout-default>
    <el-card shadow="hover" header="D4 坐标文本解析">
      <el-input
        v-model="rawText"
        type="textarea"
        :rows="8"
        placeholder="每行一组经纬度，支持十进制、度分秒、中文标注；也支持一行多组"
      />
      <div class="mt-10px flex items-center gap-10px">
        <el-button type="primary" @click="parseText">
          解析
        </el-button>
        <span class="text-12px text-gray-500">{{ summary }}</span>
      </div>

      <el-table :data="resultRows" border size="small" class="mt-10px">
        <el-table-column prop="line" label="行号" width="70" />
        <el-table-column prop="longitude" label="经度" width="150" />
        <el-table-column prop="latitude" label="纬度" width="150" />
        <el-table-column prop="swapped" label="是否交换" width="90" />
        <el-table-column prop="error" label="错误" min-width="220" />
      </el-table>
    </el-card>

    <el-card shadow="hover" header="D5 GCJ02 坐标转换" class="mt-15px">
      <el-row :gutter="24">
        <el-col :xs="24" :md="12">
          <el-form label-width="84px">
            <el-form-item label="转换模式">
              <el-select v-model="mode" class="w-full">
                <el-option label="WGS84 → GCJ02" value="wgs84ToGcj02" />
                <el-option label="GCJ02 → WGS84" value="gcj02ToWgs84" />
              </el-select>
            </el-form-item>
            <el-form-item label="经度 lng">
              <el-input-number
                v-model="inputLng"
                :min="-180"
                :max="180"
                :precision="6"
                :step="0.001"
                controls-position="right"
                class="w-full"
              />
            </el-form-item>
            <el-form-item label="纬度 lat">
              <el-input-number
                v-model="inputLat"
                :min="-90"
                :max="90"
                :precision="6"
                :step="0.001"
                controls-position="right"
                class="w-full"
              />
            </el-form-item>
          </el-form>
          <div class="text-12px text-gray-500">
            境外坐标不做偏移，转换前后数值一致。
          </div>
        </el-col>
        <el-col :xs="24" :md="12">
          <div class="result-panel">
            <div class="result-row">
              <span class="result-label">经度</span>
              <span class="result-value">{{ resultLng }}</span>
            </div>
            <div class="result-row">
              <span class="result-label">纬度</span>
              <span class="result-value">{{ resultLat }}</span>
            </div>
            <div class="result-row">
              <span class="result-label">偏移距离</span>
              <span class="result-value">{{ offsetDistance }} 米</span>
            </div>
          </div>
        </el-col>
      </el-row>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import type { ParseIssue } from '@/utils/parse-lng-lat'
import { gcj02ToWgs84, wgs84ToGcj02 } from '@/utils/coord-transform'
import { formatCoord, parseLngLat } from '@/utils/parse-lng-lat'

interface CoordRow {
  line: number
  longitude: string
  latitude: string
  swapped: string
  error: string
}

type CoordMode = 'wgs84ToGcj02' | 'gcj02ToWgs84'

const EARTH_RADIUS = 6371008.8

const SAMPLE_TEXT = `120.38, 36.06
120°22'48"E, 36°03'36"N
东经120.38 北纬36.06
36.06 120.38
116.397, 39.909
这一行不是坐标`

const rawText = ref(SAMPLE_TEXT)
const resultRows = ref<CoordRow[]>([])

const mode = ref<CoordMode>('wgs84ToGcj02')
const inputLng = ref<number | undefined>(116.397)
const inputLat = ref<number | undefined>(39.909)

// 汇总结果行，便于快速看出解析出几个点、几处问题
const summary = computed(() => {
  const pointCount = resultRows.value.filter(row => row.longitude !== '—').length
  const errorCount = resultRows.value.filter(row => row.error).length
  return `共解析 ${pointCount} 个坐标点，${errorCount} 行存在问题`
})

// 当前模式下的转换结果；输入为空时返回 NaN，由展示层统一显示占位符
const converted = computed<[number, number]>(() => {
  if (inputLng.value == null || inputLat.value == null) return [Number.NaN, Number.NaN]
  return mode.value === 'wgs84ToGcj02'
    ? wgs84ToGcj02(inputLng.value, inputLat.value)
    : gcj02ToWgs84(inputLng.value, inputLat.value)
})

const resultLng = computed(() => formatCoord(converted.value[0]) || '—')
const resultLat = computed(() => formatCoord(converted.value[1]) || '—')

// 展示输入点与转换点之间的球面距离（米），让偏移量级直观可见
const offsetDistance = computed(() => {
  if (inputLng.value == null || inputLat.value == null) return '—'
  const [lng, lat] = converted.value
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return '—'
  return distanceInMeters(inputLng.value, inputLat.value, lng, lat).toFixed(2)
})

// 球面距离（haversine）：只用于展示偏移量级，不涉及高精度测量
function distanceInMeters(lng1: number, lat1: number, lng2: number, lat2: number) {
  const toRad = (value: number) => value * Math.PI / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(a))
}

// 逐行解析以便保留行号；parseLngLat 的点位不带行号，整段调用无法对应到具体行
function parseText() {
  const rows: CoordRow[] = []

  rawText.value.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return

    const lineNo = index + 1
    const { points, issues } = parseLngLat(line)
    const error = issues.map((issue: ParseIssue) => issue.message).join('；')

    if (points.length === 0) {
      rows.push({
        line: lineNo,
        longitude: '—',
        latitude: '—',
        swapped: '—',
        error: error || '未解析出坐标',
      })
      return
    }

    points.forEach((point, pointIndex) => {
      rows.push({
        line: lineNo,
        longitude: formatCoord(point.longitude),
        latitude: formatCoord(point.latitude),
        swapped: point.swapped ? '是' : '否',
        error: pointIndex === 0 ? error : '',
      })
    })
  })

  resultRows.value = rows
}

parseText()
</script>

<style lang="scss" scoped>
.result-panel {
  height: 100%;
  padding: 18px;
  background-color: var(--el-fill-color-light);
  border-radius: var(--el-border-radius-base);
}

.result-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px dashed var(--el-border-color);

  &:last-child {
    border-bottom: none;
  }
}

.result-label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.result-value {
  font-family: var(--el-font-family);
  font-size: 16px;
  font-weight: 600;
  color: var(--el-color-primary);
}
</style>
