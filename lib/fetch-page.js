// Fetches a web page on someone's behalf, carefully: only public websites, a size limit, a time limit.
import { lookup } from 'node:dns/promises';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const MAX_BYTES = 6_000_000;

// Addresses that belong to private networks or to this machine, which must never be fetched.
export function isPrivateAddress(address) {
  if (address.includes(':')) {
    const a = address.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
    if (mapped) return isPrivateAddress(mapped[1]);
    return a === '::' || a === '::1' || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || a.startsWith('::ffff:') || a.startsWith('64:ff9b:');
  }
  const [a, b] = address.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0)) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

async function publicUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("That doesn't look like a link.");
  }
  const host = url.hostname.toLowerCase();
  const named = /^https?:$/.test(url.protocol) && host.includes('.') && !/^[\d.]+$/.test(host) && !host.includes(':') && !/\.(local|internal|localhost)$/.test(host);
  if (!named || url.username || url.password || raw.length > 2000) throw new Error('That link is not a public web page.');
  let addresses;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new Error("That website couldn't be found.");
  }
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) throw new Error('That link is not a public web page.');
  return url;
}

async function readText(response) {
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('That page is too large.');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error('That page is too large.');
    chunks.push(chunk);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function fetchPage(start) {
  let url = await publicUrl(start);
  for (let hop = 0; hop < 6; hop++) {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9' },
    });
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      url = await publicUrl(new URL(response.headers.get('location'), url).href);
      continue;
    }
    if (!response.ok) throw new Error(`The page refused to load (error ${response.status}). You can paste the text in instead.`);
    return { html: await readText(response), url: url.href };
  }
  throw new Error('That link redirects too many times.');
}
