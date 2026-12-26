import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { Color, Group, HalfFloatType, LinearMipmapLinearFilter, MathUtils, PerspectiveCamera, Quaternion, RenderTarget, Vector3, type DirectionalLight, type Mesh } from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { getComposition, palette } from './composition'
import { fill, hemisphere, sun } from './lighting'
import { configureLoader, getRig, modelUrl, sunDirection } from './models'
import { createSea } from './sea'
import { shoreBand, shoreDepth } from './shoreline'
import { reefUrl, refractSun } from './underwater'

const skyStops = [palette.sky, '#9C508E', '#EA716B', '#FFA25D', palette.horizon].map(hex => new Color(hex))
const sunlight = new Color('#FFE99C')
// Clip space to a texture whose first row is at the top.
const toTexture = new Vector3(0.5, -0.5, 0.5)
const sideways = new Vector3(1, 0, 0)
const forwards = new Vector3(0, 0, 1)
const turn = new Quaternion()
const columns = 96
const rows = 48

// Extend the sky beyond the opening view so a turn never exposes its edges.
const skyWidth = 1.6
const skyHeight = 1.3
const skyBottom = -0.1
function skyGradient(width: number, height: number, x: number, y: number, radius: number, stacked: boolean) {
  const colors = new Float32Array((columns + 1) * (rows + 1) * 3)
  const tint = new Color()
  let offset = 0
  for (let row = 0; row <= rows; row++) {
    // On small screens the upper sky continues behind the copy outside the canvas.
    const elevation = (1 - row / rows) * skyHeight + skyBottom
    const stop = MathUtils.clamp(1 - elevation * (stacked ? 0.28 : 1), 0, 1) * (skyStops.length - 1)
    const index = Math.min(Math.floor(stop), skyStops.length - 2)
    const base = skyStops[index].clone().lerp(skyStops[index + 1], stop - index)
    const dy = elevation * height / 2 - y
    for (let col = 0; col <= columns; col++) {
      const dx = (col / columns - 0.5) * width * skyWidth - x
      const d = (dx * dx + dy * dy) / (radius * radius)
      tint.copy(base).lerp(sunlight, 0.65 * Math.exp(-d / 2) + 0.32 * Math.exp(-d / 10))
      tint.toArray(colors, offset)
      offset += 3
    }
  }
  return colors
}

function dampPointer(current: number, target: number, dt: number) {
  if (current === target) return target
  const next = MathUtils.damp(current, target, 8, dt)
  return Math.abs(next - target) < 0.0001 ? target : next
}

// Loads on its own, so the first view never waits for what lies below it.
function Reef({ underwater, island }: {
  underwater: ReturnType<typeof createSea>['underwater']
  island: ReturnType<typeof getComposition>['island']
}) {
  const { scene } = useLoader(GLTFLoader, reefUrl, configureLoader)
  const invalidate = useThree(state => state.invalidate)
  useLayoutEffect(() => {
    // The slope below the beach moves and scales with the island.
    const flank = underwater.dress(scene)
    flank.position.set(...island.position)
    flank.scale.setScalar(island.scale)
    invalidate()
  }, [scene, underwater, island, invalidate])
  return <primitive object={scene} />
}

