/* global document */
import { address, sites, backends, internal } from './config.mjs';

const byId = id => document.getElementById(id);
const services = [...sites, ...backends, ...internal];
for (const { id, name, port, path } of services) {
  const row = byId('services').insertRow();
  row.id = id;
  row.insertCell().textContent = name;
  const network = row.insertCell();
  if (port) {
    const link = document.createElement('a');
    link.href = address({ port }) + path;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.title = link.href;
    link.textContent = `:${port} ↗`;
    network.append(link);
  } else network.textContent = 'Compose 内网';
  row.insertCell().textContent = '—';
  row.insertCell().innerHTML = '<span class="state">检测中</span>';
}

function renderModel(status) {
  const { provider, model, state } = status ?? {};
  const title = byId('chat-title');
  const indicator = byId('model');
  indicator.dataset.ok = String(state === 'ready' && !!model);
  if (provider === 'openai' && state === 'unconfigured') {
    title.textContent = 'OpenAI 聊天';
    indicator.textContent = '未配置';
    return;
  }
  if (!model) {
    title.textContent = 'AI 聊天';
    indicator.textContent = '无法连接模型接口';
    return;
  }
  // Older dashboard processes dropped the provider even for remote models.
  const ollama = provider === 'ollama' || (provider === undefined && /^qwen/i.test(model));
  const names = { openai: 'OpenAI 聊天', external: '外部模型聊天' };
  title.textContent = names[provider] ?? (ollama ? 'Ollama 聊天' : 'AI 聊天');
  if (state === 'ready') indicator.textContent = `${model} · 已就绪`;
  else if (state === 'missing') indicator.textContent = ollama ? `请安装 ${model}` : `${model} · 未找到模型`;
  else indicator.textContent = `${model} · 离线`;
}

const refreshButton = byId('refresh-now');
async function refresh() {
  if (refreshButton.disabled) return;
  refreshButton.disabled = true;
  let snapshot;
  try {
    const response = await fetch('/status', { signal: AbortSignal.timeout(6000) });
    if (response.ok) snapshot = await response.json();
  } catch {
    /* An unreachable panel must not continue to show old green checks. */
  }
  renderModel(snapshot?.model);
  const checks = snapshot?.checks ?? [];
  const ready = checks.filter(check => check.ready).length;
  for (const { id } of services) {
    const check = checks.find(item => item.id === id);
    const cells = byId(id).cells;
    cells[2].textContent = check?.ms == null ? '—' : `${check.ms} ms`;
    const state = cells[3].firstChild;
    state.dataset.ok = String(!!check?.ready);
    state.textContent = check?.ready ? '正常' : check ? '未就绪' : '未知';
  }
  byId('summary').dataset.ok = String(ready === services.length);
  byId('summary').textContent = snapshot ? `${ready}/${services.length} 就绪` : '连接中断';
  byId('migration').textContent = snapshot?.migrated ? '✓ 数据库迁移完成' : '数据库迁移待确认';
  byId('time').textContent = snapshot
    ? `更新于 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`
    : '面板连接中断';
  refreshButton.disabled = false;
}
refreshButton.onclick = refresh;
void refresh();
setInterval(() => {
  if (!document.hidden) void refresh();
}, 5000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refresh();
});

const stages = { generation: '模拟生成', review: '审核', database: '数据入库', worker: '后台消费', api: 'API' };
const run = byId('test');
const result = byId('result');
run.onclick = async () => {
  run.disabled = true;
  delete result.dataset.ok;
  result.textContent = '正在等待 Worker 确认…';
  try {
    const response = await fetch('/probe', {
      method: 'POST',
      headers: { 'X-Momo-Dev': 'probe' },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error();
    const { passed, stage, ms } = await response.json();
    result.dataset.ok = String(passed);
    result.textContent = passed ? `联调通过 · ${ms} ms` : `${stages[stage] ?? 'API'} 阶段失败 · ${ms} ms`;
  } catch {
    result.dataset.ok = 'false';
    result.textContent = '联调失败，请检查面板、Vite 和 API';
  } finally {
    run.disabled = false;
    void refresh();
  }
};

for (const [name, command] of [
  ['启动环境', 'pnpm dev'],
  ['桌宠 App', 'pnpm nx dev @meetmomo/momo-desktop'],
  ['检查隔离', 'pnpm dev:check'],
  ['查看队列', 'pnpm queue:status'],
  ['查看日志', 'docker compose logs -f api worker'],
  ['连接数据库', 'docker compose exec postgres psql -U postgres -d momo'],
  ['重建预览', 'pnpm pages:build']
]) {
  const button = document.createElement('button');
  button.dataset.copy = command;
  button.innerHTML = `<span>${name}</span><code>${command}</code><svg><use href="#copy"/></svg>`;
  byId('commands').append(button);
}
let clear;
for (const button of document.querySelectorAll('[data-copy]')) {
  button.onclick = async () => {
    const toast = byId('toast');
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      toast.textContent = '已复制';
    } catch {
      toast.textContent = '无法访问剪贴板，请手动复制';
    }
    clearTimeout(clear);
    clear = setTimeout(() => {
      toast.textContent = '';
    }, 1800);
  };
}
