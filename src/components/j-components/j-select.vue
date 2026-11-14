<!-- 仅适用于 multiple -->
<template>
  <el-select v-model="value" placeholder="请选择" v-bind="$attrs" multiple>
    <el-option
      v-for="item in options"
      :key="item.label"
      :label="item.label"
      :value="item.value"
    />
  </el-select>
</template>

<script setup lang='ts'>
// 不 extends SelectProps：element-plus 2.14 的 SelectProps 自带 options 属性（宽泛联合类型），
// 会覆盖本地 options 的精确类型；el-select 其余 props 由模板里的 v-bind="$attrs" 透传
interface Props {
  options: SelectOptionItem[]
  separator?: string
}

const { separator = ',' } = defineProps<Props>()

const bindValue = defineModel<string>({ default: '' })

const initValue = returnValue(bindValue.value)

const value = ref(initValue)

watch(bindValue, (val) => {
  if (val) value.value = returnValue(val)
  else value.value = []
})

watch(value, handleChange)

function returnValue(val: string) {
  return val.split(separator).filter(Boolean)
}

function handleChange(val: string[]) {
  bindValue.value = val.join(separator)
}
</script>
