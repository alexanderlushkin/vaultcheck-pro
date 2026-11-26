import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Atom,
  Clock,
  Cpu,
  DollarSign,
  Flame,
  Gauge,
  Leaf,
  Lock,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Zap
} from 'lucide-react';
import { computeMetrics } from '../core/analyzers/strength.ts';
import { cyberAudio } from '../core/audio/cyberAudio.ts';
import { benchmarkLocalCrypto, type LocalCryptoBenchmarkResult } from '../core/crypto/crypto.ts';
import { ZeroTelemetry } from '../diagnostics/zeroTelemetry.ts';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';
import {
  formatSimCo2,
  formatSimCost,
  formatSimEnergy,
  formatSimTime,
  SIM_HASH_PROFILES,
  simulateAttacks,
  type AttackVectorResult,
  type SimHashProfile
} from '../simulator/attackSimulator.ts';
import { RollingCounterDigits } from './components/RollingNumber.tsx';
import { SpotlightCard } from './components/SpotlightCard.tsx';

interface AttackSimulatorTabProps {
  currentPassword: string;
  currentEntropy: number;
  lang: Lang;
  onSimulationRun?: () => void;
}

const HASH_PROFILE_KEYS: SimHashProfile[] = ['raw_md5', 'sha256', 'pbkdf2', 'bcrypt', 'argon2id'];
const GPU_PRESETS = [1, 8, 64, 256, 1024];

const RADAR_BLIPS = [
  { id: 'rainbow', x: 26, y: 30 },
  { id: 'dictionary_rules', x: 72, y: 26 },
  { id: 'gpu_farm', x: 76, y: 68 },
  { id: 'asic_cluster', x: 32, y: 74 },
  { id: 'grover_quantum', x: 52, y: 48 }
];

