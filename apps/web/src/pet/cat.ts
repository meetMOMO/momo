import {
  type AnimationClip,
  AnimationMixer,
  Color,
  DoubleSide,
  Euler,
  type AnimationAction,
  type Bone,
  type Group,
  type IUniform,
  type Mesh,
  MeshLambertMaterial,
  type MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Blend, ease } from './blend';
import type { Touch } from './hand';
import { Life } from './life';
import { eyeShapes, type Face, type Motion, type Shape } from './moods';
import type { Mouth } from './mouth';
import { roundOff } from './round-off';

// The cat itself (MOMO-US-608). The two models come from the momo-cat repository, see scripts/pet-models.mjs.

// The studio light of momo-cat's page as a formula of the surface normal, fitted there to the original drawing. It needs
// no lamps and no shadows, so the cat costs next to nothing to draw.
const studio = `
  vec3 n = normal;
  outgoingLight = diffuseColor.rgb * exp(
    vec3(-0.114, -0.125, -0.134) + vec3(-0.091, -0.092, -0.097) * n.x + vec3(0.144, 0.173, 0.193) * n.y
    + vec3(0.203, 0.149, 0.154) * n.z + vec3(0.023, 0.025, 0.028) * n.x * n.y + vec3(0.11, 0.132, 0.144) * n.y * n.z
    + vec3(0.048, 0.037, 0.037) * n.x * n.z + vec3(0.013, 0.033, 0.033) * n.z * n.z
    + vec3(-0.079, -0.084, -0.087) * n.x * n.x);
  #include <opaque_fragment>`;

// The arms have two coats: one for a stretched arm, one for an arm bent in front of the belly. `bent` says which one the
// left and the right arm wear.
function dress(mesh: Mesh, bent: IUniform<Vector2>) {
  const { map, color, vertexColors, name } = mesh.material as MeshStandardMaterial;
  if (map) map.anisotropy = 8;
  const material = new MeshLambertMaterial({ map, color, vertexColors });
  if (name === 'face') material.side = DoubleSide;
  const arms = mesh.name === 'body';
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', studio);
    if (!arms) return;
    shader.uniforms.bent = bent;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 uv1;\nuniform vec2 bent;\nvarying vec2 vBentUv;\nvarying float vBent;'
      )
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvBentUv = uv1;\nvBent = position.x > 0.0 ? bent.x : bent.y;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBentUv;\nvarying float vBent;')
      .replace(
        '#include <map_fragment>',
        'diffuseColor *= mix(texture2D(map, vMapUv), texture2D(map, vBentUv), vBent);'
      );
  };
  material.customProgramCacheKey = () => (arms ? 'momo-arms' : 'momo');
  mesh.material = material;
  // Its bounds are those of the pose it was made in.
  mesh.frustumCulled = false;
}

const jaws = { aa: 0.85, oh: 0.55, ee: 0.22, ou: 0.28 };
const mouthShapes = ['smile', 'v_aa', 'v_oh', 'v_ee', 'v_ou', 'v_mm', 'm_laugh', 'm_cry', 'm_gasp'];
const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));
const near = (seconds: number, speed: number) => 1 - Math.exp(-seconds * speed);
const degrees = Math.PI / 180;
const turned = (pitch: number, yaw: number, roll = 0) =>
  new Quaternion().setFromEuler(new Euler(-pitch * degrees, yaw * degrees, roll * degrees, 'YXZ'));

// While it thinks, its hips are lower than its legs allow, and it sank into the ground with everything it sits on.
function lift({ tracks }: AnimationClip) {
  const hips = tracks.find(({ name }) => name === 'hips.position');
  if (hips) for (let i = 1; i < hips.values.length; i += 3) hips.values[i]! += 0.2;
}

// Where it looks, in degrees from straight ahead. `pull` from 0, as the motion has it, to 1.
export type Gaze = { yaw: number; pitch: number; pull: number };

export class Cat {
  readonly scene: Group;
  private readonly mixer: AnimationMixer;
  private readonly actions: Map<string, AnimationAction>;
  private readonly blend = new Blend();
  private changed = false;
  private readonly heart: { bone: Object3D; scale: Vector3 };
  private readonly bones: Record<'head' | 'jaw' | 'eyeL' | 'eyeR', Bone>;
  private readonly faces: Mesh[] = [];
  private readonly body: Mesh;
  private readonly bent: IUniform<Vector2>;
  // What the motion alone asks for. The mixer writes only what changed since its last step, so this has to be put back
  // before each one.
  private readonly weights: number[][];
  private readonly turns: Map<Bone, Quaternion>;
  private readonly life: Life;
  private readonly face = new Map<Shape, number>();
  private readonly mouth = { on: 0, jaw: 0, aa: 0, oh: 0, ee: 0, ou: 0 };
  private readonly gaze: Gaze = { yaw: 0, pitch: 0, pull: 0 };

