import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDnaBatch } from '../src/script-dna.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const library = resolve(root, 'data/script-dna');
const exportsDir = resolve(root, 'exports');
const [command, input, source] = process.argv.slice(2);
mkdirSync(library, { recursive: true });

if (command === 'import') {
  if (!input) throw new Error('Usage: script:dna import <analysis.json> [research-pack.json]');
  const packPath = source ? resolve(source) : resolve(exportsDir, 'llm-senaryo-arastirma.json');
  const batch = buildDnaBatch(
    JSON.parse(readFileSync(resolve(input), 'utf8')),
    readFileSync(packPath, 'utf8'),
  );
  const path = resolve(library, `${batch.id}.json`);
  if (existsSync(path)) {
    console.log('Already imported:', batch.id);
  } else {
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(batch, null, 2), 'utf8');
    renameSync(temp, path);
    console.log(`Imported ${batch.patterns.length} hypotheses: ${batch.id}`);
  }
} else if (command === 'export' || command === 'status') {
  const batches = readdirSync(library)
    .filter((name) => /^[a-f0-9]{64}\.json$/.test(name))
    .sort()
    .map((name) => JSON.parse(readFileSync(resolve(library, name), 'utf8')));
  const summary = {
    batches: batches.length,
    patterns: batches.reduce((sum, batch) => sum + batch.patterns.length, 0),
  };
  console.log(JSON.stringify(summary, null, 2));
  if (command === 'export') {
    mkdirSync(exportsDir, { recursive: true });
    const path = resolve(exportsDir, 'script-dna-kutuphanesi.json');
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(
      temp,
      JSON.stringify({
        schema: 'hype-radar.script-dna-library.v1',
        createdAt: new Date().toISOString(),
        summary,
        instructions:
          'Compare hypotheses and conflicting evidence; never treat frequency as causation.',
        batches,
      }),
      'utf8',
    );
    renameSync(temp, path);
    console.log(path);
  }
} else {
  console.log('Commands: import <analysis.json> [research-pack.json] | status | export');
}
