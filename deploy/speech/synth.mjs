import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
// No filesystem, URL parameters or shell. Only the private Compose network can reach this service.
createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.url === '/health/ready') {
    res.end('ok');
    return;
  }
  if (req.url !== '/synthesize' || req.method !== 'POST') {
    res.writeHead(404).end();
    return;
  }
  try {
    let size = 0;
    const parts = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16000) {
        res.writeHead(413).end();
        return;
      }
      parts.push(chunk);
    }
    const text = Buffer.concat(parts).toString('utf8');
    if (!text.trim() || text.includes('[[')) {
      res.writeHead(400).end();
      return;
    }
    const child = spawn('espeak-ng', ['--stdin', '--stdout', '-v', 'cmn', '-s', '155'], {
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 3000
    });
    child.once('error', () => res.destroy());
    child.stdin.on('error', () => res.destroy());
    res.once('close', () => child.kill());
    res.setHeader('Content-Type', 'audio/wav');
    child.stdout.pipe(res);
    child.stdin.end(text);
  } catch {
    res.destroy();
  }
}).listen(3000);
