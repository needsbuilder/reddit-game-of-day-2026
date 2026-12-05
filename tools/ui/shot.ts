// Screenshot a local HTML file at a fixed viewport with headless Chrome.
//
//   node tools/ui/shot.ts <file.html> <out.png> [--w 390] [--h 844] [--scale 2] [--hash state]
//
// --hash appends #state to the URL so one HTML file can show several states.

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const args = process.argv.slice(2);
const [htmlArg, outArg] = args;
if (!htmlArg || !outArg) {
  console.error('usage: node tools/ui/shot.ts <file.html> <out.png> [--w 390] [--h 844] [--scale 2] [--hash state]');
  process.exit(1);
}
const flag = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const hash = flag('--hash', '');
const url = pathToFileURL(resolve(htmlArg)).href + (hash ? `#${hash}` : '');
execFileSync(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--allow-file-access-from-files',
    '--virtual-time-budget=3000',
    `--force-device-scale-factor=${flag('--scale', '2')}`,
    `--window-size=${flag('--w', '390')},${flag('--h', '844')}`,
    `--screenshot=${resolve(outArg)}`,
    url,
  ],
  { stdio: 'ignore', timeout: 120_000 }
);
console.log(`wrote ${resolve(outArg)}`);
