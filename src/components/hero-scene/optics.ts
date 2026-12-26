import type { Node } from 'three/webgpu'
import { abs, cameraProjectionMatrix, cameraViewMatrix, cos, dot, exp, float, floor, Fn, fract, If, mix, positionGeometry, sin, smoothstep, varyingProperty, vec2, vec3, vec4 } from 'three/tsl'

export type Float = Node<'float'>
export type Vec2 = Node<'vec2'>
export type Vec3 = Node<'vec3'>

// The type definitions leave out indexing on matrix uniforms.
export const projectionColumn = (index: number) =>
  (cameraProjectionMatrix as unknown as { element(index: number): Node<'vec4'> }).element(index)

const viewColumn = (index: number) => (cameraViewMatrix as unknown as { element(index: number): Node<'vec4'> }).element(index).xyz

// A full-screen layer that knows which way every pixel looks.
export function lensVertex(name: string, depth = 0) {
  const viewRay = varyingProperty('vec3', name)
  const vertex = Fn(() => {
    const slope = positionGeometry.xy.add(projectionColumn(2).xy).div(vec2(projectionColumn(0).x, projectionColumn(1).y))
    // The rotation part of the view matrix, transposed, turns eye space to world space.
    const eye = vec3(slope, -1)
    viewRay.assign(vec3(dot(viewColumn(0), eye), dot(viewColumn(1), eye), dot(viewColumn(2), eye)))
    return vec4(positionGeometry.xy, depth, 1)
  })()
  return { vertex, viewRay }
}

const hash = Fn(([p]: [Vec2]) => {
  const q = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar()
  q.addAssign(dot(q, q.yzx.add(33.33)))
  return fract(q.x.add(q.y).mul(q.z))
})

export const noise = Fn(([p]: [Vec2]) => {
  const i = floor(p).toVar()
  const t = fract(p).toVar()
  const f = t.mul(t).mul(float(3).sub(t.mul(2))).toVar()
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), f.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(1)), f.x),
    f.y,
  )
})

// One wave spectrum shared by the mesh and the per-pixel normals. Sharpened crests
// come from exp(sin), and each octave drags the next so the pattern never tiles.
// Returns the slope in xy and the height in z. Waves smaller than a pixel are
// removed from the slope and returned as variance, which roughens the surface.
// The loop unrolls while the shader is built, so every octave is made of constants.
export function spectrum(surface: Vec2, octaves: number, time: Float, pixel?: { x: Vec2; y: Vec2; gust: Float }) {
  const p = vec2(surface).toVar()
  const sum = vec3(0).toVar()
  const variance = float(0).toVar()
  let k = 1.05
  let steepness = 0.115
  for (let n = 0; n < octaves; n++) {
    // The wind blows towards the viewer; short waves spread more than the swell.
    const angle = 0.12 + (1.3 + 0.09 * n) * ((0.618 * n + 0.35) % 1 - 0.5)
    const dir = vec2(Math.sin(angle), Math.cos(angle))
    const strength = n < 4 || !pixel ? float(steepness) : pixel.gust.mul(steepness)
    const frequency = k
    const add = (keep?: Float) => {
      const phase = dot(dir, p).mul(frequency).sub(time.mul(1.75 * Math.sqrt(frequency))).add(1.7 * n).toVar()
      const crest = exp(sin(phase).sub(1)).toVar()
      const slope = crest.mul(cos(phase)).toVar()
      const visible = keep ? slope.mul(keep) : slope
      sum.addAssign(vec3(dir.mul(visible), crest.sub(0.466).div(frequency)).mul(strength))
      if (keep) variance.addAssign(strength.mul(strength).mul(0.09).mul(float(1).sub(keep.mul(keep))))
      p.subAssign(dir.mul(slope).mul(0.16 / frequency))
      // Bend the short waves around the swell so their crests never form a grid.
      if (n === 4) {
        const q = p.mul(frequency * 0.45)
        p.addAssign(vec2(noise(q), noise(q.add(37))).sub(0.5).mul(1.1 / frequency))
      }
    }
    if (pixel) {
      const footprint = abs(dot(dir, pixel.x)).add(abs(dot(dir, pixel.y))).mul(frequency).toVar()
      If(footprint.lessThan(2.2), () => add(float(1).sub(smoothstep(0.35, 2.2, footprint)).toVar()))
        // Fully unresolved: only its roughness is left.
        .Else(() => { variance.addAssign(strength.mul(strength).mul(0.09)) })
    } else {
      add()
    }
    k *= 1.36
    steepness *= 0.965
  }
  return { slope: sum.xy, height: sum.z, variance }
}
