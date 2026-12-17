import { buildApp } from './app.js';

const app = await buildApp();
delete process.env.JOBINATOR_DESKTOP_TOKEN; // child processes (Claude Code, the PDF converter) have no use for it
// Inside the desktop app (Electron utilityProcess) the window needs the port, and the process does not end by itself.
const desktop = process.parentPort;
const listen = (port) => app.listen({ port, host: process.env.HOST || '127.0.0.1' });
let address;
try {
  address = await listen(Number(process.env.PORT || 8743));
} catch (error) {
  // the desktop app prefers a fixed port (the bookmark button keeps working), but any free one will do
  if (!desktop || error.code !== 'EADDRINUSE') throw error;
  address = await listen(0);
}
console.log(`Jobinator: ${address}`);
desktop?.postMessage({ port: app.server.address().port });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().then(() => desktop && process.exit()));
desktop?.once('message', () => app.close().then(() => process.exit()));
