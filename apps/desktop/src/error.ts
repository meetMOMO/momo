import { invoke, part } from './local.js';

const again = part<HTMLButtonElement>('again');

invoke('current_server').then(server => (part('server').textContent = String(server ?? '')));
// The app also tries by itself, and closes this window when it works.
again.addEventListener('click', () => {
  again.disabled = true;
  setTimeout(() => (again.disabled = false), 2000);
  invoke('try_again');
});
