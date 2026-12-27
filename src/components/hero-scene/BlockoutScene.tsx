import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { Group, HalfFloatType, LinearMipmapLinearFilter, MathUtils, PerspectiveCamera, Plane, Quaternion, Raycaster, RenderTarget, Vector2, Vector3, WebGPUCoordinateSystem, type DirectionalLight, type HemisphereLight, type Mesh, type Object3D } from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { reportCamera } from '../arrival'
import { getComposition } from './composition'
import { fill } from './lighting'
import { configureLoader, getRig, modelUrl, sunDirection } from './models'
import { lights, setMood } from './mood'
import { Above, Below, createBeam, cullPlaces, isCold, onPage, preloadPlace, Touchable, type Culled, type Rigged } from './places'
import { DEEP, finds, last, poseAt, shoreAt, shores, stops, STRIDE, type Journey, type View } from './route'
import { createSea } from './sea'
import { shoreBand, shoreDepth } from './shoreline'
import { lampAt, reefUrl, refractSun } from './underwater'

// Clip space to a texture whose first row is at the top.
const toTexture = new Vector3(0.5, -0.5, 0.5)
const sideways = new Vector3(1, 0, 0)
const forwards = new Vector3(0, 0, 1)
const turn = new Quaternion()
const aim = new Vector3()
const aimAt = new Vector2()
const caster = new Raycaster()
const surface = new Plane()
const up = new Vector3(0, 1, 0)

function dampPointer(current: number, target: number, dt: number) {
  if (current === target) return target
  const next = MathUtils.damp(current, target, 8, dt)
  return Math.abs(next - target) < 0.0001 ? target : next
}

// Loads on its own, so the first view never waits for what lies below it.
function Reef({ underwater, island, shoal }: {
  underwater: ReturnType<typeof createSea>['underwater']
  island: ReturnType<typeof getComposition>['island']
  shoal: RefObject<Group | null>
}) {
  const { scene } = useLoader(GLTFLoader, reefUrl, configureLoader)
  const invalidate = useThree(state => state.invalidate)
  useLayoutEffect(() => {
    underwater.dress(scene)
    // The slope below the beach moves and scales with the island.
    const flank = scene.getObjectByName('Flank')!
    flank.position.set(...island.position)
    flank.scale.setScalar(island.scale)
    // The fish leave the reef and follow along to every other place.
    const fish = scene.getObjectByName('Fish')
    if (fish) shoal.current?.add(fish)
    invalidate()
  }, [scene, underwater, island, shoal, invalidate])
  return <primitive object={scene} />
}

/** Lowers the resolution, and only that, if the graphics card can't keep up. */
function useSteadyFrames(playing: boolean) {
  const setDpr = useThree(state => state.setDpr)
  const start = useThree(state => state.viewport.initialDpr)
  const meter = useRef({ times: [] as number[], skip: 90, scale: 1 })
  useFrame((_, delta) => {
    const m = meter.current
    if (!playing || m.scale < 0.55) return
    if (m.skip-- > 0) return
    m.times.push(delta)
    if (m.times.length < 60) return
    const median = m.times.sort((a, b) => a - b)[30]
    m.times = []
    if (median < 1 / 38) return
    m.scale *= 0.82
    m.skip = 30
    setDpr(start * m.scale)
  })
}

