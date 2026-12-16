import { buildApp } from './app.js';

const app = await buildApp();
console.log(`Jobinator: ${await app.listen({ port: Number(process.env.PORT || 8743), host: process.env.HOST || '127.0.0.1' })}`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close());
