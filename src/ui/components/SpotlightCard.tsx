import React, { useCallback, useRef } from 'react';

export type SpotlightTone = 'default' | 'purple' | 'emerald' | 'danger' | 'cyber';

interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: SpotlightTone;
  spotlightColor?: string;
}

const TONE_CLASSES: Record<SpotlightTone, string> = {
  default:
    'bg-white/85 dark:bg-slate-900/70 border-slate-200/90 dark:border-slate-700/50',
  purple:
    'bg-purple-50/75 dark:bg-slate-900/75 dark:bg-gradient-to-br dark:from-purple-950/45 dark:via-slate-900/80 dark:to-indigo-950/45 border-purple-200 dark:border-purple-500/30',
  emerald:
    'bg-emerald-50/75 dark:bg-slate-900/75 dark:bg-gradient-to-br dark:from-emerald-950/35 dark:via-slate-900/80 dark:to-teal-950/35 border-emerald-200 dark:border-emerald-500/30',
  danger:
    'bg-red-50/80 dark:bg-slate-900/75 dark:bg-gradient-to-br dark:from-red-950/40 dark:via-slate-900/80 dark:to-rose-950/35 border-red-200 dark:border-red-500/35',
  cyber:
    'bg-slate-50/90 dark:bg-slate-900/75 dark:bg-gradient-to-br dark:from-purple-950/40 dark:via-slate-900/85 dark:to-cyan-950/35 border-slate-200 dark:border-cyan-500/25',
};

const TONE_SPOTLIGHT: Record<SpotlightTone, string> = {
  default: 'rgba(168, 85, 247, 0.14)',
  purple: 'rgba(192, 132, 252, 0.18)',
  emerald: 'rgba(16, 185, 129, 0.16)',
  danger: 'rgba(239, 68, 68, 0.16)',
  cyber: 'rgba(34, 211, 238, 0.16)',
};

/**
 * Glassmorphic container with zero-rerender GPU radial Spotlight Hover tracking.
 * Updates CSS custom properties directly on the DOM node at native pointer rate (60/120 FPS).
 */
export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  tone = 'default',
  spotlightColor,
  className = '',
  style,
  onPointerMove,
  children,
  ...rest
}) => {
  const cardRef = useRef<HTMLDivElement>(null);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const el = cardRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        el.style.setProperty('--sx', `${e.clientX - rect.left}px`);
        el.style.setProperty('--sy', `${e.clientY - rect.top}px`);
      }
      onPointerMove?.(e);
    },
    [onPointerMove]
  );

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      style={
        {
          '--spotlight-color': spotlightColor || TONE_SPOTLIGHT[tone],
          ...style,
        } as React.CSSProperties
      }
      className={`vc-glass vc-spotlight rounded-3xl border shadow-sm dark:shadow-2xl transition-colors ${TONE_CLASSES[tone]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
};
