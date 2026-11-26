import React, { useMemo, useRef } from 'react';
import { CheckCircle2, Download, Printer, ShieldCheck, X, XCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { escapeHtml, generateSecureHex, strLen } from '../core/crypto/crypto.ts';
import {
  computeCrackTime,
  evaluateServicePolicies,
  formatBits,
  formatTime,
  KDF_DISPLAY_ORDER,
  KDF_PROFILES
} from '../core/analyzers/strength.ts';
import type { BreachStatus, MetricsResult, PasswordFacts, StrengthLevelMeta } from '../core/models/types.ts';
import { ZeroTelemetry } from '../diagnostics/zeroTelemetry.ts';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';
import { useFocusTrap } from './hooks/useFocusTrap.ts';

interface AuditModalProps {
  isOpen: boolean;
  onClose: () => void;
  password: string;
  contextInput?: string;
  metrics: MetricsResult;
  facts: PasswordFacts;
  strength: StrengthLevelMeta;
  breachStatus: BreachStatus;
  lang: Lang;
  onCertificateExported?: () => void;
}

export const AuditModal: React.FC<AuditModalProps> = ({
  isOpen,
  onClose,
  password,
  contextInput = '',
  metrics,
  facts,
  strength,
  breachStatus,
  lang,
  onCertificateExported
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const isEn = lang === 'en';

  useFocusTrap(modalRef, isOpen, onClose);

  // Stable audit ID & timestamp per modal open / password change (never mutates on unrelated re-renders!)
  const { auditId, generatedAt } = useMemo(() => {
    const now = new Date();
    const id = 'VC-' + now.toISOString().slice(0, 10).replace(/-/g, '') + '-' + generateSecureHex(3).toUpperCase();
    return { auditId: id, generatedAt: now };
  }, [isOpen, password]);

  const isLeaked = breachStatus === 'found';

  const servicePolicies = useMemo(
    () => evaluateServicePolicies(password, metrics, isLeaked, facts, { context: contextInput }),
    [password, metrics, isLeaked, facts, contextInput]
  );

  const kdfRows = useMemo(
    () =>
      KDF_DISPLAY_ORDER.map(key => {
        const prof = KDF_PROFILES[key];
        const label = (isEn ? prof.labelEn : prof.labelRu).split('(')[0].trim();
        const val = isLeaked
          ? (isEn ? 'Instant (leaked)' : 'Мгновенно (утечка)')
          : formatTime(computeCrackTime(metrics.entropy, key), lang);
        return { key, label, val };
      }),
    [metrics.entropy, isLeaked, isEn, lang]
  );

  if (!isOpen) return null;

  const maskedPwd = '•'.repeat(Math.max(8, strLen(password)));

  const handlePrint = () => {
    ZeroTelemetry.log('EXPORT_CERTIFICATE', { strengthLevel: strength.level, entropy: metrics.entropy });
    onCertificateExported?.();
    window.print();
  };

  const handleDownloadHtml = () => {
    ZeroTelemetry.log('EXPORT_CERTIFICATE', { strengthLevel: strength.level, entropy: metrics.entropy });
    onCertificateExported?.();

    const policyRowsHtml = servicePolicies
      .map(
        p =>
          `<tr><td>${p.category === 'standard' ? '🏛️' : '🌐'} ${escapeHtml(p.name)}</td><td class="${p.passed ? 'pass' : 'fail'}">${
            p.passed ? 'PASS' : 'FAIL'
          }</td><td>${escapeHtml(isEn ? p.ruleEn : p.ruleRu)}</td></tr>`
      )
      .join('');

    const kdfRowsHtml = kdfRows
      .map(r => `<tr><td>${escapeHtml(r.label)}</td><td class="${isLeaked ? 'fail' : ''}"><strong>${escapeHtml(r.val)}</strong></td></tr>`)
      .join('');

    const certHtml = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>VaultCheck Audit Certificate — ${escapeHtml(auditId)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0c0714; color: #f3f4f6; margin: 0; padding: 40px; }
  .card { max-width: 820px; margin: 0 auto; background: #130b20; border: 1px solid #3b2060; border-radius: 24px; padding: 40px; box-shadow: 0 20px 60px rgba(0,0,0,0.5); }
  h1 { margin: 0 0 8px; color: #fff; font-size: 24px; }
  h3 { margin: 28px 0 10px; color: #e9d5ff; font-size: 15px; text-transform: uppercase; letter-spacing: 0.04em; }
  .meta { color: #9ca3af; font-size: 13px; font-family: monospace; margin-bottom: 24px; }
  .badge { display: inline-block; padding: 4px 12px; border-radius: 8px; font-weight: bold; background: ${escapeHtml(strength.color)}; color: #fff; font-size: 14px; font-family: monospace; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px; }
  th, td { padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.08); text-align: left; }
  th { color: #9ca3af; font-family: monospace; text-transform: uppercase; font-size: 11px; }
  .pass { color: #34d399; font-weight: bold; font-family: monospace; }
  .fail { color: #f87171; font-weight: bold; font-family: monospace; }
  .footer { margin-top: 32px; font-size: 11px; color: #6b7280; text-align: center; }
</style>
</head>
<body>
<div class="card">
  <h1>🛡️ ${escapeHtml(tr('auditCertBtn', lang))}</h1>
  <div class="meta">${escapeHtml(tr('certAuditId', lang))}: ${escapeHtml(auditId)} · ${escapeHtml(tr('certGenerated', lang))}: ${escapeHtml(generatedAt.toUTCString())}</div>
  <p><strong>${escapeHtml(tr('certTargetMask', lang))}:</strong> <code>${escapeHtml(maskedPwd)}</code> (${metrics.length} ${escapeHtml(tr('certChars', lang))}, ${metrics.byteLength} B UTF-8, N=${metrics.charset})</p>
  <p><strong>${escapeHtml(tr('certOverallEval', lang))}</strong> <span class="badge">L${strength.level} · ${escapeHtml(strength.rank)}</span> ${escapeHtml(strength.title)}</p>
  <p><strong>${escapeHtml(tr('entropyBits', lang))}:</strong> ${formatBits(metrics.entropy)} ${escapeHtml(tr('bitsLabel', lang))} (zxcvbn-lite v36) · Shannon H₁: ${formatBits(metrics.shannonEntropy)} ${escapeHtml(tr('bitsLabel', lang))}</p>
  ${isLeaked ? `<p class="fail">⚠️ ${escapeHtml(tr('breachStatusFound', lang))}</p>` : ''}
  <h3>${escapeHtml(tr('crackTimeTitle', lang))}</h3>
  <table>
    <tr><th>Scenario / KDF</th><th>Estimated Time</th></tr>
    ${kdfRowsHtml}
  </table>
  <h3>${escapeHtml(tr('certComplianceCheck', lang))} (${servicePolicies.filter(p => p.passed).length}/${servicePolicies.length} PASS)</h3>
  <table>
    <tr><th>${escapeHtml(tr('complianceLabel', lang))}</th><th>Result</th><th>Requirement</th></tr>
    ${policyRowsHtml}
  </table>
  <div class="footer">${escapeHtml(tr('certFooterNote', lang))}</div>
</div>
</body>
</html>`;

    const blob = new Blob([certHtml], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vaultcheck-certificate-${auditId}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auditCertTitle"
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
        className="w-full max-w-3xl bg-white/95 dark:bg-slate-900/90 backdrop-blur-2xl border border-purple-200 dark:border-slate-700/60 rounded-3xl p-6 md:p-8 shadow-2xl relative overflow-hidden max-h-[90vh] flex flex-col justify-between transition-colors outline-none"
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-purple-600 dark:text-purple-400" />
            <h3 id="auditCertTitle" className="text-lg font-bold text-slate-900 dark:text-white">
              {tr('auditCertBtn', lang)}
            </h3>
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

        {/* Certificate Body */}
        <div className="overflow-y-auto my-5 space-y-4 pr-1 text-xs">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06] flex items-center justify-between gap-2 flex-wrap">
            <div>
              <span className="text-slate-500 dark:text-gray-500 font-mono text-[10px] uppercase block">{tr('certAuditId', lang)}</span>
              <span className="text-sm font-mono font-bold text-purple-700 dark:text-purple-300">{auditId}</span>
            </div>
            <span className="font-mono text-slate-500 dark:text-gray-400">{generatedAt.toLocaleString(isEn ? 'en-US' : 'ru-RU')}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06]">
              <span className="text-slate-500 dark:text-gray-500 font-mono text-[10px] uppercase block">{tr('certTargetMask', lang)}</span>
              <span className="text-base font-mono font-bold text-slate-900 dark:text-white tracking-widest break-all">{maskedPwd}</span>
              <span className="text-[10px] text-slate-500 dark:text-gray-400 block mt-0.5 font-mono">
                {metrics.length} {tr('certChars', lang)} · {metrics.byteLength} B · N={metrics.charset}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06]">
              <span className="text-slate-500 dark:text-gray-500 font-mono text-[10px] uppercase block">{tr('certOverallEval', lang)}</span>
              <span
                className="inline-block px-2 py-0.5 rounded text-xs font-mono font-bold text-white mt-1"
                style={{ backgroundColor: strength.color }}
              >
                {strength.emoji} L{strength.level} · {strength.rank}
              </span>
              <span className="text-[10px] text-purple-700 dark:text-purple-300 font-bold block mt-0.5 font-mono">
                {formatBits(metrics.entropy)} {tr('bitsLabel', lang)} (H₁ {formatBits(metrics.shannonEntropy)}) · {strength.name}
              </span>
            </div>
          </div>

          {/* KDF Crack Time Matrix */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06]">
            <span className="text-slate-800 dark:text-gray-300 font-bold block mb-2">{tr('crackTimeTitle', lang)}</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
              {kdfRows.map(row => (
                <div
                  key={row.key}
                  className="flex items-center justify-between p-2 rounded-xl bg-white dark:bg-black/40 border border-slate-200 dark:border-white/[0.05]"
                >
                  <span className="text-slate-600 dark:text-gray-400 truncate pr-2">{row.label}</span>
                  <span className={`font-bold shrink-0 ${isLeaked ? 'text-red-500 dark:text-red-400' : 'text-slate-900 dark:text-white'}`}>
                    {row.val}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 10-Service & Standard Compatibility Matrix */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/[0.06]">
            <span className="text-slate-800 dark:text-gray-300 font-bold block mb-2">
              {tr('certComplianceCheck', lang)} ({servicePolicies.filter(p => p.passed).length}/{servicePolicies.length} PASS)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
              {servicePolicies.map(p => (
                <div
                  key={p.id}
                  className="flex items-center justify-between p-2 rounded-xl bg-white dark:bg-black/40 border border-slate-200 dark:border-white/[0.05]"
                >
                  <div className="min-w-0 pr-2">
                    <span className="text-slate-800 dark:text-gray-200 font-bold block truncate">
                      {p.category === 'standard' ? '🏛️' : '🌐'} {p.name}
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-gray-500 block truncate">
                      {isEn ? p.ruleEn : p.ruleRu}
                    </span>
                  </div>
                  {p.passed ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      PASS
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-bold shrink-0">
                      <XCircle className="w-3.5 h-3.5" />
                      FAIL
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Modal Actions */}
        <div className="pt-4 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-between flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownloadHtml}
            className="flex items-center gap-1.5 py-2 px-3.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-xs font-semibold text-white transition-all shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{tr('downloadHtmlCert', lang)}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-200 transition-all"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{tr('printReport', lang)}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-2 px-4 rounded-xl bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/20 text-xs font-semibold text-slate-800 dark:text-white transition-all"
            >
              {tr('closeModal', lang)}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
