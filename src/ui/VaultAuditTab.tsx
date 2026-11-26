import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Loader2,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Wand2,
  Wifi
} from 'lucide-react';
import { cyberAudio } from '../core/audio/cyberAudio.ts';
import { generatePassword, strLen } from '../core/crypto/crypto.ts';
import type { BreachStatus } from '../core/models/types.ts';
import { ZeroTelemetry } from '../diagnostics/zeroTelemetry.ts';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';
import {
  auditVault,
  exportPatchedVaultCSV,
  exportVaultReportCSV,
  parseRawVaultData,
  scanVaultWithHibp,
  type RawVaultEntry,
  type VaultAuditReport
} from '../vault/vaultAudit.ts';
import { CopyButton } from './components/CopyButton.tsx';
import { RollingNumber } from './components/RollingNumber.tsx';
import { SpotlightCard } from './components/SpotlightCard.tsx';

interface VaultAuditTabProps {
  lang: Lang;
  networkEnabled?: boolean;
  onCopyPassword: (pwd: string) => void;
  onInspectPassword: (pwd: string) => void;
  onVaultAudited?: (report: VaultAuditReport) => void;
}

const SAMPLE_VAULT = `name,login_username,login_password,login_uri
Google Workspace,alex@company.com,Tr0ub4dor&3,https://accounts.google.com
GitHub Personal,alex_dev,correct-horse-battery-staple,https://github.com
Home Wi-Fi,admin,password123,https://192.168.1.1
Local Banking,alex,qwerty1234,https://mybank.com
Streaming Service,alex@gmail.com,qwerty1234,https://netflix.com
Old Gaming Forum,alex99,123456,https://gameforum.org
Work Slack,alex.smith,P@$$w0rd2024!,https://slack.com
Dev Portal,alex_dev,AlexDev_Portal99!,https://devportal.internal
Corporate VPN,alex.smith,K9#mQ2$vL8*wP4!xZ7,https://vpn.corp.net`;

