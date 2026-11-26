import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Clock, Hash, KeyRound, Layers, Mic, RefreshCw, Shield, Sparkles } from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import { buildFacts, computeCrackTime, computeMetrics, evaluateStrength, formatBits, formatTime } from '../core/analyzers/strength.ts';
import { getWordlists } from '../core/bloom/bloom.ts';
import { generatePassword, generatePin, generatePronounceablePassword, secureRandom } from '../core/crypto/crypto.ts';
import { ZeroTelemetry } from '../diagnostics/zeroTelemetry.ts';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';
import { CopyButton } from './components/CopyButton.tsx';
import { FluidEntropyGauge } from './components/FluidEntropyGauge.tsx';
import { SpotlightCard } from './components/SpotlightCard.tsx';

export type GeneratorMode = 'random' | 'passphrase' | 'pronounceable' | 'pin';

interface GeneratorTabProps {
  lang: Lang;
  onCopyPassword: (pwd: string) => void;
  onSendToAnalyzer: (pwd: string) => void;
  onGenerated?: (secret: string, mode: GeneratorMode) => void;
}

function buildPassphraseCandidate(
  wordCount: number,
  phraseLang: 'ru' | 'en' | 'both',
  separator: string,
  capitalizeWords: boolean,
  includeNumSym: boolean
): string {
  const wl = getWordlists();
  let pool: string[] = [];
  if (phraseLang === 'ru') pool = wl.ru;
  else if (phraseLang === 'en') pool = wl.en;
  else pool = [...wl.ru, ...wl.en];

  if (!pool || pool.length === 0) {
    pool = ['correct', 'horse', 'battery', 'staple', 'rocket', 'compass', 'glacier', 'velvet'];
  }

  const chosenWords: string[] = [];
  const used = new Set<string>();
  let attempts = 0;
  while (chosenWords.length < wordCount && attempts < wordCount * 12) {
    attempts++;
    const raw = pool[secureRandom(pool.length)];
    const lower = raw.toLowerCase();
    if (used.has(lower) && pool.length > wordCount) continue;
    used.add(lower);
    const formatted = capitalizeWords ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw;
    chosenWords.push(formatted);
  }
  while (chosenWords.length < wordCount) {
    const raw = pool[secureRandom(pool.length)];
    chosenWords.push(capitalizeWords ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw);
  }

  let res = chosenWords.join(separator);
  if (includeNumSym) {
    const symbolsList = ['!', '?', '#', '$', '%', '&', '*', '@', '+', '='];
    const chosenSym = symbolsList[secureRandom(symbolsList.length)];
    res += separator + (secureRandom(90) + 10) + chosenSym;
  }
  return res;
}

