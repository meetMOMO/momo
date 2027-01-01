import GithubSlugger from 'github-slugger';
import { Marked } from 'marked';

// The handbook for the people on duty (MOMO-US-504). Not all of them can open GitHub, so the console shows it: the document
// in docs/ itself, turned into HTML while the page is built. So there is no copy that gets old, and nothing is fetched.
export function render(markdown: string) {
  const slugs = new GithubSlugger();
  return new Marked({
    renderer: {
      // The page has its own title. The others get the names GitHub gives them, so that a link works in both places.
      heading({ tokens, depth, text }) {
        const words = this.parser.parseInline(tokens);
        return depth === 1 ? '' : `<h${depth} id="${slugs.slug(text)}">${words}</h${depth}>\n`;
      },
      // Another document is not in the console. What the link says stays.
      link({ href, tokens }) {
        const words = this.parser.parseInline(tokens);
        return href.startsWith('#') ? `<a href="${href}">${words}</a>` : words;
      }
    }
  }).parse(markdown, { async: false });
}
export const handbook = {
  name: 'handbook',
  transform: (text: string, id: string) =>
    id.endsWith('.md') ? { code: `export default ${JSON.stringify(render(text))}`, map: null } : undefined
};
