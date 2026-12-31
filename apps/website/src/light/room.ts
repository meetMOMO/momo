// The room everything stands in: a desk that bends up into a wall, and sun falling through a window on the left. The
// floor, the wall and the light are worked out for every pixel with the same camera that the 3D cat is seen with, so the
// cat really sits in it. `room` is also used by the cat's own canvas, to lay its shadow on the same floor and wall.
export type Rgb = readonly [number, number, number];
export type Light = {
  // The way the light travels. x to the right, y up, z towards the viewer.
  sun: Rgb;
  // The window in the left wall: where it begins and ends in depth, its lower and upper edge.
  window: readonly [near: number, far: number, low: number, high: number];
  columns: number;
  rows: number;
  // How far the left wall is away.
  away: number;
  // Leaves in front of the window.
  twig?: boolean;
  late?: boolean;
};
// Where the camera is. `x` and `y`: the middle of the cat's place, `side`: how large that place is, in CSS pixels.
export type View = { x: number; y: number; side: number };
export const eye = { fov: 26, y: 2.5, at: 1.62, far: 10.1 };
const pitch = Math.atan((eye.y - eye.at) / eye.far);
export const focal = (side: number) => side / 2 / Math.tan((eye.fov * Math.PI) / 360);

export const lights = {
  // Early: the sun is low, the shadow stands on the wall.
  morning: { sun: [0.74, -0.27, -0.8], window: [-0.4, 6.35, 0.75, 5.9], columns: 3, rows: 2, away: 4.2, twig: true },
  products: { sun: [0.62, -0.36, -0.8], window: [-1.3, 9.4, 1.2, 6.5], columns: 4, rows: 2, away: 5.4 },
  // Only one of them fits into the sun.
  wardrobe: { sun: [0.55, -0.3, -0.85], window: [1.75, 9.4, 1.2, 6.5], columns: 2, rows: 2, away: 4.2 },
  friends: { sun: [0.6, -0.4, -0.8], window: [1.0, 7.9, 1.2, 7.0], columns: 2, rows: 2, away: 4.2 },
  // Late: low again, and deeper in colour.
  scenes: { sun: [0.7, -0.3, -0.75], window: [0.3, 6.5, 0.3, 5.2], columns: 3, rows: 2, away: 5.0, late: true },
  open: { sun: [0.62, -0.42, -0.72], window: [-1.9, 5.6, 0.2, 6.3], columns: 3, rows: 2, away: 4.6 },
  // Next to the form for custom orders.
  custom: { sun: [0.66, -0.34, -0.78], window: [-0.2, 6.2, 0.7, 6.4], columns: 2, rows: 2, away: 4.2 }
} satisfies Record<string, Light>;

const hex = (colour: string): Rgb => [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16) / 255) as unknown as Rgb;
export const colours = {
  wall: hex('#f5f0e7'),
  desk: hex('#f7f2e9'),
  sun: hex('#ffe397'),
  bright: hex('#fff1c4'),
  lateSun: hex('#ffd588'),
  lateBright: hex('#ffe8b2')
};

