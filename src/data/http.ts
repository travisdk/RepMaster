import { OfflineError } from '../core/lichess';
import type { HttpClient, HttpResponse } from '../core/lichess';
import { isTauri } from './drivers';

const USER_AGENT = 'RepMaster/1.0 (open source chess opening trainer)';

/** HTTP for Lichess calls: Tauri's HTTP plugin on desktop (no CORS, real User-Agent), fetch in a browser. */
export function createHttp(): HttpClient {
  return {
    async request(method, url, headers = {}, body, signal): Promise<HttpResponse> {
      // a request that fails without any answer means there is no connection
      const send = async () => {
        if (isTauri()) {
          const { fetch } = await import('@tauri-apps/plugin-http');
          return fetch(url, { method, body, signal, headers: { 'User-Agent': USER_AGENT, ...headers } });
        }
        return fetch(url, { method, headers, body, signal });
      };
      const r = await send().catch((e: unknown) => {
        throw new OfflineError(e);
      });
      return { status: r.status, headers: r.headers, text: () => r.text() };
    },
  };
}

/** Open a link in the user's own browser. */
export async function openExternal(url: string): Promise<void> {
  if (isTauri()) {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  } else {
    window.open(url, '_blank', 'noopener');
  }
}
