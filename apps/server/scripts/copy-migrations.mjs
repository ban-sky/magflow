import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'dist/db/migrations');

mkdirSync(target, { recursive: true });
cpSync(join(root, 'src/db/migrations'), target, { recursive: true });

console.log(`copied migrations -> ${target}`);
