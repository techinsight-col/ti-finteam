import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { createApp, getOpenApiDocument } from '../src/app';

const target = fileURLToPath(new URL('../../../openapi.yaml', import.meta.url));
const document = getOpenApiDocument(createApp());

await writeFile(target, stringify(document, { lineWidth: 0 }), 'utf8');
console.log(`openapi.yaml generado en ${target}`);
