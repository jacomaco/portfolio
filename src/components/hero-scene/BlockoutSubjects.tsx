import { Fragment } from 'react'
import { CatmullRomCurve3, Color, DoubleSide, Quaternion, Vector3 } from 'three'
import { palette } from './composition'

type Point = [number, number, number]
const up = new Vector3(0, 1, 0)

function Rod({ from, to, radius, tip = radius, color }: {
  from: Point; to: Point; radius: number; tip?: number; color: string
}) {
  const axis = new Vector3(...to).sub(new Vector3(...from))
  const length = axis.length()
  const center = new Vector3(...from).addScaledVector(axis, 0.5)
  const rotation = new Quaternion().setFromUnitVectors(up, axis.normalize())
  return (
    <mesh position={center} quaternion={rotation}>
      <cylinderGeometry args={[tip, radius, length, 9]} />
      <meshLambertMaterial color={color} flatShading />
    </mesh>
  )
}

function Oval({ at, size, color, tilt = 0 }: { at: Point; size: Point; color: string; tilt?: number }) {
  return (
    <mesh position={at} scale={size} rotation-x={tilt}>
      <sphereGeometry args={[1, 12, 9]} />
      <meshLambertMaterial color={color} flatShading />
    </mesh>
  )
}

// A flat central shelf and a sloping perimeter that crosses the waterline.
const seatHeight = 0.58
const contour = [
  [-3.04, -0.35], [-3.02, -2.35], [-2.6, -3.76], [-1.4, -4.42], [0.35, -4.24],
  [2.35, -3.28], [2.93, -1.94], [3.07, -0.45], [3.08, 0.82], [2.67, 1.5],
  [2.04, 1.92], [1.97, 3.08], [1.38, 3.81], [0.22, 4.12], [-0.53, 3.65],
  [-1.45, 2.64], [-2.21, 1.45],
]
const coastline = new CatmullRomCurve3(contour.map(([x, z]) => new Vector3(x, 0, z)), true)
const shore = coastline.getPoints(contour.length * 3).slice(0, -1).map(({ x, z }) => [x, z])
const shelf = shore.map(([x, z]) => [x * 0.79, seatHeight, z * 0.74])
const bank = shore.map(([x, z]) => [x * 0.89, 0.16, z * 0.89])
const beach = shore.map(([x, z]) => [x * 1.08, -0.12, z * 1.08])

// A narrow strip follows the same contour as the sand, even as the camera moves.
const shallows = shore.map(([x, z]) => [x * 1.36, 0, z * 1.36])
const inner = shore.map(([x, z]) => [x * 0.97, 0, z * 0.97])
export const shoreBand = new Float32Array(shore.flatMap((_, i) => {
  const next = (i + 1) % shore.length
  return [...inner[i], ...inner[next], ...shallows[i], ...shallows[i], ...inner[next], ...shallows[next]]
}))
export const shoreDepth = new Float32Array(shore.flatMap(() => [0, 0, 1, 1, 0, 1]))
const sand = new Float32Array(shore.flatMap((_, i) => {
  const next = (i + 1) % shore.length
  return [
    0, seatHeight, 0, ...shelf[next], ...shelf[i],
    ...shelf[i], ...shelf[next], ...bank[i],
    ...bank[i], ...shelf[next], ...bank[next],
    ...bank[i], ...bank[next], ...beach[i],
    ...beach[i], ...bank[next], ...beach[next],
  ]
}))

// Darken the foot of the slope where the sand is still wet.
const sandTint = new Float32Array(sand.length)
for (let i = 0; i < sand.length; i += 3) {
  const wet = sand[i + 1] < 0
  sandTint[i] = wet ? 0.48 : 1
  sandTint[i + 1] = wet ? 0.40 : 1
  sandTint[i + 2] = wet ? 0.46 : 1
}

const tufts = [
  [-1.42, 0.34, 1.12, -0.30], [-1.07, 0.57, 0.78, 0.32],
  [-0.35, 0.43, 0.88, -0.18], [-1.68, -0.68, 0.68, 0.55],
]
const blades = new Float32Array(7 * 9)
const bladeTint = new Float32Array(blades.length)
const rootColor = new Color('#406239')
const tipColor = new Color('#A5B95B')
for (let i = 0; i < 7; i++) {
  const s = (i - 3) / 3
  const x = 0.09 * s
  const z = 0.055 * Math.sin(i * 2.4)
  const offset = i * 9
  blades.set([
    x - 0.033, 0, z, x + 0.033, 0, z,
    0.29 * s, 0.19 + 0.15 * (1 - Math.abs(s)) + 0.035 * Math.sin(i * 4), -z,
  ], offset)
  rootColor.toArray(bladeTint, offset)
  rootColor.toArray(bladeTint, offset + 3)
  tipColor.toArray(bladeTint, offset + 6)
}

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
    leafTriangles.push(...root, ...tip, ...next, ...tip, ...edge, ...next)
  }
}
const frond = new Float32Array(leafTriangles)
const leaves = [
  [0.12, -0.23, 1.76], [0.74, 0.19, 1.77], [1.51, 0.59, 1.47], [2.55, 0.36, 1.65],
  [3.12, 0.05, 1.96], [3.91, -0.32, 1.56], [4.98, -0.39, 1.36], [5.61, -0.09, 1.69],
]
const trunk: Point[] = [[-0.51, 0.5, 0], [-0.7, 1.42, 0], [-0.71, 2.2, 0], [-0.47, 2.98, 0], [0.02, 3.7, 0]]

