import { useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react'
import { useLoader, useThree, type ThreeEvent } from '@react-three/fiber'
import { ConeGeometry, type Group, type Object3D } from 'three'
import { AdditiveBlending, MeshBasicNodeMaterial } from 'three/webgpu'
import { abs, cameraPosition, dot, normalize, normalWorld, positionWorld, pow, smoothstep, uniform, uv } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { configureLoader, dressAbove } from './models'
import { mood } from './mood'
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
  }, [above, rigged])
  return above ? <><primitive object={above} />{children}</> : null
}

// ------------------------------------------------------------ the light beam
export const beamPower = uniform(0.4)
const reach = 34
export function createBeam() {
  const geometry = new ConeGeometry(2.6, reach, 40, 1, true)
  // Point the tip at the lamp, with the beam along x.
  geometry.translate(0, -reach / 2, 0).rotateZ(Math.PI / 2)
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: 2 })
  const eye = normalize(cameraPosition.sub(positionWorld))
  // Thin at the edges like lit air, and fading along the way
  const edge = pow(abs(dot(normalWorld, eye)), 1.6)
  const along = uv().y
  material.colorNode = mood.glow.mul(edge).mul(pow(along, 2.2)).mul(smoothstep(1, 0.97, along)).mul(beamPower)
  return { geometry, material }
}

// ------------------------------------------------------- things to click on
/** Clicks land on the page, so ignore those meant for the text in front. */
export const onPage = (event: Event) =>
  event.target instanceof Element && !!event.target.closest('a, button, summary, .panel, .navbar, .hud')

export function Touchable({ position, radius, hint, onHint, onTouch }: {
  position: [number, number, number]; radius: number; hint: string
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
