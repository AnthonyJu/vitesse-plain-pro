<template>
  <div layout-default>
    <el-card shadow="hover" header="文件上传组件">
      <UploadFile :upload-props="uploadProps" @file-submit="submitResult" />
    </el-card>
  </div>
</template>

<script setup lang='ts'>
// 上传组件的提交回调：演示场景下用消息提示代替真实上传接口
const uploadProps = {
  action: '',
  headers: {},
  multiple: true,
  autoUpload: false,
  showFileList: false,
}

function submitResult(file: any) {
  ElMessage.success(`文件「${file?.name ?? file}」已提交（演示）`)
}
</script>