export const AttackSimulatorTab: React.FC<AttackSimulatorTabProps> = ({
  currentPassword,
  lang,
  onSimulationRun
}) => {
  const isEn = lang === 'en';
  const [customPassword, setCustomPassword] = useState(currentPassword || 'password123');
  const [hashProfile, setHashProfile] = useState<SimHashProfile>('raw_md5');
  const [gpuCount, setGpuCount] = useState(8);
  const [electricityRate, setElectricityRate] = useState(0.16);

  // Local CPU Web Crypto Benchmark state
  const [isBenchmarking, setIsBenchmarking] = useState(false);
  const [benchmark, setBenchmark] = useState<LocalCryptoBenchmarkResult | null>(null);

  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationProgress, setSimulationProgress] = useState(0);
  const [testedHashes, setTestedHashes] = useState<number>(0);
  const [liveRateHps, setLiveRateHps] = useState<number>(0);
  const [remainingSpaces, setRemainingSpaces] = useState<number>(0);
  const [remainingSecondsSim, setRemainingSecondsSim] = useState<number>(0);
  const [sampleCandidate, setSampleCandidate] = useState<string>('0x00000000...');
  const [matrixCells, setMatrixCells] = useState<string[]>(() =>
    Array.from({ length: 24 }, (_, i) => ((i * 37 + 19) & 255).toString(16).toUpperCase().padStart(2, '0'))
  );
  const [elapsedMs, setElapsedMs] = useState(0);
  const [vectorStatuses, setVectorStatuses] = useState<Record<string, 'pending' | 'searching' | 'done'>>({});
  const [completed, setCompleted] = useState(false);

  const animTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hashTickerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTimers = () => {
    if (animTimerRef.current) {
      clearInterval(animTimerRef.current);
      animTimerRef.current = null;
    }
    if (hashTickerRef.current) {
      clearInterval(hashTickerRef.current);
      hashTickerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopTimers();
  }, []);

  // Sync incoming password from Analyzer tab
  useEffect(() => {
    if (currentPassword) {
      stopTimers();
      setIsSimulating(false);
      setCustomPassword(currentPassword);
    }
  }, [currentPassword]);

  // Always live-computed simulation summary — zero stale state!
  const activeSimulation = useMemo(() => {
    const target = customPassword || 'password123';
    const entropy = computeMetrics(target, null, { context: '' }).entropy;
    return simulateAttacks(target, entropy, hashProfile, {
      gpuCount,
      electricityUsdPerKwh: electricityRate
    });
  }, [customPassword, hashProfile, gpuCount, electricityRate]);

  const handleSelectProfile = (profile: SimHashProfile) => {
    stopTimers();
    setIsSimulating(false);
    setHashProfile(profile);
  };

  const handleRunBenchmark = async () => {
    if (isBenchmarking) return;
    setIsBenchmarking(true);
    try {
      const res = await benchmarkLocalCrypto();
      setBenchmark(res);
      ZeroTelemetry.log('BENCHMARK_RUN', { durationMs: res.pbkdf2600kMs });
      cyberAudio.playSuccessChime();
    } finally {
      setIsBenchmarking(false);
    }
  };

  const handleSimulate = (pwdToSimulate?: string) => {
    const target = (pwdToSimulate !== undefined ? pwdToSimulate : customPassword).trim();
    if (!target) return;

    stopTimers();

    const metrics = computeMetrics(target, null, { context: '' });
    const summary = simulateAttacks(target, metrics.entropy, hashProfile, {
      gpuCount,
      electricityUsdPerKwh: electricityRate
    });

    ZeroTelemetry.log('SIMULATOR_RUN', {
      entropy: metrics.entropy,
      hashProfile,
      attackMethod: summary.fastestVector.id
    });
    onSimulationRun?.();

    setIsSimulating(true);
    setCompleted(false);
    setSimulationProgress(0);
    setElapsedMs(0);
    setTestedHashes(0);

    const initialStatuses: Record<string, 'pending' | 'searching' | 'done'> = {};
    for (const v of summary.vectors) initialStatuses[v.id] = 'searching';
    setVectorStatuses(initialStatuses);

    const startTime = Date.now();
    let currentHashes = 0;
    const targetHashes = summary.isLeaked ? 120000 : Math.min(1.44e12, Math.pow(2, Math.min(42, metrics.entropy)));
    const profMult = SIM_HASH_PROFILES[hashProfile].gpuSpeedMultiplier;
    const peakRate = Math.max(120, Math.round(gpuCount * 1.8e9 * profMult));
    const fastestFiniteSec = isFinite(summary.fastestVector.timeSeconds) ? summary.fastestVector.timeSeconds : 0;

    setRemainingSpaces(targetHashes);
    setLiveRateHps(peakRate);
    setRemainingSecondsSim(fastestFiniteSec);

    const hexChars = '0123456789abcdef';
    const profileLabel = isEn ? SIM_HASH_PROFILES[hashProfile].labelEn : SIM_HASH_PROFILES[hashProfile].labelRu;

    hashTickerRef.current = setInterval(() => {
      const elapsed = Date.now() - startTime;
      setElapsedMs(elapsed);

      const step = Math.max(8500, Math.floor((targetHashes / 28) * (1 + elapsed / 320)));
      currentHashes = Math.min(targetHashes, currentHashes + step);
      setTestedHashes(currentHashes);

      const frac = Math.min(1, currentHashes / Math.max(1, targetHashes));
      setRemainingSpaces(Math.max(0, Math.round(targetHashes - currentHashes)));
      setRemainingSecondsSim(Math.max(0, fastestFiniteSec * (1 - frac)));

      const jitterFactor = 0.92 + (((elapsed * 13) % 17) / 100);
      setLiveRateHps(Math.max(1, Math.round(peakRate * jitterFactor)));

      let fakeDigest = '';
      for (let i = 0; i < 24; i++) {
        fakeDigest += hexChars[(elapsed * (i + 3) + i * 17) & 15];
      }
      setSampleCandidate(`${profileLabel.split(' ')[0].toLowerCase()}$${fakeDigest}...`);

      setMatrixCells(prev =>
        prev.map((_, idx) =>
          (((elapsed >> 4) * (idx + 5) + idx * 41) & 255).toString(16).toUpperCase().padStart(2, '0')
        )
      );
    }, 55);

    let progress = 0;
    animTimerRef.current = setInterval(() => {
      progress += 4;
      setSimulationProgress(Math.min(100, progress));

      if (progress >= 20) setVectorStatuses(prev => ({ ...prev, rainbow: 'done' }));
      if (progress >= 45) setVectorStatuses(prev => ({ ...prev, dictionary_rules: 'done' }));
      if (progress >= 70) setVectorStatuses(prev => ({ ...prev, gpu_farm: 'done' }));
      if (progress >= 85) setVectorStatuses(prev => ({ ...prev, asic_cluster: 'done' }));
      if (progress >= 100) {
        stopTimers();
        setVectorStatuses({
          rainbow: 'done',
          dictionary_rules: 'done',
          gpu_farm: 'done',
          asic_cluster: 'done',
          grover_quantum: 'done'
        });
        setTestedHashes(targetHashes);
        setRemainingSpaces(0);
        setRemainingSecondsSim(0);
        setLiveRateHps(peakRate);
        setIsSimulating(false);
        setCompleted(true);
        if (summary.fastestVector.isEffective) {
          cyberAudio.playAlert();
        } else {
          cyberAudio.playSuccessChime();
        }
      }
    }, 60);
  };

  const getVectorStatusBadge = (vector: AttackVectorResult) => {
    const status = vectorStatuses[vector.id];
    if (isSimulating && status === 'searching') {
      return (
        <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 animate-pulse">
          <Activity className="w-3 h-3 animate-spin" />
          <span>{tr('simStatusSearching', lang)}</span>
        </span>
      );
    }

    if (vector.statusReason === 'cracked') {
      return (
        <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-red-500/20 text-red-600 dark:text-red-300 border border-red-500/30">
          <ShieldAlert className="w-3 h-3 text-red-500 dark:text-red-400" />
          <span>{tr('simStatusCracked', lang)} ({isEn ? vector.timeFormattedEn : vector.timeFormattedRu})</span>
        </span>
      );
    }

    if (vector.statusReason === 'salt_defeated') {
      return (
        <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
          <ShieldCheck className="w-3 h-3 text-emerald-500 dark:text-emerald-400" />
          <span>{tr('simStatusSaltDefeated', lang)}</span>
        </span>
      );
    }

    if (vector.statusReason === 'exhausted') {
      return (
        <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
          <ShieldCheck className="w-3 h-3 text-emerald-500 dark:text-emerald-400" />
          <span>{tr('simStatusExhausted', lang)}</span>
        </span>
      );
    }

    return (
      <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
        <ShieldCheck className="w-3 h-3 text-emerald-500 dark:text-emerald-400" />
        <span>{tr('simStatusBudgetExceeded', lang)}</span>
      </span>
    );
  };

  const fastest = activeSimulation.fastestVector;
  const winningCost = fastest.costUsd || 0;
  const winningEnergy = fastest.energyKwh || 0;
  const currentProfileLabel = isEn ? SIM_HASH_PROFILES[hashProfile].labelEn : SIM_HASH_PROFILES[hashProfile].labelRu;

  return (
    <div className="space-y-6">
      {/* Target Control Header & Live Cyber Radar Arena */}
      <SpotlightCard tone="cyber" className="p-6 md:p-8 space-y-5">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <Cpu className="w-6 h-6 text-purple-600 dark:text-purple-400" />
              <span>{tr('simTitle', lang)}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1 max-w-2xl">
              {tr('simSubtitle', lang)}
            </p>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <input
              type="text"
              value={customPassword}
              onChange={e => setCustomPassword(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleSimulate();
              }}
              placeholder={tr('simCustomPlaceholder', lang)}
              data-sensitive
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-black/60 border border-slate-300 dark:border-purple-500/30 text-xs text-slate-900 dark:text-white font-mono placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50 w-full md:w-64 shadow-inner"
            />
            <button
              type="button"
              onClick={() => handleSimulate()}
              disabled={isSimulating || !customPassword.trim()}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-semibold text-xs transition-all shadow-md shadow-purple-600/30 shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{tr('simBtnSimulate', lang)}</span>
            </button>
          </div>
        </div>

        {/* KDF / Hash Algorithm Selector Bar */}
        <div className="pt-4 border-t border-slate-200 dark:border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-gray-300">
            <Lock className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
            <span>{tr('simHashProfileLabel', lang)}</span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {HASH_PROFILE_KEYS.map(key => {
              const info = SIM_HASH_PROFILES[key];
              const active = hashProfile === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectProfile(key)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold transition-all border ${
                    active
                      ? 'bg-purple-600 text-white border-purple-500 shadow-sm shadow-purple-500/25'
                      : 'bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-gray-400 border-slate-200 dark:border-white/10 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isEn ? info.labelEn : info.labelRu}
                  {info.isSalted && (
                    <span className={`ml-1.5 text-[9px] px-1 py-0.2 rounded ${active ? 'bg-white/20 text-white' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'}`}>
                      SALT
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Attacker Rig Configurator & Local CPU Web Crypto Micro-Benchmark */}
        <div className="pt-4 border-t border-slate-200 dark:border-white/[0.06] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-gray-300">
              <Sliders className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              {tr('simGpuCountLabel', lang)}
            </span>
            <div className="flex items-center gap-1">
              {GPU_PRESETS.map(cnt => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setGpuCount(cnt)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border transition-all ${
                    gpuCount === cnt
                      ? 'bg-purple-600 text-white border-purple-500 shadow-xs'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-400 border-slate-200 dark:border-white/10'
                  }`}
                >
                  {cnt}×
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-slate-600 dark:text-gray-400 font-mono">
              <span>{tr('simElecRateLabel', lang)}</span>
              <select
                value={electricityRate}
                onChange={e => setElectricityRate(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#130b20] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white text-[11px]"
              >
                <option className="bg-white dark:bg-[#130b20]" value={0.08}>$0.08</option>
                <option className="bg-white dark:bg-[#130b20]" value={0.16}>$0.16</option>
                <option className="bg-white dark:bg-[#130b20]" value={0.30}>$0.30</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={handleRunBenchmark}
              disabled={isBenchmarking}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-200 transition-all"
            >
              <Gauge className={`w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 ${isBenchmarking ? 'animate-spin' : ''}`} />
              <span>{isBenchmarking ? tr('simBenchmarkRunning', lang) : tr('simBenchmarkBtn', lang)}</span>
            </button>
            {benchmark && (
              <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 px-2.5 py-1 rounded-xl">
                CPU: {benchmark.sha256HashesPerSec.toLocaleString()} SHA-256/s · PBKDF2-600k ≈ {(benchmark.pbkdf2600kMs / 1000).toFixed(2)}s
              </span>
            )}
          </div>
        </div>

        {/* Live Cyber Radar + Matrix Collision Arena Display */}
        {(isSimulating || completed) && (
          <div className="p-5 rounded-2xl bg-slate-100/90 dark:bg-black/65 border border-purple-300/80 dark:border-purple-500/40 space-y-4 font-mono">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              {/* Animated Conic Collision Radar */}
              <div className="lg:col-span-4 flex flex-col items-center justify-center p-3 rounded-2xl bg-white/80 dark:bg-slate-950/80 border border-slate-200 dark:border-cyan-500/25">
                <div className="flex items-center justify-between w-full text-[10px] uppercase tracking-wider text-slate-500 dark:text-cyan-300/90 mb-2">
                  <span>{tr('simRadarTitle', lang)}</span>
                  <span className={`font-bold ${isSimulating ? 'text-amber-500 animate-pulse' : fastest.isEffective ? 'text-red-500' : 'text-emerald-500'}`}>
                    {isSimulating ? 'SCANNING' : fastest.isEffective ? 'COLLISION' : 'SHIELDED'}
                  </span>
                </div>

                <div className="relative w-32 h-32 rounded-full border border-purple-400/40 dark:border-cyan-400/35 bg-slate-950/95 overflow-hidden shadow-[0_0_24px_rgba(34,211,238,0.16)]">
                  {/* Concentric distance circles */}
                  <div className="absolute inset-3 rounded-full border border-cyan-500/20 pointer-events-none" />
                  <div className="absolute inset-7 rounded-full border border-purple-400/25 pointer-events-none" />
                  <div className="absolute inset-12 rounded-full border border-cyan-400/35 pointer-events-none" />
                  {/* Crosshair axes */}
                  <div className="absolute inset-x-0 top-1/2 h-px bg-cyan-500/20 pointer-events-none" />
                  <div className="absolute inset-y-0 left-1/2 w-px bg-cyan-500/20 pointer-events-none" />

                  {/* Rotating GPU Conic Radar Sweep */}
                  <div
                    className={`absolute inset-0 rounded-full ${isSimulating ? 'vc-radar-sweep' : ''}`}
                    style={{
                      background:
                        'conic-gradient(from 0deg, rgba(34, 211, 238, 0.45) 0deg, rgba(168, 85, 247, 0.2) 55deg, transparent 115deg, transparent 360deg)',
                      opacity: isSimulating ? 1 : 0.35
                    }}
                  />

                  {/* Vector Status Blips */}
                  {RADAR_BLIPS.map(blip => {
                    const vec = activeSimulation.vectors.find(v => v.id === blip.id);
                    const done = vectorStatuses[blip.id] === 'done' || completed;
                    const colorCls = !done
                      ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24] animate-ping'
                      : vec?.isEffective
                      ? 'bg-red-500 shadow-[0_0_10px_#ef4444]'
                      : 'bg-emerald-400 shadow-[0_0_8px_#34d399]';

                    return (
                      <span
                        key={blip.id}
                        className={`absolute w-2.5 h-2.5 -ml-1 -mt-1 rounded-full ${colorCls}`}
                        style={{ left: `${blip.x}%`, top: `${blip.y}%` }}
                        title={vec ? (isEn ? vec.titleEn : vec.titleRu) : blip.id}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Rolling Digital Telemetry Counters & Matrix Hex Grid */}
              <div className="lg:col-span-8 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-xl bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-white/10">
                    <span className="text-[10px] uppercase text-slate-500 dark:text-gray-400 block">
                      {tr('simThroughputLive', lang)}
                    </span>
                    <div className="text-sm font-bold text-cyan-600 dark:text-cyan-300 mt-0.5 truncate">
                      <RollingCounterDigits value={`${liveRateHps.toLocaleString()} H/s`} />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-white/10">
                    <span className="text-[10px] uppercase text-slate-500 dark:text-gray-400 block">
                      {tr('simRemainingSpace', lang)}
                    </span>
                    <div className="text-sm font-bold text-purple-700 dark:text-purple-300 mt-0.5 truncate">
                      <RollingCounterDigits value={remainingSpaces.toLocaleString()} />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-white/10">
                    <span className="text-[10px] uppercase text-slate-500 dark:text-gray-400 block">
                      {isSimulating ? (isEn ? 'Sim ETA Countdown' : 'Осталось (симул.)') : tr('simElapsedTime', lang)}
                    </span>
                    <div className="text-sm font-bold text-emerald-600 dark:text-emerald-300 mt-0.5 truncate">
                      <RollingCounterDigits
                        value={
                          isSimulating && remainingSecondsSim > 0
                            ? formatSimTime(remainingSecondsSim, lang)
                            : `${(elapsedMs / 1000).toFixed(2)}s`
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* Live Hex Collision Matrix Grid */}
                <div className="relative p-2.5 rounded-xl bg-slate-950/90 border border-purple-500/25 overflow-hidden">
                  {isSimulating && (
                    <div className="vc-matrix-scanline pointer-events-none absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-transparent via-cyan-400/25 to-transparent" />
                  )}
                  <div className="flex items-center justify-between text-[10px] text-gray-400 mb-1.5">
                    <span className="truncate">[{sampleCandidate}]</span>
                    <span className="text-purple-300 font-bold shrink-0">
                      {tr('simHashesTested', lang)}: <RollingCounterDigits value={testedHashes.toLocaleString()} /> · {simulationProgress}%
                    </span>
                  </div>
                  <div className="grid grid-cols-8 sm:grid-cols-12 gap-1 text-[10px] text-center">
                    {matrixCells.map((hex, i) => (
                      <span
                        key={i}
                        className={`py-0.5 rounded font-mono ${
                          i % 7 === (elapsedMs >> 6) % 7 && isSimulating
                            ? 'bg-cyan-500/30 text-cyan-200 font-bold'
                            : 'bg-white/[0.04] text-purple-300/80'
                        }`}
                      >
                        {hex}
                      </span>
                    ))}
                  </div>
                </div>

                {/* GPU Scaled Progress Track */}
                <div className="w-full h-2.5 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden p-0.5">
                  <div
                    className="h-full bg-gradient-to-r from-purple-500 via-pink-500 to-cyan-400 rounded-full origin-left"
                    style={{
                      transform: `scaleX(${Math.max(0.02, simulationProgress / 100)})`,
                      transition: 'transform 120ms cubic-bezier(0.16, 1, 0.3, 1)',
                      willChange: 'transform'
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Post-Simulation Results Banner */}
        {completed && (
          <div className="vc-stagger-in p-5 rounded-2xl bg-purple-50 dark:bg-[#140a24] dark:bg-gradient-to-r dark:from-purple-950/70 dark:via-indigo-950/50 dark:to-purple-950/70 border border-purple-200 dark:border-purple-500/40 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                <div>
                  <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-gray-400 block">
                    {tr('simWinningVector', lang)} ({currentProfileLabel})
                  </span>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isEn ? fastest.titleEn : fastest.titleRu}
                  </h4>
                </div>
              </div>

              <div className="flex items-center gap-4 font-mono text-xs flex-wrap">
                <div>
                  <span className="text-[10px] uppercase text-slate-500 dark:text-gray-400 block">{tr('simTimeToCrack', lang)}</span>
                  <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    {isEn ? fastest.timeFormattedEn : fastest.timeFormattedRu}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500 dark:text-gray-400 block">{tr('simSummaryTotalEnergy', lang)}</span>
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-300">
                    {formatSimEnergy(winningEnergy)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500 dark:text-gray-400 block">{tr('simSummaryTotalCost', lang)}</span>
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-300">
                    {formatSimCost(winningCost)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </SpotlightCard>

      {/* 5 Attack Vectors Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {activeSimulation.vectors.map(vector => {
          let Icon = Cpu;
          if (vector.id === 'rainbow') Icon = ShieldAlert;
          else if (vector.id === 'dictionary_rules') Icon = Flame;
          else if (vector.id === 'gpu_farm') Icon = Zap;
          else if (vector.id === 'asic_cluster') Icon = Cpu;
          else if (vector.id === 'grover_quantum') Icon = Atom;

          const isFastest = vector.id === fastest.id;

          return (
            <SpotlightCard
              key={vector.id}
              tone={isFastest ? (vector.isEffective ? 'danger' : 'cyber') : 'default'}
              className={`p-6 flex flex-col justify-between ${
                isFastest ? 'ring-1 ring-purple-500/25' : ''
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-500/20 border border-purple-200 dark:border-purple-500/30 flex items-center justify-center text-purple-600 dark:text-purple-400 shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {isEn ? vector.titleEn : vector.titleRu}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-gray-400 leading-relaxed mb-4 min-h-[32px]">
                  {isEn ? vector.descEn : vector.descRu}
                </p>

                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-white/[0.06] space-y-2 font-mono text-xs mb-4">
                  <div className="flex items-center justify-between text-slate-600 dark:text-gray-400">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                      <span>{tr('simTimeToCrack', lang)}</span>
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {isEn ? vector.timeFormattedEn : vector.timeFormattedRu}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600 dark:text-gray-400">
                    <span className="flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                      <span>{tr('simEnergyLabel', lang)}</span>
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-gray-200">
                      {formatSimEnergy(vector.energyKwh)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600 dark:text-gray-400">
                    <span className="flex items-center gap-1.5">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{tr('simCostLabel', lang)}</span>
                    </span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                      {formatSimCost(vector.costUsd)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600 dark:text-gray-400">
                    <span className="flex items-center gap-1.5">
                      <Leaf className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <span>{tr('simCO2Label', lang)}</span>
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-gray-300">
                      {formatSimCo2(vector.co2Kg)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-white/[0.06] flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-500 dark:text-gray-500 font-mono text-[11px] truncate">{vector.speedLabel}</span>
                {getVectorStatusBadge(vector)}
              </div>
            </SpotlightCard>
          );
        })}
      </div>
    </div>
  );
};
