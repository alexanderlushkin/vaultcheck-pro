import React, { useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Flame,
  Info,
  Layers,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Wand2
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { generateBoosters } from '../core/analyzers/booster.ts';
import { getSarcasmComment } from '../core/analyzers/sarcasm.ts';
import {
  analyzeCharacters,
  checkCompliance,
  computeCrackTime,
  computeNextRankAdvice,
  computePopularity,
  evaluateRecommendations,
  evaluateRequirements,
  evaluateVulnerabilities,
  formatBits,
  formatTime,
  KDF_DISPLAY_ORDER,
  KDF_PROFILES,
  LEVELS_DATA,
  referencePoint
} from '../core/analyzers/strength.ts';
import { cyberAudio } from '../core/audio/cyberAudio.ts';
import { strLen } from '../core/crypto/crypto.ts';
import type { BreachSource, BreachStatus, MetricsResult, PasswordFacts, StrengthLevelMeta } from '../core/models/types.ts';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';
import { CopyButton } from './components/CopyButton.tsx';
import { FluidEntropyGauge } from './components/FluidEntropyGauge.tsx';
import { RollingNumber } from './components/RollingNumber.tsx';
import { SpotlightCard } from './components/SpotlightCard.tsx';

interface AnalyzerTabProps {
  password: string;
  setPassword: (val: string) => void;
  contextInput: string;
  setContextInput: (val: string) => void;
  metrics: MetricsResult;
  facts: PasswordFacts;
  strength: StrengthLevelMeta;
  breachStatus: BreachStatus;
  breachCount: number;
  breachSource: BreachSource;
  networkEnabled: boolean;
  screenshotSafe: boolean;
  lang: Lang;
  onCopyPassword: (pwd: string) => void;
  onApplyBooster: (boosted: string) => void;
}

const DEMO_PRESETS = [
  { labelRu: 'Топ-утечка', labelEn: 'Top Leak', value: '123456' },
  { labelRu: 'Раскладка', labelEn: 'Layout Shift', value: 'ghbdtn' },
  { labelRu: 'L33t + Год', labelEn: 'L33t + Year', value: 'P@$$w0rd2024!' },
  { labelRu: 'Бронза XKCD', labelEn: 'XKCD Bronze', value: 'Tr0ub4dor&3' },
  { labelRu: 'Фраза XKCD', labelEn: 'XKCD Phrase', value: 'Correct-Horse-Battery-Staple' },
  { labelRu: 'Легенда CSPRNG', labelEn: 'Legend CSPRNG', value: 'K9#mQ2$vL8*wP4!xZ7&n' }
];

const TIER_CARD_STYLES: Record<number, { box: string; glow: string }> = {
  1: {
    box: 'bg-red-100/90 dark:bg-red-950/60 border border-red-400/70 dark:border-red-500/45 shadow-lg shadow-red-500/20',
    glow: 'rgba(220, 38, 38, 0.42)'
  },
  2: {
    box: 'bg-red-100/90 dark:bg-red-950/60 border border-red-400/60 dark:border-red-500/40 shadow-lg shadow-red-500/20',
    glow: 'rgba(239, 68, 68, 0.38)'
  },
  3: {
    box: 'bg-orange-100/90 dark:bg-orange-950/55 border border-orange-400/60 dark:border-orange-500/40 shadow-lg shadow-orange-500/20',
    glow: 'rgba(249, 115, 22, 0.35)'
  },
  4: {
    box: 'bg-amber-100/90 dark:bg-amber-950/50 border border-amber-400/65 dark:border-amber-500/45 shadow-lg shadow-amber-500/20',
    glow: 'rgba(234, 179, 8, 0.35)'
  },
  5: {
    box: 'bg-lime-100/90 dark:bg-lime-950/45 border border-lime-500/60 dark:border-lime-400/45 shadow-lg shadow-lime-500/20',
    glow: 'rgba(132, 204, 22, 0.35)'
  },
  6: {
    box: 'bg-emerald-100/90 dark:bg-emerald-950/55 border border-emerald-500/65 dark:border-emerald-400/45 shadow-lg shadow-emerald-500/25',
    glow: 'rgba(16, 185, 129, 0.4)'
  },
  7: {
    box: 'bg-gradient-to-br from-purple-100 via-fuchsia-100 to-cyan-100 dark:from-purple-950/75 dark:via-fuchsia-950/60 dark:to-cyan-950/65 border border-purple-400/70 dark:border-cyan-400/50 shadow-lg shadow-purple-500/30',
    glow: 'rgba(168, 85, 247, 0.5)'
  }
};

function getRippleColor(entropy: number, isBreached: boolean): string {
  if (isBreached || entropy < 20) return 'rgba(239, 68, 68, 0.55)';
  if (entropy < 40) return 'rgba(249, 115, 22, 0.52)';
  if (entropy < 80) return 'rgba(245, 158, 11, 0.50)';
  if (entropy < 120) return 'rgba(16, 185, 129, 0.52)';
  return 'rgba(34, 211, 238, 0.60)';
}

export const AnalyzerTab: React.FC<AnalyzerTabProps> = ({
  password,
  setPassword,
  contextInput,
  setContextInput,
  metrics,
  facts,
  strength,
  breachStatus,
  breachCount,
  breachSource,
  networkEnabled,
  screenshotSafe,
  lang,
  onCopyPassword,
  onApplyBooster
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const [boosterSeed, setBoosterSeed] = useState(0);
  const [rippleTick, setRippleTick] = useState(0);
  const prevLevelToastCheckRef = useRef(strength.level);
  const isEn = lang === 'en';

  const triggerPasswordChange = (nextVal: string, playAudio = false) => {
    setPassword(nextVal);
    setRippleTick(t => t + 1);
    if (playAudio) {
      cyberAudio.playKeystroke(metrics.entropy);
    }
  };

  if (prevLevelToastCheckRef.current !== strength.level) {
    if (strength.level >= 6 && prevLevelToastCheckRef.current < 6 && password) {
      cyberAudio.playSuccessChime();
    }
    prevLevelToastCheckRef.current = strength.level;
  }

  const sarcasm = useMemo(
    () => getSarcasmComment(password, metrics, strength.level, facts, lang),
    [password, metrics, strength.level, facts, lang]
  );

  const compliance = useMemo(
    () => checkCompliance(password, metrics, breachStatus === 'found', facts.isCommon, facts, { context: contextInput }),
    [password, metrics, breachStatus, facts, contextInput]
  );

  const popularity = useMemo(
    () => computePopularity(password, breachStatus, networkEnabled, metrics, facts, lang),
    [password, breachStatus, networkEnabled, metrics, facts, lang]
  );

  const nextRank = useMemo(
    () => computeNextRankAdvice(strength, metrics, lang),
    [strength, metrics, lang]
  );

  const charItems = useMemo(
    () => analyzeCharacters(password, lang),
    [password, lang]
  );

  const requirements = useMemo(
    () => evaluateRequirements(password, facts, lang),
    [password, facts, lang]
  );

  const vulnerabilities = useMemo(
    () => evaluateVulnerabilities(password, metrics, breachStatus, facts, lang),
    [password, metrics, breachStatus, facts, lang]
  );

  const recommendations = useMemo(
    () => evaluateRecommendations(password, metrics, facts, lang),
    [password, metrics, facts, lang]
  );

  // Memoized boosters with explicit context awareness so generated recipes never contain personal data
  const boosters = useMemo(() => {
    void boosterSeed;
    return password ? generateBoosters(password, facts, lang, { context: contextInput }) : [];
  }, [password, facts, lang, contextInput, boosterSeed]);

  const isMasked = !showPassword || screenshotSafe;
  const isBreached = breachStatus === 'found';
  const rippleBorderColor = getRippleColor(metrics.entropy, isBreached);
  const vulnSignature = `${breachStatus}|${vulnerabilities.map(v => v.text).join('|')}`;
  const recSignature = recommendations.join('|');

  return (
    <div className="space-y-6">
      {/* Main Password Input & Quick Presets */}
      <SpotlightCard
        tone={isBreached ? 'danger' : metrics.entropy >= 120 ? 'cyber' : 'default'}
        className="p-6 md:p-8 overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="absolute top-0 right-0 w-96 h-96 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20 transition-colors duration-500 z-0"
          style={{ backgroundColor: password ? `${strength.color}1f` : 'rgba(168,85,247,0.12)' }}
        />

        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-gray-400">
            <label htmlFor="pwdInput" className="font-semibold text-slate-800 dark:text-gray-200 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              <span>{tr('passwordToInspect', lang)}</span>
            </label>
            <div className="flex items-center gap-3">
              <span className="font-mono font-medium text-purple-700 dark:text-purple-300 tabular-nums">
                {metrics.length} {tr('charsLabel', lang)}
                {metrics.byteLength !== metrics.length && (
                  <span className={`ml-1 text-[10px] ${facts.exceedsBcrypt72Bytes ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-slate-400 dark:text-gray-500'}`}>
                    ({metrics.byteLength} B)
                  </span>
                )}
              </span>
              {password && (
                <button
                  type="button"
                  onClick={() => triggerPasswordChange('', true)}
                  className="text-slate-400 hover:text-red-500 dark:text-gray-400 dark:hover:text-red-400 transition-colors flex items-center gap-1"
                  title={tr('clearBtn', lang)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{tr('clearBtn', lang)}</span>
                </button>
              )}
            </div>
          </div>

          {/* Input field with keystroke ripple pulse, peek eye, and morphing CopyButton */}
          <div className="relative flex items-center">
            {rippleTick > 0 && (
              <span
                key={rippleTick}
                aria-hidden="true"
                className="vc-keystroke-ripple pointer-events-none absolute inset-0 rounded-2xl border-2"
                style={{
                  borderColor: rippleBorderColor,
                  boxShadow: `0 0 22px ${rippleBorderColor}`,
                }}
              />
            )}

            <input
              id="pwdInput"
              type={showPassword && !screenshotSafe ? 'text' : 'password'}
              value={password}
              onChange={e => triggerPasswordChange(e.target.value, true)}
              placeholder={tr('inputPlaceholder', lang)}
              autoComplete="off"
              spellCheck={false}
              data-sensitive
              maxLength={256}
              aria-describedby={password ? 'pwdInputHelp verdictSection' : 'pwdInputHelp'}
              className="w-full pl-4 pr-28 py-4 rounded-2xl bg-slate-50/95 dark:bg-[#090510]/85 border border-slate-300 dark:border-slate-700/70 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 font-mono text-lg focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500 transition-all shadow-inner"
            />

            <div className="absolute right-2 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="p-2.5 rounded-xl text-slate-500 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 transition-colors"
                title={showPassword ? (isEn ? 'Hide password' : 'Скрыть пароль') : (isEn ? 'Show password' : 'Показать пароль')}
                aria-label={showPassword ? (isEn ? 'Hide password' : 'Скрыть пароль') : (isEn ? 'Show password' : 'Показать пароль')}
              >
                {showPassword && !screenshotSafe ? (
                  <EyeOff className="w-5 h-5 text-purple-600 dark:text-purple-300" />
                ) : (
                  <Eye className="w-5 h-5" />
                )}
              </button>
              {password && (
                <CopyButton
                  secret={password}
                  onCopy={onCopyPassword}
                  title={tr('copyBtn', lang)}
                  className="!p-2.5"
                />
              )}
            </div>
          </div>

          <p id="pwdInputHelp" className="text-[11px] text-slate-500 dark:text-gray-400">
            {tr('inputA11yHint', lang)}
          </p>

          {/* Quick Interactive Presets */}
          <div className="flex items-center gap-1.5 flex-wrap pt-1">
            <span className="text-[10px] font-mono uppercase text-slate-400 dark:text-gray-500 mr-1">
              {isEn ? 'Quick test:' : 'Быстрый тест:'}
            </span>
            {DEMO_PRESETS.map(preset => (
              <button
                key={preset.value}
                type="button"
                onClick={() => triggerPasswordChange(preset.value, true)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition-all border ${
                  password === preset.value
                    ? 'bg-purple-100 dark:bg-purple-500/25 border-purple-300 dark:border-purple-500/40 text-purple-800 dark:text-purple-200 font-semibold shadow-xs'
                    : 'bg-slate-100/80 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isEn ? preset.labelEn : preset.labelRu}
              </button>
            ))}
          </div>

          {/* Personal Data Context Input */}
          <div className="mt-1 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
            <div className="flex items-center justify-between mb-1 gap-2 flex-wrap">
              <label htmlFor="contextInput" className="block text-[11px] font-medium text-slate-600 dark:text-gray-400">
                {tr('contextLabel', lang)}
              </label>
              {facts.ctxMatches.length > 0 && (
                <span className="vc-stagger-in text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30">
                  {isEn ? `Matched: ${facts.ctxMatches.map(m => m.original).join(', ')}` : `Найдено в пароле: ${facts.ctxMatches.map(m => m.original).join(', ')}`}
                </span>
              )}
            </div>
            <input
              id="contextInput"
              type="text"
              value={contextInput}
              onChange={e => setContextInput(e.target.value)}
              placeholder={tr('contextPlaceholder', lang)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-slate-700/60 text-xs text-slate-900 dark:text-gray-200 placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:border-purple-500/60 font-mono transition-colors"
            />
          </div>
        </div>
      </SpotlightCard>

      {/* Strength Level, Fluid Entropy Gauge, 7-Segment Rank Bar & Compliance Section */}
      {password ? (
        <SpotlightCard
          tone={isBreached ? 'danger' : metrics.entropy >= 120 ? 'cyber' : 'default'}
          id="verdictSection"
          aria-live="polite"
          aria-atomic="true"
          className="p-6 md:p-8"
        >
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-center gap-4 sm:gap-5">
              {/* Hero Tier Badge: Vibrant Glassmorphic Avatar Card with Expressive Cross-Platform Emoji */}
              <motion.div
                key={`emoji-${strength.level}`}
                initial={{ scale: 0.72, y: 8, rotate: -8 }}
                animate={{ scale: [0.72, 1.14, 0.96, 1], y: 0, rotate: 0 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                className={`relative w-16 h-16 md:w-20 md:h-20 rounded-2xl flex items-center justify-center shrink-0 transition-colors duration-300 ${
                  (TIER_CARD_STYLES[isBreached ? 1 : strength.level] || TIER_CARD_STYLES[strength.level]).box
                } ${strength.level <= 2 || isBreached ? 'vc-hero-critical' : ''}`}
                style={{
                  boxShadow: `0 8px 28px ${(TIER_CARD_STYLES[isBreached ? 1 : strength.level] || TIER_CARD_STYLES[strength.level]).glow}`
                }}
              >
                <span
                  aria-hidden="true"
                  className="vc-emoji text-3xl md:text-4xl leading-none flex items-center justify-center select-none"
                >
                  {strength.emoji}
                </span>
              </motion.div>
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span
                    className="font-black text-sm px-2.5 py-0.5 rounded-lg tracking-wider font-mono text-white shadow-xs transition-colors duration-300"
                    style={{ backgroundColor: strength.color }}
                  >
                    L{strength.level}/7 · {strength.rank}
                  </span>
                  <span className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                    {strength.title}
                  </span>
                </div>
                {sarcasm && (
                  <p className="text-sm text-purple-700 dark:text-purple-200/90 mt-1.5 italic font-sans max-w-2xl leading-relaxed">
                    «{sarcasm}»
                  </p>
                )}
              </div>
            </div>

            {/* Spring-Interpolated Rolling Entropy Gauge */}
            <div className="flex flex-col items-end w-full md:w-auto">
              <div className="flex items-baseline gap-1.5">
                <RollingNumber
                  value={metrics.entropy}
                  decimals={1}
                  className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono"
                />
                <span className="text-xs text-slate-500 dark:text-gray-400 font-mono uppercase">{tr('bitsLabel', lang)}</span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-gray-400">
                {tr('informationEntropy', lang)}
              </span>
              <span className="text-[10px] font-mono text-slate-400 dark:text-gray-500 tabular-nums">
                H₁ <RollingNumber value={metrics.shannonEntropy} decimals={1} /> · Pool <RollingNumber value={metrics.poolEntropy} decimals={1} />
              </span>
            </div>
          </div>

          {/* Continuous Fluid GPU Entropy Gauge */}
          <div className="mt-6">
            <FluidEntropyGauge entropy={metrics.entropy} isBreached={isBreached} lang={lang} />
          </div>

          {/* 7-Segment Milestone Rank Strip (Responsive Horizontal Scroll on Mobile + Neon Active Spotlight) */}
          <div className="mt-5">
            <div
              className="flex sm:grid sm:grid-cols-7 gap-2 overflow-x-auto no-scrollbar pb-1 pt-1 snap-x"
              role="progressbar"
              aria-label={tr('strengthLevel', lang)}
              aria-valuenow={strength.level}
              aria-valuemin={1}
              aria-valuemax={7}
            >
              {[1, 2, 3, 4, 5, 6, 7].map(lvl => {
                const meta = LEVELS_DATA[lvl];
                const isActive = lvl <= strength.level;
                const isCurrent = lvl === strength.level;
                return (
                  <div
                    key={lvl}
                    className={`min-w-[82px] sm:min-w-0 snap-center flex flex-col items-center gap-1.5 px-2 py-2 rounded-2xl border transition-all duration-300 ${
                      isCurrent
                        ? 'bg-white/90 dark:bg-slate-800/80 border-slate-300 dark:border-white/25 shadow-md opacity-100'
                        : isActive
                        ? 'bg-slate-100/70 dark:bg-white/[0.04] border-slate-200/80 dark:border-white/10 opacity-85'
                        : 'bg-slate-100/40 dark:bg-white/[0.015] border-transparent opacity-40'
                    }`}
                    style={{
                      boxShadow: isCurrent ? `0 4px 18px -4px ${strength.color}55` : undefined
                    }}
                    title={`L${lvl}: ${isEn ? meta.rankEn : meta.rankRu} (≥${meta.threshold} bits)`}
                  >
                    <div
                      className={`vc-emoji text-base md:text-lg leading-none flex items-center justify-center transition-transform duration-300 select-none ${
                        isCurrent ? 'scale-125' : ''
                      }`}
                    >
                      {meta.emoji}
                    </div>
                    <span
                      className={`text-[10px] font-mono tracking-wider uppercase whitespace-nowrap transition-colors ${
                        isCurrent
                          ? 'font-black text-slate-900 dark:text-white'
                          : isActive
                          ? 'font-semibold text-slate-700 dark:text-gray-200'
                          : 'font-medium text-slate-500 dark:text-gray-400'
                      }`}
                    >
                      {isEn ? meta.rankEn : meta.rankRu}
                    </span>
                    <div
                      className="w-full h-1.5 rounded-full transition-all duration-300"
                      style={{
                        backgroundColor: isCurrent
                          ? strength.color
                          : isActive
                          ? `${strength.color}cc`
                          : 'rgba(148, 163, 184, 0.25)',
                        boxShadow: isCurrent ? `0 0 12px ${strength.color}` : 'none'
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Compliance Standards Badges */}
          <div className="mt-5 flex items-center gap-2 flex-wrap pt-4 border-t border-slate-200 dark:border-white/[0.06]">
            <span className="text-xs text-slate-600 dark:text-gray-400 mr-2 font-medium">{tr('complianceLabel', lang)}</span>
            <div
              className={`px-3 py-1 rounded-xl text-xs font-mono font-medium flex items-center gap-1.5 border transition-colors duration-300 ${
                compliance.nist
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400'
              }`}
            >
              {compliance.nist ? <Check className="w-3.5 h-3.5" /> : <AlertOctagon className="w-3.5 h-3.5" />}
              <span>{tr('compareNistPolicy', lang)}</span>
            </div>

            <div
              className={`px-3 py-1 rounded-xl text-xs font-mono font-medium flex items-center gap-1.5 border transition-colors duration-300 ${
                compliance.pci
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400'
              }`}
            >
              {compliance.pci ? <Check className="w-3.5 h-3.5" /> : <AlertOctagon className="w-3.5 h-3.5" />}
              <span>{tr('comparePciPolicy', lang)}</span>
            </div>

            <div
              className={`px-3 py-1 rounded-xl text-xs font-mono font-medium flex items-center gap-1.5 border transition-colors duration-300 ${
                compliance.owasp
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400'
              }`}
            >
              {compliance.owasp ? <Check className="w-3.5 h-3.5" /> : <AlertOctagon className="w-3.5 h-3.5" />}
              <span>{tr('compareOwaspPolicy', lang)}</span>
            </div>
          </div>
        </SpotlightCard>
      ) : null}

      {/* Popularity Thermometer & Next Rank Progress Advisor */}
      {password && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <SpotlightCard className="p-5 md:p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400 flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-orange-500" />
                  <span>{tr('popularityTitle', lang)}</span>
                </h3>
                <span className="vc-emoji text-xl">{popularity.emoji}</span>
              </div>
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-base font-bold transition-colors duration-300" style={{ color: popularity.color }}>
                  {popularity.label}
                </span>
                <span className="text-xs font-mono text-slate-400 dark:text-gray-500 tabular-nums">
                  {popularity.fillPercent}% {isEn ? 'exposure' : 'риск'}
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-200 dark:bg-black/50 rounded-full overflow-hidden p-0.5">
                <div
                  className="h-full rounded-full origin-left"
                  style={{
                    transform: `scaleX(${Math.max(0.02, popularity.fillPercent / 100)})`,
                    transition: 'transform 620ms cubic-bezier(0.16, 1, 0.3, 1)',
                    background: `linear-gradient(90deg, ${popularity.color}, ${popularity.lightColor})`,
                    willChange: 'transform'
                  }}
                />
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-gray-400 mt-3 leading-relaxed">
              {popularity.hint}
            </p>
          </SpotlightCard>

          <SpotlightCard className="p-5 md:p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400 flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  <span>{tr('nextRankTitle', lang)}</span>
                </h3>
                <span className="vc-emoji text-xl">{nextRank.nextEmoji}</span>
              </div>

              {nextRank.isMax ? (
                <div className="py-1">
                  <p className="text-base font-bold text-purple-700 dark:text-purple-300">
                    {tr('nextRankMaxReached', lang)}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-gray-400 mt-1">
                    {tr('nextRankMaxSub', lang)}
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-baseline justify-between mb-2">
                    <span className="text-sm font-bold" style={{ color: nextRank.nextColor }}>
                      {isEn ? 'Target:' : 'Цель:'} L{nextRank.nextLevel} · {nextRank.nextRank} ({nextRank.nextThreshold} {tr('bitsLabel', lang)})
                    </span>
                    <span className="text-xs font-mono font-bold text-slate-700 dark:text-gray-300 tabular-nums">
                      {nextRank.progressPercent}%
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-200 dark:bg-black/50 rounded-full overflow-hidden p-0.5">
                    <div
                      className="h-full rounded-full origin-left"
                      style={{
                        transform: `scaleX(${Math.max(0.02, nextRank.progressPercent / 100)})`,
                        transition: 'transform 620ms cubic-bezier(0.16, 1, 0.3, 1)',
                        backgroundColor: nextRank.nextColor,
                        willChange: 'transform'
                      }}
                    />
                  </div>
                </>
              )}
            </div>

            {!nextRank.isMax && (
              <div className="mt-3">
                {nextRank.capHint ? (
                  <p className="text-xs text-amber-700 dark:text-amber-300 italic leading-snug">
                    ⚠️ {nextRank.capHint}
                  </p>
                ) : (
                  <p className="text-xs text-slate-600 dark:text-gray-400">
                    {isEn
                      ? `Add +${nextRank.bitsNeeded} bits of entropy (≈ ${Math.max(1, Math.ceil(nextRank.bitsNeeded / 6))} random chars) to reach ${nextRank.nextRank}.`
                      : `Не хватает ещё +${nextRank.bitsNeeded} бит энтропии (≈ ${Math.max(1, Math.ceil(nextRank.bitsNeeded / 6))} случ. симв.) до ранга «${nextRank.nextRank}».`}
                  </p>
                )}
              </div>
            )}
          </SpotlightCard>
        </div>
      )}

      {/* Breach Status Banner (WCAG aria-live + aria-busy + aria-atomic) */}
      {password && (
        <div
          role="region"
          aria-live="polite"
          aria-atomic="true"
          aria-busy={breachStatus === 'checking'}
          className={`vc-glass p-4 rounded-2xl border flex items-center justify-between gap-3 flex-wrap transition-colors duration-300 ${
            breachStatus === 'found'
              ? 'bg-red-50/90 dark:bg-red-950/45 border-red-300 dark:border-red-500/50 text-red-900 dark:text-red-200'
              : breachStatus === 'clean'
              ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-500/40 text-emerald-900 dark:text-emerald-200'
              : breachStatus === 'checking'
              ? 'bg-blue-50/90 dark:bg-blue-950/35 border-blue-300 dark:border-blue-500/40 text-blue-900 dark:text-blue-200'
              : 'bg-slate-50/90 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700/50 text-slate-700 dark:text-gray-300'
          }`}
        >
          <div className="flex items-center gap-3">
            {breachStatus === 'found' ? (
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
            ) : breachStatus === 'clean' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <Info className="w-5 h-5 text-purple-600 dark:text-purple-400 shrink-0" />
            )}
            <div>
              <p className="text-xs font-semibold">
                {breachStatus === 'found'
                  ? tr('breachStatusFound', lang)
                  : breachStatus === 'clean'
                  ? tr('breachStatusClean', lang)
                  : breachStatus === 'checking'
                  ? tr('breachStatusChecking', lang)
                  : breachStatus === 'short'
                  ? tr('breachStatusShort', lang)
                  : breachStatus === 'unchecked'
                  ? tr('breachStatusOfflineClean', lang)
                  : tr('breachStatusError', lang)}
              </p>
              {breachStatus === 'found' && (
                <p className="text-[11px] text-red-700 dark:text-red-300 mt-0.5">
                  {breachCount > 0 && breachSource === 'hibp'
                    ? (isEn
                        ? `Confirmed in live HaveIBeenPwned breach corpus ${breachCount.toLocaleString('en-US')} times!`
                        : `Подтверждено в базе утечек HaveIBeenPwned: ${breachCount.toLocaleString('ru-RU')} раз!`)
                    : breachCount > 0
                    ? (isEn
                        ? `Matched curated top-breach database (~${breachCount.toLocaleString('en-US')} known exposures).`
                        : `Обнаружен в локальном индексе топ-утечек (~${breachCount.toLocaleString('ru-RU')} известных утечек).`)
                    : (isEn
                        ? 'Flagged instantly by offline top-breach Bloom filter.'
                        : 'Мгновенно обнаружен в локальном офлайн-индексе частых утечек.')}
                </p>
              )}
            </div>
          </div>
          <span className="text-[10px] font-mono uppercase px-2 py-1 rounded bg-slate-200/80 dark:bg-black/40 border border-slate-300 dark:border-white/10 text-slate-600 dark:text-gray-400">
            {isEn ? 'Offline Bloom + k-Anonymity' : 'Bloom-фильтр + k-Анонимность'}
          </span>
        </div>
      )}

      {/* Metrics Grid */}
      {password && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <SpotlightCard className="p-4 !rounded-2xl">
            <span className="text-[11px] text-slate-500 dark:text-gray-400 block">{tr('charLength', lang)}</span>
            <span className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1 block">
              <RollingNumber value={metrics.length} decimals={0} />
            </span>
            <span className="text-[10px] text-slate-500 dark:text-gray-500">{tr('graphemeClusters', lang)}</span>
          </SpotlightCard>

          <SpotlightCard tone="purple" className="p-4 !rounded-2xl">
            <span className="text-[11px] text-slate-500 dark:text-gray-400 block">{tr('entropyBits', lang)}</span>
            <span className="text-xl font-bold font-mono text-purple-700 dark:text-purple-300 mt-1 block">
              <RollingNumber value={metrics.entropy} decimals={1} />
            </span>
            <span className="text-[10px] text-slate-500 dark:text-gray-500">{tr('zxcvbnEstimate', lang)}</span>
          </SpotlightCard>

          <SpotlightCard className="p-4 !rounded-2xl">
            <span className="text-[11px] text-slate-500 dark:text-gray-400 block">{isEn ? 'Alphabet (N)' : 'Алфавит (N)'}</span>
            <span className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1 block">
              <RollingNumber value={metrics.charset} decimals={0} />
            </span>
            <div className="flex items-center gap-1 mt-1 text-[10px] text-slate-500 dark:text-gray-400 font-mono">
              {metrics.hasLower && <span>a-z</span>}
              {metrics.hasUpper && <span>A-Z</span>}
              {metrics.hasDigit && <span>0-9</span>}
              {metrics.hasSymbol && <span>#$!</span>}
              {metrics.hasSpace && <span>␣</span>}
            </div>
          </SpotlightCard>

          <SpotlightCard className="p-4 !rounded-2xl">
            <span className="text-[11px] text-slate-500 dark:text-gray-400 block">{tr('uniqueness', lang)}</span>
            <span className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-1 block">
              <RollingNumber value={Math.round(metrics.uniqueness * 100)} decimals={0} suffix="%" />
            </span>
            <span className="text-[10px] text-slate-500 dark:text-gray-500">H₁: {formatBits(metrics.shannonEntropy)} {tr('bitsLabel', lang)}</span>
          </SpotlightCard>
        </div>
      )}

      {/* Password Optimizer & Booster */}
      {boosters.length > 0 && (
        <SpotlightCard tone="purple" className="p-6 md:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <Wand2 className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">{tr('boosterTitle', lang)}</h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">{tr('boosterSubtitle', lang)}</p>
            </div>
            <button
              type="button"
              onClick={() => setBoosterSeed(s => s + 1)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/80 dark:bg-white/10 hover:bg-purple-100 dark:hover:bg-white/15 border border-purple-200 dark:border-white/10 text-xs font-semibold text-purple-800 dark:text-purple-200 transition-all self-start sm:self-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{tr('rerollBtn', lang)}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {boosters.map((candidate, idx) => (
              <SpotlightCard
                key={`${candidate.id}-${boosterSeed}-${idx}`}
                className="p-4 !rounded-2xl flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <h4 className="text-xs font-bold text-purple-900 dark:text-purple-200 flex items-center gap-1.5">
                      <span>{candidate.icon}</span>
                      <span>{isEn ? candidate.titleEn : candidate.titleRu}</span>
                    </h4>
                    <span
                      className="text-[10px] font-mono font-bold px-2 py-0.5 rounded text-white shrink-0"
                      style={{ backgroundColor: candidate.newColor }}
                    >
                      L{candidate.newLevel} · {formatBits(candidate.newEntropy)}b
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-gray-300 leading-snug">
                    {isEn ? candidate.descEn : candidate.descRu}
                  </p>
                  <div
                    data-sensitive
                    className="mt-3 p-2.5 rounded-xl bg-slate-100 dark:bg-black/50 border border-slate-200 dark:border-white/10 font-mono text-xs text-slate-900 dark:text-purple-200 break-all select-all"
                  >
                    {candidate.boostedPassword}
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <CopyButton
                    secret={candidate.boostedPassword}
                    onCopy={onCopyPassword}
                    label={tr('copyBtn', lang)}
                    variant="pill"
                  />
                  <button
                    type="button"
                    onClick={() => onApplyBooster(candidate.boostedPassword)}
                    className="flex-1 py-2 px-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-all shadow-xs"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{tr('applyBoosterBtn', lang)}</span>
                  </button>
                </div>
              </SpotlightCard>
            ))}
          </div>
        </SpotlightCard>
      )}

      {/* Per-Character Visual Anatomy & Requirements Checklist */}
      {password && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SpotlightCard className="lg:col-span-2 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span>{tr('charInspectorTitle', lang)}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="text-[11px] font-mono text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-1"
              >
                {isMasked ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{isMasked ? (isEn ? 'Reveal chars' : 'Показать символы') : (isEn ? 'Mask chars' : 'Скрыть символы')}</span>
              </button>
            </div>

            <div data-sensitive className="flex flex-wrap gap-1.5">
              {charItems.map(item => (
                <div
                  key={`${item.index}-${item.display}`}
                  title={`#${item.index + 1}: ${item.label}`}
                  className={`w-9 h-9 rounded-xl border flex flex-col items-center justify-center text-white font-mono text-sm shadow-xs select-none transition-transform duration-150 hover:scale-110 ${item.colorClass}`}
                >
                  <span className="font-bold leading-none">{isMasked ? '•' : item.display}</span>
                  <span className="text-[8px] opacity-75 leading-none mt-0.5">{item.index + 1}</span>
                </div>
              ))}
              {metrics.length > 128 && (
                <div className="px-3 h-9 rounded-xl border border-slate-300 dark:border-white/20 bg-slate-100 dark:bg-white/5 flex items-center justify-center text-xs font-mono text-slate-600 dark:text-gray-300">
                  +{metrics.length - 128}
                </div>
              )}
            </div>

            {/* Color Legend */}
            <div className="mt-4 pt-3 border-t border-slate-200 dark:border-white/[0.06] flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-gray-400">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-blue-600/85 inline-block" />
                {isEn ? 'Lowercase (a-z)' : 'Строчные (a-z)'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-purple-600/85 inline-block" />
                {isEn ? 'Uppercase (A-Z)' : 'Заглавные (A-Z)'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-600/85 inline-block" />
                {isEn ? 'Digits (0-9)' : 'Цифры (0-9)'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-600/85 inline-block" />
                {isEn ? 'Symbols (!@#)' : 'Спецсимволы (!@#)'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-pink-600/85 inline-block" />
                {isEn ? 'Unicode / Emoji' : 'Юникод / Эмодзи'}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-500/80 inline-block" />
                {isEn ? 'Space (␣)' : 'Пробел (␣)'}
              </span>
            </div>
          </SpotlightCard>

          <SpotlightCard className="p-6">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{tr('requirementsTitle', lang)}</span>
            </h3>

            <div className="space-y-2">
              {requirements.map(req => {
                const passed = req.ok || req.exempt;
                return (
                  <div
                    key={req.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs transition-colors duration-250 ${
                      passed
                        ? 'bg-emerald-50/70 dark:bg-emerald-500/[0.08] border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                        : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] text-slate-600 dark:text-gray-400'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-transform duration-200 ${
                          passed ? 'bg-emerald-500 text-white scale-105' : 'border border-slate-300 dark:border-white/20'
                        }`}
                      >
                        {passed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                      <span className="font-medium">{req.label}</span>
                    </div>
                    {req.exempt && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 shrink-0">
                        {tr('reqExemptBadge', lang)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </SpotlightCard>
        </div>
      )}

      {/* Vulnerabilities & Hardening Recommendations with Staggered Entrance (50ms) */}
      {password && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <SpotlightCard tone={vulnerabilities.length > 0 ? 'danger' : 'emerald'} className="p-6">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
              <ShieldAlert className="w-4 h-4 text-red-500 dark:text-red-400" />
              <span>{tr('vulnerabilitiesTitle', lang)}</span>
            </h3>

            {vulnerabilities.length === 0 ? (
              <div className="vc-stagger-in p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{tr('vulnerabilitiesNone', lang)}</span>
              </div>
            ) : (
              <div key={vulnSignature} className="space-y-2">
                <AnimatePresence initial={false}>
                  {vulnerabilities.map((v, i) => {
                    const style =
                      v.severity === 'critical'
                        ? 'bg-red-50 dark:bg-red-500/12 border-red-200 dark:border-red-500/35 text-red-700 dark:text-red-300'
                        : v.severity === 'warning'
                        ? 'bg-amber-50 dark:bg-amber-500/12 border-amber-200 dark:border-amber-500/35 text-amber-800 dark:text-amber-300'
                        : 'bg-blue-50 dark:bg-blue-500/12 border-blue-200 dark:border-blue-500/35 text-blue-700 dark:text-blue-300';
                    return (
                      <div
                        key={`${v.severity}-${i}-${v.text.slice(0, 18)}`}
                        style={{ '--stagger-delay': `${i * 50}ms` } as React.CSSProperties}
                        className={`vc-stagger-in p-3 rounded-xl border text-xs flex items-start gap-2.5 ${style}`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{v.text}</span>
                      </div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </SpotlightCard>

          <SpotlightCard tone="emerald" className="p-6">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{tr('recommendationsTitle', lang)}</span>
            </h3>

            {recommendations.length === 0 ? (
              <div className="vc-stagger-in p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{tr('recommendationsNone', lang)}</span>
              </div>
            ) : (
              <div key={recSignature} className="space-y-2">
                {recommendations.map((rec, i) => (
                  <div
                    key={`${i}-${rec.slice(0, 18)}`}
                    style={{ '--stagger-delay': `${i * 50}ms` } as React.CSSProperties}
                    className="vc-stagger-in p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-500/[0.08] border border-emerald-200 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>{rec}</span>
                  </div>
                ))}
              </div>
            )}
          </SpotlightCard>
        </div>
      )}

      {/* KDF Crack Time Matrix */}
      {password && (
        <SpotlightCard className="p-6 md:p-8">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Cpu className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span>{tr('crackTimeTitle', lang)}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">{tr('crackTimeDesc', lang)}</p>
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-white/[0.05]">
            {KDF_DISPLAY_ORDER.map(key => {
              const prof = KDF_PROFILES[key];
              if (!prof) return null;
              const seconds = isBreached ? 0 : computeCrackTime(metrics.entropy, key);
              const timeDisplay = isBreached
                ? (isEn ? 'Instant (leaked)' : 'Мгновенно (утечка)')
                : formatTime(seconds, lang);
              const ref = isBreached ? '' : referencePoint(seconds, lang);

              return (
                <div key={key} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                  <div>
                    <span className="font-mono text-xs font-semibold text-slate-800 dark:text-gray-200">
                      {isEn ? prof.labelEn : prof.labelRu}
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-gray-400 block sm:inline sm:ml-2">
                      {isEn ? prof.noteEn : prof.noteRu}
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`font-mono text-xs font-bold ${isBreached ? 'text-red-500 dark:text-red-400' : 'text-purple-700 dark:text-purple-300'}`}>
                      {timeDisplay}
                    </span>
                    {ref && <span className="text-[10px] text-slate-500 dark:text-gray-400 block font-mono">{ref}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </SpotlightCard>
      )}

      {/* Token Decomposition Chips & Evaluation Factors */}
      {metrics.zxBreakdown.length > 0 && (
        <SpotlightCard className="p-6 md:p-8">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
            <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <span>{tr('tokenDecomposition', lang)}</span>
          </h3>

          <div data-sensitive className="flex flex-wrap gap-2">
            {metrics.zxBreakdown.map((token, idx) => (
              <div
                key={`${idx}-${token.cls}-${token.logGuesses}`}
                style={{ '--stagger-delay': `${Math.min(idx, 10) * 40}ms` } as React.CSSProperties}
                className="vc-stagger-in px-3 py-2 rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-white/10 flex flex-col gap-0.5 hover:border-purple-400/50 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-purple-800 dark:text-purple-200 select-all">
                    {isMasked ? '•'.repeat(Math.max(3, strLen(token.token))) : token.token}
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300 uppercase">
                    {token.cls}
                  </span>
                </div>
                <span className="text-[10px] text-slate-500 dark:text-gray-400 font-mono">
                  {token.logGuesses} {isEn ? 'bits entropy' : 'бит энтропии'}
                </span>
              </div>
            ))}
          </div>

          {strength.reasons.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-200 dark:border-white/[0.05]">
              <span className="text-xs font-semibold text-slate-700 dark:text-gray-300 block mb-2">{tr('evaluationReasons', lang)}</span>
              <ul className="space-y-1 text-xs text-slate-600 dark:text-gray-400 list-disc list-inside">
                {strength.reasons.map((r, idx) => (
                  <li key={idx}>{r}</li>
                ))}
              </ul>
            </div>
          )}
        </SpotlightCard>
      )}
    </div>
  );
};