  private constructor({ scene, animations }: Awaited<ReturnType<GLTFLoader['loadAsync']>>) {
    this.scene = scene;
    this.bent = { value: new Vector2(1, 1) };
    scene.traverse(part => {
      const mesh = part as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry = roundOff(mesh.geometry);
      dress(mesh, this.bent);
      if (['face', 'mouth_skin', 'head_mesh'].includes(mesh.name)) this.faces.push(mesh);
    });
    this.body = scene.getObjectByName('body') as Mesh;
    // GLTFLoader goes on without a picture that it could not load.
    if (!(this.body.material as MeshLambertMaterial).map) throw new Error('The coat did not load');
    const bone = (name: string) => scene.getObjectByName(name) as Bone;
    this.bones = { head: bone('head'), jaw: bone('jaw'), eyeL: bone('eyeL'), eyeR: bone('eyeR') };
    this.weights = this.faces.map(mesh => [...mesh.morphTargetInfluences!]);
    const heart = scene.getObjectByName('heart')!;
    this.heart = { bone: heart, scale: heart.scale.clone() };
    this.life = new Life(scene);
    this.turns = new Map([...Object.values(this.bones), ...this.life.bones].map(own => [own, own.quaternion.clone()]));
    this.mixer = new AnimationMixer(scene);
    for (const clip of animations) {
      // Several motions may share their numbers.
      for (const track of clip.tracks) track.values = track.values.slice();
      if (clip.name === 'hold') this.keepOpen(clip);
      if (clip.name === 'think') lift(clip);
    }
    this.actions = new Map(animations.map(clip => [clip.name, this.mixer.clipAction(clip)]));
  }
  // While it sits there, it blinks by itself. The motion does it at the same moments every six seconds.
  private keepOpen({ tracks }: AnimationClip) {
    for (const { morphTargetDictionary: names, morphTargetInfluences: weights, name } of this.faces)
      for (const track of tracks)
        if (track.name === `${name}.morphTargetInfluences`)
          for (const lid of ['blink_L', 'blink_R'])
            if (names![lid] !== undefined)
              for (let i = names![lid]; i < track.values.length; i += weights!.length) track.values[i] = 0;
  }
  static async load(url: string) {
    return new Cat(await new GLTFLoader().loadAsync(url));
  }

  // Only the head, for a round display.
  headOnly() {
    this.body.visible = false;
    this.scene.getObjectByName('heart')!.visible = false;
  }
  play(motion: Motion) {
    if (motion === this.blend.motion) return;
    const next = this.actions.get(motion);
    if (!next) return;
    // One that is still fading goes on where it is.
    if (!this.blend.shares.get(motion)) next.reset().play();
    this.blend.to(motion);
    this.changed = true;
  }
  // Its paws let go of the heart long before the other pose is reached. So the heart is only there while they are close.
  private hold() {
    const share = this.blend.shares.get('hold') ?? 0;
    if (share > 0 && share < 1) this.heart.bone.scale.multiplyScalar(ease((share - 0.55) / 0.4) / share);
  }

  // `moving` is false for somebody who asked for less motion: then only the face changes. `touch` for a cat that is
  // alive. Without it the cat stays exactly in its pose, for a picture.
  update(seconds: number, face: Face, mouth?: Mouth, gaze?: Gaze, moving = true, touch?: Touch) {
    this.faces.forEach((mesh, i) => this.weights[i]!.forEach((weight, k) => (mesh.morphTargetInfluences![k] = weight)));
    for (const [bone, turn] of this.turns) bone.quaternion.copy(turn);
    this.heart.bone.scale.copy(this.heart.scale);
    // Without movement a new pose is still taken up, at once and in full.
    for (const [name, share] of this.blend.step(moving ? seconds : Infinity))
      this.actions.get(name)!.setEffectiveWeight(share);
    this.mixer.update(moving ? seconds : this.changed ? 1 : 0);
    this.changed = false;
    this.faces.forEach((mesh, i) => (this.weights[i] = [...mesh.morphTargetInfluences!]));
    for (const [bone, turn] of this.turns) turn.copy(bone.quaternion);
    this.heart.scale.copy(this.heart.bone.scale);
    this.hold();

    const { morphTargetDictionary: names, morphTargetInfluences: weights } = this.body;
    const bent = (side: 'L' | 'R') => clamp(weights![names![`armFit${side}`]!]! * 1.6 - 0.3, 0, 1);
    this.bent.value.set(bent('L'), bent('R'));
    const alive = moving && touch;
    this.express(seconds, face, alive ? this.life.blink(seconds) : 0);
    this.speak(seconds, mouth);
    this.look(seconds, gaze);
    if (alive) this.life.move(seconds, touch, this.blend.shares.get('snooze') ?? 0);
  }

