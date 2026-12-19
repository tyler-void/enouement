// Shared timing helpers for the knowledge measurements (research.md §11). No dependencies.

import { cpus, loadavg, totalmem } from "node:os";

/** Nearest-rank percentile of an unsorted sample. */
export function percentile(xs: readonly number[], p: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * s.length);
  return s[Math.min(s.length, Math.max(1, rank)) - 1]!;
}

export interface Summary {
  n: number;
  p50: number;
  p95: number;
  min: number;
  max: number;
}

export function summarise(xs: readonly number[]): Summary {
  return {
    n: xs.length,
    p50: percentile(xs, 50),
    p95: percentile(xs, 95),
    min: Math.min(...xs),
    max: Math.max(...xs),
  };
}

/** Time `fn` `runs` times after `warmup` discarded runs; milliseconds per run. */
export function time<T>(fn: () => T, runs: number, warmup = 1): { ms: number[]; last: T } {
  let last!: T;
  for (let i = 0; i < warmup; i++) last = fn();
  const ms: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    last = fn();
    ms.push(performance.now() - t0);
  }
  return { ms, last };
}

export async function timeAsync<T>(fn: () => Promise<T>, runs: number, warmup = 1): Promise<{ ms: number[]; last: T }> {
  let last!: T;
  for (let i = 0; i < warmup; i++) last = await fn();
  const ms: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    last = await fn();
    ms.push(performance.now() - t0);
  }
  return { ms, last };
}

export const fmt = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : String(x));

export function fmtSummary(s: Summary): string {
  return `n=${s.n} p50=${fmt(s.p50)} ms p95=${fmt(s.p95)} ms (min ${fmt(s.min)}, max ${fmt(s.max)})`;
}

/** Machine and tool versions, printed with every result so it can be reproduced or discounted. */
export function machine(gitVersion: string): string {
  const c = cpus();
  return [
    `cpu: ${c[0]?.model ?? "?"} × ${c.length} logical`,
    `memory: ${(totalmem() / 2 ** 30).toFixed(0)} GiB`,
    `bun: ${process.versions.bun ?? "?"}`,
    `git: ${gitVersion.trim()}`,
    `platform: ${process.platform} ${process.arch}`,
    `load average at start: ${loadavg().map((x) => x.toFixed(2)).join(" ")}`,
  ].join(" · ");
}
