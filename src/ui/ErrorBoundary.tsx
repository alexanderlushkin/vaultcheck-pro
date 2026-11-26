import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { Lang } from '../i18n/translations.ts';

interface ErrorBoundaryProps {
  lang: Lang;
  sectionName?: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error)
    };
  }

  override componentDidCatch(error: unknown): void {
    // Keep error handling strictly client-side (zero external telemetry)
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error('[VaultCheck ErrorBoundary]', this.props.sectionName || 'App', error);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  override render() {
    if (this.state.hasError) {
      const isEn = this.props.lang === 'en';
      return (
        <div
          role="alert"
          className="p-6 md:p-8 rounded-3xl bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-500/40 text-red-900 dark:text-red-200 space-y-4 shadow-lg"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-bold">
                {isEn
                  ? `Module recovery (${this.props.sectionName || 'UI'})`
                  : `Восстановление модуля (${this.props.sectionName || 'UI'})`}
              </h3>
              <p className="text-xs opacity-90 mt-1">
                {isEn
                  ? 'An unexpected rendering error was caught safely. No secrets were transmitted or lost.'
                  : 'Неожиданная ошибка отображения была безопасно изолирована. Секреты не покидали память браузера.'}
              </p>
              {this.state.errorMessage && (
                <code className="block mt-2 p-2 rounded-xl bg-black/10 dark:bg-black/40 text-[11px] font-mono break-all">
                  {this.state.errorMessage}
                </code>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-all shadow-xs"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isEn ? 'Recover Module' : 'Восстановить раздел'}</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
