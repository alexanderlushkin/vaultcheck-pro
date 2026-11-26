import React from 'react';
import type { Lang } from '../../i18n/translations.ts';
import { tr } from '../../i18n/translations.ts';
import { RollingNumber } from './RollingNumber.tsx';

interface FluidEntropyGaugeProps {
  entropy: number;
  isBreached?: boolean;
  lang: Lang;
}

type EntropyZone = 'critical' | 'weak' | 'moderate' | 'strong' | 'bulletproof';

function getZone(entropy: number, isBreached: boolean): EntropyZone {
  if (isBreached || entropy < 20) return 'critical';
  if (entropy < 40) return 'weak';
  if (entropy < 80) return 'moderate';
  if (entropy < 120) return 'strong';
  return 'bulletproof';
}

const ZONE_GLOW: Record<EntropyZone, string> = {
  critical: 'rgba(239, 68, 68, 0.55)',
  weak: 'rgba(249, 115, 22, 0.45)',
  moderate: 'rgba(245, 158, 11, 0.45)',
  strong: 'rgba(16, 185, 129, 0.50)',
  bulletproof: 'rgba(168, 85, 247, 0.65)',
};

const ZONE_GRADIENT: Record<EntropyZone, string> = {
  critical: 'linear-gradient(90deg, #dc2626 0%, #ef4444 65%, #f87171 100%)',
  weak: 'linear-gradient(90deg, #ef4444 0%, #f97316 100%)',
  moderate: 'linear-gradient(90deg, #f59e0b 0%, #fbbf24 100%)',
  strong: 'linear-gradient(90deg, #059669 0%, #10b981 60%, #34d399 100%)',
  bulletproof: 'linear-gradient(90deg, #9333ea 0%, #c026d3 42%, #06b6d4 100%)',
};

const ZONE_BADGE_CLS: Record<EntropyZone, string> = {
  critical: 'text-red-600 dark:text-red-400 bg-red-500/15 border-red-500/35',
  weak: 'text-orange-600 dark:text-orange-300 bg-orange-500/15 border-orange-500/35',
  moderate: 'text-amber-700 dark:text-amber-300 bg-amber-500/15 border-amber-500/35',
  strong: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/35',
  bulletproof: 'text-cyan-700 dark:text-cyan-300 bg-purple-500/15 border-cyan-400/40',
};

/**
 * GPU-composited Fluid Entropy Meter using transform: scaleX(...) with spring inertia
 * (`cubic-bezier(0.16, 1, 0.3, 1)`), smooth neon glow morphing, critical alert pulse,
 * and cyberpunk shimmer/micro-particle layers for 120+ bit bulletproof credentials.
 */
export const FluidEntropyGauge: React.FC<FluidEntropyGaugeProps> = ({
  entropy,
  isBreached = false,
  lang,
}) => {
  const effectiveDisplayEntropy = isBreached ? Math.min(entropy, 14) : entropy;
  const scaleRatio = Math.max(0.03, Math.min(1, effectiveDisplayEntropy / 136));
  const zone = getZone(entropy, isBreached);

  const tierLabel =
    zone === 'critical'
      ? tr('tierCritical', lang)
      : zone === 'weak'
      ? tr('tierWeak', lang)
      : zone === 'moderate'
      ? tr('tierModerate', lang)
      : zone === 'strong'
      ? tr('tierStrong', lang)
      : tr('tierBulletproof', lang);

  return (
    <div className="space-y-2" aria-label={tr('fluidGaugeLabel', lang)}>
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex items-center gap-2">
          <span className={`px-2 py-0.5 rounded-lg border font-bold tracking-wide transition-colors duration-300 ${ZONE_BADGE_CLS[zone]}`}>
            {tierLabel}
          </span>
        </div>
        <div className="text-slate-500 dark:text-gray-400">
          <RollingNumber value={entropy} decimals={1} suffix={` ${tr('bitsLabel', lang)}`} className="font-bold text-slate-800 dark:text-gray-200" />
          <span className="text-slate-400 dark:text-gray-600 ml-1">/ 128+</span>
        </div>
      </div>

      {/* Outer Track */}
      <div
        className={`relative h-4 w-full rounded-full bg-slate-200/80 dark:bg-black/60 border border-slate-300/70 dark:border-white/10 overflow-hidden p-0.5 shadow-inner ${
          zone === 'critical' ? 'vc-critical-pulse' : ''
        }`}
      >
        {/* Dynamic Neon Glow Underlay */}
        <div
          className="absolute inset-0 rounded-full origin-left pointer-events-none"
          style={{
            transform: `scaleX(${scaleRatio})`,
            transition: 'transform 680ms cubic-bezier(0.16, 1, 0.3, 1), background 450ms ease, opacity 400ms ease',
            boxShadow: `0 0 18px ${ZONE_GLOW[zone]}`,
            opacity: 0.75,
          }}
        />

        {/* Main GPU-Scaled Progress Fill */}
        <div className="relative h-full w-full rounded-full overflow-hidden">
          <div
            className={`h-full w-full rounded-full origin-left ${
              zone === 'bulletproof' ? 'vc-shimmer-bar' : ''
            }`}
            style={{
              transform: `scale3d(${scaleRatio}, 1, 1)`,
              transition:
                'transform 680ms cubic-bezier(0.16, 1, 0.3, 1), background 450ms ease, box-shadow 450ms ease',
              background: ZONE_GRADIENT[zone],
              boxShadow: `0 0 16px ${ZONE_GLOW[zone]}`,
              willChange: 'transform',
            }}
          >
            {/* Drifting micro-particles for 120+ bits Bulletproof mode */}
            {zone === 'bulletproof' && (
              <div className="absolute inset-0 vc-particles-layer pointer-events-none opacity-80" />
            )}
          </div>

          {/* Crisp threshold ticks */}
          {[
            { pos: (20 / 136) * 100, label: '20b' },
            { pos: (40 / 136) * 100, label: '40b' },
            { pos: (80 / 136) * 100, label: '80b' },
            { pos: (120 / 136) * 100, label: '120b' },
          ].map(mark => (
            <div
              key={mark.label}
              className="absolute top-0 bottom-0 w-px bg-slate-900/20 dark:bg-white/25 pointer-events-none"
              style={{ left: `${mark.pos}%` }}
            />
          ))}
        </div>
      </div>

      {/* Subtle scale markers row */}
      <div className="relative h-3.5 text-[9px] font-mono text-slate-400 dark:text-gray-500 select-none">
        <span className="absolute left-0">0</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${(20 / 136) * 100}%` }}>20b</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${(40 / 136) * 100}%` }}>40b</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${(80 / 136) * 100}%` }}>80b</span>
        <span className="absolute -translate-x-1/2 text-cyan-600 dark:text-cyan-400 font-bold" style={{ left: `${(120 / 136) * 100}%` }}>120b</span>
      </div>
    </div>
  );
};
