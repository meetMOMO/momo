import { Cat, CatView } from './cat';
import model from './cat-mid.glb?url';
import { faces } from './moods';

// The cat's resting face for the desktop app and web chat (MOMO-US-608). scripts/pet-icon.mjs renders the static icons.
const side = 1024;

// PNGs as data URLs.
export async function drawIcons(traySide: number) {
  const head = sheet(side);
  const cat = await Cat.load(model);
  const view = new CatView(head, cat, 'face');
  view.size(side, 1);
  cat.update(10, faces.plain, undefined, { yaw: 0, pitch: 0, pull: 1 });
  view.draw();
  const web = sheet(128);
  const paper = web.getContext('2d')!;
  paper.imageSmoothingQuality = 'high';
  paper.drawImage(head, 0, 0, web.width, web.height);
  return { app: app(head).toDataURL(), tray: tray(head, traySide).toDataURL(), web: web.toDataURL() };
}

function sheet(side: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  return canvas;
}

// macOS wants the empty rim: every other icon in the Dock has it.
function app(head: HTMLCanvasElement) {
  const canvas = sheet(side);
  const paper = canvas.getContext('2d')!;
  const plate = paper.createLinearGradient(0, 100, 0, 924);
  plate.addColorStop(0, '#ffb25a');
  plate.addColorStop(1, '#ff7a35');
  paper.fillStyle = plate;
  paper.beginPath();
  paper.roundRect(100, 100, 824, 824, 185);
  paper.fill();
  paper.shadowColor = 'rgb(90 30 0 / 28%)';
  paper.shadowBlur = 34;
  paper.shadowOffsetY = 14;
  paper.drawImage(head, 122, 180, 780, 780);
  return canvas;
}

// The menu bar takes only the shape and colours it itself, so the eyes are holes. Anything finer is lost at this size.
function tray(head: HTMLCanvasElement, traySide: number) {
  const shape = sheet(side);
  const paper = shape.getContext('2d')!;
  paper.drawImage(head, 0, 0);
  paper.globalCompositeOperation = 'source-in';
  paper.fillRect(0, 0, side, side);
  for (const x of [330, 694]) {
    paper.globalCompositeOperation = 'destination-out';
    paper.beginPath();
    paper.ellipse(x, 510, 130, 125, 0, 0, Math.PI);
    paper.fill();
    paper.globalCompositeOperation = 'source-over';
    paper.beginPath();
    paper.ellipse(x, 510, 38, 72, 0, 0, Math.PI);
    paper.fill();
  }
  const canvas = sheet(traySide);
  const small = canvas.getContext('2d')!;
  small.imageSmoothingQuality = 'high';
  small.drawImage(shape, 62, 12, 900, 900, 0, 0, traySide, traySide);
  return canvas;
}
