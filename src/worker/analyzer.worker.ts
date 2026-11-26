// Typed Web Worker for off-main-thread password analysis (Stage 1 & Stage 4 Roadmap)
// Executes zxcvbn-lite, Markov trigram scoring, and pattern decomposition without blocking UI frames.

import { analyzePasswordCore, type FullAnalysisBundle } from '../core/analyzers/strength.ts';

export interface WorkerAnalyzeRequest {
  id: number;
  password: string;
  context: string;
}

export interface WorkerAnalyzeResponse {
  id: number;
  ok: boolean;
  result?: FullAnalysisBundle;
  error?: string;
}

self.onmessage = (event: MessageEvent<WorkerAnalyzeRequest>) => {
  const { id, password, context } = event.data;
  try {
    const result = analyzePasswordCore(password, { context });
    const response: WorkerAnalyzeResponse = { id, ok: true, result };
    self.postMessage(response);
  } catch (err) {
    const response: WorkerAnalyzeResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker analysis failure'
    };
    self.postMessage(response);
  }
};
