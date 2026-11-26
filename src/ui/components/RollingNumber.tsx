import React, { useEffect, useRef } from 'react';
import { useMotionValue, useMotionValueEvent, useSpring } from 'motion/react';

interface RollingNumberProps {
  value: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  className?: string;
}

/**
 * 60/120 FPS spring-interpolated numeric readout.
 * Updates DOM textContent directly via ref so continuous animation triggers ZERO React re-renders.
 */
export const RollingNumber: React.FC<RollingNumberProps> = ({
  value,
  decimals = 1,
  suffix = '',
  prefix = '',
  className = '',
}) => {
  const spanRef = useRef<HTMLSpanElement>(null);
  const mv = useMotionValue(value);
  const spring = useSpring(mv, { stiffness: 170, damping: 24, mass: 0.7 });

  const format = (num: number) => {
    if (!Number.isFinite(num)) return `${prefix}0${suffix}`;
    const fixed = decimals > 0 ? num.toFixed(decimals) : Math.round(num).toLocaleString();
    return `${prefix}${fixed}${suffix}`;
  };

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      if (spanRef.current) spanRef.current.textContent = format(value);
      mv.jump(value);
      return;
    }
    mv.set(value);
  }, [value, decimals, suffix, prefix, mv]);

  useMotionValueEvent(spring, 'change', latest => {
    if (spanRef.current) {
      spanRef.current.textContent = format(latest);
    }
  });

  return (
    <span ref={spanRef} className={`tabular-nums ${className}`}>
      {format(value)}
    </span>
  );
};

interface RollingCounterDigitsProps {
  value: string;
  className?: string;
}

/**
 * Vertical slot-drum counter for digital attack telemetry (hashes/s, ETA, hashes tested).
 * Animates each numeric character through a vertical translateY transition on GPU.
 */
export const RollingCounterDigits: React.FC<RollingCounterDigitsProps> = ({
  value,
  className = '',
}) => {
  const chars = Array.from(value);
  return (
    <span className={`inline-flex items-baseline font-mono tabular-nums ${className}`} aria-label={value}>
      {chars.map((ch, idx) => {
        const isDigit = ch >= '0' && ch <= '9';
        if (!isDigit) {
          return (
            <span key={`sep-${idx}-${ch}`} className="inline-block whitespace-pre">
              {ch === ' ' ? '\u00A0' : ch}
            </span>
          );
        }
        const digit = Number(ch);
        return (
          <span
            key={`slot-${chars.length - idx}`}
            className="relative inline-block h-[1.2em] w-[0.64em] overflow-hidden align-bottom"
          >
            <span
              className="flex flex-col items-center leading-[1.2em] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform"
              style={{ transform: `translate3d(0, -${digit * 10}%, 0)` }}
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => (
                <span key={d} className="h-[1.2em] flex items-center justify-center">
                  {d}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
};
