/**
 * 将 GIS 库（Cesium / ArcGIS）随包分发的静态资源同步到 public/libs
 *
 * 这两个库的 Workers/字体/符号图标等必须以真实文件的形式被运行时按 URL 加载，
 * 无法打进 bundle；且它们的默认配置指向官方 CDN（内网部署会缺失）。
 * 在 postinstall 阶段从安装的 npm 包自动同步，保证引擎与资源版本一致、离线可用。
 */
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const targets = [
  // Cesium：Workers/Assets/ThirdParty/Widgets 由 CESIUM_BASE_URL('./libs/cesium/') 加载
  {
    source: 'node_modules/cesium/Build/Cesium',
    target: 'public/libs/cesium',
    dirs: ['Workers', 'Assets', 'ThirdParty', 'Widgets'],
  },
  // ArcGIS：assets 目录由 esriConfig.assetsPath('./libs/arcgis/assets/') 加载
  {
    source: 'node_modules/@arcgis/core/assets',
    target: 'public/libs/arcgis/assets',
    dirs: null, // 整目录同步
  },
]

for (const { source, target, dirs } of targets) {
  const src = resolve(source)

  // 未安装对应包（如临时移除）时静默跳过，不阻塞 install
  if (!existsSync(src)) {
    console.warn(`[sync-gis-assets] 未找到 ${source}，跳过`)
    continue
  }

  const dest = resolve(target)
  rmSync(dest, { recursive: true, force: true })
  mkdirSync(dest, { recursive: true })

  if (dirs) {
    for (const dir of dirs) cpSync(resolve(src, dir), resolve(dest, dir), { recursive: true })
  }
  else {
    cpSync(src, dest, { recursive: true })
  }

  console.log(`[sync-gis-assets] 已同步 ${source} → ${target}`)
}
