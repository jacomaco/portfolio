import { Color, Mesh, Vector3, type Group, type Object3D, type Quaternion } from 'three'
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import { attribute, dot, float, mix, mx_noise_float, normalWorld, positionLocal, smoothstep, uniform, vec3 } from 'three/tsl'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import url from '../../assets/hero-scene.glb?url'
import { palette } from './composition'
import { sun } from './lighting'

export const modelUrl = url
export function configureLoader(loader: GLTFLoader) {
  loader.setMeshoptDecoder(MeshoptDecoder)
}

// Direction towards the sun, for the light that passes through leaves and canvas.
export const sunDirection = uniform(new Vector3(0, 1, 0))

const tint = attribute<'vec3'>('color', 'vec3')
function translucent(roughness: number, amount: number) {
  const material = new MeshStandardNodeMaterial({ roughness, vertexColors: true, side: 2 })
  const { r, g, b } = new Color(sun.color).multiplyScalar(sun.intensity / Math.PI * amount)
  const behind = dot(normalWorld, sunDirection).negate().max(0) as Node<'float'>
  material.emissiveNode = tint.mul(vec3(r, g, b)).mul(behind)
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
  far.colorNode = mix(tint, vec3(r, g, b), smoothstep(-2, 6, positionLocal.y).mul(0.1).add(0.12))
  return {
    Matte: new MeshStandardNodeMaterial({ roughness: 0.86, vertexColors: true }),
    Gloss: new MeshStandardNodeMaterial({ roughness: 0.36, vertexColors: true }),
    Leaf: translucent(0.6, 0.75),
    Cloth: translucent(0.88, 0.3),
    Glow: new MeshBasicNodeMaterial({ vertexColors: true }),
    Sand: sand,
    Far: far,
  }
}

type Part = { node: Object3D; rest: Quaternion }
function rig(scene: Group) {
  const materials = createMaterials()
  scene.traverse(object => {
    if (!(object instanceof Mesh)) return
    const name = object.material.name as keyof typeof materials
    object.material = materials[name] ?? materials.Matte
    object.castShadow = name !== 'Sand' && name !== 'Far' && name !== 'Glow'
    object.receiveShadow = object.castShadow || name === 'Sand'
  })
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
