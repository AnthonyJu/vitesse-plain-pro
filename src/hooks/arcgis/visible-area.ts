import Camera from '@arcgis/core/Camera'
import * as reactiveUtils from '@arcgis/core/core/reactiveUtils'
import Circle from '@arcgis/core/geometry/Circle'
import * as geometryEngine from '@arcgis/core/geometry/geometryEngine'
import Point from '@arcgis/core/geometry/Point'
import Polygon from '@arcgis/core/geometry/Polygon'
import Polyline from '@arcgis/core/geometry/Polyline'
import * as webMercatorUtils from '@arcgis/core/geometry/support/webMercatorUtils'
import Graphic from '@arcgis/core/Graphic'
import Ground from '@arcgis/core/Ground'
import ElevationLayer from '@arcgis/core/layers/ElevationLayer'
import Map from '@arcgis/core/Map'
import SceneView from '@arcgis/core/views/SceneView'

// ArcGIS 官方公开高程服务（全球地形）
const DEFAULT_ELEVATION_URL = 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer'
const ELEVATION_LAYER_ID = 'visible-area_elevation-layer'
// 离屏采样窗口 800×450：窗口越大每度扫描的 toMap 次数越多、整体越慢，此尺寸是参考实现验证过的平衡点
const VIEW_WIDTH = 800
const VIEW_HEIGHT = 450

export interface VisibleAreaResult {
  rings: Ref<number[][][]>
  areaSize: Ref<string>
  actualRadius: Ref<number>
  calculating: Ref<boolean>
  destroy: () => void
  getVisibleArea: (x: number, y: number, z?: number, r?: number) => Promise<boolean>
}

/**
 * 真实地形采样的视域分析：离屏 SceneView 挂官方高程服务，相机绕观测点逐度旋转，
 * 每度取屏幕射线命中地形的远点连成多边形，再与理论半径圆取交集得到真实可视范围
 * @param dev 调试模式：离屏窗口半透明可见、结果画进离屏 view、算完不自动销毁
 * @param url 高程服务地址
 */
