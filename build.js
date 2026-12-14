import { copyFile, cp, mkdir } from 'node:fs/promises';

// Serve only static assets; no dependency fetches while handling keys.
await mkdir('dist', { recursive: true });
await cp('src', 'dist', { recursive: true });
await copyFile('node_modules/openpgp/dist/openpgp.min.mjs', 'dist/openpgp.min.mjs');
await copyFile('node_modules/openpgp/LICENSE', 'dist/openpgp.LICENSE');
