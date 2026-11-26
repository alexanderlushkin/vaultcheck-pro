import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  GitCompare,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  Trophy,
  WifiOff,
  XCircle
} from 'lucide-react';
import { CopyButton } from './components/CopyButton.tsx';
import { SpotlightCard } from './components/SpotlightCard.tsx';
import {
  buildFacts,
  checkCompliance,
  computeMetrics,
  evaluateServicePolicies,
  evaluateStrength,
  formatBits
} from '../core/analyzers/strength.ts';
import { checkHibpBreach, getKnownLeakCount, isOfflineLeaked } from '../core/bloom/bloom.ts';
import { escapeCSV, fastFingerprint, strLen } from '../core/crypto/crypto.ts';
import type { BreachStatus } from '../core/models/types.ts';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';

interface CompareTabProps {
  lang: Lang;
  networkEnabled: boolean;
  onCopyPassword: (pwd: string) => void;
  onInspectPassword?: (pwd: string) => void;
}

interface Slot {
  id: string;
  value: string;
}

interface SlotBreach {
  status: BreachStatus;
  count: number;
}

const MAX_SLOTS = 5;
const MIN_SLOTS = 2;
const HIBP_DEBOUNCE_MS = 450;

let slotSeq = 0;
const makeSlot = (value = ''): Slot => ({ id: `slot_${++slotSeq}`, value });

