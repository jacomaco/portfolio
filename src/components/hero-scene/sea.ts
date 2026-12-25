import { Color, Matrix4, Vector2, Vector3, type Texture } from 'three'
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu'
import {
  abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cameraWorldMatrix, clamp, cos,
  dFdx, dFdy, Discard, dot, exp, float, floor, Fn, fract, fwidth, If, length, max, min, mix,
  modelViewMatrix, normalize, positionGeometry, pow, reflect, sin, smoothstep, sqrt, texture, uniform, uniformArray, uv,
  varyingProperty, vec2, vec3, vec4,
} from 'three/tsl'

type Float = Node<'float'>
type Vec2 = Node<'vec2'>
type Vec3 = Node<'vec3'>

// The type definitions leave out indexing on matrix uniforms.
const projectionColumn = (index: number) =>
  (cameraProjectionMatrix as unknown as { element(index: number): Node<'vec4'> }).element(index)

const hash = Fn(([p]: [Vec2]) => {
  const q = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar()
  q.addAssign(dot(q, q.yzx.add(33.33)))
  return fract(q.x.add(q.y).mul(q.z))
})

const noise = Fn(([p]: [Vec2]) => {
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
function spectrum(surface: Vec2, octaves: number, time: Float, pixel?: { x: Vec2; y: Vec2; gust: Float }) {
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

export function createSea(skyStops: Color[], mirrorTexture: Texture) {
  // Shared by every material, so the clock and the sun agree across the waterline.
  const uniforms = {
    time: uniform(0), descent: uniform(0),
    sunX: uniform(0), sunY: uniform(0), sunRadius: uniform(1),
    skyScale: uniform(new Vector2()),
    buoy: uniform(new Vector3()), island: uniform(new Vector3()),
    mirrorMatrix: uniform(new Matrix4()),
  }
  const { time, descent, sunX, sunY, sunRadius, skyScale, buoy, island, mirrorMatrix } = uniforms
  const sky = uniformArray<'vec3'>(skyStops.map(({ r, g, b }) => new Vector3(r, g, b)), 'vec3')

  // The same gradient and sun glow as the backdrop, looked up by direction. Stop
  // short of the violet zenith, which speckles the steepest facets.
  const skyColor = Fn(([ray]: [Vec3]) => {
    const slope = ray.y.div(max(0.05, length(ray.xz)))
    const stop = clamp(float(1).sub(slope.mul(skyScale.x)).sub(skyScale.y), 0.42, 1).mul(4).toVar()
    let color: Vec3 = sky.element(0)
    for (let i = 0; i < 4; i++) color = mix(color, sky.element(i + 1), clamp(stop.sub(i), 0, 1))
    const offset = ray.xy.div(max(0.05, ray.z.negate())).sub(vec2(sunX, sunY)).div(sunRadius).toVar()
    const d = dot(offset, offset)
    return mix(color, vec3(1, 0.81, 0.33), exp(d.div(-2)).mul(0.55).add(exp(d.div(-10)).mul(0.3)))
  })

  const surface = varyingProperty('vec2', 'vSurface')
  const openSea = varyingProperty('float', 'vOpenSea')

  const water = new MeshBasicNodeMaterial()
  water.vertexNode = Fn(() => {
    // Concentrate the grid near the viewer, but sample waves in world space.
    const row = uv().y
    const z = float(15).sub(row.mul(row).mul(row).mul(300)).toVar()
    const distance = cameraPosition.z.sub(z).toVar()
    const reach = distance.mul(1.08).div(projectionColumn(0).x).add(4)
    const x = cameraPosition.x.add(uv().x.mul(2).sub(1).mul(reach))
    const point = vec2(x, z).toVar()
    surface.assign(point)
    // Keep the foam and the ring seated at the waterline.
    const open = smoothstep(5.9, 8.2, length(point.sub(island.xy)).mul(island.z))
      .mul(smoothstep(1.6, 3.2, length(point.sub(buoy.xy)).mul(buoy.z))).toVar()
    openSea.assign(open)
    // Near the crossing the lens shader takes over the wave silhouette.
    const height = spectrum(point, 5, time).height.mul(open)
      .mul(float(1).sub(smoothstep(16, 42, distance))).mul(smoothstep(0.08, 0.65, cameraPosition.y))
    const clip = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(point.x, height, point.y, 1)).toVar()
    const across = clip.x.div(clip.w)
    clip.y.subAssign(across.mul(across).mul(0.026).mul(smoothstep(52, 275, distance)).mul(clip.w))
    return clip
  })()

  water.fragmentNode = Fn(() => {
    const position = vec3(surface.x, 0, surface.y)
    const toEye = cameraPosition.sub(position).toVar()
    const range = length(toEye).toVar()
    const eye = toEye.div(range).toVar()

    // Drifting gusts leave patches of ruffled and glassy water.
    const patches = noise(surface.mul(vec2(0.16, 0.3)).add(vec2(0.05, -0.12).mul(time)))
    const ruffle = noise(surface.mul(0.7).sub(time.mul(0.15)))
    const gust = smoothstep(0.15, 0.85, patches.mul(0.7).add(ruffle.mul(0.3))).mul(0.85).add(0.5).toVar()
    const px = dFdx(surface).toVar()
    const py = dFdy(surface).toVar()
    const wave = spectrum(surface, 14, time, { x: px, y: py, gust })
    const slope = wave.slope.mul(mix(0.5, 1, openSea)).toVar()

    // Rings spread from the bobbing buoy.
    const local = surface.sub(buoy.xy).mul(buoy.z).toVar()
    const radius = length(local).toVar()
    const edge = radius.sub(1.15).toVar()
    const ringFade = smoothstep(-0.1, 0.1, edge).mul(exp(max(0, edge).mul(-1.5)))
    slope.addAssign(local.div(max(radius, 0.01)).mul(0.13).mul(sin(edge.mul(9).sub(time.mul(2.9)))).mul(ringFade))

    const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar()
    const facing = max(dot(normal, eye), 0)
    const roughness = sqrt(wave.variance).toVar()
    // Unresolved waves tilt towards the viewer, which softens the grazing reflection.
    const fresnel = pow(float(1).sub(min(1, facing.add(roughness.mul(0.75)))), 5).mul(0.98).add(0.02)
    const ray = reflect(eye.negate(), normal).toVar()
    ray.y.assign(abs(ray.y).add(roughness.mul(0.9)))
    ray.assign(normalize(ray))
    const reflection = skyColor(ray).toVar()

    // Follow the bent ray a short way before looking up the mirrored subjects.
    const projected = mirrorMatrix.mul(vec4(position.add(ray.mul(min(3, range.mul(0.25)))), 1)).toVar()
    const at = projected.xy.div(projected.w).toVar()
    const inside = smoothstep(vec2(0), vec2(0.02), at).mul(vec2(1).sub(smoothstep(vec2(0.98), vec2(1), at)))
    const subject = texture(mirrorTexture, at, roughness.mul(14).add(1)).mul(inside.x.mul(inside.y)).toVar()
    reflection.assign(reflection.mul(float(1).sub(subject.a)).add(subject.rgb))

    // Light scattered back out of the water: deep blue below, turquoise through thin crests.
    const sun = normalize(vec3(sunX, sunY, -1)).toVar()
    const crest = smoothstep(-0.1, 0.24, wave.height)
    const shallow = float(1).sub(smoothstep(0.85, 2.3, length(surface.sub(island.xy).mul(island.z).div(vec2(3.4, 4.2)))))
    const body = mix(vec3(0.006, 0.05, 0.115), vec3(0.018, 0.17, 0.235), smoothstep(5, 24, range)).toVar()
    body.assign(mix(body, vec3(0.03, 0.3, 0.32), shallow.mul(shallow).mul(0.75)))
    const through = pow(max(0, dot(eye.negate(), sun)), 3)
    body.addAssign(vec3(0.02, 0.17, 0.16).mul(crest).mul(through.mul(0.9).add(0.3))
      .mul(smoothstep(0, 0.3, length(slope)).mul(0.6).add(0.4)))
    // The hull and the ring block the light just around them.
    body.mulAssign(float(1).sub(float(1).sub(smoothstep(0.05, 0.55, abs(edge))).mul(0.6)))
    const color = mix(body, reflection, fresnel).toVar()

    // Sun glitter: how many facets inside this pixel are tilted to mirror the sun.
    const halfway = normalize(eye.add(sun)).toVar()
    const miss = halfway.xz.negate().div(halfway.y).sub(slope).toVar()
    const spread = wave.variance.add(0.0011).toVar()
    const facets = exp(dot(miss, miss).negate().div(spread.mul(2))).div(spread)
    const schlick = pow(float(1).sub(max(0, dot(halfway, eye))), 5).mul(0.98).add(0.02)
    const glitter = float(1).sub(exp(facets.mul(schlick).mul(float(1).sub(subject.a)).mul(-0.022))).toVar()
    color.assign(mix(color, mix(vec3(1, 0.6, 0.2), vec3(1, 0.93, 0.68), glitter), glitter))

    // Haze joins the sea and the sky at the horizon.
    const horizon = skyColor(normalize(vec3(eye.x.negate(), 0.02, eye.z.negate())))
    color.assign(mix(color, horizon, smoothstep(60, 280, range).mul(0.55)))
    // Warm air also lifts the middle distance, where the dark hero copy sits.
    const air = smoothstep(13, 38, range).mul(0.62).mul(float(1).sub(smoothstep(90, 280, range).mul(0.45)))
    color.assign(mix(color, vec3(0.83, 0.43, 0.33), air.mul(float(1).sub(glitter)).mul(smoothstep(0.6, 2.4, cameraPosition.y))))
    return vec4(color, 1)
  })()

  const viewRay = varyingProperty('vec3', 'vRay')
  // Small rising bubbles at different distances give the descent a scale.
  const bubbles = Fn(([field, speed]: [Vec2, Float]) => {
    const p = vec2(field.x, field.y.sub(time.mul(speed))).toVar()
    const cell = floor(p)
    const seed = fract(sin(dot(cell, vec2(43.7, 95.1))).mul(4321)).toVar()
    const center = fract(vec2(7.5, 23.2).mul(seed)).mul(0.5).add(0.25)
    const d = fract(p).sub(center).sub(vec2(sin(time.add(seed.mul(31))).mul(0.07), 0)).toVar()
    const radius = seed.mul(0.045).add(0.012).toVar()
    const rim = abs(length(d).sub(radius))
    return float(1).sub(smoothstep(0.003, 0.018, rim)).mul(smoothstep(0, radius, d.y).mul(0.6).add(0.4))
  })

  const dive = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false })
  dive.vertexNode = Fn(() => {
    const slope = positionGeometry.xy.add(projectionColumn(2).xy).div(vec2(projectionColumn(0).x, projectionColumn(1).y))
    viewRay.assign(cameraWorldMatrix.mul(vec4(slope, -1, 0)).xyz)
    return vec4(positionGeometry.xy, 0, 1)
  })()
  dive.fragmentNode = Fn(() => {
    const ray = viewRay
    // Intersect each viewing ray with the swell just in front of the lens.
    const lens = cameraPosition.add(ray.mul(1.55)).toVar()
    const roll = sin(lens.x.mul(3.2).sub(time.mul(1.48)).add(lens.z)).toVar()
    const ripple = sin(lens.x.mul(10).add(time.mul(1.96)).add(roll)).toVar()
    const crest = roll.mul(0.045).add(ripple.mul(0.012))
    const below = crest.add(0.07).sub(lens.y).toVar()
    const edge = max(0.002, fwidth(below)).toVar()
    Discard(below.lessThan(edge.negate()))

    // The extra water below the opening frame sits behind the white About copy.
    const depth = max(0, below).add(max(0, ray.y.negate().sub(0.55)).mul(1.6)).toVar()
    // Keep the shallows bright behind the dark hero copy until it scrolls out.
    const light = exp(depth.mul(-0.45).sub(max(0, depth.sub(1.8)).mul(1.25)))
    // Match the portfolio's midnight blue at depth.
    const color = mix(vec3(0.011, 0.019, 0.048), vec3(0.11, 0.58, 0.63), light).toVar()
    // Warm shafts spread from the same sun as the reflection above water.
    const spread = ray.x.div(ray.z.negate()).sub(sunX).div(depth.mul(0.55).add(1)).toVar()
    const beam = sin(spread.mul(34).add(time.mul(0.55)).add(sin(spread.mul(9).sub(time))))
      .add(sin(spread.mul(79).sub(time.mul(0.73))).mul(0.55))
    color.addAssign(vec3(0.35, 0.33, 0.19).mul(beam.mul(0.28).add(0.6)).mul(exp(spread.mul(spread).mul(-6).sub(depth))))
    // The nearby layer travels faster than the distant bubbles during descent.
    const drift = vec2(cameraPosition.x, cameraPosition.y.mul(0.28).sub(descent.mul(2.1))).toVar()
    const air = bubbles(drift.add(ray.xy.mul(2.4)).mul(4), float(0.37)).mul(0.35)
      .add(bubbles(drift.add(ray.xy.mul(6)).mul(3), float(0.22)).mul(0.16))
    color.addAssign(vec3(0.68, 0.93, 1).mul(air).mul(smoothstep(0.02, 0.16, depth)))
    // A translucent trough under a thin rim catches the sunset near the sun.
    const rim = exp(depth.mul(-115))
    const gold = exp(spread.mul(spread).mul(-15))
    color.mulAssign(float(1).sub(exp(depth.mul(-38)).mul(0.28)))
    const rimLight = mix(vec3(0.65, 0.95, 1), vec3(1, 0.82, 0.51), gold)
    color.assign(mix(color, rimLight, rim.mul(ripple.mul(0.18).add(0.76))))
    return vec4(color, smoothstep(edge.negate(), edge, below))
  })()

  const offshore = varyingProperty('float', 'vOffshore')
  const coast = varyingProperty('vec2', 'vCoast')
  const surf = new MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  })
  surf.vertexNode = Fn(() => {
    coast.assign(positionGeometry.xz)
    offshore.assign(attribute<'float'>('depth', 'float'))
    return cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(positionGeometry, 1))
  })()
  surf.fragmentNode = Fn(() => {
    // Each wash runs up the sand, stalls and leaves lace behind as it drains.
    const lag = noise(coast.mul(0.55)).mul(2.6)
    const surge = sin(time.mul(1.1).add(lag)).toVar()
    const ragged = noise(coast.mul(2.3).add(time.mul(0.12))).sub(0.5).toVar()
    const d = offshore.add(surge.mul(0.06)).add(ragged.mul(0.13)).toVar()
    const cells = noise(coast.mul(7).add(vec2(0.2, -0.15).mul(time)).add(ragged.mul(1.6)))
    const lace = float(1).sub(abs(cells.mul(2).sub(1)))
      .mul(noise(coast.mul(17).sub(time.mul(0.2))).mul(0.45).add(0.55)).toVar()
    const front = smoothstep(0.1, 0.135, d).mul(float(1).sub(smoothstep(0.135, 0.22, d)))
    const trail = smoothstep(0.12, 0.2, d).mul(float(1).sub(smoothstep(0.2, 0.62, d)))
    const foam = clamp(front.mul(lace.mul(0.55).add(0.45))
      .add(trail.mul(smoothstep(0.42, 0.8, lace)).mul(float(0.55).sub(surge.mul(0.25)))), 0, 1).toVar()
    // Wet sand shows through the thinnest water.
    const wet = float(1).sub(smoothstep(0.1, 0.42, d))
    return vec4(mix(vec3(0.1, 0.11, 0.09), vec3(0.95, 0.86, 0.76), foam), mix(wet.mul(0.42), 0.92, foam))
  })()

  return { water, dive, surf, uniforms }
}