export default function BlockoutScene({ playing, journey, frame, heroFrame, dark, onHint }: {
  playing: boolean; journey: RefObject<Journey>
  /** Share of the width that the opening composition uses */
  frame: number
  /** Height of the opening composition, below the text on small screens */
  heroFrame?: number
  dark: boolean
  onHint: (hint: string | null) => void
}) {
  const size = useThree(state => state.size)
  const camera = useThree(state => state.camera)
  const invalidate = useThree(state => state.invalidate)
  const stacked = heroFrame !== undefined
  const opening = Math.min(heroFrame ?? size.height, size.height)
  const aspect = opening > 0 ? size.width / opening : 0
  const view = useMemo(() => aspect > 0 ? getComposition(aspect, frame) : null, [aspect, frame])
  const route = useMemo<View | null>(() => view && {
    slope: Math.tan(MathUtils.degToRad(view.camera.fov / 2)), aspect: size.width / size.height,
    stacked, heroHeight: view.camera.height, heroPitch: view.camera.pitch,
  }, [view, size.width, size.height, stacked])
  const { scene: models } = useLoader(GLTFLoader, modelUrl, configureLoader)
  const rig = useMemo(() => getRig(models), [models])
  const above = useRef<Group>(null)
  const dive = useRef<Group>(null)
  const reef = useRef<Group>(null)
  const shoal = useRef<Group>(null)
  const heavens = useRef<Mesh>(null)
  const float = useRef<Group>(null)
  const boat = useRef<Group>(null)
  const home = useRef<Group>(null)
  const beam = useRef<Group>(null)
  const sunlight = useRef<DirectionalLight>(null)
  const hemisphere = useRef<HemisphereLight>(null)
  const filling = useRef<DirectionalLight>(null)
  const travel = useRef(journey.current.u)
  const velocity = useRef(0)
  const warming = useRef(false)
  useEffect(() => () => reportCamera(), [])
  const region = useRef(-1)
  const nightfall = useRef(dark ? 1 : 0)
  const frameCount = useRef(0)
  const water = useRef<Mesh>(null)
  const shore = useRef<Group>(null)
  const [culled] = useState<Culled>(() => new Map())
  const [rigged] = useState<Rigged>(() => ({}))
  const play = useRef({ glance: -9, beam: 0, spin: 0.42, turn: 0.9, focus: -1 })
  const mirrorCamera = useMemo(() => new PerspectiveCamera(), [])
  const mirror = useMemo(() => new RenderTarget(1, 1, {
    type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
  }), [])
  useEffect(() => () => mirror.dispose(), [mirror])
  const sea = useMemo(() => createSea(mirror.texture), [mirror])
  useEffect(() => () => {
    sea.heavens.dispose()
    sea.water.dispose()
    sea.underwater.dispose()
    sea.surf.dispose()
  }, [sea])
  const light = useMemo(() => createBeam(), [])
  useEffect(() => () => { light.dispose() }, [light])
  useSteadyFrames(playing)

  // Places join the scene one leg ahead of the camera, and then stay.
  const [reached, setReached] = useState(() => Math.round(journey.current.u / 2))
  const [ready, setReady] = useState(false)
  useEffect(() => {
    // Let the first view settle before anything else is fetched.
    const timer = setTimeout(() => setReady(true), 1200)
    return () => clearTimeout(timer)
  }, [])
  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set())
  if (![reached - 1, reached, reached + 1].every(i => seen.has(i))) setSeen(new Set([...seen, reached - 1, reached, reached + 1]))
  const near = (i: number) => seen.has(i) && (ready || i === reached)
  useEffect(() => {
    const next = ([, , 'wreck', 'lighthouse', 'garden', 'deep', 'jetty'] as const)[reached + 2]
    if (ready && next) preloadPlace(next)
  }, [reached, ready])

  const pointer = useRef({ event: null as PointerEvent | null, active: false, x: 0, y: 0, targetX: 0, targetY: 0 })
  useLayoutEffect(() => {
    if (!playing) return
    const mouse = pointer.current
    const reset = () => {
      mouse.event = null
      mouse.active = false
      mouse.targetX = mouse.targetY = 0
    }
    const move = (event: PointerEvent) => {
      if (event.isPrimary && event.pointerType === 'mouse') mouse.event = event
      else reset()
    }
    const startle = (event: MouseEvent) => {
      if (onPage(event) || camera.position.y >= 0) return
      caster.setFromCamera(aimAt.set(2 * event.clientX / size.width - 1, 1 - 2 * event.clientY / size.height), camera)
      sea.underwater.school.startle(caster.ray, sea.underwater.shoalAt.value)
    }
    const controller = new AbortController()
    const options = { passive: true, signal: controller.signal }
    window.addEventListener('pointermove', move, options)
    document.documentElement.addEventListener('pointerleave', reset, options)
    window.addEventListener('click', startle, options)
    window.addEventListener('blur', reset, options)
    window.addEventListener('resize', reset, options)
    return () => {
      controller.abort()
      reset()
      mouse.x = mouse.y = 0
    }
  }, [camera, playing, sea, size.width, size.height])

  // The highlighted group of skills lights up its coral.
  const picked = useRef(-1)
  useEffect(() => {
    const pick = (event: Event) => {
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-colony]') : null
      picked.current = row ? Number(row.dataset.colony) : -1
      invalidate()
    }
    document.addEventListener('pointerover', pick, { passive: true })
    return () => document.removeEventListener('pointerover', pick)
  }, [invalidate])

  // Scrolling and themes also have to reach a scene that stands still.
  useEffect(() => {
    const route_ = journey.current
    route_.wake = invalidate
    invalidate()
    return () => { route_.wake = () => {} }
  }, [journey, invalidate, playing, dark])

  useFrame((_, delta) => {
    if (!view || !route || !above.current || !dive.current || !sunlight.current || !hemisphere.current || !filling.current) return
    const dt = Math.min(delta, 0.08)
    const mouse = pointer.current
    const gap = journey.current.u - travel.current
    // The camera hangs on a spring, so it eases into motion and out of it. The spring
    // tightens the further behind it falls: however fast the page is scrolled, the
    // camera is there when the text comes up. A jump in the menu should not fly
    // through every place on the way.
    if (!playing || journey.current.jumped) {
      travel.current = journey.current.u
      velocity.current = 0
      journey.current.jumped = false
    } else {
      // Small steps, since a dropped frame must not turn into a jolt.
      const step = Math.min(delta, 1 / 30)
      velocity.current = MathUtils.damp(velocity.current, gap * (5 + 7 * Math.min(1.4, Math.abs(gap))), 20, step)
      travel.current += velocity.current * step
    }
    if (playing) {
      if (mouse.event) {
        mouse.active = true
        mouse.targetX = 2 * mouse.event.clientX / size.width - 1
        mouse.targetY = 2 * mouse.event.clientY / size.height - 1
        mouse.event = null
      }
      mouse.x = dampPointer(mouse.x, mouse.targetX, dt)
      mouse.y = dampPointer(mouse.y, mouse.targetY, dt)
    }
    const u = travel.current
    reportCamera(u)
    const pose = poseAt(u, route)
    const station = MathUtils.clamp(Math.round((u - 0.5) / 2), 0, last)
    // Loading and preparing a place takes a moment, so do it at rest and not on the way.
    const resting = Math.floor(u) % 2 === 0
    if (station !== reached && (resting || Math.abs(station - reached) > 1)) setReached(station)

    const yaw = -mouse.x * Math.min(0.032, 0.018 * aspect)
    const tilt = mouse.y * 0.014 * MathUtils.smoothstep(Math.abs(pose.y), 0.1, 1.2)
    const translation = pose.z * 0.9
    camera.rotation.set(pose.pitch - tilt * 0.1, yaw * 0.1, 0, 'YXZ')
    camera.position.set(pose.x - translation * yaw, pose.y - translation * tilt, pose.z)

    // On small screens the opening view sits below the text. Leave it by opening
    // up to the whole screen, and keep the horizon in place on the way.
    const height = MathUtils.lerp(opening, size.height, pose.away)
    if (camera instanceof PerspectiveCamera) {
      const overhang = journey.current.overhang * (1 - pose.away)
      const top = height - size.height - overhang
      const { view: window_ } = camera
      if (!window_ || window_.fullHeight !== height || window_.offsetY !== top || window_.fullWidth !== size.width || window_.height !== size.height) {
        camera.setViewOffset(size.width, height, 0, top, size.width, size.height)
        mirrorCamera.aspect = size.width / height
        mirrorCamera.updateProjectionMatrix()
      }
    }

    // Only draw both sides while a wave can intersect the camera's field of view.
    above.current.visible = camera.position.y > -1
    dive.current.visible = camera.position.y < 1 + 1.55 * (size.height / height - 1)
    // A place on the other side of the surface is drawn once out of sight, or its
    // shaders would hold up the view just as the lens breaks the surface.
    warming.current = resting && !above.current.visible && isCold(culled, above.current)
    if (warming.current) above.current.visible = true
    if (resting && !dive.current.visible && isCold(culled, dive.current)) dive.current.visible = true
    sea.underwater.descent.value = Math.max(0, -camera.position.y * 0.12)
    sea.underwater.haze.value = pose.haze
    // The reef sits below every line of sight that still crosses the waterline.
    if (reef.current) reef.current.visible = camera.position.y < -0.05 && camera.position.x < 38
    if (heavens.current) heavens.current.position.copy(camera.position)
    cullPlaces(culled, camera.position.x)

    // Night falls and lifts gradually when the theme changes.
    nightfall.current = playing ? MathUtils.damp(nightfall.current, dark ? 1 : 0, 3, dt) : dark ? 1 : 0
    const night = nightfall.current
    setMood(pose.dusk, night)
    sunlight.current.color.copy(lights.sun)
    sunlight.current.intensity = lights.sunPower
    hemisphere.current.color.copy(lights.sky)
    hemisphere.current.groundColor.copy(lights.ground)
    hemisphere.current.intensity = lights.hemisphere
    // The tower and the jetty would otherwise turn a dark side to the visitor.
    filling.current.intensity = lights.fill * (region.current > 0 ? 2.6 : 1)
    // The sun is low over the jetty. The moon stays up.
    const [sunX, sunY, sunZ] = view.sun.position
    const { pitch } = view.camera
    const sunDepth = -(sunZ * Math.cos(pitch) + sunY * Math.sin(pitch))
    const sink = 0.128 * Math.max(0, pose.dusk - 0.3) / 0.7 * (1 - night)
    // Seen from the later places, the sun stands over the open water beside the text.
    const drift = pose.away * MathUtils.smoothstep(u, 1.5, 5)
    const x = MathUtils.lerp(sunX / sunDepth, pose.side * 0.5 * route.slope * route.aspect, drift)
    sea.uniforms.sunX.value = x
    sea.uniforms.sunY.value = (sunY * Math.cos(pitch) - sunZ * Math.sin(pitch)) / sunDepth - sink
    refractSun(sea.underwater.sunBelow.value, x, sea.uniforms.sunY.value)
    const stretch = MathUtils.lerp(stacked ? 0.28 : 1, stacked ? 0.8 : 1, pose.away) / route.slope
    sea.uniforms.skyScale.value.set(stretch, -pitch * stretch)

    // Change shores while the surface is out of sight.
    const at = shoreAt(camera.position.x)
    if (at !== region.current) {
      region.current = at
      const { island, buoy, sun } = view
      const far = 1e4
      if (home.current) home.current.visible = at === 0
      if (at === 0) {
        sea.uniforms.island.value.set(island.position[0], island.position[2], 1 / island.scale)
        sea.uniforms.buoy.value.set(buoy.position[0], buoy.position[2], 1 / buoy.scale)
      } else if (at === 1) {
        sea.uniforms.island.value.set(84, -4.5, 1 / 1.25)
        sea.uniforms.buoy.value.set(far, far, 1)
      } else {
        sea.uniforms.island.value.set(far, far, 1)
        sea.uniforms.buoy.value.set(235, 5.6, 1 / 0.5)
      }
      boat.current?.position.setX(view.boat.position[0] + shores[at] + [0, -13, 9][at])
      // Fit the shadow map around whatever stands here.
      const { current: lamp } = sunlight
      const left = at === 0 ? island.position[0] - 3.8 * island.scale : at === 1 ? 78 : 232
      const right = at === 0 ? Math.max(island.position[0] + 4.2 * island.scale, buoy.position[0] + 1.7 * buoy.scale) : at === 1 ? 90 : 247
      const reach = (right - left) / 2 + 0.6 + (at === 1 ? 2.4 : 0)
      sunDirection.value.set(...sun.direction).normalize()
      lamp.target.position.set((left + right) / 2, at === 0 ? 1.6 * island.scale : at === 1 ? 5 : 1, at === 1 ? -4.5 : 0)
      lamp.position.copy(lamp.target.position).addScaledVector(sunDirection.value, 24)
      lamp.target.updateMatrixWorld()
      Object.assign(lamp.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 6, far: 46 })
      lamp.shadow.camera.updateProjectionMatrix()
      lamp.shadow.autoUpdate = false
      lamp.shadow.needsUpdate = true
    }

    // One shoal keeps the diver company, and changes places in between.
    const { underwater } = sea
    const spot = camera.position.x < 21 ? 0 : camera.position.x < 84 ? 1 : camera.position.x < 150 ? 2 : 3
    underwater.shoalAt.value.set([0, 44, 127, 182][spot], [0, -4.6, -0.6, -27][spot], [0, -1, 0, -3][spot])
    underwater.shoalSize.value = spot === 3 ? 0 : 1 - MathUtils.smoothstep(Math.abs(camera.position.x - underwater.shoalAt.value.x), 13, 20)
    if (playing && dive.current.visible && underwater.shoalSize.value > 0) underwater.school.step(dt)

    // The torch is lit in the deep. Without a mouse it searches out the find.
    const deep = MathUtils.smoothstep(-camera.position.y, 11, 24)
    underwater.torchPower.value = deep * (mouse.active || stacked ? 1 : 0.6)
    const lookX = mouse.active ? mouse.x : pose.side
    const lookY = mouse.active ? -mouse.y : -0.3
    aim.set(lookX * route.slope * route.aspect, lookY * route.slope, -1).applyQuaternion(camera.quaternion)
    underwater.torch.value.copy(aim).normalize()
    // The find beside the current project shines brighter than the others.
    const place = (camera.position.x + pose.side * route.slope * route.aspect * 12 - DEEP) / STRIDE
    underwater.lamps.forEach((lamp, k) => {
      const target = play.current.focus === k ? 1.7 : 0.45 + 0.75 * Math.max(0, 1 - Math.abs(place - k) * 1.4)
      lamp.w = playing ? MathUtils.damp(lamp.w, target, 5, dt) : target
    })
    underwater.colony.forEach((glow, k) => {
      const target = picked.current === k ? 0.95 : 0
      glow.value = playing ? MathUtils.damp(glow.value, target, 6, dt) : target
    })

    // The light only exists where the lighthouse is.
    if (beam.current) {
      beam.current.visible = (at === 1 || warming.current) && !!rigged.Beacon
      if (beam.current.visible) light.point(beam.current, rigged.Beacon!, play.current.turn, warming.current ? 0 : 0.42 + 0.5 * night + 1.1 * play.current.beam, camera.position)
    }

    if (warming.current) sunlight.current.shadow.needsUpdate = true

    if (!playing) return
    const t = sea.uniforms.time.value += dt
    invalidate()
    if (!above.current.visible) {
      frameCount.current = 0
      return
    }
    // The palm sways slowly, so its shadow can skip every other frame.
    const { shadow } = sunlight.current
    shadow.needsUpdate = frameCount.current++ % 2 === 0
    if (region.current === 1) {
      // A click gives the light full power and speed, and then it settles again.
      const { current: p } = play
      p.beam *= Math.exp(-0.3 * dt)
      p.spin = MathUtils.damp(p.spin, 0.42 + 2.6 * p.beam, 3, dt)
      p.turn += p.spin * dt
      return
    }
    if (region.current === 2) {
      rigged.Skiff?.position.setY(0.05 * Math.sin(t * 1.3))
      rigged.Skiff?.rotation.set(0.05 * Math.sin(t * 1.1), 0.35 + 0.05 * Math.sin(t * 0.4), 0.025 * Math.sin(t * 0.9))
      rigged.Bottle?.position.setY(0.05 + 0.055 * Math.sin(t * 1.5))
      rigged.Bottle?.rotation.set(0.2 * Math.sin(t * 0.8), 0.5 + 0.16 * Math.sin(t * 0.35), 0.16 + 0.09 * Math.sin(t * 1.5 + 1))
      return
    }
    if (!float.current) return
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
    // A click makes the gull hop and turn towards the visitor.
    const since = t - play.current.glance
    const hop = since < 0.5 ? Math.sin(since * 2 * Math.PI) ** 2 : 0
    gull.node.position.y = gullRest(gull.node) + 0.34 * hop
    gull.node.rotation.set(0, 0.26 * Math.sin(t * 0.85), 0.12 * Math.max(0, Math.sin(t * 1.1)) ** 8)
    const phase = since < 3 ? 6 + since : t % 15
    const glance = MathUtils.smoothstep(phase, 6, 6.85) * (1 - MathUtils.smoothstep(phase, 8.15, 9))
    gullHead.node.rotation.set(0, 2.45 * glance, glance * (0.23 + 0.07 * Math.cos((phase - 6.85) * 4 * Math.PI / 1.3)), 'YXZ')
  })

  // Draw the subjects from below the waterline for the sea to reflect. The sky is
  // left out, since the water shader evaluates the same gradient analytically.
  useFrame(({ gl, scene }) => {
    const renderer = gl as unknown as WebGPURenderer
    const hidden = [water.current, shore.current, dive.current, heavens.current]
    if (!view || (camera.position.y <= 0 && !warming.current)) return
    mirrorCamera.position.copy(camera.position).setY(-camera.position.y)
    mirrorCamera.rotation.set(-camera.rotation.x, camera.rotation.y, 0, 'YXZ')
    mirrorCamera.updateMatrixWorld()
    clipAtSurface(mirrorCamera, renderer.coordinateSystem)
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
    // The frame loop sets the offset, so make it notice the new field of view.
    camera.clearViewOffset()
    camera.view = null
    mirrorCamera.fov = view.camera.fov
    mirrorCamera.near = 0.1
    mirrorCamera.far = 500
    const width = Math.min(1024, Math.round(size.width * 0.75))
    mirror.setSize(width, Math.max(1, Math.round(width / aspect)))
    const { sun } = view
    const { pitch } = view.camera
    sea.uniforms.sunRadius.value = sun.radius / -(sun.position[2] * Math.cos(pitch) + sun.position[1] * Math.sin(pitch))
    region.current = -1
    invalidate()
  }, [aspect, camera, invalidate, mirror, mirrorCamera, sea, size.width, size.height, view])

  if (!view) return null
  const { underwater } = sea
  const [buoyX, , buoyZ] = view.buoy.position
  return (
    <>
      <group ref={dive}>
        <mesh material={underwater.backdrop} frustumCulled={false} renderOrder={1}>
          <planeGeometry args={[2, 2]} />
        </mesh>
        <group ref={reef} visible={false}>
          <Suspense fallback={null}>
            {(near(0) || near(1)) && <Reef underwater={underwater} island={view.island} shoal={shoal} />}
          </Suspense>
        </group>
        <group ref={shoal} />
        <Suspense fallback={null}>
          {(ready || reached > 0) && <Below place="terrain" underwater={underwater} culled={culled} x={140} reach={1e3} />}
        </Suspense>
        <Suspense fallback={null}>
          {near(2) && <Below place="wreck" underwater={underwater} floor={13.6} culled={culled} x={42} reach={36} />}
        </Suspense>
        <Suspense fallback={null}>
          {near(3) && <Below place="lighthouse" underwater={underwater} floor={16} culled={culled} x={84} reach={40} />}
        </Suspense>
        <Suspense fallback={null}>
          {near(4) && <Below place="garden" underwater={underwater} floor={8.6} culled={culled} x={126} reach={40} />}
        </Suspense>
        <Suspense fallback={null}>
          {near(5) && <Below place="deep" underwater={underwater} culled={culled} x={182} reach={44} />}
          {near(5) && lampAt.map((position, k) => (
            <mesh key={k} position={position} material={underwater.halos[k]} renderOrder={2.98}>
              <planeGeometry args={[7.5, 7.5]} />
            </mesh>
          ))}
        </Suspense>
        <Suspense fallback={null}>
          {near(6) && <Below place="jetty" underwater={underwater} floor={7.6} culled={culled} x={236} />}
        </Suspense>
        <mesh material={underwater.veil} frustumCulled={false} renderOrder={3}>
          <planeGeometry args={[2, 2]} />
        </mesh>
      </group>
      {/* Outside the group, since every material is prepared anew when a light goes out. */}
      <hemisphereLight ref={hemisphere} />
      <directionalLight ref={filling} {...fill} />
      <directionalLight ref={sunlight} castShadow shadow-radius={2.5}
        shadow-mapSize={size.width < 768 ? 1024 : 2048} shadow-bias={-0.0006} shadow-normalBias={0.03} />
      <group ref={above}>
        <mesh ref={heavens} material={sea.heavens} frustumCulled={false} renderOrder={-1}>
          <planeGeometry args={[2, 2]} />
        </mesh>
        <group ref={boat} {...view.boat}>
          <primitive object={rig.boat} />
        </group>
        <mesh ref={water} material={sea.water} frustumCulled={false}>
          <planeGeometry args={[1, 1, size.width < 768 ? 64 : 128, 176]} />
        </mesh>
        <group ref={shore}>
          {[view.island, { position: [84, 0, -4.5] as const, scale: 1.25 }].map((props, i) => (
            <mesh key={i} material={sea.surf} {...props}>
              <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[shoreBand, 3]} />
                <bufferAttribute attach="attributes-depth" args={[shoreDepth, 1]} />
              </bufferGeometry>
            </mesh>
          ))}
        </group>
        <group ref={home}>
          <group {...view.island}>
            <primitive object={rig.island} />
          </group>
          <group ref={float} {...view.buoy}>
            <primitive object={rig.buoy} />
          </group>
        </group>
        <Suspense fallback={null}>
          {near(3) && (
            <Above place="lighthouse" culled={culled} x={84} rigged={rigged}>
              <group ref={beam} visible={false}>
                <primitive object={light.object} />
              </group>
            </Above>
          )}
        </Suspense>
        <Suspense fallback={null}>
          {near(6) && <Above place="jetty" culled={culled} x={236} rigged={rigged} />}
        </Suspense>
      </group>
      {stops[reached].id === 'hero' && (
        <Touchable position={[buoyX, 0.9 * view.buoy.scale, buoyZ]} radius={1.3 * view.buoy.scale} hint="Hälsa på måsen" onHint={onHint}
          onTouch={() => { play.current.glance = sea.uniforms.time.value }} />
      )}
      {stops[reached].id === 'education' && (
        <Touchable position={[83.6, 7, -5.7]} radius={[3, 6, 3]} hint="Snurra på fyrljuset" onHint={onHint}
          onTouch={() => {
            if (playing) play.current.beam = 1
            // Turn it a step at a time when nothing else moves.
            else play.current.turn += 0.6
            invalidate()
          }} />
      )}
      {stops[reached].id === 'projects' && Array.from({ length: finds }, (_, k) => (
        <Touchable key={k} position={[DEEP + k * STRIDE, -32.2, 0.6]} radius={2.4} hint="Öppna fyndet"
          onHint={hint => { play.current.focus = hint ? k : -1; onHint(hint) }}
          onTouch={() => openFind(k)} />
      ))}
      {stops[reached].id === 'contact' && (
        <>
          <Touchable position={[235, 0.1, 5.6]} radius={0.85} hint="Öppna flaskposten" onHint={onHint} onTouch={writeLetter} />
          <Touchable position={[239.6, 2.4, -0.35]} radius={0.75} hint="Lägg ett brev på lådan" onHint={onHint} onTouch={writeLetter} />
        </>
      )}
    </>
  )
}

