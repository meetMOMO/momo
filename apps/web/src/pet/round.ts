import { Cat, CatView, type Gaze } from './cat';
import model from './cat-mid.glb?url';
import { faces, type Face } from './moods';
import type { Mouth } from './mouth';

// The faces for a round display, which shows the head and nothing else (MOMO-US-626). A microcontroller cannot draw the
// model, so scripts/pet-faces.mjs has a browser draw it once and packs the pictures. The page itself never loads this.

// In the order the firmware expects them.
const scenes: { face: Face; gaze: Gaze; mouth?: Mouth; tilt?: number }[] = [
  // Idle and blink differ in the eyes alone, because the one follows the other every few seconds.
  { face: faces.plain, gaze: { yaw: 0, pitch: 0, pull: 1 } },
  { face: faces.asleep, gaze: { yaw: 0, pitch: 0, pull: 1 } },
  // Listening, thinking, speaking, asleep.
  { face: faces.listen, gaze: { yaw: 0, pitch: 0, pull: 1 } },
  { face: faces.plain, gaze: { yaw: -10, pitch: 2, pull: 1 }, tilt: 5 },
  { face: faces.warm, gaze: { yaw: 0, pitch: 0, pull: 1 }, mouth: { shape: 'aa', open: 0.6 } },
  { face: { ...faces.asleep, smile: 1 }, gaze: { yaw: 0, pitch: -8, pull: 1 }, tilt: -7 }
];

// One JPEG for each, as data URLs. `side` in pixels.
export async function drawFaces(side: number, quality: number) {
  const canvas = document.createElement('canvas');
  const cat = await Cat.load(model);
  const view = new CatView(canvas, cat, 'face');
  view.size(side * 2, 1);
  const page = document.createElement('canvas');
  page.width = page.height = side;
  const paper = page.getContext('2d')!;
  return scenes.map(({ face, gaze, mouth, tilt = 0 }) => {
    // Long enough for every movement to arrive.
    cat.update(10, face, mouth, gaze);
    view.draw();
    paper.resetTransform();
    // Black, like the rim of the display.
    paper.fillRect(0, 0, side, side);
    paper.translate(side / 2, side / 2);
    paper.rotate((tilt * Math.PI) / 180);
    paper.drawImage(canvas, -side / 2, -side / 2, side, side);
    return page.toDataURL('image/jpeg', quality);
  });
}
