import { MathUtils } from 'three'

export const palette = {
  sky: '#563397', horizon: '#FFCF82', sun: '#FFF5C0', water: '#61ADC2',
  sand: '#E1C28A', palm: '#42935C', trunk: '#945031', wood: '#CC894D',
  red: '#DC4C4C', cream: '#F5E9D4', skin: '#D88453', hair: '#302735',
  shirt: '#FFF3D6', shorts: '#26569C', wing: '#8998AC', beak: '#F9AC34',
}

export function getComposition(aspect: number, frame: number) {
  // On desktop the ocean spans the page, but the subjects stay left of the copy.
  const landscape = MathUtils.clamp(aspect * frame - 0.6, 0, 1)
  const mix = (portrait: number, wide: number) => MathUtils.lerp(portrait, wide, landscape)
  const fov = mix(52, 46)
  const height = mix(3.7, 3.2)
  const pitch = -Math.atan(0.35 / 14)
  const frameHeight = 2 * Math.tan(MathUtils.degToRad(fov / 2))
  const frameWidth = frameHeight * aspect

  // Each anchor is a fraction of the view at its own depth, not of a shared plane.
  function subject(z: number, center: number, width: number, modelWidth: number) {
    const depth = (14 - z) * Math.cos(pitch) - height * Math.sin(pitch)
    const x = (center * frame - 0.5) * frameWidth * depth
    return {
      position: [x, 0, z] as const,
      scale: Math.min(1, width * frame * frameWidth * depth / modelWidth),
    }
  }

  const sunDepth = 100
  return {
    camera: { height, pitch, fov },
    island: subject(0, mix(0.33, 0.22), mix(0.58, 0.30), 6.2),
    buoy: subject(-1.4, mix(0.78, 0.49), mix(0.22, 0.12), 2.7),
    sun: {
      position: [(mix(0.66, 0.59) * frame - 0.5) * frameWidth * sunDepth, 0.17 * frameHeight * sunDepth, -sunDepth] as const,
      radius: Math.min(0.09 * frameHeight, 0.15 * frameWidth * frame) * sunDepth,
    },
    sky: { width: frameWidth * 320, height: frameHeight * 320 },
  }
}
