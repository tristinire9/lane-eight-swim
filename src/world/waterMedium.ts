import * as THREE from 'three';

/**
 * Light passing through the pool, without a screen-space pass.
 *
 * Three's fog shader chunks are replaced so that every ordinary material tints itself by the
 * length of the view ray that lies under water, and picks up depth darkening and caustics when it
 * is below the surface. That covers the pool, the swimmers and anything else added to the scene.
 * The scene's Fog object carries the inputs: `color` is the water colour, `near` is the time.
 */
export const SUN_DIR = new THREE.Vector3(-0.34, 0.66, 0.67).normalize();

const SUN_GLSL = `vec3(${SUN_DIR.x.toFixed(4)}, ${SUN_DIR.y.toFixed(4)}, ${SUN_DIR.z.toFixed(4)})`;

export const MEDIUM_PARS = /* glsl */ `
  uniform vec3 fogColor;
  uniform float fogNear;
  varying vec3 vWaterPos;

  float causticLayer(vec2 q, float t) {
    q += 0.75 * vec2(sin(q.y * 1.1 + t * 1.1), sin(q.x * 1.3 - t * 0.9));
    q += 0.42 * vec2(sin(q.y * 2.1 - t * 1.3 + 1.7), sin(q.x * 1.9 + t * 1.1));
    return abs(sin(q.x) + sin(q.y + 0.6)) * 0.5;
  }

  float caustics(vec2 p, float t) {
    float a = causticLayer(p * 2.4, t);
    float b = causticLayer(vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8) * 3.1 + 4.0, -t * 1.1);
    float w = 1.0 - min(a, b * 1.15);
    w *= w; w *= w;
    return w * w;
  }

  vec3 waterMedium(vec3 c, vec3 p) {
    float camY = cameraPosition.y;
    if (p.y >= 0.0 && camY >= 0.0) return c;
    float dist = length(p - cameraPosition);
    float path = dist;
    // The extra half metre makes the waterline on a body readable.
    if (camY > 0.0) path = dist * p.y / (p.y - camY) + 0.55 * smoothstep(0.0, 0.1, -p.y);
    else if (p.y > 0.0) path = dist * camY / (camY - p.y);
    if (p.y < 0.0) {
      float web = caustics(p.xz - ${SUN_GLSL}.xz * (p.y / ${SUN_GLSL}.y), fogNear);
      float soft = smoothstep(30.0, 9.0, dist) * smoothstep(0.0, 0.5, -p.y);
      c *= mix(1.0, 0.74 + web * 1.35, soft);
      c *= exp(p.y * vec3(0.2, 0.05, 0.02));
    }
    vec3 through = exp(-path * vec3(0.42, 0.085, 0.045));
    return mix(fogColor, c, through);
  }
`;

let installed = false;

export function installWaterMedium(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as Record<string, string>;
  chunk.fog_pars_vertex = /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vWaterPos;
      uniform float fogNear;
    #endif
  `;
  // Below the surface and seen from above, geometry also sways a little, as refraction would do.
  chunk.fog_vertex = /* glsl */ `
    #ifdef USE_FOG
      vWaterPos = transpose(mat3(viewMatrix)) * mvPosition.xyz + cameraPosition;
      if (vWaterPos.y < -0.02 && cameraPosition.y > 0.0) {
        float sway = min(-vWaterPos.y, 1.0) * 0.035;
        vec3 off = vec3(
          sin(vWaterPos.z * 5.0 + fogNear * 2.6), 0.0,
          sin(vWaterPos.x * 5.6 + vWaterPos.z * 2.0 - fogNear * 2.2)) * sway;
        gl_Position = projectionMatrix * (vec4(mvPosition.xyz, 1.0) + vec4(mat3(viewMatrix) * off, 0.0));
      }
    #endif
  `;
  chunk.fog_pars_fragment = `#ifdef USE_FOG\n${MEDIUM_PARS}\n#endif`;
  // Done before tone mapping, unlike the stock fog.
  chunk.fog_fragment = '';
  chunk.opaque_fragment += /* glsl */ `
    #ifdef USE_FOG
      gl_FragColor.rgb = waterMedium(gl_FragColor.rgb, vWaterPos);
    #endif
  `;
}
