import type { RefObject } from 'react'
import { Canvas, useLoader } from '@react-three/fiber'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import BlockoutScene from './BlockoutScene'
import { configureLoader, modelUrl } from './models'
import { createRenderer } from './renderer'
import type { Journey } from './route'

// Fetch the models while the renderer starts, not after it.
useLoader.preload(GLTFLoader, modelUrl, configureLoader)

export default function Sunset({ journey, heroFrame, playing, dark, onHint }: {
  journey: RefObject<Journey>
  heroFrame?: number
  playing: boolean
  dark: boolean
  onHint: (hint: string | null) => void
}) {
  const stacked = heroFrame !== undefined
  return (
    <Canvas
      // The page lies in front of the scene, so listen where the clicks land.
      eventSource={document.getElementById('root')!}
      eventPrefix="client"
      gl={createRenderer}
      shadows="percentage"
      frameloop="demand"
      resize={{ offsetSize: true }}
      flat
      dpr={[1, stacked ? 1 : 1.25]}
      camera={{ near: 0.1, far: 500 }}
    >
      <BlockoutScene playing={playing} journey={journey} heroFrame={heroFrame} frame={stacked ? 1 : 0.76} dark={dark} onHint={onHint} />
    </Canvas>
  )
}
