/// <reference types="node" />
// Downloads the small English Vosk model (~41 MB) and repacks it as the gzipped tar vosk-browser loads:
// one top-level model folder (the library strips it on extract). Expo web serves public/ at the site
// root, so the app fetches it from /models/<name>.tar.gz. The archive is gitignored.
// Run: npm run fetch-model   (skips if the archive is already there)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const NAME = 'vosk-model-small-en-us-0.15';
const SOURCE = `https://alphacephei.com/vosk/models/${NAME}.zip`;
const OUT = resolve(__dirname, '..', 'public', 'models', `${NAME}.tar.gz`);
// bsdtar reads zip and writes .tar.gz. Windows 10+ ships it as System32\tar.exe (Git Bash's `tar` is GNU
// tar, which can't read zip); macOS ships it as `tar`.
const TAR =
  process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

async function main() {
  if (existsSync(OUT)) {
    console.log(`${OUT} already present, skipping.`);
    return;
  }
  const work = mkdtempSync(join(tmpdir(), 'vosk-model-'));
  try {
    console.log(`Downloading ${SOURCE} ...`);
    const res = await fetch(SOURCE);
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    const zip = join(work, `${NAME}.zip`);
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));

    execFileSync(TAR, ['-xf', zip, '-C', work], { stdio: 'inherit' });
    mkdirSync(dirname(OUT), { recursive: true });
    const partial = `${OUT}.partial`; // so an interrupted run is not mistaken for a finished one
    execFileSync(TAR, ['-czf', partial, '-C', work, NAME], { stdio: 'inherit' });
    renameSync(partial, OUT);
    console.log(`Wrote ${OUT}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
