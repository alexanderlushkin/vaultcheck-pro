import React from 'react';
import { AlertTriangle, CheckCircle2, Copy, Info, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

export interface ToastItem {
  id: string;
  type: 'info' | 'success' | 'warning' | 'copy';
  title: string;
  desc?: string;
  duration?: number;
  remainingMs?: number;
  totalMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="fixed bottom-4 right-4 z-50 flex flex-col-reverse gap-2.5 max-w-sm w-[calc(100vw-2rem)] sm:w-full pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.map(toast => {
          const isCopy = toast.type === 'copy';
          const isWarning = toast.type === 'warning';
          const isSuccess = toast.type === 'success';

          let borderColor = 'border-purple-300 dark:border-purple-500/40';
          let iconBg = 'bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300';
          let barCls = 'bg-purple-500 dark:bg-purple-400';
          let Icon = Info;

          if (isCopy || isSuccess) {
            borderColor = 'border-emerald-300 dark:border-emerald-500/40';
            iconBg = 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300';
            barCls = 'bg-emerald-500 dark:bg-emerald-400';
            Icon = isCopy ? Copy : CheckCircle2;
          } else if (isWarning) {
            borderColor = 'border-amber-300 dark:border-amber-500/40';
            iconBg = 'bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300';
            barCls = 'bg-amber-500 dark:bg-amber-400';
            Icon = AlertTriangle;
          }

          const totalDenom = toast.totalMs && toast.totalMs > 0 ? toast.totalMs : 30000;
          const pct =
            toast.remainingMs !== undefined
              ? Math.max(0, Math.min(100, (toast.remainingMs / totalDenom) * 100))
              : 0;
          const hasLifeDuration = toast.remainingMs === undefined && toast.duration && toast.duration > 0;

          return (
            <motion.div
              key={toast.id}
              layout
              role="status"
              initial={{ opacity: 0, x: 48, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 36, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.8 }}
              className={`pointer-events-auto relative overflow-hidden p-3.5 rounded-2xl bg-white/95 dark:bg-slate-900/92 backdrop-blur-2xl border ${borderColor} shadow-xl dark:shadow-[0_20px_50px_rgba(0,0,0,0.68)] flex items-start gap-3`}
            >
              <div className={`p-2 rounded-xl ${iconBg} shrink-0`}>
                <Icon className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-white tracking-tight">{toast.title}</h4>
                {toast.desc && <p className="text-[11px] text-slate-600 dark:text-gray-300 mt-0.5 leading-snug">{toast.desc}</p>}
                {toast.remainingMs !== undefined && toast.remainingMs > 0 && (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <div className="h-1 flex-1 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 dark:bg-emerald-400 origin-left"
                        style={{
                          transform: `scaleX(${pct / 100})`,
                          transition: 'transform 350ms linear'
                        }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-500 dark:text-gray-400 font-mono tabular-nums">
                      {Math.ceil(toast.remainingMs / 1000)}s
                    </span>
                  </div>
                )}
                {toast.actionLabel && toast.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onAction?.();
                      onDismiss(toast.id);
                    }}
                    className="mt-2 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/20 text-[10px] font-semibold text-slate-800 dark:text-white transition-colors"
                  >
                    {toast.actionLabel}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                className="text-slate-400 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
                aria-label="Dismiss alert"
              >
                <X className="w-3.5 h-3.5" />
              </button>

              {hasLifeDuration && (
                <div
                  aria-hidden="true"
                  className={`vc-toast-life-bar absolute inset-x-0 bottom-0 h-0.5 ${barCls} opacity-80`}
                  style={{ animationDuration: `${toast.duration}ms` }}
                />
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
