/**
 * 将 node_modules/cesium 的静态资源同步到 public/libs/cesium
 *
 * Cesium 的 Workers/Assets/ThirdParty/Widgets 必须以真实文件的形式被运行时按
 * CESIUM_BASE_URL 加载，无法打进 bundle；手工拷贝会随 npm 包升级产生版本漂移，
 * 因此在 postinstall 阶段自动从安装的 cesium 包同步，保证引擎与资源版本一致。
 */
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const source = resolve('node_modules/cesium/Build/Cesium')
const target = resolve('public/libs/cesium')

// 未安装 cesium（如跳过依赖安装的场景）时静默跳过，不阻塞 install
if (!existsSync(source)) {
  console.warn('[sync-cesium] 未找到 node_modules/cesium/Build/Cesium，跳过同步')
  process.exit(0)
}

rmSync(target, { recursive: true, force: true })
mkdirSync(target, { recursive: true })

// 只同步 Cesium 运行时需要的四类资源，不含体积大且用不到的 Cesium.js 与文档
for (const dir of ['Workers', 'Assets', 'ThirdParty', 'Widgets']) {
  cpSync(resolve(source, dir), resolve(target, dir), { recursive: true })
}

console.log('[sync-cesium] 已同步 Cesium 静态资源 →', target)
