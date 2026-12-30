import {
  DepthTexture,
  DoubleSide,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshNormalMaterial,
  Matrix4,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget
} from 'three';
import type { Cat } from '../../../web/src/pet/cat';
import { eye, focal, normal, room, type Light, type View } from '../light/room';

// The cat in a photo studio. The pet on the chat page is drawn flat, because it is small and on the screen all day. Here
// it is the first thing people see, so paws and chin darken what they touch and it leaves a shadow on the ground. Both
// follow the pose. The background stays transparent.

// The room the cat sits in: its size, where this canvas begins in it, where the cat's place is, and the light there.
export type Spot = { room: { width: number; height: number }; left: number; top: number; view: View; light: Light };
// What the light sees of the cat, in units of the model.
const span = 5.4;

// How open each point is, from the depth and the normals of the picture (scalable ambient obscurance), then smoothed
// without going across an edge.
const screenVertex = 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const viewPoint = `uniform sampler2D depths; uniform mat4 unproject;
  vec3 point(vec2 uv) { vec4 p = unproject * vec4(vec3(uv, texture2D(depths, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }`;
const occlusionFragment = `varying vec2 at; uniform sampler2D normals; uniform vec2 pixel; uniform float spread; ${viewPoint}
  void main() {
    if (texture2D(depths, at).r >= 1.0) { gl_FragColor = vec4(1.0); return; }
    vec3 p = point(at), n = normalize(texture2D(normals, at).xyz * 2.0 - 1.0);
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853, sum = 0.0;
    float size = spread / -p.z;
    for (float i = 0.0; i < 20.0; i++) {
      float part = (i + 0.5) / 20.0, angle = i * 2.3999632 + turn;
      vec2 uv = at + vec2(cos(angle) * pixel.x / pixel.y, sin(angle)) * part * size;
      vec3 v = point(uv) - p; float d = dot(v, v);
      sum += max(0.0, dot(v, n) - 0.012) / (d + 0.02) * pow(max(0.0, 1.0 - d / 0.36), 2.0);
    }
    gl_FragColor = vec4(vec3(max(0.0, 1.0 - sum * 0.034)), 1.0);
  }`;
const smoothFragment = `varying vec2 at; uniform sampler2D map; uniform vec2 by; ${viewPoint}
  void main() {
    float z = point(at).z, sum = 0.0, all = 0.0;
    for (float i = -5.0; i <= 5.0; i++) {
      vec2 uv = at + by * i; float w = exp(-0.5 * i * i / 7.0) * max(0.0, 1.0 - abs(point(uv).z - z) / 0.09) + 1e-4;
      sum += texture2D(map, uv).r * w; all += w;
    }
    gl_FragColor = vec4(vec3(sum / all), 1.0);
  }`;

const reach = 7;
const shadowSize = 384;
const blurShader = {
  vertexShader: screenVertex,
  fragmentShader: `uniform sampler2D map; uniform vec2 by; varying vec2 at;
    void main() {
      vec4 sum = vec4(0.0); float all = 0.0;
      for (float i = -10.0; i <= 10.0; i++) { float w = exp(-0.5 * i * i / 20.0); sum += texture2D(map, at + by * i) * w; all += w; }
      gl_FragColor = sum / all;
    }`
};

