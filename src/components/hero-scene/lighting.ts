import { BufferAttribute, CanvasTexture, Color, Matrix3, Matrix4, Mesh, MeshBasicMaterial, Vector3, type Group } from 'three'

export const sun = { color: '#FFB871', intensity: 4.65 } as const
export const fill = { position: [-3, 4, 6], color: '#D3DBFF', intensity: 0.72 } as const
export const hemisphere = ['#FFE1E5', '#88C3E4', 1.55] as const
const sky = new Color(hemisphere[0])
const bounce = new Color(hemisphere[1])
const sunlight = new Color(sun.color).multiplyScalar(sun.intensity / Math.PI)
const fillLight = {
  direction: new Vector3(...fill.position).normalize(),
  color: new Color(fill.color).multiplyScalar(fill.intensity / Math.PI),
}

// The island moves and scales as a unit. Bake in its local frame, never in camera space.
export function bakeIsland(island: Group, ground: Mesh, height: number, sunDirection: readonly [number, number, number]) {
  const lights = [{ direction: new Vector3(...sunDirection).normalize(), color: sunlight }, fillLight]
  island.updateWorldMatrix(true, true)
  const inverse = island.matrixWorld.clone().invert()
  const local = new Matrix4()
  const normalMatrix = new Matrix3()
  const n = new Vector3()
  const tint = new Color()
  const point = new Vector3()
  let projected = new Float32Array(0)
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = '#928fa9'
  ctx.setTransform(size / 10, 0, 0, size / 10, size / 2, size / 2)
  const [sx, sy, sz] = sunDirection
  island.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return
    local.multiplyMatrices(inverse, mesh.matrixWorld)
    const geometry = mesh.geometry
    if (mesh.material instanceof MeshBasicMaterial) {
      const normals = geometry.getAttribute('normal')
      const colors = geometry.getAttribute('color') ?? new BufferAttribute(new Float32Array(normals.count * 3), 3)
      normalMatrix.getNormalMatrix(local)
      for (let i = 0; i < normals.count; i++) {
        n.fromBufferAttribute(normals, i).applyNormalMatrix(normalMatrix)
        tint.copy(bounce).lerp(sky, 0.5 + 0.5 * n.y).multiplyScalar(hemisphere[2] / Math.PI)
        for (const light of lights) {
          const cosine = Math.max(0, n.dot(light.direction))
          tint.r += cosine * light.color.r
          tint.g += cosine * light.color.g
          tint.b += cosine * light.color.b
        }
        if (mesh === ground && geometry.attributes.position.getY(i) < 0) tint.multiplyScalar(0.44)
        colors.setXYZ(i, tint.r, tint.g, tint.b)
      }
      colors.needsUpdate = true
      geometry.setAttribute('color', colors)
    }
    if (mesh === ground) return

    // Project the silhouettes onto the sand. Use one winding so overlapping faces don't cancel.
    const positions = geometry.getAttribute('position')
    if (projected.length < positions.count * 2) projected = new Float32Array(positions.count * 2)
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(local)
      const drop = Math.max(0, point.y - height) / sy
      projected[2 * i] = point.x - sx * drop
      projected[2 * i + 1] = point.z - sz * drop
    }
    const indices = geometry.index?.array
    ctx.beginPath()
    for (let i = 0; i < (indices?.length ?? positions.count); i += 3) {
      const a = 2 * (indices ? indices[i] : i)
      const b = 2 * (indices ? indices[i + 1] : i + 1)
      const c = 2 * (indices ? indices[i + 2] : i + 2)
      const x = projected[a], y = projected[a + 1]
      if ((projected[b] - x) * (projected[c + 1] - y) < (projected[c] - x) * (projected[b + 1] - y)) continue
      ctx.moveTo(x, y)
      ctx.lineTo(projected[b], projected[b + 1])
      ctx.lineTo(projected[c], projected[c + 1])
      ctx.closePath()
    }
    ctx.fill()
  })
  ctx.resetTransform()
  ctx.filter = 'blur(2px)'
  ctx.drawImage(canvas, 0, 0)
  const shadow = new CanvasTexture(canvas)
  shadow.flipY = false
  return shadow
}
