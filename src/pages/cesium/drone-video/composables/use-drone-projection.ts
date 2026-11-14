import type { Entity, Viewer } from 'cesium'
import {
  Cartesian3,
  Cartesian4,
  Math as CesiumMath,
  Color,
  Ellipsoid,
  GeometryInstance,
  IntersectionTests,
  Material,
  MaterialAppearance,
  Matrix4,
  PolygonGeometry,
  Primitive,
  Ray,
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
 * 自定义 shader 把地面每个片元的 ECEF 坐标反算到无人机相机画面的 UV,
 * 视频四角精确对应视锥体地面四角。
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
  function cameraAxes() {
    const h = CesiumMath.toRadians(config.heading)
    const p = CesiumMath.toRadians(config.pitch)
    const r = CesiumMath.toRadians(config.roll)

    // ENU 坐标系: E=(1,0,0), N=(0,1,0), U=(0,0,1)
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

    return { look, right, up }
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

    // view: camera→ECEF, right-handed: Zcam=-look
    const tx = -Cartesian3.dot(right, dronePos)
    const ty = -Cartesian3.dot(up, dronePos)
    const tz = Cartesian3.dot(look, dronePos)
    const view = new Matrix4(
      right.x,
      right.y,
      right.z,
      0,
      up.x,
      up.y,
      up.z,
      0,
      -look.x,
      -look.y,
      -look.z,
      0,
      tx,
      ty,
      tz,
      1,
    )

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

  // ---- 自定义投影材质 ----
  function makeMaterial(vp: Matrix4, c: HTMLCanvasElement): Material {
    ctx = c.getContext('2d')!
    drawFrame()
    return new Material({
      fabric: {
        type: 'DroneProjection',
        uniforms: {
          u_c0: new Cartesian4(vp[0], vp[1], vp[2], vp[3]),
          u_c1: new Cartesian4(vp[4], vp[5], vp[6], vp[7]),
          u_c2: new Cartesian4(vp[8], vp[9], vp[10], vp[11]),
          u_c3: new Cartesian4(vp[12], vp[13], vp[14], vp[15]),
          u_tex: c,
        },
        source: /* glsl */ `
czm_material czm_getMaterial(czm_materialInput mi) {
  czm_material m = czm_getDefaultMaterial(mi);
  mat4 droneVP = mat4(u_c0, u_c1, u_c2, u_c3);
  vec4 clip = droneVP * (czm_inverseModelView * vec4(mi.positionToEyeEC, 1.0));
  if(clip.w <= 0.0){ m.diffuse=vec3(0); m.alpha=0.0; return m; }
  vec2 uv = (clip.xy/clip.w)*0.5+0.5;
  uv.y = 1.0 - uv.y;
  if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.){ m.diffuse=vec3(0); m.alpha=0.0; return m; }
  vec4 tc = texture(u_tex, uv);
  m.diffuse = tc.rgb;
  m.alpha = 1.0;
  return m;
}`,
      },
    })
  }

  function drawFrame() {
    if (!ctx || !cnv || !videoElement.videoWidth) return
    ctx.drawImage(videoElement, 0, 0, cnv.width, cnv.height)
  }

  // ---- 梯形 primitive ----
  function makePrimitive(corners: Cartesian3[], mat: Material): Primitive {
    const c = [...corners, corners[0]]
    return new Primitive({
      geometryInstances: [new GeometryInstance({
        id: 'video-projection',
        geometry: PolygonGeometry.fromPositions({
          positions: c,
          vertexFormat: MaterialAppearance.MaterialSupport.ALL.vertexFormat,
          perPositionHeight: true,
        }) as any,
      })],
      appearance: new MaterialAppearance({
        material: mat,
        faceForward: false,
        translucent: true,
        closed: true,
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
      const u = mat?._uniforms?.u_tex
      if (u?.texture?.copyFrom) {
        u.texture.copyFrom({ source: cnv })
      }
    }
    viewer.scene.preRender.addEventListener(preRenderListener)
  }

  // ---- public ----
  function init() {
    cnv = document.createElement('canvas')
    cnv.width = videoElement.videoWidth || 1280
    cnv.height = videoElement.videoHeight || 720

    const corners = computeCorners()
    frustumLines = makeLines(corners)
    outlineEntity = makeOutline(corners)
    droneEntity = loadModel()

    try {
      trapezoidPrimitive = makePrimitive(corners, makeMaterial(buildVP(), cnv))
      viewer.scene.primitives.add(trapezoidPrimitive)
      startLoop()
    }
    catch (e) {
      console.warn('[drone-projection] 材质失败:', e)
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
