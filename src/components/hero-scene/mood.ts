import { Color, Vector3 } from 'three'
import { uniform, uniformArray } from 'three/tsl'
import { palette } from './composition'

// Three lights for the same world. The sun goes down along the route, and the
// dark theme swaps it for a moon.
type Mood = {
  /** From the zenith to the horizon */
  sky: string[]
  glow: string; disc: string; discSize: number
  glitterLow: string; glitterHigh: string; air: string
  /** Light scattered back by the water, and daylight below the surface */
  water: number; below: string
  sun: string; sunPower: number; hemisphere: [string, string]; hemispherePower: number; fillPower: number
  far: number; stars: number
}
const day: Mood = {
  sky: [palette.sky, '#9C508E', '#EA716B', '#FFA25D', palette.horizon],
  glow: '#FFE99C', disc: palette.sun, discSize: 1,
  glitterLow: '#FFCB7C', glitterHigh: '#FFF7D7', air: '#EAAE9C',
  water: 1, below: '#FFFFFF',
  sun: '#FFB871', sunPower: 4.65, hemisphere: ['#FFE1E5', '#88C3E4'], hemispherePower: 1.55, fillPower: 0.72,
  far: 1, stars: 0,
}
const dusk: Mood = {
  sky: ['#1D1B47', '#4A2C74', '#A8416F', '#EC6B4E', '#FFB066'],
  glow: '#FFB45E', disc: '#FFD089', discSize: 1.08,
  glitterLow: '#FF9A58', glitterHigh: '#FFE0A8', air: '#B0607E',
  water: 0.6, below: '#C9B8E6',
  sun: '#FF8E5A', sunPower: 3.1, hemisphere: ['#C9A0C8', '#5C78B8'], hemispherePower: 1.05, fillPower: 0.7,
  far: 0.62, stars: 0.55,
}
const night: Mood = {
  sky: ['#060A20', '#0B1535', '#142650', '#24406F', '#4A6C9C'],
  glow: '#9FC0EE', disc: '#EAF1FF', discSize: 0.62,
  glitterLow: '#7FA6DA', glitterHigh: '#EEF5FF', air: '#32507F',
  water: 0.42, below: '#7C94D6',
  sun: '#A9C4FF', sunPower: 1.75, hemisphere: ['#6F87C4', '#2D4470'], hemispherePower: 0.95, fillPower: 0.45,
  far: 0.34, stars: 1,
}

const vector = (hex: string) => {
  const { r, g, b } = new Color(hex)
  return new Vector3(r, g, b)
}
const parse = (m: Mood) => ({
  ...m, sky: m.sky.map(vector), glow: vector(m.glow), disc: vector(m.disc), glitterLow: vector(m.glitterLow), glitterHigh: vector(m.glitterHigh),
  air: vector(m.air), below: vector(m.below), sun: vector(m.sun), hemisphere: m.hemisphere.map(vector),
})
const moods = [day, dusk, night].map(parse)

export const sky = uniformArray<'vec3'>(moods[0].sky.map(c => c.clone()), 'vec3')
// One clock for the sea and everything that moves in the wind.
export const time = uniform(0)
export const mood = {
  glow: uniform(new Vector3()), disc: uniform(new Vector3()), discSize: uniform(1),
  glitterLow: uniform(new Vector3()), glitterHigh: uniform(new Vector3()), air: uniform(new Vector3()),
  water: uniform(1), below: uniform(new Vector3()), far: uniform(1), stars: uniform(0),
  /** The sunlight itself, for leaves and canvas that let it through */
  sun: uniform(new Vector3()),
}
export const lights = { sun: new Color(), sunPower: 0, sky: new Color(), ground: new Color(), hemisphere: 0, fill: 0 }

const a = new Vector3()
const b = new Vector3()
export function setMood(duskAmount: number, nightAmount: number) {
  const [d, e, n] = moods
  const color = (target: Vector3, pick: (m: typeof d) => Vector3) =>
    target.copy(a.copy(pick(d)).lerp(b.copy(pick(e)), duskAmount).lerp(b.copy(pick(n)), nightAmount))
  const number = (pick: (m: typeof d) => number) => {
    const x = pick(d) + (pick(e) - pick(d)) * duskAmount
    return x + (pick(n) - x) * nightAmount
  }
  ;(sky.array as Vector3[]).forEach((stop, i) => color(stop, m => m.sky[i]))
  for (const key of ['glow', 'disc', 'glitterLow', 'glitterHigh', 'air', 'below'] as const) color(mood[key].value, m => m[key])
  mood.discSize.value = number(m => m.discSize)
  mood.water.value = number(m => m.water)
  mood.far.value = number(m => m.far)
  mood.stars.value = number(m => m.stars)
  lights.sunPower = number(m => m.sunPower)
  lights.hemisphere = number(m => m.hemispherePower)
  lights.fill = number(m => m.fillPower)
  const c = new Vector3()
  color(c, m => m.sun)
  lights.sun.setRGB(c.x, c.y, c.z)
  mood.sun.value.copy(c).multiplyScalar(lights.sunPower)
  color(c, m => m.hemisphere[0])
  lights.sky.setRGB(c.x, c.y, c.z)
  color(c, m => m.hemisphere[1])
  lights.ground.setRGB(c.x, c.y, c.z)
}
setMood(0, 0)
