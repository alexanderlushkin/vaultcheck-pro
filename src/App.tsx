/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ALL_ACHIEVEMENTS } from './core/achievements/achievements.ts';
import { getSarcasmComment } from './core/analyzers/sarcasm.ts';
import { analyzePasswordCore, evaluateStrength, getLevelMeta } from './core/analyzers/strength.ts';
import { cyberAudio } from './core/audio/cyberAudio.ts';
import { checkHibpBreach, getKnownLeakCount, isOfflineLeaked } from './core/bloom/bloom.ts';
import { SafeClipboardManager } from './core/crypto/clipboard.ts';
import { fastFingerprint, generateSecureHex, strLen } from './core/crypto/crypto.ts';
import type { BreachSource, BreachStatus, HistoryItem, MetricsResult, PasswordFacts } from './core/models/types.ts';
import { ZeroTelemetry } from './diagnostics/zeroTelemetry.ts';
import type { Lang } from './i18n/translations.ts';
import { tr } from './i18n/translations.ts';
import { AnalyzerTab } from './ui/AnalyzerTab.tsx';
import { ClipboardUiProvider, type ActiveClipboardStatus } from './ui/context/ClipboardUiContext.tsx';
import { ErrorBoundary } from './ui/ErrorBoundary.tsx';
import type { GeneratorMode } from './ui/GeneratorTab.tsx';
import { usePwaInstall } from './ui/hooks/usePwaInstall.ts';
import { Navbar, TAB_ORDER, type ActiveTab } from './ui/Navbar.tsx';
import { ToastContainer, type ToastItem } from './ui/ToastContainer.tsx';
import { analyzerWorkerClient } from './worker/analyzerClient.ts';

// Code-split secondary tabs & modals so initial bundle stays lean and every Vite chunk is well under 500 kB
const GeneratorTab = lazy(() => import('./ui/GeneratorTab.tsx').then(m => ({ default: m.GeneratorTab })));
const VaultAuditTab = lazy(() => import('./ui/VaultAuditTab.tsx').then(m => ({ default: m.VaultAuditTab })));
const AttackSimulatorTab = lazy(() => import('./ui/AttackSimulatorTab.tsx').then(m => ({ default: m.AttackSimulatorTab })));
const PasskeySimulatorTab = lazy(() => import('./ui/PasskeySimulatorTab.tsx').then(m => ({ default: m.PasskeySimulatorTab })));
const CompareTab = lazy(() => import('./ui/CompareTab.tsx').then(m => ({ default: m.CompareTab })));
const HistoryTab = lazy(() => import('./ui/HistoryTab.tsx').then(m => ({ default: m.HistoryTab })));
const AchievementsTab = lazy(() => import('./ui/AchievementsTab.tsx').then(m => ({ default: m.AchievementsTab })));
const AuditModal = lazy(() => import('./ui/AuditModal.tsx').then(m => ({ default: m.AuditModal })));
const DiagnosticsModal = lazy(() => import('./ui/DiagnosticsModal.tsx').then(m => ({ default: m.DiagnosticsModal })));

// Ephemeral per-session salt so fingerprints can deduplicate history entries without storing plaintext
const SESSION_SALT = generateSecureHex(16);

function launchConfettiBurst() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.style.position = 'fixed';
    canvas.style.inset = '0';
    canvas.style.width = '100vw';
    canvas.style.height = '100vh';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '9999';
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    document.body.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      document.body.removeChild(canvas);
      return;
    }

    const colors = ['#a855f7', '#ec4899', '#10b981', '#f59e0b', '#3b82f6', '#22d3ee'];
    const particles = Array.from({ length: 78 }, () => ({
      x: canvas.width / 2 + (Math.random() - 0.5) * 200,
      y: canvas.height * 0.34,
      vx: (Math.random() - 0.5) * 15,
      vy: -Math.random() * 13 - 4,
      size: Math.random() * 6 + 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.25,
      alpha: 1,
      spark: Math.random() > 0.45
    }));

    let frame = 0;
    const animate = () => {
      frame++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.34;
        p.rot += p.vRot;
        if (frame > 42) p.alpha -= 0.026;
        if (p.alpha > 0 && p.y < canvas.height + 20) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.shadowBlur = p.spark ? 12 : 0;
          ctx.shadowColor = p.color;
          ctx.fillStyle = p.color;
          if (p.spark) {
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
          }
          ctx.restore();
        }
      }
      if (alive && frame < 110) {
        requestAnimationFrame(animate);
      } else if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
    };
    requestAnimationFrame(animate);
  } catch {
    // Ignore canvas errors in headless environments
  }
}

