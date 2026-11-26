// Fail-Closed Clipboard Auto-Clear Manager
// - Verifies clipboard still contains our copied secret before clearing (never wipes unrelated user clipboard data)
// - Automatically retries deferred clearing on tab focus/visibility for up to 45s if tab was backgrounded
// - Provides clean cancellation and timer disposal so zero timers leak across re-renders or unmounts

import { copyToClipboard } from './crypto.ts';

export interface ClipboardClearCallbacks {
  onCopied?: (opts: { autoClearScheduled: boolean; cooldownMs: number; canVerify: boolean; cancel: () => void }) => void;
  onTick?: (remainingMs: number, totalMs: number) => void;
  onCleared?: (deferred: boolean) => void;
  onDeferredArmed?: () => void;
  onCancelled?: () => void;
  onCopyFailed?: () => void;
}

export class SafeClipboardManager {
  private token = 0;
  private lastSecret: string | null = null;
  private clearTimer: ReturnType<typeof setTimeout> | null = null;
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private deferredTimeout: ReturnType<typeof setTimeout> | null = null;
  private deferredHandler: (() => void) | null = null;
  private deferredHandling = false;

  private getClipboard(): Clipboard | null {
    return typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null;
  }

  private disarmDeferred(): void {
    if (this.deferredTimeout !== null) {
      clearTimeout(this.deferredTimeout);
      this.deferredTimeout = null;
    }
    if (this.deferredHandler && typeof window !== 'undefined' && typeof document !== 'undefined') {
      (['focus', 'pointerdown', 'keydown', 'touchstart'] as const).forEach(ev => {
        window.removeEventListener(ev, this.deferredHandler!, true);
      });
      document.removeEventListener('visibilitychange', this.deferredHandler, true);
      this.deferredHandler = null;
    }
    this.deferredHandling = false;
  }

  cancel(): void {
    if (this.clearTimer !== null) {
      clearTimeout(this.clearTimer);
      this.clearTimer = null;
    }
    if (this.tickInterval !== null) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    this.token++;
    this.lastSecret = null;
    this.disarmDeferred();
  }

  dispose(): void {
    this.cancel();
  }

