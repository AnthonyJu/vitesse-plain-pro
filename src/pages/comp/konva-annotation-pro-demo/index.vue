<template>
  <div layout-default>
    <el-card shadow="hover" header="Konva 标注增强版">
      <div class="flex flex-wrap items-start gap-15px">
        <!-- 左侧工具：绘制类工具按当前 tool 高亮，操作类按钮直接调用组件实例方法 -->
        <div class="tool-buttons w-120px flex flex-col gap-8px">
          <el-button :type="currentTool === 'select' ? 'primary' : 'default'" @click="konvaRef?.enableSelect()">
            选择模式
          </el-button>
          <el-button :type="currentTool === 'point' ? 'primary' : 'default'" @click="konvaRef?.enableDrawPoint()">
            画点
          </el-button>
          <el-button :type="currentTool === 'line' ? 'primary' : 'default'" @click="konvaRef?.enableDrawLine()">
            画线
          </el-button>
          <el-button :type="currentTool === 'rect' ? 'primary' : 'default'" @click="konvaRef?.enableDrawRect()">
            画矩形
          </el-button>
          <el-button :type="currentTool === 'circle' ? 'primary' : 'default'" @click="konvaRef?.enableDrawCircle()">
            画圆
          </el-button>
          <el-button :type="currentTool === 'polygon' ? 'primary' : 'default'" @click="konvaRef?.enableDrawPolygon()">
            画多边形
          </el-button>
          <el-button :disabled="!selectedId" @click="konvaRef?.removeSelected()">
            删除选中
          </el-button>
          <el-button @click="konvaRef?.clear()">
            清空
          </el-button>
          <el-button @click="konvaRef?.resetView()">
            重置视图
          </el-button>
          <el-button type="success" @click="exportPng">
            导出 PNG
          </el-button>
        </div>

        <!-- 中间画布：外层限定尺寸，组件内部 stage 以 props 尺寸初始化 -->
        <div class="canvas-box" :style="{ width: `${CANVAS_WIDTH}px`, height: `${CANVAS_HEIGHT}px` }">
          <KonvaAnnotationPro
            ref="konvaRef"
            :width="CANVAS_WIDTH"
            :height="CANVAS_HEIGHT"
            @change="handleChange"
            @select="handleSelect"
          />
        </div>

        <!-- 右侧状态：tool / scale 直接读组件暴露的响应式值，形状数据统一走 getShapes() -->
        <div class="min-w-280px flex-1">
          <dl class="grid grid-cols-[auto_1fr] m-0 gap-x-12px gap-y-6px text-13px leading-20px">
            <dt class="text-$el-text-color-secondary">
              当前工具
            </dt>
            <dd class="m-0">
              {{ TOOL_LABELS[currentTool] }}（{{ currentTool }}）
            </dd>
            <dt class="text-$el-text-color-secondary">
              缩放比例
            </dt>
            <dd class="m-0">
              {{ currentScale }}%
            </dd>
            <dt class="text-$el-text-color-secondary">
              选中 id
            </dt>
            <dd class="m-0 break-all">
              {{ selectedId || '无' }}
            </dd>
            <dt class="text-$el-text-color-secondary">
              形状数量
            </dt>
            <dd class="m-0">
              {{ shapes.length }}
            </dd>
          </dl>

          <div class="mb-4px mt-12px text-13px font-500">
            形状 JSON（getShapes 归一化坐标）
          </div>
          <pre class="shape-json">{{ shapeJson }}</pre>

          <!-- 导出结果用下载链接承接 getDataURL 的 base64，避免把超长 dataURL 直接印在页面上 -->
          <div v-if="pngUrl" class="mt-10px text-13px">
            <a :href="pngUrl" download="konva-annotation.png" class="text-$el-color-primary hover:underline">
              点击下载导出的 PNG
            </a>
            <img
              :src="pngUrl"
              alt="导出预览"
              class="mt-6px max-h-120px border-1px border-$el-border-color-lighter border-solid"
            >
          </div>
        </div>
      </div>
    </el-card>

    <el-card shadow="hover" header="操作方式" class="mt-15px">
      <ul class="m-0 pl-20px text-13px leading-28px">
        <li>滚轮缩放：以光标为锚点，光标下的图像内容保持不动</li>
        <li>平移：按住空格 + 左键拖拽，或按住鼠标中键拖拽</li>
        <li>绘制：选择对应工具后在图上操作；画线 / 矩形 / 圆是按住拖拽，画点单击即可</li>
        <li>画多边形：逐点单击落点，点回起点或双击完成闭合</li>
        <li>编辑：切到「选择模式」后点选形状即可拖动；矩形会出现 8 点变换手柄</li>
        <li>多边形顶点：选中后拖动白色手柄改顶点，双击手柄删除该顶点（至少保留 3 个）</li>
        <li>Delete / Backspace 删除选中形状，Esc 取消选中（绘制中按 Esc 直接回到选择模式）</li>
      </ul>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import type { ExportedShape, ToolType } from '@/components/konva-annotation-pro/geometry'
import leaferBg from '@/assets/leafer.jpg'

// 画布尺寸即组件 stage 尺寸；底图按自身原始尺寸作为逻辑坐标系，缩放平移由组件内部处理
const CANVAS_WIDTH = 640
const CANVAS_HEIGHT = 480

const TOOL_LABELS: Record<ToolType, string> = {
  select: '选择',
  point: '点',
  line: '线',
  rect: '矩形',
  circle: '圆',
  polygon: '多边形',
}

const konvaRef = useTemplateRef<InstanceType<typeof KonvaAnnotationPro>>('konvaRef')

// 组件通过 defineExpose 暴露的 tool / scale 是 ref，经公共实例访问时已自动解包
const currentTool = computed<ToolType>(() => konvaRef.value?.tool ?? 'select')
const currentScale = computed(() => Math.round((konvaRef.value?.scale ?? 1) * 100))

const shapes = ref<ExportedShape[]>([])
const selectedId = ref<string | null>(null)
const pngUrl = ref('')

const shapeJson = computed(() => JSON.stringify(shapes.value, null, 2))

// change 事件已带归一化数据，但以 getShapes() 为准，保证展示与组件内部状态完全一致
function handleChange() {
  shapes.value = konvaRef.value?.getShapes() ?? []
}

function handleSelect(id: string | null) {
  selectedId.value = id
}

/**
 * 导出当前画布：dataURL 直接挂到 a[download] 上即可下载。
 * 组件带背景图，导出内容与画布所见一致。
 */
function exportPng() {
  pngUrl.value = konvaRef.value?.getDataURL() ?? ''
}

onMounted(() => {
  konvaRef.value?.addBg(leaferBg)
})
</script>

<style lang="scss" scoped>
// Element Plus 默认给相邻按钮加 margin-left，纵向排列时会把按钮挤偏
.tool-buttons .el-button + .el-button {
  margin-left: 0;
}

// 用 inset 阴影画边框而不是 border：不占布局尺寸，画布严格保持 640×480
.canvas-box {
  flex: none;
  background: var(--el-fill-color-lighter);
  box-shadow: inset 0 0 0 1px var(--el-border-color-lighter);
}

.shape-json {
  max-height: 320px;
  padding: 8px;
  margin: 0;
  overflow: auto;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  line-height: 18px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-lighter);
  border-radius: 4px;
}
</style>
