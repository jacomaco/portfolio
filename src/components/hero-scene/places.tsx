import { useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react'
import { useLoader, useThree, type ThreeEvent } from '@react-three/fiber'
import { ConeGeometry, CustomBlending, Group, Mesh, OneFactor, PlaneGeometry, ZeroFactor, type Object3D, type Vector3 } from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { abs, cameraPosition, dot, exp, length, normalize, normalWorld, positionWorld, pow, smoothstep, uniform, uv, vec3 } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { configureLoader, dressAbove } from './models'
import type { createSea } from './sea'

type Underwater = ReturnType<typeof createSea>['underwater']
export type Place = 'terrain' | 'wreck' | 'lighthouse' | 'garden' | 'deep' | 'jetty'

const files = import.meta.glob<string>('../../assets/world/*.glb', { query: '?url', import: 'default', eager: true })
const urlOf = (place: Place) => files[`../../assets/world/${place}.glb`]
export const preloadPlace = (place: Place) => useLoader.preload(GLTFLoader, urlOf(place), configureLoader)

// The loader caches the file, and each half moves to a parent of its own.
type Halves = { above?: Object3D; below?: Object3D }
const halves = new WeakMap<Group, Halves>()
function usePlace(place: Place) {
  const { scene } = useLoader(GLTFLoader, urlOf(place), configureLoader)
  let known = halves.get(scene)
  if (!known) {
    known = { above: scene.getObjectByName(`${place}Above`), below: scene.getObjectByName(`${place}Below`) }
    halves.set(scene, known)
  }
  return known
}

type Entry = { x: number; reach: number; warm: 0 | 1 | 2 }
export type Culled = Map<Object3D, Entry>
function useCulling(object: Object3D | undefined, culled: Culled, x: number, reach: number) {
  const invalidate = useThree(state => state.invalidate)
  useLayoutEffect(() => {
    if (!object) return
    culled.set(object, { x, reach, warm: 0 })
    invalidate()
    return () => { culled.delete(object) }
  }, [object, culled, x, reach, invalidate])
}

/** Whether something in this half of the world has yet to be drawn a first time. */
export function isCold(culled: Culled, half: Object3D) {
  for (const [object, entry] of culled) if (entry.warm < 2 && object.parent === half) return true
  return false
}

/** Hides the places that are out of range. Each one is drawn once off screen as it
 *  arrives, so its shaders are ready before the camera gets there. */
export function cullPlaces(culled: Culled, x: number) {
  culled.forEach((entry, object) => {
    const near = Math.abs(x - entry.x) < entry.reach
    if (entry.warm < 2 && object.parent?.visible) {
      entry.warm++
      object.traverse(part => {
        if (entry.warm === 1) part.userData.culls = part.frustumCulled
        part.frustumCulled = entry.warm === 2 && part.userData.culls
      })
      object.visible = entry.warm === 1 || near
    } else object.visible = near
  })
}

export function Below({ place, underwater, floor, culled, x, reach = 34 }: {
  place: Place; underwater: Underwater; floor?: number; culled: Culled; x: number; reach?: number
}) {
  const { below } = usePlace(place)
  useMemo(() => below && underwater.dress(below, floor), [below, underwater, floor])
  useCulling(below, culled, x, reach)
  return below ? <primitive object={below} /> : null
}

export type Rigged = Partial<Record<'Beacon' | 'Skiff' | 'Bottle', Object3D>>
export function Above({ place, culled, x, rigged, children }: {
  place: Place; culled: Culled; x: number; rigged: Rigged; children?: ReactNode
}) {
  const { above } = usePlace(place)
  useMemo(() => above && dressAbove(above), [above])
  useCulling(above, culled, x, 60)
  useLayoutEffect(() => {
    for (const name of ['Beacon', 'Skiff', 'Bottle'] as const) {
      const node = above?.getObjectByName(name)
      if (node) rigged[name] = node
    }
    if (place === 'lighthouse' && !rigged.Beacon) console.error('lighthouse.glb saknar Beacon, så fyrljuset syns inte')
  }, [above, place, rigged])
  return above ? <><primitive object={above} />{children}</> : null
}

// ------------------------------------------------------------ the light beam
const reach = 40
/** Two beams from the lamp and the glare around it. */
export function createBeam() {
  const power = uniform(0)
  const glare = uniform(0)
  const warm = vec3(1, 0.86, 0.56)
  // Adds light without covering what is behind, also in the mirror image that the
  // sea reflects.
  const lit = {
    transparent: true, depthWrite: false, side: 2, blending: CustomBlending,
    blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  } as const
  const cone = new ConeGeometry(2.5, reach, 48, 1, true)
  // Point the tip at the lamp, with the beam along x.
  cone.translate(0, -reach / 2, 0).rotateZ(Math.PI / 2)
  const air = new MeshBasicNodeMaterial(lit)
  // Thin at the edges like lit air, and fading along the way
  const facing = abs(dot(normalWorld, normalize(cameraPosition.sub(positionWorld))))
  const along = uv().y
  air.colorNode = warm.mul(pow(facing, 1.5).mul(0.4).add(pow(facing, 7).mul(0.35)))
    .mul(pow(along, 2.4)).mul(smoothstep(1, 0.985, along)).mul(power)

  // Glare arises in the eye, so it lies over the bars and the roof as well.
  const flare = new MeshBasicNodeMaterial({ ...lit, depthTest: false })
  const at = uv().sub(0.5).mul(2)
  const d = length(at)
  const rim = smoothstep(1, 0.6, d)
  const streak = exp(abs(at.y).mul(-26)).mul(exp(abs(at.x).mul(-3.2)))
  flare.colorNode = warm.mul(exp(d.mul(-15)).mul(0.8).add(exp(d.mul(-5)).mul(0.17)).mul(power.mul(0.5).add(glare))
    .add(streak.mul(glare).mul(0.7))).mul(rim)

  const beams = new Group()
  for (const angle of [0, Math.PI]) {
    const mesh = new Mesh(cone, air)
    mesh.rotation.y = angle
    beams.add(mesh)
  }
  // The camera always looks along the z axis, and so does the glare.
  const plane = new PlaneGeometry(13, 13)
  const halo = new Mesh(plane, flare)
  const object = new Group().add(beams, halo)
  object.traverse(part => {
    part.renderOrder = 5
    part.frustumCulled = false
  })
  return {
    object,
    /** Hangs the light on the lamp. The skerry is scaled, so use its world position. */
    point(parent: Object3D, lamp: Object3D, turn: number, strength: number, eye: Vector3) {
      lamp.updateWorldMatrix(true, false)
      parent.position.setFromMatrixPosition(lamp.matrixWorld)
      beams.rotation.y = lamp.rotation.y = turn
      power.value = strength
      // It blinds for a moment as one of the beams sweeps past the viewer.
      const x = eye.x - parent.position.x
      const z = eye.z - parent.position.z
      glare.value = strength * Math.abs((Math.cos(turn) * x - Math.sin(turn) * z) / Math.hypot(x, z)) ** 40
    },
    dispose() {
      for (const item of [cone, plane, air, flare]) item.dispose()
    },
  }
}

// ------------------------------------------------------- things to click on
/** Clicks land on the page, so ignore those meant for the text in front. */
export const onPage = (event: Event) =>
  event.target instanceof Element && !!event.target.closest('a, button, summary, .panel, .navbar, .hud')

export function Touchable({ position, radius, hint, onHint, onTouch }: {
  position: [number, number, number]; radius: number | [number, number, number]; hint: string
  onHint: (hint: string | null) => void; onTouch: () => void
}) {
  useEffect(() => () => onHint(null), [onHint])
  const over = (event: ThreeEvent<PointerEvent>) => onHint(onPage(event.nativeEvent) ? null : hint)
  return (
    <mesh
      visible={false} position={position} scale={radius}
      onPointerMove={over}
      onPointerOut={() => onHint(null)}
      onClick={event => {
        if (onPage(event.nativeEvent) || event.delta > 8) return
        event.stopPropagation()
        onTouch()
      }}
    >
      <sphereGeometry args={[1, 12, 8]} />
    </mesh>
  )
}
