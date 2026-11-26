// Fault-Tolerant Worker Client (Stage 4 Roadmap):
// - Bounded request queue (MAX_PENDING = 16) dropping superseded stale requests (`dropped: true`)
// - 4-second watchdog timeout per task
// - Seamless automatic fallback to synchronous main-thread execution on Worker crash or unsupported env

import { analyzePasswordCore, type FullAnalysisBundle } from '../core/analyzers/strength.ts';
import type { WorkerRuntimeStats } from '../core/models/types.ts';
import type { WorkerAnalyzeRequest, WorkerAnalyzeResponse } from './analyzer.worker.ts';

const MAX_PENDING = 16;
const WATCHDOG_TIMEOUT_MS = 4000;

interface PendingTask {
  id: number;
  password: string;
  context: string;
  resolve: (res: WorkerAnalyzeOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface WorkerAnalyzeOutcome {
  bundle: FullAnalysisBundle;
  viaWorker: boolean;
  dropped?: boolean;
  crashed?: boolean;
}

class AnalyzerWorkerClient {
  private worker: Worker | null = null;
  private crashed = false;
  private nextId = 1;
  private pending = new Map<number, PendingTask>();
  private completedCount = 0;
  private droppedCount = 0;
  private lastDurationMs = 0;
  private initialized = false;

  private ensureWorker(): Worker | null {
    if (this.crashed) return null;
    if (this.worker) return this.worker;
    if (this.initialized) return null;
    this.initialized = true;

    if (typeof Worker === 'undefined' || typeof window === 'undefined') {
      return null;
    }

    try {
      const w = new Worker(new URL('./analyzer.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (evt: MessageEvent<WorkerAnalyzeResponse>) => {
        const msg = evt.data;
        const task = this.pending.get(msg.id);
        if (!task) return;
        clearTimeout(task.timer);
        this.pending.delete(msg.id);

        if (msg.ok && msg.result) {
          this.completedCount++;
          this.lastDurationMs = msg.result.durationMs;
          task.resolve({ bundle: msg.result, viaWorker: true });
        } else {
          // Graceful main-thread fallback on worker-side exception
          const bundle = analyzePasswordCore(task.password, { context: task.context });
          this.completedCount++;
          this.lastDurationMs = bundle.durationMs;
          task.resolve({ bundle, viaWorker: false, crashed: true });
        }
      };

      w.onerror = () => {
        this.handleCrash();
      };

      this.worker = w;
      return w;
    } catch {
      this.crashed = true;
      return null;
    }
  }

  private handleCrash(): void {
    this.crashed = true;
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore terminate error
      }
      this.worker = null;
    }
    // Drain all pending tasks onto main-thread fallback so callers never hang
    for (const [id, task] of this.pending.entries()) {
      clearTimeout(task.timer);
      this.pending.delete(id);
      const bundle = analyzePasswordCore(task.password, { context: task.context });
      this.completedCount++;
      this.lastDurationMs = bundle.durationMs;
      task.resolve({ bundle, viaWorker: false, crashed: true });
    }
  }

  analyzeAsync(password: string, context: string): Promise<WorkerAnalyzeOutcome> {
    const w = this.ensureWorker();
    if (!w) {
      const bundle = analyzePasswordCore(password, { context });
      this.completedCount++;
      this.lastDurationMs = bundle.durationMs;
      return Promise.resolve({ bundle, viaWorker: false, crashed: this.crashed });
    }

    // Evict oldest queued request if queue hits MAX_PENDING
    if (this.pending.size >= MAX_PENDING) {
      const oldestKey = this.pending.keys().next().value;
      if (oldestKey !== undefined) {
        const oldTask = this.pending.get(oldestKey);
        if (oldTask) {
          clearTimeout(oldTask.timer);
          this.pending.delete(oldestKey);
          this.droppedCount++;
          oldTask.resolve({
            bundle: analyzePasswordCore(oldTask.password, { context: oldTask.context }),
            viaWorker: false,
            dropped: true
          });
        }
      }
    }

    const id = this.nextId++;
    return new Promise<WorkerAnalyzeOutcome>(resolve => {
      const timer = setTimeout(() => {
        const task = this.pending.get(id);
        if (!task) return;
        this.pending.delete(id);
        this.handleCrash();
        const bundle = analyzePasswordCore(password, { context });
        this.lastDurationMs = bundle.durationMs;
        resolve({ bundle, viaWorker: false, crashed: true });
      }, WATCHDOG_TIMEOUT_MS);

      this.pending.set(id, { id, password, context, resolve, timer });
      const payload: WorkerAnalyzeRequest = { id, password, context };
      try {
        w.postMessage(payload);
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        this.handleCrash();
        const bundle = analyzePasswordCore(password, { context });
        resolve({ bundle, viaWorker: false, crashed: true });
      }
    });
  }

  getStats(): WorkerRuntimeStats {
    // Eagerly check capability without crashing SSR/Node
    const hasWorker = !this.crashed && (this.worker !== null || (typeof Worker !== 'undefined' && typeof window !== 'undefined'));
    return {
      mode: hasWorker ? 'worker' : 'main-thread-fallback',
      pending: this.pending.size,
      completed: this.completedCount,
      dropped: this.droppedCount,
      crashed: this.crashed,
      lastDurationMs: this.lastDurationMs
    };
  }

  terminate(): void {
    for (const task of this.pending.values()) clearTimeout(task.timer);
    this.pending.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.initialized = false;
  }
}

export const analyzerWorkerClient = new AnalyzerWorkerClient();
