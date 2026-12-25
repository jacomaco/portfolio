import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Sunset from './Sunset'
import SceneBoundary from './SceneBoundary'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SceneBoundary fallback={<div>Förhandsvisningen kräver WebGPU eller WebGL 2.</div>}>
      <Sunset />
    </SceneBoundary>
  </StrictMode>,
)
