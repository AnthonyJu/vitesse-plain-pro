import type { Entity, Viewer } from 'cesium'
import {
  BoundingSphere,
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
  IntersectionTests,
  Material,
  MaterialAppearance,
  Matrix3,
  Matrix4,
  Primitive,
  PrimitiveType,
  Ray,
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
 * 将无人机视频画面按视锥透视投影贴到地面，且投影随无人机飞行动态跟随：
 * 1. 相机在 ENU 局部系按欧拉角构造相机轴，经 eastNorthUpToFixedFrame 变换到 ECEF；
 * 2. 四条视锥棱与椭球求交得到地面四角，按 globe.getHeight 抬升贴住高程；
 * 3. 四角过无人机相机 VP 矩阵得到视频 UV，UV 烘焙进自定义三角网格的 st 属性，
 *    材质用 ImageType 按 st 采样视频画布；
 * 4. preRender 每帧更新无人机位置与视频纹理，节流 500ms 重建投影几何跟随飞行。
 * 注意：不可用 Matrix4 构造函数手写 view 矩阵（构造与 multiplyByVector 主序组合等价转置），
 * 也不可在 material 片元里用 czm_inverseModelView 反算世界坐标（会产生 NaN，两者都曾导致投影不可见）。
 */
export function useDroneProjection(options: {
  viewer: Viewer
  videoElement: HTMLVideoElement
  config: DroneConfig
}) {
  const { viewer, videoElement, config } = options

  let trapezoidPrimitive: Primitive | null = null
  let oldPrimitive: Primitive | null = null // 待销毁的上一代 primitive（新代 ready 后移除，消除闪烁）
  let frustumLines: Entity[] = []
  let outlineEntity: Entity | null = null
  let droneEntity: Entity | null = null
  let preRenderListener: (() => void) | null = null
  let cnv: HTMLCanvasElement | null = null
  let ctx: CanvasRenderingContext2D | null = null

  // 飞行参数：绕初始位置做圆周巡航
  const FLIGHT_RADIUS = 250 // 巡逻半径（米）
  const FLIGHT_PERIOD = 60 // 绕一圈秒数
  const PROJ_UPDATE_INTERVAL = 800 // 投影重建节流（毫秒）
  let startTime = 0
  let lastProjUpdate = 0

  // 上一次成功采样的四角椭球高（无人机移动后新位置瓦片未就绪时沿用，
  // 避免个别角回退到椭球面 0 插进山体）
  let lastCornerHeights: number[] | null = null

  // 无人机当前状态（preRender 每帧更新）
  let currentLng = config.longitude
  let currentLat = config.latitude
  let currentHeadingDeg = config.heading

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

  // ---- 手工构造 camera 坐标系 (heading → pitch → roll) ----
  // 轴向量先在无人机位置的 ENU 局部系（E=东, N=北, U=天）里按欧拉角构造，
  // 再经 ENU→ECEF 旋转矩阵变换到世界系。注意不能把 ENU 基向量直接当 ECEF 用——
  // ECEF 的 z 轴指向北极而非「天上」，直接混用会导致视锥体四棱大部分打向天空或远端。
  function cameraAxes(pos: Cartesian3, headingDeg: number) {
    const enuRotation = Matrix4.getRotation(
      Transforms.eastNorthUpToFixedFrame(pos),
      new Matrix3(),
    )
    const enuToEcef = (v: Cartesian3) => Matrix3.multiplyByVector(enuRotation, v, new Cartesian3())

    const h = CesiumMath.toRadians(headingDeg)
    const p = CesiumMath.toRadians(config.pitch)
    const r = CesiumMath.toRadians(config.roll)

    // 1. heading: 绕 U 轴旋转, h=0 → look=North
    const cosH = Math.cos(h)
    const sinH = Math.sin(h)
    let look = new Cartesian3(sinH, cosH, 0) // 水平面内的朝向
    // right = look 在水平面的右方
    let right = new Cartesian3(cosH, -sinH, 0)
    // up 不动 (still ENU up)
    let up = new Cartesian3(0, 0, 1)

    // 2. pitch: 绕 right 轴旋转 look 和 up
    //    p<0 → nose down → look 下倾
    const cosP = Math.cos(p)
    const sinP = Math.sin(p)
    look = new Cartesian3(
      look.x * cosP + up.x * sinP,
      look.y * cosP + up.y * sinP,
      look.z * cosP + up.z * sinP,
    )
    // up 更新: right×look 得到新的垂直方向
    Cartesian3.normalize(look, look)
    up = Cartesian3.cross(right, look, new Cartesian3())
    Cartesian3.normalize(up, up)
    // right 纠正: up×look 保证正交
    right = Cartesian3.cross(look, up, new Cartesian3())
    Cartesian3.normalize(right, right)

    // 3. roll: 绕 look 轴旋转 right 和 up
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

    // 4. ENU 局部系 → ECEF 世界系
    return {
      look: enuToEcef(look),
      right: enuToEcef(right),
      up: enuToEcef(up),
    }
  }

  // ---- 视锥体地面交点 ----
  function computeCorners(pos: Cartesian3, headingDeg: number): Cartesian3[] {
    const { look, right, up } = cameraAxes(pos, headingDeg)
    const e = Ellipsoid.WGS84
    const th = Math.tan(CesiumMath.toRadians(config.hfov) / 2)
    const tv = Math.tan(CesiumMath.toRadians(config.vfov) / 2)

    // 四条棱: look +- th*right +- tv*up
    const signs = [
      { sx: -th, sy: tv }, // TL
      { sx: th, sy: tv }, // TR
      { sx: th, sy: -tv }, // BR
      { sx: -th, sy: -tv }, // BL
    ]

    return signs.map(({ sx, sy }) => {
      const rx = Cartesian3.multiplyByScalar(right, sx, new Cartesian3())
      const uy = Cartesian3.multiplyByScalar(up, sy, new Cartesian3())
      const dir = Cartesian3.add(look, rx, new Cartesian3())
      Cartesian3.add(dir, uy, dir)
      Cartesian3.normalize(dir, dir)

      const ray = new Ray(pos, dir)
      const iv = IntersectionTests.rayEllipsoid(ray, e)
      if (iv && iv.start >= 0)
        return Ray.getPoint(ray, iv.start)

      // 未命中椭球：球面近似
      const n = Cartesian3.normalize(ray.origin, new Cartesian3())
      const d = Cartesian3.dot(ray.direction, n)
      if (Math.abs(d) < 1e-8)
        return ray.origin
      return Ray.getPoint(ray, Math.max(0, -Cartesian3.dot(ray.origin, n) / d))
    })
  }

  // ---- 四角贴地形：globe.getHeight 同步取已加载瓦片的高程，失败返回 undefined ----
  // 保守策略：全部角都拿到高度才应用；任一角失败则沿用上一组高度（按角点的
  // 经纬度重算），保证梯形永远浮在高程之上，绝不插进山体。
  const TERRAIN_MARGIN = 3 // 贴地余量（米）
  function liftCorners(corners: Cartesian3[]) {
    const cartos = corners.map(c => Ellipsoid.WGS84.cartesianToCartographic(c))
    const hs = cartos.map(carto => viewer.scene.globe.getHeight(carto))

    const usable = hs.every(h => h !== undefined && Number.isFinite(h))
    if (usable) {
      lastCornerHeights = hs as number[]
    }
    else if (!lastCornerHeights || lastCornerHeights.length !== corners.length) {
      return // 从未成功过（初始瓦片未就绪），保持椭球面位置
    }

    const src = usable ? (hs as number[]) : lastCornerHeights
    const lifted = corners.map((c, i) => {
      return Ellipsoid.WGS84.cartographicToCartesian(
        new Cartographic(cartos[i].longitude, cartos[i].latitude, src[i] + TERRAIN_MARGIN),
      )
    })
    corners.splice(0, corners.length, ...lifted)
  }

  // ---- VP 矩阵 (UV 烘焙用) ----
  function buildVP(pos: Cartesian3, headingDeg: number): Matrix4 {
    const { look, right, up } = cameraAxes(pos, headingDeg)

    // view: world(ECEF) → camera，旋转为相机基的转置（行 = 相机轴），
    // 平移 = -Rᵀ·dronePos。经验证 view(无人机前方 700m 点) = (0,0,-700) 符合 OpenGL 惯例。
    // 注意不能用 Matrix4 构造函数手写 16 个数——构造与 multiplyByVector 的主序约定
    // 在此处组合等价于一次转置，是本功能曾「完全不可见」的根因之一。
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
    const trans = Cartesian3.multiplyByScalar(
      Matrix3.multiplyByVector(rotT, pos, new Cartesian3()),
      -1,
      new Cartesian3(),
    )
    const view = Matrix4.fromRotationTranslation(rotT, trans, new Matrix4())

    const vf = CesiumMath.toRadians(config.vfov)
    const hf2 = CesiumMath.toRadians(config.hfov) / 2
    const asp = Math.tan(hf2) / Math.tan(vf / 2)
    const proj = Matrix4.computePerspectiveFieldOfView(
      vf,
      asp,
      1,
      5e6,
      new Matrix4(),
    )
    return Matrix4.multiply(proj, view, new Matrix4())
  }

  function drawFrame() {
    if (!ctx || !cnv || !videoElement.videoWidth) return
    ctx.drawImage(videoElement, 0, 0, cnv.width, cnv.height)
  }

  // ---- 梯形 primitive（UV 烘焙进几何体）----
  // 梯形细分为三角网格，每个顶点的视频 UV 在 JS 侧用 VP 矩阵算好存进 st 属性，
  // 材质用官方 ImageType 按 st 采样——不依赖任何 czm 内部矩阵，规避 material 阶段
  // czm_inverseModelView 产生 NaN/错误坐标的问题（该问题曾导致投影整体不可见）。
  // 无人机飞行时整体重建（节流 500ms），Primitive 可直接销毁重建。
  function makePrimitive(corners: Cartesian3[], vp: Matrix4): Primitive {
    // 四角顺序 TL, TR, BR, BL；用双线性插值把 (i, j) 网格点参数化为角点组合
    const N = 16 // 每边细分段数
    const positions: number[] = []
    const sts: number[] = []
    const indices: number[] = []

    const cornerUVs = corners.map((c) => {
      const clip = Matrix4.multiplyByVector(vp, new Cartesian4(c.x, c.y, c.z, 1), new Cartesian4())
      // NDC -> UV：先归一到 [0,1]，再做镜像校正（画面水平方向与投影面东西向相反）
      const ndcU = clip.x / clip.w
      const ndcV = clip.y / clip.w
      // NDC -> UV：归一到 [0,1]。GLSL 纹理 v 轴向下（v=0 为图像顶部），
      // ndcV 向上为正，故 v 与 ndcV 同向映射；画面左右与投影面东西向一致，u 不镜像
      return {
        u: 0.5 + ndcU * 0.5,
        v: 0.5 + ndcV * 0.5,
      }
    })

    for (let j = 0; j <= N; j++) {
      const t = j / N // 沿左右边：TL->BL
      for (let i = 0; i <= N; i++) {
        const s = i / N // 沿上下边：TL->TR
        // 双线性插值位置
        const top = Cartesian3.lerp(corners[0], corners[1], s, new Cartesian3())
        const bottom = Cartesian3.lerp(corners[3], corners[2], s, new Cartesian3())
        const pos = Cartesian3.lerp(top, bottom, t, new Cartesian3())
        positions.push(pos.x, pos.y, pos.z)
        // 双线性插值 UV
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

  // ---- 辅助元素 ----
  function makeLines(corners: Cartesian3[]): Entity[] {
    return corners.map(c => viewer.entities.add({
      polyline: {
        positions: [droneCartesian(currentLng, currentLat), c],
        material: Color.YELLOW,
        width: 2,
        clampToGround: false,
      },
    }))
  }
  function makeOutline(corners: Cartesian3[]): Entity {
    return viewer.entities.add({
      polyline: {
        positions: [...corners, corners[0]],
        material: Color.RED,
        width: 2,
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

  // ---- 投影跟随无人机：重算四角贴地形、更新线框/轮廓、重建投影网格 ----
  function updateProjection() {
    const pos = droneCartesian(currentLng, currentLat)
    const corners = computeCorners(pos, currentHeadingDeg)
    liftCorners(corners)

    // 更新线框与轮廓（动态赋值需 ConstantProperty 包装）
    frustumLines.forEach((line, i) => {
      line.polyline!.positions = new ConstantProperty([pos, corners[i]])
    })
    outlineEntity!.polyline!.positions = new ConstantProperty([...corners, corners[0]])

    // 先建新代 primitive，其 ready 后在 preRender 里移除旧代——
    // 避免「销毁旧 → 下帧才有新」之间的渲染空窗（这是投影闪烁的根因）
    if (trapezoidPrimitive && !trapezoidPrimitive.isDestroyed())
      oldPrimitive = trapezoidPrimitive
    trapezoidPrimitive = makePrimitive(corners, buildVP(pos, currentHeadingDeg))
    viewer.scene.primitives.add(trapezoidPrimitive)
  }

  // ---- 每帧更新：无人机飞行、视频纹理；节流重建投影几何 ----
  function startLoop() {
    startTime = performance.now()
    preRenderListener = () => {
      const now = performance.now()
      const t = (now - startTime) / 1000

      // 无人机圆周巡航（每帧）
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

      drawFrame()
      // 旧代投影 primitive ready 后移除（与新代共存期间画面无空窗，消除闪烁）
      if (oldPrimitive) {
        if (!oldPrimitive.isDestroyed() && oldPrimitive.ready) {
          viewer.scene.primitives.remove(oldPrimitive)
          oldPrimitive = null
        }
      }
      if (!trapezoidPrimitive || trapezoidPrimitive.isDestroyed() || !cnv) return
      const mat = (trapezoidPrimitive.appearance as MaterialAppearance).material as any
      const u = mat?._uniforms?.image
      if (u?.texture?.copyFrom) {
        u.texture.copyFrom({ source: cnv })
      }

      // 投影几何节流重建（跟随飞行 + 贴地形）
      if (now - lastProjUpdate > PROJ_UPDATE_INTERVAL) {
        lastProjUpdate = now
        try {
          updateProjection()
        }
        catch { // 地形瓦片未就绪等瞬态失败，下个节流周期重试
        }
      }
    }
    viewer.scene.preRender.addEventListener(preRenderListener)
  }

  // ---- public ----
  function init() {
    cnv = document.createElement('canvas')
    cnv.width = videoElement.videoWidth || 1280
    cnv.height = videoElement.videoHeight || 720

    // 初始投影（椭圆面位置即可，节流循环会很快用 getHeight 抬升贴高程）
    const pos = droneCartesian(currentLng, currentLat)
    const corners = computeCorners(pos, currentHeadingDeg)
    liftCorners(corners)

    frustumLines = makeLines(corners)
    outlineEntity = makeOutline(corners)
    droneEntity = loadModel()

    try {
      ctx = cnv.getContext('2d')
      drawFrame()
      trapezoidPrimitive = makePrimitive(corners, buildVP(pos, currentHeadingDeg))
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
      if (oldPrimitive && !oldPrimitive.isDestroyed())
        viewer.scene.primitives.remove(oldPrimitive)
      if (trapezoidPrimitive && !trapezoidPrimitive.isDestroyed())
        viewer.scene.primitives.remove(trapezoidPrimitive)
    }
    catch { /* HMR */ }
    preRenderListener = null
    droneEntity = null
    frustumLines = []
    outlineEntity = null
    oldPrimitive = null
    trapezoidPrimitive = null
    cnv = null
    ctx = null
  }

  return { init, cleanup }
}
