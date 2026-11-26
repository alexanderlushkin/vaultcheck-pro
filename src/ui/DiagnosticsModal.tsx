import React, { useRef, useState } from 'react';
import { Activity, Cpu, Download, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { motion } from 'motion/react';
import { CompactBloomFilter, getDictCounts, getHibpCacheStats } from '../core/bloom/bloom.ts';
import { ZeroTelemetry, type SessionDiagnostics } from '../diagnostics/zeroTelemetry.ts';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';
import { analyzerWorkerClient } from '../worker/analyzerClient.ts';
import { useFocusTrap } from './hooks/useFocusTrap.ts';

interface DiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Lang;
}

export const DiagnosticsModal: React.FC<DiagnosticsModalProps> = ({ isOpen, onClose, lang }) => {
  const isEn = lang === 'en';
  const modalRef = useRef<HTMLDivElement>(null);
  const [, setRefreshTick] = useState(0);

  useFocusTrap(modalRef, isOpen, onClose);

  if (!isOpen) return null;

  const data: SessionDiagnostics = ZeroTelemetry.getDiagnostics();
  const workerStats = analyzerWorkerClient.getStats();
  const hibpStats = getHibpCacheStats();
  const bloomStats = CompactBloomFilter.stats();
  const dictCounts = getDictCounts();

  const handleReset = () => {
    ZeroTelemetry.reset();
    setRefreshTick(t => t + 1);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="diagTitle"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
    >
      <motion.div
        ref={modalRef}
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
        className="w-full max-w-2xl bg-white/95 dark:bg-slate-900/90 backdrop-blur-2xl border border-emerald-300 dark:border-slate-700/60 rounded-3xl p-6 md:p-8 shadow-2xl relative overflow-hidden max-h-[90vh] flex flex-col justify-between transition-colors outline-none"
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <Activity className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 id="diagTitle" className="text-base font-bold text-slate-900 dark:text-white">
                {tr('diagnosticsBtn', lang)}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-gray-400">
                {isEn ? 'Stage 0 Zero-Telemetry & Runtime Engine Diagnostics' : 'Этап 0: Локальная диагностика сессии и движка (Zero-Telemetry)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white"
            aria-label={tr('closeModal', lang)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto my-5 space-y-4 pr-1 text-xs font-mono">
          {/* Metadata banner */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06] space-y-1.5">
            <div className="flex items-center justify-between text-slate-600 dark:text-gray-400">
              <span>{tr('diagSessionId', lang)}</span>
              <span className="text-emerald-600 dark:text-emerald-300 font-bold">{data.sessionId}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-gray-400">
              <span>{tr('diagStartedAt', lang)}</span>
              <span className="text-slate-800 dark:text-gray-300">{data.startedAt}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-gray-400">
              <span>{tr('diagTotalEvents', lang)}</span>
              <span className="text-slate-900 dark:text-white font-bold">{data.totalEvents}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-gray-400">
              <span className="flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-purple-500" />
                {tr('diagWorkerStatus', lang)}
              </span>
              <span className="text-purple-700 dark:text-purple-300 font-bold">
                {workerStats.mode} ({workerStats.completed} ops · {workerStats.lastDurationMs} ms)
              </span>
            </div>
          </div>

          {/* Engine Runtime Subsystems */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06]">
              <span className="text-slate-500 dark:text-gray-500 block">{isEn ? 'Embedded Dicts' : 'Словари'}</span>
              <span className="text-slate-900 dark:text-white font-bold">
                EN {dictCounts.en} · RU {dictCounts.ru}
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06]">
              <span className="text-slate-500 dark:text-gray-500 block">HIBP LRU Cache</span>
              <span className="text-slate-900 dark:text-white font-bold">
                {hibpStats.size} / {hibpStats.limit} prefixes
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06]">
              <span className="text-slate-500 dark:text-gray-500 block">Bloom Filter</span>
              <span className="text-slate-900 dark:text-white font-bold">
                {(bloomStats.bitsTotal / 8192).toFixed(0)} KB · {(bloomStats.fillRatio * 100).toFixed(1)}%
              </span>
            </div>
          </div>

          {/* Product Hypotheses Status */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06]">
            <span className="text-slate-700 dark:text-gray-400 font-bold block mb-2">{tr('diagHypothesesTitle', lang)}</span>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between py-1 border-b border-slate-200 dark:border-white/[0.04]">
                <span className="text-slate-700 dark:text-gray-300">{tr('diagHyp1', lang)}</span>
                <span className={data.hypotheses.boosterApplied ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-400 dark:text-gray-500'}>
                  {data.hypotheses.boosterApplied ? tr('diagYes', lang) : tr('diagNo', lang)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-200 dark:border-white/[0.04]">
                <span className="text-slate-700 dark:text-gray-300">{tr('diagHyp2', lang)}</span>
                <span className={data.hypotheses.breachResolvedWithin2Min ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-400 dark:text-gray-500'}>
                  {data.hypotheses.breachResolvedWithin2Min ? tr('diagYes', lang) : tr('diagNo', lang)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-700 dark:text-gray-300">{tr('diagHyp3', lang)}</span>
                <span className={data.hypotheses.keyboardOnlyNavDetected ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-400 dark:text-gray-500'}>
                  {data.hypotheses.keyboardOnlyNavDetected ? tr('diagYes', lang) : tr('diagNo', lang)}
                </span>
              </div>
            </div>
          </div>

          {/* Privacy Guarantee */}
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-500/20 text-emerald-800 dark:text-emerald-200 text-[11px] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{tr('diagPrivacyNote', lang)}</span>
          </div>

          {/* Events Log Preview */}
          <div className="p-3.5 rounded-2xl bg-slate-100 dark:bg-black/50 border border-slate-200 dark:border-white/[0.05] max-h-48 overflow-y-auto space-y-1">
            <span className="text-[10px] uppercase text-slate-500 dark:text-gray-500 font-bold block mb-1">{tr('diagRecentLogs', lang)}</span>
            {data.events.slice(-12).reverse().map(evt => (
              <div key={evt.id} className="flex items-center justify-between text-[11px] text-slate-600 dark:text-gray-400 py-0.5">
                <span className="text-purple-700 dark:text-purple-300">{evt.type}</span>
                <span className="text-slate-400 dark:text-gray-500 text-[10px]">{new Date(evt.timestamp).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Footer actions */}
        <div className="pt-4 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => ZeroTelemetry.downloadDiagnostics()}
              className="flex items-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition-all shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tr('downloadDiagnosticsJson', lang)}</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-300 transition-all"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{tr('diagResetBtn', lang)}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="py-2 px-4 rounded-xl bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/20 text-xs font-semibold text-slate-800 dark:text-white transition-all"
          >
            {tr('closeModal', lang)}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
