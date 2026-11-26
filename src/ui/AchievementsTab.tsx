import React, { useState } from 'react';
import { RotateCcw, Sparkles, Trophy } from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import type { Achievement } from '../core/models/types.ts';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';
import { SpotlightCard } from './components/SpotlightCard.tsx';

interface AchievementsTabProps {
  achievements: Achievement[];
  unlockedIds: Set<string>;
  recentUnlockedIds?: Set<string>;
  onReset: () => void;
  lang: Lang;
}

type AchFilter = 'all' | 'unlocked' | 'locked';

export const AchievementsTab: React.FC<AchievementsTabProps> = ({
  achievements,
  unlockedIds,
  recentUnlockedIds,
  onReset,
  lang
}) => {
  const isEn = lang === 'en';
  const [filter, setFilter] = useState<AchFilter>('all');
  const unlockedCount = unlockedIds.size;
  const totalCount = achievements.length;
  const percent = totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;

  const visibleAchievements = achievements.filter(ach => {
    const isUnlocked = unlockedIds.has(ach.id);
    if (filter === 'unlocked') return isUnlocked;
    if (filter === 'locked') return !isUnlocked;
    return true;
  });

  return (
    <div className="space-y-6">
      <SpotlightCard tone="purple" className="p-6 md:p-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <Trophy className="w-6 h-6 text-purple-600 dark:text-purple-400" />
              <span>{tr('achievementsTitle', lang)}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              {tr('achievementsSubtitle', lang)}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-sm font-bold text-purple-700 dark:text-purple-300 tabular-nums">
              {unlockedCount} / {totalCount} ({percent}%)
            </span>
            <button
              type="button"
              onClick={onReset}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-xs font-semibold text-slate-700 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white transition-all shadow-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{tr('achievementsResetBtn', lang)}</span>
            </button>
          </div>
        </div>

        {/* Filter Pills + Progress Bar */}
        <LayoutGroup id="ach-filters">
          <div className="flex items-center gap-1.5 mb-4 flex-wrap">
            {(
              [
                { id: 'all' as const, label: `${tr('achFilterAll', lang)} (${totalCount})` },
                { id: 'unlocked' as const, label: `${tr('achFilterUnlocked', lang)} (${unlockedCount})` },
                { id: 'locked' as const, label: `${tr('achFilterLocked', lang)} (${totalCount - unlockedCount})` }
              ]
            ).map(tab => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`relative px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    active
                      ? 'text-purple-950 dark:text-white'
                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white bg-slate-100/60 dark:bg-white/[0.04]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="achFilterPill"
                      transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-purple-100 dark:bg-purple-900/50 border border-purple-300 dark:border-purple-400/45 shadow-xs"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>

        {/* GPU Scaled Progress Bar */}
        <div className="w-full h-2.5 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden mb-6 p-0.5">
          <div
            className="h-full rounded-full bg-gradient-to-r from-purple-500 via-pink-500 to-cyan-400 origin-left"
            style={{
              transform: `scaleX(${Math.max(0.015, percent / 100)})`,
              transition: 'transform 620ms cubic-bezier(0.16, 1, 0.3, 1)',
              willChange: 'transform'
            }}
          />
        </div>

        {/* Grid of Badges */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {visibleAchievements.map((ach, idx) => {
            const isUnlocked = unlockedIds.has(ach.id);
            const isFresh = Boolean(recentUnlockedIds?.has(ach.id));
            return (
              <SpotlightCard
                key={ach.id}
                tone={isUnlocked ? 'purple' : 'default'}
                style={{ '--stagger-delay': `${Math.min(idx, 12) * 25}ms` } as React.CSSProperties}
                className={`vc-stagger-in p-4 !rounded-2xl transition-all flex items-start gap-3 ${
                  isFresh ? 'vc-ach-unlocked-flare ring-2 ring-cyan-400/60 dark:shadow-[0_0_26px_rgba(34,211,238,0.28)]' : ''
                } ${
                  isUnlocked
                    ? 'border-purple-300 dark:border-purple-500/45'
                    : 'bg-slate-50/70 dark:bg-slate-950/45 border-slate-200 dark:border-white/5 opacity-60 grayscale'
                }`}
              >
                <div className={`text-3xl shrink-0 p-2.5 rounded-xl border shadow-xs flex items-center justify-center ${
                  isUnlocked
                    ? 'bg-white dark:bg-white/10 border-purple-200 dark:border-purple-400/30'
                    : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10'
                }`}>
                  <span className="vc-emoji leading-none">{ach.emoji}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {isEn ? ach.titleEn : ach.title}
                    </h4>
                    {isFresh && <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0 animate-pulse" />}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-gray-400 mt-0.5 leading-snug">
                    {isEn ? ach.descEn : ach.desc}
                  </p>
                  <span className={`inline-block mt-2 text-[10px] font-mono uppercase px-2 py-0.2 rounded font-semibold ${
                    isUnlocked
                      ? 'bg-purple-100 dark:bg-purple-500/25 text-purple-700 dark:text-purple-200'
                      : 'bg-slate-200 dark:bg-white/5 text-slate-500 dark:text-gray-500'
                  }`}>
                    {isUnlocked ? tr('achievementsUnlocked', lang) : tr('achievementsLocked', lang)}
                  </span>
                </div>
              </SpotlightCard>
            );
          })}
        </div>
      </SpotlightCard>
    </div>
  );
};
