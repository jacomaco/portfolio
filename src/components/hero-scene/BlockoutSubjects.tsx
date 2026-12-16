import { createContext, Fragment, useContext, useLayoutEffect, useRef } from 'react'
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Quaternion, TubeGeometry, Vector3, type Group, type Mesh, type MeshBasicMaterial } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { palette } from './composition'
import { bakeIsland } from './lighting'

type Point = [number, number, number]
const up = new Vector3(0, 1, 0)
const Baked = createContext(false)

function Surface({ color }: { color: string }) {
  return useContext(Baked) ? <meshBasicMaterial color={color} vertexColors /> : <meshLambertMaterial color={color} />
}

// Weld the triangle seams before averaging normals across each handmade surface.
function smooth(positions: number[]) {
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  const indexed = mergeVertices(mesh)
  indexed.computeVertexNormals()
  return indexed
}

function Rod({ from, to, radius, tip = radius, color }: {
  from: Point; to: Point; radius: number; tip?: number; color: string
}) {
  const axis = new Vector3(...to).sub(new Vector3(...from))
  const length = axis.length()
  const center = new Vector3(...from).addScaledVector(axis, 0.5)
  const rotation = new Quaternion().setFromUnitVectors(up, axis.normalize())
  return (
    <mesh position={center} quaternion={rotation}>
      <cylinderGeometry args={[tip, radius, length, 16]} />
      <Surface color={color} />
    </mesh>
  )
}

function Oval({ at, size, color, tilt = 0 }: { at: Point; size: Point; color: string; tilt?: number }) {
  return (
    <mesh position={at} scale={size} rotation-x={tilt}>
      <sphereGeometry args={[1, 24, 16]} />
      <Surface color={color} />
    </mesh>
  )
}

// A flat central shelf and a sloping perimeter that crosses the waterline.
const seatHeight = 0.58
const contour = [
  [-3.12, -0.72], [-2.92, -2.15], [-2.18, -3.44], [-1.02, -4.19], [0.36, -4.37],
  [1.84, -3.95], [2.91, -2.83], [3.43, -1.47], [3.53, 0.04], [3.24, 1.56],
  [2.55, 2.85], [1.62, 3.85], [0.44, 4.23], [-0.6, 3.87], [-1.47, 2.95],
  [-2.36, 1.65], [-2.94, 0.55],
]
const coastline = new CatmullRomCurve3(contour.map(([x, z]) => new Vector3(x, 0, z)), true)
const shore = coastline.getPoints(contour.length * 5).slice(0, -1).map(({ x, z }) => [x, z])
const rings = [
  [0.72, seatHeight, 0.68], [0.79, 0.55, 0.75], [0.85, 0.37, 0.82],
  [0.91, 0.14, 0.91], [1, 0, 1], [1.08, -0.12, 1.08],
].map(([width, y, depth]) => shore.map(([x, z]) => [x * width, y, z * depth]))

// A narrow strip follows the same contour as the sand, even as the camera moves.
const shallows = shore.map(([x, z]) => [x * 1.36, 0, z * 1.36])
const inner = shore.map(([x, z]) => [x * 0.97, 0, z * 0.97])
export const shoreBand = new Float32Array(shore.flatMap((_, i) => {
  const next = (i + 1) % shore.length
  return [...inner[i], ...inner[next], ...shallows[i], ...shallows[i], ...inner[next], ...shallows[next]]
}))
export const shoreDepth = new Float32Array(shore.flatMap(() => [0, 0, 1, 1, 0, 1]))
const sand = smooth(shore.flatMap((_, i) => {
  const next = (i + 1) % shore.length
  const triangles = [0, seatHeight, 0, ...rings[0][next], ...rings[0][i]]
  for (let j = 1; j < rings.length; j++) {
    const a = rings[j - 1], b = rings[j]
    triangles.push(...a[i], ...a[next], ...b[i], ...b[i], ...a[next], ...b[next])
  }
  return triangles
}))
const sandPosition = sand.getAttribute('position')
const uv = new BufferAttribute(new Float32Array(sandPosition.count * 2), 2)
for (let i = 0; i < sandPosition.count; i++) {
  uv.setXY(i, 0.5 + sandPosition.getX(i) / 10, 0.5 + sandPosition.getZ(i) / 10)
}
sand.setAttribute('uv', uv)

