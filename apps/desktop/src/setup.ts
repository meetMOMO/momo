import { invoke, part } from './local.js';

const address = part<HTMLInputElement>('address');
const wrong = part('wrong');

invoke('current_server').then(server => {
  address.value ||= String(server ?? '');
  address.select();
});
address.addEventListener('input', () => (wrong.hidden = true));
part('form').addEventListener('submit', event => {
  event.preventDefault();
  // The window closes when the address can be used.
  invoke('use_server', { address: address.value }).catch(() => {
    wrong.hidden = false;
    address.focus();
  });
});
