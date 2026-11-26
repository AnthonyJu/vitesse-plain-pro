<template>
  <div class="p-16px">
    <!-- 缩略图网格 -->
    <div class="grid grid-cols-3 gap-12px">
      <div v-for="item in items" :key="item.key" class="thumb-card">
        <div class="relative overflow-hidden">
          <el-image
            v-if="item.url"
            :src="item.url"
            :preview-src-list="[item.bigUrl]"
            :initial-index="0"
            fit="cover"
            hide-on-click-modal
            preview-teleported
            class="h-190px w-full"
          >
            <template #error>
              <div class="h-190px w-full flex-center text-12px text-gray">
                {{ item.title }} 出图失败
              </div>
            </template>
            <template #placeholder>
              <div class="h-190px w-full flex-center text-12px text-gray">
                加载中…
              </div>
            </template>
          </el-image>
          <div v-else class="h-190px w-full flex-center text-12px text-gray">
            加载中…
          </div>
          <div class="absolute bottom-0 left-0 w-full truncate bg-black/50 px-8px py-4px text-12px text-white">
            {{ item.title }}
          </div>
        </div>
        <div class="mt-4px break-all text-11px text-gray">
          {{ item.bboxText }}
        </div>
      </div>
    </div>

    <!-- 自定义 bbox 出图 -->
    <div class="custom-panel mt-16px p-12px">
      <div class="mb-8px text-14px font-bold">
        自定义 bbox 出图（World Imagery，EPSG:4326）
      </div>
      <div class="flex flex-items gap-8px">
        <span class="text-13px">bbox:</span>
        <el-input
          v-for="(_, idx) in customBbox"
          :key="idx"
          v-model.number="customBbox[idx]"
          class="w-120px"
          size="small"
          :placeholder="bboxLabels[idx]"
        />
        <el-button size="small" type="primary" :disabled="!bboxValid" @click="renderCustom">
          出图
        </el-button>
        <span v-if="customError" class="text-12px text-red">{{ customError }}</span>
      </div>
      <div v-if="customThumb?.url" class="mt-12px">
        <el-image
          :src="customThumb.url"
          :preview-src-list="[customThumb.url]"
          fit="cover"
          hide-on-click-modal
          preview-teleported
          class="max-h-400px w-full"
        />
        <div class="mt-4px text-11px text-gray">
          {{ customThumb.bbox.join(', ') }} · EPSG:{{ customThumb.bboxSR }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang='ts'>
import type { ThumbnailInfo } from '@/utils/arcgis-thumbnail'
import { buildExportThumbnailUrl } from '@/utils/arcgis-thumbnail'

// 演示用公开影像/地图服务（均已验证 export 接口可访问）
const WORLD_IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer'
const WORLD_TOPO = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer'
const MT_BALDY = 'https://sampleserver6.arcgisonline.com/arcgis/rest/services/MtBaldy_BaseMap/MapServer'

interface ThumbItem {
  key: string
  title: string
  url: string
  bigUrl: string
  bboxText: string
}

const items = ref<ThumbItem[]>([])

// 缩略图清单：小图 400×300，预览大图 1200×900；不传 bbox 走服务 fullExtent 自动按宽高比裁剪
const sources: Array<{ key: string, title: string, service: string, bbox?: [number, number, number, number] }> = [
  { key: 'img-yantai', title: 'World Imagery · 烟台', service: WORLD_IMAGERY, bbox: [120.30, 36.00, 120.50, 36.12] },
  { key: 'img-qingdao', title: 'World Imagery · 青岛', service: WORLD_IMAGERY, bbox: [120.10, 35.95, 120.45, 36.20] },
  { key: 'img-full', title: 'World Imagery · 全球范围自动裁剪', service: WORLD_IMAGERY },
  { key: 'topo-yantai', title: 'World Topo · 烟台', service: WORLD_TOPO, bbox: [120.30, 36.00, 120.50, 36.12] },
  { key: 'baldy', title: 'MtBaldy（fullExtent 为投影坐标自动换算）', service: MT_BALDY },
  { key: 'img-fj', title: 'World Imagery · 福建沿海', service: WORLD_IMAGERY, bbox: [118.0, 24.4, 119.8, 25.6] },
]

// 批量生成缩略图：每项小图 + 同 bbox 大图（点击预览用）
async function loadItems() {
  const list: ThumbItem[] = []
  for (const s of sources) {
    try {
      const info = await buildExportThumbnailUrl(s.service, { bbox: s.bbox, width: 400, height: 300 })
      // 大图用同一 bbox 只放大尺寸，保证预览画面与小图一致
      const big = await buildExportThumbnailUrl(
        s.service,
        { bbox: info.bbox, bboxSR: info.bboxSR, width: 1200, height: 900 },
      )
      list.push({
        key: s.key,
        title: s.title,
        url: info.url,
        bigUrl: big.url,
        bboxText: `bbox: ${info.bbox.map(n => n.toFixed(2)).join(', ')} · EPSG:${info.bboxSR}`,
      })
    }
    catch {
      // 单项失败不影响其他缩略图
      list.push({ key: s.key, title: `${s.title}（生成失败）`, url: '', bigUrl: '', bboxText: '' })
    }
  }
  items.value = list
}
loadItems()

// 自定义 bbox 表单：minLon / minLat / maxLon / maxLat
const bboxLabels = ['minLon', 'minLat', 'maxLon', 'maxLat']
const customBbox = reactive([120.30, 36.00, 120.50, 36.12])
const customThumb = shallowRef<ThumbnailInfo | null>(null)
const customError = ref('')

const bboxValid = computed(() =>
  customBbox.every(n => Number.isFinite(n))
  && customBbox[0] < customBbox[2]
  && customBbox[1] < customBbox[3],
)

// 用自定义 bbox 出图
async function renderCustom() {
  customError.value = ''
  try {
    customThumb.value = await buildExportThumbnailUrl(WORLD_IMAGERY, {
      bbox: [...customBbox] as [number, number, number, number],
      width: 800,
      height: 600,
    })
  }
  catch (err: any) {
    customError.value = err?.message || '出图失败'
  }
}
</script>

<style lang='scss' scoped>
.thumb-card {
  overflow: hidden;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
}

.custom-panel {
  border: 1px dashed #c0c4cc;
  border-radius: 4px;
}
</style>