export const CompareTab: React.FC<CompareTabProps> = ({
  lang,
  networkEnabled,
  onCopyPassword,
  onInspectPassword
}) => {
  const isEn = lang === 'en';
  const [slots, setSlots] = useState<Slot[]>(() => [
    makeSlot('password123'),
    makeSlot('Tr0ub4dor&3'),
    makeSlot('correct-horse-battery-staple')
  ]);
  const [maskedSlots, setMaskedSlots] = useState<Record<string, boolean>>({});
  // Keyed by fastFingerprint (never stores raw plaintext passwords as state object keys)
  const [hibpResults, setHibpResults] = useState<Record<string, SlotBreach>>({});
  const [retrySeed, setRetrySeed] = useState(0);

  const handleAdd = () => {
    if (slots.length < MAX_SLOTS) setSlots(prev => [...prev, makeSlot()]);
  };

  const handleRemove = (id: string) => {
    setSlots(prev => (prev.length > MIN_SLOTS ? prev.filter(s => s.id !== id) : prev));
  };

  const handleUpdate = (id: string, value: string) => {
    setSlots(prev => prev.map(s => (s.id === id ? { ...s, value } : s)));
  };

  const toggleMaskSlot = (id: string) => {
    setMaskedSlots(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Clear cached error statuses whenever network is re-enabled or user requests retry
  useEffect(() => {
    if (!networkEnabled) return;
    setHibpResults(prev => {
      let changed = false;
      const next: Record<string, SlotBreach> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (v.status === 'error') changed = true;
        else next[k] = v;
      }
      return changed ? next : prev;
    });
  }, [networkEnabled, retrySeed]);

  // Debounced, abortable parallel k-Anonymity HIBP range checks
  useEffect(() => {
    if (!networkEnabled) return;
    const pendingMap = new Map<string, string>();
    for (const s of slots) {
      if (!s.value.trim()) continue;
      const fp = fastFingerprint(s.value);
      if (!(fp in hibpResults)) pendingMap.set(fp, s.value);
    }
    if (pendingMap.size === 0) return;

    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(async () => {
      const entries = Array.from(pendingMap.entries());
      const results = await Promise.all(
        entries.map(async ([fp, pwd]) => {
          try {
            const r = await checkHibpBreach(pwd, { signal: controller.signal });
            return [fp, { status: r.status, count: r.count } as SlotBreach] as const;
          } catch {
            return [fp, { status: 'error', count: 0 } as SlotBreach] as const;
          }
        })
      );
      if (cancelled) return;
      setHibpResults(prev => {
        const next = { ...prev };
        for (const [fp, res] of results) next[fp] = res;
        return next;
      });
    }, HIBP_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [slots, networkEnabled, hibpResults, retrySeed]);

  const evaluated = useMemo(() => {
    const isolated = { context: '' as const };
    return slots.map((slot, index) => {
      const pwd = slot.value;
      if (!pwd.trim()) return { slot, index, pwd, empty: true as const };

      const m = computeMetrics(pwd, null, isolated);
      const facts = buildFacts(pwd, isolated);
      const fp = fastFingerprint(pwd);

      let breach: SlotBreach;
      const knownCount = getKnownLeakCount(pwd);
      if (!networkEnabled) {
        if (knownCount > 0) breach = { status: 'found', count: knownCount };
        else if (isOfflineLeaked(pwd, m.entropy)) breach = { status: 'found', count: 0 };
        else breach = { status: 'unchecked', count: 0 };
      } else {
        const online = hibpResults[fp];
        if (online) breach = online;
        else if (knownCount > 0) breach = { status: 'found', count: knownCount };
        else breach = { status: 'checking', count: 0 };
      }

      const isLeaked = breach.status === 'found';
      const s = evaluateStrength(pwd, m, breach.status, facts, lang, isolated);
      const comp = checkCompliance(pwd, m, isLeaked, facts.isCommon, facts, isolated);
      const services = evaluateServicePolicies(pwd, m, isLeaked, facts, isolated);
      const capReasons = s.reasons.filter(r => r.startsWith('−×')).slice(0, 2);
      return { slot, index, pwd, empty: false as const, m, s, comp, services, breach, isLeaked, capReasons };
    });
  }, [slots, lang, networkEnabled, hibpResults]);

  // Strict tie-aware Best & Worst candidate calculation
  const { bestId, worstId } = useMemo(() => {
    const filled = evaluated.filter((e): e is Exclude<(typeof evaluated)[number], { empty: true }> => !e.empty);
    if (filled.length < 2) return { bestId: null, worstId: null };
    if (filled.some(e => e.breach.status === 'checking')) return { bestId: null, worstId: null };

    const cmp = (a: (typeof filled)[number], b: (typeof filled)[number]) =>
      (Number(!a.isLeaked) - Number(!b.isLeaked)) ||
      (a.s.level - b.s.level) ||
      (a.m.entropy - b.m.entropy);

    let best = filled[0];
    let worst = filled[0];
    for (const e of filled) {
      if (cmp(e, best) > 0) best = e;
      if (cmp(e, worst) < 0) worst = e;
    }

    // If all candidates tie completely, award neither Best nor Worst
    if (cmp(best, worst) === 0) {
      return { bestId: null, worstId: null };
    }

    return {
      bestId: !best.isLeaked ? best.slot.id : null,
      worstId: worst.slot.id !== best.slot.id ? worst.slot.id : null
    };
  }, [evaluated]);

  const filledCandidates = useMemo(
    () => evaluated.filter((e): e is Exclude<(typeof evaluated)[number], { empty: true }> => !e.empty),
    [evaluated]
  );

  const hasAnyError = filledCandidates.some(c => c.breach.status === 'error');
  const maxEntropy = Math.max(1, ...filledCandidates.map(c => c.m.entropy));

  const handleExportCSV = () => {
    if (filledCandidates.length === 0) return;
    const headers = ['Candidate', 'Mask', 'Length', 'Charset', 'EntropyBits', 'Level', 'Rank', 'BreachStatus', 'NIST', 'PCI_DSS', 'OWASP'];
    const rows = [headers.join(',')];
    for (const item of filledCandidates) {
      rows.push([
        escapeCSV(`#${item.index + 1}`),
        escapeCSV('•'.repeat(Math.max(6, strLen(item.pwd)))),
        escapeCSV(item.m.length),
        escapeCSV(item.m.charset),
        escapeCSV(formatBits(item.m.entropy)),
        escapeCSV(`L${item.s.level}`),
        escapeCSV(item.s.rank),
        escapeCSV(item.breach.status),
        escapeCSV(item.comp.nist ? 'PASS' : 'FAIL'),
        escapeCSV(item.comp.pci ? 'PASS' : 'FAIL'),
        escapeCSV(item.comp.owasp ? 'PASS' : 'FAIL')
      ].join(','));
    }
    const blob = new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vaultcheck-comparison-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportJSON = () => {
    if (filledCandidates.length === 0) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      candidates: filledCandidates.map(item => ({
        candidate: `#${item.index + 1}`,
        mask: '•'.repeat(Math.max(6, strLen(item.pwd))),
        length: item.m.length,
        charset: item.m.charset,
        entropyBits: item.m.entropy,
        level: item.s.level,
        rank: item.s.rank,
        breachStatus: item.breach.status,
        breachCount: item.breach.count,
        compliance: item.comp,
        servicePolicies: item.services.map(sp => ({
          id: sp.id,
          name: sp.name,
          passed: sp.passed,
          rule: isEn ? sp.ruleEn : sp.ruleRu
        }))
      }))
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vaultcheck-comparison-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const renderBreach = (breach: SlotBreach) => {
    const base = 'mt-3 px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 border';
    switch (breach.status) {
      case 'checking':
        return (
          <div className={`${base} bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300`}>
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{tr('compareBreachChecking', lang)}</span>
          </div>
        );
      case 'found':
        return (
          <div className={`${base} bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-500/40 text-red-700 dark:text-red-300`}>
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {breach.count > 0
                ? `${tr('compareBreachFound', lang)}: ${breach.count.toLocaleString(isEn ? 'en-US' : 'ru-RU')} ${isEn ? 'times' : 'раз'}`
                : tr('compareBreachFoundLocal', lang)}
            </span>
          </div>
        );
      case 'clean':
        return (
          <div className={`${base} bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300`}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('compareBreachClean', lang)}</span>
          </div>
        );
      case 'short':
        return (
          <div className={`${base} bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-400`}>
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('compareBreachShort', lang)}</span>
          </div>
        );
      case 'error':
        return (
          <div className={`${base} bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-400`}>
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('compareBreachError', lang)}</span>
          </div>
        );
      default:
        return (
          <div className={`${base} bg-slate-50 dark:bg-white/[0.03] border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-400`}>
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('compareBreachOffline', lang)}</span>
          </div>
        );
    }
  };

  const passFail = (ok: boolean) => (
    <span className={ok ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-red-600 dark:text-red-400 font-bold'}>
      {ok ? 'PASS' : 'FAIL'}
    </span>
  );

  return (
    <div className="space-y-6">
      <SpotlightCard className="p-6 md:p-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <GitCompare className="w-6 h-6 text-purple-600 dark:text-purple-400" />
              <span>{tr('compareTitle', lang)}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              {tr('compareSubtitle', lang)}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {hasAnyError && networkEnabled && (
              <button
                type="button"
                onClick={() => setRetrySeed(s => s + 1)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-100 dark:bg-amber-950/40 hover:bg-amber-200 dark:hover:bg-amber-900/50 border border-amber-300 dark:border-amber-500/40 text-xs font-semibold text-amber-800 dark:text-amber-200 transition-all"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{tr('compareRetryHibpBtn', lang)}</span>
              </button>
            )}

            {filledCandidates.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-200 transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{tr('compareExportCsvBtn', lang)}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJSON}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-200 transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{tr('compareExportJsonBtn', lang)}</span>
                </button>
              </>
            )}

            {slots.length < MAX_SLOTS && (
              <button
                type="button"
                onClick={handleAdd}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs transition-all shadow-md"
              >
                <Plus className="w-4 h-4" />
                <span>{tr('compareAddBtn', lang)}</span>
              </button>
            )}
          </div>
        </div>

        {/* Password Inputs Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3 mb-8">
          {slots.map((slot, idx) => {
            const isMasked = Boolean(maskedSlots[slot.id]);
            return (
              <div key={slot.id} className="relative">
                <input
                  type={isMasked ? 'password' : 'text'}
                  value={slot.value}
                  onChange={e => handleUpdate(slot.id, e.target.value)}
                  placeholder={`${tr('compareCandidatePlaceholder', lang)} #${idx + 1}`}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={256}
                  data-sensitive
                  className="w-full pl-3 pr-14 py-2.5 rounded-xl bg-slate-100 dark:bg-black/50 border border-slate-300 dark:border-white/10 text-xs text-slate-900 dark:text-white font-mono placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50"
                />
                <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => toggleMaskSlot(slot.id)}
                    className="text-slate-400 dark:text-gray-400 hover:text-purple-600 dark:hover:text-white p-1"
                    title={isMasked ? (isEn ? 'Show' : 'Показать') : (isEn ? 'Mask' : 'Скрыть')}
                    aria-label={isMasked ? (isEn ? 'Show' : 'Показать') : (isEn ? 'Mask' : 'Скрыть')}
                  >
                    {isMasked ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  {slots.length > MIN_SLOTS && (
                    <button
                      type="button"
                      onClick={() => handleRemove(slot.id)}
                      className="text-slate-400 dark:text-gray-400 hover:text-red-500 dark:hover:text-red-400 p-1"
                      title={tr('compareRemove', lang)}
                      aria-label={tr('compareRemove', lang)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Side-by-Side Comparison Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {evaluated.map((item, idx) => {
            if (item.empty) {
              return (
                <div
                  key={item.slot.id}
                  className="p-5 rounded-2xl bg-slate-50/60 dark:bg-black/20 border-2 border-dashed border-slate-300/80 dark:border-white/10 flex flex-col items-center justify-center text-center min-h-[320px] transition-all"
                >
                  <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 flex items-center justify-center mb-3">
                    <GitCompare className="w-5 h-5 opacity-70" />
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-gray-400 font-semibold uppercase">
                    {tr('compareCandidatePlaceholder', lang)} #{idx + 1}
                  </span>
                  <p className="text-xs text-slate-400 dark:text-gray-500 mt-2 max-w-[140px]">
                    {tr('compareEnterHint', lang)}
                  </p>
                </div>
              );
            }

            const isBest = bestId === item.slot.id;
            const isWorst = worstId === item.slot.id;
            const isMasked = Boolean(maskedSlots[item.slot.id]);
            const barWidth = Math.min(100, Math.round((item.m.entropy / maxEntropy) * 100));

            return (
              <div
                key={item.slot.id}
                className={`relative p-5 rounded-2xl bg-slate-50 dark:bg-black/40 border flex flex-col justify-between transition-colors shadow-xs ${
                  item.isLeaked
                    ? 'border-red-300 dark:border-red-500/40'
                    : isBest
                    ? 'border-emerald-400 dark:border-emerald-500/50 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 dark:border-white/[0.08]'
                }`}
              >
                {isBest && (
                  <span className="absolute -top-2.5 left-4 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500 text-white flex items-center gap-1 shadow-sm">
                    <Trophy className="w-3 h-3" />
                    {tr('compareBestPick', lang)}
                  </span>
                )}
                {!isBest && isWorst && (
                  <span className="absolute -top-2.5 left-4 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500 text-white flex items-center gap-1 shadow-sm">
                    <AlertTriangle className="w-3 h-3" />
                    {tr('compareWorstPick', lang)}
                  </span>
                )}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[10px] font-mono text-slate-500 dark:text-gray-500 uppercase">
                      {tr('compareCandidatePlaceholder', lang)} #{idx + 1}
                    </span>
                    <div className="flex items-center gap-0.5">
                      {onInspectPassword && (
                        <button
                          type="button"
                          onClick={() => onInspectPassword(item.pwd)}
                          className="text-slate-400 dark:text-gray-400 hover:text-purple-600 dark:hover:text-purple-300 p-1 transition-colors"
                          title={tr('genSendToAnalyzerBtn', lang)}
                          aria-label={tr('genSendToAnalyzerBtn', lang)}
                        >
                          <Shield className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <CopyButton
                        secret={item.pwd}
                        onCopy={onCopyPassword}
                        title={tr('copyBtn', lang)}
                        className="!p-1 text-slate-400 dark:text-gray-400"
                      />
                    </div>
                  </div>

                  <div
                    data-sensitive
                    className="p-3 rounded-xl bg-white dark:bg-black/60 border border-slate-200 dark:border-white/[0.06] font-mono text-xs text-purple-700 dark:text-purple-400 select-all truncate mb-3"
                  >
                    {isMasked ? '•'.repeat(Math.min(16, strLen(item.pwd))) : item.pwd}
                  </div>

                  {/* Relative Entropy Bar (GPU transform scaleX) */}
                  <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden mb-3">
                    <div
                      className="h-full rounded-full origin-left"
                      style={{
                        transform: `scaleX(${Math.max(0.03, barWidth / 100)})`,
                        transition: 'transform 520ms cubic-bezier(0.16, 1, 0.3, 1), background-color 300ms ease',
                        backgroundColor: item.s.color,
                        willChange: 'transform'
                      }}
                    />
                  </div>

                  {/* Rank Badge */}
                  <div className="flex items-center gap-2 mb-4">
                    <span
                      className="text-xs font-mono font-bold px-2 py-0.5 rounded text-white shadow-xs"
                      style={{ backgroundColor: item.s.color }}
                    >
                      L{item.s.level} · {item.s.rank}
                    </span>
                    <span className="text-xs text-slate-700 dark:text-gray-300 font-semibold truncate">
                      {item.s.name}
                    </span>
                  </div>

                  {/* Metrics */}
                  <div className="space-y-2 text-xs font-mono text-slate-700 dark:text-gray-300 pb-4 border-b border-slate-200 dark:border-white/[0.05]">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-gray-500">{tr('charLength', lang)}:</span>
                      <span className="font-bold">{item.m.length}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-gray-500">{tr('entropyBits', lang)}:</span>
                      <span className="text-purple-700 dark:text-purple-400 font-bold">{formatBits(item.m.entropy)} {tr('bitsLabel', lang)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-gray-500">{isEn ? 'Charset (N):' : 'Алфавит (N):'}</span>
                      <span>{item.m.charset}</span>
                    </div>
                  </div>

                  {renderBreach(item.breach)}

                  <div className="pt-4 space-y-1.5 text-xs font-mono">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-gray-500">NIST:</span>
                      {passFail(item.comp.nist)}
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-gray-500">PCI-DSS:</span>
                      {passFail(item.comp.pci)}
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 dark:text-gray-500">OWASP:</span>
                      {passFail(item.comp.owasp)}
                    </div>
                  </div>

                  {item.capReasons.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-slate-200 dark:border-white/[0.05]">
                      <span className="text-[10px] font-semibold uppercase text-slate-500 dark:text-gray-500 block mb-1">
                        {tr('compareWhyLabel', lang)}
                      </span>
                      <ul className="space-y-1">
                        {item.capReasons.map((r, i) => (
                          <li key={i} className="text-[10.5px] leading-snug text-slate-600 dark:text-gray-400">
                            {r.replace(/^−×\s*/, '')}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </SpotlightCard>

      {/* 10-Service & Standard Compatibility Matrix */}
      {filledCandidates.length > 0 && (
        <SpotlightCard className="p-6 md:p-8">
          <div className="mb-5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              <span>{tr('compareServicesTitle', lang)}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              {tr('compareServicesSubtitle', lang)}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700 dark:text-gray-300 divide-y divide-slate-200 dark:divide-white/[0.06]">
              <thead className="text-[11px] font-mono text-slate-500 dark:text-gray-400 uppercase bg-slate-50 dark:bg-white/[0.02]">
                <tr>
                  <th className="py-3 px-4">{isEn ? 'Service / Standard' : 'Сервис / Стандарт'}</th>
                  <th className="py-3 px-4">{isEn ? 'Policy Rule' : 'Требование'}</th>
                  {filledCandidates.map(c => (
                    <th key={c.slot.id} className="py-3 px-4 text-center">
                      #{c.index + 1} ({c.s.rank})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/[0.04]">
                {filledCandidates[0].services.map((policy, pIdx) => (
                  <tr key={policy.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      <span className="mr-2">{policy.category === 'standard' ? '🏛️' : '🌐'}</span>
                      <span>{policy.name}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-gray-400 font-mono text-[11px]">
                      {isEn ? policy.ruleEn : policy.ruleRu}
                    </td>
                    {filledCandidates.map(c => {
                      const ok = c.services[pIdx]?.passed;
                      return (
                        <td key={c.slot.id} className="py-3 px-4 text-center">
                          {ok ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono font-bold text-[10px]">
                              <CheckCircle2 className="w-3 h-3" />
                              PASS
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-500/15 text-red-700 dark:text-red-300 font-mono font-bold text-[10px]">
                              <XCircle className="w-3 h-3" />
                              FAIL
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SpotlightCard>
      )}
    </div>
  );
};
