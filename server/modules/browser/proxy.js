import http from 'node:http';
import { connect, isIP } from 'node:net';
import { once } from 'node:events';
import { isPublicIp, publicLookup } from '../../fetch.js';
import { portalFor } from '../../portals.js';

// Never reachable. The portals of server/portals.js are, while the person has switched them on (open).
const blocked = /(^|\.)(linkedin\.com|lnkd\.in|indeed\.[a-z.]+|stepstone\.(?!de$)[a-z.]+|xing\.com)$/i;

export function publicHost(hostname, open = () => false) {
  const host = hostname.replace(/^\[|\]$/g, '');
  const bare = host.replace(/\.$/, '');
  if (!host || blocked.test(bare) || (portalFor(bare) && !open(bare)) || (isIP(host) && !isPublicIp(host))) return;
  return host;
}

const allowedPort = (port) => port === 80 || port === 443;
const failureStatus = (error) => error.code === 'ENOTPUBLIC' ? 403 : 502;

function headersForNextHop(headers) {
  const connection = (headers.connection ?? '').toLowerCase().split(',').map((name) => name.trim());
  const omit = new Set([...connection, 'connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate',
    'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']);
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !omit.has(name)));
}

function forward(request, reply, open) {
  const target = /^http:\/\//i.test(request.url) && URL.parse(request.url);
  const host = target && publicHost(target.hostname, open);
  const port = Number(target?.port || 80);
  if (!host || target.username || target.password || !allowedPort(port)) {
    reply.writeHead(403).end();
    return;
  }

  const headers = headersForNextHop(request.headers);
  headers.host = target.host;
  const upstream = http.request(target, { method: request.method, headers, lookup: publicLookup, agent: false }, (response) => {
    if (response.statusCode < 200) {
      reply.writeHead(502).end();
      response.destroy();
      return;
    }
    reply.writeHead(response.statusCode, headersForNextHop(response.headers));
    response.on('error', () => reply.destroy());
    response.pipe(reply);
  });
  upstream.on('error', (error) => {
    if (reply.headersSent) reply.destroy();
    else reply.writeHead(failureStatus(error)).end();
  });
  upstream.on('upgrade', (response, socket) => {
    socket.destroy();
    reply.writeHead(502).end();
  });
  request.on('error', () => upstream.destroy());
  reply.on('close', () => upstream.destroy());
  request.pipe(upstream);
}

function tunnel(request, client, head, open) {
  const authority = /^(\[[0-9a-f:.]+\]|[^\s:/\\?#@%\[\]]+):(\d+)$/i.exec(request.url);
  const target = authority && URL.parse(`http://${authority[1]}`);
  const host = target && publicHost(target.hostname, open);
  const port = Number(authority?.[2]);
  client.on('error', () => client.destroy());
  if (!host || !allowedPort(port)) {
    client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }

  const upstream = connect({ host, port, lookup: publicLookup });
  let connected = false;
  upstream.once('connect', () => {
    connected = true;
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length) upstream.write(head);
    client.pipe(upstream).pipe(client);
  });
  upstream.on('error', (error) => {
    if (connected) client.destroy();
    else {
      const status = failureStatus(error) === 403 ? '403 Forbidden' : '502 Bad Gateway';
      client.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    }
  });
  client.once('close', () => upstream.destroy());
  upstream.once('close', () => { if (connected) client.end(); });
}

export function createBrowserProxy(open) {
  return http.createServer((request, reply) => forward(request, reply, open)).on('connect', (request, client, head) => tunnel(request, client, head, open));
}

export async function startBrowserProxy(app, port, open) {
  const proxy = createBrowserProxy(open);
  const sockets = new Set();
  proxy.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await once(proxy.listen(port, '0.0.0.0'), 'listening');
  app.addHook('onClose', () => new Promise((resolve) => {
    proxy.close(resolve);
    for (const socket of sockets) socket.destroy();
  }));
}
