// Stage 0: Zero-Telemetry & Local Diagnostics
// Purely in-memory session event telemetry.
// Zero plaintext passwords, zero PII, zero network tracking.

import { generateSecureHex } from '../core/crypto/crypto.ts';

export interface DiagnosticEvent {
  id: string;
  timestamp: number;
  type:
    | 'SESSION_START'
    | 'ANALYZE_PASSWORD'
    | 'APPLY_BOOSTER'
    | 'BREACH_CHECK_COMPLETED'
    | 'PASSWORD_GENERATED'
    | 'VAULT_AUDITED'
    | 'SIMULATOR_RUN'
    | 'PASSKEY_CEREMONY'
    | 'EXPORT_CERTIFICATE'
    | 'KEYBOARD_NAV_USED'
    | 'BENCHMARK_RUN';
  metadata: {
    length?: number;
    entropy?: number;
    strengthLevel?: number;
    breachStatus?: string;
    breachSource?: string;
    durationMs?: number;
    generatorType?: string;
    vaultEntriesCount?: number;
    vaultScore?: string;
    attackMethod?: string;
    hashProfile?: string;
    ceremonyType?: string;
    isPassphrase?: boolean;
    hasContextData?: boolean;
    leakCount?: number;
    workerMode?: string;
  };
}

export interface SessionDiagnostics {
  sessionId: string;
  startedAt: string;
  totalEvents: number;
  hypotheses: {
    boosterApplied: boolean;
    breachEncountered: boolean;
    breachResolvedWithin2Min: boolean;
    keyboardOnlyNavDetected: boolean;
  };
  eventCounts: Record<string, number>;
  events: DiagnosticEvent[];
}

let sessionId = 'session_' + generateSecureHex(4);
let sessionStartTime = Date.now();
const localEvents: DiagnosticEvent[] = [];

let firstBreachTime: number | null = null;
let passwordChangedAfterBreach = false;
let boosterUsed = false;
let keyboardNavUsed = false;
let lastKeyboardLogTime = 0;

export const ZeroTelemetry = {
  log(type: DiagnosticEvent['type'], metadata: DiagnosticEvent['metadata'] = {}): void {
    const now = Date.now();

    // Throttle noisy keyboard navigation events (record at most once every 30s so ring buffer stays clean)
    if (type === 'KEYBOARD_NAV_USED') {
      keyboardNavUsed = true;
      if (now - lastKeyboardLogTime < 30000) return;
      lastKeyboardLogTime = now;
    }

    const event: DiagnosticEvent = {
      id: 'evt_' + generateSecureHex(4),
      timestamp: now,
      type,
      metadata
    };

    if (type === 'APPLY_BOOSTER') {
      boosterUsed = true;
    }

    if (type === 'BREACH_CHECK_COMPLETED' && metadata.breachStatus === 'found') {
      if (!firstBreachTime) firstBreachTime = now;
    }

    if (firstBreachTime && (type === 'ANALYZE_PASSWORD' || type === 'PASSWORD_GENERATED' || type === 'APPLY_BOOSTER')) {
      if (
        type === 'APPLY_BOOSTER' ||
        metadata.breachStatus === 'clean' ||
        (metadata.strengthLevel !== undefined && metadata.strengthLevel >= 5)
      ) {
        if (now - firstBreachTime <= 120000) {
          passwordChangedAfterBreach = true;
        }
      }
    }

    localEvents.push(event);
    if (localEvents.length > 200) localEvents.shift();
  },

  getDiagnostics(): SessionDiagnostics {
    const eventCounts: Record<string, number> = {};
    for (const evt of localEvents) {
      eventCounts[evt.type] = (eventCounts[evt.type] || 0) + 1;
    }
    return {
      sessionId,
      startedAt: new Date(sessionStartTime).toISOString(),
      totalEvents: localEvents.length,
      hypotheses: {
        boosterApplied: boosterUsed,
        breachEncountered: firstBreachTime !== null,
        breachResolvedWithin2Min: passwordChangedAfterBreach,
        keyboardOnlyNavDetected: keyboardNavUsed
      },
      eventCounts,
      events: [...localEvents]
    };
  },

  reset(): void {
    sessionId = 'session_' + generateSecureHex(4);
    sessionStartTime = Date.now();
    localEvents.length = 0;
    firstBreachTime = null;
    passwordChangedAfterBreach = false;
    boosterUsed = false;
    keyboardNavUsed = false;
    lastKeyboardLogTime = 0;
    this.log('SESSION_START');
  },

  exportJSON(): string {
    return JSON.stringify(this.getDiagnostics(), null, 2);
  },

  downloadDiagnostics(): void {
    const json = this.exportJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vaultcheck-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
};

// Log session start immediately
ZeroTelemetry.log('SESSION_START');
