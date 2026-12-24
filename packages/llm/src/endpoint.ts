import { BlockList, isIP } from 'node:net';
import type { ExternalService } from '@meetmomo/momo-contract';

// Where a model call may go (MOMO-US-408). The operator sets every address; these checks decide which ones start.
const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8);
loopback.addAddress('::1', 'ipv6');
const internal = new BlockList();
// Private ranges, and the shared range overlay networks use between a server and its GPU machine.
for (const [network, bits] of [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['100.64.0.0', 10]
] as const)
  internal.addSubnet(network, bits);
internal.addSubnet('fc00::', 7, 'ipv6');

function within(hostname: string, list: BlockList) {
  const address = hostname.replace(/^\[|\]$/g, '');
  const version = isIP(address);
  return version !== 0 && list.check(address, version === 6 ? 'ipv6' : 'ipv4');
}
const thisMachine = (host: string) => host === 'localhost' || within(host, loopback);
// A name without a dot is a container or a host on the same network.
const ownNetwork = (host: string) =>
  thisMachine(host) || within(host, internal) || /^[a-z0-9-]+$|\.(?:internal|local|lan)$/.test(host);

// Why an address cannot be used, in words that never repeat the address: a key pasted into it must not be printed.
export type EndpointProblem = 'invalid' | 'https' | 'public' | 'origin' | 'endpoint';
export function endpointProblem(raw: string, own = false): EndpointProblem | undefined {
  const url = URL.parse(raw);
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || /[?#\s\\]/.test(raw))
    return 'invalid';
  if (own) {
    // It has no key, and what it receives is counted as never having left. Neither holds for a public address.
    if (!ownNetwork(url.hostname)) return 'public';
    // It answers at the root. A path means an outside service's address was left in place.
    return url.pathname === '/' ? undefined : 'origin';
  }
  // Plain http never crosses a network. An outside service only gets it through a proxy on this machine.
  if (url.protocol === 'http:' && !thisMachine(url.hostname)) return 'https';
  // Consoles show the full endpoint. Every request would go to a path that does not exist.
  if (/\/(?:chat\/completions|completions|responses)\/*$/.test(url.pathname)) return 'endpoint';
}

// fetch keeps the reason in `cause`. A code says enough for the log and holds no address.
export function networkCode(error: unknown) {
  const { code } = ((error as Error).cause ?? {}) as { code?: unknown };
  return typeof code === 'string' ? code : 'network';
}
// The connection was never made, or the other side could not prove who it is.
export const neverSent = (code: string) =>
  /^(?:ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|ERR_TLS_CERT_ALTNAME_INVALID|(?:CERT|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO)_[A-Z_]+)$/.test(
    code
  );

export function serviceAt(address: string): ExternalService {
  const { hostname } = new URL(address);
  if (/(?:^|\.)aliyuncs\.com$/.test(hostname)) return 'aliyun';
  return hostname === 'api.openai.com' ? 'openai' : 'external';
}
