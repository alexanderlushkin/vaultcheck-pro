import React from 'react';
import { AlertTriangle, CheckCircle2, ClipboardX, Download, EyeOff, History, ShieldCheck, Trash2 } from 'lucide-react';
import { getLevelMeta } from '../core/analyzers/strength.ts';
import { escapeCSV } from '../core/crypto/crypto.ts';
import type { HistoryItem } from '../core/models/types.ts';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';
import { SpotlightCard } from './components/SpotlightCard.tsx';

interface HistoryTabProps {
  history: HistoryItem[];
  onClearHistory: () => void;
  lang: Lang;
  incognito?: boolean;
  onDisableIncognito?: () => void;
  autoClearClipboard: boolean;
  setAutoClearClipboard: (val: boolean) => void;
  clipboardCooldownMs: number;
  setClipboardCooldownMs: (ms: number) => void;
  onClearClipboardNow: () => void;
}

const COOLDOWN_OPTIONS = [5000, 10000, 30000, 60000, 120000];

export const HistoryTab: React.FC<HistoryTabProps> = ({
  history,
  onClearHistory,
  lang,
  incognito,
  onDisableIncognito,
  autoClearClipboard,
  setAutoClearClipboard,
  clipboardCooldownMs,
  setClipboardCooldownMs,
  onClearClipboardNow
}) => {
  const isEn = lang === 'en';

  const handleExportCSV = () => {
    if (history.length === 0) return;
    const headers = ['Timestamp', 'Mask', 'Length', 'Level', 'Rank', 'Entropy', 'BreachStatus', 'Comment'];
    const rows: string[] = [headers.join(',')];

    for (const item of history) {
      const meta = getLevelMeta(item.level, lang);
      const date = new Date(item.timestamp).toISOString();
      rows.push([
        escapeCSV(date),
        escapeCSV(item.mask),
        escapeCSV(item.length),
        escapeCSV(`L${item.level}`),
        escapeCSV(meta.rank),
        escapeCSV(item.entropy),
        escapeCSV(item.breachStatus),
        escapeCSV(isEn ? item.commentEn : item.commentRu)
      ].join(','));
    }

    const csv = rows.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vaultcheck-history-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportJSON = () => {
    if (history.length === 0) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      count: history.length,
      items: history.map(item => {
        const meta = getLevelMeta(item.level, lang);
        return {
          timestamp: new Date(item.timestamp).toISOString(),
          mask: item.mask,
          length: item.length,
          level: item.level,
          rank: meta.rank,
          entropyBits: item.entropy,
          breachStatus: item.breachStatus,
          comment: isEn ? item.commentEn : item.commentRu
        };
      })
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vaultcheck-history-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Privacy & Clipboard Security Settings Card */}
      <SpotlightCard tone="emerald" className="p-6 md:p-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <span>{tr('privacySettingsTitle', lang)}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              {tr('historyCsvNote', lang)}
            </p>
          </div>

          <button
            type="button"
            onClick={onClearClipboardNow}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-200 transition-all shrink-0"
          >
            <ClipboardX className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <span>{tr('privacyClearNowBtn', lang)}</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="flex items-center justify-between p-4 rounded-2xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-white/[0.06] cursor-pointer">
            <span className="text-xs font-semibold text-slate-800 dark:text-gray-200 pr-3">
              {tr('privacyAutoClearLabel', lang)}
            </span>
            <input
              type="checkbox"
              checked={autoClearClipboard}
              onChange={e => setAutoClearClipboard(e.target.checked)}
              className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4 shrink-0"
            />
          </label>

          <div className="flex items-center justify-between p-4 rounded-2xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-white/[0.06]">
            <span className="text-xs font-semibold text-slate-800 dark:text-gray-200">
              {tr('privacyCooldownLabel', lang)}
            </span>
            <div className="flex items-center gap-1.5">
              {COOLDOWN_OPTIONS.map(ms => {
                const sec = ms / 1000;
                const active = clipboardCooldownMs === ms;
                return (
                  <button
                    key={ms}
                    type="button"
                    disabled={!autoClearClipboard}
                    onClick={() => setClipboardCooldownMs(ms)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all ${
                      active
                        ? 'bg-purple-600 text-white shadow-xs'
                        : 'bg-slate-200/70 dark:bg-white/5 text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                    } disabled:opacity-40`}
                  >
                    {sec}{isEn ? 's' : 'с'}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </SpotlightCard>

      {/* Session History List */}
      <SpotlightCard className="p-6 md:p-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <History className="w-6 h-6 text-purple-600 dark:text-purple-400" />
              <span>{tr('historyTitle', lang)}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              {tr('historyDesc', lang)}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {history.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-200 transition-all shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{tr('historyExportCSV', lang)}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJSON}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-200 transition-all shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{tr('historyExportJSON', lang)}</span>
                </button>
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/20 text-xs font-semibold transition-all shadow-xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{tr('historyClearAll', lang)}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {incognito && (
          <div className="mb-6 p-4 rounded-2xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-500/30 text-purple-900 dark:text-purple-300 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 shrink-0">
                <EyeOff className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold block">{tr('incognito', lang)}: {tr('incognitoEnabled', lang)}</span>
                <span className="text-[11px] opacity-90">{tr('incognitoBanner', lang)}</span>
              </div>
            </div>

            {onDisableIncognito && (
              <button
                type="button"
                onClick={onDisableIncognito}
                className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs transition-all shrink-0"
              >
                {tr('privacyDisableIncognitoBtn', lang)}
              </button>
            )}
          </div>
        )}

        {history.length === 0 ? (
          <div className="text-center py-12 text-slate-400 dark:text-gray-500 text-sm">
            {tr('historyEmpty', lang)}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-white/[0.04]">
            {history.map(item => {
              const meta = getLevelMeta(item.level, lang);
              const time = new Date(item.timestamp).toLocaleTimeString(isEn ? 'en-US' : 'ru-RU');
              const comment = isEn ? item.commentEn : item.commentRu;
              return (
                <div key={item.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="vc-emoji text-2xl leading-none shrink-0">{meta.emoji}</span>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm text-slate-900 dark:text-white tracking-widest">{item.mask}</span>
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-mono font-bold text-white shadow-xs"
                          style={{ backgroundColor: meta.color }}
                        >
                          L{item.level} · {meta.rank}
                        </span>
                        <span className="font-mono text-xs text-purple-700 dark:text-purple-300 font-bold">
                          {item.entropy} {tr('bitsLabel', lang)}
                        </span>
                        {item.breachStatus === 'found' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/15 text-red-600 dark:text-red-300 border border-red-500/30 text-[10px] font-mono font-bold">
                            <AlertTriangle className="w-3 h-3" />
                            {isEn ? 'LEAKED' : 'УТЕЧКА'}
                          </span>
                        )}
                        {item.breachStatus === 'clean' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-mono font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            {isEn ? 'CLEAN' : 'ЧИСТ'}
                          </span>
                        )}
                      </div>
                      {comment && (
                        <p className="text-[11px] text-slate-600 dark:text-gray-400 mt-0.5 italic">«{comment}»</p>
                      )}
                    </div>
                  </div>

                  <span className="text-[10px] font-mono text-slate-400 dark:text-gray-500 shrink-0">{time}</span>
                </div>
              );
            })}
          </div>
        )}
      </SpotlightCard>
    </div>
  );
};
