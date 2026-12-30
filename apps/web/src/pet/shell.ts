// What the desktop window offers the page inside it (MOMO-US-608), see apps/desktop. In a browser there is none, and the
// pet sits on the chat page.
export type PetShell = {
  // Whether the pointer is over something to click. Otherwise the click belongs to whatever is behind the window.
  solid(solid: boolean): void;
  // The window follows the pointer until the button is released.
  grab(): void;
  // The full chat page in an ordinary window.
  openChat(): void;
  // The pet's menu at the pointer.
  menu(): void;
};
declare global {
  interface Window {
    momoShell?: PetShell;
  }
  interface WindowEventMap {
    // Where the pointer is over the window, also while clicks go through it and the page gets no mouse events. Null once
    // it has left.
    'momo-pointer': CustomEvent<{ x: number; y: number } | null>;
    // The person has hidden the window, and with it every sign that the microphone is on.
    'momo-hidden': Event;
  }
}
export const shell = typeof window === 'undefined' ? undefined : window.momoShell;
