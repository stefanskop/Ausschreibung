import { resolve } from 'node:path';
import { buildApp } from './app.js';
import { FileLvRepository } from './repository.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const dataDir = resolve(process.env.DATA_DIR ?? 'data');
const webDir = resolve(process.env.WEB_DIR ?? '../web/dist');

const app = await buildApp({ repo: new FileLvRepository(dataDir), webDir, logger: true });
await app.listen({ port, host });
app.log.info(`Daten: ${dataDir}`);