export default function BlockoutScene({ playing, progress, frame, frameHeight, onSubmerge }: {
  onSubmerge?: (amount: number) => void
  frameHeight?: number
  playing: boolean; progress: RefObject<number> | null; frame: number
}) {
  const size = useThree(state => state.size)
  const camera = useThree(state => state.camera)
  const canvas = useThree(state => state.gl.domElement)
  const invalidate = useThree(state => state.invalidate)
  const opening = Math.min(frameHeight ?? size.height, size.height)
  const aspect = opening > 0 ? size.width / opening : 0
  const view = useMemo(() => aspect > 0 ? getComposition(aspect, frame) : null, [aspect, frame])
  const skyColors = useMemo(() => {
    if (!view) return null
    const { sky, sun } = view
    const [x, y, z] = sun.position
    const scale = -320 / z
    return skyGradient(sky.width, sky.height, x * scale, y * scale, sun.radius * scale, !!frameHeight)
  }, [view, frameHeight])
  const { scene: models } = useLoader(GLTFLoader, modelUrl, configureLoader)
  const rig = useMemo(() => getRig(models), [models])
  const above = useRef<Group>(null)
  const dive = useRef<Group>(null)
  const reef = useRef<Group>(null)
  const backdrop = useRef<Group>(null)
  const float = useRef<Group>(null)
  const sunlight = useRef<DirectionalLight>(null)
  const travel = useRef(progress?.current ?? 0)
  const frameCount = useRef(0)
  const water = useRef<Mesh>(null)
  const shore = useRef<Mesh>(null)
  const mirrorCamera = useMemo(() => new PerspectiveCamera(), [])
  const mirror = useMemo(() => new RenderTarget(1, 1, {
    type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
  }), [])
  useEffect(() => () => mirror.dispose(), [mirror])
  const sea = useMemo(() => createSea(skyStops, mirror.texture), [mirror])
  useEffect(() => () => {
    sea.water.dispose()
    sea.underwater.dispose()
    sea.surf.dispose()
  }, [sea])

  const pointer = useRef({
    area: null as HTMLElement | null,
    event: null as PointerEvent | null,
    x: 0, y: 0, targetX: 0, targetY: 0,
  })
  useLayoutEffect(() => {
    if (!playing) return
    const mouse = pointer.current
    const area = canvas.closest<HTMLElement>('#hero') ?? canvas
    mouse.area = area
    const reset = () => {
      mouse.event = null
      mouse.targetX = mouse.targetY = 0
    }
    const move = (event: PointerEvent) => {
      if (event.isPrimary && event.pointerType === 'mouse') mouse.event = event
      else reset()
    }
    const controller = new AbortController()
    const options = { passive: true, signal: controller.signal }
    area.addEventListener('pointermove', move, options)
    area.addEventListener('pointerleave', reset, options)
    area.addEventListener('pointercancel', reset, options)
    window.addEventListener('blur', reset, options)
    window.addEventListener('resize', reset, options)
    return () => {
      controller.abort()
      reset()
      mouse.area = null
      mouse.x = mouse.y = 0
    }
  }, [canvas, playing])

  useFrame((_, delta) => {
    if (!view || !backdrop.current || !float.current || !above.current || !dive.current || !sunlight.current) return
    const dt = Math.min(delta, 0.08)
    let x = 0, y = 0
    if (!progress) travel.current = 0
    else if (playing) {
      const gap = progress.current - travel.current
      // Native touch scrolling already tracks the finger without smoothing.
      if (frameHeight) travel.current = progress.current
      else travel.current += Math.abs(gap) < 0.0001 ? gap : gap * (1 - Math.exp(-7 * delta))
      const mouse = pointer.current
      if (mouse.event && mouse.area) {
        const { clientX, clientY } = mouse.event
        mouse.event = null
        const { left, top, right, bottom, width, height } = mouse.area.getBoundingClientRect()
        if (width && height && clientX >= left && clientX <= right && clientY >= top && clientY <= bottom) {
          mouse.targetX = 2 * (clientX - left) / width - 1
          mouse.targetY = 2 * (clientY - top) / height - 1
        } else {
          mouse.targetX = mouse.targetY = 0
        }
      }
      x = mouse.x = dampPointer(mouse.x, mouse.targetX, dt)
      y = mouse.y = dampPointer(mouse.y, mouse.targetY, dt)
    }
    // Reach the surface while the horizon is still visible. Slow the descent
    // around zero so the passing wave has time to travel across the lens.
    const p = MathUtils.smoothstep(travel.current, 0, 0.78)
    const level = 1 - 2 * p
    const height = view.camera.height * level * (0.4 + 0.6 * level * level)
    const yaw = -x * Math.min(0.032, 0.018 * aspect)
    const tilt = y * 0.014 * MathUtils.smoothstep(Math.abs(height), 0.1, 1.2)
    const depth = 14 - 1.2 * p
    const translation = depth * 0.9
    camera.rotation.set(view.camera.pitch - 0.045 * p - tilt * 0.1, yaw * 0.1, 0, 'YXZ')
    camera.position.set(-translation * yaw, height - translation * tilt, depth)
    // 0 until the lens goes under, then easing out to 1 near the end of the dive.
    // It follows the scroll alone, so the pointer never nudges the copy.
    const rise = progress ? MathUtils.clamp((travel.current - 0.4) / 0.32, 0, 1) : 1
    onSubmerge?.(1 - (1 - rise) ** 2)
    // Only draw both sides while a wave can intersect the camera's field of view.
    above.current.visible = camera.position.y > -1
    dive.current.visible = camera.position.y < 1 + 1.55 * (size.height / opening - 1)
    if (dive.current.visible) {
      sea.underwater.descent.value = Math.max(0, travel.current - 0.55)
    }
    // The reef sits below every line of sight that still crosses the waterline.
    if (reef.current) reef.current.visible = camera.position.y < -0.05
    // A distant sky follows translation only, never the camera's rotation.
    backdrop.current.position.copy(camera.position)
    if (!playing) return
    const t = sea.uniforms.time.value += dt
    invalidate()
    if (!above.current.visible) return
    // The palm sways slowly, so its shadow can skip every other frame.
    const { shadow } = sunlight.current
    shadow.needsUpdate = frameCount.current++ % 2 === 0
    float.current.position.y = view.buoy.scale * 0.06 * Math.sin(t * 1.48)
    float.current.rotation.set(0.035 * Math.sin(t * 1.12), 0.04 * Math.sin(t * 0.6), 0.055 * Math.cos(t * 1.48))
    const gust = 0.6 + 0.4 * Math.sin(t * 0.31)
    rig.fronds.forEach(({ node, rest }, i) => {
      node.quaternion.copy(rest)
        .multiply(turn.setFromAxisAngle(sideways, gust * 0.075 * Math.sin(t * 1.36 + i * 1.7)))
        .multiply(turn.setFromAxisAngle(forwards, gust * 0.04 * Math.sin(t * 1.1 + i * 0.9)))
    })
    rig.tufts.forEach(({ node, rest }, i) => {
      node.quaternion.copy(rest).premultiply(turn.setFromAxisAngle(forwards, gust * 0.1 * Math.sin(t * 1.9 + i * 0.7) - 0.03))
    })
    // Type in bursts, with a pause to think and a glance along the line of code.
    const typing = MathUtils.smoothstep(Math.sin(t * 0.55) + 0.5 * Math.sin(t * 1.3), -0.7, -0.3)
    rig.hands.forEach(({ node, rest }, i) => {
      const tap = Math.max(0, Math.sin(t * (13.1 + 1.7 * i) + i * 2)) * (0.6 + 0.4 * Math.sin(t * 3.7 + i))
      node.quaternion.copy(rest).multiply(turn.setFromAxisAngle(sideways, typing * 0.11 * tap - 0.02))
    })
    const { head, gull, gullHead } = rig
    head.node.rotation.set(0.05 * Math.sin(t * 0.7) - 0.03 * typing, 0.09 * Math.sin(t * 0.43), 0.03 * Math.sin(t * 0.37))
    gull.node.rotation.set(0, 0.26 * Math.sin(t * 0.85), 0.12 * Math.max(0, Math.sin(t * 1.1)) ** 8)
    const phase = t % 15
    const glance = MathUtils.smoothstep(phase, 6, 6.85) * (1 - MathUtils.smoothstep(phase, 8.15, 9))
    gullHead.node.rotation.set(0, 2.45 * glance, glance * (0.23 + 0.07 * Math.cos((phase - 6.85) * 4 * Math.PI / 1.3)), 'YXZ')
  })

  // Draw the subjects from below the waterline for the sea to reflect. The sky is
  // left out, since the water shader evaluates the same gradient analytically.
  useFrame(({ gl, scene }) => {
    const renderer = gl as unknown as WebGPURenderer
    const hidden = [water.current, shore.current, dive.current, backdrop.current]
    if (!view || camera.position.y <= 0) return
    mirrorCamera.position.copy(camera.position).setY(-camera.position.y)
    mirrorCamera.rotation.set(-camera.rotation.x, camera.rotation.y, 0, 'YXZ')
    mirrorCamera.updateMatrixWorld()
    sea.uniforms.mirrorMatrix.value.makeTranslation(0.5, 0.5, 0.5).scale(toTexture)
      .multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse)
    const shown = hidden.map(object => object?.visible)
    for (const object of hidden) if (object) object.visible = false
    const target = renderer.getRenderTarget()
    renderer.setRenderTarget(mirror)
    renderer.render(scene, mirrorCamera)
    renderer.setRenderTarget(target)
    hidden.forEach((object, i) => { if (object) object.visible = shown[i]! })
  })

  useLayoutEffect(() => {
    if (!view || !(camera instanceof PerspectiveCamera)) return
    camera.fov = view.camera.fov
    // Extend only the lower edge of the frustum, keeping the island and
    // horizon at their original size while the water fills the viewport.
    camera.setViewOffset(size.width, opening, 0, 0, size.width, size.height)
    mirrorCamera.fov = view.camera.fov
    mirrorCamera.aspect = aspect
    mirrorCamera.near = 0.1
    mirrorCamera.far = 500
    mirrorCamera.updateProjectionMatrix()
    const width = Math.min(1024, Math.round(size.width * 0.75))
    mirror.setSize(width, Math.max(1, Math.round(width / aspect)))
    invalidate()
  }, [aspect, camera, invalidate, mirror, mirrorCamera, opening, size.width, size.height, view])

  useLayoutEffect(() => {
    if (!view || !sunlight.current) return
    const { uniforms } = sea
    const [x, y, z] = view.sun.position
    const { pitch } = view.camera
    const sunDepth = -(z * Math.cos(pitch) + y * Math.sin(pitch))
    uniforms.sunX.value = x / sunDepth
    uniforms.sunY.value = (y * Math.cos(pitch) - z * Math.sin(pitch)) / sunDepth
    refractSun(sea.underwater.sunBelow.value, uniforms.sunX.value, uniforms.sunY.value)
    uniforms.sunRadius.value = view.sun.radius / sunDepth
    // Slope to sky elevation, in the pitched frame the gradient is painted in.
    const skySlope = (frameHeight ? 0.28 : 1) / Math.tan(MathUtils.degToRad(view.camera.fov / 2))
    uniforms.skyScale.value.set(skySlope, -pitch * skySlope)
    const { island, buoy } = view
    uniforms.buoy.value.set(buoy.position[0], buoy.position[2], 1 / buoy.scale)
    uniforms.island.value.set(island.position[0], island.position[2], 1 / island.scale)

    // Fit the shadow map around the island and the buoy, whatever their layout.
    const light = sunlight.current
    const left = island.position[0] - 3.8 * island.scale
    const right = Math.max(island.position[0] + 4.2 * island.scale, buoy.position[0] + 1.7 * buoy.scale)
    const reach = (right - left) / 2 + 0.6
    sunDirection.value.set(...view.sun.direction).normalize()
    light.target.position.set((left + right) / 2, 1.6 * island.scale, 0)
    light.position.copy(light.target.position).addScaledVector(sunDirection.value, 24)
    light.target.updateMatrixWorld()
    Object.assign(light.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 8, far: 40 })
    light.shadow.camera.updateProjectionMatrix()
    light.shadow.autoUpdate = false
    light.shadow.needsUpdate = true
    invalidate()
  }, [view, frameHeight, invalidate, sea])

  if (!view || !skyColors) return null
  return (
    <>
      <group ref={dive}>
        <mesh material={sea.underwater.backdrop} frustumCulled={false} renderOrder={1}>
          <planeGeometry args={[2, 2]} />
        </mesh>
        <group ref={reef} visible={false}>
          <Suspense fallback={null}>
            <Reef underwater={sea.underwater} island={view.island} />
          </Suspense>
        </group>
        <mesh material={sea.underwater.veil} frustumCulled={false} renderOrder={3}>
          <planeGeometry args={[2, 2]} />
        </mesh>
      </group>
      <group ref={above}>
        <group ref={backdrop} rotation-x={view.camera.pitch}>
          <mesh position={[0, view.sky.height * (skyHeight + 2 * skyBottom) / 4, -320]} scale={[view.sky.width * skyWidth, view.sky.height * skyHeight / 2, 1]}>
            <planeGeometry args={[1, 1, columns, rows]}>
              <bufferAttribute attach="attributes-color" args={[skyColors, 3]} />
            </planeGeometry>
            <meshBasicMaterial vertexColors />
          </mesh>
          <mesh position={view.sun.position} scale={view.sun.radius}>
            <circleGeometry args={[1, 80]} />
            <meshBasicMaterial color={palette.sun} />
          </mesh>
        </group>
        <group {...view.boat}>
          <primitive object={rig.boat} />
        </group>
        <mesh ref={water} material={sea.water} frustumCulled={false}>
          <planeGeometry args={[1, 1, size.width < 768 ? 64 : 128, 176]} />
        </mesh>
        <mesh ref={shore} material={sea.surf} {...view.island}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[shoreBand, 3]} />
            <bufferAttribute attach="attributes-depth" args={[shoreDepth, 1]} />
          </bufferGeometry>
        </mesh>
        <hemisphereLight args={hemisphere} />
        <directionalLight {...fill} />
        <directionalLight ref={sunlight} {...sun} castShadow shadow-radius={2.5}
          shadow-mapSize={size.width < 768 ? 1024 : 2048} shadow-bias={-0.0006} shadow-normalBias={0.03} />
        <group {...view.island}>
          <primitive object={rig.island} />
        </group>
        <group ref={float} {...view.buoy}>
          <primitive object={rig.buoy} />
        </group>
      </group>
    </>
  )
}