export const GeneratorTab: React.FC<GeneratorTabProps> = ({
  lang,
  onCopyPassword,
  onSendToAnalyzer,
  onGenerated
}) => {
  const [genMode, setGenMode] = useState<GeneratorMode>('random');

  // Random options
  const [randomLen, setRandomLen] = useState(18);
  const [useUpper, setUseUpper] = useState(true);
  const [useLower, setUseLower] = useState(true);
  const [useNumbers, setUseNumbers] = useState(true);
  const [useSymbols, setUseSymbols] = useState(true);
  const [excludeSimilar, setExcludeSimilar] = useState(true);

  // Passphrase options
  const [wordCount, setWordCount] = useState(5);
  const [phraseLang, setPhraseLang] = useState<'ru' | 'en' | 'both'>(lang === 'en' ? 'en' : 'ru');
  const [separator, setSeparator] = useState('-');
  const [capitalizeWords, setCapitalizeWords] = useState(true);
  const [includeNumSym, setIncludeNumSym] = useState(true);

  // Pronounceable options
  const [syllablesCount, setSyllablesCount] = useState(5);
  const [pronSeparator, setPronSeparator] = useState('-');

  // PIN options
  const [pinLength, setPinLength] = useState(6);
  const [avoidTrivialPin, setAvoidTrivialPin] = useState(true);

  // Batch candidates
  const [batchList, setBatchList] = useState<string[]>([]);

  const produceOne = (mode: GeneratorMode): string => {
    if (mode === 'random') {
      const p = generatePassword(randomLen, {
        upper: useUpper,
        lower: useLower,
        numbers: useNumbers,
        symbols: useSymbols,
        excludeSimilar
      });
      return p || 'K9#mQ2$vL8*wP4!xZ7';
    }
    if (mode === 'passphrase') {
      return buildPassphraseCandidate(wordCount, phraseLang, separator, capitalizeWords, includeNumSym);
    }
    if (mode === 'pronounceable') {
      return generatePronounceablePassword(syllablesCount, pronSeparator);
    }
    try {
      return generatePin(pinLength, avoidTrivialPin);
    } catch {
      return '749216';
    }
  };

  const [generatedResult, setGeneratedResult] = useState<string>(() =>
    generatePassword(18, {
      upper: true,
      lower: true,
      numbers: true,
      symbols: true,
      excludeSimilar: true
    }) || 'K9#mQ2$vL8*wP4!xZ7'
  );

  // Live auto-regeneration whenever configuration controls change (skips initial mount)
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const next = produceOne(genMode);
    setGeneratedResult(next);
    setBatchList([]);
  }, [
    genMode,
    randomLen,
    useUpper,
    useLower,
    useNumbers,
    useSymbols,
    excludeSimilar,
    wordCount,
    phraseLang,
    separator,
    capitalizeWords,
    includeNumSym,
    syllablesCount,
    pronSeparator,
    pinLength,
    avoidTrivialPin
  ]);

  // Live isolated strength evaluation (context: '' prevents cross-tab pollution)
  const liveEval = useMemo(() => {
    const m = computeMetrics(generatedResult, null, { context: '' });
    const f = buildFacts(generatedResult, { context: '' });
    const s = evaluateStrength(generatedResult, m, 'clean', f, lang, { context: '' });
    const crackText = formatTime(computeCrackTime(m.entropy, '1e10'), lang);
    return { m, f, s, crackText };
  }, [generatedResult, lang]);

  const handleToggleOption = (type: 'upper' | 'lower' | 'numbers' | 'symbols', val: boolean) => {
    if (!val) {
      const currentActive = (useUpper ? 1 : 0) + (useLower ? 1 : 0) + (useNumbers ? 1 : 0) + (useSymbols ? 1 : 0);
      if (currentActive <= 1) return;
    }
    if (type === 'upper') setUseUpper(val);
    else if (type === 'lower') setUseLower(val);
    else if (type === 'numbers') setUseNumbers(val);
    else if (type === 'symbols') setUseSymbols(val);
  };

  const handleGenerate = () => {
    const next = produceOne(genMode);
    setGeneratedResult(next);
    setBatchList([]);
    const m = computeMetrics(next, null, { context: '' });
    ZeroTelemetry.log('PASSWORD_GENERATED', { generatorType: genMode, length: m.length, entropy: m.entropy });
    onGenerated?.(next, genMode);
  };

  const handleGenerateBatch = () => {
    const items: string[] = [];
    for (let i = 0; i < 5; i++) items.push(produceOne(genMode));
    setGeneratedResult(items[0]);
    setBatchList(items);
    const m = computeMetrics(items[0], null, { context: '' });
    ZeroTelemetry.log('PASSWORD_GENERATED', { generatorType: `${genMode}_batch`, length: m.length, entropy: m.entropy });
    onGenerated?.(items[0], genMode);
  };

  const optionStyle = 'bg-white dark:bg-[#130b20] text-slate-900 dark:text-white';

  return (
    <div className="space-y-6">
      {/* Mode Navigation with Sliding Pill */}
      <LayoutGroup id="generator-modes">
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-white/[0.08] pb-3 flex-wrap">
          {(
            [
              { id: 'random' as const, label: tr('genTabRandom', lang), Icon: KeyRound },
              { id: 'passphrase' as const, label: tr('genTabXKCD', lang), Icon: Sparkles },
              { id: 'pronounceable' as const, label: tr('genTabPronounceable', lang), Icon: Mic },
              { id: 'pin' as const, label: tr('genTabPIN', lang), Icon: Hash }
            ]
          ).map(({ id, label, Icon }) => {
            const active = genMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setGenMode(id)}
                className={`relative flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? 'text-purple-950 dark:text-white'
                    : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-white/5'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="genModeActivePill"
                    transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-purple-100 dark:bg-purple-900/50 border border-purple-300 dark:border-purple-400/45 shadow-xs"
                    aria-hidden="true"
                  />
                )}
                <Icon className="relative z-10 w-4 h-4" />
                <span className="relative z-10">{label}</span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      {/* Generated Output Box */}
      <SpotlightCard tone={liveEval.m.entropy >= 120 ? 'cyber' : 'purple'} className="p-6 md:p-8 space-y-4">
        <div className="flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="w-full flex-1 min-w-0">
            <span className="text-[11px] font-mono uppercase text-purple-700 dark:text-purple-300 block mb-1">
              {tr('generatedSecretTitle', lang)}
            </span>
            <div
              data-sensitive
              className="p-4 rounded-2xl bg-slate-50 dark:bg-[#090510]/90 border border-purple-300 dark:border-purple-500/30 font-mono text-xl text-slate-900 dark:text-white select-all break-all shadow-inner"
            >
              {generatedResult}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 w-full md:w-auto">
            <button
              type="button"
              onClick={handleGenerate}
              className="p-3.5 rounded-2xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white transition-all shadow-xs"
              title={tr('generateBtn', lang)}
              aria-label={tr('generateBtn', lang)}
            >
              <RefreshCw className="w-5 h-5" />
            </button>

            <CopyButton
              secret={generatedResult}
              onCopy={onCopyPassword}
              label={tr('copyBtn', lang)}
              variant="primary"
              className="flex-1 md:flex-initial"
            />

            <button
              type="button"
              onClick={() => onSendToAnalyzer(generatedResult)}
              className="flex items-center justify-center gap-1.5 py-3.5 px-4 rounded-2xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-200 font-semibold text-sm transition-all shadow-xs"
              title={tr('genSendToAnalyzerBtn', lang)}
              aria-label={tr('genSendToAnalyzerBtn', lang)}
            >
              <Shield className="w-4 h-4 text-purple-600 dark:text-purple-400" />
              <span className="hidden sm:inline text-xs">{tr('genSendToAnalyzerBtn', lang)}</span>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400 dark:text-gray-400" />
            </button>
          </div>
        </div>

        <FluidEntropyGauge entropy={liveEval.m.entropy} lang={lang} />

        {/* Live Strength Preview Strip */}
        <div className="pt-3 border-t border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-gray-400">{tr('strengthLevel', lang)}:</span>
            <span
              className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold text-white shadow-xs"
              style={{ backgroundColor: liveEval.s.color }}
            >
              {liveEval.s.emoji} L{liveEval.s.level} · {liveEval.s.rank}
            </span>
            <span className="font-semibold text-slate-800 dark:text-gray-200">
              {liveEval.s.name}
            </span>
          </div>

          <div className="flex items-center gap-4 text-slate-600 dark:text-gray-300">
            <span>
              {tr('entropyBits', lang)}: <strong className="text-purple-700 dark:text-purple-300">{formatBits(liveEval.m.entropy)} {tr('bitsLabel', lang)}</strong>
            </span>
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-emerald-500" />
              <strong className="text-emerald-600 dark:text-emerald-400">{liveEval.crackText}</strong>
            </span>
          </div>
        </div>

        {/* Optional Batch Candidates */}
        {batchList.length > 0 && (
          <div className="pt-4 border-t border-slate-200 dark:border-white/[0.06] space-y-2">
            {batchList.map((item, idx) => {
              const bm = computeMetrics(item, null, { context: '' });
              return (
                <div
                  key={idx}
                  style={{ '--stagger-delay': `${idx * 45}ms` } as React.CSSProperties}
                  className="vc-stagger-in flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-white/[0.06]"
                >
                  <code data-sensitive className="font-mono text-xs text-slate-900 dark:text-purple-200 break-all select-all flex-1">
                    {item}
                  </code>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-gray-400 shrink-0">
                    {formatBits(bm.entropy)} {tr('bitsLabel', lang)}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <CopyButton
                      secret={item}
                      onCopy={onCopyPassword}
                      title={tr('copyBtn', lang)}
                      className="!p-1.5"
                    />
                    <button
                      type="button"
                      onClick={() => onSendToAnalyzer(item)}
                      className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-purple-600 dark:text-purple-400"
                      title={tr('genSendToAnalyzerBtn', lang)}
                    >
                      <Shield className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SpotlightCard>

      {/* Configuration Controls */}
      <SpotlightCard className="p-6 md:p-8">
        {genMode === 'random' && (
          <div className="space-y-6">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="genRandomLen" className="text-sm font-semibold text-slate-800 dark:text-gray-200">{tr('genLength', lang)}</label>
                <span className="font-mono text-sm font-bold text-purple-700 dark:text-purple-300">{randomLen}</span>
              </div>
              <input
                id="genRandomLen"
                type="range"
                min={8}
                max={64}
                value={randomLen}
                onChange={e => setRandomLen(Number(e.target.value))}
                className="w-full h-2 bg-slate-200 dark:bg-white/10 rounded-lg appearance-none cursor-pointer accent-purple-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <label className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 cursor-pointer hover:bg-slate-100 dark:hover:bg-white/[0.05]">
                <input
                  type="checkbox"
                  checked={useUpper}
                  onChange={e => handleToggleOption('upper', e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500"
                />
                <span className="text-xs text-slate-700 dark:text-gray-300 font-medium">{tr('genUpper', lang)}</span>
              </label>

              <label className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 cursor-pointer hover:bg-slate-100 dark:hover:bg-white/[0.05]">
                <input
                  type="checkbox"
                  checked={useLower}
                  onChange={e => handleToggleOption('lower', e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500"
                />
                <span className="text-xs text-slate-700 dark:text-gray-300 font-medium">{tr('genLower', lang)}</span>
              </label>

              <label className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 cursor-pointer hover:bg-slate-100 dark:hover:bg-white/[0.05]">
                <input
                  type="checkbox"
                  checked={useNumbers}
                  onChange={e => handleToggleOption('numbers', e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500"
                />
                <span className="text-xs text-slate-700 dark:text-gray-300 font-medium">{tr('genDigits', lang)}</span>
              </label>

              <label className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 cursor-pointer hover:bg-slate-100 dark:hover:bg-white/[0.05]">
                <input
                  type="checkbox"
                  checked={useSymbols}
                  onChange={e => handleToggleOption('symbols', e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500"
                />
                <span className="text-xs text-slate-700 dark:text-gray-300 font-medium">{tr('genSymbols', lang)}</span>
              </label>

              <label className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 cursor-pointer hover:bg-slate-100 dark:hover:bg-white/[0.05] sm:col-span-2">
                <input
                  type="checkbox"
                  checked={excludeSimilar}
                  onChange={e => setExcludeSimilar(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500"
                />
                <span className="text-xs text-slate-700 dark:text-gray-300 font-medium">{tr('genExcludeSimilar', lang)}</span>
              </label>
            </div>
          </div>
        )}

        {genMode === 'passphrase' && (
          <div className="space-y-6">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="genWordCount" className="text-sm font-semibold text-slate-800 dark:text-gray-200">{tr('genWordsCount', lang)}</label>
                <span className="font-mono text-sm font-bold text-purple-700 dark:text-purple-300">{wordCount}</span>
              </div>
              <input
                id="genWordCount"
                type="range"
                min={3}
                max={8}
                value={wordCount}
                onChange={e => setWordCount(Number(e.target.value))}
                className="w-full h-2 bg-slate-200 dark:bg-white/10 rounded-lg appearance-none cursor-pointer accent-purple-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="genPhraseLang" className="text-xs font-semibold text-slate-600 dark:text-gray-400 block mb-1.5">{tr('genLanguageLabel', lang)}</label>
                <select
                  id="genPhraseLang"
                  value={phraseLang}
                  onChange={e => setPhraseLang(e.target.value as 'ru' | 'en' | 'both')}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#130b20] border border-slate-200 dark:border-white/15 text-xs text-slate-900 dark:text-white"
                >
                  <option className={optionStyle} value="ru">{tr('genLangRu', lang)}</option>
                  <option className={optionStyle} value="en">{tr('genLangEn', lang)}</option>
                  <option className={optionStyle} value="both">{tr('genLangBoth', lang)}</option>
                </select>
              </div>

              <div>
                <label htmlFor="genPhraseSep" className="text-xs font-semibold text-slate-600 dark:text-gray-400 block mb-1.5">{tr('genSeparator', lang)}</label>
                <select
                  id="genPhraseSep"
                  value={separator}
                  onChange={e => setSeparator(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#130b20] border border-slate-200 dark:border-white/15 text-xs text-slate-900 dark:text-white"
                >
                  <option className={optionStyle} value="-">{tr('genSepDash', lang)}</option>
                  <option className={optionStyle} value="_">{tr('genSepUnder', lang)}</option>
                  <option className={optionStyle} value=".">{tr('genSepDot', lang)}</option>
                  <option className={optionStyle} value=" ">{tr('genSepSpace', lang)}</option>
                </select>
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 w-full cursor-pointer hover:bg-slate-100 dark:hover:bg-white/[0.05]">
                <input
                  type="checkbox"
                  checked={capitalizeWords}
                  onChange={e => setCapitalizeWords(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500"
                />
                <span className="text-xs text-slate-700 dark:text-gray-300 font-medium">{tr('genCapitalizeWords', lang)}</span>
              </label>

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 w-full cursor-pointer hover:bg-slate-100 dark:hover:bg-white/[0.05]">
                <input
                  type="checkbox"
                  checked={includeNumSym}
                  onChange={e => setIncludeNumSym(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500"
                />
                <span className="text-xs text-slate-700 dark:text-gray-300 font-medium">{tr('genIncludeNumberSym', lang)}</span>
              </label>
            </div>
          </div>
        )}

        {genMode === 'pronounceable' && (
          <div className="space-y-6">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="genSylCount" className="text-sm font-semibold text-slate-800 dark:text-gray-200">{tr('genSyllablesCount', lang)}</label>
                <span className="font-mono text-sm font-bold text-purple-700 dark:text-purple-300">{syllablesCount}</span>
              </div>
              <input
                id="genSylCount"
                type="range"
                min={3}
                max={8}
                value={syllablesCount}
                onChange={e => setSyllablesCount(Number(e.target.value))}
                className="w-full h-2 bg-slate-200 dark:bg-white/10 rounded-lg appearance-none cursor-pointer accent-purple-600"
              />
            </div>

            <div>
              <label htmlFor="genPronSep" className="text-xs font-semibold text-slate-600 dark:text-gray-400 block mb-1.5">{tr('genSeparator', lang)}</label>
              <select
                id="genPronSep"
                value={pronSeparator}
                onChange={e => setPronSeparator(e.target.value)}
                className="w-full sm:w-64 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#130b20] border border-slate-200 dark:border-white/15 text-xs text-slate-900 dark:text-white"
              >
                <option className={optionStyle} value="-">{tr('genSepDash', lang)}</option>
                <option className={optionStyle} value="_">{tr('genSepUnder', lang)}</option>
                <option className={optionStyle} value=".">{tr('genSepDot', lang)}</option>
              </select>
            </div>
          </div>
        )}

        {genMode === 'pin' && (
          <div className="space-y-6">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="genPinLen" className="text-sm font-semibold text-slate-800 dark:text-gray-200">{tr('genPinLength', lang)}</label>
                <span className="font-mono text-sm font-bold text-purple-700 dark:text-purple-300">{pinLength}</span>
              </div>
              <input
                id="genPinLen"
                type="range"
                min={4}
                max={12}
                value={pinLength}
                onChange={e => setPinLength(Number(e.target.value))}
                className="w-full h-2 bg-slate-200 dark:bg-white/10 rounded-lg appearance-none cursor-pointer accent-purple-600"
              />
            </div>

            <label className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 cursor-pointer hover:bg-slate-100 dark:hover:bg-white/[0.05]">
              <input
                type="checkbox"
                checked={avoidTrivialPin}
                onChange={e => setAvoidTrivialPin(e.target.checked)}
                className="rounded text-purple-600 focus:ring-purple-500"
              />
              <span className="text-xs text-slate-700 dark:text-gray-300 font-medium">{tr('genPinAvoidTrivial', lang)}</span>
            </label>
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-slate-200 dark:border-white/[0.05] flex items-center justify-end gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleGenerateBatch}
            className="flex items-center gap-2 py-3 px-4 rounded-2xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-gray-200 font-semibold text-sm transition-all"
          >
            <Layers className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <span>{tr('genBatchBtn', lang)}</span>
          </button>

          <button
            type="button"
            onClick={handleGenerate}
            className="flex items-center gap-2 py-3 px-6 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-semibold text-sm shadow-md shadow-purple-600/20 transition-all"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{tr('generateBtn', lang)}</span>
          </button>
        </div>
      </SpotlightCard>
    </div>
  );
};
