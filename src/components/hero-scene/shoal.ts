import { MathUtils, Vector3, Vector4, type Ray } from 'three'

export const shoalCount = 46
const first = Math.floor(shoalCount * 0.62)
const { clamp, damp, lerp, smoothstep } = MathUtils
const random = (i: number, k: number) => {
  const x = Math.sin(i * 12.99 + k * 78.23) * 43758.55
  return x - Math.floor(x)
}

type Fish = {
  position: Vector3; yaw: number; pitch: number; speed: number
  /** Fades from 1 after a scare. The reaction reaches the far side of the shoal later. */
  panic: number; delay: number; dread: number; flee: Vector3
  phase: number; bend: number
}

/** Every fish steers towards its own spot in a shoal that circles, and flees from
 *  a click. Positions are relative to where the shoal is. */
export function createShoal() {
  // For the shader: position and tail phase, heading and tail swing, bend and size
  const bodies = Array.from({ length: shoalCount }, () => new Vector4())
  const headings = Array.from({ length: shoalCount }, () => new Vector4())
  const shapes = Array.from({ length: shoalCount }, (_, i) => new Vector4(0, random(i, 4) * 0.2 + 0.4, 0, 0))
  let clock = 0

  // Two shoals pass each other at different distances.
  const spot = (target: Vector3, i: number, t: number) => {
    const second = i >= first
    const angle = t * (second ? -0.062 : 0.085) + (random(i, 1) - 0.5) * (second ? 0.42 : 0.62) + (second ? 1.2 : 4.1)
    const x = second ? 10.5 : 8.2
    const z = second ? 3.2 : 3.6
    const dx = -Math.sin(angle) * x
    const dz = Math.cos(angle) * z
    const across = (random(i, 2) - 0.5) * 2.1 * (second ? -1 : 1) / Math.hypot(dx, dz)
    return target.set(
      Math.cos(angle) * x + 1 - dz * across,
      Math.sin(angle * 2) * 0.45 + (second ? -3.3 : -4.5) + (random(i, 3) - 0.5) * 1.5,
      Math.sin(angle) * z + (second ? -6.5 : 0.6) + dx * across,
    )
  }

  const home = new Vector3()
  const ahead = new Vector3()
  const wish = new Vector3()
  const offset = new Vector3()
  const school = Array.from({ length: shoalCount }, (_, i): Fish => {
    const position = spot(new Vector3(), i, 0)
    spot(ahead, i, 0.1).sub(position)
    return {
      position, yaw: Math.atan2(ahead.z, ahead.x), pitch: 0, speed: ahead.length() * 10,
      panic: 0, delay: -1, dread: 0, flee: new Vector3(), phase: i * 2.4, bend: 0,
    }
  })
  const write = () => school.forEach((fish, i) => {
    const { x, y, z } = fish.position
    bodies[i].set(x, y + 0.07 * Math.sin(clock * 0.9 + i), z, fish.phase)
    const level = Math.cos(fish.pitch)
    headings[i].set(Math.cos(fish.yaw) * level, Math.sin(fish.pitch), Math.sin(fish.yaw) * level, 0.12 + 0.07 * fish.panic)
    shapes[i].x = fish.bend
  })
  write()

  /** Something struck the water along this line of sight. */
  const startle = (ray: Ray, shoalAt: Vector3) => {
    school.forEach((fish, i) => {
      home.copy(fish.position).add(shoalAt)
      ray.closestPointToPoint(home, offset)
      const away = home.sub(offset)
      const distance = away.length()
      const dread = 1 - smoothstep(distance, 2.5, 9)
      if (dread < 0.03) return
      // Outwards from the click and a little into the distance, but carried on by
      // the way the fish was already going, so no two paths are the same.
      away.divideScalar(Math.max(0.01, distance))
      fish.flee.copy(away)
      fish.flee.x += Math.cos(fish.yaw) * 0.4 + (random(i, 6) - 0.5) * 0.5
      fish.flee.z += Math.sin(fish.yaw) * 0.4 - random(i, 7) * 0.7
      fish.flee.y = clamp(fish.flee.y * 0.75 + (random(i, 8) - 0.5) * 0.3, -0.6, 0.6)
      fish.flee.normalize()
      fish.dread = dread
      fish.delay = distance / 16 + random(i, 9) * 0.1
    })
  }

  const step = (dt: number) => {
    clock += dt
    school.forEach((fish, i) => {
      if (fish.delay >= 0 && (fish.delay -= dt) < 0) fish.panic = Math.max(fish.panic, fish.dread)
      fish.panic *= Math.exp(-1.25 * dt)
      const flight = smoothstep(fish.panic, 0.1, 0.42)

      // Aim ahead of the spot, so that a fish that is early slows down and one
      // that is late hurries, and nobody has to turn on the spot.
      spot(home, i, clock)
      spot(ahead, i, clock + 0.1).sub(home)
      const cruise = ahead.length() * 10
      ahead.normalize()
      wish.copy(home).sub(fish.position)
      const behind = wish.dot(ahead)
      const lost = wish.length()
      wish.addScaledVector(ahead, Math.max(1.6, 1.6 - behind)).normalize()
      const pace = clamp(cruise + behind * 0.45 + Math.max(0, lost - 1.5) * 0.25, cruise * 0.45, 2.3)
      for (let k = 0; k < shoalCount; k++) {
        if (k === i) continue
        offset.copy(fish.position).sub(school[k].position)
        const gap = offset.length()
        if (gap < 0.65 && gap > 0.001) wish.addScaledVector(offset, (0.65 - gap) * 1.1 / gap)
      }
      wish.multiplyScalar(1 - flight).addScaledVector(fish.flee, flight)
      // Neither through the surface nor into the seabed
      wish.y += Math.max(0, -6 - fish.position.y) - Math.max(0, fish.position.y + 1.6)

      const turn = Math.atan2(Math.sin(Math.atan2(wish.z, wish.x) - fish.yaw), Math.cos(Math.atan2(wish.z, wish.x) - fish.yaw))
      const nimble = lerp(1.5, 13, flight)
      const rate = clamp(turn * lerp(2.2, 14, flight), -nimble, nimble)
      fish.yaw += rate * dt
      fish.pitch = damp(fish.pitch, clamp(Math.atan2(wish.y, Math.hypot(wish.x, wish.z)), -0.6, 0.6), lerp(1.8, 9, flight), dt)
      fish.bend = damp(fish.bend, clamp(rate * 0.085, -0.5, 0.5), 12, dt)

      const target = lerp(pace, 1.2 + 6 * fish.panic, flight)
      fish.speed = damp(fish.speed, target, target > fish.speed ? lerp(1.6, 12, flight) : 2.2, dt)
      const level = Math.cos(fish.pitch) * fish.speed * dt
      fish.position.x += Math.cos(fish.yaw) * level
      fish.position.y = clamp(fish.position.y + Math.sin(fish.pitch) * fish.speed * dt, -6.4, -1.1)
      fish.position.z += Math.sin(fish.yaw) * level
      // The tail drives the fish, so it beats faster the faster it goes.
      fish.phase = (fish.phase + (5.5 + random(i, 5) * 2 + Math.min(20, fish.speed * 4)) * dt) % (Math.PI * 2)
    })
    write()
  }

  return { bodies, headings, shapes, startle, step }
}
