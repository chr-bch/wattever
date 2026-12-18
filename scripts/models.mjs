// Downloads the speech models for voice control into ./models (not part of the repository).
// Needs the `unzip` and `tar` commands.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MODELS = [
  { name: 'vosk-model-small-de-0.15', sha256: 'b7e53c90b1f0a38456f4cd62b366ecd58803cd97cd42b06438e2c131713d5e43' },
  { name: 'vosk-model-small-en-us-0.15', sha256: '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498' },
];
const target = join(import.meta.dirname, '..', 'models');
mkdirSync(target, { recursive: true });

for (const { name, sha256 } of MODELS) {
  const file = join(target, `${name}.tar.gz`);
  if (existsSync(file)) {
    console.log(`${name}: already there`);
    continue;
  }
  console.log(`${name}: downloading …`);
  const response = await fetch(`https://alphacephei.com/vosk/models/${name}.zip`);
  if (!response.ok) throw new Error(`${name}: download failed (${response.status})`);
  const zip = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(zip).digest('hex');
  if (actual !== sha256) throw new Error(`${name}: checksum mismatch, got ${actual}`);
  const work = mkdtempSync(join(tmpdir(), 'wattever-model-'));
  try {
    writeFileSync(join(work, 'model.zip'), zip);
    execFileSync('unzip', ['-q', 'model.zip'], { cwd: work });
    // The browser library expects a gzipped tar archive of the model folder
    execFileSync('tar', ['czf', `${file}.tmp`, name], { cwd: work });
    execFileSync('mv', [`${file}.tmp`, file]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  console.log(`${name}: ready`);
}
