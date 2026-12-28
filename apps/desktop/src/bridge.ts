// Runs before the scripts of the pet page, see src-tauri/src/pet.rs.
{
  const call = (command: string, args?: object) => {
    window.__TAURI_INTERNALS__.invoke(command, args).catch(() => {});
  };
  const shell: Window['momoShell'] = {
    solid: solid => call('solid', { solid }),
    grab: () => call('grab'),
    openChat: () => call('open_chat'),
    menu: () => call('menu')
  };
  // On Windows such a script runs in frames too.
  if (window === top) Object.defineProperty(window, 'momoShell', { value: Object.freeze(shell) });
}
