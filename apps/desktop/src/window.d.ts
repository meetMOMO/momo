interface Window {
  // What Tauri itself puts into the pages of the app.
  readonly __TAURI_INTERNALS__: { invoke(command: string, args?: object): Promise<unknown> };
  // What bridge.ts puts into the pet page, see apps/web/src/pet/shell.ts.
  readonly momoShell?: { solid(solid: boolean): void; grab(): void; openChat(): void; menu(): void };
}
