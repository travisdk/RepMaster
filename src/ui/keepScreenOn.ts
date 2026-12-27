/**
 * Keeps the screen on while something the user started is running: the web view's wake lock where it has one, otherwise
 * the Android window's own "keep screen on" (MainActivity.kt). Neither needs a permission.
 */
let holders = 0;
let lock: { release(): Promise<void> } | undefined;

async function apply() {
  const native = window.RepMasterAndroid?.keepScreenOn;
  // Android's web view often has the wake lock only in name, so the window's own flag is used there
  if (native) return window.RepMasterAndroid!.keepScreenOn!(holders > 0);
  if (holders > 0 && !lock && document.visibilityState === 'visible') {
    const got = await navigator.wakeLock?.request('screen').catch(() => undefined);
    if (!got) return;
    got.addEventListener?.('release', () => lock === got && (lock = undefined));
    if (holders > 0 && !lock) lock = got;
    else await got.release();
  } else if (holders === 0 && lock) {
    const old = lock;
    lock = undefined;
    await old.release().catch(() => undefined);
  }
}

const again = () => void (document.visibilityState === 'visible' && holders > 0 && apply());

/** Returns the function that lets go (calling it again does nothing). */
export function keepScreenOn(): () => void {
  // the browser drops the lock when the page is hidden
  if (holders++ === 0) document.addEventListener('visibilitychange', again);
  void apply();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--holders === 0) document.removeEventListener('visibilitychange', again);
    void apply();
  };
}
