import type { Entity, Viewer } from 'cesium'
import {
  BoundingSphere,
  CallbackProperty,
  Cartesian2,
  Cartesian3,
  Cartesian4,
  Cartographic,
  Math as CesiumMath,
  Color,
  ComponentDatatype,
  ConstantPositionProperty,
  ConstantProperty,
  Ellipsoid,
  Geometry,
  GeometryAttribute,
  GeometryInstance,
  HeadingPitchRoll,
  Material,
  MaterialAppearance,
  Matrix3,
  Matrix4,
  Primitive,
  PrimitiveType,
  Transforms,
} from 'cesium'

interface DroneConfig {
  longitude: number
  latitude: number
  altitude: number
  heading: number
  pitch: number
  roll: number
  hfov: number
  vfov: number
}

/**
 * 无人机视频地面投影 — 投影纹理映射
 *
 * 关键设计：几何只在初始化时构建一次（无人机本地 ENU 坐标系，原点=无人机、heading=0），
 * 飞行时仅更新 Primitive.modelMatrix（平移 + 绕天轴旋转）与视频纹理，
 * 不重建几何——这是消除闪烁的根本做法（重建会导致新旧面 z-fighting 或渲染空窗）。
 *
 * 1. 本地四角：heading=0 的视锥四棱与「无人机正下方 altitude 米水平面」求交，
 *    得到固定的本地 ENU 米坐标；UV 用固定 VP 矩阵算好烘焙进 st 属性；
 * 2. 材质用 ImageType 按 st 采样视频画布，不依赖任何 czm 内部矩阵
 *    （material 片元里用 czm_inverseModelView 反算世界坐标会产生 NaN，曾导致投影整体不可见）；
 * 3. 每帧 modelMatrix = ENU→ECEF(无人机位置) × 抬升(天向) × 绕天轴旋转(-heading)。
 */
