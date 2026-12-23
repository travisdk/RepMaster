import type { CallbackResult } from './auth';

/** The address Lichess sends the Android app back to after a sign-in. The app registers this scheme. */
export const APP_REDIRECT_URI = 'dk.henrikjuhl.repmaster://oauth';
/** Opening this address makes the Android app run the self-test of its bundled engine and log the result. */
export const SELFTEST_LINK = 'dk.henrikjuhl.repmaster://selftest';

/** The answer of a sign-in in a link the app was opened with; undefined for any other link. */
export function parseCallback(url: string): CallbackResult | undefined {
  if (url !== APP_REDIRECT_URI && !url.startsWith(`${APP_REDIRECT_URI}?`) && !url.startsWith(`${APP_REDIRECT_URI}/?`)) return undefined;
  const params = new URLSearchParams(url.includes('?') ? url.slice(url.indexOf('?') + 1) : '');
  const value = (name: string) => params.get(name) ?? undefined;
  return { code: value('code'), state: value('state'), error: value('error') };
}