// Each pair of facets forms a raised rib with a scalloped outer lip.
function shellGeometry() {
  const positions: number[] = [0, 0, -0.13]
  const indices: number[] = []
  for (let i = 0; i <= 16; i++) {
    const angle = (i - 8) * 0.135
    const ridge = i % 2
    const radius = 0.32 + ridge * 0.025
    const x = Math.sin(angle), z = Math.cos(angle)
    positions.push(0.22 * x, (0.105 + ridge * 0.05) * z, 0.22 * z - 0.13)
    positions.push(radius * x, 0.015 + ridge * 0.02, radius * z - 0.13)
    if (i > 0) {
      const j = i * 2
      indices.push(0, j - 1, j + 1, j - 1, j, j + 1, j, j + 2, j + 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}
const shell = shellGeometry()
const shells = [
  { x: -0.9, z: 1.69, scale: 0.92, yaw: 2.72, color: '#fff2de' },
  { x: -0.45, z: 1.98, scale: 0.65, yaw: 3.92, color: '#ff9382' },
  { x: 0.72, z: 2.38, scale: 0.82, yaw: 3.35, color: '#ffd0be' },
  { x: 1.89, z: 1.36, scale: 0.75, yaw: 2.55, color: '#fff6e3' },
]

const tufts = [
  [-1.42, 0.34, 1.12, -0.30], [-1.07, 0.57, 0.78, 0.32],
  [-0.35, 0.43, 0.88, -0.18], [-1.68, -0.68, 0.68, 0.55],
  [-1.65, -0.13, 0.82, 1.1], [-1.12, -0.48, 1.05, -0.8],
  [-0.81, 0.68, 0.72, 1.35], [-0.18, -0.36, 0.66, -1.1],
]

function grassGeometry() {
  const positions = new BufferAttribute(new Float32Array(15 * 5 * 3), 3)
  const colors = new BufferAttribute(new Float32Array(positions.array.length), 3)
  const indices: number[] = []
  const rootColor = new Color('#406239')
  const tipColor = new Color('#A5B95B')
  const middle = rootColor.clone().lerp(tipColor, 0.55)
  for (let fan = 0; fan < 3; fan++) {
    const cos = Math.cos(fan * Math.PI / 3)
    const sin = Math.sin(fan * Math.PI / 3)
    const vertex = (i: number, x: number, y: number, z: number, color: Color) => {
      positions.setXYZ(i, x * cos + z * sin, y, z * cos - x * sin)
      colors.setXYZ(i, color.r, color.g, color.b)
    }
    for (let blade = 0; blade < 5; blade++) {
      const i = fan * 5 + blade
      const start = i * 5
      const s = (blade - 2) / 2
      const z = 0.055 * Math.sin(i * 2.4)
      const half = 0.045 + 0.005 * Math.sin(i * 3.7)
      const height = 0.255 + 0.13 * (1 - Math.abs(s)) + 0.035 * Math.sin(i * 4)
      vertex(start, 0.11 * s - half, 0, z, rootColor)
      vertex(start + 1, 0.11 * s + half, 0, z, rootColor)
      vertex(start + 2, 0.18 * s - half * 0.65, height * 0.55, z * 0.6, middle)
      vertex(start + 3, 0.18 * s + half * 0.65, height * 0.55, z * 0.6, middle)
      vertex(start + 4, 0.34 * s, height, -z, tipColor)
      indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3, start + 2, start + 3, start + 4)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', positions)
  geometry.setAttribute('color', colors)
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}
const grass = grassGeometry()

// Paired leaflets sweep out from the curved spine of each frond.
const leafTriangles: number[] = []
function spine(t: number): Point {
  return [t, 1.48 * t * (1 - t) - 0.24 * t, 0]
}
for (let i = 0; i < 12; i++) {
  const t = i / 12
  const root = spine(t)
  const next = spine(t + 1 / 12)
  const width = 0.06 + 0.16 * Math.sin(Math.PI * t)
  for (const side of [-1, 1]) {
    const tip = spine(t + 0.12)
    tip[1] -= width * 0.88
    tip[2] = side * width
    const edge = spine(t + 0.17)
    edge[1] -= width * 0.65
    edge[2] = side * width * 0.82
    if (side > 0) leafTriangles.push(...root, ...tip, ...next, ...tip, ...edge, ...next)
    else leafTriangles.push(...root, ...next, ...tip, ...tip, ...next, ...edge)
  }
}
const frond = smooth(leafTriangles)
const leaves = [
  [0.12, -0.23, 1.76], [0.74, 0.19, 1.77], [1.51, 0.59, 1.47], [2.55, 0.36, 1.65],
  [3.12, 0.05, 1.96], [3.91, -0.32, 1.56], [4.98, -0.39, 1.36], [5.61, -0.09, 1.69],
]
const trunk: Point[] = [[-0.51, 0.5, 0], [-0.7, 1.42, 0], [-0.71, 2.2, 0], [-0.47, 2.98, 0], [0.02, 3.7, 0]]
const stem = new TubeGeometry(new CatmullRomCurve3(trunk.map(p => new Vector3(...p))), 24, 0.24, 16)
const stemPosition = stem.attributes.position
const vertex = new Vector3()
const radial = new Vector3()
for (let i = 0; i < stemPosition.count; i++) {
  radial.fromBufferAttribute(stem.attributes.normal, i)
  vertex.fromBufferAttribute(stemPosition, i).addScaledVector(radial, -0.11 * stem.attributes.uv.getX(i))
  stemPosition.setXYZ(i, vertex.x, vertex.y, vertex.z)
}

function Palm() {
  return (
    <group>
      <mesh geometry={stem}>
        <meshBasicMaterial color={palette.trunk} vertexColors />
      </mesh>
      <group name="crown" position={trunk[trunk.length - 1]}>
        {leaves.map(([yaw, tilt, length]) => (
          <mesh key={yaw} geometry={frond} rotation={[0, yaw, tilt, 'YXZ']} scale={length}>
            <meshLambertMaterial color={palette.palm} side={DoubleSide} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

// The fringe ends above the eyes; the longer back curls out at the collar.
const hairVertices: number[] = []
function hairSection(i: number): Point[] {
  const angle = i * Math.PI / 32
  const front = Math.max(0, -Math.cos(angle))
  const wave = Math.sin(11 * angle) + 0.45 * Math.cos(7 * angle)
  const hem = 1.62 + 0.29 * front ** 2 + 0.045 * wave
  const rings = [
    [0, 2.22, 0], [0.19, 2.17, 0.1], [0.305, 2.04, 0.18],
    [0.32, 1.95, 0], [0.295, (1.95 + hem) / 2, -0.13],
    [0.278, hem + 0.055, -0.04], [0.31, hem, 0.08],
    [0.19, hem + 0.05, 0.08],
  ]
  return rings.map(([radius, y, twist]) => {
    const r = radius * (1 + 0.065 * wave)
    return [0.94 * r * Math.sin(angle + twist), y, 0.42 + r * Math.cos(angle + twist) + Math.max(0, 1.88 - y) * 0.2]
  })
}
let previous = hairSection(0)
for (let i = 1; i <= 64; i++) {
  const section = hairSection(i)
  for (let j = 1; j < section.length; j++) {
    hairVertices.push(...previous[j - 1], ...previous[j], ...section[j])
    if (j > 1) hairVertices.push(...previous[j - 1], ...section[j], ...section[j - 1])
  }
  previous = section
}
const hair = smooth(hairVertices)

const framePoints = [
  [0.025, 1.839, 0.11], [0.2, 1.839, 0.166], [0.215, 1.82, 0.174],
  [0.198, 1.729, 0.165], [0.054, 1.728, 0.116], [0.03, 1.743, 0.111],
]
const glassesFrame = new TubeGeometry(new CatmullRomCurve3(framePoints.map(p => new Vector3(...p)), true), 24, 0.014, 6, true)
const frames = '#24243a'

function Glasses() {
  return (
    <group>
      <Rod from={[-0.035, 1.813, 0.105]} to={[0.035, 1.813, 0.105]} radius={0.014} color={frames} />
      {[-1, 1].map(side => (
        <group key={side} scale-x={side}>
          <mesh geometry={glassesFrame}>
            <meshLambertMaterial color={frames} />
          </mesh>
          <Rod from={[0.21, 1.818, 0.169]} to={[0.265, 1.806, 0.385]} radius={0.018} color={frames} />
        </group>
      ))}
    </group>
  )
}

function DeckChair() {
  return (
    <group position={[1.16, seatHeight, 0.34]} rotation-y={-0.78}>
      {[-1, 1].map(side => {
        const x = side * 0.51
        return (
          <Fragment key={side}>
            <Rod from={[x, 0, -0.71]} to={[x, 0.62, 0.27]} radius={0.055} color={palette.wood} />
            <Rod from={[x, 0.48, 0.2]} to={[x, 1.56, 0.8]} radius={0.055} color={palette.wood} />
            <Rod from={[x, 0, 0.67]} to={[x, 0.66, -0.68]} radius={0.055} color={palette.wood} />
            <Rod from={[x, 0.8, 0.45]} to={[x, 0.8, -0.45]} radius={0.05} color={palette.wood} />
            <Rod from={[x, 0.53, -0.36]} to={[x, 0.8, -0.36]} radius={0.035} color={palette.wood} />
            <Rod from={[x, 0.34, -0.17]} to={[side * 0.58, 0.34, -0.17]} radius={0.045} color={palette.cream} />
          </Fragment>
        )
      })}
      {[-3, -2, -1, 0, 1, 2, 3].map(i => {
        const color = i % 2 ? palette.red : palette.cream
        return (
          <group key={i} position={[i * 0.14, 0.49, 0.2]}>
            <mesh position={[0, 0.52, 0.29]} rotation-x={0.51}>
              <boxGeometry args={[0.14, 1.2, 0.045]} />
              <meshBasicMaterial color={color} vertexColors />
            </mesh>
            <mesh position={[0, 0.055, -0.44]} rotation-x={0.13}>
              <boxGeometry args={[0.14, 0.045, 0.9]} />
              <meshBasicMaterial color={color} vertexColors />
            </mesh>
          </group>
        )
      })}
      <SeatedAvatar />
    </group>
  )
}

function codeGeometry() {
  const turquoise = new Color('#65E6DE')
  const cream = new Color(palette.shirt)
  const gold = new Color(palette.horizon)
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  function line(x: number, y: number, width: number, color: Color) {
    const i = positions.length / 3
    const right = x + width
    const top = y + 0.038
    positions.push(x, y, 0, right, y, 0, x, top, 0, right, top, 0)
    for (let j = 0; j < 4; j++) colors.push(color.r, color.g, color.b)
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
  }
  line(-0.34, 0.43, 0.42, turquoise)
  line(-0.26, 0.35, 0.51, cream)
  line(-0.18, 0.27, 0.33, gold)
  line(-0.26, 0.19, 0.45, turquoise)
  line(-0.34, 0.11, 0.18, cream)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}
const code = codeGeometry()

function Laptop() {
  return (
    <group>
      <mesh position={[0, 0.96, -0.48]}>
        <boxGeometry args={[0.9, 0.045, 0.55]} />
        <Surface color="#71839b" />
      </mesh>
      <mesh position={[0, 0.984, -0.51]}>
        <boxGeometry args={[0.8, 0.012, 0.36]} />
        <Surface color="#26344b" />
      </mesh>
      <group position={[0, 0.98, -0.755]} rotation-x={-0.24}>
        <mesh position={[0, 0.285, 0]}>
          <boxGeometry args={[0.9, 0.57, 0.04]} />
          <Surface color="#71839b" />
        </mesh>
        <mesh position={[0, 0.285, 0.023]}>
          <boxGeometry args={[0.82, 0.49, 0.012]} />
          <Surface color="#172338" />
        </mesh>
        <mesh geometry={code} position-z={0.034}>
          <meshLambertMaterial vertexColors />
        </mesh>
      </group>
    </group>
  )
}

function SeatedAvatar() {
  return (
    <group>
      <Laptop />
      <Oval at={[0, 0.7, 0]} size={[0.34, 0.2, 0.3]} color={palette.shorts} />
      <group position={[0, 1.1, 0.23]} rotation-x={0.48}>
        <mesh scale-z={0.65}>
          <cylinderGeometry args={[0.37, 0.32, 0.72, 24]} />
          <meshBasicMaterial color={palette.shirt} vertexColors />
        </mesh>
        <Oval at={[0, 0.33, 0]} size={[0.41, 0.14, 0.23]} color={palette.shirt} />
        <Rod from={[0, 0.43, 0]} to={[0, 0.48, 0]} radius={0.17} color={palette.shorts} />
      </group>
      <Rod from={[0, 1.45, 0.37]} to={[0, 1.69, 0.42]} radius={0.135} color={palette.skin} />
      <Oval at={[0, 1.79, 0.4]} size={[0.245, 0.31, 0.28]} color={palette.skin} />
      <Glasses />
      <Oval at={[0, 1.77, 0.135]} size={[0.048, 0.056, 0.055]} color={palette.skin} />
      <mesh geometry={hair}>
        <meshBasicMaterial color={palette.hair} vertexColors side={DoubleSide} />
      </mesh>
      {[-1, 1].map(side => {
        const arm = side * 0.48
        const shoulder: Point = [side * 0.34, 1.36, 0.35]
        const elbow: Point = [arm, 0.94, 0.14]
        const knee: Point = [side * 0.23, 0.79, -0.78]
        const ankle: Point = [side * 0.26, 0.11, side > 0 ? -0.95 : -1.23]
        return (
          <Fragment key={side}>
            <Rod from={shoulder} to={elbow} radius={0.12} tip={0.09} color={palette.skin} />
            <Oval at={shoulder} size={[0.145, 0.14, 0.145]} color={palette.shirt} />
            <Rod from={shoulder} to={[side * 0.42, 1.14, 0.24]} radius={0.145} tip={0.15} color={palette.shirt} />
            <Oval at={elbow} size={[0.095, 0.095, 0.095]} color={palette.skin} />
            <Rod from={elbow} to={[side * 0.26, 1.06, -0.27]} radius={0.095} tip={0.063} color={palette.skin} />
            <Oval at={[side * 0.23, 1.055, -0.39]} size={[0.079, 0.065, 0.135]} tilt={-0.05} color={palette.skin} />
            <Rod from={[side * 0.18, 0.69, 0]} to={[side * 0.21, 0.76, -0.55]} radius={0.18} tip={0.17} color={palette.shorts} />
            <Rod from={[side * 0.21, 0.76, -0.53]} to={[side * 0.21, 0.77, -0.57]} radius={0.172} color={palette.cream} />
            <Rod from={[side * 0.21, 0.76, -0.52]} to={knee} radius={0.14} tip={0.12} color={palette.skin} />
            <Oval at={knee} size={[0.12, 0.12, 0.125]} color={palette.skin} />
            <Rod from={knee} to={ankle} radius={0.119} tip={0.068} color={palette.skin} />
            <Oval at={[ankle[0], 0.084, ankle[2] - 0.09]} size={[0.105, 0.085, 0.21]} color={palette.skin} />
          </Fragment>
        )
      })}
    </group>
  )
}

export function IslandGroup({ sunDirection }: { sunDirection: readonly [number, number, number] }) {
  const island = useRef<Group>(null)
  const ground = useRef<Mesh<BufferGeometry, MeshBasicMaterial>>(null)
  useLayoutEffect(() => {
    const beach = ground.current!
    const shadow = bakeIsland(island.current!, beach, seatHeight, sunDirection)
    beach.material.map = shadow
    beach.material.needsUpdate = true
    return () => {
      beach.material.map = null
      shadow.dispose()
    }
  }, [sunDirection])

  return (
    <group ref={island}>
      <mesh ref={ground} geometry={sand}>
        <meshBasicMaterial color={palette.sand} vertexColors />
      </mesh>
      {shells.map(({ x, z, scale, yaw, color }) => (
        <mesh key={x} geometry={shell} position={[x, seatHeight - 0.006, z]} scale={scale} rotation-y={yaw}>
          <meshLambertMaterial color={color} flatShading side={DoubleSide} />
        </mesh>
      ))}
      <group name="grass">
        {tufts.map(([x, z, scale, yaw]) => (
          <mesh key={x} geometry={grass} position={[x, seatHeight - 0.018, z]} scale={scale} rotation-y={yaw}>
            <meshLambertMaterial vertexColors side={DoubleSide} flatShading />
          </mesh>
        ))}
      </group>
      <Palm />
      <Baked value={true}>
        <DeckChair />
      </Baked>
    </group>
  )
}

const rope = new CatmullRomCurve3(Array.from({ length: 32 }, (_, i) => {
  const angle = i * Math.PI / 16
  const slack = (1 + Math.cos(4 * angle)) / 2
  const radius = 1.34 + 0.12 * slack
  return new Vector3(radius * Math.cos(angle), radius * Math.sin(angle), 0.06 - slack * 0.11)
}), true)

export function BuoyGroup() {
  return (
    <>
      <group position-y={0.16} rotation-x={-Math.PI / 2 + 0.125}>
        <mesh>
          <tubeGeometry args={[rope, 96, 0.021, 6, true]} />
          <meshLambertMaterial color={palette.cream} />
        </mesh>
        {Array.from({ length: 8 }, (_, i) => {
          const band = i % 2 === 0
          const arc = band ? 0.43 : Math.PI / 2 - 0.43
          return (
            <mesh key={i} rotation-z={(i + 1) * Math.PI / 4 - arc / 2}>
              <torusGeometry args={[1.15, 0.2, 20, band ? 10 : 24, arc]} />
              <meshStandardMaterial color={band ? palette.cream : palette.red} roughness={0.38} />
            </mesh>
          )
        })}
      </group>
      <group name="gull" position={[0.16, 0.49, -1.11]} scale={1.22}>
        {[-0.11, 0.11].map(x => (
          <Rod key={x} from={[x, -0.02, 0]} to={[x, 0.29, 0]} radius={0.035} color={palette.beak} />
        ))}
        <Oval at={[0, 0.39, 0]} size={[0.48, 0.26, 0.25]} color={palette.cream} />
        <Oval at={[0.1, 0.42, 0.13]} size={[0.39, 0.17, 0.15]} color={palette.wing} />
        <Rod from={[0.27, 0.4, 0]} to={[0.67, 0.55, 0]} radius={0.15} tip={0.025} color={palette.wing} />
        <Rod from={[0.12, 0.42, 0.24]} to={[0.57, 0.48, 0.13]} radius={0.096} tip={0.018} color="#485466" />
        <group name="gullHead" position={[-0.36, 0.64, 0]} rotation={[0, 0, 0, 'YXZ']}>
          <Oval at={[0, 0, 0]} size={[0.21, 0.23, 0.21]} color={palette.cream} />
          <Oval at={[-0.065, 0.05, 0.19]} size={[0.032, 0.032, 0.027]} color="#221F2C" />
          <Rod from={[-0.13, -0.01, 0]} to={[-0.47, -0.05, 0]} radius={0.1} tip={0.015} color={palette.beak} />
        </group>
      </group>
    </>
  )
}
