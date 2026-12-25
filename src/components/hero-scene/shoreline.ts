import { CatmullRomCurve3, Vector3 } from 'three'

// The island's waterline. design/blender/build_scene.py sculpts the sand from the
// same contour, so change both together.
const contour = [
  [-3.12, -0.72], [-2.92, -2.15], [-2.18, -3.44], [-1.02, -4.19], [0.36, -4.37],
  [1.84, -3.95], [2.91, -2.83], [3.43, -1.47], [3.53, 0.04], [3.24, 1.56],
  [2.55, 2.85], [1.62, 3.85], [0.44, 4.23], [-0.6, 3.87], [-1.47, 2.95],
  [-2.36, 1.65], [-2.94, 0.55],
]
const coastline = new CatmullRomCurve3(contour.map(([x, z]) => new Vector3(x, 0, z)), true)
const shore = coastline.getPoints(contour.length * 5).slice(0, -1).map(({ x, z }) => [x, z])

// A narrow strip follows the sand for the surf to wash over.
const shallows = shore.map(([x, z]) => [x * 1.36, 0, z * 1.36])
const inner = shore.map(([x, z]) => [x * 0.97, 0, z * 0.97])
export const shoreBand = new Float32Array(shore.flatMap((_, i) => {
  const next = (i + 1) % shore.length
  return [...inner[i], ...inner[next], ...shallows[i], ...shallows[i], ...inner[next], ...shallows[next]]
}))
export const shoreDepth = new Float32Array(shore.flatMap(() => [0, 0, 1, 1, 0, 1]))
