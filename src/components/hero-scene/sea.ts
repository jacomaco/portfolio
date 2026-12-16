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
    // Near the crossing the lens shader takes over the wave silhouette.
    float height = 0.078 * swell * openSea * smoothstep(0.08, 0.65, cameraPosition.y);
    vec4 clip = projectionMatrix * viewMatrix * vec4(x, height, z, 1.0);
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
    vec3 blue = mix(water, vec3(0.011, 0.042, 0.108), deep);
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
    // Concentrate the brightest glints on the sun-facing slopes.
    float sparkle = smoothstep(0.34, 0.78, wave + 0.22 * b - 0.16 * c);
    color = mix(color, vec3(1.0, 0.96, 0.76), sparkle * path * haze);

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

export const diveVertex = `
  varying vec3 ray;
  void main() {
    vec2 slope = (position.xy + projectionMatrix[2].xy) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    ray = vec3(slope, -1.0) * mat3(viewMatrix);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

export const diveFragment = `
  varying vec3 ray;
  uniform float time, sunX, descent;

  // Small rising bubbles at different distances give the descent a scale.
  float bubbles(vec2 p, float speed) {
    p.y -= time * speed;
    vec2 cell = floor(p);
    float seed = fract(sin(dot(cell, vec2(43.7, 95.1))) * 4321.0);
    vec2 center = 0.25 + 0.5 * fract(seed * vec2(7.5, 23.2));
    center.x += 0.07 * sin(time + seed * 31.0);
    vec2 d = fract(p) - center;
    float radius = 0.012 + 0.045 * seed;
    float rim = abs(length(d) - radius);
    return (1.0 - smoothstep(0.003, 0.018, rim)) * (0.4 + 0.6 * smoothstep(0.0, radius, d.y));
  }

  void main() {
    // Intersect each viewing ray with the swell just in front of the lens.
    vec3 lens = cameraPosition + 1.55 * ray;
    float roll = sin(3.2 * lens.x - 1.48 * time + lens.z);
    float ripple = sin(10.0 * lens.x + 1.96 * time + roll);
    float crest = 0.045 * roll + 0.012 * ripple;
    float below = crest + 0.07 - lens.y;
    float edge = max(0.002, fwidth(below));
    if (below < -edge) discard;

    // The extra water below the opening frame sits behind the white About copy.
    float depth = max(0.0, below) + 1.6 * max(0.0, -ray.y - 0.55);
    // Keep the shallows bright behind the dark hero copy until it scrolls out.
    float light = exp(-0.45 * depth - 1.25 * max(0.0, depth - 1.8));
    // Match the portfolio's midnight blue at depth.
    vec3 color = mix(vec3(0.011, 0.019, 0.048), vec3(0.11, 0.58, 0.63), light);
    // Warm shafts spread from the same sun as the reflection above water.
    float spread = (ray.x / -ray.z - sunX) / (1.0 + 0.55 * depth);
    float beam = sin(34.0 * spread + 0.55 * time + sin(9.0 * spread - time));
    beam += 0.55 * sin(79.0 * spread - 0.73 * time);
    color += vec3(0.35, 0.33, 0.19) * (0.6 + 0.28 * beam) * exp(-6.0 * spread * spread - depth);
    // The nearby layer travels faster than the distant bubbles during descent.
    vec2 field = ray.xy;
    vec2 drift = vec2(cameraPosition.x, 0.28 * cameraPosition.y - 2.1 * descent);
    float air = 0.35 * bubbles(4.0 * (drift + 2.4 * field), 0.37)
              + 0.16 * bubbles(3.0 * (drift + 6.0 * field), 0.22);
    color += vec3(0.68, 0.93, 1.0) * air * smoothstep(0.02, 0.16, depth);
    // A translucent trough under a thin rim catches the sunset near the sun.
    float rim = exp(-depth * 115.0);
    float gold = exp(-15.0 * spread * spread);
    color *= 1.0 - 0.28 * exp(-38.0 * depth);
    vec3 rimLight = mix(vec3(0.65, 0.95, 1.0), vec3(1.0, 0.82, 0.51), gold);
    color = mix(color, rimLight, rim * (0.76 + 0.18 * ripple));
    gl_FragColor = vec4(color, smoothstep(-edge, edge, below));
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
