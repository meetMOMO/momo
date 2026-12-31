import { NativeModule, requireOptionalNativeModule } from 'expo';

// The Momo app on the user's Apple Watch (MOMO-US-609), as the phone sees it. Only an iPhone has one.
export type WatchState = {
  // A watch belongs to this phone, Momo is on it, and Momo is open on it right now.
  paired: boolean;
  installed: boolean;
  reachable: boolean;
  // What Momo on the watch last said about itself, see `report` in apps/watch/Core. Empty until it was opened once.
  reported: { user?: string; login?: string; version?: string };
};
// What the watch says to a request: its report, and under `problem` why it did not work.
export type WatchAnswer = WatchState['reported'] & { problem?: string };
type Events = { change: (state: WatchState) => void };
declare class Watch extends NativeModule<Events> {
  state(): Promise<WatchState>;
  // `away`: not delivered. `silent`: no answer, so nobody knows.
  send(message: Record<string, string>): Promise<WatchAnswer>;
}
// `null` on Android.
export const watch = requireOptionalNativeModule<Watch>('MomoWatch');
