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
  Ellipsoid,
  Geometry,
  GeometryAttribute,
  GeometryInstance,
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
 * 将无人机视频画面按视锥透视投影贴到地面：
 * 1. cameraAxes 在 ENU 局部系按欧拉角构造相机轴，经 eastNorthUpToFixedFrame 变换到 ECEF；
 * 2. computeCorners 用四条视锥棱与椭球求交得到地面四角（并按 globe.getHeight 抬升贴地形）；
 * 3. buildVP 构造无人机相机的 view-projection 矩阵，四角过 VP 得到视频 UV，
 *    UV 烘焙进自定义三角网格的 st 属性，材质用 ImageType 按 st 采样视频画布。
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
  let frustumLines: Entity[] = []
  let outlineEntity: Entity | null = null
  let droneEntity: Entity | null = null
  let preRenderListener: (() => void) | null = null
  let cnv: HTMLCanvasElement | null = null
  let ctx: CanvasRenderingContext2D | null = null

  const dronePos = Cartesian3.fromDegrees(
    config.longitude,
    config.latitude,
    config.altitude,
  )

  // ---- 手工构造 camera 坐标系 (heading → pitch → roll) ----
  // 轴向量先在 ENU 局部系（E=(1,0,0) 东, N=(0,1,0) 北, U=(0,0,1) 天）里按欧拉角构造，
  // 再经 ENU→ECEF 旋转矩阵变换到世界系。注意不能把 ENU 基向量直接当 ECEF 用——
  // ECEF 的 z 轴指向北极而非「天上」，直接混用会导致视锥体四棱大部分打向天空或远端。
  const enuRotation = Matrix4.getRotation(
    Transforms.eastNorthUpToFixedFrame(dronePos),
    new Matrix3(),
  )
  const enuToEcef = (v: Cartesian3) => Matrix3.multiplyByVector(enuRotation, v, new Cartesian3())

  function cameraAxes() {
    const h = CesiumMath.toRadians(config.heading)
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
  function computeCorners(): Cartesian3[] {
    const { look, right, up } = cameraAxes()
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

      const ray = new Ray(dronePos, dir)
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

  // ---- VP 矩阵 (shader 采样用) ----
  function buildVP(): Matrix4 {
    const { look, right, up } = cameraAxes()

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
      Matrix3.multiplyByVector(rotT, dronePos, new Cartesian3()),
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

  // ---- 梯形 primitive ----
  // UV 烘焙进几何体：梯形细分为三角网格，每个顶点的视频 UV 在 JS 侧用 VP 矩阵算好存进 st 属性，
  // 材质用官方 ImageType 按 st 采样——不依赖任何 czm 内部矩阵，规避 material 阶段
  // czm_inverseModelView 产生 NaN/错误坐标的问题（该问题曾导致投影整体不可见）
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
        positions: [dronePos, c],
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
      position: dronePos,
      model: {
        uri: '/static/models/glb/CesiumDrone.glb',
        minimumPixelSize: 64,
        maximumScale: 20000,
      },
    })
  }

  // ---- 每帧更新纹理 ----
  function startLoop() {
    preRenderListener = () => {
      drawFrame()
      if (!trapezoidPrimitive || trapezoidPrimitive.isDestroyed() || !cnv) return
      const mat = (trapezoidPrimitive.appearance as MaterialAppearance).material as any
      const u = mat?._uniforms?.image
      if (u?.texture?.copyFrom) {
        u.texture.copyFrom({ source: cnv })
      }
    }
    viewer.scene.preRender.addEventListener(preRenderListener)
  }

  // ---- public ----
  async function init() {
    cnv = document.createElement('canvas')
    cnv.width = videoElement.videoWidth || 1280
    cnv.height = videoElement.videoHeight || 720

    const corners = computeCorners()

    // 梯形四角由射线-椭球求交得出，高度为椭球面 0；开启地形后青岛地区海拔数十米，
    // 投影面会被整体埋入地形。sampleHeight/sampleHeightMostDetailed 依赖深度拾取，
    // 在自研 GeoTerrainProvider 下会抛错或返回无效高度，因此改用 globe.getHeight
    // （同步，基于已加载地形瓦片，失败返回 undefined）；轮询等瓦片就绪，
    // 只有全部四角拿到有效高度才应用——部分生效会让几何构建遇混合高度直接炸渲染。
    try {
      let heights: number[] | null = null
      // 影像/地形瓦片就绪通常需 5-15s，必须覆盖到，否则梯形将按椭球面 0 高度创建并被埋
      for (let attempt = 0; attempt < 30; attempt++) {
        const hs = corners.map(c => viewer.scene.globe.getHeight(Ellipsoid.WGS84.cartesianToCartographic(c)))
        if (hs.every(h => h !== undefined && Number.isFinite(h) && h > 0)) {
          heights = hs as number[]
          break
        }
        await new Promise(resolve => setTimeout(resolve, 1000))
      }
      if (heights) {
        const lifted = corners.map((c, i) => {
          const carto = Ellipsoid.WGS84.cartesianToCartographic(c)
          return Ellipsoid.WGS84.cartographicToCartesian(
            new Cartographic(carto.longitude, carto.latitude, heights![i] + 2),
          )
        })
        corners.splice(0, corners.length, ...lifted)
      }
    }
    catch {
      // 地形未就绪时保持椭球面位置
    }

    frustumLines = makeLines(corners)
    outlineEntity = makeOutline(corners)
    droneEntity = loadModel()

    try {
      cnv.getContext('2d') // 惰性取 ctx（drawFrame 用）
      ctx = cnv.getContext('2d')
      drawFrame()
      trapezoidPrimitive = makePrimitive(corners, buildVP())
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
  }

  return { init, cleanup }
}
