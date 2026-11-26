import Map from '@arcgis/core/Map'
import MapView from '@arcgis/core/views/MapView'
import SceneView from '@arcgis/core/views/SceneView'
import ScaleBar from '@arcgis/core/widgets/ScaleBar'
import Zoom from '@arcgis/core/widgets/Zoom'
import { computed, shallowRef } from 'vue'

export type DualViewMode = '2d' | '3d'

export interface DualViewOptions {
  /** 2D 容器 id */
  container2d: string
  /** 3D 容器 id */
  container3d: string
  /** 中心点 [lng, lat] */
  center?: [number, number]
  /** 初始 zoom */
  zoom?: number
  /** 3D 初始倾角 */
  tilt?: number
  /** 初始视图模式 */
  mode?: DualViewMode
}

/**
 * 2D/3D 双视图底座：一个 Map 同时挂 MapView 与 SceneView，图层共享自动同步。
 *
 * 设计要点（源自 jinan_tianqiao 项目踩坑）：
 * - 用 Proxy 代理 activeView：消费方拿到的对象随模式切换自动转发到当前激活视图，
 *   绕开直接引用 ArcGIS Accessor 实例切换后引用失效的问题
 * - 切换前必须先 clone center/zoom，container 置空后 zoom 会变 -1
 * - 非激活视图 container 置 null，ArcGIS 自动暂停其渲染循环，不占 GPU
 */
export function useArcgisDualView(options: DualViewOptions) {
  const {
    container2d,
    container3d,
    center = [120.38, 36.06],
    zoom = 13,
    tilt = 0,
    mode: initialMode = '2d',
  } = options

  const map = new Map({ basemap: 'satellite' })

  const mapView = new MapView({
    map,
    zoom,
    center,
    ui: { components: [] },
    popupEnabled: false,
    container: document.getElementById(container2d) as HTMLDivElement,
  })
  mapView.ui.add(new Zoom({ view: mapView }), 'bottom-right')
  mapView.ui.add(new ScaleBar({ view: mapView, unit: 'metric' }), 'bottom-right')

  const sceneView = new SceneView({
    map,
    camera: {
      position: { x: center[0], y: center[1], z: 5000 },
      tilt,
      heading: 0,
      fov: 75,
    },
    ui: { components: [] },
    popupEnabled: false,
    container: document.getElementById(container3d) as HTMLDivElement,
  })
  sceneView.ui.add(new Zoom({ view: sceneView }), 'bottom-right')

  const mode = shallowRef<DualViewMode>(initialMode)

  // 激活视图代理：属性读取与方法调用转发到当前模式对应的视图
  const activeView = computed(() => (mode.value === '3d' ? sceneView : mapView))
  const arcView = new Proxy({} as MapView | SceneView, {
    get(_, prop) {
      const v = activeView.value as any
      const val = v[prop]
      return typeof val === 'function' ? val.bind(v) : val
    },
  })

  /** 切换 2D/3D：相机位置同步 + 非激活视图挂载切换 */
  function switchMode(next: DualViewMode) {
    if (mode.value === next) return
    if (next === '2d') {
      // 先取相机再卸载源视图：container 置空后 zoom 会变为 -1
      const c = sceneView.center.clone()
      const z = sceneView.zoom
      ;(sceneView as any).container = null
      mapView.container = document.getElementById(container2d) as HTMLDivElement
      mapView.goTo({ center: c, zoom: sceneView.zoom > -1 ? z : undefined }, { duration: 0 })
    }
    else {
      const c = mapView.center.clone()
      ;(mapView as any).container = null
      sceneView.container = document.getElementById(container3d) as HTMLDivElement
      sceneView.goTo(
        {
          position: { x: c.longitude, y: c.latitude, z: 5000 },
          heading: 0,
          tilt,
        },
        { duration: 0 },
      )
    }
    mode.value = next
  }

  /** 组件卸载时销毁双视图与地图，防止残留 */
  function destroy() {
    mapView.destroy()
    sceneView.destroy()
    map.destroy()
  }

  return {
    map,
    mapView,
    sceneView,
    /** 代理视图：随模式切换自动转发，业务代码统一用它 */
    arcView,
    mode,
    switchMode,
    destroy,
  }
}
