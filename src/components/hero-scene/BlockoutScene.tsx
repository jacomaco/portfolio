import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { diveFragment, diveVertex, seaFragment, seaVertex, shoreFragment, shoreVertex } from './sea'
import { Color, Group, MathUtils, PerspectiveCamera, Vector3, type Mesh, type Object3D, type PlaneGeometry, type ShaderMaterial } from 'three'
import { getComposition, palette } from './composition'
import { fill, hemisphere, sun } from './lighting'
import { BuoyGroup, IslandGroup, shoreBand, shoreDepth } from './BlockoutSubjects'

const skyStops = [palette.sky, '#9C508E', '#EA716B', '#FFA25D', palette.horizon].map(hex => new Color(hex))
const sunlight = new Color('#FFE99C')
const columns = 96
const rows = 48

// Extend the sky beyond the opening view so a turn never exposes its edges.
const skyWidth = 1.6
const skyHeight = 1.3
const skyBottom = -0.1
function skyGradient(width: number, height: number, x: number, y: number, radius: number) {
  const colors = new Float32Array((columns + 1) * (rows + 1) * 3)
  const tint = new Color()
  let offset = 0
  for (let row = 0; row <= rows; row++) {
    const elevation = (1 - row / rows) * skyHeight + skyBottom
    const stop = MathUtils.clamp(1 - elevation, 0, 1) * (skyStops.length - 1)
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

export default function BlockoutScene({ playing, progress, frame, stretch }: {
  stretch?: RefObject<number>
  playing: boolean; progress: RefObject<number> | null; frame: number
}) {
  const size = useThree(state => state.size)
  const camera = useThree(state => state.camera)
  const canvas = useThree(state => state.gl.domElement)
  const invalidate = useThree(state => state.invalidate)
  const aspect = size.height > 0 ? size.width / size.height : 0
  const view = useMemo(() => aspect > 0 ? getComposition(aspect, frame) : null, [aspect, frame])
  const skyColors = useMemo(() => {
    if (!view) return null
    const { sky, sun } = view
    const [x, y, z] = sun.position
    const scale = -320 / z
    return skyGradient(sky.width, sky.height, x * scale, y * scale, sun.radius * scale)
  }, [view])
  const above = useRef<Group>(null)
  const dive = useRef<Mesh<PlaneGeometry, ShaderMaterial>>(null)
  const backdrop = useRef<Group>(null)
  const travel = useRef(progress?.current ?? 0)
  const uniforms = useMemo(() => ({
    time: { value: 0 }, sunX: { value: 0 }, water: { value: new Color(palette.water) },
    buoy: { value: new Vector3() }, island: { value: new Vector3() },
    descent: { value: 0 }, stretch: { value: 1 },
  }), [])
  const sea = useRef<ShaderMaterial>(null)
  const surf = useRef<ShaderMaterial>(null)
  const moving = useRef<(Object3D | undefined)[]>([])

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
    if (!view || !backdrop.current || !sea.current || !above.current || !dive.current) return
    const dt = Math.min(delta, 0.08)
    let x = 0, y = 0
    if (!progress) travel.current = 0
    else if (playing) {
      const gap = progress.current - travel.current
      travel.current += Math.abs(gap) < 0.0001 ? gap : gap * (1 - Math.exp(-7 * delta))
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
    // Only draw both sides while a wave can intersect the camera's field of view.
    above.current.visible = camera.position.y > -1
    dive.current.visible = camera.position.y < 1
    if (dive.current.visible) {
      const water = dive.current.material.uniforms
      water.descent.value = Math.max(0, travel.current - 0.55)
      water.stretch.value = stretch?.current ?? 1
    }
    // A distant sky follows translation only, never the camera's rotation.
    backdrop.current.position.copy(camera.position)
    if (!playing) return
    const t = sea.current.uniforms.time.value += dt
    invalidate()
    if (!above.current.visible) return
    const [float, crown, gull, grass, gullHead] = moving.current
    const sway = 0.025 * Math.sin(t * 2.4)
    if (float && crown && gull) {
      float.position.y = view.buoy.scale * 0.06 * Math.sin(t * 1.48)
      float.rotation.set(0.035 * Math.sin(t * 1.12), 0.04 * Math.sin(t * 0.6), 0.055 * Math.cos(t * 1.48))
      for (let i = 0; i < crown.children.length; i++) {
        crown.children[i].rotation.x = 0.055 * Math.sin(t * 1.36 + i * 0.7) + sway
      }
      gull.rotation.y = 0.26 * Math.sin(t * 0.85)
      gull.rotation.z = 0.12 * Math.max(0, Math.sin(t * 1.1)) ** 8
    }
    if (gullHead) {
      const phase = t % 15
      const turn = MathUtils.smoothstep(phase, 6, 6.85) * (1 - MathUtils.smoothstep(phase, 8.15, 9))
      gullHead.rotation.y = 2.45 * turn
      gullHead.rotation.z = turn * (0.23 + 0.07 * Math.cos((phase - 6.85) * 4 * Math.PI / 1.3))
    }
    if (grass) {
      for (let i = 0; i < grass.children.length; i++) {
        grass.children[i].rotation.z = 2 * sway + 0.065 * Math.sin(t * 1.36 + i * 0.7)
      }
    }
  })

  useLayoutEffect(() => {
    if (!view || !(camera instanceof PerspectiveCamera)) return
    camera.fov = view.camera.fov
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    invalidate()
  }, [aspect, camera, invalidate, view])

  useLayoutEffect(() => {
    if (!view || !above.current || !sea.current || !surf.current || !dive.current) return
    // Fiber copies uniforms on mount. Share the clock and sun across the waterline.
    surf.current.uniforms.time = sea.current.uniforms.time
    dive.current.material.uniforms.time = sea.current.uniforms.time
    dive.current.material.uniforms.sunX = sea.current.uniforms.sunX
    const [x, y, z] = view.sun.position
    const { pitch } = view.camera
    sea.current.uniforms.sunX.value = x / -(z * Math.cos(pitch) + y * Math.sin(pitch))
    const { position, scale } = view.buoy
    sea.current.uniforms.buoy.value.set(position[0], position[2], 1 / scale)
    const { island } = view
    sea.current.uniforms.island.value.set(island.position[0], island.position[2], 1 / island.scale)
    moving.current = ['float', 'crown', 'gull', 'grass', 'gullHead'].map(name => above.current?.getObjectByName(name))
    invalidate()
  }, [view, invalidate])

  if (!view || !skyColors) return null
  return (
    <>
      <mesh ref={dive} frustumCulled={false} renderOrder={1}>
        <planeGeometry args={[2, 2]} />
        <shaderMaterial transparent depthTest={false} depthWrite={false}
          uniforms={uniforms} vertexShader={diveVertex} fragmentShader={diveFragment} />
      </mesh>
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
        <mesh frustumCulled={false}>
          <planeGeometry args={[1, 1, size.width < 768 ? 48 : 80, 128]} />
          <shaderMaterial ref={sea} uniforms={uniforms} vertexShader={seaVertex} fragmentShader={seaFragment} />
        </mesh>
        <mesh {...view.island}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[shoreBand, 3]} />
            <bufferAttribute attach="attributes-depth" args={[shoreDepth, 1]} />
          </bufferGeometry>
          <shaderMaterial transparent depthWrite={false} polygonOffset polygonOffsetFactor={-1}
            ref={surf} vertexShader={shoreVertex} fragmentShader={shoreFragment} />
        </mesh>
        <hemisphereLight args={hemisphere} />
        <directionalLight {...fill} />
        <directionalLight {...sun} />
        <group {...view.island}>
          <IslandGroup />
        </group>
        <group name="float" {...view.buoy}>
          <BuoyGroup />
        </group>
      </group>
    </>
  )
}
