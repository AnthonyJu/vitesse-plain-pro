import * as cesium from 'cesium'

declare global {
  interface AnyObject {
    [key: string]: unknown
  }

  interface Res<T> {
    status: number
    message?: string
    data: T
  }

  // vite-plugin-cesium 以 CDN 全局脚本方式注入，页面代码直接使用全局 Cesium
  // 通过全局命名空间别名同时暴露 Cesium 的运行时值与类型（Cesium.Camera 值、Cesium.Cartesian3 类型）
  export import Cesium = cesium
}
