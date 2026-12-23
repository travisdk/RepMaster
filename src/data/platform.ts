import { isTauri } from './drivers';

/** True in the Android app: the Tauri shell in Android's web view. */
export const isAndroidApp = () => isTauri() && /Android/i.test(navigator.userAgent);
