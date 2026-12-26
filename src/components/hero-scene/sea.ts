import { Matrix4, Vector2, Vector3, type Texture } from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import {
  abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, dFdx, dFdy, dot, exp, float, floor, Fn, fract, fwidth,
  length, max, min, mix, modelViewMatrix, normalize, positionGeometry, pow, reflect, sin, smoothstep, sqrt, texture,
  uniform, uv, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl'
import { mood, sky, time } from './mood'
import { lensVertex, noise, projectionColumn, spectrum, type Float, type Vec3 } from './optics'
import { createUnderwater } from './underwater'

export function createSea(mirrorTexture: Texture) {
  // Shared by every material, so the clock and the sun agree across the waterline.
  const uniforms = {
    time,
    sunX: uniform(0), sunY: uniform(0), sunRadius: uniform(1),
    skyScale: uniform(new Vector2()),
    buoy: uniform(new Vector3()), island: uniform(new Vector3()),
    mirrorMatrix: uniform(new Matrix4()),
  }
  const { sunX, sunY, sunRadius, skyScale, buoy, island, mirrorMatrix } = uniforms

  // The same gradient and sun glow as the backdrop, looked up by direction. Stop
  // short of the violet zenith, which speckles the steepest facets.
  const gradient = (slope: Float, zenith: number) => {
    const stop = clamp(float(1).sub(slope.mul(skyScale.x)).sub(skyScale.y), zenith, 1).mul(4).toVar()
    let color: Vec3 = sky.element(0)
    for (let i = 0; i < 4; i++) color = mix(color, sky.element(i + 1), clamp(stop.sub(i), 0, 1))
    return color
  }
  const skyColor = Fn(([ray]: [Vec3]) => {
    const color = gradient(ray.y.div(max(0.05, length(ray.xz))), 0.42)
    const offset = ray.xy.div(max(0.05, ray.z.negate())).sub(vec2(sunX, sunY)).div(sunRadius).toVar()
    const d = dot(offset, offset)
    return mix(color, mood.glow, exp(d.div(-2)).mul(0.55).add(exp(d.div(-10)).mul(0.3)))
  })

  // The sky itself: the full gradient, the sun or the moon, and the first stars.
  // It follows the camera, so the sky never runs out however far the route goes.
  const { vertex, viewRay } = lensVertex('vSkyRay', 1)
  const heavens = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false })
  heavens.vertexNode = vertex
  heavens.fragmentNode = Fn(() => {
    const flat = viewRay.xy.div(viewRay.z.negate()).toVar()
    const color = gradient(flat.y, 0).toVar()
    const offset = flat.sub(vec2(sunX, sunY)).div(sunRadius).toVar()
    const d = dot(offset, offset).toVar()
    color.assign(mix(color, mood.glow, exp(d.div(-2)).mul(0.65).add(exp(d.div(-10)).mul(0.32))))
    // One star at most in every cell, fading out towards the horizon and the sun
    const cell = floor(flat.mul(34)).toVar()
    const seed = fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5453)).toVar()
    const other = fract(seed.mul(91.7)).toVar()
    const reach = length(fract(flat.mul(34)).sub(vec2(other, fract(seed.mul(37.1))).mul(0.7).add(0.15)))
    const twinkle = sin(time.mul(seed.mul(2).add(0.8)).add(other.mul(40))).mul(0.25).add(0.75)
    const star = float(1).sub(smoothstep(0.015, seed.mul(0.05).add(0.03), reach)).mul(smoothstep(0.72, 0.76, seed)).mul(twinkle)
    color.addAssign(vec3(0.85, 0.9, 1).mul(star).mul(mood.stars).mul(smoothstep(0.08, 0.42, flat.y)).mul(float(1).sub(exp(d.div(-9)))))
    const rim = length(offset).div(mood.discSize).toVar()
    const edge = fwidth(rim)
    // The moon has seas, the sun does not.
    const seas = noise(offset.mul(3.1).add(4)).mul(0.2).mul(smoothstep(0.7, 1, mood.stars))
    color.assign(mix(color, mood.disc.mul(float(1).sub(seas)), float(1).sub(smoothstep(float(1).sub(edge), float(1).add(edge), rim))))
    color.addAssign(fract(sin(dot(flat.mul(913), vec2(12.9, 78.2))).mul(43758.5)).sub(0.5).mul(0.004))
    return vec4(color, 1)
  })()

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
    body.mulAssign(mood.water)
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
    color.assign(mix(color, mix(mood.glitterLow, mood.glitterHigh, glitter), glitter))

    // Haze joins the sea and the sky at the horizon.
    const horizon = skyColor(normalize(vec3(eye.x.negate(), 0.02, eye.z.negate())))
    color.assign(mix(color, horizon, smoothstep(60, 280, range).mul(0.55)))
    // Warm air also lifts the middle distance, where the dark hero copy sits.
    const air = smoothstep(13, 38, range).mul(0.62).mul(float(1).sub(smoothstep(90, 280, range).mul(0.45)))
    color.assign(mix(color, mood.air, air.mul(float(1).sub(glitter)).mul(smoothstep(0.6, 2.4, cameraPosition.y))))
    return vec4(color, 1)
  })()

  const underwater = createUnderwater({ time, sunX, sunY, skyColor })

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
    return vec4(mix(vec3(0.1, 0.11, 0.09), vec3(0.95, 0.86, 0.76), foam).mul(mood.far), mix(wet.mul(0.42), 0.92, foam))
  })()

  return { heavens, water, surf, uniforms, underwater }
}
