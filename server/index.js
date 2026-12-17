import { buildApp } from './app.js';

const app = await buildApp();
delete process.env.JOBINATOR_DESKTOP_TOKEN; // child processes (Claude Code, the PDF converter) have no use for it
console.log(`Jobinator: ${await app.listen({ port: Number(process.env.PORT || 8743), host: process.env.HOST || '127.0.0.1' })}`);
// Inside the desktop app (Electron utilityProcess) the window needs the port, and the process does not end by itself.
const desktop = process.parentPort;
desktop?.postMessage({ port: app.server.address().port });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().then(() => desktop && process.exit()));
desktop?.once('message', () => app.close().then(() => process.exit()));
