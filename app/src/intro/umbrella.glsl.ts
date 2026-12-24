// The programs that run on the graphics card for the opening. See umbrella.ts.
// Lengths are in halves of the window's height, with (0, 0) in the middle.

const HASH = /* glsl */ `
float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 17.31)); }
`;

export const VERTEX_FULL = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aAt;
uniform float uAspect;
out vec2 vAt;
void main() {
  vAt = aAt.xy * vec2(uAspect, 1.0);
  gl_Position = vec4(aAt.xy, 0.0, 1.0);
}`;

/** The street at night: a dark sky, lights out of focus in the app's blue and red, and falling rain. */
export const FRAGMENT_STREET = /* glsl */ `#version 300 es
precision highp float;
in vec2 vAt;
uniform float uTime, uAspect;
out vec4 colour;
${HASH}
void main() {
  vec3 sum = mix(vec3(0.085, 0.140, 0.185), vec3(0.028, 0.046, 0.058), smoothstep(-1.0, 1.0, vAt.y));
  for (float i = 0.0; i < 22.0; i++) {
    vec2 spot = vec2((hash(i) * 2.0 - 1.0) * uAspect * 1.05, mix(-0.95, 0.42, hash(i + 40.0)));
    float radius = mix(0.05, 0.15, hash(i + 80.0));
    float far = length(vAt - spot) / radius;
    float disc = smoothstep(1.0, 0.55, far) * mix(0.62, 1.0, smoothstep(0.2, 0.75, far));
    vec3 light = i < 10.0 ? vec3(0.30, 0.55, 1.0) : i < 17.0 ? vec3(1.0, 0.36, 0.39) : vec3(0.90, 0.93, 0.95);
    sum += light * disc * mix(0.10, 0.34, hash(i + 120.0)) * (0.85 + 0.15 * sin(uTime * 2.0 + i));
  }
  for (float layer = 0.0; layer < 3.0; layer++) {
    float columns = 26.0 + layer * 22.0;
    float x = (vAt.x + vAt.y * 0.07) * columns * 0.5;
    float id = floor(x) + layer * 57.0;
    float fall = fract(vAt.y * (0.42 + 0.1 * layer) + uTime * (2.3 - layer * 0.45) + hash(id) * 7.0);
    float thin = smoothstep(0.10, 0.0, abs(fract(x) - 0.2 - 0.6 * hash(id + 3.0)));
    sum += vec3(0.55, 0.70, 0.85) * thin * smoothstep(0.75, 1.0, fall) * (0.30 - 0.07 * layer) * step(0.35, hash(id + 9.0));
  }
  colour = vec4(sum, 1.0);
}`;

/** Bends a corner of the canopy into place, and turns the whole umbrella. Shared with the spray. */
const POSE = /* glsl */ `
uniform float uAspect, uOpen, uSpin, uSize;
uniform vec2 uLean, uPlace;
const float STEP = 0.7853981634; // the angle between two ribs

/** Shut, a rib hangs straight down the shaft. Open, it curves out and over. */
vec3 canopy(float rib, float u, float s) {
  float middle = 4.0 * u * (1.0 - u);
  float open = clamp(uOpen, 0.0, 1.25);
  s *= 1.0 - 0.13 * middle * s * min(open, 1.0);
  float from = 1.50 * (1.0 - open), bend = 1.12 * open + 0.001;
  float r = (sin(from + bend * s) - sin(from)) / bend;
  float drop = (cos(from) - cos(from + bend * s)) / bend;
  float shut = clamp(1.0 - open, 0.0, 1.0);
  r *= mix(1.0, 0.925, middle * min(open, 1.0));
  r += shut * (0.022 + 0.085 * middle * sin(3.1416 * min(1.0, s * 0.96 + 0.04)));
  float angle = (rib + u + shut * s * 0.5) * STEP;
  return vec3(cos(angle) * r, -drop, sin(angle) * r);
}

vec3 turned(vec3 p) {
  p.xz = mat2(cos(uSpin), sin(uSpin), -sin(uSpin), cos(uSpin)) * p.xz;
  p.yz = mat2(cos(uLean.x), sin(uLean.x), -sin(uLean.x), cos(uLean.x)) * p.yz;
  p.xy = mat2(cos(uLean.y), sin(uLean.y), -sin(uLean.y), cos(uLean.y)) * p.xy;
  return p;
}

