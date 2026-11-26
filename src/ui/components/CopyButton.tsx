import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { fastFingerprint } from '../../core/crypto/crypto.ts';
import { useClipboardUiStatus } from '../context/ClipboardUiContext.tsx';

interface CopyButtonProps {
  secret: string;
  onCopy: (secret: string) => void;
  label?: string;
  copiedLabel?: string;
  title?: string;
  variant?: 'icon' | 'pill' | 'primary';
  className?: string;
}

const RING_RADIUS = 9;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Tactile Copy button with morphing Copy -> Checkmark icon and live SVG circular
 * countdown ring synced to SafeClipboardManager auto-clear progress.
 */
export const CopyButton: React.FC<CopyButtonProps> = ({
  secret,
  onCopy,
  label,
  copiedLabel,
  title,
  variant = 'icon',
  className = '',
}) => {
  const [justCopied, setJustCopied] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clipStatus = useClipboardUiStatus();

  const secretFp = useMemo(() => (secret ? fastFingerprint(secret) : ''), [secret]);
  const isCountingDown =
    Boolean(clipStatus) &&
    clipStatus!.fingerprint === secretFp &&
    clipStatus!.remainingMs > 0 &&
    clipStatus!.totalMs > 0;

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!secret) return;
    onCopy(secret);
    setJustCopied(true);
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => setJustCopied(false), 1800);
  };

  const ratio = isCountingDown ? Math.max(0, Math.min(1, clipStatus!.remainingMs / clipStatus!.totalMs)) : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);
  const secLeft = isCountingDown ? Math.ceil(clipStatus!.remainingMs / 1000) : 0;
  const showChecked = justCopied || isCountingDown;

  const baseCls =
    variant === 'primary'
      ? 'flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-semibold text-sm shadow-md shadow-purple-600/25'
      : variant === 'pill'
      ? 'py-2 px-3 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-200 flex items-center justify-center gap-1.5'
      : 'p-2 rounded-xl text-purple-600 dark:text-purple-300 hover:text-purple-800 dark:hover:text-white hover:bg-purple-100/80 dark:hover:bg-purple-600/25';

  return (
    <button
      type="button"
      onClick={handleClick}
      title={title || label}
      aria-label={title || label || 'Copy'}
      className={`vc-tactile relative overflow-hidden ${baseCls} ${
        showChecked && variant !== 'primary'
          ? '!text-emerald-600 dark:!text-emerald-300 !border-emerald-300/60 dark:!border-emerald-500/40'
          : ''
      } ${className}`}
    >
      <span className="relative inline-flex items-center justify-center w-5 h-5 shrink-0">
        {isCountingDown && (
          <svg
            className="absolute inset-0 w-5 h-5 -rotate-90 pointer-events-none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r={RING_RADIUS}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.22"
              strokeWidth="2.2"
            />
            <circle
              cx="12"
              cy="12"
              r={RING_RADIUS}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 0.35s linear' }}
            />
          </svg>
        )}

        <AnimatePresence mode="wait" initial={false}>
          {showChecked ? (
            <motion.span
              key="check"
              initial={{ scale: 0.45, opacity: 0, rotate: -25 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              exit={{ scale: 0.5, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 520, damping: 24 }}
              className="inline-flex items-center justify-center"
            >
              <Check className={isCountingDown ? 'w-3 h-3 stroke-[3]' : 'w-4 h-4 stroke-[2.75]'} />
            </motion.span>
          ) : (
            <motion.span
              key="copy"
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.14 }}
              className="inline-flex items-center justify-center"
            >
              <Copy className="w-4 h-4" />
            </motion.span>
          )}
        </AnimatePresence>
      </span>

      {(label || isCountingDown) && (
        <span className="font-semibold flex items-center gap-1.5">
          {label && <span>{justCopied && copiedLabel ? copiedLabel : label}</span>}
          {isCountingDown && (
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-md bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 tabular-nums">
              {secLeft}s
            </span>
          )}
        </span>
      )}
    </button>
  );
};
