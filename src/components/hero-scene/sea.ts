export const seaVertex = `
  uniform float time;
  uniform vec3 island, buoy;
  varying vec2 surface;
  varying float swell;
  void main() {
    // Concentrate the grid near the viewer, but sample waves in world space.
    float z = 15.0 - 300.0 * uv.y * uv.y * uv.y;
    float distanceZ = cameraPosition.z - z;
    float x = cameraPosition.x + (2.0 * uv.x - 1.0) * (4.0 + 1.08 * distanceZ / projectionMatrix[0][0]);
    surface = vec2(x, z);
    float roll = sin(1.65 * z + 0.48 * x - 1.48 * time + 0.65 * sin(0.82 * x + 0.47 * time));
    float crossSea = sin(2.48 * z - 1.13 * x - 1.96 * time);
    swell = (0.7 * roll + 0.3 * crossSea) * (1.0 - smoothstep(20.0, 52.0, distanceZ));
    // Keep the foam and the ring seated at the waterline.
    float openSea = smoothstep(5.9, 7.6, length(surface - island.xy) * island.z)
                  * smoothstep(1.6, 2.8, length(surface - buoy.xy) * buoy.z);
    vec4 clip = projectionMatrix * viewMatrix * vec4(x, 0.078 * swell * openSea, z, 1.0);
    if (distanceZ > 52.0) {
      float across = clip.x / clip.w;
      clip.y -= 0.026 * across * across * smoothstep(52.0, 275.0, distanceZ) * clip.w;
    }
    gl_Position = clip;
  }
`

export const seaFragment = `
  varying vec2 surface;
  varying float swell;
  uniform float time, sunX;
  uniform vec3 buoy;
  uniform vec3 water;

  void main() {
    vec3 ray = vec3(surface.x, 0.0, surface.y) - cameraPosition;
    float depression = -ray.y / length(ray.xz);
    float near = smoothstep(0.025, 0.455, depression);
    // Waves travel across the world plane. Only the reflection depends on the view.
    float z = surface.y * 3.2;
    float x = surface.x * 2.5;
    // Fade shorter waves first when perspective compresses them near the horizon.
    vec3 detail = 1.0 - smoothstep(vec3(0.7), vec3(2.8), fwidth(z) * vec3(1.0, 2.37, 4.1));
    float a = detail.x * sin(z - 1.85 * time + 1.3 * sin(x * 0.43 + z * 0.28 + 0.51 * time));
    float b = detail.y * sin(z * 2.37 - 2.53 * time + 1.6 * sin(x + time * 0.64 + z));
    float c = detail.z * sin(z * 4.1 + 2.9 * time + sin(1.7 * x - z - time));
    float wave = 0.29 * swell + 0.38 * a + 0.21 * b + 0.12 * c;
    // Keep the sunlit middle distance bright; deepen the troughs in the foreground.
    float deep = smoothstep(0.16, 0.43, depression);
    vec3 blue = mix(water, vec3(0.012, 0.065, 0.16), deep);
    blue *= 1.0 + (0.32 + 0.2 * deep) * wave;
    blue += vec3(0.12, 0.28, 0.27) * smoothstep(0.49, 0.9, wave + 0.09 * c);
    float haze = smoothstep(0.0, 0.21, depression + wave * 0.032);
    vec3 color = mix(vec3(0.79, 0.35, 0.31), blue, haze);

    // A broad warm reflection broken into short streaks by the wave crests.
    float offset = (ray.x / -ray.z - sunX + 0.036 * swell + 0.042 * b + 0.024 * c) / (0.055 + near * 0.085);
    float path = exp(-offset * offset);
    float glint = smoothstep(-0.26 + near * 0.79, 0.14 + near * 0.62, wave);
    color = mix(color, vec3(1.0, 0.39, 0.12), exp(-0.38 * offset * offset) * (0.42 - 0.37 * near));
    color = mix(color, vec3(1.0, 0.83, 0.42), path * glint);

    // Radius in the ring's local units. The swell follows its bobbing period.
    vec2 local = (surface - buoy.xy) * buoy.z;
    float radius = length(local);
    if (radius < 2.6) {
      float edge = radius - 1.15 + 0.08 * wave;
      float shadow = 1.0 - smoothstep(0.07, 0.63, abs(edge));
      color = mix(color, vec3(0.012, 0.06, 0.105), shadow * 0.76);
      float crest = sin(edge * 10.0 - time * 1.48 + 1.3 * wave);
      float wake = smoothstep(0.73, 1.0, crest) * (1.0 - smoothstep(0.12, 1.32, edge));
      color = mix(color, vec3(0.74, 0.92, 0.91), wake * smoothstep(0.0, 0.22, edge) * (0.36 + 0.24 * b));
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`

export const shoreVertex = `
  attribute float depth;
  varying float offshore;
  varying vec2 coast;
  void main() {
    coast = position.xz;
    offshore = depth;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const shoreFragment = `
  uniform float time;
  varying float offshore;
  varying vec2 coast;
  void main() {
    float swell = sin(coast.x * 3.2 + coast.y * 1.7 + time * 1.18);
    float chop = sin(coast.y * 8.0 - coast.x * 6.0 + time * 1.62);
    float surge = sin(time * 1.48 + 0.9 * coast.x - 0.6 * coast.y);
    float d = offshore + 0.055 * swell + 0.025 * chop + 0.073 * surge;
    float wash = 1.0 - smoothstep(0.018, 0.1, abs(d - 0.19));
    float foam = wash * smoothstep(-0.55, 0.86, 0.55 * swell + 0.3 * chop + 0.35 * surge);
    float shallows = smoothstep(0.07, 0.32, d);
    vec3 tint = mix(vec3(0.015, 0.08, 0.11), vec3(0.06, 0.46, 0.48), shallows);
    float opacity = (0.55 - 0.24 * shallows) * (1.0 - smoothstep(0.2, 0.95, d));
    gl_FragColor = vec4(mix(tint, vec3(0.88, 0.97, 0.85), foam), opacity);
    #include <colorspace_fragment>
  }
`
