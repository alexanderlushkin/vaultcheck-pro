import React, { createContext, useContext } from 'react';

export interface ActiveClipboardStatus {
  /** Salted fastFingerprint of the copied secret (never stores plaintext in context state). */
  fingerprint: string;
  remainingMs: number;
  totalMs: number;
}

const ClipboardUiContext = createContext<ActiveClipboardStatus | null>(null);

export const ClipboardUiProvider: React.FC<{
  value: ActiveClipboardStatus | null;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <ClipboardUiContext.Provider value={value}>{children}</ClipboardUiContext.Provider>
);

export function useClipboardUiStatus(): ActiveClipboardStatus | null {
  return useContext(ClipboardUiContext);
}
