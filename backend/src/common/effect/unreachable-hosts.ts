import type { HttpClientError } from 'effect/http';

/** How long a host that did not answer is left alone. */
export const UNREACHABLE_FOR_MS = 10 * 60 * 1000;

/**
 * True when nothing answered: the timeout ran out, or the request never got a
 * response (refused, no DNS, reset). A status code, even 404 or 503, is an answer.
 */
export const isNoAnswer = (error: { readonly _tag: string }): boolean =>
  error._tag === 'TimeoutError' ||
  (error._tag === 'HttpClientError' && !(error as HttpClientError.HttpClientError).response);

/**
 * Hosts that did not answer, and until when they are skipped. On a server whose
 * firewall drops outgoing packets every request waits out its whole timeout, and
 * a page that asks an outside host on load would wait again on every visit.
 * After one silent attempt the host is skipped for `forMs`; the caller falls
 * back to what it has stored.
 */
export class UnreachableHosts {
  private readonly until = new Map<string, number>();

  /** `siteOf` folds hosts that stand or fall together (a provider's per-day subdomains) into one. */
  constructor(
    private readonly forMs = UNREACHABLE_FOR_MS,
    private readonly siteOf: (host: string) => string = host => host,
  ) {}

  skips(url: string): boolean {
    const host = this.siteOf(new URL(url).host);
    const until = this.until.get(host);
    if (until === undefined) return false;
    if (until > Date.now()) return true;
    this.until.delete(host);
    return false;
  }

  /** Remembers the host when `error` means it did not answer at all. */
  failed(url: string, error: { readonly _tag: string }): void {
    if (isNoAnswer(error)) this.noAnswer(url);
  }

  /** Remembers the host: the caller already knows nothing answered. */
  noAnswer(url: string): void {
    this.until.set(this.siteOf(new URL(url).host), Date.now() + this.forMs);
  }
}