export default function App() {
  // Persistent Theme (dark default)
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('vaultcheck:theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {}
    return 'dark';
  });

  const setTheme = (nextTheme: 'dark' | 'light') => {
    setThemeState(nextTheme);
    try {
      localStorage.setItem('vaultcheck:theme', nextTheme);
    } catch {}
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Persistent language (RU default)
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem('vaultcheck:lang');
      if (saved === 'en' || saved === 'ru') return saved;
    } catch {}
    return 'ru';
  });

  const setLang = (nextLang: Lang) => {
    setLangState(nextLang);
    try {
      localStorage.setItem('vaultcheck:lang', nextLang);
    } catch {}
  };

  // Sync HTML lang attribute and document title dynamically
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = tr('appTitle', lang);
  }, [lang]);

  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => {
    try {
      const hash = window.location.hash.replace('#', '') as ActiveTab;
      if (TAB_ORDER.includes(hash)) return hash;
    } catch {}
    return 'analyzer';
  });
  const [tabDirection, setTabDirection] = useState<number>(1);
  const setActiveTab = useCallback(
    (nextTab: ActiveTab) => {
      setActiveTabState(prevTab => {
        if (prevTab !== nextTab) {
          const prevIdx = TAB_ORDER.indexOf(prevTab);
          const nextIdx = TAB_ORDER.indexOf(nextTab);
          setTabDirection(nextIdx >= prevIdx ? 1 : -1);
          cyberAudio.playToggle(true);
          try {
            window.location.hash = nextTab;
          } catch {}
        }
        return nextTab;
      });
    },
    []
  );

  const [incognito, setIncognito] = useState(false);
  const [screenshotSafe, setScreenshotSafe] = useState(false);
  const [networkEnabled, setNetworkEnabled] = useState(true);
  const [sfxEnabled, setSfxEnabledState] = useState<boolean>(() => cyberAudio.isEnabled());

  const setSfxEnabled = (val: boolean) => {
    setSfxEnabledState(val);
    cyberAudio.setEnabled(val);
  };

  const { canInstall: canInstallPwa, promptInstall: promptPwaInstall } = usePwaInstall();

  useEffect(() => {
    document.body.classList.toggle('ss-mode', screenshotSafe);
  }, [screenshotSafe]);

  // Clipboard Auto-Clear Settings
  const [autoClearClipboard, setAutoClearClipboardState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('vaultcheck:clipAutoClear');
      if (saved === 'false') return false;
    } catch {}
    return true;
  });

  const setAutoClearClipboard = (val: boolean) => {
    setAutoClearClipboardState(val);
    try {
      localStorage.setItem('vaultcheck:clipAutoClear', String(val));
    } catch {}
  };

  const [clipboardCooldownMs, setClipboardCooldownMsState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('vaultcheck:clipCooldown'));
      if ([5000, 10000, 30000, 60000, 120000].includes(saved)) return saved;
    } catch {}
    return 30000;
  });

  const setClipboardCooldownMs = (ms: number) => {
    setClipboardCooldownMsState(ms);
    try {
      localStorage.setItem('vaultcheck:clipCooldown', String(ms));
    } catch {}
  };

  // Modals
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isDiagModalOpen, setIsDiagModalOpen] = useState(false);

  // Main Analyzer State
  const [password, setPassword] = useState('Tr0ub4dor&3');
  const [contextInput, setContextInput] = useState('');
  const [breachStatus, setBreachStatus] = useState<BreachStatus>('unchecked');
  const [breachCount, setBreachCount] = useState(0);
  const [breachSource, setBreachSource] = useState<BreachSource>('none');
  const [workerActive, setWorkerActive] = useState(false);

  // Pure functional analysis (ZERO global context lag! Computes immediately & verifies via Worker for long inputs)
  const syncBundle = useMemo(() => analyzePasswordCore(password, { context: contextInput }), [password, contextInput]);
  const [workerBundle, setWorkerBundle] = useState<{ key: string; metrics: MetricsResult; facts: PasswordFacts } | null>(null);
  const currentAnalysisKey = `${password}\u0000${contextInput}`;

  useEffect(() => {
    let cancelled = false;
    if (!password) return;
    analyzerWorkerClient.analyzeAsync(password, contextInput).then(outcome => {
      if (cancelled || outcome.dropped) return;
      if (outcome.viaWorker) setWorkerActive(true);
      setWorkerBundle({
        key: currentAnalysisKey,
        metrics: outcome.bundle.metrics,
        facts: outcome.bundle.facts
      });
    });
    return () => {
      cancelled = true;
    };
  }, [password, contextInput, currentAnalysisKey]);

  const metrics = workerBundle && workerBundle.key === currentAnalysisKey ? workerBundle.metrics : syncBundle.metrics;
  const facts = workerBundle && workerBundle.key === currentAnalysisKey ? workerBundle.facts : syncBundle.facts;

  const strength = useMemo(
    () => evaluateStrength(password, metrics, breachStatus, facts, lang, { context: contextInput }),
    [password, metrics, breachStatus, facts, lang, contextInput]
  );

  // History & Persistent Achievements
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const lastRecordedPasswordRef = useRef<string>('Tr0ub4dor&3');
  const historyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [unlockedAchievements, setUnlockedAchievements] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('vaultcheck:achievements');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return new Set(parsed);
      }
    } catch {}
    return new Set();
  });
  const [recentUnlockedIds, setRecentUnlockedIds] = useState<Set<string>>(() => new Set());
  const unlockedRef = useRef<Set<string>>(unlockedAchievements);
  useEffect(() => {
    unlockedRef.current = unlockedAchievements;
  }, [unlockedAchievements]);

  // Track previous level for L7 Legend celebration
  const prevLevelRef = useRef<number>(0);
  useEffect(() => {
    if (strength.level === 7 && prevLevelRef.current > 0 && prevLevelRef.current < 7) {
      launchConfettiBurst();
    }
    prevLevelRef.current = strength.level;
  }, [strength.level]);

  // Toasts with clean timer cleanup
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const t = toastTimersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      toastTimersRef.current.delete(id);
    }
    setToasts(prev => prev.filter(item => item.id !== id));
  }, []);

  const showToast = useCallback(
    (
      type: ToastItem['type'],
      title: string,
      desc?: string,
      duration = 4000,
      extra?: Partial<Pick<ToastItem, 'remainingMs' | 'totalMs' | 'actionLabel' | 'onAction'>>
    ) => {
      const id = 'toast_' + generateSecureHex(4);
      setToasts(prev => [...prev.slice(-3), { id, type, title, desc, duration, ...extra }]);
      if (duration > 0) {
        const timer = setTimeout(() => {
          toastTimersRef.current.delete(id);
          setToasts(prev => prev.filter(item => item.id !== id));
        }, duration);
        toastTimersRef.current.set(id, timer);
      }
      return id;
    },
    []
  );

  // Safe Fail-Closed Clipboard Manager & Reactive UI Countdown Context
  const [clipboardUiStatus, setClipboardUiStatus] = useState<ActiveClipboardStatus | null>(null);
  const clipboardMgrRef = useRef<SafeClipboardManager | null>(null);
  if (!clipboardMgrRef.current) clipboardMgrRef.current = new SafeClipboardManager();

  useEffect(() => {
    const timersMap = toastTimersRef.current;
    const clipMgr = clipboardMgrRef.current;
    return () => {
      clipMgr?.dispose();
      for (const timer of timersMap.values()) clearTimeout(timer);
      timersMap.clear();
    };
  }, []);

  // Manual achievement unlocker helper
  const unlockAchievementById = useCallback(
    (id: string) => {
      if (incognito) return;
      if (unlockedRef.current.has(id)) return;
      const ach = ALL_ACHIEVEMENTS.find(a => a.id === id);
      if (!ach) return;

      const next = new Set(unlockedRef.current);
      next.add(id);
      unlockedRef.current = next;
      setUnlockedAchievements(next);
      setRecentUnlockedIds(prev => new Set([...prev, id]));
      try {
        localStorage.setItem('vaultcheck:achievements', JSON.stringify(Array.from(next)));
      } catch {}
      cyberAudio.playAchievement();
      launchConfettiBurst();
      showToast('success', `${ach.emoji} ${lang === 'en' ? ach.titleEn : ach.title}`, lang === 'en' ? ach.descEn : ach.desc);
    },
    [incognito, lang, showToast]
  );

  const handleToggleScreenshotSafe = (nextVal: boolean) => {
    setScreenshotSafe(nextVal);
    cyberAudio.playToggle(nextVal);
    showToast('info', nextVal ? tr('screenshotSafeEnabled', lang) : tr('screenshotSafeDisabled', lang));
  };

  const handleClearClipboardNow = async () => {
    await clipboardMgrRef.current?.forceClear();
    setClipboardUiStatus(null);
    cyberAudio.playToggle(false);
    showToast('info', tr('clipboardCleared', lang));
  };

  const handleCopyPassword = useCallback(
    async (secret: string) => {
      if (!secret || !clipboardMgrRef.current) return;
      let copyToastId: string | null = null;
      const fp = fastFingerprint(secret);

      await clipboardMgrRef.current.copy(
        secret,
        { autoClear: autoClearClipboard, cooldownMs: clipboardCooldownMs },
        {
          onCopyFailed: () => {
            setClipboardUiStatus(null);
            cyberAudio.playAlert();
            showToast('warning', tr('clipboardError', lang));
          },
          onCopied: ({ autoClearScheduled, cooldownMs, cancel }) => {
            cyberAudio.playCopy();
            if (!autoClearScheduled) {
              setClipboardUiStatus(null);
              showToast('copy', tr('copied', lang));
              return;
            }
            setClipboardUiStatus({ fingerprint: fp, remainingMs: cooldownMs, totalMs: cooldownMs });
            copyToastId = showToast('copy', tr('copied', lang), tr('copiedAutoClear', lang), cooldownMs + 1500, {
              remainingMs: cooldownMs,
              totalMs: cooldownMs,
              actionLabel: tr('cancelAutoClear', lang),
              onAction: cancel
            });
          },
          onTick: (remainingMs, totalMs) => {
            setClipboardUiStatus(prev => (prev && prev.fingerprint === fp ? { fingerprint: fp, remainingMs, totalMs } : prev));
            if (!copyToastId) return;
            const tid = copyToastId;
            setToasts(prev => prev.map(t => (t.id === tid ? { ...t, remainingMs, totalMs } : t)));
          },
          onCleared: () => {
            setClipboardUiStatus(null);
            if (copyToastId) dismissToast(copyToastId);
            showToast('info', tr('clipboardCleared', lang));
          },
          onDeferredArmed: () => {
            setClipboardUiStatus(null);
            if (copyToastId) dismissToast(copyToastId);
            showToast('warning', tr('clipboardDeferredTitle', lang), tr('clipboardDeferredDesc', lang), 6000);
          },
          onCancelled: () => {
            setClipboardUiStatus(null);
            showToast('info', tr('autoClearCancelled', lang));
          }
        }
      );
    },
    [autoClearClipboard, clipboardCooldownMs, lang, showToast, dismissToast]
  );

  // Race-condition-free HIBP Breach Checking with AbortController
  useEffect(() => {
    if (!password) {
      setBreachStatus('unchecked');
      setBreachCount(0);
      setBreachSource('none');
      return;
    }

    const knownCount = getKnownLeakCount(password);
    const hasOffline = isOfflineLeaked(password, metrics.entropy);

    if (!networkEnabled) {
      if (knownCount > 0) {
        setBreachStatus('found');
        setBreachCount(knownCount);
        setBreachSource('local_curated');
      } else if (hasOffline) {
        setBreachStatus('found');
        setBreachCount(0);
        setBreachSource('local_bloom');
      } else {
        setBreachStatus('unchecked');
        setBreachCount(0);
        setBreachSource('none');
      }
      return;
    }

    if (metrics.length < 4 && knownCount === 0) {
      setBreachStatus('short');
      setBreachCount(0);
      setBreachSource('none');
      return;
    }

    if (knownCount > 0) {
      setBreachStatus('found');
      setBreachCount(knownCount);
      setBreachSource('local_curated');
    } else {
      setBreachStatus('checking');
      setBreachSource('none');
    }

    const controller = new AbortController();
    let cancelled = false;

    const timer = setTimeout(async () => {
      const res = await checkHibpBreach(password, { signal: controller.signal, entropy: metrics.entropy });
      if (cancelled) return;

      if (res.status === 'found') {
        setBreachStatus('found');
        setBreachCount(res.count);
        setBreachSource(res.source);
        ZeroTelemetry.log('BREACH_CHECK_COMPLETED', { breachStatus: 'found', breachSource: res.source, leakCount: res.count });
      } else if (res.status === 'clean') {
        setBreachStatus('clean');
        setBreachCount(0);
        setBreachSource('hibp');
        ZeroTelemetry.log('BREACH_CHECK_COMPLETED', { breachStatus: 'clean', breachSource: 'hibp', leakCount: 0 });
      } else if (res.status === 'error') {
        if (knownCount > 0) {
          setBreachStatus('found');
          setBreachCount(knownCount);
          setBreachSource('local_curated');
        } else if (hasOffline) {
          setBreachStatus('found');
          setBreachCount(0);
          setBreachSource('local_bloom');
        } else {
          setBreachStatus('error');
          setBreachCount(0);
          setBreachSource('none');
        }
      } else if (res.status === 'short') {
        setBreachStatus('short');
        setBreachCount(0);
        setBreachSource('none');
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [password, networkEnabled, metrics.entropy]);

  // Distinct, debounced history recording with ephemeral salted fingerprint deduplication
  useEffect(() => {
    if (!password.trim()) {
      lastRecordedPasswordRef.current = '';
      if (historyTimerRef.current) clearTimeout(historyTimerRef.current);
      return;
    }
    if (incognito) {
      if (historyTimerRef.current) clearTimeout(historyTimerRef.current);
      return;
    }
    if (password === lastRecordedPasswordRef.current) return;

    if (historyTimerRef.current) clearTimeout(historyTimerRef.current);

    historyTimerRef.current = setTimeout(() => {
      if (incognito || !password.trim()) return;
      if (password === lastRecordedPasswordRef.current) return;

      lastRecordedPasswordRef.current = password;
      const fp = fastFingerprint(SESSION_SALT + password);
      const len = strLen(password);

      const item: HistoryItem = {
        id: 'hist_' + generateSecureHex(4),
        fingerprint: fp,
        mask: '•'.repeat(Math.max(6, Math.min(24, len))),
        length: len,
        level: strength.level,
        levelName: strength.name,
        emoji: strength.emoji,
        rank: strength.rank,
        color: strength.color,
        entropy: metrics.entropy,
        comment: getSarcasmComment(password, metrics, strength.level, facts, 'ru'),
        commentRu: getSarcasmComment(password, metrics, strength.level, facts, 'ru'),
        commentEn: getSarcasmComment(password, metrics, strength.level, facts, 'en'),
        breachStatus,
        breachCount,
        timestamp: Date.now()
      };

      setHistory(prev => {
        if (prev.length > 0 && prev[0].fingerprint === fp) return prev;
        return [item, ...prev.slice(0, 49)];
      });
    }, 600);

    return () => {
      if (historyTimerRef.current) clearTimeout(historyTimerRef.current);
    };
  }, [password, incognito, strength, metrics, facts, breachStatus, breachCount]);

  // Synchronize breachStatus AND recalculated level/rank/color on the latest history entry when HIBP resolves!
  useEffect(() => {
    if (!password || breachStatus === 'unchecked' || breachStatus === 'checking') return;
    const fp = fastFingerprint(SESSION_SALT + password);
    setHistory(prev => {
      if (prev.length === 0) return prev;
      const top = prev[0];
      if (top.fingerprint !== fp) return prev;
      if (top.breachStatus === breachStatus && top.level === strength.level && top.breachCount === breachCount) {
        return prev;
      }
      const meta = getLevelMeta(strength.level, lang);
      return [
        {
          ...top,
          breachStatus,
          breachCount,
          level: strength.level,
          levelName: meta.name,
          rank: meta.rank,
          emoji: meta.emoji,
          color: meta.color
        },
        ...prev.slice(1)
      ];
    });
  }, [breachStatus, breachCount, password, strength.level, lang]);

  // Debounced Session Telemetry logging (avoids flooding 200-event ring buffer per keystroke)
  useEffect(() => {
    if (!password) return;
    const t = setTimeout(() => {
      ZeroTelemetry.log('ANALYZE_PASSWORD', {
        length: metrics.length,
        entropy: metrics.entropy,
        strengthLevel: strength.level,
        breachStatus,
        isPassphrase: facts.phraseInfo.isPass,
        hasContextData: facts.ctxMatches.length > 0,
        workerMode: analyzerWorkerClient.getStats().mode
      });
    }, 500);
    return () => clearTimeout(t);
  }, [password, breachStatus, metrics.length, metrics.entropy, strength.level, facts.phraseInfo.isPass, facts.ctxMatches.length]);

  // Automatic Achievement Checking
  useEffect(() => {
    if (!password || incognito) return;

    const currentSet = unlockedRef.current;
    const newlyUnlockedIds: string[] = [];

    for (const ach of ALL_ACHIEVEMENTS) {
      if (!currentSet.has(ach.id) && ach.check) {
        try {
          if (ach.check(password, strength, breachStatus, networkEnabled, facts)) {
            newlyUnlockedIds.push(ach.id);
          }
        } catch {}
      }
    }

    if (newlyUnlockedIds.length > 0) {
      const next = new Set(currentSet);
      for (const id of newlyUnlockedIds) next.add(id);
      unlockedRef.current = next;
      setUnlockedAchievements(next);
      setRecentUnlockedIds(prev => new Set([...prev, ...newlyUnlockedIds]));
      try {
        localStorage.setItem('vaultcheck:achievements', JSON.stringify(Array.from(next)));
      } catch {}

      cyberAudio.playAchievement();
      launchConfettiBurst();

      for (const id of newlyUnlockedIds) {
        const ach = ALL_ACHIEVEMENTS.find(a => a.id === id);
        if (ach) {
          showToast('success', `${ach.emoji} ${lang === 'en' ? ach.titleEn : ach.title}`, lang === 'en' ? ach.descEn : ach.desc);
        }
      }
    }
  }, [password, strength, breachStatus, networkEnabled, incognito, facts, lang, showToast]);

  // Track keyboard navigation for WCAG a11y telemetry (throttled inside ZeroTelemetry)
  useEffect(() => {
    const handleKeyNav = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'Enter') {
        ZeroTelemetry.log('KEYBOARD_NAV_USED');
      }
    };
    window.addEventListener('keydown', handleKeyNav);
    return () => window.removeEventListener('keydown', handleKeyNav);
  }, []);

  const handleApplyBooster = (boosted: string) => {
    setPassword(boosted);
    ZeroTelemetry.log('APPLY_BOOSTER', { length: strLen(boosted) });
    showToast('success', tr('boostBtn', lang), lang === 'en' ? 'Password successfully optimized!' : 'Пароль успешно улучшен!');
  };

  const handleSendToAnalyzer = (pwd: string) => {
    setPassword(pwd);
    setActiveTab('analyzer');
    showToast('info', lang === 'en' ? 'Sent to Analyzer' : 'Передано в анализатор');
  };

  const handleGeneratorCreated = (_secret: string, mode: GeneratorMode) => {
    if (mode === 'pin') unlockAchievementById('pin-generated');
    if (mode === 'passphrase') unlockAchievementById('passphrase-master');
  };

  const handleResetAchievements = () => {
    const empty = new Set<string>();
    unlockedRef.current = empty;
    setUnlockedAchievements(empty);
    setRecentUnlockedIds(empty);
    try {
      localStorage.removeItem('vaultcheck:achievements');
    } catch {}
    showToast('info', lang === 'en' ? 'Achievements reset' : 'Достижения сброшены');
  };

  const handleToggleIncognito = (nextVal: boolean) => {
    setIncognito(nextVal);
    lastRecordedPasswordRef.current = password;
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current);
    showToast(
      'info',
      nextVal ? tr('incognitoEnabled', lang) : tr('incognitoDisabled', lang),
      nextVal ? (lang === 'en' ? 'History recording paused' : 'Запись в историю приостановлена') : undefined
    );
  };

  const tabFallback = (
    <div className="p-8 rounded-3xl bg-white/80 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] text-center text-xs font-mono text-slate-500 dark:text-gray-400">
      {lang === 'en' ? 'Loading module…' : 'Загрузка модуля…'}
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <ClipboardUiProvider value={clipboardUiStatus}>
        <ErrorBoundary lang={lang} sectionName="VaultCheck">
          <div className="min-h-screen text-slate-900 dark:text-gray-100 flex flex-col font-sans selection:bg-purple-500/30 selection:text-white bg-slate-50 dark:bg-[#08040e] transition-colors">
            {/* Visual Ambient Glows */}
            <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
              <div className="absolute -top-40 -left-40 w-96 h-96 bg-purple-500/5 dark:bg-purple-900/20 rounded-full blur-[128px]" />
              <div className="absolute top-1/3 -right-40 w-96 h-96 bg-pink-500/5 dark:bg-cyan-900/15 rounded-full blur-[128px]" />
              <div className="absolute -bottom-40 left-1/3 w-96 h-96 bg-indigo-500/5 dark:bg-indigo-900/20 rounded-full blur-[128px]" />
            </div>

            <Navbar
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              lang={lang}
              setLang={setLang}
              theme={theme}
              setTheme={setTheme}
              incognito={incognito}
              setIncognito={handleToggleIncognito}
              screenshotSafe={screenshotSafe}
              setScreenshotSafe={handleToggleScreenshotSafe}
              networkEnabled={networkEnabled}
              setNetworkEnabled={setNetworkEnabled}
              sfxEnabled={sfxEnabled}
              setSfxEnabled={setSfxEnabled}
              canInstallPwa={canInstallPwa}
              onInstallPwa={async () => {
                const ok = await promptPwaInstall();
                if (ok) {
                  cyberAudio.playSuccessChime();
                  showToast('success', tr('pwaInstalledToast', lang));
                }
              }}
              onOpenDiagnostics={() => setIsDiagModalOpen(true)}
              onOpenAuditModal={() => setIsAuditModalOpen(true)}
              unlockedAchievementsCount={unlockedAchievements.size}
              totalAchievementsCount={ALL_ACHIEVEMENTS.length}
              workerActive={workerActive}
            />

            <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-8 relative z-10 overflow-x-clip">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeTab}
                  role="tabpanel"
                  id={`panel-${activeTab}`}
                  aria-labelledby={`tab-${activeTab}`}
                  initial={{ opacity: 0, x: tabDirection * 14, y: 6 }}
                  animate={{ opacity: 1, x: 0, y: 0 }}
                  exit={{ opacity: 0, x: tabDirection * -10, y: -4 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                >
                  <ErrorBoundary lang={lang} sectionName={activeTab} key={activeTab}>
                    <Suspense fallback={tabFallback}>
                      {activeTab === 'analyzer' && (
                        <AnalyzerTab
                          password={password}
                          setPassword={setPassword}
                          contextInput={contextInput}
                          setContextInput={setContextInput}
                          metrics={metrics}
                          facts={facts}
                          strength={strength}
                          breachStatus={breachStatus}
                          breachCount={breachCount}
                          breachSource={breachSource}
                          networkEnabled={networkEnabled}
                          screenshotSafe={screenshotSafe}
                          lang={lang}
                          onCopyPassword={handleCopyPassword}
                          onApplyBooster={handleApplyBooster}
                        />
                      )}

                      {activeTab === 'generator' && (
                        <GeneratorTab
                          lang={lang}
                          onCopyPassword={handleCopyPassword}
                          onSendToAnalyzer={handleSendToAnalyzer}
                          onGenerated={handleGeneratorCreated}
                        />
                      )}

                      {activeTab === 'vault' && (
                        <VaultAuditTab
                          lang={lang}
                          networkEnabled={networkEnabled}
                          onCopyPassword={handleCopyPassword}
                          onInspectPassword={handleSendToAnalyzer}
                          onVaultAudited={() => unlockAchievementById('vault-auditor')}
                        />
                      )}

                      {activeTab === 'simulator' && (
                        <AttackSimulatorTab
                          currentPassword={password}
                          currentEntropy={metrics.entropy}
                          lang={lang}
                          onSimulationRun={() => unlockAchievementById('attack-analyst')}
                        />
                      )}

                      {activeTab === 'passkeys' && (
                        <PasskeySimulatorTab
                          lang={lang}
                          onCeremonyCompleted={() => unlockAchievementById('passkey-pioneer')}
                        />
                      )}

                      {activeTab === 'compare' && (
                        <CompareTab
                          lang={lang}
                          networkEnabled={networkEnabled}
                          onCopyPassword={handleCopyPassword}
                          onInspectPassword={handleSendToAnalyzer}
                        />
                      )}

                      {activeTab === 'history' && (
                        <HistoryTab
                          history={history}
                          onClearHistory={() => setHistory([])}
                          lang={lang}
                          incognito={incognito}
                          onDisableIncognito={() => handleToggleIncognito(false)}
                          autoClearClipboard={autoClearClipboard}
                          setAutoClearClipboard={setAutoClearClipboard}
                          clipboardCooldownMs={clipboardCooldownMs}
                          setClipboardCooldownMs={setClipboardCooldownMs}
                          onClearClipboardNow={handleClearClipboardNow}
                        />
                      )}

                      {activeTab === 'achievements' && (
                        <AchievementsTab
                          achievements={ALL_ACHIEVEMENTS}
                          unlockedIds={unlockedAchievements}
                          recentUnlockedIds={recentUnlockedIds}
                          onReset={handleResetAchievements}
                          lang={lang}
                        />
                      )}
                    </Suspense>
                  </ErrorBoundary>
                </motion.div>
              </AnimatePresence>
            </main>

            {/* Modals */}
            <Suspense fallback={null}>
              {isAuditModalOpen && (
                <AuditModal
                  isOpen={isAuditModalOpen}
                  onClose={() => setIsAuditModalOpen(false)}
                  password={password}
                  contextInput={contextInput}
                  metrics={metrics}
                  facts={facts}
                  strength={strength}
                  breachStatus={breachStatus}
                  lang={lang}
                  onCertificateExported={() => unlockAchievementById('cert-issuer')}
                />
              )}

              {isDiagModalOpen && (
                <DiagnosticsModal
                  isOpen={isDiagModalOpen}
                  onClose={() => setIsDiagModalOpen(false)}
                  lang={lang}
                />
              )}
            </Suspense>

            <ToastContainer toasts={toasts} onDismiss={dismissToast} />
          </div>
        </ErrorBoundary>
      </ClipboardUiProvider>
    </MotionConfig>
  );
}
