// The opening: rain on a window, and an umbrella behind it that opens into the page.
//
// Every frame is drawn in two passes. The first draws the street and the umbrella into a texture.
// The second is the wet window: it bends that texture through each drop, and cuts the hole at the end.
// Everything depends only on the time, so the same moment always looks the same.
import { FRAGMENT_GLASS, FRAGMENT_SPRAY, FRAGMENT_STREET, FRAGMENT_UMBRELLA, VERTEX_FULL, VERTEX_SPRAY, VERTEX_UMBRELLA } from "./umbrella.glsl.ts";

/** When things happen, in seconds. */
const POP = 1.35; // the umbrella springs open
const TURN = 1.95; // it swings round to face the window, and comes closer
const COVER = 2.75; // it covers the whole window, so the page can be put in place behind it
const PART = 2.85; // a hole opens in the middle
const END = 3.7;

const RIBS = 8;
const DROPLETS = 420;
/** The canopy's narrowest radius once it's open: halfway between two ribs. */
const HEM = 0.66;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const during = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** How open the umbrella is: it overshoots a little and settles, as a real one does. */
const openness = (t: number) => (t < POP ? 0 : 1 - Math.exp(-7.5 * (t - POP)) * Math.cos(13 * (t - POP)));

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const made = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(made) ?? "program");
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    use: () => gl.useProgram(made),
    set(name: string, ...value: number[]) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(made, name));
      const place = places.get(name)!;
      if (value.length === 1) gl.uniform1f(place, value[0]);
      else if (value.length === 2) gl.uniform2f(place, value[0], value[1]);
      else gl.uniform3f(place, value[0], value[1], value[2]);
    },
  };
}

/** A grid of triangles, `across` by `down`, from a function that places each corner. */
function sheet(across: number, down: number, corner: (i: number, j: number) => number[]) {
  const out: number[] = [];
  for (let i = 0; i < across; i++)
    for (let j = 0; j < down; j++)
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) out.push(...corner(i + a, j + b));
  return out;
}

/** The canopy's corners are (which rib, how far to the next one, how far from the tip). The shader bends them. */
const canopy = () => Array.from({ length: RIBS }, (_, rib) => sheet(12, 22, (i, j) => [rib, i / 12, j / 22])).flat();

/** The spike, the shaft and the hooked handle: a tube along a path of (x, y, radius). */
function stick() {
  const path = [[0, 0.17, 0.001], [0, 0.15, 0.011], [0, 0, 0.018], [0, -1.12, 0.018], [0, -1.13, 0.034], [0, -1.36, 0.034]];
  for (let k = 1; k <= 14; k++) {
    const turn = (k / 14) * Math.PI * 1.06;
    path.push([0.13 - 0.13 * Math.cos(turn), -1.36 - 0.13 * Math.sin(turn), 0.034]);
  }
  const [endX, endY] = path[path.length - 1];
  path.push([endX, endY, 0.001]);
  return sheet(path.length - 1, 14, (i, j) => {
    const [x, y, radius] = path[i];
    const [before, after] = [path[Math.max(0, i - 1)], path[Math.min(path.length - 1, i + 1)]];
    const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
    const side = [(after[1] - before[1]) / length, -(after[0] - before[0]) / length];
    const around = (j / 14) * Math.PI * 2;
    return [x + side[0] * Math.cos(around) * radius, y + side[1] * Math.cos(around) * radius, Math.sin(around) * radius];
  });
}

export interface Opening {
  /** Jump to the end: the umbrella covers the window at once, and parts. */
  skip: () => void;
  stop: () => void;
}

/**
 * Plays the opening on a canvas. `onCover` runs once the umbrella hides everything, and `onDone` when
 * it has gone. Returns null, having drawn nothing, if the browser can't draw it.
 */