/** Moves the near plane to the surface, so what stands below it is not reflected. */
function clipAtSurface(mirrored: PerspectiveCamera, system: PerspectiveCamera['coordinateSystem']) {
  mirrored.coordinateSystem = system
  mirrored.updateProjectionMatrix()
  const { elements: e } = mirrored.projectionMatrix
  const { normal } = surface.set(up, 0).applyMatrix4(mirrored.matrixWorldInverse)
  const scale = 1 / (normal.x * (Math.sign(normal.x) + e[8]) / e[0] + normal.y * (Math.sign(normal.y) + e[9]) / e[5]
    - normal.z + surface.constant * (1 + e[10]) / e[14])
  e[2] = normal.x * scale
  e[6] = normal.y * scale
  e[10] = normal.z * scale + (system === WebGPUCoordinateSystem ? 0 : 1)
  e[14] = surface.constant * scale
  mirrored.projectionMatrixInverse.copy(mirrored.projectionMatrix).invert()
}

const rests = new WeakMap<Object3D, number>()
function gullRest(node: Object3D) {
  const rest = rests.get(node) ?? node.position.y
  rests.set(node, rest)
  return rest
}

// The same actions exist as ordinary controls in the page.
function openFind(k: number) {
  const card = document.querySelectorAll<HTMLElement>('.project-card')[k]
  const details = card?.querySelector<HTMLDetailsElement>('.project-content details')
  if (!details) return
  details.open = true
  details.querySelector('summary')?.focus({ preventScroll: true })
}
function writeLetter() {
  document.querySelector<HTMLAnchorElement>('#contact a[href^="mailto:"]')?.click()
}