  private shape(name: string, change: (weight: number) => number) {
    for (const { morphTargetDictionary: names, morphTargetInfluences: weights } of this.faces) {
      const at = names?.[name];
      if (at !== undefined) weights![at] = clamp(change(weights![at]!), 0, 1);
    }
  }
  private weight(name: string) {
    const { morphTargetDictionary: names, morphTargetInfluences: weights } = this.faces.find(
      ({ name }) => name === 'face'
    )!;
    return weights![names![name]!] ?? 0;
  }
  private express(seconds: number, face: Face, lids: number) {
    for (const name of [...Object.keys(face), ...this.face.keys()] as Shape[]) {
      const weight = this.face.get(name) ?? 0;
      this.face.set(name, weight + ((face[name] ?? 0) - weight) * near(seconds, 14));
    }
    const wide = this.face.get('wide') ?? 0;
    // Two shapes of the eyes at once would tear them, so what the motion does with them gives way.
    const taken = clamp((this.face.get('happy') ?? 0) + (this.face.get('blink') ?? 0), 0, 1);
    // Eyes that already laugh, are squeezed shut or asleep do not blink.
    lids *= clamp(
      1 - 4 * Math.max(taken, ...['blink', 'happy', 'squeeze', 'flat'].map(name => this.weight(`${name}_L`))),
      0,
      1
    );
    for (const side of ['_L', '_R']) {
      let blink = 0;
      this.shape(
        `blink${side}`,
        weight => (blink = Math.max(weight, lids) * (1 - taken)) + (this.face.get('blink') ?? 0)
      );
      for (const name of ['flat', 'squeeze', 'angry'])
        this.shape(name + side, weight => weight * (1 - taken) * (1 - wide));
      this.shape(`happy${side}`, weight => weight * (1 - taken) + (this.face.get('happy') ?? 0));
      this.shape(`wide${side}`, weight => Math.max(weight, wide) * (1 - taken) * (1 - blink));
    }
    for (const [name, weight] of this.face)
      if (!(eyeShapes as readonly string[]).includes(name)) this.shape(name, own => Math.max(own, weight));
  }
  private speak(seconds: number, mouth?: Mouth) {
    const now = this.mouth;
    const quick = near(seconds, 24);
    now.on += ((mouth ? 1 : 0) - now.on) * near(seconds, 14);
    now.jaw += ((mouth ? jaws[mouth.shape] * mouth.open : 0) - now.jaw) * quick;
    for (const name of ['aa', 'oh', 'ee', 'ou'] as const)
      now[name] += ((mouth?.shape === name ? 0.35 + 0.65 * mouth.open : 0) - now[name]) * quick;
    if (now.on < 0.01) return;
    for (const name of mouthShapes) this.shape(name, weight => weight * (1 - now.on));
    for (const name of ['aa', 'oh', 'ee', 'ou'] as const)
      this.shape(`v_${name}`, weight => weight + now[name] * now.on);
    this.bones.jaw.quaternion.slerp(turned(-24 * now.jaw, 0), now.on);
    this.bones.head.quaternion.multiply(turned(3 * now.jaw, 0));
  }
  private look(seconds: number, gaze?: Gaze) {
    const now = this.gaze;
    now.pull += ((gaze?.pull ?? 0) - now.pull) * near(seconds, 6);
    if (gaze) {
      now.yaw += (gaze.yaw - now.yaw) * near(seconds, 10);
      now.pitch += (gaze.pitch - now.pitch) * near(seconds, 10);
    }
    // Further than this the pupils leave the eyes. The thinking motion alone already rolls them a little too high.
    const eyes = turned(clamp(now.pitch * 0.25, -3, 1), clamp(now.yaw * 0.5, -6, 6));
    for (const { quaternion } of [this.bones.eyeL, this.bones.eyeR]) {
      const own = new Euler().setFromQuaternion(quaternion, 'YXZ');
      quaternion.setFromEuler(own.set(Math.max(own.x, -degrees), own.y, own.z)).slerp(eyes, now.pull);
    }
    this.bones.head.quaternion.multiply(turned(now.pitch * 0.6 * now.pull, now.yaw * 0.8 * now.pull));
  }
}

// `body` shows the whole cat with room for its raised arms. `face` fits the head into a circle.
const frames = {
  body: { fov: 28, y: 1.75, far: 9.1 },
  face: { fov: 20, y: 2.06, far: 8.6 }
};

export class CatView {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly cat: Cat,
    frame: keyof typeof frames
  ) {
    // The picture is kept, so that one pixel of it can be read later. See hit().
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setClearColor(new Color(0), 0);
    const { fov, y, far } = frames[frame];
    this.camera = new PerspectiveCamera(fov, 1, 0.5, 60);
    this.camera.position.set(0, y, far);
    if (frame === 'face') cat.headOnly();
    this.scene.add(cat.scene);
  }
  // Square, in CSS pixels.
  size(side: number, ratio = Math.min(2, window.devicePixelRatio)) {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(side, side, false);
  }
  draw() {
    this.renderer.render(this.scene, this.camera);
  }
  // Whether the cat is at this point of the window, and not the empty space around it.
  hit(x: number, y: number) {
    const box = this.canvas.getBoundingClientRect();
    if (x < box.left || y < box.top || x >= box.right || y >= box.bottom) return false;
    const { width, height } = this.canvas;
    const pixel = new Uint8Array(4);
    const gl = this.renderer.getContext();
    const across = Math.floor(((x - box.left) / box.width) * width);
    const up = Math.floor(((box.bottom - y) / box.height) * height);
    gl.readPixels(across, up, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return pixel[3]! > 0;
  }
  dispose() {
    this.renderer.dispose();
  }
}
