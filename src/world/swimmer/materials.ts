import * as THREE from 'three';
import type { SwimmerLook } from '../../types';
import { J } from './shape';

const SUIT_STYLE = { briefs: 0, jammers: 1, onepiece: 2, fullsuit: 3 } as const;
const SUIT_PATTERN = { plain: 0, stripe: 1, split: 2, chevron: 3 } as const;

const VERTEX_PARS = /* glsl */ `
attribute float ao;
varying vec3 vRest;
varying float vAo;
`;
const VERTEX_MAIN = /* glsl */ `
vRest = position + vec3(0.0, ${J.centreY.toFixed(3)}, 0.0);
vAo = ao;
`;

/** Skin, face and suit are drawn from the rest-pose position, so every edge is crisp at any distance. */
const BODY_PARS = /* glsl */ `
varying vec3 vRest;
varying float vAo;
uniform vec3 uSuit, uAccent, uBrow;
uniform int uStyle, uPattern;
uniform float uMouth, uEyes;
float gWet;
float edge(float d) { float w = max(fwidth(d), 1e-5); return clamp(d / w + 0.5, 0.0, 1.0); }

/* Positive inside the suit, roughly in metres. */
float suitMask(vec3 p) {
  float x = abs(p.x);
  float back = smoothstep(0.02, -0.03, p.z);
  float leg = p.y - (0.868 + 0.42 * x + 0.02 * smoothstep(0.03, 0.1, x) - back * 0.028);
  if (uStyle == 0) return min(1.035 + 0.01 * back - p.y, leg);
  if (uStyle == 1) return min(1.05 + 0.01 * back - p.y, p.y - 0.575);
  // Trunk: arm holes, neckline and shoulder straps.
  float hole = 0.172 - 0.036 * smoothstep(1.36, 1.46, p.y) - x + 0.5 * smoothstep(1.22, 1.1, p.y);
  float front = 1.375 + 4.2 * x * x + 0.05 * smoothstep(0.055, 0.075, x) - p.y;
  float inner = x - 0.068;
  float frontTop = max(front, inner);
  float t = clamp((p.y - 1.33) / 0.15, 0.0, 1.0);
  float centre = mix(0.0, 0.103, t * t);
  float racer = 0.034 - abs(x - centre);
  float backTop = max(1.33 - 0.5 * max(0.0, x - 0.05) - p.y, racer);
  if (uStyle == 3) {
    frontTop = max(1.475 + 2.0 * x * x - p.y, inner);
    backTop = max(1.44 + 1.5 * x * x - p.y, inner);
  }
  float top = min(hole, mix(frontTop, backTop, smoothstep(0.004, -0.026, p.z)));
  top = min(top, 1.605 - p.y);
  return min(top, uStyle == 2 ? leg - 0.012 * smoothstep(0.05, 0.12, x) : p.y - 0.13);
}

float accentMask(vec3 p) {
  float x = abs(p.x);
  // One return: with several, Chrome on Windows warns of an uninitialised variable.
  float mask = 0.0;
  if (uPattern == 1) {
    // A broad panel down each flank with a pinstripe beside it.
    float legX = mix(0.092, 0.132, clamp((0.95 - p.y) / 0.865, 0.0, 1.0));
    // Angle round the leg, or round a line inside the flank higher up, so the width stays even.
    float cx = mix(legX, 0.07, smoothstep(0.88, 1.0, p.y));
    float cz = -0.012 * smoothstep(0.5, 0.4, p.y) + 0.005;
    float d = abs(atan(p.z - cz, x - cx)) * mix(0.055, 0.08, smoothstep(0.4, 0.8, p.y));
    if (p.y <= 1.36) mask = max(edge(0.03 - d), edge(0.0045 - abs(d - 0.043)));
  } else if (uPattern == 2) {
    mask = edge(p.x);
  } else if (uPattern == 3) {
    float v = (p.y - 0.65 * x + 0.03) / 0.15;
    float f = abs(fract(v) - 0.5);
    mask = clamp((0.17 - f) / max(fwidth(v), 1e-4) + 0.5, 0.0, 1.0);
  }
  return mask;
}

void paintFace(vec3 p, inout vec3 c, inout float gloss) {
  if (p.z < 0.045 || p.y < 1.62) return;
  float x = abs(p.x);
  vec3 skin = c;
  // Lips and mouth.
  vec2 m = vec2(x, p.y - 1.671);
  float half_ = 0.0225 - uMouth * 0.004;
  float k = clamp(m.x / half_, 0.0, 1.0);
  float up = 0.0068 * (1.0 - k * k) * (1.0 - 0.22 * exp(-m.x * m.x / 0.00002)) + 0.002 * uMouth;
  float down = (0.0085 + 0.007 * uMouth) * (1.0 - k * k);
  float lips = min(min(up - m.y, m.y + down) , half_ - m.x);
  vec3 lipCol = mix(skin * vec3(0.86, 0.58, 0.56), vec3(0.62, 0.25, 0.24), 0.22);
  c = mix(c, lipCol, edge(lips) * 0.85);
  float corner = 0.0012 * k * k;
  float open = 0.0135 * uMouth * sqrt(max(0.0, 1.0 - k * k * 1.15));
  float gap = min(0.0007 + open * 0.25 - (m.y - corner), (m.y - corner) + 0.0007 + open);
  gap = min(gap, 0.021 - m.x);
  c = mix(c, vec3(0.16, 0.035, 0.035), edge(gap) * mix(0.6, 1.0, uMouth));
  float teeth = min(gap, (m.y - corner) + 0.0002 + open * 0.05);
  c = mix(c, vec3(0.93, 0.92, 0.88), edge(teeth - 0.0006) * step(0.3, uMouth));
  // Nostrils.
  float nos = 1.0 - length((vec2(x, p.y) - vec2(0.0078, 1.6975)) / vec2(0.0034, 0.0019));
  c = mix(c, skin * 0.35, clamp(nos * 2.0, 0.0, 1.0) * step(0.09, p.z) * 0.8);
  // Eyes: an almond with lids, iris and pupil.
  vec2 e = vec2(x - 0.0315, p.y - 1.7365);
  e.y -= e.x * 0.07;
  float w = 0.0145;
  float q = clamp(abs(e.x) / w, 0.0, 1.0);
  float lidTop = 0.0066 * (1.0 - q * q) * uEyes, lidBottom = 0.0048 * (1.0 - q * q * q);
  lidTop = mix(-lidBottom, lidTop, clamp(uEyes, 0.0, 1.0));
  float eye = min(min(lidTop - e.y, e.y + lidBottom), w - abs(e.x));
  float lash = min(min(lidTop + 0.0021 - e.y, e.y - lidTop + 0.0004), w + 0.0018 - abs(e.x));
  float crease = 0.0006 - abs(e.y - lidTop - 0.0046);
  c = mix(c, skin * 0.62, edge(min(crease, w * 0.95 - abs(e.x))) * 0.6);
  float inEye = edge(eye);
  float ir = length(e - vec2(-0.0006, 0.0008));
  vec3 ball = vec3(0.93, 0.93, 0.91) * (0.75 + 0.25 * smoothstep(0.0, 0.004, lidTop - e.y));
  vec3 iris = mix(vec3(0.2, 0.11, 0.055), vec3(0.05, 0.028, 0.018), smoothstep(0.0032, 0.0066, ir));
  ball = mix(ball, iris, edge(0.0067 - ir));
  ball = mix(ball, vec3(0.015), edge(0.0034 - ir));
  ball = mix(ball, vec3(1.0), edge(0.0014 - length(e - vec2(0.0018, 0.0032))));
  c = mix(c, ball, inEye);
  gloss = max(gloss, inEye);
  c = mix(c, uBrow * 0.35, edge(lash) * 0.95);
  // Brows.
  float bx = (x - 0.0325) / 0.019;
  float by = p.y - (1.7565 + 0.0035 * (1.0 - bx * bx) - 0.0015 * bx);
  float brow = min(0.0031 * (1.0 - 0.5 * max(0.0, bx)) * sqrt(max(0.0, 1.0 - pow(abs(bx), 6.0))) - abs(by), 0.019 - abs(x - 0.0325));
  c = mix(c, uBrow, edge(brow) * 0.88);
}
`;
const BODY_COLOR = /* glsl */ `
#include <color_fragment>
{
  vec3 p = vRest;
  vec3 skin = diffuseColor.rgb;
  float shade = mix(0.62, 1.0, vAo);
  // Creases go warm rather than grey; a little colour on cheeks, knees, elbows and knuckles.
  vec3 c = skin * mix(vec3(0.72, 0.5, 0.44), vec3(1.0), shade);
  float ax = abs(p.x);
  float flush = 0.0;
  flush += exp(-dot(vec2(ax - 0.047, p.y - 1.708), vec2(ax - 0.047, p.y - 1.708)) / 0.0003) * step(0.03, p.z);
  flush += 0.7 * exp(-(p.y - 0.505) * (p.y - 0.505) / 0.0012) * smoothstep(0.02, 0.05, p.z);
  flush += 0.8 * exp(-dot(vec2(ax * 0.7, p.y - 1.704), vec2(ax * 0.7, p.y - 1.704)) / 0.00012) * step(0.09, p.z);
  c = mix(c, c * vec3(1.02, 0.8, 0.76), clamp(flush, 0.0, 1.0) * 0.45);
  gWet = 0.0;
  paintFace(p, c, gWet);
  float m = suitMask(p);
  float s = edge(m);
  vec3 suit = mix(uSuit, uAccent, accentMask(p));
  // Bound edge.
  suit *= 1.0 - 0.28 * edge(0.0065 - m);
  suit *= mix(0.6, 1.0, shade);
  // Skin just outside the edge sits in the fabric's shadow.
  c *= 1.0 - 0.22 * smoothstep(-0.007, 0.0, m) * (1.0 - s);
  diffuseColor.rgb = mix(c, suit, s);
  gWet = max(gWet, 0.0) - s;
}
`;
const BODY_ROUGHNESS = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = gWet > 0.0 ? mix(roughnessFactor, 0.25, gWet) : mix(roughnessFactor, 0.55, -gWet);
`;

const HAIR_PARS = /* glsl */ `
varying vec3 vRest;
varying float vAo;
uniform int uStyle;
float hash(float n) { return fract(sin(n) * 43758.5453); }
float vnoise(vec2 q) {
  vec2 i = floor(q), f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0;
  return mix(mix(hash(n), hash(n + 1.0), f.x), mix(hash(n + 57.0), hash(n + 58.0), f.x), f.y);
}
`;
const HAIR_COLOR = /* glsl */ `
#include <color_fragment>
{
  vec3 p = vRest;
  float shade = mix(0.55, 1.0, vAo);
  if (uStyle == 0) {
    // Latex cap: a moulded ridge and a darker rolled edge.
    float ridge = smoothstep(0.0022, 0.0, abs(p.x)) * step(1.76, p.y);
    float line = 1.69 + 0.107 * smoothstep(-0.01, 0.085, p.z) + 0.012 * smoothstep(-0.04, -0.1, p.z);
    diffuseColor.rgb *= (1.0 - 0.18 * ridge) * (1.0 - 0.25 * smoothstep(0.009, 0.006, p.y - line));
  } else {
    // Strands run back from the forehead and down.
    float a = p.y > 1.74 ? p.x * 260.0 : atan(p.x, -p.z) * 24.0 * step(p.z, 0.2);
    float strand = vnoise(vec2(p.x * 320.0 + (p.z) * 60.0, (p.y + p.z) * 22.0)) * 0.6 + vnoise(vec2(a, p.y * 14.0)) * 0.4;
    diffuseColor.rgb *= mix(0.62, 1.22, strand);
  }
  diffuseColor.rgb *= shade;
}
`;

export interface SwimmerMaterials {
  body: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial;
  goggles: THREE.MeshStandardMaterial;
  mouth: { value: number };
  eyes: { value: number };
  apply(look: SwimmerLook): void;
  dispose(): void;
}

export function createMaterials(): SwimmerMaterials {
  const u = {
    uSuit: { value: new THREE.Color() },
    uAccent: { value: new THREE.Color() },
    uBrow: { value: new THREE.Color() },
    uStyle: { value: 0 },
    uPattern: { value: 0 },
    uMouth: { value: 0 },
    uEyes: { value: 1 },
  };
  const hairStyle = { value: 0 };
  const lens = { value: new THREE.Color() };

  const body = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0 });
  body.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + VERTEX_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>' + VERTEX_MAIN);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>' + BODY_PARS)
      .replace('#include <color_fragment>', BODY_COLOR)
      .replace('#include <roughnessmap_fragment>', BODY_ROUGHNESS);
  };
  body.customProgramCacheKey = () => 'swimmer-body';

  const hair = new THREE.MeshStandardMaterial({ roughness: 0.45 });
  hair.onBeforeCompile = (s) => {
    s.uniforms['uStyle'] = hairStyle;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + VERTEX_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>' + VERTEX_MAIN);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>' + HAIR_PARS)
      .replace('#include <color_fragment>', HAIR_COLOR);
  };
  hair.customProgramCacheKey = () => 'swimmer-hair';

  const goggles = new THREE.MeshStandardMaterial({ color: '#15181d', roughness: 0.5, side: THREE.DoubleSide });
  goggles.onBeforeCompile = (s) => {
    s.uniforms['uLens'] = lens;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float part;\nvarying float vPart;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = part;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPart;\nuniform vec3 uLens;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (vPart > 0.5) diffuseColor.rgb = uLens;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vPart > 0.5) roughnessFactor = 0.08;')
      // A pale rim, so lenses read as glass even with no environment map.
      .replace('#include <opaque_fragment>', `if (vPart > 0.5) {
        float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.5);
        outgoingLight += mix(uLens, vec3(1.0), 0.6) * rim * 0.45;
      }
      #include <opaque_fragment>`);
  };
  goggles.customProgramCacheKey = () => 'swimmer-goggles';

  return {
    body, hair, goggles, mouth: u.uMouth, eyes: u.uEyes,
    apply(look) {
      body.color.set(look.skin);
      u.uSuit.value.set(look.suitColor);
      u.uAccent.value.set(look.suitAccent);
      u.uStyle.value = SUIT_STYLE[look.suitStyle];
      u.uPattern.value = SUIT_PATTERN[look.suitPattern];
      hair.color.set(look.hairColor);
      const cap = look.hairStyle === 'cap';
      hairStyle.value = cap ? 0 : 1;
      hair.roughness = cap ? 0.28 : 0.5;
      // Under a cap (or with none) the brows take a dark tone of the skin.
      u.uBrow.value.set(look.skin).multiply(new THREE.Color(0.2, 0.15, 0.13));
      if (!cap && look.hairStyle !== 'bald') u.uBrow.value.lerp(new THREE.Color(look.hairColor).multiplyScalar(0.55), 0.6);
      lens.value.set(look.goggleColor);
    },
    dispose() {
      body.dispose();
      hair.dispose();
      goggles.dispose();
    },
  };
}
