// The journey: one place per section, along the x axis of a single world. The
// camera always looks towards -z, because the sky and the sea are built for it.
// Kept free of Three.js, so the page can follow the route before the scene loads.
// design/blender/build_world.py places the models from the same coordinates.
export const stops = [
  { id: 'hero', place: 'Ön' },
  { id: 'about', place: 'Revet' },
  { id: 'experience', place: 'Skeppsvraket' },
  { id: 'education', place: 'Fyren' },
  { id: 'skills', place: 'Korallträdgården' },
  { id: 'projects', place: 'Djuphavet' },
  { id: 'contact', place: 'Bryggan' },
] as const

export const DEEP = 168
export const STRIDE = 9
export const finds = 4

type Station = {
  /** What to look at, and how far that drifts while the section is read. */
  focus: number; drift: number; phoneFocus?: number
  y: number; z: number; pitch: number
  /** Distance to the subject, and where it stands on a wide screen (-1 to 1). */
  depth: number; side: number
  dusk: number
  /** How far the water swallows the light. Lower is clearer. */
  haze?: number
}
const stations: Station[] = [
  { focus: 0, drift: 0, y: 3.2, z: 14, pitch: 0, depth: 14, side: 0, dusk: 0 },
  { focus: 0, drift: 0, y: -3.2, z: 12.8, pitch: -0.045, depth: 14, side: 0, dusk: 0 },
  { focus: 34, drift: 6, y: -9.6, z: 11.4, pitch: -0.09, depth: 15.5, side: 0.46, dusk: 0, haze: 0.42 },
  { focus: 84, drift: 0.8, y: 2.9, z: 14, pitch: 0.15, depth: 18.5, side: -0.46, dusk: 0.3 },
  { focus: 125.5, drift: 6, y: -5.5, z: 12.6, pitch: -0.1, depth: 13, side: 0.46, dusk: 0, haze: 0.4 },
  { focus: DEEP, drift: STRIDE * (finds - 1), y: -31, z: 12.6, pitch: -0.07, depth: 12, side: -0.48, dusk: 0, haze: 0.62 },
  { focus: 237.4, drift: 0.6, phoneFocus: 236, y: 2.2, z: 14, pitch: -0.03, depth: 12, side: 0.5, dusk: 1 },
]
export const last = stations.length - 1
/** Where the parts above the surface stand. Swapped while the view is under water. */
export const shores = [0, 84, 236]
export const shoreAt = (x: number) => x < 42 ? 0 : x < 160 ? 1 : 2

export type View = {
  /** Half the vertical field of view as a slope, and width over height. */
  slope: number; aspect: number
  /** One column of text over the scene, instead of text beside it. */
  stacked: boolean
  heroHeight: number; heroPitch: number
}
export type Pose = {
  x: number; y: number; z: number; pitch: number; dusk: number
  /** 0 in the opening composition, 1 once the view has left it. */
  away: number; haze: number
  /** Where the current subject stands on the screen. */
  side: number
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export function smooth(x: number, a = 0, b = 1) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// Highest ground in front of the lens, so a leg never cuts through a slope.
const ground = [[12, -6], [26, -9], [35, -12.8], [66, -12.6], [84, -16], [104, -11.2], [117, -8], [138, -8], [148, -13], [158, -28], [166, -33], [203, -33], [213, -24], [225, -9.4], [236, -7]]
function groundAt(x: number) {
  if (x <= ground[0][0]) return ground[0][1]
  for (let i = 1; i < ground.length; i++) {
    const [b, yb] = ground[i]
    const [a, ya] = ground[i - 1]
    if (x < b) return lerp(ya, yb, smooth(x, a, b))
  }
  return ground[ground.length - 1][1]
}

const clearance = (x: number) => Math.min(-1.4, groundAt(x) + 2.1)

function stationPose(i: number, drift: number, view: View): Pose {
  const s = stations[i]
  const focus = (view.stacked && s.phoneFocus) || s.focus
  const side = view.stacked ? 0 : s.side
  return {
    x: focus + s.drift * drift - side * view.slope * view.aspect * s.depth,
    y: i === 0 ? view.heroHeight : s.y,
    z: s.z,
    pitch: s.pitch + (i < 2 ? view.heroPitch : 0),
    dusk: s.dusk, away: i === 0 ? 0 : 1, haze: s.haze ?? 1, side,
  }
}

/** Even numbers of u are places, where the fraction drifts along the section. Odd
 *  numbers are the legs between them. */
export function poseAt(u: number, view: View): Pose {
  const n = clamp(Math.floor(u), 0, 2 * last)
  const t = clamp(u - n)
  const i = n >> 1
  return n % 2 === 0 ? stationPose(i, t, view) : legPose(i, evenPace(i, t, view), view)
}

// The way to the wreck and the way down to the deep bend around the ground. Look up
// where to be for the speed to rise and fall evenly along them.
const bent = [1, 4]
const samples = 96
const tables = new WeakMap<View, Record<number, number[]>>()
function evenPace(i: number, t: number, view: View) {
  if (!bent.includes(i)) return t
  let known = tables.get(view)
  if (!known) tables.set(view, known = {})
  const table = known[i] ??= (() => {
    let from = legPose(i, 0, view)
    let sum = 0
    return Array.from({ length: samples + 1 }, (_, k) => {
      const to = legPose(i, k / samples, view)
      sum += Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
      from = to
      return sum
    })
  })()
  const goal = smooth(t) * table[samples]
  let k = 1
  while (k < samples && table[k] < goal) k++
  return (k - 1 + clamp((goal - table[k - 1]) / Math.max(1e-6, table[k] - table[k - 1]))) / samples
}

function legPose(i: number, t: number, view: View): Pose {
  const a = stationPose(i, 1, view)
  const b = stationPose(i + 1, 0, view)
  const down = a.y > 0 && b.y < 0
  const up = a.y < 0 && b.y > 0
  let along = smooth(t)
  let rise = along
  let y = lerp(a.y, b.y, along)
  if (down || up) {
    // Travel sideways under water, and pass the surface almost straight up or down.
    // Slow around zero, so the wave has time to travel across the lens.
    along = down ? smooth(t, 0.2, 1) : smooth(t, 0, 0.8)
    rise = down ? smooth(t, 0, 0.78) : smooth(t, 0.22, 1)
    const level = 1 - 2 * rise
    y = (level > 0 ? a.y : b.y) * Math.abs(level) * (0.4 + 0.6 * level * level)
    if (i === 0) along = rise
  }
  const x = lerp(a.x, b.x, along)
  if (y < 0) {
    // Some places lie closer to the ground than a leg may come. Let the margin meet them.
    const margin = (at: Pose) => Math.max(0, clearance(at.x) - at.y)
    const lowest = clearance(x) - lerp(margin(a), margin(b), along)
    const soft = 3 * t * (1 - t)
    y = Math.min(y < -0.5 ? -0.5 : y, (y + lowest + Math.sqrt((y - lowest) ** 2 + soft * soft)) / 2)
  }
  return {
    x, y, z: lerp(a.z, b.z, rise), pitch: lerp(a.pitch, b.pitch, rise),
    dusk: lerp(a.dusk, b.dusk, rise), away: lerp(a.away, b.away, rise), haze: lerp(a.haze, b.haze, along), side: lerp(a.side, b.side, along),
  }
}

/** What the page tells the scene. Plain values, read once per frame. */
export type Journey = {
  u: number
  /** How far the hero reaches below the screen, on small phones. */
  overhang: number
  /** Set when the page jumps, since the camera should not fly after it. */
  jumped: boolean
  wake: () => void
}
