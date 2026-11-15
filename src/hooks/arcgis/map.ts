import esriConfig from '@arcgis/core/config'
import Map from '@arcgis/core/Map'
import MapView from '@arcgis/core/views/MapView'
import SceneView from '@arcgis/core/views/SceneView'
import ScaleBar from '@arcgis/core/widgets/ScaleBar'
import Zoom from '@arcgis/core/widgets/Zoom'
import '@arcgis/core/assets/esri/themes/light/main.css'

// @arcgis/core 默认把 assets 指向官方 CDN（js.arcgis.com），内网部署会缺失符号图标等资源；
// 指向 postinstall 同步到 public 的本地资源，版本随 npm 包自动对齐
esriConfig.assetsPath = './libs/arcgis/assets/'

export function useArcgis(container: string) {
  const map = new Map({
    basemap: 'satellite',
  })
  const view = new MapView({
    zoom: 13,
    center: [120.38, 36.06],
    ui: {
      components: [],
    },
    popupEnabled: false,
  })

  view.ui.add(new Zoom({ view }), 'bottom-right')
  view.ui.add(new ScaleBar({ view, unit: 'metric' }), 'bottom-right')

  onMounted(() => {
    view.map = map
    view.container = document.getElementById(container) as HTMLDivElement
  })

  return {
    map,
    view,
  }
}

export function useArcgis3D(container: string) {
  const map = new Map({
    basemap: 'satellite',
    ground: 'world-elevation',
  })
  const view = new SceneView({
    camera: {
      position: {
        x: 120.38,
        y: 36.06,
        z: 2000,
      },
      tilt: 0,
      fov: 75,
      heading: 0,
    },
    ui: {
      components: [],
    },
  })

  view.ui.add(new Zoom({ view }), 'bottom-right')

  onMounted(() => {
    view.map = map
    view.container = document.getElementById(container) as HTMLDivElement
  })

  return {
    map,
    view,
  }
}