const vec = (values: Rgb) => `vec3(${values.map(value => value.toFixed(4)).join(', ')})`;
export const room = `
  uniform vec3 view;   // middle of the cat's place and focal length, in CSS pixels
  uniform vec2 size;   // of the room
  uniform vec3 beam;
  uniform vec4 frame;
  uniform vec3 grid;   // columns, rows, distance of the window

  const float depth = 2.15;
  const float bend = 1.0;
  const float tilt = ${pitch.toFixed(6)};
  const vec3 from = vec3(0.0, ${eye.y.toFixed(2)}, ${eye.far.toFixed(2)});

  // The point of the desk or the wall behind this pixel, and how much it faces up.
  vec4 surface(vec2 px) {
    float x = px.x - view.x, y = view.y - px.y, c = cos(tilt), s = sin(tilt);
    vec3 ray = vec3(x, y * c - view.z * s, -y * s - view.z * c) / view.z;
    if (ray.y < 0.0) {
      vec3 p = from - ray * from.y / ray.y;
      if (p.z > bend - depth) return vec4(p, 1.0);
    }
    vec3 q = from + ray * (-depth - from.z) / ray.z;
    if (q.y > bend) return vec4(q, 0.0);
    vec2 o = vec2(from.y - bend, from.z + depth - bend), r = ray.yz;
    float a = dot(r, r), b = dot(o, r), k = dot(o, o) - bend * bend;
    vec3 p = from + ray * (-b + sqrt(max(0.0, b * b - a * k))) / a;
    return vec4(p, clamp((bend - p.y) / bend, 0.0, 1.0));
  }
  float between(float v, float a, float b, float soft) {
    return smoothstep(a - soft, a + soft, v) * (1.0 - smoothstep(b - soft, b + soft, v));
  }
  // Where on the plane of the window the light came through. The third part: how far that is.
  vec3 through(vec3 p) {
    float t = (p.x + grid.z) / beam.x;
    return vec3((p - beam * t).zy, t);
  }
  float panes(vec3 q, float soft) {
    if (q.z < 0.0) return 0.0;
    vec2 cell = vec2(frame.y - frame.x, frame.w - frame.z) / grid.xy;
    float bar = 0.075, across = 0.0, up = 0.0;
    for (float i = 0.0; i < 4.0; i++) {
      if (i < grid.x) across += between(q.x, frame.x + cell.x * i + bar, frame.x + cell.x * (i + 1.0) - bar, soft);
      if (i < grid.y) up += between(q.y, frame.z + cell.y * i + bar, frame.z + cell.y * (i + 1.0) - bar, soft);
    }
    return across * up;
  }
  // The room without the sun: only what the wall and the desk throw back.
  vec3 shade(vec2 px, vec4 p) {
    vec3 q = through(p.xyz);
    float glow = between(q.x, frame.x, frame.y, 2.6) * between(q.y, frame.z, frame.w, 2.6);
    vec3 c = mix(${vec(colours.wall)}, ${vec(colours.desk)}, smoothstep(0.0, 1.0, p.w));
    // Where the desk meets the wall it is a little darker, and so are the far corners.
    c *= 1.0 - 0.035 * sin(3.14159 * clamp(p.w, 0.0, 1.0)) - 0.02 * (1.0 - p.w) * smoothstep(1.0, 6.0, p.y);
    c = mix(c, c * vec3(1.035, 1.012, 0.93), glow * 0.75);
    return c;
  }
`;

const vertex = 'attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }';
const fragment = `precision highp float;
  uniform float ratio; uniform float strength; uniform vec2 kind; uniform vec2 sway; uniform sampler2D leaves;
  ${room}
  float noise(vec2 v) { return fract(52.9829189 * fract(dot(v, vec2(0.06711056, 0.00583715)))); }
  void main() {
    vec2 px = vec2(gl_FragCoord.x, size.y * ratio - gl_FragCoord.y) / ratio;
    vec4 p = surface(px);
    vec3 q = through(p.xyz), c = shade(px, p);
    // The further the light has travelled, the softer its edge.
    float sun = panes(q, 0.02 + 0.0085 * q.z);
    vec2 at = vec2((q.x - frame.x) / (frame.y - frame.x), (q.y - frame.z) / (frame.w - frame.z));
    float leaf = texture2D(leaves, at + sway * (0.4 + at.y)).r;
    sun *= 1.0 - 0.6 * leaf * kind.x;
    vec3 lit = mix(mix(${vec(colours.sun)}, ${vec(colours.lateSun)}, kind.y), mix(${vec(colours.bright)}, ${vec(colours.lateBright)}, kind.y), clamp(0.62 - 0.085 * (q.z - 5.0) + 0.25 * p.w, 0.0, 1.0));
    c = mix(c, lit, sun * strength);
    // Above and below, the room goes on as the plain page.
    c = mix(${vec(colours.wall)}, c, smoothstep(0.0, 170.0, size.y - px.y) * smoothstep(0.0, kind.x > 0.5 ? 1.0 : 170.0, px.y));
    gl_FragColor = vec4(c + (noise(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
  }`;

