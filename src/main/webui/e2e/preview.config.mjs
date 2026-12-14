import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Preview must enforce the exact headers produced for deployment.
import { parseHeaders } from "../security/parse.mjs";
const headers = parseHeaders(readFileSync("dist/_headers", "utf8"));
export default defineConfig({ preview: { cors: false, headers } });
