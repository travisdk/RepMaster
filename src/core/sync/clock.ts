/**
 * Hybrid logical clock. A stamp is "milliseconds-counter-device" in fixed widths, so that stamps compare as text.
 * The clock never goes back, and it moves past every stamp it has seen: a change made after another device's change
 * was received is newer than it, even when this device's clock is wrong. Only changes made without knowing of each
 * other are ordered by the devices' own clocks.
 */

const MS_WIDTH = 13;
const COUNT_WIDTH = 6;

export const stampOf = (ms: number, counter: number, device: string): string =>
  `${String(Math.max(0, Math.floor(ms))).padStart(MS_WIDTH, '0')}-${String(counter).padStart(COUNT_WIDTH, '0')}-${device}`;

export const STAMP_PATTERN = /^\d{13}-\d{6}-[0-9a-z-]+$/;

export class Clock {
  private ms = 0;
  private counter = 0;

  /** `last` is the stamp the clock ended on ('' for a new clock). */
  constructor(
    private readonly device: string,
    last: string,
  ) {
    this.see(last);
  }

  /** Move past a stamp made here or on another device. */
  see(stamp: string): void {
    if (!stamp) return;
    const ms = Number(stamp.slice(0, MS_WIDTH));
    const counter = Number(stamp.slice(MS_WIDTH + 1, MS_WIDTH + 1 + COUNT_WIDTH));
    if (ms > this.ms || (ms === this.ms && counter > this.counter)) {
      this.ms = ms;
      this.counter = counter;
    }
  }

  /** A stamp newer than every stamp made or seen so far. */
  next(now: number): string {
    if (now > this.ms) {
      this.ms = Math.floor(now);
      this.counter = 0;
    } else if (++this.counter >= 10 ** COUNT_WIDTH) {
      this.ms++;
      this.counter = 0;
    }
    return this.last();
  }

  last(): string {
    return stampOf(this.ms, this.counter, this.device);
  }
}
