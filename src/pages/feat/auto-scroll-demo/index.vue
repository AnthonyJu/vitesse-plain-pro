<template>
  <div layout-default>
    <el-card shadow="hover" header="D9 + B7 恒速自动滚动">
      <div class="flex flex-wrap items-center gap-12px">
        <span class="text-13px">速度</span>
        <el-slider v-model="scrollOptions.speed" :min="5" :max="60" :step="1" class="w-220px" />
        <span class="w-70px text-13px text-gray-500">{{ scrollOptions.speed }} px/s</span>
        <el-button type="primary" @click="startAll">
          开始
        </el-button>
        <el-button @click="stopAll">
          停止
        </el-button>
        <el-tag :type="listRunning ? 'success' : 'info'">
          列表：{{ listRunning ? '滚动中' : '已暂停' }}
        </el-tag>
        <el-tag :type="tableRunning ? 'success' : 'info'">
          表格：{{ tableRunning ? '滚动中' : '已暂停' }}
        </el-tag>
        <el-tooltip content="拖动滚动条会被判定为用户介入，暂停 4 秒后从当前位置恢复；速度改动在下一段滚动或点击「开始」后生效">
          <el-icon class="cursor-help text-gray-400">
            <i class="i-carbon-information" />
          </el-icon>
        </el-tooltip>
      </div>
    </el-card>

    <el-row :gutter="15" class="mt-15px">
      <el-col :xs="24" :md="12">
        <el-card shadow="hover" header="列表版（div 滚动）">
          <div ref="listBox" class="h-300px overflow-auto border border-#ebeef5 rounded-4px border-solid">
            <div
              v-for="item in rows"
              :key="item.id"
              class="flex items-center gap-10px border-b border-b-#ebeef5 border-b-solid px-12px py-8px text-13px"
            >
              <span class="w-28px text-gray-400">{{ item.id }}</span>
              <span class="flex-1">{{ item.name }}</span>
              <span class="w-70px text-right">{{ item.value }} ℃</span>
              <el-tag :type="STATUS_TAG[item.status]" size="small">
                {{ item.status }}
              </el-tag>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :md="12">
        <el-card shadow="hover" header="表格版（el-table）">
          <div ref="tableBox">
            <el-table :data="rows" height="300" size="small" border>
              <el-table-column prop="id" label="编号" width="70" />
              <el-table-column prop="name" label="监测点" min-width="120" />
              <el-table-column prop="value" label="温度" width="90" />
              <el-table-column label="状态" width="90">
                <template #default="{ row }">
                  <el-tag :type="tagType(row.status)" size="small">
                    {{ row.status }}
                  </el-tag>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { useAutoScroll } from '@/hooks/use-auto-scroll'

interface DemoRow {
  id: number
  name: string
  value: number
  status: '正常' | '告警' | '离线'
}

const STATUS_LIST = ['正常', '告警', '离线'] as const
const STATUS_TAG: Record<DemoRow['status'], 'success' | 'warning' | 'info'> = {
  正常: 'success',
  告警: 'warning',
  离线: 'info',
}

// 60 行 mock 数据，保证列表和表格都超出 300px 容器高度
const rows: DemoRow[] = Array.from({ length: 60 }, (_, index) => ({
  id: index + 1,
  name: `监测点 ${String(index + 1).padStart(2, '0')}`,
  value: Number((20 + Math.sin(index / 3) * 8).toFixed(1)),
  status: STATUS_LIST[index % STATUS_LIST.length],
}))

const listBox = ref<HTMLElement | null>(null)
const tableBox = ref<HTMLElement | null>(null)

// 两个滚动区共享同一份配置，滑块改速度后下一段滚动生效
const scrollOptions = reactive({ speed: 40 })

const listScroll = useAutoScroll(() => listBox.value, scrollOptions)
// el-table 的滚动容器在 .el-scrollbar__wrap 上，与老版 el-table-scroll 的取法一致
const tableScroll = useAutoScroll(
  () => tableBox.value?.querySelector<HTMLElement>('.el-scrollbar__wrap') ?? null,
  scrollOptions,
)

// hook 挂载 1.2 秒后自动开始，状态初始按滚动中展示
const listRunning = ref(true)
const tableRunning = ref(true)

// 表格插槽里的 row 是 any，用函数收窄索引，避免模板里直接索引报隐式 any
function tagType(status: DemoRow['status']) {
  return STATUS_TAG[status]
}

// 同时启动列表和表格，start 会从顶部重新开始
function startAll() {
  listScroll.start()
  tableScroll.start()
  listRunning.value = true
  tableRunning.value = true
}

// 同时停止列表和表格，保留当前位置直到下次开始
function stopAll() {
  listScroll.stop()
  tableScroll.stop()
  listRunning.value = false
  tableRunning.value = false
}
</script>
