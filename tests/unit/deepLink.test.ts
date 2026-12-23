import { describe, expect, it } from 'vitest';
import { APP_REDIRECT_URI, SELFTEST_LINK, parseCallback } from '../../src/core/deepLink';

describe('the link back from a sign-in in the Android app', () => {
  it('gives the code and the state', () => {
    expect(parseCallback(`${APP_REDIRECT_URI}?code=abc&state=xyz`)).toEqual({ code: 'abc', state: 'xyz', error: undefined });
  });
  it('gives the refusal', () => {
    expect(parseCallback(`${APP_REDIRECT_URI}?error=access_denied&state=xyz`)?.error).toBe('access_denied');
  });
  it('is not confused by other links', () => {
    expect(parseCallback(SELFTEST_LINK)).toBeUndefined();
    expect(parseCallback(`${APP_REDIRECT_URI}-other?code=abc`)).toBeUndefined();
    expect(parseCallback('https://lichess.org/?code=abc')).toBeUndefined();
  });
});
