import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import GithubSlugger from 'github-slugger';
import { marked } from 'marked';
import { root as workspaceRoot } from '../workspace.mjs';
import { readRequirements, renderViews, unfinishedCounts } from './requirements-docs.ts';
import { describeArea, listAreas } from './requirements-signoffs.ts';

function markdown(text: string) {
  const slugger = new GithubSlugger();
  const headings = new Set<string>();
  const links: string[] = [];
  const parser = new marked.Parser();
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  marked.walkTokens(marked.lexer(body), token => {
    if (token.type === 'heading') {
      const label = token.tokens ? parser.parseInline(token.tokens, parser.textRenderer) : token.text;
      headings.add(slugger.slug(label));
    }
    if (token.type === 'link' || token.type === 'image') links.push(token.href);
  });
  return { headings, links };
}

function checkLinks(root: string, documents: Map<string, string>) {
  const errors: string[] = [];
  const parsed = new Map([...documents].map(([name, text]) => [join(root, 'requirements', name), markdown(text)]));
  const headings = new Map([...parsed].map(([path, doc]) => [path, doc.headings]));
  for (const [source, { links }] of parsed) {
    for (const href of links) {
      if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(href)) continue;
      const label = `${relative(root, source)} → ${href}`;
      try {
        const [location, anchor] = href.split('#');
        const path = decodeURIComponent(location!.split('?')[0]!);
        const target = path ? resolve(dirname(source), path) : source;
        if (!target.startsWith(root + sep) || (!parsed.has(target) && !existsSync(target))) {
          errors.push(`${label} 本地链接无效`);
          continue;
        }
        if (!anchor || !target.endsWith('.md')) continue;
        if (!headings.has(target)) headings.set(target, markdown(readFileSync(target, 'utf8')).headings);
        if (!headings.get(target)?.has(decodeURIComponent(anchor))) errors.push(`${label} 找不到标题锚点`);
      } catch (error) {
        errors.push(`${label} ${error}`);
      }
    }
  }
  return errors;
}

function readDocs(root: string) {
  const cwd = join(root, 'requirements');
  return new Map(
    globSync('**/*.md', { cwd }).map(name => [name.split(sep).join('/'), readFileSync(join(cwd, name), 'utf8')])
  );
}

/** For the signer: every area with its state, or one area with its criteria and an empty sheet. */
export function signoff(root: string, name?: string) {
  const { errors, areas, stories, people } = readRequirements(readDocs(root));
  const area = areas.find(a => a.name === name);
  const text = area ? describeArea(area, stories, people, errors) : listAreas(areas, errors);
  if (name && !area) errors.push(`没有叫「${name}」的控制域`);
  return { errors, text };
}

export function audit(root: string, update: boolean) {
  const cwd = join(root, 'requirements');
  const docs = readDocs(root);
  const data = readRequirements(docs);
  if (data.errors.length) return data.errors;

  const changes = new Map<string, string>();
  for (const [name, content] of renderViews(data)) {
    if (docs.get(name) !== content) changes.set(name, content);
    // 先用即将生成的内容验链接，失败时保留磁盘上的原视图。
    docs.set(name, content);
  }
  const errors = checkLinks(root, docs);
  if (errors.length) return errors;
  if (!update && changes.size) {
    return [`${[...changes.keys()].join('、')} 需要同步，请运行 pnpm audit:requirements:update`];
  }
  for (const [name, content] of changes) writeFileSync(join(cwd, name), content);
  return [];
}

if (import.meta.main) {
  const [mode = '--check', ...names] = process.argv.slice(2);
  if (!['--check', '--update', '--signoff'].includes(mode) || (mode !== '--signoff' && names.length))
    throw new Error('仅支持 --check、--update 或 --signoff <控制域>');
  const signing = mode === '--signoff' ? signoff(workspaceRoot, names.join(' ')) : undefined;
  if (signing) console.log(signing.text);
  const errors = signing?.errors ?? audit(workspaceRoot, mode === '--update');
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else if (!signing) {
    console.log('需求结构、依赖、链接及派生视图检查通过。');
    console.log(unfinishedCounts(readRequirements(readDocs(workspaceRoot)).stories));
  }
}
