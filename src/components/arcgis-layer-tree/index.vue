<script setup lang="ts">
// 图层树组件：勾选懒加载图层入 map，取消勾选只隐藏不销毁（缓存复用），独立 loading 与失败自动回退
import FeatureLayer from '@arcgis/core/layers/FeatureLayer'
import GeoJSONLayer from '@arcgis/core/layers/GeoJSONLayer'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer'
import TileLayer from '@arcgis/core/layers/TileLayer'
import WebTileLayer from '@arcgis/core/layers/WebTileLayer'
import { Loading } from '@element-plus/icons-vue'
import { ElMessage, ElNotification } from 'element-plus'

// 叶子节点：type 存在即是图层配置；分组节点：children 存在、type 省略
export interface LayerTreeItem {
  id: string
  label: string
  type?: 'tile' | 'web-tile' | 'geojson' | 'graphics'
  url?: string
  // graphics 类型使用：组件内建 GraphicsLayer 后调用一次，由调用方填充图形
  build?: (layer: GraphicsLayer) => void
  children?: LayerTreeItem[]
}

const props = defineProps<{
  layers: LayerTreeItem[]
  map: __esri.Map | null
}>()

// 图层加载失败时通知父组件（父组件可据此提供重试入口）
const emit = defineEmits<{
  layerError: [id: string, label: string]
}>()

// 每层独立 loading 态，key 为叶子节点 id
const loadingMap = reactive<Record<string, boolean>>({})

const treeRef = ref()

// 勾选超过该层数时提示性能警告，与原实现行为一致
const MAX_LAYERS = 5

// 勾选联动入口：懒加载新建图层 + 已有图层切换 visible
function handleCheck(_node: any, { checkedKeys }: { checkedKeys: Array<string | number> }) {
  const map = props.map
  if (!map) return

  if (checkedKeys.length > MAX_LAYERS) {
    ElNotification.warning({ title: '提示', message: '图层过多，会影响地图展示性能，建议及时关闭不必要的图层' })
  }

  // 新勾选且 map 中不存在的图层 → 创建并加入（懒加载）
  checkedKeys.forEach((key) => {
    const id = String(key)
    const item = findItem(props.layers, id)
    if (!item?.type || map.layers.some(l => l.id === id)) return

    const layer = createLayer(item)
    map.add(layer)
    bindLoading(layer, id, item.label)
  })

  // 已存在的图层只切换 visible（缓存复用，不销毁；包括此前加载失败的层，重试时直接复用）
  map.layers.forEach((layer) => {
    if (findItem(props.layers, layer.id)) layer.visible = checkedKeys.includes(layer.id)
  })
}

// 递归查找节点配置（分组节点本身不是图层）
function findItem(nodes: LayerTreeItem[], id: string): LayerTreeItem | undefined {
  for (const node of nodes) {
    if (node.id === id) return node
    const found = findItem(node.children ?? [], id)
    if (found) return found
  }
  return undefined
}

// 根据配置创建 ArcGIS 图层实例
function createLayer(item: LayerTreeItem): __esri.Layer {
  switch (item.type) {
    case 'tile':
      return new TileLayer({ id: item.id, title: item.label, url: item.url })
    case 'web-tile':
      return new WebTileLayer({ id: item.id, title: item.label, urlTemplate: item.url })
    case 'geojson':
      return new GeoJSONLayer({ id: item.id, title: item.label, url: item.url })
    case 'graphics': {
      const layer = new GraphicsLayer({ id: item.id, title: item.label })
      item.build?.(layer)
      return layer
    }
    default:
      // 类型缺失时兜底 FeatureLayer，避免上层误配导致运行时崩溃
      return new FeatureLayer({ id: item.id, title: item.label, url: item.url })
  }
}

// layerview-create 后 watch updating 驱动 loading；失败自动取消勾选并提示
function bindLoading(layer: __esri.Layer, id: string, label: string) {
  loadingMap[id] = true
  layer.on('layerview-create', (e) => {
    e.layerView.watch('updating', (updating) => {
      // 图层被隐藏时不再驱动 loading，避免隐藏层挂着永久转圈
      loadingMap[id] = layer.visible ? updating : false
    })
  })
  layer.on('layerview-create-error', () => {
    loadingMap[id] = false
    ElMessage.error(`${label} 加载失败`)
    // 失败图层从树中取消勾选（第三个参数 false 表示不联动子节点，叶子无子节点）
    treeRef.value?.setChecked(id, false, false)
    emit('layerError', id, label)
  })
}

// 供父组件显式取消/勾选某层（如外部业务控制）
function setChecked(id: string, checked: boolean) {
  treeRef.value?.setChecked(id, checked, false)
}

defineExpose({ setChecked })
</script>

<template>
  <el-tree
    ref="treeRef"
    node-key="id"
    show-checkbox
    :data="layers"
    :props="{ label: 'label', children: 'children' }"
    @check="handleCheck"
  >
    <template #default="{ data }">
      <!-- loading 转圈仅对叶子节点生效 -->
      <el-icon v-if="data.type && loadingMap[data.id]" class="mr-4px animate-spin">
        <Loading />
      </el-icon>
      <span class="truncate">{{ data.label }}</span>
    </template>
  </el-tree>
</template>