// A twig in front of the window. Only its soft shadow is seen.
export function twig() {
  const side = 512;
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side });
  const paint = canvas.getContext('2d')!;
  paint.fillRect(0, 0, side, side);
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  // Drawn beside the picture, so that only its blurred shadow falls into it. Safari has no filters here.
  const aside = 2000;
  paint.fillStyle = paint.strokeStyle = '#fff';
  paint.shadowOffsetX = aside;
  paint.shadowColor = '#fff';
  paint.lineCap = 'round';
  const leaf = (x: number, y: number, angle: number, length: number) => {
    paint.save();
    paint.translate(x, y);
    paint.rotate(angle);
    paint.beginPath();
    paint.moveTo(0, 0);
    paint.bezierCurveTo(length * 0.25, -length * 0.26, length * 0.7, -length * 0.2, length, 0);
    paint.bezierCurveTo(length * 0.7, length * 0.2, length * 0.25, length * 0.26, 0, 0);
    paint.fill();
    paint.restore();
  };
  const branch = (x: number, y: number, angle: number, bend: number, steps: number, size: number, blur: number) => {
    paint.shadowBlur = blur * 2;
    x -= aside;
    for (let i = 0; i < steps; i++) {
      const small = 1 - (0.5 * i) / steps;
      const next = [x + Math.cos(angle) * size * 0.36, y + Math.sin(angle) * size * 0.36] as const;
      paint.lineWidth = 5.5 * small;
      paint.beginPath();
      paint.moveTo(x, y);
      paint.lineTo(...next);
      paint.stroke();
      [x, y] = next;
      angle += bend + random() * 0.05;
      for (const turn of [-0.8, 0.72])
        leaf(x, y, angle + turn + random() * 0.2, size * small * (0.95 + random() * 0.12));
    }
    leaf(x, y, angle, size * 0.55);
  };
  branch(20, 520, -1.35, 0.075, 9, 92, 4);
  branch(-20, 330, -0.7, 0.03, 5, 80, 5.5);
  return canvas;
}

export class Room {
  private readonly gl: WebGLRenderingContext;
  private readonly at: (name: string) => WebGLUniformLocation | null;
  private ratio = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    light: Light,
    strength = 1
  ) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('No WebGL');
    this.gl = gl;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment]
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    this.at = name => gl.getUniformLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(gl.getAttribLocation(program, 'at'));
    gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, twig());
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.uniform3fv(this.at('beam'), normal(light.sun));
    gl.uniform4fv(this.at('frame'), light.window);
    gl.uniform3f(this.at('grid'), light.columns, light.rows, light.away);
    gl.uniform2f(this.at('kind'), light.twig ? 1 : 0, light.late ? 1 : 0);
    gl.uniform1f(this.at('strength'), strength);
  }
  size(width: number, height: number, view: View) {
    const { gl, canvas } = this;
    this.ratio = Math.min(1.5, devicePixelRatio);
    canvas.width = Math.round(width * this.ratio);
    canvas.height = Math.round(height * this.ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(this.at('ratio'), this.ratio);
    gl.uniform2f(this.at('size'), width, height);
    gl.uniform3f(this.at('view'), view.x, view.y, focal(view.side));
  }
  draw(seconds: number, strength?: number) {
    const { gl } = this;
    gl.uniform2f(
      this.at('sway'),
      0.006 * Math.sin(seconds * 0.7) + 0.003 * Math.sin(seconds * 1.9),
      0.004 * Math.sin(seconds * 0.9 + 1)
    );
    if (strength !== undefined) gl.uniform1f(this.at('strength'), strength);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
export function normal([x, y, z]: Rgb): Rgb {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}
