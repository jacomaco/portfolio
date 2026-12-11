import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { seaFragment, seaVertex, shoreFragment, shoreVertex } from './sea'
import { Color, Group, Mesh, PerspectiveCamera, Vector3, type Object3D, type ShaderMaterial } from 'three'
import { getComposition, palette } from './composition'
import { BuoyGroup, IslandGroup, shoreBand, shoreDepth } from './BlockoutSubjects'

const skyStops = [palette.sky, '#9C508E', '#EA716B', '#FFA25D', palette.horizon].map(hex => new Color(hex))
const sunlight = new Color('#FFE99C')
const columns = 96
const rows = 48

// Extend the sky beyond the opening view so a turn never exposes its edges.
const skyWidth = 1.6
const skyHeight = 1.2
function skyGradient(width: number, height: number, x: number, y: number, radius: number) {
  const colors = new Float32Array((columns + 1) * (rows + 1) * 3)
  const tint = new Color()
  let offset = 0
  for (let row = 0; row <= rows; row++) {
    const elevation = (1 - row / rows) * skyHeight
    const stop = Math.max(0, 1 - elevation) * (skyStops.length - 1)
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

export default function BlockoutScene({ playing, progress }: { playing: boolean; progress: RefObject<number> }) {
  const size = useThree(state => state.size)
  const camera = useThree(state => state.camera)
  const shadowMap = useThree(state => state.gl.shadowMap)
  const invalidate = useThree(state => state.invalidate)
  const aspect = size.height > 0 ? size.width / size.height : 0
  const view = useMemo(() => aspect > 0 ? getComposition(aspect) : null, [aspect])
  const skyColors = useMemo(() => {
    if (!view) return null
    const { sky, sun } = view
    const [x, y, z] = sun.position
    const scale = -320 / z
    return skyGradient(sky.width, sky.height, x * scale, y * scale, sun.radius * scale)
  }, [view])
  const subjects = useRef<Group>(null)
  const backdrop = useRef<Group>(null)
  const travel = useRef(0)
  const uniforms = useMemo(() => ({
    time: { value: 0 }, sunX: { value: 0 }, water: { value: new Color(palette.water) },
    buoy: { value: new Vector3() },
  }), [])
  const sea = useRef<ShaderMaterial>(null)
  const surf = useRef<ShaderMaterial>(null)
  const moving = useRef<(Object3D | undefined)[]>([])

  const shadowAge = useRef(0)
  useFrame(({ gl }, delta) => {
    if (!view || !backdrop.current || !sea.current) return
    if (playing) {
      const gap = progress.current - travel.current
      travel.current += Math.abs(gap) < 0.0001 ? gap : gap * (1 - Math.exp(-7 * delta))
    }
    const p = travel.current * travel.current * (3 - 2 * travel.current)
    const wide = Math.min(1, Math.max(0, aspect - 0.6))
    // Keep the island's framing by trading most of the turn for camera travel.
    const yaw = Math.min(0.115, aspect * 0.065) * p
    const tilt = 0.065 * p
    const turnShare = 0.1
    const depth = 14 - (0.85 + 1.55 * wide) * p
    const translation = depth * (1 - turnShare)
    camera.rotation.set(view.camera.pitch - tilt * turnShare, yaw * turnShare, 0, 'YXZ')
    camera.position.set(
      view.island.position[0] * 0.23 * wide * p + 12 * yaw * (1 - wide) - translation * yaw,
      view.camera.height - (0.32 + 0.21 * wide) * p - translation * tilt,
      depth,
    )
    // A distant sky follows translation only, never the camera's rotation.
    backdrop.current.position.copy(camera.position)
    if (!playing) return
    // Only the slow sway of the leaves and buoy changes the light's view.
    shadowAge.current += delta
    if (shadowAge.current >= 1 / 20) {
      gl.shadowMap.needsUpdate = true
      shadowAge.current = 0
    }
    const t = sea.current.uniforms.time.value += Math.min(delta, 0.08)
    const [float, crown, gull] = moving.current
    if (float && crown && gull) {
      float.position.y = view.buoy.scale * 0.06 * Math.sin(t * 1.48)
      float.rotation.set(0.035 * Math.sin(t * 1.12), 0.04 * Math.sin(t * 0.6), 0.055 * Math.cos(t * 1.48))
      const sway = 0.025 * Math.sin(t * 2.4)
      for (let i = 0; i < crown.children.length; i++) {
        crown.children[i].rotation.x = 0.055 * Math.sin(t * 1.36 + i * 0.7) + sway
      }
      gull.rotation.y = 0.26 * Math.sin(t * 0.85)
      gull.rotation.z = 0.12 * Math.max(0, Math.sin(t * 1.1)) ** 8
    }
    invalidate()
  })

  useLayoutEffect(() => {
    if (!view || !(camera instanceof PerspectiveCamera)) return
    camera.fov = view.camera.fov
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    invalidate()
  }, [aspect, camera, invalidate, view])

  useLayoutEffect(() => {
    if (!view || !subjects.current || !sea.current || !surf.current) return
    // Fiber copies each uniform on mount. Bind both shaders to one clock.
    surf.current.uniforms.time = sea.current.uniforms.time
    const [x, y, z] = view.sun.position
    const { pitch } = view.camera
    sea.current.uniforms.sunX.value = x / -(z * Math.cos(pitch) + y * Math.sin(pitch))
    const { position, scale } = view.buoy
    sea.current.uniforms.buoy.value.set(position[0], position[2], 1 / scale)
    moving.current = ['float', 'crown', 'gull'].map(name => subjects.current?.getObjectByName(name))
    subjects.current.traverse(object => {
      if (object instanceof Mesh) {
        object.castShadow = true
        object.receiveShadow = true
      }
    })
    invalidate()
  }, [view, invalidate])

  useLayoutEffect(() => {
    shadowMap.autoUpdate = false
    shadowMap.needsUpdate = true
    invalidate()
    return () => { shadowMap.autoUpdate = true }
  }, [shadowMap, view, playing, invalidate])

  if (!view || !skyColors) return null
  return (
    <>
      <group ref={backdrop} rotation-x={view.camera.pitch}>
        <mesh position={[0, view.sky.height * skyHeight / 4, -320]} scale={[view.sky.width * skyWidth, view.sky.height * skyHeight / 2, 1]}>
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
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, -135]}>
        <planeGeometry args={[2400, 300]} />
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
      <hemisphereLight args={['#FFE1E5', '#88C3E4', 1.55]} />
      <directionalLight position={[-3, 4, 6]} color="#D3DBFF" intensity={0.72} />
      <directionalLight
        position={[5, 6, -10]} color="#FFB871" intensity={4.65} castShadow
        shadow-mapSize={[1024, 1024]} shadow-radius={4}
        shadow-normalBias={0.018} shadow-bias={-0.0003}
      >
        <orthographicCamera attach="shadow-camera" args={[-11, 11, 8, -8, 0.1, 35]} />
      </directionalLight>
      <group ref={subjects}>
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
