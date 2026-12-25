import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/portfolio/',
  resolve: {
    // React Three Fiber imports the classic build, which would ship the old
    // WebGLRenderer next to the WebGPU one. Both share the same core.
    alias: [{ find: /^three$/, replacement: 'three/webgpu' }],
  },
})