export function playOpening(canvas: HTMLCanvasElement, onCover: () => void, onDone: () => void): Opening | null {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;

  const street = program(gl, VERTEX_FULL, FRAGMENT_STREET);
  const umbrella = program(gl, VERTEX_UMBRELLA, FRAGMENT_UMBRELLA);
  const spray = program(gl, VERTEX_SPRAY, FRAGMENT_SPRAY);
  const glass = program(gl, VERTEX_FULL, FRAGMENT_GLASS);

  /** Hands numbers to the graphics card, three to a corner. Returns how to draw them. */
  const load = (numbers: number[], shape: number) => {
    const list = gl.createVertexArray();
    gl.bindVertexArray(list);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(numbers), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    return () => {
      gl.bindVertexArray(list);
      gl.drawArrays(shape, 0, numbers.length / 3);
    };
  };
  const drawFull = load([-1, -1, 0, 3, -1, 0, -1, 3, 0], gl.TRIANGLES);
  const drawCanopy = load(canopy(), gl.TRIANGLES);
  const drawStick = load(stick(), gl.TRIANGLES);
  const drawSpray = load(Array.from({ length: DROPLETS * 3 }, (_, i) => (Math.sin(i * 127.1) * 43758.5453) % 1).map(Math.abs), gl.POINTS);

  // The first pass is drawn smooth (several samples per pixel), then copied into a texture with smaller
  // versions of itself. The misted glass reads those, which is a cheap blur.
  const texture = gl.createTexture();
  const [smooth, flat] = [gl.createFramebuffer(), gl.createFramebuffer()];
  const [colour, depth] = [gl.createRenderbuffer(), gl.createRenderbuffer()];
  let [width, height] = [0, 0];
  const measure = () => {
    const scale = Math.min(1.5, devicePixelRatio);
    const size = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)];
    if (size[0] === width && size[1] === height) return;
    [width, height] = [canvas.width, canvas.height] = size;
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    gl.bindFramebuffer(gl.FRAMEBUFFER, smooth);
    for (const [buffer, format, slot] of [[colour, gl.RGBA8, gl.COLOR_ATTACHMENT0], [depth, gl.DEPTH_COMPONENT16, gl.DEPTH_ATTACHMENT]] as const) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, buffer);
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, flat);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  };

  const draw = (t: number) => {
    measure();
    const aspect = width / height;
    const corner = Math.hypot(aspect, 1);
    const turn = easeInOut(during(t, TURN, COVER));
    const near = during(t, TURN + 0.1, COVER) ** 2.6;
    const open = openness(t);
    const spin = 0.35 + t * 0.22 + turn * 0.5;
    /** Half the window's height is 1. This is how big a length of 1 on the umbrella looks. */
    const size = mix(Math.min(0.82, aspect * 0.92), (corner * 1.2) / HEM, near);
    const pose = (shader: typeof umbrella) => {
      shader.set("uAspect", aspect);
      shader.set("uOpen", open);
      shader.set("uSpin", spin);
      shader.set("uSize", size);
      // It rises into view, and leans until the canopy faces the window.
      shader.set("uLean", mix(0.2, Math.PI / 2, turn), mix(-0.2, 0, turn));
      shader.set("uPlace", 0, mix(0.62, 0, turn) - (1 - easeOut(during(t, 0, 0.95))) * 1.6);
    };

    gl.bindFramebuffer(gl.FRAMEBUFFER, smooth);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    street.use();
    street.set("uTime", t);
    street.set("uAspect", aspect);
    drawFull();

    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    umbrella.use();
    pose(umbrella);
    umbrella.set("uCanopy", 0);
    drawStick();
    umbrella.set("uCanopy", 1);
    drawCanopy();

    if (t > POP) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      spray.use();
      pose(spray);
      spray.set("uSince", t - POP);
      spray.set("uPixel", height);
      drawSpray();
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smooth);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    glass.use();
    glass.set("uTime", t);
    glass.set("uAspect", aspect);
    glass.set("uSpin", spin);
    // The pop throws the water off the window, from the middle outwards.
    glass.set("uWiped", t < POP ? -1 : (t - POP - 0.05) * 3.4);
    glass.set("uHole", during(t, PART, END) ** 1.7 * corner * 1.35);
    glass.set("uDim", easeOut(during(t, 0, 0.5)));
    // Each step of blur doubles it, so this keeps the mist equally thick on a phone and a big screen.
    glass.set("uMist", Math.log2(Math.min(width, height) / 84));
    drawFull();
  };

  let time = 0;
  let before = performance.now();
  let covered = false;
  let frame = 0;
  const tick = () => {
    const now = performance.now();
    // A slow frame holds the picture still instead of jumping ahead.
    time += Math.min(0.034, Math.max(0, (now - before) / 1000));
    before = now;
    draw(Math.min(time, END));
    if (!covered && time >= COVER) {
      covered = true;
      onCover();
    }
    if (time >= END) onDone();
    else frame = requestAnimationFrame(tick);
  };
  tick();
  return {
    skip: () => (time = Math.max(time, COVER)),
    stop: () => cancelAnimationFrame(frame),
  };
}
