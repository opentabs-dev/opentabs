/** Sessions without open streams or requests expire after 30 minutes of inactivity. */
export const SESSION_IDLE_MS = 30 * 60_000;
export const SESSION_SWEEP_MS = 60_000;

export class SessionActivity {
  private active = 0;
  private lastUsed = Date.now();

  begin(): () => void {
    this.active++;
    return () => {
      this.active--;
      this.lastUsed = Date.now();
    };
  }

  expired(now: number): boolean {
    return this.active === 0 && now - this.lastUsed >= SESSION_IDLE_MS;
  }
}
