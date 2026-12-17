// This module is shared with the loopback dashboard. Keep it free of runtime configuration and secrets.
export const host = '127.0.0.1';
export const panelPort = 4872;
export const panelUrl = `http://${host}:${panelPort}/`;
export const address = service => `http://${host}:${service.port}`;
export const web = { id: 'web', name: 'Vite', port: 5173, path: '/' };
export const pages = { id: 'pages', name: 'Wrangler', port: 8788, path: '/cloudflare' };
export const sites = [web, pages];
export const backends = [
  { id: 'api', name: 'Hono API', port: 4870, path: '/health/ready' },
  { id: 'worker', name: 'Worker', port: 4871, path: '/health/ready' }
];
export const internal = [
  { id: 'postgres', name: 'PostgreSQL' },
  { id: 'mock', name: '模拟服务' }
];
