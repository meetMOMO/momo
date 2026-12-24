import { NativeModule, requireNativeModule } from 'expo';

// The phone's own microphone and loudspeaker, used only during a call (MOMO-US-612). Everything that has to be right
// while the phone is locked is in the native part: echo cancelling, another call coming in, headphones, hanging up.
export type Permission = 'granted' | 'denied' | 'undetermined';
type Events = {
  // Base64 of one Opus packet, 16 kHz mono.
  packet: (event: { data: string }) => void;
  // Nothing is recorded or played any more. `resume` starts again.
  interrupted: () => void;
  hangUp: () => void;
  failed: () => void;
};
declare class Voice extends NativeModule<Events> {
  // What kind of phone this is, such as `iPhone18,1`. Only for a crash report.
  readonly phone: string;
  permission(): Promise<Permission>;
  ask(): Promise<Permission>;
  // What the lock screen or the notification shows.
  start(shown: { title: string; text: string; hangUp: string }): Promise<void>;
  // Base64 of one Opus packet, 24 kHz mono.
  play(packet: string): void;
  flush(): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  // A timer that also runs while the app is in the background, where JavaScript's own stand still on Android.
  wait(ms: number): Promise<void>;
}
export const voice = requireNativeModule<Voice>('MomoVoice');
