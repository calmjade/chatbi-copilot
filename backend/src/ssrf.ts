import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.tencentyun.com',
  '169.254.169.254',
  '0.0.0.0',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inCidr4(ipInt: number, base: string, prefixLen: number): boolean {
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (ipv4ToInt(base) & mask);
}

function expandIpv6Hextets(ip: string): number[] | null {
  let work = ip;
  const lastColon = work.lastIndexOf(':');
  if (lastColon !== -1 && work.includes('.')) {
    const tail = work.slice(lastColon + 1);
    if (net.isIP(tail) !== 4) return null;
    const octets = tail.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    work = `${work.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const dblIdx = work.indexOf('::');
  if (dblIdx !== -1) {
    if (work.indexOf('::', dblIdx + 2) !== -1) return null;
    const left = work.slice(0, dblIdx).split(':').filter(Boolean);
    const right = work.slice(dblIdx + 2).split(':').filter(Boolean);
    const fill = 8 - (left.length + right.length);
    if (fill < 1) return null;
    const groups = [...left, ...Array<string>(fill).fill('0'), ...right];
    return groups.map((g) => parseInt(g, 16));
  }

  const groups = work.split(':');
  if (groups.length !== 8) return null;
  return groups.map((g) => parseInt(g, 16));
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().split('%')[0];
  const version = net.isIP(ip);

  if (version === 4) {
    const n = ipv4ToInt(ip);
    return (
      inCidr4(n, '0.0.0.0', 8) ||
      inCidr4(n, '10.0.0.0', 8) ||
      inCidr4(n, '100.64.0.0', 10) ||
      inCidr4(n, '127.0.0.0', 8) ||
      inCidr4(n, '169.254.0.0', 16) ||
      inCidr4(n, '172.16.0.0', 12) ||
      inCidr4(n, '192.0.0.0', 24) ||
      inCidr4(n, '192.0.2.0', 24) ||
      inCidr4(n, '192.168.0.0', 16) ||
      inCidr4(n, '198.18.0.0', 15) ||
      inCidr4(n, '198.51.100.0', 24) ||
      inCidr4(n, '203.0.113.0', 24) ||
      inCidr4(n, '224.0.0.0', 4) ||
      inCidr4(n, '240.0.0.0', 4)
    );
  }

  if (version === 6) {
    const hextets = expandIpv6Hextets(ip);
    if (!hextets || hextets.some(Number.isNaN)) return true;

    const allZeroPrefix = hextets.slice(0, 5).every((h) => h === 0);
    if (allZeroPrefix && hextets[5] === 0 && (hextets[6] === 0 && (hextets[7] === 0 || hextets[7] === 1))) {
      return true;
    }
    const isMapped = allZeroPrefix && hextets[5] === 0xffff;
    const isCompat = allZeroPrefix && hextets[5] === 0 && (hextets[6] !== 0 || hextets[7] > 1);
    if (isMapped || isCompat) {
      const ipv4 = `${(hextets[6] >> 8) & 0xff}.${hextets[6] & 0xff}.${(hextets[7] >> 8) & 0xff}.${hextets[7] & 0xff}`;
      return isPrivateOrReservedIp(ipv4);
    }
    if (hextets[0] === 0x2002) {
      const ipv4 = `${(hextets[1] >> 8) & 0xff}.${hextets[1] & 0xff}.${(hextets[2] >> 8) & 0xff}.${hextets[2] & 0xff}`;
      return isPrivateOrReservedIp(ipv4);
    }
    if (hextets[0] === 0x0064 && hextets[1] === 0xff9b && hextets[2] === 0 && hextets[3] === 0 && hextets[4] === 0 && hextets[5] === 0) {
      const ipv4 = `${(hextets[6] >> 8) & 0xff}.${hextets[6] & 0xff}.${(hextets[7] >> 8) & 0xff}.${hextets[7] & 0xff}`;
      return isPrivateOrReservedIp(ipv4);
    }
    if (hextets[0] === 0x2001 && hextets[1] === 0x0000) return true;
    if ((hextets[0] & 0xfe00) === 0xfc00) return true;
    if ((hextets[0] & 0xffc0) === 0xfe80) return true;
    if ((hextets[0] & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

export async function validateExternalUrl(
  rawUrl: string,
  lookupFn: (hostname: string) => Promise<Array<{ address: string }>> = (hostname) =>
    dns.lookup(hostname, { all: true })
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: '无效的 URL 格式' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: '仅支持 http:// 或 https:// 协议' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: '安全拦截：禁止在 URL 中携带认证凭据' };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) {
    return { ok: false, error: '无效的目标主机名' };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return { ok: false, error: `安全拦截：禁止访问内网或保留主机 (${hostname})` };
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      return { ok: false, error: `安全拦截：禁止访问内网或保留 IP (${hostname})` };
    }
    return { ok: true, url: parsed.toString() };
  }

  try {
    const records = await lookupFn(hostname);
    if (!records || records.length === 0) {
      return { ok: false, error: `域名解析失败 (${hostname})` };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, error: `安全拦截：域名解析到受限内网地址 (${rec.address})` };
      }
    }
  } catch {
    return { ok: false, error: `域名解析失败 (${hostname})` };
  }

  return { ok: true, url: parsed.toString() };
}
