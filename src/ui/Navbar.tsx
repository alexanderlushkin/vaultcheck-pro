import React, { useRef } from 'react';
import {
  Activity,
  Camera,
  CameraOff,
  Cpu,
  Dice5,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  GitCompare,
  History as HistoryIcon,
  KeyRound,
  Moon,
  Shield,
  ShieldCheck,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff
} from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import type { Lang } from '../i18n/translations.ts';
import { tr } from '../i18n/translations.ts';

export type ActiveTab = 'analyzer' | 'generator' | 'vault' | 'simulator' | 'passkeys' | 'compare' | 'history' | 'achievements';

export const TAB_ORDER: ActiveTab[] = [
  'analyzer',
  'generator',
  'vault',
  'simulator',
  'passkeys',
  'compare',
  'history',
  'achievements'
];

interface NavbarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  lang: Lang;
  setLang: (lang: Lang) => void;
  theme: 'dark' | 'light';
  setTheme: (theme: 'dark' | 'light') => void;
  incognito: boolean;
  setIncognito: (val: boolean) => void;
  screenshotSafe: boolean;
  setScreenshotSafe: (val: boolean) => void;
  networkEnabled: boolean;
  setNetworkEnabled: (val: boolean) => void;
  sfxEnabled: boolean;
  setSfxEnabled: (val: boolean) => void;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
  onOpenDiagnostics: () => void;
  onOpenAuditModal: () => void;
  unlockedAchievementsCount: number;
  totalAchievementsCount: number;
  workerActive?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  lang,
  setLang,
  theme,
  setTheme,
  incognito,
  setIncognito,
  screenshotSafe,
  setScreenshotSafe,
  networkEnabled,
  setNetworkEnabled,
  sfxEnabled,
  setSfxEnabled,
  canInstallPwa = false,
  onInstallPwa,
  onOpenDiagnostics,
  onOpenAuditModal,
  unlockedAchievementsCount,
  totalAchievementsCount,
  workerActive = false
}) => {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const tabs: Array<{ id: ActiveTab; label: string; icon: React.FC<{ className?: string }>; badge?: string }> = [
    { id: 'analyzer', label: tr('tabAnalyzer', lang), icon: ShieldCheck },
    { id: 'generator', label: tr('tabGenerator', lang), icon: Dice5 },
    { id: 'vault', label: tr('tabVaultAudit', lang), icon: FileSpreadsheet },
    { id: 'simulator', label: tr('tabSimulator', lang), icon: Cpu },
    { id: 'passkeys', label: tr('tabPasskeys', lang), icon: KeyRound },
    { id: 'compare', label: tr('tabCompare', lang), icon: GitCompare },
    { id: 'history', label: tr('tabHistory', lang), icon: HistoryIcon },
    {
      id: 'achievements',
      label: tr('tabAchievements', lang),
      icon: Trophy,
      badge: `${unlockedAchievementsCount}/${totalAchievementsCount}`
    }
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const currentIndex = tabs.findIndex(t => t.id === activeTab);
    if (currentIndex === -1) return;
    let nextIndex = currentIndex;
    if (e.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = tabs.length - 1;
    else return;

    e.preventDefault();
    const nextTab = tabs[nextIndex];
    setActiveTab(nextTab.id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <header className="sticky top-0 z-40 w-full backdrop-blur-2xl border-b border-slate-200/80 dark:border-slate-700/50 bg-white/85 dark:bg-slate-950/80 px-4 py-3 transition-colors">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
        {/* Semantic Brand Button */}
        <div className="flex items-center justify-between w-full md:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('analyzer')}
            className="flex items-center gap-3 text-left select-none rounded-2xl focus-visible:outline-purple-500"
          >
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-purple-600 via-fuchsia-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-purple-500/25 ring-1 ring-white/25 shrink-0">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-lg tracking-tight bg-gradient-to-r from-purple-700 via-fuchsia-600 to-indigo-700 dark:from-purple-200 dark:via-pink-200 dark:to-cyan-200 bg-clip-text text-transparent">
                  VaultCheck
                </span>
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-500/30">
                  v36 Pro
                </span>
                {workerActive && (
                  <span
                    className="hidden sm:inline-flex items-center gap-1 text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-500/30"
                    title="Dedicated Web Worker Engine Active"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Worker
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-gray-400 hidden sm:block">
                {tr('appSubtitle', lang)}
              </p>
            </div>
          </button>

          {/* Mobile Right Controls */}
          <div className="flex md:hidden items-center gap-1.5">
            {canInstallPwa && onInstallPwa && (
              <button
                type="button"
                onClick={onInstallPwa}
                className="p-1.5 rounded-xl border bg-gradient-to-r from-purple-600 to-cyan-600 border-cyan-400/50 text-white shadow-sm"
                title={tr('pwaInstallTitle', lang)}
                aria-label={tr('pwaInstallBtn', lang)}
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSfxEnabled(!sfxEnabled)}
              className={`p-1.5 rounded-xl border transition-colors ${
                sfxEnabled
                  ? 'bg-cyan-100 dark:bg-cyan-950/60 border-cyan-300 dark:border-cyan-500/50 text-cyan-700 dark:text-cyan-300'
                  : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-300'
              }`}
              title={sfxEnabled ? tr('sfxOn', lang) : tr('sfxOff', lang)}
              aria-label={tr('sfxToggleLabel', lang)}
              aria-pressed={sfxEnabled}
            >
              {sfxEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setScreenshotSafe(!screenshotSafe)}
              className={`p-1.5 rounded-xl border transition-colors ${
                screenshotSafe
                  ? 'bg-pink-100 dark:bg-pink-950/60 border-pink-300 dark:border-pink-500/50 text-pink-700 dark:text-pink-300'
                  : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-300'
              }`}
              title={tr('screenshotSafe', lang)}
              aria-label={tr('screenshotSafe', lang)}
              aria-pressed={screenshotSafe}
            >
              {screenshotSafe ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="p-1.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors"
              title={theme === 'dark' ? tr('themeLight', lang) : tr('themeDark', lang)}
              aria-label={theme === 'dark' ? tr('themeLight', lang) : tr('themeDark', lang)}
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-indigo-600" />}
            </button>
            <button
              type="button"
              onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')}
              className="text-xs px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-300 font-mono hover:bg-slate-200 dark:hover:bg-white/10 transition-colors"
              title="Switch Language"
            >
              {lang.toUpperCase()}
            </button>
          </div>
        </div>

        {/* Global Action Tools */}
        <div className="flex items-center flex-wrap lg:flex-nowrap gap-1.5 w-full md:w-auto justify-end shrink-0">
          {canInstallPwa && onInstallPwa && (
            <button
              type="button"
              onClick={onInstallPwa}
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-purple-600 via-fuchsia-600 to-cyan-600 hover:brightness-110 border border-cyan-400/40 shadow-sm shadow-purple-500/25 transition-all whitespace-nowrap"
              title={tr('pwaInstallTitle', lang)}
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>{tr('pwaInstallBtn', lang)}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSfxEnabled(!sfxEnabled)}
            className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-all whitespace-nowrap ${
              sfxEnabled
                ? 'bg-cyan-100 dark:bg-cyan-950/50 border-cyan-300 dark:border-cyan-500/40 text-cyan-800 dark:text-cyan-200 shadow-xs'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-400 hover:bg-slate-200 dark:hover:bg-white/10'
            }`}
            title={`${tr('sfxToggleLabel', lang)} (${sfxEnabled ? tr('sfxOn', lang) : tr('sfxOff', lang)})`}
            aria-label={tr('sfxToggleLabel', lang)}
            aria-pressed={sfxEnabled}
          >
            {sfxEnabled ? <Volume2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" /> : <VolumeX className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" />}
          </button>

          <button
            type="button"
            onClick={() => setScreenshotSafe(!screenshotSafe)}
            className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-all whitespace-nowrap ${
              screenshotSafe
                ? 'bg-pink-100 dark:bg-pink-950/50 border-pink-300 dark:border-pink-500/40 text-pink-800 dark:text-pink-200 shadow-xs'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-white/10'
            }`}
            title={screenshotSafe ? tr('screenshotSafeEnabled', lang) : tr('screenshotSafe', lang)}
            aria-label={tr('screenshotSafe', lang)}
            aria-pressed={screenshotSafe}
          >
            {screenshotSafe ? <CameraOff className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" /> : <Camera className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" />}
            <span className="hidden 2xl:inline">{tr('screenshotSafe', lang)}</span>
          </button>

          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-gray-300 transition-all whitespace-nowrap"
            title={theme === 'dark' ? tr('themeLight', lang) : tr('themeDark', lang)}
            aria-label={theme === 'dark' ? tr('themeLight', lang) : tr('themeDark', lang)}
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-indigo-600" />}
            <span className="hidden 2xl:inline">{theme === 'dark' ? tr('themeLight', lang) : tr('themeDark', lang)}</span>
          </button>

          <button
            type="button"
            onClick={onOpenAuditModal}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-purple-800 dark:text-purple-200 bg-purple-100/80 dark:bg-purple-950/45 hover:bg-purple-200/80 dark:hover:bg-purple-900/50 border border-purple-300 dark:border-purple-500/30 transition-all shadow-xs whitespace-nowrap"
            title={tr('auditCertBtn', lang)}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
            <span>{tr('auditCertBtn', lang)}</span>
          </button>

          <button
            type="button"
            onClick={onOpenDiagnostics}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate-700 dark:text-gray-300 bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 transition-all whitespace-nowrap"
            title={tr('diagnosticsBtn', lang)}
          >
            <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="hidden xl:inline">{tr('diagnosticsBtn', lang)}</span>
          </button>

          <button
            type="button"
            onClick={() => setNetworkEnabled(!networkEnabled)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-all whitespace-nowrap ${
              networkEnabled
                ? 'bg-blue-50 dark:bg-blue-950/45 border-blue-300 dark:border-blue-500/40 text-blue-700 dark:text-blue-300'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400'
            }`}
            title="HaveIBeenPwned k-Anonymity Range Check"
            aria-pressed={networkEnabled}
          >
            {networkEnabled ? <Wifi className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" /> : <WifiOff className="w-3.5 h-3.5 text-slate-400 dark:text-gray-500 shrink-0" />}
            <span className="hidden sm:inline">{tr('networkCheck', lang)}</span>
          </button>

          <button
            type="button"
            onClick={() => setIncognito(!incognito)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-all whitespace-nowrap ${
              incognito
                ? 'bg-purple-100 dark:bg-purple-950/60 border-purple-300 dark:border-purple-500/50 text-purple-900 dark:text-purple-200 shadow-sm'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
            }`}
            title={incognito ? tr('incognitoEnabled', lang) : tr('incognitoDisabled', lang)}
            aria-pressed={incognito}
          >
            {incognito ? <EyeOff className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" /> : <Eye className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400 shrink-0" />}
            <span className="hidden lg:inline font-semibold">{tr('incognito', lang)}</span>
            {incognito && (
              <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-pulse" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')}
            className="hidden md:flex items-center px-2.5 py-1.5 rounded-xl text-xs font-mono font-semibold bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-200 transition-all shrink-0"
            title="Language: RU / EN"
          >
            {lang.toUpperCase()}
          </button>
        </div>
      </div>

      {/* WAI-ARIA Navigation Tabs Bar with GPU Sliding Pill Indicator */}
      <LayoutGroup id="main-navbar-tabs">
        <nav
          role="tablist"
          aria-label="Navigation Tabs"
          onKeyDown={handleTabKeyDown}
          className="max-w-7xl mx-auto mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 text-sm font-medium"
        >
          {tabs.map((tab, idx) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                ref={el => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                key={tab.id}
                id={`tab-${tab.id}`}
                role="tab"
                aria-selected={isActive}
                aria-controls={`panel-${tab.id}`}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex items-center gap-2 px-3.5 py-2 rounded-xl whitespace-nowrap transition-colors duration-200 ${
                  isActive
                    ? 'text-purple-950 dark:text-white'
                    : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-gray-200 hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="activeTabPill"
                    transition={{ type: 'spring', stiffness: 430, damping: 32, mass: 0.78 }}
                    className="absolute inset-0 rounded-xl bg-purple-100/95 dark:bg-purple-950/75 dark:bg-gradient-to-r dark:from-purple-600/40 dark:via-fuchsia-600/25 dark:to-indigo-600/40 border border-purple-300 dark:border-purple-400/45 shadow-sm dark:shadow-[0_0_20px_rgba(168,85,247,0.28)]"
                    aria-hidden="true"
                  />
                )}
                <Icon className={`relative z-10 w-4 h-4 ${isActive ? 'text-purple-700 dark:text-purple-300' : 'text-slate-400 dark:text-gray-400'}`} />
                <span className="relative z-10">{tab.label}</span>
                {tab.badge && (
                  <span className="relative z-10 text-[10px] px-1.5 py-0.2 rounded-full bg-purple-200/80 dark:bg-purple-500/30 text-purple-800 dark:text-purple-200 font-mono">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </LayoutGroup>
    </header>
  );
};
