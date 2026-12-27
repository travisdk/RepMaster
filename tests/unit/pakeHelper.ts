/**
 * Pairing's key exchange for the tests: the app's own Rust code (src-tauri/pake, RustCrypto's spake2), built as a small
 * program and spoken to over lines of text. Needs cargo. Used by the unit tests and by Playwright.
 */
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Pake } from '../../src/core/sync/crypto';

const manifest = resolve('src-tauri/pake/Cargo.toml');
const target = resolve('src-tauri/target/pake');
// built when a test file is loaded, so that the first compilation is not part of any test's time
execFileSync('cargo', ['build', '--quiet', '--locked', '--manifest-path', manifest, '--target-dir', target], { stdio: 'inherit' });
const program = resolve(target, 'debug', process.platform === 'win32' ? 'repmaster-pake.exe' : 'repmaster-pake');

let child: ChildProcessWithoutNullStreams | undefined;
const waiting: ((line: string) => void)[] = [];

/** One line there, one line back; answers come in the order asked. */
function ask(line: string): Promise<string> {
  if (!child) {
    child = spawn(program);
    createInterface({ input: child.stdout }).on('line', (answer) => {
      waiting.shift()?.(answer);
      if (!waiting.length) idle(true);
    });
  }
  idle(false);
  return new Promise((done) => {
    waiting.push(done);
    child!.stdin.write(`${line}\n`);
  });
}

/** The program must not keep the test process alive when nothing is asked of it. */
function idle(yes: boolean): void {
  for (const handle of [child, child?.stdin, child?.stdout, child?.stderr] as unknown as { ref(): void; unref(): void }[]) handle?.[yes ? 'unref' : 'ref']();
}

const hexText = (s: string) => Buffer.from(s, 'utf8').toString('hex');

export const nodePake: Pake = {
  async start(side, code, askId, answerId) {
    const [id, message] = (await ask(`start ${side} ${code} ${hexText(askId)} ${hexText(answerId)}`)).split(' ');
    return { id: Number(id), message: message! };
  },
  async finish(id, theirs) {
    // a message with a space or a line break must not become two
    const [ok, value] = (await ask(`finish ${id} ${/^[0-9a-f]+$/.test(theirs) ? theirs : '-'}`)).split(' ');
    if (ok !== 'ok') throw new Error('the key exchange was refused');
    return value!;
  },
};