vec4 placed(vec3 p) {
  vec2 at = p.xy * uSize / (1.0 - p.z * 0.16) + uPlace;
  return vec4(at / vec2(uAspect, 1.0), -p.z * 0.3, 1.0);
}
`;

export const VERTEX_UMBRELLA = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aAt;
uniform float uCanopy;
out vec3 vNormal, vPoint, vCloth;
${POSE}
void main() {
  vec3 point = aAt, normal = normalize(vec3(aAt.x, 0.0, aAt.z) + 1e-5);
  if (uCanopy > 0.5) {
    point = canopy(aAt.x, aAt.y, aAt.z);
    float s = max(aAt.z, 0.02);
    vec3 along = canopy(aAt.x, aAt.y, s + 0.01) - canopy(aAt.x, aAt.y, s - 0.01);
    vec3 across = canopy(aAt.x, aAt.y + 0.01, s) - canopy(aAt.x, aAt.y - 0.01, s);
    normal = normalize(cross(along, across));
    if (normal.y < 0.0) normal = -normal;
  }
  vCloth = aAt;
  vPoint = turned(point);
  vNormal = turned(normal);
  gl_Position = placed(vPoint);
}`;

export const FRAGMENT_UMBRELLA = /* glsl */ `#version 300 es
precision highp float;
in vec3 vNormal, vPoint, vCloth;
uniform float uCanopy;
out vec4 colour;
void main() {
  vec3 normal = normalize(vNormal);
  bool under = normal.z < 0.0;
  if (under) normal = -normal;
  vec3 light = normalize(vec3(-0.45, 0.75, 0.65));
  float lit = 0.5 + 0.5 * dot(normal, light);
  float shine = pow(max(0.0, dot(normal, normalize(light + vec3(0.0, 0.0, 1.0)))), 18.0);
  float rim = pow(1.0 - max(0.0, normal.z), 3.0);
  vec3 base = vec3(0.78, 0.85, 0.90);
  if (uCanopy > 0.5) {
    base = under ? vec3(0.08, 0.17, 0.36) : vec3(0.302, 0.553, 1.0);
    float seam = min(vCloth.y, 1.0 - vCloth.y) * max(vCloth.z, 0.05);
    base *= mix(0.72, 1.0, smoothstep(0.0, 0.022, seam)); // the ribs
    base *= mix(0.88, 1.0, smoothstep(1.0, 0.965, vCloth.z)); // the hem
  }
  colour = vec4(base * mix(0.34, 1.08, lit * lit) + vec3(0.75, 0.87, 1.0) * (shine * 0.17 + rim * 0.16), 1.0);
}`;