export const VaultAuditTab: React.FC<VaultAuditTabProps> = ({
  lang,
  networkEnabled = true,
  onCopyPassword,
  onInspectPassword,
  onVaultAudited
}) => {
  const isEn = lang === 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  const [rawText, setRawText] = useState('');
  const [rawEntriesState, setRawEntriesState] = useState<RawVaultEntry[]>([]);
  const [onlineBreaches, setOnlineBreaches] = useState<Map<string, { status: BreachStatus; count: number }>>(new Map());
  const [isScanningHibp, setIsScanningHibp] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ checked: number; total: number }>({ checked: 0, total: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dropWaveTick, setDropWaveTick] = useState(0);
  const [parseError, setParseError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'weak' | 'reused' | 'leaked' | 'context'>('all');
  const [showPlaintexts, setShowPlaintexts] = useState(false);
  const [patchedCount, setPatchedCount] = useState(0);

  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort();
    };
  }, []);

  // Reactive report recalculates automatically when language or online HIBP breaches update!
  const report: VaultAuditReport | null = useMemo(() => {
    if (rawEntriesState.length === 0) return null;
    return auditVault(rawEntriesState, lang, onlineBreaches);
  }, [rawEntriesState, lang, onlineBreaches]);

  const readFileText = (file: File) => {
    const reader = new FileReader();
    reader.onload = evt => {
      const text = String(evt.target?.result || '');
      setRawText(text);
      runAudit(text);
    };
    reader.readAsText(file);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    readFileText(file);
    // Reset value so uploading the same filename again still triggers onChange
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    setDropWaveTick(t => t + 1);
    const file = e.dataTransfer?.files?.[0];
    if (file) readFileText(file);
  };

  const runAudit = (text: string) => {
    scanAbortRef.current?.abort();
    setIsScanningHibp(false);
    setParseError(null);
    setPatchedCount(0);
    setOnlineBreaches(new Map());

    const entries = parseRawVaultData(text);
    if (entries.length === 0) {
      setParseError(
        isEn
          ? 'No valid password entries found. Ensure the file contains a "password" column or upload a Bitwarden / KeePass / 1Password / Browser CSV/JSON/XML export.'
          : 'Не найдено записей с паролями. Убедитесь, что есть колонка "password" или загрузите экспорт Bitwarden / KeePass / 1Password / браузера.'
      );
      return;
    }
    setRawEntriesState(entries);
    setDropWaveTick(t => t + 1);
    cyberAudio.playSuccessChime();
    const res = auditVault(entries, lang);
    ZeroTelemetry.log('VAULT_AUDITED', { vaultEntriesCount: res.totalItems, vaultScore: `${res.grade} (${res.overallScorePercent}%)` });
    onVaultAudited?.(res);
  };

  const handleLoadSample = () => {
    setParseError(null);
    setRawText(SAMPLE_VAULT);
    runAudit(SAMPLE_VAULT);
  };

  const handleScanHibp = async () => {
    if (!rawEntriesState.length || isScanningHibp) return;
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setIsScanningHibp(true);
    setScanProgress({ checked: 0, total: new Set(rawEntriesState.map(e => e.password)).size });

    try {
      const map = await scanVaultWithHibp(rawEntriesState, {
        signal: controller.signal,
        concurrency: 4,
        onProgress: (checked, total) => setScanProgress({ checked, total })
      });
      if (!controller.signal.aborted) {
        setOnlineBreaches(map);
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsScanningHibp(false);
      }
    }
  };

  const makeFreshStrong = () =>
    generatePassword(20, {
      upper: true,
      lower: true,
      numbers: true,
      symbols: true,
      excludeSimilar: true
    }) || 'K9#mQ2$vL8*wP4!xZ7&n';

  const handleAutoFixEntry = (entryIndex: number) => {
    const newSecret = makeFreshStrong();
    setRawEntriesState(prev => prev.map((item, idx) => (idx === entryIndex ? { ...item, password: newSecret } : item)));
    setPatchedCount(c => c + 1);
    onCopyPassword(newSecret);
  };

  const handleAutoFixAll = () => {
    if (!report) return;
    let count = 0;
    const updated = rawEntriesState.map((item, idx) => {
      const audited = report.entries[idx];
      if (!audited) return item;
      const needsFix = audited.isLeaked || audited.duplicateGroupCount > 1 || audited.hasContextLeak || audited.strength.level <= 4;
      if (needsFix) {
        count++;
        return { ...item, password: makeFreshStrong() };
      }
      return item;
    });
    if (count > 0) {
      setRawEntriesState(updated);
      setPatchedCount(c => c + count);
    }
  };

  const downloadBlob = (content: string, mime: string, filename: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportCSV = () => {
    if (!report) return;
    const csv = exportVaultReportCSV(report, showPlaintexts);
    downloadBlob(csv, 'text/csv;charset=utf-8;', `vaultcheck-audit-report-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const handleExportPatched = () => {
    if (!rawEntriesState.length) return;
    const csv = exportPatchedVaultCSV(rawEntriesState);
    downloadBlob(csv, 'text/csv;charset=utf-8;', `vaultcheck-patched-vault-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const handleExportJSON = () => {
    if (!report) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      grade: report.grade,
      overallScorePercent: report.overallScorePercent,
      totalItems: report.totalItems,
      averageEntropy: report.averageEntropy,
      weakCount: report.weakCount,
      reusedCount: report.reusedCount,
      leakedCount: report.leakedCount,
      contextLeakCount: report.contextLeakCount,
      entries: report.entries.map(e => ({
        title: e.title,
        username: e.username,
        url: e.url || '',
        password: showPlaintexts ? e.password : '•'.repeat(strLen(e.password)),
        length: e.metrics.length,
        entropyBits: e.metrics.entropy,
        level: e.strength.level,
        rank: e.strength.rank,
        isLeaked: e.isLeaked,
        hasContextLeak: e.hasContextLeak,
        duplicateGroupCount: e.duplicateGroupCount
      }))
    };
    downloadBlob(JSON.stringify(payload, null, 2), 'application/json', `vaultcheck-audit-report-${new Date().toISOString().slice(0, 10)}.json`);
  };

  const filteredEntries = (report?.entries || [])
    .map((entry, originalIndex) => ({ entry, originalIndex }))
    .filter(({ entry }) => {
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const match =
          entry.title.toLowerCase().includes(q) ||
          entry.username.toLowerCase().includes(q) ||
          (entry.url && entry.url.toLowerCase().includes(q));
        if (!match) return false;
      }
      if (filterMode === 'weak') return entry.strength.level <= 3;
      if (filterMode === 'reused') return entry.duplicateGroupCount > 1;
      if (filterMode === 'leaked') return entry.isLeaked;
      if (filterMode === 'context') return entry.hasContextLeak;
      return true;
    });

  const needsBatchFixCount = report
    ? report.entries.filter(e => e.isLeaked || e.duplicateGroupCount > 1 || e.hasContextLeak || e.strength.level <= 4).length
    : 0;

  return (
    <div className="space-y-6">
      {/* Header Info & Dropzone */}
      <SpotlightCard tone="cyber" className="p-6 md:p-8">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold dark:text-white text-slate-900 flex items-center gap-2.5">
              <FileSpreadsheet className="w-6 h-6 text-purple-500" />
              <span>{tr('vaultTitle', lang)}</span>
            </h2>
            <p className="text-xs dark:text-gray-400 text-slate-600 mt-1 max-w-2xl">
              {tr('vaultSubtitle', lang)}
            </p>
          </div>

          <button
            type="button"
            onClick={handleLoadSample}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-purple-600 dark:text-purple-300 dark:bg-purple-950/50 bg-purple-50 hover:bg-purple-100 dark:hover:bg-purple-900/60 border dark:border-purple-500/35 border-purple-200 transition-all shrink-0"
          >
            {tr('vaultLoadDemoBtn', lang)}
          </button>
        </div>

        {/* Drop & Input Area */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Interactive Drag & Drop File Zone with Neon Breathing Border & Drop Shockwave */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`relative p-6 rounded-2xl border-2 border-dashed transition-all duration-300 cursor-pointer flex flex-col items-center justify-center text-center group overflow-hidden ${
              isDragging
                ? 'border-cyan-400 dark:border-cyan-400 bg-purple-50/90 dark:bg-cyan-950/30 scale-[1.015] shadow-[0_0_28px_rgba(34,211,238,0.28)]'
                : 'dark:border-slate-700/70 border-slate-300 dark:hover:border-purple-400/60 hover:border-purple-500/50 dark:bg-black/25 bg-slate-50'
            }`}
          >
            {isDragging && (
              <span
                aria-hidden="true"
                className="vc-drop-breathe pointer-events-none absolute inset-0 rounded-2xl border-2 border-cyan-400/80 shadow-[inset_0_0_24px_rgba(34,211,238,0.22)]"
              />
            )}
            {dropWaveTick > 0 && (
              <span
                key={dropWaveTick}
                aria-hidden="true"
                className="vc-drop-shockwave pointer-events-none absolute inset-2 rounded-2xl border-2 border-emerald-400 shadow-[0_0_26px_rgba(16,185,129,0.5)]"
              />
            )}

            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept=".csv,.json,.xml,.txt"
              className="hidden"
            />
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-2 transition-transform duration-300 ${
              isDragging
                ? 'bg-cyan-500/20 text-cyan-400 scale-110'
                : 'dark:bg-purple-500/15 bg-purple-100 dark:text-purple-400 text-purple-600 group-hover:scale-105'
            }`}>
              <UploadCloud className="w-6 h-6" />
            </div>
            <p className="text-xs font-semibold dark:text-gray-200 text-slate-800">
              {isDragging ? tr('vaultDropActive', lang) : tr('vaultDropZone', lang)}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">Bitwarden (JSON/CSV), 1Password, KeePass (CSV/XML), Chrome/Firefox/Safari</p>
          </div>

          {/* Paste text */}
          <div className="flex flex-col">
            <label htmlFor="vaultPasteArea" className="text-[11px] font-medium dark:text-gray-400 text-slate-600 mb-1.5">{tr('vaultPasteZone', lang)}</label>
            <textarea
              id="vaultPasteArea"
              value={rawText}
              onChange={e => setRawText(e.target.value)}
              placeholder="name,login_username,login_password&#10;Google,user@gmail.com,MySecret123"
              rows={4}
              data-sensitive
              className="w-full flex-1 p-3 rounded-2xl dark:bg-black/60 bg-slate-50 border dark:border-white/10 border-slate-300 text-xs font-mono dark:text-gray-200 text-slate-800 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50 resize-none shadow-inner"
            />
            <button
              type="button"
              onClick={() => runAudit(rawText)}
              disabled={!rawText.trim()}
              className="mt-2 w-full py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-semibold text-xs shadow-md transition-all"
            >
              {tr('vaultRunBtn', lang)}
            </button>
          </div>
        </div>

        {parseError && (
          <div className="mt-4 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        <div className="mt-4 flex items-center gap-2 text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{tr('vaultCleanNotice', lang)}</span>
        </div>
      </SpotlightCard>

      {/* Audit Report Scoreboard */}
      {report && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <SpotlightCard tone="purple" className="p-4 !rounded-2xl flex items-center justify-between">
              <div>
                <span className="text-[11px] text-gray-500 block">{tr('vaultGrade', lang)}</span>
                <span className="text-3xl font-black font-mono mt-1 block text-purple-500 dark:text-purple-400">{report.grade}</span>
                <span className="text-[10px] text-gray-500">
                  <RollingNumber value={report.overallScorePercent} decimals={0} suffix="%" /> {isEn ? 'score' : 'индекс'}
                </span>
              </div>
              <div className="w-10 h-10 rounded-2xl dark:bg-purple-500/15 bg-purple-50 border dark:border-purple-500/30 border-purple-200 flex items-center justify-center text-purple-500 font-bold text-base">
                {report.grade}
              </div>
            </SpotlightCard>

            <SpotlightCard className="p-4 !rounded-2xl">
              <span className="text-[11px] text-gray-500 block">{tr('vaultTotalItems', lang)}</span>
              <span className="text-3xl font-extrabold font-mono dark:text-white text-slate-900 mt-1 block">
                <RollingNumber value={report.totalItems} decimals={0} />
              </span>
              <span className="text-[10px] text-gray-500">{isEn ? 'Avg' : 'Средн.'} {report.averageEntropy} {tr('bitsLabel', lang)}</span>
            </SpotlightCard>

            <SpotlightCard className="p-4 !rounded-2xl">
              <span className="text-[11px] text-gray-500 block">{tr('vaultWeakItems', lang)}</span>
              <span className={`text-3xl font-extrabold font-mono mt-1 block ${report.weakCount > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                <RollingNumber value={report.weakCount} decimals={0} />
              </span>
              <span className="text-[10px] text-gray-500">Level 1–3</span>
            </SpotlightCard>

            <SpotlightCard className="p-4 !rounded-2xl">
              <span className="text-[11px] text-gray-500 block">{tr('vaultReusedItems', lang)}</span>
              <span className={`text-3xl font-extrabold font-mono mt-1 block ${report.reusedCount > 0 ? 'text-red-500' : 'text-emerald-500'}`}>
                <RollingNumber value={report.reusedCount} decimals={0} />
              </span>
              <span className="text-[10px] text-gray-500">{report.reusedGroups.size} {isEn ? 'groups' : 'групп'}</span>
            </SpotlightCard>

            <SpotlightCard className="p-4 !rounded-2xl">
              <span className="text-[11px] text-gray-500 block">{tr('vaultLeakedItems', lang)}</span>
              <span className={`text-3xl font-extrabold font-mono mt-1 block ${report.leakedCount > 0 ? 'text-red-600 font-black' : 'text-emerald-500'}`}>
                <RollingNumber value={report.leakedCount} decimals={0} />
              </span>
              <span className="text-[10px] text-gray-500">{isEn ? 'In breaches' : 'В утечках'}</span>
            </SpotlightCard>

            <SpotlightCard className="p-4 !rounded-2xl">
              <span className="text-[11px] text-gray-500 block">{tr('vaultContextLeaks', lang)}</span>
              <span className={`text-3xl font-extrabold font-mono mt-1 block ${report.contextLeakCount > 0 ? 'text-orange-500' : 'text-emerald-500'}`}>
                <RollingNumber value={report.contextLeakCount} decimals={0} />
              </span>
              <span className="text-[10px] text-gray-500">{isEn ? 'Login/Site reuse' : 'Логин/Сайт в пароле'}</span>
            </SpotlightCard>
          </div>

          {/* Batch Remediation & HIBP Toolbar */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              {networkEnabled && (
                <button
                  type="button"
                  onClick={handleScanHibp}
                  disabled={isScanningHibp}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold transition-all shadow-xs"
                >
                  {isScanningHibp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
                  <span>
                    {isScanningHibp
                      ? `${scanProgress.checked}/${scanProgress.total}`
                      : tr('vaultScanHibpBtn', lang)}
                  </span>
                </button>
              )}

              {needsBatchFixCount > 0 && (
                <button
                  type="button"
                  onClick={handleAutoFixAll}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold transition-all shadow-xs"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{tr('vaultFixAllBtn', lang)} ({needsBatchFixCount})</span>
                </button>
              )}

              {patchedCount > 0 && (
                <button
                  type="button"
                  onClick={handleExportPatched}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-all shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{tr('vaultExportPatched', lang)} ({patchedCount})</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCSV}
                className="flex items-center gap-1.5 py-2 px-3 rounded-xl dark:bg-white/5 bg-white hover:bg-slate-100 dark:hover:bg-white/10 border dark:border-white/10 border-slate-200 text-xs font-semibold dark:text-gray-200 text-slate-800 transition-all"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tr('vaultExportReport', lang)}</span>
              </button>
              <button
                type="button"
                onClick={handleExportJSON}
                className="flex items-center gap-1.5 py-2 px-3 rounded-xl dark:bg-white/5 bg-white hover:bg-slate-100 dark:hover:bg-white/10 border dark:border-white/10 border-slate-200 text-xs font-semibold dark:text-gray-200 text-slate-800 transition-all"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tr('vaultExportJson', lang)}</span>
              </button>
            </div>
          </div>

          {/* Table Controls & Search */}
          <SpotlightCard className="p-6">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
                {(
                  [
                    { id: 'all', label: tr('vaultFilterAll', lang), count: report.totalItems, activeCls: 'bg-purple-600 text-white' },
                    { id: 'weak', label: tr('vaultFilterWeak', lang), count: report.weakCount, activeCls: 'bg-amber-600 text-white' },
                    { id: 'reused', label: tr('vaultFilterReused', lang), count: report.reusedCount, activeCls: 'bg-red-600 text-white' },
                    { id: 'leaked', label: tr('vaultFilterLeaked', lang), count: report.leakedCount, activeCls: 'bg-red-700 text-white' },
                    { id: 'context', label: tr('vaultFilterContext', lang), count: report.contextLeakCount, activeCls: 'bg-orange-600 text-white' }
                  ] as const
                ).map(btn => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setFilterMode(btn.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                      filterMode === btn.id
                        ? `${btn.activeCls} shadow-sm`
                        : 'dark:text-gray-400 text-slate-600 hover:dark:text-white hover:text-slate-900'
                    }`}
                  >
                    {btn.label} ({btn.count})
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <div className="relative flex-1 sm:w-52">
                  <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder={tr('vaultSearchPlaceholder', lang)}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl dark:bg-black/50 bg-slate-100 border dark:border-white/10 border-slate-300 text-xs dark:text-white text-slate-900 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setShowPlaintexts(!showPlaintexts)}
                  className="p-2 rounded-xl dark:bg-white/5 bg-slate-100 border dark:border-white/10 border-slate-200 text-gray-400 hover:text-purple-500"
                  title={showPlaintexts ? (isEn ? 'Mask Passwords' : 'Скрыть пароли') : (isEn ? 'Reveal Passwords' : 'Показать пароли')}
                  aria-label={showPlaintexts ? (isEn ? 'Mask Passwords' : 'Скрыть пароли') : (isEn ? 'Reveal Passwords' : 'Показать пароли')}
                >
                  {showPlaintexts ? <EyeOff className="w-4 h-4 text-purple-400" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Entries Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs dark:text-gray-300 text-slate-700 divide-y dark:divide-white/[0.06] divide-slate-200">
                <thead className="text-[11px] font-mono text-gray-500 uppercase dark:bg-white/[0.02] bg-slate-50">
                  <tr>
                    <th className="py-2.5 px-3">{tr('thTitle', lang)}</th>
                    <th className="py-2.5 px-3">{tr('thLogin', lang)}</th>
                    <th className="py-2.5 px-3">{tr('thPassword', lang)}</th>
                    <th className="py-2.5 px-3 text-right">{tr('thEntropy', lang)}</th>
                    <th className="py-2.5 px-3 text-center">{tr('thLevel', lang)}</th>
                    <th className="py-2.5 px-3 text-center">{tr('thStatus', lang)}</th>
                    <th className="py-2.5 px-3 text-right">{tr('thActions', lang)}</th>
                  </tr>
                </thead>
                <tbody className="divide-y dark:divide-white/[0.03] divide-slate-100">
                  {filteredEntries.map(({ entry: e, originalIndex }) => {
                    const needsFix = e.isLeaked || e.duplicateGroupCount > 1 || e.hasContextLeak || e.strength.level <= 4;
                    return (
                      <tr key={e.id} className="dark:hover:bg-white/[0.02] hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-3 font-semibold dark:text-white text-slate-900">
                          <div>{e.title}</div>
                          {e.url && <div className="text-[10px] text-gray-500 truncate max-w-xs">{e.url}</div>}
                        </td>
                        <td className="py-3 px-3 font-mono text-gray-500">{e.username || '—'}</td>
                        <td className="py-3 px-3 font-mono" data-sensitive>
                          {showPlaintexts ? (
                            <span className="text-purple-600 dark:text-purple-400 font-bold break-all">{e.password}</span>
                          ) : (
                            <span className="text-gray-400 tracking-widest">{'•'.repeat(Math.min(12, strLen(e.password)))}</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-right font-bold dark:text-gray-200 text-slate-800 whitespace-nowrap">
                          {e.metrics.entropy} <span className="text-[10px] text-gray-500">{tr('bitsLabel', lang)}</span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className="px-2 py-0.5 rounded text-[10px] font-mono font-bold text-white"
                            style={{ backgroundColor: e.strength.color }}
                          >
                            L{e.strength.level}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div className="flex items-center justify-center gap-1 flex-wrap">
                            {e.isLeaked && (
                              <span className="px-2 py-0.5 rounded bg-red-500/20 text-red-600 dark:text-red-300 border border-red-500/30 text-[10px] font-mono font-bold">
                                {isEn ? 'LEAKED' : 'УТЕЧКА'}
                              </span>
                            )}
                            {e.duplicateGroupCount > 1 && (
                              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 border border-amber-500/30 text-[10px] font-mono font-bold">
                                {isEn ? 'REUSED' : 'ПОВТОР'} ({e.duplicateGroupCount})
                              </span>
                            )}
                            {e.hasContextLeak && (
                              <span className="px-2 py-0.5 rounded bg-orange-500/20 text-orange-700 dark:text-orange-300 border border-orange-500/30 text-[10px] font-mono font-bold">
                                {isEn ? 'CONTEXT' : 'КОНТЕКСТ'}
                              </span>
                            )}
                            {!e.isLeaked && e.duplicateGroupCount <= 1 && !e.hasContextLeak && (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-mono font-bold">
                                OK
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {needsFix && (
                              <button
                                type="button"
                                onClick={() => handleAutoFixEntry(originalIndex)}
                                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-semibold transition-all shadow-xs"
                                title={tr('vaultAutoFixBtn', lang)}
                              >
                                <Sparkles className="w-3 h-3" />
                                <span className="hidden lg:inline">{tr('vaultAutoFixBtn', lang)}</span>
                              </button>
                            )}
                            <CopyButton
                              secret={e.password}
                              onCopy={onCopyPassword}
                              title={tr('copyBtn', lang)}
                              className="!p-1.5"
                            />
                            <button
                              type="button"
                              onClick={() => onInspectPassword(e.password)}
                              className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-purple-500 hover:text-purple-400"
                              title={tr('genSendToAnalyzerBtn', lang)}
                            >
                              <Shield className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredEntries.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center py-8 text-gray-500">
                        {tr('thNoMatching', lang)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </SpotlightCard>
        </div>
      )}
    </div>
  );
};
