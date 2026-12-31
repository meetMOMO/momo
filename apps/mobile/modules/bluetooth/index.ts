import { NativeModule, requireNativeModule } from 'expo';

// Bluetooth of the phone, for one round display at a time (MOMO-US-627). It carries bytes and knows nothing of what they
// mean: that is in packages/display, which the web page uses too.
export type Permission = 'granted' | 'denied' | 'undetermined';
// `location`: up to Android 11 a search finds nothing while the location switch of the system is off.
export type State = 'on' | 'off' | 'location' | 'unsupported';
type Events = {
  // Again only when its name or `id` changed. `id` is what it says about itself in what it sends out, in hex.
  found: (event: { key: string; name: string; rssi: number; id?: string | null }) => void;
  // The system does not search. On an iPhone this does not happen.
  failed: () => void;
  // Base64 of one notice.
  part: (event: { key: string; data: string }) => void;
  // A connection that was ready has ended, and nobody here asked for it.
  closed: (event: { key: string }) => void;
};
declare class Bluetooth extends NativeModule<Events> {
  permission(): Promise<Permission>;
  // On an iPhone this and everything below make the system ask, if it has not yet.
  ask(): Promise<Permission>;
  state(): Promise<State>;
  start(service: string): Promise<void>;
  stop(): Promise<void>;
  // Resolves when parts can be written and notices arrive. Ends the search and any connection before it.
  connect(key: string, service: string, writes: string, notices: string): Promise<void>;
  // Resolves when the system took the part, or, if `answered`, when the display has it. One at a time.
  write(key: string, data: string, answered: boolean): Promise<void>;
  disconnect(key: string): Promise<void>;
}
export const bluetooth = requireNativeModule<Bluetooth>('MomoBluetooth');