export function useVisibleArea(dev = false, url = DEFAULT_ELEVATION_URL): VisibleAreaResult {
  let view: SceneView | null = null
  let container: HTMLDivElement | null = null
  // 高程 layerView 是否完成首次加载（地形就绪后才允许采样）
  let initialized = false

  // 当前分析的观测点参数
  let deviceX = 0
  let deviceY = 0
  let deviceZ = 0
  let deviceR = 0
  // 相机视角对应的屏幕中心像素，向上扫描的起点
  let centerScreenX = 0
  let centerScreenY = 0
  let currentHeading = 0
  let points: number[][] = []
  // getVisibleArea 的 Promise 句柄，采样完成或异常时结算
  let pending: { resolve: (ok: boolean) => void, reject: (err: unknown) => void } | null = null

  const calculating = ref(false)
  const rings = ref<number[][][]>([])
  const areaSize = ref('')
  const actualRadius = ref(0)

  // 创建离屏隐藏 SceneView 并挂高程图层，等高程就绪后自动开始采样
  function createOffscreenView() {
    container = document.createElement('div')
    container.style.position = 'fixed'
    container.style.inset = '0'
    container.style.margin = 'auto'
    container.style.width = `${VIEW_WIDTH}px`
    container.style.height = `${VIEW_HEIGHT}px`
    container.style.opacity = dev ? '0.35' : '0'
    if (dev) {
      container.style.zIndex = '10'
    }
    else {
      container.style.zIndex = '-10'
      container.style.pointerEvents = 'none'
    }
    document.body.appendChild(container)

    view = new SceneView({
      container,
      map: new Map({
        ground: new Ground({
          layers: [new ElevationLayer({ id: ELEVATION_LAYER_ID, url })],
        }),
      }),
      ui: {
        components: [],
      },
      camera: {
        position: { x: deviceX, y: deviceY, z: deviceZ },
        tilt: 0,
        heading: 0,
        fov: 120,
      },
    })

    const v = view
    v.when(() => {
      // groundView.updating 的 false 边沿驱动「采样 → 转相机 → 再采样」的逐度循环
      const handle = reactiveUtils.watch(() => v.groundView.updating, handleGroundUpdating)
      v.groundView.addHandles(handle)

      const elevationLayer = v.map.ground.layers.find(layer => layer.id === ELEVATION_LAYER_ID)
      if (!elevationLayer) return
      v.whenLayerView(elevationLayer).then((layerView) => {
        // 关键踩坑：必须等高程 layerView updating=false（地形数据真正加载完成）才能开始采样，
        // 否则 toMap 命中的是未加载地形的默认平面，结果完全失真；注册 watch 前先查一次，防秒加载时漏触发
        if (!layerView.updating && !initialized) {
          initialized = true
          setupCamera()
          return
        }
        layerView.watch('updating', (isUpdating) => {
          if (!isUpdating && !initialized) {
            initialized = true
            setupCamera()
          }
        })
      })
    })
  }

  // 相机先悬停观测点正上方取地面高程，抬高相机后放平视线（tilt=90），进入逐度采样
  function setupCamera() {
    if (!view) return
    const camera = new Camera({
      position: { x: deviceX, y: deviceY, z: deviceZ },
      tilt: 0,
      heading: 0,
      fov: 120,
    })
    view.camera = camera

    const screenCenter = view.toScreen(view.center)
    centerScreenX = screenCenter.x
    centerScreenY = screenCenter.y

    // 屏幕中心即观测点正下方地面：z 参数语义是「相对地面高度」而非绝对海拔，需用地面高程补齐
    const ground = view.toMap({ x: centerScreenX, y: centerScreenY })
    camera.position.z = (ground?.z ?? 0) + deviceZ
    camera.tilt = 90
    view.camera = camera

    calculating.value = true
  }

  // 从屏幕中心向上逐像素扫描该方位的最远可见点，返回 [lng, lat]
  function sampleFarPoint(): number[] {
    if (!view) return [deviceX, deviceY]
    let farPoint: number[] | null = null
    // 自屏幕中心向上逐像素扫描：toMap 返回 null 说明视线已离开地面（天空/超远），最后一个地面点即最远可见点
    for (let sy = centerScreenY; sy > 0; sy--) {
      const point = view.toMap({ x: centerScreenX, y: sy })
      if (!point) break
      farPoint = webMercatorUtils.xyToLngLat(point.x, point.y)
    }
    if (!farPoint) {
      // 屏幕中心本身取不到（地形数据缺失等），向下逐像素试探找第一个地面点
      for (let sy = centerScreenY; sy < VIEW_HEIGHT; sy++) {
        const point = view.toMap({ x: centerScreenX, y: sy })
        if (point) {
          farPoint = webMercatorUtils.xyToLngLat(point.x, point.y)
          break
        }
      }
    }
    // 全屏无地面点则退回观测点坐标兜底，保证该方位至少有一个顶点
    if (!farPoint) farPoint = [deviceX, deviceY]
    return farPoint
  }

  // groundView.updating=false 边沿回调：采样当前方位 → 旋转相机 → 采满 360 度后结算
  function handleGroundUpdating(updating: boolean) {
    if (updating || !calculating.value || !view) return
    try {
      points.push(sampleFarPoint())

      if (currentHeading < 360 - 1) {
        // setTimeout 让出渲染循环，等相机转向后触发下一轮 updating 边沿
        const camera = view.camera.clone()
        setTimeout(() => {
          if (!view) return
          camera.heading = currentHeading + 1
          view.camera = camera
          currentHeading++
        })
      }
      else {
        finishCalculation()
      }
    }
    catch (err) {
      calculating.value = false
      pending?.reject(err)
      pending = null
    }
  }

  // 采样完成：多边形与理论半径圆取交集得到真实可视范围，结算后销毁离屏 view
  function finishCalculation() {
    calculating.value = false
    currentHeading = 0
    try {
      // 手动闭合首尾点，不依赖引擎对非闭合 ring 的自动处理
      points.push(points[0])

      const polygon = new Polygon({ rings: [points] })
      const center = new Point({ longitude: deviceX, latitude: deviceY })
      const circle = new Circle({ center, radius: deviceR, geodesic: true })

      // 与理论半径圆相交后的 rings 即为真实可视范围
      const intersection = geometryEngine.intersect(polygon, circle) as __esri.Polygon
      if (intersection) {
        rings.value = intersection.rings
        areaSize.value = geometryEngine.geodesicArea(intersection, 'square-meters').toFixed(2)

        // 可视范围内距观测点最远顶点的测地距离即实际可视半径
        const nearPoints = geometryEngine.nearestVertices(intersection, center, deviceR, points.length)
        const farPoint = nearPoints.pop()
        if (farPoint) {
          const line = new Polyline({
            paths: [[
              [center.longitude, center.latitude],
              [farPoint.coordinate.longitude, farPoint.coordinate.latitude],
            ]],
          })
          actualRadius.value = Number(geometryEngine.geodesicLength(line, 'meters').toFixed(2))
        }
        else {
          actualRadius.value = deviceR
        }

        // dev 模式把结果画进离屏 view 便于调试观察，此时交集几何需保留
        if (dev && view) view.graphics.add(new Graphic({ geometry: intersection }))
      }

      pending?.resolve(rings.value.length > 0)
      pending = null

      // 几何用完即毁防内存增长（rings 已取出为纯数据数组）
      polygon.destroy()
      circle.destroy()
      center.destroy()
      if (!dev && intersection) intersection.destroy()
    }
    catch (err) {
      pending?.reject(err)
      pending = null
    }
    finally {
      // 算完即销毁离屏 view，防止反复分析内存持续上涨；销毁后下次分析会重新初始化（dev 模式保留供调试）
      if (!dev) destroy()
    }
  }

  // 销毁离屏 view 与容器；销毁后再次调用 getVisibleArea 会自动重建
  function destroy() {
    // 销毁时若仍有挂起的分析，直接拒绝，避免调用方永久等待
    if (pending) {
      pending.reject(new Error('离屏视图已销毁，分析中止'))
      pending = null
    }
    calculating.value = false
    view?.destroy()
    view = null
    container?.remove()
    container = null
    initialized = false
  }

  /**
   * 对指定观测点做视域分析，完成后结果写入 rings / areaSize / actualRadius
   * @param x 经度
   * @param y 纬度
   * @param z 观测高度（相对地面，米）
   * @param r 理论可视半径（米）
   */
  function getVisibleArea(x: number, y: number, z = 45, r = 1000): Promise<boolean> {
    if (calculating.value || pending) return Promise.reject(new Error('已有计算在进行，请等待完成'))

    return new Promise<boolean>((resolve, reject) => {
      deviceX = x
      deviceY = y
      deviceZ = z
      deviceR = r
      points = []
      currentHeading = 0
      rings.value = []
      areaSize.value = ''
      actualRadius.value = 0
      pending = { resolve, reject }

      // 离屏 view 已就绪则直接开始；否则重建离屏 view，等高程加载完自动开始
      if (initialized && view) setupCamera()
      else createOffscreenView()
    })
  }

  onBeforeUnmount(() => destroy())

  return {
    rings,
    areaSize,
    actualRadius,
    calculating,
    destroy,
    getVisibleArea,
  }
}
