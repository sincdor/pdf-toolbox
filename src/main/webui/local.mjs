import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { build, createLogger, createServer, preview } from 'vite';
import { parseHeaders } from './security/parse.mjs';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const [mode, target] = process.argv.slice(2);
const development = mode === 'dev';
const appPort = development ? 10091 : 10191;
const targets = [
  { name: 'app', configFile: 'vite.config.ts', port: appPort, output: 'dist' },
  { name: 'site', configFile: 'vite.site.config.ts', port: appPort + 1, output: 'dist-site' },
];
const [app, site] = targets;
const origin = ({ name, port }) => mode === 'verify' ? `https://${name}.example` : `http://localhost:${port}`;
Object.assign(process.env, {
  VITE_APP_ORIGIN: origin(app), VITE_SITE_URL: origin(site),
  VITE_LOCAL_PREVIEW: String(mode === 'preview'), VITE_ADS_ENABLED: 'false',
});

const servers = [];
async function stop() {
  await Promise.all(servers.splice(0).map(server => server.close()));
}

function logger(name) {
  const log = createLogger('info', { allowClearScreen: false });
  for (const level of ['info', 'warn', 'error']) {
    const print = log[level];
    log[level] = (message, options) => print(`[${name}] ${message}`, options);
  }
  return log;
}

async function start(item) {
  const { name, configFile, port, output } = item;
  const customLogger = logger(name);
  const options = { host: 'localhost', port, strictPort: true };
  if (development) {
    const watch = { ignored: ['**/.preview/**', '**/dist-site/**', '**/e2e/screenshots/**'] };
    const server = await createServer({ configFile, customLogger, cacheDir: `node_modules/.vite-${name}`, server: { ...options, watch } });
    servers.push(server);
    await server.listen();
  } else {
    // Keep preview assets stable while the browser tests rebuild dist and dist-site.
    const outDir = mode === 'preview' ? '.preview/' + name : output;
    await build({ configFile, build: { outDir }, logLevel: 'warn' });
    if (mode === 'verify') return;
    const headers = parseHeaders(await readFile(`${outDir}/_headers`, 'utf8'));
    const server = await preview({
      configFile: false, customLogger, appType: 'mpa', build: { outDir },
      // Avoid Vary: Origin on same-origin resources in the offline cache.
      preview: { ...options, cors: false, headers },
    });
    servers.push(server);
  }
  customLogger.info(origin(item));
}

try {
  for (const item of targets) if (!target || target === item.name) await start(item);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  await stop();
  console.error(error.message);
  process.exitCode = 1;
}
