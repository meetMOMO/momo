// What people do to the cat with the pointer, for the chat page, its window and the website (MOMO-US-608).
export type Touch = {
  // It is being stroked, 0 to 1, and on which side of its head, -1 to 1.
  petted: number;
  side: number;
  // How fast it is carried across the screen, in units of the model a second.
  pull: { x: number; y: number };
};
type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

// How much of the model the width of its place shows.
const units = 4.5;

export class Hand {
  // How far the pointer went to and fro over the head, in widths of the head. Slowly forgotten.
  private way = 0;
  private stroking = false;
  private side = 0;
  private last?: { x: number; y: number };
  private place?: { x: number; y: number };

  // The pointer is here, in the window. `box`: the place of the cat there. Before its first picture there is no cat yet.
  moved(x: number, y: number, box: Box) {
    if (!this.place) return;
    const across = (x - box.left - box.width * 0.5) / (box.width * 0.27);
    const down = (y - box.top - box.height * 0.3) / (box.height * 0.24);
    const { last } = this;
    if (Math.hypot(across, down) > 1) return (this.last = undefined);
    this.last = { x: across, y: down };
    if (!last) return;
    this.way = Math.min(1.8, this.way + Math.hypot(across - last.x, down - last.y) / 2);
    this.side = across;
  }
  // It does something else. The way until it is back is no stroke.
  away() {
    this.last = undefined;
  }
  // Once for every picture. `free`: nothing else goes on. While it listens, thinks or speaks a hand does not distract it.
  read(seconds: number, box: Box, free: boolean): Touch {
    this.way *= Math.exp(-seconds * 0.5);
    // Crossing the head once on the way to something else is not enough. A slow hand is, and it may rest for a moment.
    this.stroking = this.way > (this.stroking ? 0.7 : 1.15);
    // The window on the desktop is carried as a whole, and its page stays where it is in there.
    const now = { x: window.screenX + box.left, y: window.screenY + box.top };
    const { place = now } = this;
    this.place = now;
    const [x, y] = [now.x - place.x, now.y - place.y];
    // Put somewhere else, not carried there.
    const jumped = !seconds || !box.width || Math.hypot(x, y) > box.width;
    const speed = jumped ? 0 : units / box.width / seconds;
    return { petted: free && this.stroking ? 1 : 0, side: this.side, pull: { x: x * speed, y: -y * speed } };
  }
}