export function useDroneProjection(options: {
  viewer: Viewer
  videoElement: HTMLVideoElement
  config: DroneConfig
}) {
  const { viewer, videoElement, config } = options

  let trapezoidPrimitive: Primitive | null = null
  let frustumLines: Entity[] = []
  let outlineEntity: Entity | null = null
  let droneEntity: Entity | null = null
  let preRenderListener: (() => void) | null = null
  let cnv: HTMLCanvasElement | null = null
  let ctx: CanvasRenderingContext2D | null = null

  // 飞行参数：绕初始位置做圆周巡航
  const FLIGHT_RADIUS = 250 // 巡逻半径（米）
  const FLIGHT_PERIOD = 60 // 绕一圈秒数
  const TERRAIN_MARGIN = 3 // 贴地余量（米）
  const LINE_LIFT = 8 // 线框/轮廓在投影面之上的额外高度（米），避免共面被覆盖
  let startTime = 0

  // 无人机当前状态（preRender 每帧更新）
  let currentLng = config.longitude
  let currentLat = config.latitude
  let currentHeadingDeg = config.heading

  // 本地几何（初始化时算一次）：四角在无人机本地 ENU 系（原点=无人机，米）
  let localCorners: Cartesian3[] = []
  // 地形抬升量（天向米）；采样失败时沿用上次值，保证不插地
  let terrainLift = 0

  // ---- 无人机当前位置（时间驱动的圆周巡航） ----
  function droneState(t: number) {
    const theta = (t / FLIGHT_PERIOD) * Math.PI * 2
    // 圆周运动（米）：沿东/北方向偏移，高度恒定
    const east = FLIGHT_RADIUS * Math.cos(theta)
    const north = FLIGHT_RADIUS * Math.sin(theta)
    const lng = config.longitude + east / (111320 * Math.cos(CesiumMath.toRadians(config.latitude)))
    const lat = config.latitude + north / 111320
    // 航向跟随切线方向（从北顺时针计）
    const headingDeg = CesiumMath.toDegrees(theta) + 90
    return { lng, lat, headingDeg }
  }

  function droneCartesian(lng: number, lat: number) {
    return Cartesian3.fromDegrees(lng, lat, config.altitude)
  }

  // ---- 本地相机轴（ENU 局部系，heading=0 → look=北，pitch<0 → 俯视）----
  function localAxes() {
    const p = CesiumMath.toRadians(config.pitch)
    const r = CesiumMath.toRadians(config.roll)

    let look = new Cartesian3(0, 1, 0) // 朝北
    let right = new Cartesian3(1, 0, 0) // 朝东
    let up = new Cartesian3(0, 0, 1) // 天

    // pitch: 绕 right 轴旋转 look 与 up，p<0 使视线下倾
    const cosP = Math.cos(p)
    const sinP = Math.sin(p)
    look = new Cartesian3(
      look.x * cosP + up.x * sinP,
      look.y * cosP + up.y * sinP,
      look.z * cosP + up.z * sinP,
    )
    Cartesian3.normalize(look, look)
    up = Cartesian3.cross(right, look, new Cartesian3())
    Cartesian3.normalize(up, up)
    right = Cartesian3.cross(look, up, new Cartesian3())
    Cartesian3.normalize(right, right)

    // roll: 绕 look 轴旋转 right 与 up
    if (Math.abs(r) > 1e-10) {
      const cosR = Math.cos(r)
      const sinR = Math.sin(r)
      const r0 = right.clone()
      const u0 = up.clone()
      right = new Cartesian3(
        r0.x * cosR + u0.x * sinR,
        r0.y * cosR + u0.y * sinR,
        r0.z * cosR + u0.z * sinR,
      )
      up = new Cartesian3(
        -r0.x * sinR + u0.x * cosR,
        -r0.y * sinR + u0.y * cosR,
        -r0.z * sinR + u0.z * cosR,
      )
    }
    return { look, right, up }
  }

  // ---- 本地四角：视锥四棱与「无人机下方 altitude 米水平面」求交 ----
  // 平面近似（1km 内地球曲率误差 <0.1m），换来几何恒定 → 可只改矩阵不重建。
  function computeLocalCorners(): Cartesian3[] {
    const { look, right, up } = localAxes()
    const th = Math.tan(CesiumMath.toRadians(config.hfov) / 2)
    const tv = Math.tan(CesiumMath.toRadians(config.vfov) / 2)

    const signs = [
      { sx: -th, sy: tv }, // TL
      { sx: th, sy: tv }, // TR
      { sx: th, sy: -tv }, // BR
      { sx: -th, sy: -tv }, // BL
    ]

    return signs.map(({ sx, sy }) => {
      const dir = new Cartesian3(
        look.x + sx * right.x + sy * up.x,
        look.y + sx * right.y + sy * up.y,
        look.z + sx * right.z + sy * up.z,
      )
      Cartesian3.normalize(dir, dir)
      // 与 z = -altitude 平面求交（dir.z < 0 保证有解）
      const t = -config.altitude / dir.z
      return Cartesian3.multiplyByScalar(dir, t, new Cartesian3())
    })
  }

  // ---- 本地 VP 矩阵（原点 + heading=0），用于把四角映射成固定 UV ----
  function buildLocalVP(): Matrix4 {
    const { look, right, up } = localAxes()

    // view: world(本地 ENU) → camera，旋转为相机基的转置，平移为 0（原点即无人机）
    const rotT = Matrix3.fromRowMajorArray([
      right.x,
      right.y,
      right.z,
      up.x,
      up.y,
      up.z,
      -look.x,
      -look.y,
      -look.z,
    ])
    const view = Matrix4.fromRotationTranslation(rotT, Cartesian3.ZERO, new Matrix4())

    const vf = CesiumMath.toRadians(config.vfov)
    const hf2 = CesiumMath.toRadians(config.hfov) / 2
    const asp = Math.tan(hf2) / Math.tan(vf / 2)
    const proj = Matrix4.computePerspectiveFieldOfView(vf, asp, 1, 5e6, new Matrix4())
    return Matrix4.multiply(proj, view, new Matrix4())
  }

  function drawFrame() {
    if (!ctx || !cnv || !videoElement.videoWidth) return
    ctx.drawImage(videoElement, 0, 0, cnv.width, cnv.height)
  }

  // ---- 梯形 primitive（几何只建一次）----
  // 顶点为本地 ENU 米坐标，UV 由固定 VP 烘焙进 st 属性；
  // 材质 ImageType 按 st 采样视频画布，不依赖 czm 内部矩阵。
  function makePrimitive(corners: Cartesian3[], vp: Matrix4): Primitive {
    const N = 16 // 每边细分段数
    const positions: number[] = []
    const sts: number[] = []
    const indices: number[] = []

    const cornerUVs = corners.map((c) => {
      const clip = Matrix4.multiplyByVector(vp, new Cartesian4(c.x, c.y, c.z, 1), new Cartesian4())
      // NDC -> UV：GLSL 纹理 v 轴向下（v=0 为图像顶部），ndcV 向上为正故同向映射
      return {
        u: 0.5 + (clip.x / clip.w) * 0.5,
        v: 0.5 + (clip.y / clip.w) * 0.5,
      }
    })

    for (let j = 0; j <= N; j++) {
      const t = j / N // 沿左右边：TL->BL
      for (let i = 0; i <= N; i++) {
        const s = i / N // 沿上下边：TL->TR
        const top = Cartesian3.lerp(corners[0], corners[1], s, new Cartesian3())
        const bottom = Cartesian3.lerp(corners[3], corners[2], s, new Cartesian3())
        const pos = Cartesian3.lerp(top, bottom, t, new Cartesian3())
        positions.push(pos.x, pos.y, pos.z)

        const uvTop = {
          u: cornerUVs[0].u + (cornerUVs[1].u - cornerUVs[0].u) * s,
          v: cornerUVs[0].v + (cornerUVs[1].v - cornerUVs[0].v) * s,
        }
        const uvBottom = {
          u: cornerUVs[3].u + (cornerUVs[2].u - cornerUVs[3].u) * s,
          v: cornerUVs[3].v + (cornerUVs[2].v - cornerUVs[3].v) * s,
        }
        sts.push(uvTop.u + (uvBottom.u - uvTop.u) * t, uvTop.v + (uvBottom.v - uvTop.v) * t)
      }
    }

    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i
        const b = a + 1
        const c = a + (N + 1)
        const d = c + 1
        indices.push(a, c, b, b, c, d)
      }
    }

    // flat 材质只需要 position 与 st；normal/bitangent/tangent/color 运行时并非必填，
    // 类型定义把全量 attributes 标为必填，这里收窄断言
    const geometry = new Geometry({
      attributes: {
        position: new GeometryAttribute({
          componentDatatype: ComponentDatatype.DOUBLE,
          componentsPerAttribute: 3,
          values: positions,
        }),
        st: new GeometryAttribute({
          componentDatatype: ComponentDatatype.FLOAT,
          componentsPerAttribute: 2,
          values: new Float32Array(sts),
        }),
      } as any,
      indices: new Uint16Array(indices),
      primitiveType: PrimitiveType.TRIANGLES,
      boundingSphere: BoundingSphere.fromPoints(corners),
    })

    return new Primitive({
      geometryInstances: [new GeometryInstance({
        id: 'video-projection',
        geometry,
      })],
      appearance: new MaterialAppearance({
        flat: true,
        material: Material.fromType('Image', {
          image: cnv,
          repeat: new Cartesian2(1, 1),
        }),
        translucent: true,
      }),
      asynchronous: false,
    })
  }

  // ---- 当前无人机位置的 ENU→ECEF 矩阵 ----
  function enuToEcefMatrix(pos: Cartesian3) {
    return Transforms.eastNorthUpToFixedFrame(pos)
  }

  // ---- 当前投影变换矩阵：ENU→ECEF × 天向抬升 × 绕天轴旋转(-heading) ----
  function projectionMatrix(pos: Cartesian3, headingDeg: number) {
    const enu = enuToEcefMatrix(pos)
    const rotZ = Matrix4.fromRotationTranslation(
      Matrix3.fromRotationZ(CesiumMath.toRadians(-headingDeg)),
      Cartesian3.ZERO,
      new Matrix4(),
    )
    const lift = Matrix4.fromTranslation(new Cartesian3(0, 0, terrainLift), new Matrix4())
    // 顶点先绕天轴旋转、再天向抬升，最后 ENU→ECEF
    return Matrix4.multiply(enu, Matrix4.multiply(lift, rotZ, new Matrix4()), new Matrix4())
  }

  // ---- 世界四角（线框/轮廓与地形采样用）----
  function worldCorners(pos: Cartesian3, headingDeg: number) {
    const m = projectionMatrix(pos, headingDeg)
    return localCorners.map(c => Matrix4.multiplyByPoint(m, c, new Cartesian3()))
  }

  // 沿天向抬高一个点（线框浮在投影面之上，避免共面被覆盖）
  function liftPoint(p: Cartesian3, meters: number) {
    const carto = Ellipsoid.WGS84.cartesianToCartographic(p)
    return Ellipsoid.WGS84.cartographicToCartesian(
      new Cartographic(carto.longitude, carto.latitude, carto.height + meters),
    )
  }

  // ---- 地形抬升：贴合梯形中心的地形高度 ----
  // 取四角地形高度的中位数：投影面贴在地面附近，山丘自然遮挡它
  // （真实光影投影本就会被地形遮挡；抬到最高点反而整块浮空）。
  // 采样失败时沿用上次值；全部不可用时保持 0（无地形场景即椭球面）。
  function updateTerrainLift(corners: Cartesian3[]) {
    const hs = corners
      .map(c => viewer.scene.globe.getHeight(Ellipsoid.WGS84.cartesianToCartographic(c)))
      .filter((h): h is number => h !== undefined && Number.isFinite(h))
    if (!hs.length)
      return
    const sorted = [...hs].sort((a, b) => a - b)
    terrainLift = sorted[Math.floor(sorted.length / 2)] + TERRAIN_MARGIN
  }

  // ---- 辅助元素 ----
  // 动态线必须用 CallbackProperty：每帧新建 ConstantProperty 会持续触发 polyline 几何重建，
  // 几何永远处于重建中而无法渲染（这是「线数据正确但看不见」的根因）。
  // 回调内读取最新的无人机位置与四角，几何只构建一次。
  function makeLines(): Entity[] {
    return [0, 1, 2, 3].map(i => viewer.entities.add({
      polyline: {
        positions: new CallbackProperty(() => {
          const pos = droneCartesian(currentLng, currentLat)
          const corners = worldCorners(pos, currentHeadingDeg)
          return [pos, liftPoint(corners[i], LINE_LIFT)]
        }, false),
        material: Color.YELLOW,
        depthFailMaterial: Color.YELLOW.withAlpha(0.9),
        width: 10,
        clampToGround: false,
      },
    }))
  }
  function makeOutline(): Entity {
    return viewer.entities.add({
      polyline: {
        positions: new CallbackProperty(() => {
          const pos = droneCartesian(currentLng, currentLat)
          const corners = worldCorners(pos, currentHeadingDeg).map(c => liftPoint(c, LINE_LIFT))
          return [...corners, corners[0]]
        }, false),
        material: Color.RED,
        depthFailMaterial: Color.RED.withAlpha(0.9),
        width: 8,
        clampToGround: false,
      },
    })
  }
  function loadModel(): Entity {
    return viewer.entities.add({
      name: 'UAV',
      position: droneCartesian(currentLng, currentLat),
      orientation: Transforms.headingPitchRollQuaternion(
        droneCartesian(currentLng, currentLat),
        new HeadingPitchRoll(CesiumMath.toRadians(currentHeadingDeg), 0, 0),
      ),
      model: {
        uri: '/static/models/glb/CesiumDrone.glb',
        minimumPixelSize: 64,
        maximumScale: 20000,
      },
    })
  }

  // ---- 每帧：更新无人机位姿、投影矩阵、线框、视频纹理（几何零重建）----
  function startLoop() {
    startTime = performance.now()
    preRenderListener = () => {
      const t = (performance.now() - startTime) / 1000

      // 无人机圆周巡航
      const state = droneState(t)
      currentLng = state.lng
      currentLat = state.lat
      currentHeadingDeg = state.headingDeg
      const pos = droneCartesian(currentLng, currentLat)

      if (droneEntity) {
        droneEntity.position = new ConstantPositionProperty(pos)
        droneEntity.orientation = new ConstantProperty(
          Transforms.headingPitchRollQuaternion(
            pos,
            new HeadingPitchRoll(CesiumMath.toRadians(currentHeadingDeg), 0, 0),
          ),
        )
      }

      // 投影矩阵随飞行更新（不重建几何）
      if (trapezoidPrimitive && !trapezoidPrimitive.isDestroyed()) {
        // 先按当前 lift 取一次角点更新地形抬升，再重取角点——保证面与线用同一 lift
        updateTerrainLift(worldCorners(pos, currentHeadingDeg))
        trapezoidPrimitive.modelMatrix = projectionMatrix(pos, currentHeadingDeg)

        // 视频纹理逐帧刷新
        const mat = (trapezoidPrimitive.appearance as MaterialAppearance).material as any
        const u = mat?._uniforms?.image
        if (u?.texture?.copyFrom)
          u.texture.copyFrom({ source: cnv })
      }

      drawFrame()
    }
    viewer.scene.preRender.addEventListener(preRenderListener)
  }

  // ---- public ----
  function init() {
    cnv = document.createElement('canvas')
    cnv.width = videoElement.videoWidth || 1280
    cnv.height = videoElement.videoHeight || 720

    localCorners = computeLocalCorners()

    const pos = droneCartesian(currentLng, currentLat)

    frustumLines = makeLines()
    outlineEntity = makeOutline()
    droneEntity = loadModel()

    try {
      ctx = cnv.getContext('2d')
      drawFrame()
      trapezoidPrimitive = makePrimitive(localCorners, buildLocalVP())
      trapezoidPrimitive.modelMatrix = projectionMatrix(pos, currentHeadingDeg)
      viewer.scene.primitives.add(trapezoidPrimitive)
      startLoop()
    }
    catch (e) {
      console.warn('[drone-projection] 投影构建失败:', e)
    }
  }

  function cleanup() {
    try {
      if (viewer.isDestroyed()) return
      if (preRenderListener) viewer.scene.preRender.removeEventListener(preRenderListener)
      if (droneEntity) viewer.entities.remove(droneEntity)
      frustumLines.forEach(le => viewer.entities.remove(le))
      if (outlineEntity) viewer.entities.remove(outlineEntity)
      if (trapezoidPrimitive && !trapezoidPrimitive.isDestroyed())
        viewer.scene.primitives.remove(trapezoidPrimitive)
    }
    catch { /* HMR */ }
    preRenderListener = null
    droneEntity = null
    frustumLines = []
    outlineEntity = null
    trapezoidPrimitive = null
    cnv = null
    ctx = null
    localCorners = []
    terrainLift = 0
  }

  return { init, cleanup }
}