export class CatStage {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly shapes: WebGLRenderTarget;
  private readonly open: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly normals = new MeshNormalMaterial();
  private readonly unproject = { value: new Matrix4() };
  private readonly occlude: ShaderMaterial;
  private readonly smooth: ShaderMaterial;
  private readonly occluded = { value: null as unknown };
  private readonly pixels = { value: new Vector2(1, 1) };
  // The shadow: the cat seen from below, dark where it is close to the ground, then blurred twice.
  private readonly below = new OrthographicCamera(-reach / 2, reach / 2, reach / 2, -reach / 2, 0, 2.4);
  private readonly near: WebGLRenderTarget;
  private readonly soft: WebGLRenderTarget;
  private readonly depth = new MeshDepthMaterial();
  private readonly blur = new ShaderMaterial({
    ...blurShader,
    uniforms: { map: { value: null }, by: { value: new Vector2() } },
    depthTest: false,
    depthWrite: false
  });
  // The shadow the sun throws: the cat as the sun sees it, once with a crisp edge and once softer, for the far wall.
  private readonly sun = new OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0, 20);
  private readonly crisp = new WebGLRenderTarget(shadowSize, shadowSize);
  private readonly vague = new WebGLRenderTarget(shadowSize, shadowSize);
  private readonly solid = new MeshBasicMaterial({ color: 0xffffff });
  private readonly sunny = { value: 0 };
  private readonly toSun = { value: new Vector3(0, 0, 1) };
  private readonly beam = new Vector3(0, 0, -1);
  private readonly cast = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: `${room}
        uniform sampler2D crisp; uniform sampler2D vague; uniform mat4 seen; uniform vec4 part;
        void main() {
          vec2 px = vec2(gl_FragCoord.x, part.w - gl_FragCoord.y) / part.z + part.xy;
          vec4 p = surface(px);
          vec2 uv = (seen * vec4(p.xyz, 1.0)).xy * 0.5 + 0.5;
          float dark = mix(texture2D(crisp, uv).a, texture2D(vague, uv).a, smoothstep(-0.2, 1.7, -p.z));
          // A little darker than the room, so that it reads. Where there is no sun, there is no shadow either.
          vec3 q = through(p.xyz);
          float sun = panes(q, 0.05 + 0.0085 * q.z);
          gl_FragColor = vec4(shade(px, p) * (1.0 - 0.045 * sun), dark * 0.95 * smoothstep(0.0, 170.0, size.y - px.y));
        }`,
      uniforms: {
        view: { value: new Vector3() },
        size: { value: new Vector2() },
        beam: { value: new Vector3() },
        frame: { value: new Vector4() },
        grid: { value: new Vector3() },
        crisp: { value: this.crisp.texture },
        vague: { value: this.vague.texture },
        seen: { value: new Matrix4() },
        // Where the canvas begins in the room, its pixel ratio and its height in pixels.
        part: { value: new Vector4() }
      },
      // Behind everything, and only where the cat is not.
      transparent: true,
      depthWrite: false
    })
  );
  private readonly sheet = new Mesh(new PlaneGeometry(2, 2), this.blur);
  private readonly ground: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly cat: Cat,
    // Of the shadow on the ground.
    { ink, strength }: { ink: number; strength: number }
  ) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setClearColor(0, 0);
    // The same eye that sees the room.
    this.camera = new PerspectiveCamera(eye.fov, 1, 0.5, 40);
    this.camera.position.set(0, eye.y, eye.far);
    this.camera.lookAt(0, eye.at, 0);
    this.scene.add(cat.scene);
    const depths = { value: null as unknown };
    const full = { depthTest: false, depthWrite: false, vertexShader: screenVertex };
    this.occlude = new ShaderMaterial({
      ...full,
      fragmentShader: occlusionFragment,
      uniforms: {
        depths,
        unproject: this.unproject,
        normals: { value: null },
        pixel: { value: new Vector2() },
        spread: { value: 1 }
      }
    });
    this.smooth = new ShaderMaterial({
      ...full,
      fragmentShader: smoothFragment,
      uniforms: { depths, unproject: this.unproject, map: { value: null }, by: { value: new Vector2() } }
    });
    this.shapes = new WebGLRenderTarget(1, 1, { depthTexture: new DepthTexture(1, 1) });
    this.open = [new WebGLRenderTarget(1, 1), new WebGLRenderTarget(1, 1)];
    this.occluded.value = this.open[0].texture;
    depths.value = this.shapes.depthTexture;
    this.occlude.uniforms.normals!.value = this.shapes.texture;
    cat.scene.traverse(part => (part as Mesh).isMesh && this.darken((part as Mesh).material as Material));
    this.near = new WebGLRenderTarget(shadowSize, shadowSize);
    this.soft = new WebGLRenderTarget(shadowSize, shadowSize);
    this.below.position.y = -0.02;
    this.below.rotation.x = Math.PI / 2;
    this.depth.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        /gl_FragColor = vec4\( vec3\( 1\.0 - fragCoordZ \), opacity \);/,
        'gl_FragColor = vec4(vec3(0.0), pow(1.0 - fragCoordZ, 2.6));'
      );
    };
    this.ground = new Mesh(
      new PlaneGeometry(reach, reach),
      new MeshBasicMaterial({
        color: ink,
        map: this.near.texture,
        opacity: strength,
        transparent: true,
        depthWrite: false
      })
    );
    // Only how dark it is comes from the picture.
    this.ground.material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        'diffuseColor.a *= texture2D(map, vMapUv).a;'
      );
    };
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.scale.y = -1;
    this.ground.material.side = DoubleSide;
    this.ground.renderOrder = -1;
    this.scene.add(this.ground);
    this.cast.renderOrder = -2;
    this.cast.frustumCulled = false;
    this.cast.visible = false;
    this.scene.add(this.cast);
  }

  // Where the cat sits in a room, or nothing: then it stands on its own.
  private spot?: Spot;
  place(spot?: Spot) {
    this.spot = spot;
    this.sunny.value = spot ? 1 : 0;
    if (!spot) return this.camera.clearViewOffset();
    const { view, light } = spot;
    const { uniforms } = this.cast.material;
    uniforms.view!.value.set(view.x, view.y, focal(view.side));
    uniforms.size!.value.set(spot.room.width, spot.room.height);
    this.beam.set(...normal(light.sun));
    uniforms.beam!.value.copy(this.beam);
    uniforms.frame!.value.set(...light.window);
    uniforms.grid!.value.set(light.columns, light.rows, light.away);
    const middle = new Vector3(0, 1.5, 0);
    this.sun.position.copy(middle).addScaledVector(this.beam, -10);
    this.sun.lookAt(middle);
    this.sun.updateMatrixWorld();
    uniforms.seen!.value.multiplyMatrices(this.sun.projectionMatrix, this.sun.matrixWorldInverse);
  }

  private darken(material: Material) {
    const { onBeforeCompile, customProgramCacheKey } = material;
    const key = customProgramCacheKey.call(material);
    material.onBeforeCompile = (shader, renderer) => {
      onBeforeCompile.call(material, shader, renderer);
      shader.uniforms.occluded = this.occluded as never;
      shader.uniforms.pixels = this.pixels;
      shader.uniforms.sunny = this.sunny;
      shader.uniforms.toSun = this.toSun;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform sampler2D occluded;\nuniform vec2 pixels;\nuniform float sunny;\nuniform vec3 toSun;'
        )
        // The same colour of the shade as in the cat's own studio: a little warm.
        .replace(
          '#include <opaque_fragment>',
          `float open = max(texture2D(occluded, gl_FragCoord.xy / pixels).r, 0.05);
          outgoingLight *= exp(vec3(0.733, 0.888, 0.935) * 0.5 * tanh(log(open) / 0.5));
          outgoingLight *= mix(vec3(1.0), mix(vec3(0.90, 0.885, 0.895), vec3(1.085, 1.05, 0.965),
            smoothstep(-0.35, 0.75, dot(normal, toSun))), sunny);
          #include <opaque_fragment>`
        );
    };
    material.customProgramCacheKey = () => `${key}-stage`;
    material.needsUpdate = true;
  }

  // In CSS pixels.
  size(width: number, height = width, ratio = Math.min(2, window.devicePixelRatio)) {
    // A wide picture with a shadow in it does not need every pixel of the finest displays.
    ratio = Math.min(ratio, Math.max(1, Math.sqrt(2.6e6 / (width * height))));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    const { spot } = this;
    if (spot) {
      const { side, x, y } = spot.view;
      this.camera.aspect = 1;
      this.camera.setViewOffset(side, side, spot.left - (x - side / 2), spot.top - (y - side / 2), width, height);
      this.reach = side / height;
    } else {
      this.camera.aspect = width / height;
      this.reach = 1;
    }
    this.camera.updateProjectionMatrix();
    this.renderer.getDrawingBufferSize(this.pixels.value);
    const { x, y } = this.pixels.value;
    if (spot) this.cast.material.uniforms.part!.value.set(spot.left, spot.top, ratio, y);
    for (const target of [this.shapes, ...this.open]) target.setSize(x, y);
    this.occlude.uniforms.pixel!.value.set(1 / x, 1 / y);
  }
  // How much of the height of the picture the cat's place takes up.
  private reach = 1;

  draw() {
    const { renderer, scene, ground, cast } = this;
    ground.visible = cast.visible = false;
    if (this.spot) {
      this.toSun.value.copy(this.beam).negate().transformDirection(this.camera.matrixWorldInverse);
      scene.overrideMaterial = this.solid;
      renderer.setRenderTarget(this.crisp);
      renderer.clear();
      renderer.render(scene, this.sun);
      scene.overrideMaterial = null;
      const blur = (from: WebGLRenderTarget, to: WebGLRenderTarget, step: number) => {
        this.pass(from, this.soft, step / shadowSize, 0);
        this.pass(this.soft, to, 0, step / shadowSize);
      };
      blur(this.crisp, this.crisp, 0.55);
      blur(this.crisp, this.vague, 1.5);
    }
    scene.overrideMaterial = this.depth;
    renderer.setRenderTarget(this.near);
    renderer.clear();
    renderer.render(scene, this.below);
    scene.overrideMaterial = null;
    for (const step of [2.2, 1]) {
      this.pass(this.near, this.soft, step / shadowSize, 0);
      this.pass(this.soft, this.near, 0, step / shadowSize);
    }
    const { x, y } = this.pixels.value;
    scene.overrideMaterial = this.normals;
    renderer.setRenderTarget(this.shapes);
    renderer.clear();
    renderer.render(scene, this.camera);
    scene.overrideMaterial = null;
    this.unproject.value.copy(this.camera.projectionMatrixInverse);
    // How much of the height of the picture 0.6 units take up at a distance of one.
    this.occlude.uniforms.spread!.value = (0.3 / Math.tan((this.camera.fov * Math.PI) / 360)) * this.reach;
    this.cover(this.occlude, this.open[0]);
    for (const [from, to, by] of [
      [this.open[0], this.open[1], [1.5 / x, 0]],
      [this.open[1], this.open[0], [0, 1.5 / y]]
    ] as const) {
      this.smooth.uniforms.map!.value = from.texture;
      this.smooth.uniforms.by!.value.set(...by);
      this.cover(this.smooth, to);
    }
    ground.visible = true;
    cast.visible = !!this.spot;
    renderer.setRenderTarget(null);
    renderer.render(scene, this.camera);
  }
  private pass(from: WebGLRenderTarget, to: WebGLRenderTarget, x: number, y: number) {
    this.blur.uniforms.map!.value = from.texture;
    this.blur.uniforms.by!.value.set(x, y);
    this.cover(this.blur, to);
  }
  private cover(material: ShaderMaterial, to: WebGLRenderTarget) {
    this.sheet.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.sheet, this.below);
  }

  dispose() {
    for (const target of [this.shapes, ...this.open, this.near, this.soft, this.crisp, this.vague]) target?.dispose();
    this.renderer.dispose();
  }
}
