import { Color, Mesh, Vector3, type Group, type Object3D, type Quaternion } from 'three'
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import { attribute, dot, float, mix, mx_noise_float, normalWorld, positionLocal, sin, smoothstep, uniform, vec3 } from 'three/tsl'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import url from '../../assets/hero-scene.glb?url'
import { palette } from './composition'
import { mood, time } from './mood'

export const modelUrl = url
export function configureLoader(loader: GLTFLoader) {
  loader.setMeshoptDecoder(MeshoptDecoder)
}

// Direction towards the sun, for the light that passes through leaves and canvas.
export const sunDirection = uniform(new Vector3(0, 1, 0))

const tint = attribute<'vec3'>('color', 'vec3')
function translucent(roughness: number, amount: number) {
  const material = new MeshStandardNodeMaterial({ roughness, vertexColors: true, side: 2 })
  const behind = dot(normalWorld, sunDirection).negate().max(0) as Node<'float'>
  material.emissiveNode = tint.mul(mood.sun).mul(amount / Math.PI).mul(behind)
  return material
}

// Blender names the material, the page decides how it reacts to light. The base
// colour and the ambient occlusion are baked into the vertex colours.
function createMaterials() {
  const sand = new MeshStandardNodeMaterial({ roughness: 0.95 })
  const grain = mx_noise_float(positionLocal.xz.mul(30)).mul(0.035).add(mx_noise_float(positionLocal.xz.mul(9)).mul(0.03))
  sand.colorNode = tint.mul(float(1).add(grain))
  const far = new MeshBasicNodeMaterial({ side: 2 })
  const { r, g, b } = new Color(palette.horizon)
  far.colorNode = mix(tint, vec3(r, g, b), smoothstep(-2, 6, positionLocal.y).mul(0.1).add(0.12)).mul(mood.far)
  // A flag, held along its left edge
  const flag = translucent(0.88, 0.3)
  const out = positionLocal.x.mul(0.5).add(0.5)
  flag.positionNode = positionLocal.add(vec3(0, sin(out.mul(4).sub(time.mul(3))).mul(out).mul(0.06), sin(out.mul(7).sub(time.mul(5))).mul(out).mul(0.17)))
  return {
    Matte: new MeshStandardNodeMaterial({ roughness: 0.86, vertexColors: true }),
    Gloss: new MeshStandardNodeMaterial({ roughness: 0.36, vertexColors: true }),
    Leaf: translucent(0.6, 0.75),
    Cloth: translucent(0.88, 0.3),
    Glow: new MeshBasicNodeMaterial({ vertexColors: true }),
    Sand: sand,
    Far: far,
    Flag: flag,
    Glass: new MeshStandardNodeMaterial({ roughness: 0.08, vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false }),
  }
}

type Part = { node: Object3D; rest: Quaternion }
const materials = createMaterials()
export function dressAbove(scene: Object3D) {
  scene.traverse(object => {
    if (!(object instanceof Mesh)) return
    const name = (object.parent?.name === 'Flag' ? 'Flag' : object.material.name) as keyof typeof materials
    if (object.material === materials[name] || object.userData.dressed) return
    object.userData.dressed = true
    object.material = materials[name] ?? materials.Matte
    object.castShadow = !['Sand', 'Far', 'Glow', 'Glass'].includes(name)
    object.receiveShadow = object.castShadow || name === 'Sand'
  })
}

function rig(scene: Group) {
  dressAbove(scene)
  const find = (name: string): Part => {
    const node = scene.getObjectByName(name)
    if (!node) throw new Error(`hero-scene.glb saknar ${name}`)
    return { node, rest: node.quaternion.clone() }
  }
  const blades = (name: string) => find(name).node.children.filter(child => !(child instanceof Mesh))
    .map(node => ({ node, rest: node.quaternion.clone() }))
  return {
    island: find('Island').node, buoy: find('Buoy').node, boat: find('Boat').node,
    fronds: blades('crown').filter(({ node }) => node.name.startsWith('frond')), tufts: blades('grass'),
    gull: find('gull'), gullHead: find('gullHead'), head: find('head'),
    hands: [find('handLeft'), find('handRight')],
  }
}

// The loader caches the file, so a remounted scene must reuse the same rig.
const rigs = new WeakMap<Group, ReturnType<typeof rig>>()
export function getRig(scene: Group) {
  const known = rigs.get(scene) ?? rig(scene)
  rigs.set(scene, known)
  return known
}
