import { SELFTEST_LINK } from '../core/deepLink';
import { UciEngine, playUci } from '../core/engine';
import { isAndroidApp } from './platform';
import { WorkerTransport } from './stockfishWorker';

const MATE_IN_ONE = '6k1/5ppp/8/8/8/8/5PPP/RR4K1 w - - 0 1';

async function selftest(): Promise<{ ok: boolean; report: string }> {
  const started = performance.now();
  let ok = false;
  let report: string;
  try {
    const engine = new UciEngine(new WorkerTransport());
    const a = await engine.analyse(MATE_IN_ONE, { depth: 8 });
    const best = a.lines[0];
    ok = best?.score.mate === 1 && !!best && !!playUci(MATE_IN_ONE, best.move);
    report = `bestmove=${best?.move} mate=${best?.score.mate} ms=${Math.round(performance.now() - started)} crossOriginIsolated=${String(window.crossOriginIsolated)} sab=${typeof SharedArrayBuffer} ua=${navigator.userAgent}`;
    engine.dispose();
  } catch (e) {
    report = `error=${e instanceof Error ? e.message : String(e)} ua=${navigator.userAgent}`;
  }
  return { ok, report };
}

/**
 * The Android app has no command line: the self-test is asked for with a link
 * (`adb shell am start -a android.intent.action.VIEW -d dk.henrikjuhl.repmaster://selftest`), the result goes to the
 * log of the web view, and the app carries on.
 */
async function listenForSelftestLink(): Promise<void> {
  const { getCurrent, onOpenUrl } = await import('@tauri-apps/plugin-deep-link');
  const run = async (urls: string[] | null) => {
    if (!urls?.some((url) => url === SELFTEST_LINK)) return;
    const { ok, report } = await selftest();
    console.log(`ENGINE-SELFTEST ${ok ? 'OK' : 'FAIL'} ${report}`);
  };
  await onOpenUrl((urls) => void run(urls));
  void run(await getCurrent());
}

/**
 * `repmaster --engine-selftest` (desktop app only): run the bundled engine on a mate in one, report, exit.
 * Returns true when it took over (the process exits afterwards).
 */
export async function runEngineSelftestIfRequested(): Promise<boolean> {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
  if (!internals) return false;
  if (isAndroidApp()) {
    void listenForSelftestLink().catch((e) => console.error('Could not listen for links', e));
    return false;
  }
  if (!(await internals.invoke('selftest_requested'))) return false;
  const { ok, report } = await selftest();
  await internals.invoke('selftest_done', { ok, report });
  return true;
}