function Palm() {
  return (
    <group>
      {trunk.slice(1).map((end, i) => (
        <Rod key={i} from={trunk[i]} to={[end[0], end[1] + 0.05, end[2]]} radius={0.24 - i * 0.025} tip={0.2 - i * 0.025} color={palette.trunk} />
      ))}
      <group name="crown" position={trunk[trunk.length - 1]}>
        {leaves.map(([yaw, tilt, length]) => (
          <mesh key={yaw} rotation={[0, yaw, tilt, 'YXZ']} scale={length}>
            <bufferGeometry>
              <bufferAttribute attach="attributes-position" args={[frond, 3]} />
            </bufferGeometry>
            <meshLambertMaterial color={palette.palm} side={DoubleSide} flatShading />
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
  const hem = 1.56 + 0.34 * front ** 1.5 + 0.054 * wave
  const rings = [
    [0, 2.22, 0], [0.19, 2.17, 0.1], [0.305, 2.04, 0.18],
    [0.32, 1.95, 0], [0.295, (1.95 + hem) / 2, -0.13],
    [0.278, hem + 0.055, -0.04], [0.31, hem, 0.08],
    [0.19, hem + 0.05, 0.08],
  ]
  return rings.map(([radius, y, twist]) => {
    const r = radius * (1 + 0.065 * wave)
    return [r * Math.sin(angle + twist), y, 0.42 + r * Math.cos(angle + twist) + Math.max(0, 1.88 - y) * 0.27]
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
const hair = new Float32Array(hairVertices)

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
              <meshLambertMaterial color={color} />
            </mesh>
            <mesh position={[0, 0.055, -0.44]} rotation-x={0.13}>
              <boxGeometry args={[0.14, 0.045, 0.9]} />
              <meshLambertMaterial color={color} />
            </mesh>
          </group>
        )
      })}
      <SeatedAvatar />
    </group>
  )
}

function SeatedAvatar() {
  return (
    <group>
      <Oval at={[0, 0.7, 0]} size={[0.34, 0.2, 0.3]} color={palette.shorts} />
      <group position={[0, 1.1, 0.23]} rotation-x={0.48}>
        <mesh scale-z={0.65}>
          <cylinderGeometry args={[0.37, 0.32, 0.72, 16]} />
          <meshLambertMaterial color={palette.shirt} flatShading />
        </mesh>
        <Oval at={[0, 0.33, 0]} size={[0.41, 0.14, 0.23]} color={palette.shirt} />
        <Rod from={[0, 0.43, 0]} to={[0, 0.48, 0]} radius={0.17} color={palette.shorts} />
      </group>
      <Rod from={[0, 1.45, 0.37]} to={[0, 1.69, 0.42]} radius={0.135} color={palette.skin} />
      <Oval at={[0, 1.79, 0.4]} size={[0.265, 0.31, 0.28]} color={palette.skin} />
      <Oval at={[0, 1.77, 0.135]} size={[0.048, 0.056, 0.055]} color={palette.skin} />
      <mesh>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[hair, 3]} />
        </bufferGeometry>
        <meshLambertMaterial color={palette.hair} flatShading side={DoubleSide} />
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
            <Rod from={elbow} to={[arm, 0.91, -0.39]} radius={0.095} tip={0.063} color={palette.skin} />
            <Oval at={[arm, 0.88, -0.47]} size={[0.079, 0.062, 0.135]} tilt={-0.42} color={palette.skin} />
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

export function IslandGroup() {
  return (
    <>
      <mesh>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[sand, 3]} />
          <bufferAttribute attach="attributes-color" args={[sandTint, 3]} />
        </bufferGeometry>
        <meshStandardMaterial color={palette.sand} vertexColors roughness={1} flatShading />
      </mesh>
      <group name="grass">
        {tufts.map(([x, z, scale, yaw]) => (
          <mesh key={x} position={[x, seatHeight - 0.018, z]} scale={scale} rotation-y={yaw}>
            <bufferGeometry>
              <bufferAttribute attach="attributes-position" args={[blades, 3]} />
              <bufferAttribute attach="attributes-color" args={[bladeTint, 3]} />
            </bufferGeometry>
            <meshLambertMaterial vertexColors side={DoubleSide} flatShading />
          </mesh>
        ))}
      </group>
      <Palm />
      <DeckChair />
    </>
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
              <torusGeometry args={[1.15, 0.2, 12, band ? 6 : 16, arc]} />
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
