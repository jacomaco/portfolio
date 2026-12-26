import { Color, Mesh, Vector3, Vector4, type Object3D } from 'three'
import { AdditiveBlending, DoubleSide, MeshBasicNodeMaterial, type Node, type UniformNode } from 'three/webgpu'
import {
  attribute, abs, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cos, cross, dFdx, dFdy, Discard, dot, exp, float, floor, Fn, fract,
  fwidth, If, instanceIndex, length, max, min, mix, modelWorldMatrix, normalGeometry, normalize, normalWorld, positionGeometry, positionWorld,
  pow, refract, saturate, screenCoordinate, sin, smoothstep, sqrt, uniform, uniformArray, uv, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl'
import url from '../../assets/hero-reef.glb?url'
import { mood } from './mood'
import { lensVertex, noise, spectrum, type Float, type Vec2, type Vec3 } from './optics'
import { DEEP, finds, STRIDE } from './route'

export const reefUrl = url

const water = 1.333
// Water swallows red within a few metres, then green. Blue travels furthest.
const absorption = vec3(0.135, 0.07, 0.06)
const steps = 8

// Real water would turn the wreck and the deep pitch black. Below a given depth
// the light fades more slowly, so the first dive keeps its look.
const fade = (depth: Float, from: number) => min(depth, from).add(max(0, depth.sub(from)).mul(0.14))

// Every find in the deep carries a light of its own.
const lampSpots = [[-2.2, 3.3, 1.0], [0, 1.4, 1.1], [0, 1.7, 1.0], [1.4, 0.8, 1.2]]
const lampColors = ['#FFC46B', '#BDF3FF', '#FFCF5A', '#FFF0B8']
export const lampAt = lampSpots.map(([x, y, z], k) => new Vector3(DEEP + k * STRIDE + x, -34 + y, 0.6 + z))

export function createUnderwater({ time, sunX, sunY, skyColor }: {
  time: UniformNode<'float', number>; sunX: UniformNode<'float', number>; sunY: UniformNode<'float', number>
  skyColor: (ray: Vec3) => Vec3
}) {
  const descent = uniform(0)
  // Every place has its own visibility.
  const haze = uniform(1)
  // Strength of each lamp, and a torch that follows the pointer
  const lamps = lampAt.map(({ x, y, z }) => new Vector4(x, y, z, 1))
  const lampNodes = uniformArray<'vec4'>(lamps, 'vec4')
  const torch = uniform(new Vector3(0, 0, -1))
  const torchPower = uniform(0)
  // The colony that is being pointed at, and the fright that scatters the fish
  const colony = Array.from({ length: 6 }, () => uniform(0))
  const fright = uniform(0)
  const shoalAt = uniform(new Vector3())
  const shoalSize = uniform(1)
  // Towards the sun as seen from below. Refraction lifts even a setting sun to
  // about 40 degrees, which is why the shafts fall steeply.
  const sunBelow = uniform(new Vector3(0, 0.67, -0.74))
  const { vertex: lens, viewRay } = lensVertex('vRay')

  // Daylight left at a depth. It also dims a little from the top of the view down.
  const daylight = (depth: Float) => vec3(0.075, 0.52, 0.6).mul(exp(fade(depth, 4).mul(vec3(-1.15, -0.66, -0.44)))).add(vec3(0.001, 0.012, 0.03)).mul(mood.below)

  // Light scattered towards the eye by open water, for a normalized direction.
  // Objects fade to the same colour, so nothing shows a seam in the distance.
  const openWater = Fn(([ray]: [Vec3]) => {
    const depth = max(0, cameraPosition.y.add(ray.y.mul(1.55)).negate().add(0.07))
    const forward = saturate(dot(ray, sunBelow))
    const glow = pow(forward, 5).mul(0.75).add(0.72)
    const sink = exp(ray.y.mul(vec3(1.5, 1.35, 1)))
    return daylight(depth).mul(sink).mul(glow)
  })

  // Sunlight focused by the waves. The borders between three drifting lattices of
  // cells join into the bright, ever-changing net seen on a shallow sea floor.
  const caustics = Fn(([at]: [Vec2]) => {
    const bend = noise(at.mul(0.8).add(time.mul(0.1))).mul(0.5)
    const p = vec3(at.mul(0.6).add(bend), time.mul(0.17)).toVar()
    const nearest = float(1).toVar()
    for (const scale of [0.4, 0.3, 0.2]) {
      p.assign(vec3(dot(p, vec3(-2, -1, 2)), dot(p, vec3(3, -2, 1)), dot(p, vec3(1, 2, 2))).mul(scale))
      nearest.assign(min(nearest, length(fract(p).sub(0.5))))
    }
    return min(pow(nearest, 6).mul(24), 2.6)
  })

  // Where the sunbeam through a point entered the surface.
  const entry = (point: Vec3) => point.xz.sub(sunBelow.xz.div(sunBelow.y).mul(point.y))

  // Noise hides the ray-march steps and the 8-bit banding. It changes every frame,
  // so the eye averages it out instead of finding a pattern.
  const grain = () => {
    const pixel = screenCoordinate.xy.add(floor(fract(time.mul(0.9)).mul(64)).mul(5.588238))
    return fract(fract(dot(pixel, vec2(0.06711056, 0.00583715))).mul(52.9829189))
  }

  // The swell just in front of the lens, shared by both full-screen layers.
  const waterline = () => {
    const drop = cameraPosition.add(viewRay.mul(1.55)).toVar()
    const roll = sin(drop.x.mul(3.2).sub(time.mul(1.48)).add(drop.z)).toVar()
    const ripple = sin(drop.x.mul(10).add(time.mul(1.96)).add(roll)).toVar()
    const below = roll.mul(0.045).add(ripple.mul(0.012)).add(0.07).sub(drop.y).toVar()
    const edge = max(0.002, fwidth(below)).toVar()
    return { ripple, below, edge }
  }

  const backdrop = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false })
  backdrop.vertexNode = lens
  backdrop.fragmentNode = Fn(() => {
    const { ripple, below, edge } = waterline()
    const ray = normalize(viewRay).toVar()
    const color = openWater(ray).toVar()

    // The surface from below. Each facet either refracts the sunset into view or,
    // past the critical angle, mirrors the deep like quicksilver.
    const height = max(0.05, cameraPosition.y.negate())
    const climb = max(ray.y, 0.004)
    const reach = height.div(climb).toVar()
    const hit = cameraPosition.xz.add(ray.xz.mul(reach)).toVar()
    // Derivatives have to be taken outside the branch.
    const px = dFdx(hit).toVar()
    const py = dFdy(hit).toVar()
    // From the deep, the surface is out of sight.
    If(ray.y.greaterThan(0.01).and(reach.lessThan(70)), () => {
      const wave = spectrum(hit, 9, time, { x: px, y: py, gust: float(1.15) })
      const slope = wave.slope.mul(2).toVar()
      const normal = normalize(vec3(slope.x, -1, slope.y)).toVar()
      const cosine = max(0, dot(ray, normal).negate()).toVar()
      // How far inside the critical angle this facet is; negative means total reflection.
      const window = float(1).sub(float(water * water).mul(float(1).sub(cosine.mul(cosine)))).toVar()
      const roughness = sqrt(wave.variance)
      const open = smoothstep(roughness.mul(-0.9).sub(0.02), roughness.add(0.22), window)
      const bent = refract(ray, normal, float(water)).toVar()
      const out = normalize(mix(vec3(ray.x, 0.12, ray.z), bent, smoothstep(0, 0.03, window))).toVar()
      const toSun = out.xy.div(max(0.05, out.z.negate())).sub(vec2(sunX, sunY)).toVar()
      const disc = exp(dot(toSun, toSun).mul(-9))
      const sunset = skyColor(out).mul(vec3(0.62, 0.86, 0.8)).add(mood.glow.mul(vec3(1.7, 1.3, 1.27)).mul(disc))
      const mirrored = openWater(vec3(ray.x, ray.y.negate().sub(slope.y.mul(0.5)), ray.z)).mul(0.92)
      const sheen = smoothstep(-0.05, 0.25, wave.height).mul(0.5).add(0.75)
      const ceiling = mix(mirrored.mul(sheen), sunset, open)
      const clear = exp(reach.mul(absorption).mul(-1.25)).mul(smoothstep(0.01, 0.07, ray.y))
      color.assign(mix(color, ceiling, clear))
    })

    // A translucent trough under a thin rim catches the sunset near the sun.
    const spread = viewRay.x.div(viewRay.z.negate()).sub(sunX)
    const depth = max(0, below)
    const gold = exp(spread.mul(spread).mul(-15))
    color.mulAssign(float(1).sub(exp(depth.mul(-38)).mul(0.28)))
    const rimLight = mix(vec3(0.65, 0.95, 1), vec3(1, 0.82, 0.51), gold)
    color.assign(mix(color, rimLight, exp(depth.mul(-115)).mul(ripple.mul(0.18).add(0.76))))
    color.addAssign(grain().sub(0.5).mul(color.add(0.02)).mul(0.016))
    Discard(below.lessThan(edge.negate()))
    return vec4(color, smoothstep(edge.negate(), edge, below))
  })()

  // Drifting specks and a few bubbles, tiled into cells that rise or sink.
  const cells = (field: Vec2, share: number) => {
    const cell = floor(field).toVar()
    const seed = fract(sin(dot(cell, vec2(43.7, 95.1))).mul(4321)).toVar()
    const other = fract(seed.mul(71.3)).toVar()
    const center = vec2(seed, other).mul(0.6).add(0.2)
      .add(vec2(sin(time.mul(0.6).add(seed.mul(31))), cos(time.mul(0.47).add(other.mul(23)))).mul(0.07))
    return { offset: fract(field).sub(center).toVar(), seed: other, present: smoothstep(1 - share, 1 - share + 0.02, seed) }
  }
  const specks = (field: Vec2, size: number, blur: number) => {
    const { offset, seed, present } = cells(field, 0.5)
    const radius = seed.mul(0.6).add(0.5).mul(size)
    return float(1).sub(smoothstep(radius.mul(1 - blur), radius, length(offset))).mul(present).mul(seed.mul(0.7).add(0.3))
  }
  const bubble = (field: Vec2, share: number) => {
    const { offset, seed, present } = cells(field, share)
    const radius = seed.mul(0.05).add(0.018).toVar()
    const d = offset.div(radius).toVar()
    const r = length(d).toVar()
    // A bubble refracts the light from above into its rim and one sharp glint.
    const rim = smoothstep(0.6, 0.97, r).mul(float(1).sub(smoothstep(0.97, 1.08, r))).mul(smoothstep(-0.7, 0.9, d.y).mul(0.75).add(0.12))
    const glint = float(1).sub(smoothstep(0.05, 0.2, length(d.sub(vec2(-0.32, 0.42)))))
    return rim.add(glint).mul(present)
  }

  // Everything between the lens and the reef is added on top of it.
  const veil = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending })
  veil.vertexNode = lens
  veil.fragmentNode = Fn(() => {
    const { below, edge } = waterline()
    const ray = normalize(viewRay).toVar()
    // March through the water and collect sunbeams where the waves let them in.
    const nearby = 0.7
    const range = min(float(21), max(0.05, cameraPosition.y.negate()).div(max(ray.y, 0.0001))).toVar()
    const jitter = grain().mul(0.4).add(0.3).toVar()
    const light = vec3(0).toVar()
    for (let n = 0; n < steps; n++) {
      // Closer steps are shorter, where a beam covers more of the screen.
      const t = range.sub(nearby).max(0).mul(pow(jitter.add(n).div(steps), 1.6)).add(nearby).toVar()
      const point = cameraPosition.add(ray.mul(t)).toVar()
      const at = entry(point).toVar()
      const broad = noise(at.mul(0.55).add(vec2(0.13, 0.09).mul(time)))
      const fine = noise(at.mul(vec2(2.3, 1.7)).sub(vec2(0.21, -0.17).mul(time)).add(broad.mul(2)))
      const beam = smoothstep(0.42, 0.8, broad.mul(0.55).add(fine.mul(0.55)))
      const weight = ((n + 1) / steps) ** 0.6 / steps
      light.addAssign(exp(vec3(absorption).mul(t.mul(-1)).add(fade(point.y.negate().max(0), 8).mul(vec3(-0.42, -0.2, -0.15)))).mul(beam.mul(weight)))
    }
    // Water scatters mostly forwards, so the shafts brighten towards the sun.
    const phase = pow(saturate(dot(ray, sunBelow)), 6).mul(1.5).add(0.16)
    const shafts = light.mul(vec3(0.75, 0.98, 0.82)).mul(phase).mul(range.div(9).min(1)).mul(2.6).mul(mood.below)

    const drift = vec2(cameraPosition.x, cameraPosition.y.mul(0.3).sub(descent.mul(2.1))).toVar()
    const field = viewRay.xy
    const fall = time.mul(0.035)
    const snow = specks(drift.mul(0.5).add(field.mul(9)).add(vec2(0, fall.mul(2))), 0.032, 0.8).mul(0.2)
      .add(specks(drift.add(field.mul(5.5)).add(vec2(fall, fall.mul(3))), 0.03, 0.85).mul(0.2))
      .add(specks(drift.mul(2).add(field.mul(2.3)).add(vec2(fall.mul(2), fall.mul(3))), 0.06, 0.97).mul(0.06))
    const air = bubble(drift.mul(1.6).add(field.mul(6)).sub(vec2(0, time.mul(0.34))), 0.13).mul(0.32)
      .add(bubble(drift.mul(2.4).add(field.mul(3)).sub(vec2(0, time.mul(0.42))), 0.1).mul(0.42))
    // The torch shows as a soft cone, and lights up what drifts through it.
    const cone = pow(smoothstep(0.9, 1, dot(ray, torch)), 2).mul(torchPower).toVar()
    const depth = max(0, below).toVar()
    const particles = daylight(depth.mul(0.55)).add(0.05).add(cone.mul(0.5)).mul(snow.mul(1.5).add(air)).mul(1.25)
    const total = vec3(0).add(shafts.mul(smoothstep(0, 0.5, depth)).add(particles.mul(smoothstep(0.02, 0.2, depth)))).toVar()
    total.addAssign(vec3(0.55, 0.8, 0.85).mul(cone).mul(0.045))
    return vec4(total.mul(smoothstep(edge.negate(), edge, below)), 1)
  })()

  // Lights a surface under water and then fades it into the haze.
  const submerged = (albedo: Vec3, normal: Vec3, position: Vec3, sheen = 0, own?: Node<'float'>) => Fn(() => {
    const toPoint = position.sub(cameraPosition).toVar()
    const distance = length(toPoint).toVar()
    const ray = toPoint.div(distance).toVar()
    const depth = position.y.negate().max(0).toVar()
    // The sun stands ahead of the viewer, so scattered light has to wrap around.
    const facing = saturate(dot(normal, sunBelow).mul(0.72).add(0.28)).toVar()
    // The net of light dissolves on the way down.
    const focus = mix(caustics(entry(position)), float(0.7), smoothstep(9, 24, depth)).mul(smoothstep(0.3, 1.6, depth)).add(0.35)
    const sunlight = vec3(1.5, 1.42, 1.16).mul(exp(fade(depth, 8).mul(haze).mul(vec3(-0.235, -0.165, -0.125)))).mul(facing).mul(focus).mul(mood.below)
    const ambient = mix(vec3(0.16, 0.24, 0.3), vec3(0.42, 0.62, 0.66), normal.y.mul(0.5).add(0.5)).mul(exp(fade(depth, 8).mul(haze).mul(vec3(-0.16, -0.12, -0.095)))).mul(mood.below).mul(mix(float(1.7), float(1), haze))
    const light = sunlight.add(ambient).toVar()
    // Below the reach of the sun, the lamps and the torch take over.
    If(depth.greaterThan(20), () => {
      for (let k = 0; k < finds; k++) {
        const lamp = lampNodes.element(k)
        const toLamp = lamp.xyz.sub(position).toVar()
        const near = dot(toLamp, toLamp).toVar()
        const { r, g, b } = new Color(lampColors[k])
        light.addAssign(vec3(r, g, b).mul(lamp.w).mul(2.1).mul(saturate(dot(normal, toLamp).div(sqrt(near).add(0.01)).mul(0.65).add(0.35))).div(near.mul(0.42).add(1)))
      }
    })
    const spot = smoothstep(0.93, 0.995, dot(ray, torch)).mul(torchPower)
    light.addAssign(vec3(1.5, 1.45, 1.25).mul(spot).mul(abs(dot(normal, ray)).mul(0.8).add(0.2)))
    if (own) light.addAssign(own.mul(sin(time.mul(2.4)).mul(0.2).add(1)))
    const lit = albedo.mul(light).toVar()
    if (sheen) lit.addAssign(vec3(0.5, 0.75, 0.8).mul(pow(saturate(dot(normal, normalize(sunBelow.sub(ray)))), 14)).mul(sheen))
    // Distance eats the colours one by one. The first metres of the dive reveal the reef.
    const clear = exp(absorption.mul(distance).mul(haze).mul(-1.05)).mul(smoothstep(0.05, 1.3, cameraPosition.y.negate()))
    return mix(openWater(ray), lit, clear)
  })()

  const tint = attribute<'vec3'>('color', 'vec3')
  // Opaque, but listed as transparent: only that list is drawn after the backdrop.
  const solid = { transparent: true, forceSinglePass: true }
  const reef = new MeshBasicNodeMaterial(solid)
  reef.colorNode = submerged(tint, normalWorld, positionWorld)

  // The ribbons bend more the higher they reach, in a slow travelling surge.
  const kelpPosition = varyingProperty('vec3', 'vKelp')
  // Rooted at the depth of the seabed around it
  const createKelp = (floorDepth: number) => {
    const kelp = new MeshBasicNodeMaterial({ ...solid, side: DoubleSide })
    kelp.vertexNode = Fn(() => {
      const world = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz.toVar()
      const reach = max(0, world.y.add(floorDepth))
      const surge = sin(time.mul(0.75).add(world.x.mul(0.5)).add(world.y.mul(0.7))).add(sin(time.mul(1.27).add(world.z).sub(world.y.mul(0.9))).mul(0.45))
      world.addAssign(vec3(surge.mul(reach).mul(0.055), 0, surge.mul(reach).mul(0.03)))
      kelpPosition.assign(world)
      return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(world, 1))
    })()
    kelp.colorNode = submerged(tint.mul(1.25), normalize(mix(normalWorld, vec3(0, 1, 0), 0.45)), kelpPosition)
    return kelp
  }

  // One draw call holds the whole shoal. Every fish finds its own way along a loop.
  const fishPosition = varyingProperty('vec3', 'vFish')
  const fishNormal = varyingProperty('vec3', 'vFishNormal')
  const fish = new MeshBasicNodeMaterial({ ...solid, side: DoubleSide })
  fish.vertexNode = Fn(() => {
    const id = float(instanceIndex)
    const random = (k: number) => fract(sin(id.mul(12.99).add(k * 78.23)).mul(43758.55))
    // Two shoals pass each other at different distances.
    const second = floor(id.div(shoal * 0.62)).min(1).toVar()
    const angle = time.mul(mix(0.085, -0.062, second)).add(random(1).sub(0.5).mul(mix(0.62, 0.42, second))).add(mix(4.1, 1.2, second)).toVar()
    const reach = mix(vec2(8.2, 3.6), vec2(10.5, 3.2), second).toVar()
    const way = mix(float(1), float(-1), second)
    const heading = normalize(vec3(sin(angle).negate().mul(reach.x), 0, cos(angle).mul(reach.y))).mul(way).toVar()
    const side = cross(heading, vec3(0, 1, 0)).toVar()
    const center = vec3(cos(angle).mul(reach.x).add(1), sin(angle.mul(2)).mul(0.45), sin(angle).mul(reach.y)).add(mix(vec3(0, -4.5, 0.6), vec3(0, -3.3, -6.5), second)).toVar()
    // Something startled them: the shoal bursts open and closes again.
    const spread = fright.mul(1.7).add(1).toVar()
    center.addAssign(side.mul(random(2).sub(0.5).mul(2.1)).mul(spread))
    center.addAssign(shoalAt)
    center.y.addAssign(random(3).sub(0.5).mul(1.5).mul(spread).add(sin(time.mul(0.9).add(id)).mul(0.07)))
    const size = random(4).mul(0.2).add(0.4).mul(shoalSize)
    const body = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz.toVar()
    // A travelling wave along the spine that grows towards the tail
    const tail = float(0.5).sub(body.x)
    const swing = sin(time.mul(random(5).mul(3).add(7)).add(id.mul(2.4)).add(body.x.mul(5.5))).mul(tail.mul(tail)).mul(0.13)
    const world = center.add(heading.mul(body.x).add(vec3(0, 1, 0).mul(body.y)).add(side.mul(body.z.add(swing))).mul(size)).toVar()
    fishPosition.assign(world)
    fishNormal.assign(heading.mul(normalGeometry.x).add(vec3(0, 1, 0).mul(normalGeometry.y)).add(side.mul(normalGeometry.z)))
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(world, 1))
  })()
  fish.colorNode = submerged(tint, normalize(fishNormal), fishPosition, 0.5)

  // Things that shine by themselves, dimmed only by the water in between
  const createLamp = (power: Node<'float'>) => {
    const lamp = new MeshBasicNodeMaterial(solid)
    lamp.colorNode = Fn(() => {
      const toPoint = positionWorld.sub(cameraPosition).toVar()
      const distance = length(toPoint)
      const pulse = sin(time.mul(1.4).add(positionWorld.x.mul(2.3))).mul(0.14).add(1)
      const shine = tint.mul(1.25).mul(pulse).mul(power).add(tint.mul(0.12))
      return mix(openWater(toPoint.div(distance)), shine, exp(absorption.mul(distance).mul(haze).mul(-1)))
    })()
    return lamp
  }

  // A glow around each find. The camera always faces -z, and so do these.
  const createHalo = (k: number) => {
    const halo = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending })
    const { r, g, b } = new Color(lampColors[k])
    halo.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2)
      return vec3(r, g, b).mul(pow(saturate(float(1).sub(d)), 2.6)).mul(lampNodes.element(k).w).mul(0.3)
    })()
    return halo
  }
  const halos = lampAt.map((_, k) => createHalo(k))

  // Jellyfish drift through the deep. They pulse, rise a little and sink again.
  const jellyNormal = varyingProperty('vec3', 'vJellyNormal')
  const jellyPosition = varyingProperty('vec3', 'vJelly')
  const jelly = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide })
  jelly.vertexNode = Fn(() => {
    const id = float(instanceIndex)
    const random = (k: number) => fract(sin(id.mul(12.99).add(k * 78.23)).mul(43758.55))
    const beat = time.mul(random(6).mul(0.5).add(1.1)).add(id.mul(1.7)).toVar()
    const body = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz.toVar()
    const squeeze = sin(beat.add(body.y.mul(2.6))).toVar()
    const flare = float(1).add(squeeze.mul(0.16).mul(smoothstep(0.42, -0.2, body.y)))
    body.assign(vec3(body.x.mul(flare), body.y.mul(float(1).sub(squeeze.mul(0.07))), body.z.mul(flare)))
    body.x.addAssign(sin(time.mul(0.7).add(body.y.mul(2.2)).add(id)).mul(max(0, body.y.negate())).mul(0.16))
    const center = vec3(
      random(1).mul(46).add(DEEP - 9).add(sin(time.mul(0.07).add(id)).mul(1.6)),
      random(2).mul(6.5).sub(31.6).add(sin(time.mul(0.16).add(id.mul(2.1))).mul(0.9)).add(sin(beat.sub(1)).mul(0.07)),
      random(3).mul(11).sub(9.5),
    )
    const world = center.add(body.mul(random(4).mul(0.9).add(0.65))).toVar()
    jellyPosition.assign(world)
    jellyNormal.assign(normalize(vec3(body.x, body.y.sub(0.05), body.z)))
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(world, 1))
  })()
  jelly.colorNode = Fn(() => {
    const toPoint = jellyPosition.sub(cameraPosition).toVar()
    const distance = length(toPoint)
    const rim = pow(float(1).sub(abs(dot(normalize(jellyNormal), toPoint.div(distance)))), 2)
    return tint.mul(rim.mul(0.55).add(0.16)).mul(exp(absorption.mul(distance).mul(-0.9)))
  })()

  const steady = uniform(1)
  const own = {
    kelp: new Map<number, MeshBasicNodeMaterial>(),
    // The highlight belongs to one colony, the light to one find.
    colonies: colony.map(glow => {
      const material = new MeshBasicNodeMaterial(solid)
      material.colorNode = submerged(tint, normalWorld, positionWorld, 0, glow)
      return material
    }),
    lamps: lampAt.map((_, k) => createLamp(lampNodes.element(k).w)),
  }
  const lamp = createLamp(steady)
  const kelpFor = (floorDepth: number) => {
    const known = own.kelp.get(floorDepth) ?? createKelp(floorDepth)
    own.kelp.set(floorDepth, known)
    return known
  }
  return {
    backdrop, veil, halos, descent, haze, sunBelow, lamps, torch, torchPower, colony, fright, shoalAt, shoalSize,
    /** Hands out materials by the names from Blender. */
    dress(scene: Object3D, floorDepth = 7.1) {
      scene.traverse(object => {
        if (!(object instanceof Mesh)) return
        const name: string = object.userData.water ?? object.material.name
        object.userData.water = name
        // A mesh with two materials arrives as a group that carries the name.
        const [, kind, index] = /^(colony|find)(\d)/.exec(object.name) ?? /^(colony|find)(\d)/.exec(object.parent?.name ?? '') ?? []
        object.material = name === 'Kelp' ? kelpFor(floorDepth) : name === 'Fish' ? fish : name === 'Jelly' ? jelly
          : name === 'Lamp' ? (kind === 'find' ? own.lamps[+index] : lamp)
            : kind === 'colony' ? own.colonies[+index] : reef
        // After the backdrop, before the light shafts. Near things go first, so
        // the depth test spares whatever they cover.
        const order = nearToFar.findIndex(part => (object.parent?.name === 'Flank' ? 'Flank' : object.name).endsWith(part))
        object.renderOrder = name === 'Jelly' ? 2.95 : 2 + 0.1 * Math.max(0, order)
        object.frustumCulled = name === 'Reef' || name === 'Lamp'
        if (name === 'Fish') object.count = shoal
        if (name === 'Jelly') object.count = 16
      })
      return scene
    },
    dispose() {
      for (const material of [backdrop, veil, reef, fish, jelly, lamp, ...halos, ...own.kelp.values(), ...own.colonies, ...own.lamps]) material.dispose()
    },
  }
}
const shoal = 46
const nearToFar = ['Corals', 'Anchor', 'Kelp', 'Flank', 'Rocks', 'Fish', 'Seabed', 'Terrain']

// Snell's law for the direction towards the sun.
export function refractSun(target: Vector3, x: number, y: number) {
  target.set(x, y, -1).normalize().divideScalar(water)
  target.y = Math.sqrt(1 - target.x ** 2 - target.z ** 2)
}
