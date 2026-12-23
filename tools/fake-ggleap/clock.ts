/** The fake's own time. It runs like the real clock, or stands still while frozen. */
export class Clock {
  private frozenAt: number | null = null;
  private offset = 0;

  constructor(private readonly startAt?: string) {
    this.reset();
  }

  now(): number {
    return this.frozenAt ?? Date.now() + this.offset;
  }

  get frozen(): boolean {
    return this.frozenAt !== null;
  }

  set(time: number): void {
    if (this.frozen) this.frozenAt = time;
    else this.offset = time - Date.now();
  }

  freeze(frozen: boolean): void {
    const now = this.now();
    this.frozenAt = frozen ? now : null;
    this.offset = now - Date.now();
  }

  /** Back to the starting time (frozen), or to the real time when none was given. */
  reset(): void {
    this.offset = 0;
    this.frozenAt = this.startAt === undefined ? null : Date.parse(this.startAt);
  }
}