/** The water thrown off the canopy's edge as it opens. */
export const VERTEX_SPRAY = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aAt;
uniform float uSince, uPixel;
out float vFade;
${POSE}
void main() {
  float age = uSince - 0.05 - aAt.y * 0.07, angle = aAt.x * 6.2832, push = mix(0.7, 3.4, aAt.z * aAt.z);
  vec3 out_ = vec3(cos(angle), 0.0, sin(angle));
  vec3 start = out_ * 0.72 + vec3(0.0, -0.4, 0.0);
  vec3 p = turned(start + (out_ + vec3(0.0, 0.55 * aAt.y, 0.0)) * push * max(age, 0.0));
  p.y -= 2.4 * age * age;
  vFade = age > 0.0 ? smoothstep(0.75, 0.1, age) : 0.0;
  gl_Position = placed(p);
  gl_PointSize = uPixel * mix(0.004, 0.017, fract(aAt.y * 7.0 + aAt.z)) * (vFade > 0.0 ? 1.0 : 0.0);
}`;

export const FRAGMENT_SPRAY = /* glsl */ `#version 300 es
precision highp float;
in float vFade;
out vec4 colour;
void main() {
  float ball = smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5));
  colour = vec4(0.72, 0.86, 1.0, ball * vFade * 0.85);
}`;

/** The window: mist, beads, drops that run down and leave a clear track, and at the end the hole. */
export const FRAGMENT_GLASS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vAt;
uniform sampler2D uScene;
uniform float uTime, uAspect, uSpin, uWiped, uHole, uDim, uMist;
out vec4 colour;
${HASH}
/** How a drop bends the view (xy), and how much of this point it covers (z). */
vec3 drop(vec2 from, float radius) {
  float far = length(from) / max(radius, 1e-4);
  return far < 1.0 ? vec3(-from / radius * (0.35 + 0.65 * far * far), smoothstep(1.0, 0.82, far)) : vec3(0.0);
}

/** Beads that sit still, grow and dry. */
vec3 beads(vec2 p, float cells, float seed) {
  p = mat2(0.86, 0.51, -0.51, 0.86) * p * cells; // tilted, so the grid doesn't show
  vec2 cell = floor(p), rnd = hash2(cell + seed);
  float life = fract(uTime * 0.13 + hash(cell + seed + 5.0));
  float radius = mix(0.07, 0.34, rnd.x * rnd.y) * smoothstep(0.0, 0.12, life) * smoothstep(1.0, 0.7, life) * step(0.28, rnd.x);
  return drop(fract(p) - 0.5 - (rnd - 0.5) * (0.96 - 2.0 * radius), radius);
}

/** One drop to a cell, running down in fits and starts. Returns its track's clearness in w. */
vec4 runners(vec2 p, float seed) {
  p *= vec2(4.6, 1.15);
  float column = floor(p.x);
  p.y += uTime * mix(0.16, 0.42, hash(column + seed)) + hash(column + seed + 2.0) * 9.0;
  vec2 cell = floor(p), rnd = hash2(cell + seed);
  vec2 q = fract(p) - 0.5;
  float go = fract(uTime * 0.38 + rnd.y);
  float y = 0.34 - 0.72 * smoothstep(0.15, 0.95, go) - 0.03 * sin(go * 19.0);
  float x = (rnd.x - 0.5) * 0.55 + 0.05 * sin(q.y * 9.0 + rnd.y * 6.3);
  float here = step(0.4, hash(cell + seed + 8.0));
  vec2 stretch = vec2(1.0 / 4.6, 1.0 / 1.15);
  vec3 head = drop((q - vec2(x, y)) * stretch * vec2(1.0, 0.82), 0.036 * here);
  float track = smoothstep(0.034, 0.012, abs(q.x - x) * stretch.x) * smoothstep(y, y + 0.03, q.y) * smoothstep(0.42, 0.1, q.y) * here;
  vec2 crumb = vec2(q.x - x, fract(q.y * 7.0) / 7.0 - 1.0 / 14.0) * stretch;
  vec3 left = drop(crumb, 0.013 * track * step(0.45, hash(floor(q.y * 7.0) + cell.x + seed)));
  return vec4(head.xy + left.xy, max(head.z, left.z), track);
}

void main() {
  float far = length(vAt), angle = atan(vAt.y, vAt.x);
  // The canopy's outline: eight ribs, with the cloth curving in between them.
  float u = fract((angle + uSpin) / 0.7853981634);
  float outline = 1.0 - 0.52 * u * (1.0 - u);

  float wet = smoothstep(uWiped - 0.12, uWiped + 0.05, far);
  vec3 water = beads(vAt, 9.0, 0.0) + beads(vAt + 3.7, 17.0, 31.0) * vec3(1.0, 1.0, 0.9);
  vec4 run = runners(vAt, 0.0) + runners(vAt * 1.35 + 5.0, 60.0);
  water += run.xyz;
  water *= wet;
  water.z = min(water.z, 1.0);
  // The wave of water that the opening umbrella pushes out.
  float wave = uWiped > 0.0 ? exp(-pow((far - uWiped) / 0.07, 2.0)) : 0.0;

  vec2 bend = water.xy * 0.24 - normalize(vAt + 1e-5) * wave * 0.10;
  float mist = uMist * wet * (1.0 - water.z) * (1.0 - min(1.0, run.w));
  vec2 at = (vAt + bend) / vec2(uAspect, 1.0) * 0.5 + 0.5;
  vec3 seen = textureLod(uScene, at, mist).rgb;
  seen += vec3(0.020, 0.028, 0.034) * wet * (1.0 - water.z);
  // Light catches the upper left of each drop, and the lower edge is dark.
  float edge = dot(water.xy, normalize(vec2(0.6, -0.8)));
  seen += vec3(0.70, 0.82, 0.92) * water.z * (smoothstep(0.45, 0.95, edge) * 0.42 - smoothstep(0.35, 1.0, -edge) * 0.16);
  seen += vec3(0.5, 0.7, 0.9) * wave * 0.20;
  seen *= 1.0 - 0.22 * smoothstep(0.7, 2.1, far) * wet;

  float gap = far - uHole * outline;
  float cloth = uHole > 0.0 ? smoothstep(-0.003, 0.003, gap) : 1.0;
  if (uHole > 0.0) seen = mix(seen * mix(0.45, 1.0, smoothstep(0.0, 0.22, gap)), vec3(0.90, 0.95, 1.0), smoothstep(0.014, 0.008, gap));
  colour = vec4(seen * uDim * cloth, cloth);
}`;
