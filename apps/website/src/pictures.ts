// Every picture of the shop by its path below src/assets, without the ending.
const files = import.meta.glob<string>('./assets/**/*.webp', { eager: true, query: '?url', import: 'default' });
export function picture(name: string) {
  const url = files[`./assets/${name}.webp`];
  if (!url) throw new Error(`No picture ${name}`);
  return url;
}