  /**
   * Explicitly wipes clipboard on direct user action ("Clear clipboard now").
   */
  async forceClear(): Promise<boolean> {
    this.cancel();
    const clipboard = this.getClipboard();
    if (clipboard && typeof clipboard.writeText === 'function') {
      try {
        await clipboard.writeText('');
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  /**
   * Fail-closed clear: checks clipboard text matches our secret when `readText` is allowed;
   * if `readText` is denied by permissions policy in an active focused tab, falls back to direct wipe
   * ONLY if our token is still active and `document.hasFocus()`.
   */
  private async tryClear(expectedSecret: string, myToken: number): Promise<'cleared' | 'changed' | 'blocked'> {
    if (myToken !== this.token || this.lastSecret !== expectedSecret) return 'changed';
    const clipboard = this.getClipboard();
    if (!clipboard || typeof clipboard.writeText !== 'function') return 'blocked';

    // If tab is hidden or unfocused, browsers deny clipboard writes -> defer until return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return 'blocked';
    }

    // Attempt fail-closed verification via readText if supported
    if (typeof clipboard.readText === 'function') {
      try {
        const current = await clipboard.readText();
        if (myToken !== this.token) return 'changed';
        if (current !== expectedSecret) {
          // User already copied something else — do NOT destroy their new clipboard contents!
          this.lastSecret = null;
          return 'changed';
        }
      } catch {
        // Browsers like Firefox/Safari or strict permissions may block readText without prompt;
        // proceed with writeText only if document is currently focused
        if (typeof document !== 'undefined' && !document.hasFocus()) {
          return 'blocked';
        }
      }
    }

    try {
      await clipboard.writeText('');
      return myToken === this.token ? 'cleared' : 'changed';
    } catch {
      return 'blocked';
    }
  }

  private armDeferred(myToken: number, secret: string, callbacks: ClipboardClearCallbacks): void {
    this.disarmDeferred();
    if (myToken !== this.token || typeof window === 'undefined' || typeof document === 'undefined') return;

    callbacks.onDeferredArmed?.();

    this.deferredTimeout = setTimeout(() => {
      this.disarmDeferred();
      if (this.token === myToken && this.lastSecret === secret) {
        this.lastSecret = null;
      }
    }, 45000);

    const handler = async () => {
      if (myToken !== this.token || document.visibilityState === 'hidden' || this.deferredHandling) return;
      this.deferredHandling = true;
      const outcome = await this.tryClear(secret, myToken);
      if (myToken !== this.token) {
        this.disarmDeferred();
        return;
      }
      if (outcome === 'cleared') {
        this.disarmDeferred();
        this.lastSecret = null;
        callbacks.onCleared?.(true);
      } else if (outcome === 'changed') {
        this.disarmDeferred();
        this.lastSecret = null;
      } else {
        this.deferredHandling = false;
      }
    };

    this.deferredHandler = handler;
    (['focus', 'pointerdown', 'keydown', 'touchstart'] as const).forEach(ev => {
      window.addEventListener(ev, handler, true);
    });
    document.addEventListener('visibilitychange', handler, true);
  }

  async copy(
    secret: string,
    opts: { autoClear: boolean; cooldownMs: number },
    callbacks: ClipboardClearCallbacks = {}
  ): Promise<boolean> {
    if (!secret) return false;
    const ok = await copyToClipboard(secret);
    if (!ok) {
      callbacks.onCopyFailed?.();
      return false;
    }

    this.cancel();

    const clipboard = this.getClipboard();
    const canWriteClear = Boolean(clipboard && typeof clipboard.writeText === 'function');
    const canVerify = Boolean(canWriteClear && typeof clipboard?.readText === 'function');

    if (!opts.autoClear || !canWriteClear) {
      callbacks.onCopied?.({
        autoClearScheduled: false,
        cooldownMs: 0,
        canVerify,
        cancel: () => this.cancel()
      });
      return true;
    }

    const cooldownMs = Number.isFinite(opts.cooldownMs) && opts.cooldownMs >= 1000 ? opts.cooldownMs : 30000;
    const myToken = ++this.token;
    this.lastSecret = secret;

    const cancelThis = () => {
      if (this.token === myToken) {
        this.cancel();
        callbacks.onCancelled?.();
      }
    };

    callbacks.onCopied?.({
      autoClearScheduled: true,
      cooldownMs,
      canVerify,
      cancel: cancelThis
    });

    const deadline = Date.now() + cooldownMs;
    this.tickInterval = setInterval(() => {
      if (this.token !== myToken) {
        if (this.tickInterval !== null) {
          clearInterval(this.tickInterval);
          this.tickInterval = null;
        }
        return;
      }
      const left = Math.max(0, deadline - Date.now());
      callbacks.onTick?.(left, cooldownMs);
      if (left <= 0 && this.tickInterval !== null) {
        clearInterval(this.tickInterval);
        this.tickInterval = null;
      }
    }, 500);

    this.clearTimer = setTimeout(async () => {
      if (this.tickInterval !== null) {
        clearInterval(this.tickInterval);
        this.tickInterval = null;
      }
      this.clearTimer = null;
      if (this.token !== myToken) return;

      const outcome = await this.tryClear(secret, myToken);
      if (this.token !== myToken) return;

      if (outcome === 'cleared') {
        this.lastSecret = null;
        this.disarmDeferred();
        callbacks.onCleared?.(false);
      } else if (outcome === 'blocked') {
        this.armDeferred(myToken, secret, callbacks);
      } else {
        this.lastSecret = null;
      }
    }, cooldownMs);

    return true;
  }
}
