import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Play,
  Server,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  XCircle
} from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import { cyberAudio } from '../core/audio/cyberAudio.ts';
import { ZeroTelemetry } from '../diagnostics/zeroTelemetry.ts';
import { SpotlightCard } from './components/SpotlightCard.tsx';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';
import {
  AUTHENTICATION_CEREMONY,
  detectWebAuthnSupport,
  executeLiveAssertion,
  generateLivePasskey,
  PASSKEY_VS_PASSWORD,
  REGISTRATION_CEREMONY,
  type CeremonyStep,
  type LiveAssertionResult,
  type LivePasskeyCredential
} from '../passkeys/passkeySimulator.ts';

interface PasskeySimulatorTabProps {
  lang: Lang;
  onCeremonyCompleted?: () => void;
}

export const PasskeySimulatorTab: React.FC<PasskeySimulatorTabProps> = ({ lang, onCeremonyCompleted }) => {
  const isEn = lang === 'en';
  const [ceremonyType, setCeremonyType] = useState<'registration' | 'authentication'>('registration');
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const playTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Real Web Crypto ECDSA P-256 Sandbox state
  const [liveCred, setLiveCred] = useState<LivePasskeyCredential | null>(null);
  const [lastAssertion, setLastAssertion] = useState<LiveAssertionResult | null>(null);
  const [cryptoBusy, setCryptoBusy] = useState(false);
  const [webAuthnSupport, setWebAuthnSupport] = useState<{ supported: boolean; platformAuthenticator: boolean } | null>(null);

  const stopPlay = () => {
    if (playTimerRef.current !== null) {
      clearInterval(playTimerRef.current);
      playTimerRef.current = null;
    }
    setIsPlaying(false);
  };

  useEffect(() => {
    detectWebAuthnSupport().then(setWebAuthnSupport).catch(() => {});
    return () => stopPlay();
  }, []);

  const steps: CeremonyStep[] = ceremonyType === 'registration'
    ? REGISTRATION_CEREMONY
    : AUTHENTICATION_CEREMONY;

  const currentStep = steps[currentStepIdx] || steps[0];

  const handleSwitchCeremony = (type: 'registration' | 'authentication') => {
    stopPlay();
    setCeremonyType(type);
    setCurrentStepIdx(0);
  };

  const handleNextStep = () => {
    stopPlay();
    if (currentStepIdx < steps.length - 1) {
      setCurrentStepIdx(currentStepIdx + 1);
    } else {
      setCurrentStepIdx(0);
    }
  };

  const handlePlayCeremony = () => {
    stopPlay();
    setIsPlaying(true);
    setCurrentStepIdx(0);
    ZeroTelemetry.log('PASSKEY_CEREMONY', { ceremonyType });
    onCeremonyCompleted?.();

    let step = 0;
    playTimerRef.current = setInterval(() => {
      step++;
      if (step < steps.length) {
        setCurrentStepIdx(step);
      } else {
        stopPlay();
      }
    }, 1600);
  };

  const handleGenerateLiveKey = async () => {
    setCryptoBusy(true);
    try {
      const cred = await generateLivePasskey('vaultcheck.app');
      setLiveCred(cred);
      setLastAssertion(null);
      if (cred) {
        ZeroTelemetry.log('PASSKEY_CEREMONY', { ceremonyType: 'live_ecdsa_keygen' });
        onCeremonyCompleted?.();
      }
    } finally {
      setCryptoBusy(false);
    }
  };

  const handleLiveSign = async (targetOrigin: string) => {
    if (!liveCred) return;
    setCryptoBusy(true);
    try {
      const res = await executeLiveAssertion(liveCred, targetOrigin);
      setLastAssertion(res);
      if (res.verified) cyberAudio.playSuccessChime();
      else cyberAudio.playAlert();
      ZeroTelemetry.log('PASSKEY_CEREMONY', {
        ceremonyType: res.originMatches ? 'live_ecdsa_verify_ok' : 'live_phishing_blocked'
      });
      onCeremonyCompleted?.();
    } finally {
      setCryptoBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Interactive Step-by-Step Ceremony */}
      <SpotlightCard className="p-6 md:p-8">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <Fingerprint className="w-6 h-6 text-purple-600 dark:text-purple-400" />
              <span>{tr('passkeysTitle', lang)}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1 max-w-2xl">
              {tr('passkeysSubtitle', lang)}
            </p>
            {webAuthnSupport && (
              <div className="mt-2 inline-flex items-center gap-2 text-[10px] font-mono px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-300">
                <span>WebAuthn API: {webAuthnSupport.supported ? '✅ Supported' : '❌ Unavailable'}</span>
                <span>·</span>
                <span>
                  {isEn ? 'Biometric/TPM:' : 'Биометрия/TPM:'}{' '}
                  {webAuthnSupport.platformAuthenticator ? '✅ Ready' : 'ℹ️ External key / Software'}
                </span>
              </div>
            )}
          </div>

          <LayoutGroup id="passkey-ceremony-type">
            <div className="flex items-center gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => handleSwitchCeremony('registration')}
                className={`relative px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  ceremonyType === 'registration'
                    ? 'text-purple-950 dark:text-white'
                    : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {ceremonyType === 'registration' && (
                  <motion.span
                    layoutId="ceremonyTypePill"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-white dark:bg-purple-600/40 border border-purple-300 dark:border-purple-400/50 shadow-xs"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{tr('passkeyRegistration', lang)}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchCeremony('authentication')}
                className={`relative px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  ceremonyType === 'authentication'
                    ? 'text-purple-950 dark:text-white'
                    : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {ceremonyType === 'authentication' && (
                  <motion.span
                    layoutId="ceremonyTypePill"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-white dark:bg-purple-600/40 border border-purple-300 dark:border-purple-400/50 shadow-xs"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{tr('passkeyAuthentication', lang)}</span>
              </button>
            </div>
          </LayoutGroup>
        </div>

        {/* Interactive Ceremony Arena */}
        <div className="mt-6 p-6 rounded-2xl bg-slate-50 dark:bg-black/40 border border-slate-200 dark:border-white/[0.08] relative transition-colors">
          <div className="flex items-center justify-between mb-6">
            <span className="text-xs font-mono font-bold text-purple-700 dark:text-purple-300 uppercase">
              {isEn ? currentStep.titleEn : currentStep.titleRu}
            </span>
            <div className="flex items-center gap-2">
              {steps.map((s, idx) => (
                <button
                  type="button"
                  key={s.step}
                  onClick={() => {
                    stopPlay();
                    setCurrentStepIdx(idx);
                  }}
                  className={`w-3 h-3 rounded-full transition-all ${
                    idx === currentStepIdx
                      ? 'bg-purple-600 dark:bg-purple-500 ring-4 ring-purple-500/20'
                      : idx < currentStepIdx
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : 'bg-slate-300 dark:bg-white/20'
                  }`}
                  title={`Step ${s.step}`}
                  aria-label={`Step ${s.step}`}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <div className="p-4 rounded-xl bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] flex items-center gap-3 shadow-xs">
              <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300 flex items-center justify-center shrink-0">
                {currentStep.actor === 'Server' ? (
                  <Server className="w-5 h-5" />
                ) : currentStep.actor === 'Authenticator' ? (
                  <Smartphone className="w-5 h-5" />
                ) : (
                  <Fingerprint className="w-5 h-5" />
                )}
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase text-slate-500 dark:text-gray-500">{tr('passkeyActiveActor', lang)}</span>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">{currentStep.actor}</h4>
              </div>
            </div>

            <div className="md:col-span-2 p-4 rounded-xl bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] shadow-xs">
              <p className="text-xs text-slate-700 dark:text-gray-200 leading-relaxed font-sans">
                {isEn ? currentStep.actionEn : currentStep.actionRu}
              </p>
            </div>
          </div>

          {currentStep.payload && (
            <div className="mt-4 p-3.5 rounded-xl bg-slate-100 dark:bg-black/60 border border-slate-200 dark:border-white/[0.06] font-mono text-xs space-y-1">
              <span className="text-[10px] uppercase text-purple-700 dark:text-purple-400 font-bold block mb-1">{tr('passkeyCryptoPayload', lang)}</span>
              {Object.entries(currentStep.payload).map(([k, v]) => (
                <div key={k} className="flex flex-col sm:flex-row sm:items-center justify-between text-slate-700 dark:text-gray-300">
                  <span className="text-slate-500 dark:text-gray-500">{k}:</span>
                  <span className="text-purple-800 dark:text-purple-200 truncate select-all">{v}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{isEn ? currentStep.securityNoteEn : currentStep.securityNoteRu}</span>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
            <button
              type="button"
              onClick={handlePlayCeremony}
              disabled={isPlaying}
              className="flex items-center gap-2 py-2 px-4 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-semibold text-xs shadow-sm transition-all"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{tr('passkeyRunSimBtn', lang)}</span>
            </button>

            <button
              type="button"
              onClick={handleNextStep}
              className="flex items-center gap-1.5 py-2 px-4 rounded-xl bg-slate-200/80 dark:bg-white/5 hover:bg-slate-300 dark:hover:bg-white/10 border border-slate-300 dark:border-white/10 text-xs font-semibold text-slate-800 dark:text-gray-200 transition-all shadow-xs"
            >
              <span>{tr('passkeyNextStep', lang)}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </SpotlightCard>

      {/* Live Web Crypto ECDSA P-256 Sandbox & Phishing Defense Lab */}
      <SpotlightCard tone="purple" className="p-6 md:p-8 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              <span>{tr('passkeySandboxTitle', lang)}</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-gray-400 mt-0.5">
              {tr('passkeySandboxSubtitle', lang)}
            </p>
          </div>

          <button
            type="button"
            onClick={handleGenerateLiveKey}
            disabled={cryptoBusy}
            className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-all shrink-0"
          >
            {tr('passkeyGenKeyBtn', lang)}
          </button>
        </div>

        {liveCred && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-white/90 dark:bg-black/50 border border-slate-200 dark:border-white/10 font-mono text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-500 dark:text-gray-500">Credential ID:</span>
                <span className="text-purple-700 dark:text-purple-300 font-bold">{liveCred.credentialId}</span>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-500 dark:text-gray-500">Bound RP ID:</span>
                <span className="text-emerald-700 dark:text-emerald-300 font-bold">{liveCred.rpId}</span>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-500 dark:text-gray-500">ECDSA P-256 Public Key (SPKI):</span>
                <span className="text-slate-700 dark:text-gray-300 truncate max-w-md">{liveCred.publicKeyHex.slice(0, 48)}…</span>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-500 dark:text-gray-500">Private Key Storage:</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-bold">extractable: false (Web Crypto Sealed)</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                disabled={cryptoBusy}
                onClick={() => handleLiveSign('https://vaultcheck.app')}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-all"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{tr('passkeySignLegitBtn', lang)}</span>
              </button>

              <button
                type="button"
                disabled={cryptoBusy}
                onClick={() => handleLiveSign('https://vau1tcheck.app')}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-all"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>{tr('passkeySignPhishBtn', lang)}</span>
              </button>
            </div>

            {lastAssertion && (
              <div
                className={`vc-stagger-in p-4 rounded-2xl border font-mono text-xs space-y-2 ${
                  lastAssertion.verified
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-500/40 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-500/40 text-red-900 dark:text-red-200'
                }`}
              >
                <div className="flex items-start gap-2 font-sans font-bold text-xs">
                  {lastAssertion.verified ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  )}
                  <span>{isEn ? lastAssertion.reasonEn : lastAssertion.reasonRu}</span>
                </div>
                <div className="text-[11px] opacity-85 space-y-1 pt-1 border-t border-black/10 dark:border-white/10">
                  <div className="truncate"><strong>Origin:</strong> {lastAssertion.origin}</div>
                  <div className="truncate"><strong>Challenge:</strong> {lastAssertion.challengeHex.slice(0, 40)}…</div>
                  {lastAssertion.signatureHex && (
                    <div className="truncate"><strong>ECDSA Signature:</strong> {lastAssertion.signatureHex.slice(0, 56)}…</div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </SpotlightCard>

      {/* Comparison Matrix Table */}
      <SpotlightCard className="p-6 md:p-8">
        <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-purple-600 dark:text-purple-400" />
          <span>{tr('passkeyComparisonTitle', lang)}</span>
        </h3>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 dark:text-gray-300 divide-y divide-slate-200 dark:divide-white/[0.06]">
            <thead className="text-[11px] font-mono text-slate-500 dark:text-gray-400 uppercase bg-slate-50 dark:bg-white/[0.02]">
              <tr>
                <th className="py-3 px-4">{tr('passkeyColAspect', lang)}</th>
                <th className="py-3 px-4">{tr('passkeyColPass', lang)}</th>
                <th className="py-3 px-4">{tr('passkeyColPasskey', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-white/[0.03]">
              {PASSKEY_VS_PASSWORD.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors">
                  <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                    {isEn ? row.aspectEn : row.aspectRu}
                  </td>
                  <td className="py-3.5 px-4 text-red-600 dark:text-red-300/90 leading-relaxed font-sans">
                    {isEn ? row.traditionalPasswordEn : row.traditionalPasswordRu}
                  </td>
                  <td className="py-3.5 px-4 text-emerald-700 dark:text-emerald-300 font-semibold leading-relaxed font-sans">
                    {isEn ? row.passkeyEn : row.passkeyRu}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SpotlightCard>
    </div>
  );
};
