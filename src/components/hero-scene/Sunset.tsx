import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { Canvas, useLoader } from '@react-three/fiber'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import BlockoutScene from './BlockoutScene'
import { configureLoader, modelUrl } from './models'
import { createRenderer } from './renderer'

// Fetch the models while the renderer starts, not after it.
useLoader.preload(GLTFLoader, modelUrl, configureLoader)

const motion = matchMedia('(prefers-reduced-motion: no-preference)')
const desktop = matchMedia('(width > 1024px)')
function subscribeDesktop(update: () => void) {
  desktop.addEventListener('change', update)
  return () => desktop.removeEventListener('change', update)
}

export default function Sunset({ heroProgress, frameHeight, visible = true, onSubmerge }: {
  onSubmerge?: (amount: number) => void
  frameHeight?: number
  heroProgress?: RefObject<number>
  visible?: boolean
}) {
  const wide = useSyncExternalStore(subscribeDesktop, () => desktop.matches)
  const [playing, setPlaying] = useState(motion.matches)
  const progress = useRef(0)
  const [cameraEnabled, setCameraEnabled] = useState(motion.matches)
  useEffect(() => {
    if (heroProgress || !playing) return
    const track = () => {
      const range = document.documentElement.scrollHeight - innerHeight
      progress.current = range > 0 ? Math.min(1, Math.max(0, scrollY / range)) : 0
    }
    track()
    window.addEventListener('scroll', track)
    window.addEventListener('resize', track)
    return () => {
      window.removeEventListener('scroll', track)
      window.removeEventListener('resize', track)
    }
  }, [playing, heroProgress])
  useEffect(() => {
    const update = () => {
      setCameraEnabled(motion.matches)
      setPlaying(motion.matches)
    }
    motion.addEventListener('change', update)
    return () => motion.removeEventListener('change', update)
  }, [])

  const canvas = (
      <Canvas
        role="img"
        aria-label="Tropisk solnedgång över havet. Jacob programmerar på en laptop i en solstol under en palm. En mås står på en livboj och en segelbåt syns vid horisonten."
        fallback={heroProgress ? null : <div>Förhandsvisningen kräver WebGPU eller WebGL 2.</div>}
        gl={createRenderer}
        shadows="percentage"
        frameloop="demand"
        resize={{ offsetSize: true }}
        flat
        dpr={[1, heroProgress ? (wide ? 1.25 : 1) : 1.5]}
        camera={{ near: 0.1, far: 500 }}
      >
        <BlockoutScene
          playing={playing && visible}
          frameHeight={frameHeight}
          onSubmerge={onSubmerge}
          progress={heroProgress && !playing ? null : heroProgress ?? progress}
          frame={heroProgress && wide ? 0.76 : 1}
        />
      </Canvas>
  )

  if (heroProgress) return canvas

  return (
    <>
      {canvas}
      {cameraEnabled && <p className="camera-hint" hidden={!playing}>Skrolla för kameravy</p>}
      <button onClick={() => {
        setCameraEnabled(true)
        setPlaying(!playing)
      }}>
        {playing ? 'Pausa rörelse' : 'Starta rörelse'}
      </button>
    </>
  )
}
