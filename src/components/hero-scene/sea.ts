export const seaVertex = `
  varying vec2 surface;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    surface = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

export const seaFragment = `
  varying vec2 surface;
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
    float a = detail.x * sin(z + 0.85 * time + 1.3 * sin(x * 0.43 + z * 0.28));
    float b = detail.y * sin(z * 2.37 - time + 1.6 * sin(x + time * 0.38 + z));
    float c = detail.z * sin(z * 4.1 + 1.2 * time + sin(1.7 * x - z));
    float wave = 0.48 * a + 0.32 * b + 0.2 * c;
    vec3 blue = mix(water, vec3(0.012, 0.065, 0.16), near);
    blue *= 1.0 + 0.32 * wave;
    blue += vec3(0.08, 0.19, 0.19) * smoothstep(0.56, 0.93, wave);
    float haze = smoothstep(0.0, 0.18, depression + wave * 0.024);
    vec3 color = mix(vec3(0.79, 0.35, 0.31), blue, haze);

    // A broad warm reflection broken into short streaks by the wave crests.
    float offset = (ray.x / -ray.z - sunX + 0.034 * b + 0.021 * c) / (0.055 + near * 0.085);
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
    float d = offshore + 0.042 * swell + 0.024 * chop;
    float wash = 1.0 - smoothstep(0.014, 0.074, abs(d - 0.16));
    float foam = wash * smoothstep(-0.2, 0.95, 0.64 * swell + 0.36 * chop);
    float shallows = smoothstep(0.07, 0.32, d);
    vec3 tint = mix(vec3(0.015, 0.08, 0.11), vec3(0.06, 0.46, 0.48), shallows);
    float opacity = (0.55 - 0.24 * shallows) * (1.0 - smoothstep(0.2, 0.95, d));
    gl_FragColor = vec4(mix(tint, vec3(0.88, 0.97, 0.85), foam), opacity);
    #include <colorspace_fragment>
  }
`
