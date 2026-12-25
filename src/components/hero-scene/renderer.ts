import { WebGPURenderer } from 'three/webgpu'

type Options = ConstructorParameters<typeof WebGPURenderer>[0]

// Prefers WebGPU and drops to WebGL 2 on its own where that is missing. Add
// ?renderer=webgl to the address to compare the two.
export async function createRenderer(options: object) {
  const forceWebGL = new URLSearchParams(location.search).get('renderer') === 'webgl'
  const renderer = new WebGPURenderer({ ...options, forceWebGL } as Options)
  await renderer.init()
  return renderer
}
