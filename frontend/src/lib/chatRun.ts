import { streamChat, type ChatEvent, type ChatStats, type LoadedModel } from "./api";

export const SAMPLES = [
  "Explain what a transformer model is in three sentences.",
  "Write a Python function that checks whether a string is a palindrome.",
  "İstanbul hakkında kısa bir paragraf yaz.",
  "List five creative names for a coffee shop.",
];

export type Run = {
  status: "idle" | "running" | "done" | "error" | "stopped";
  text: string;
  thinking: string;
  chunks: number;
  startedAt: number;
  firstAt: number;
  endedAt: number;
  stats?: ChatStats;
  memory?: LoadedModel;
  error?: string;
};

export const idleRun: Run = { status: "idle", text: "", thinking: "", chunks: 0, startedAt: 0, firstAt: 0, endedAt: 0 };

export function secs(ms: number) {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
}

function apply(r: Run, e: ChatEvent, at: number): Run {
  if ("text" in e) {
    return {
      ...r,
      text: e.type === "token" ? r.text + e.text : r.text,
      thinking: e.type === "thinking" ? r.thinking + e.text : r.thinking,
      chunks: r.chunks + 1,
      firstAt: r.firstAt || at,
    };
  }
  if (e.type === "done") return { ...r, status: "done", stats: e.stats, memory: e.memory, endedAt: at };
  return { ...r, status: "error", error: e.error, endedAt: at };
}

/** Streams one prompt to a model, reporting every state change through update. */
export async function runChat(model: string, tag: string, prompt: string, signal: AbortSignal, update: (f: (r: Run) => Run) => void) {
  update(() => ({ ...idleRun, status: "running", startedAt: performance.now() }));
  try {
    await streamChat(model, tag, prompt, (e) => update((r) => apply(r, e, performance.now())), signal);
    update((r) => (r.status === "running" ? { ...r, status: "error", error: "The stream ended without a result", endedAt: performance.now() } : r));
  } catch (err) {
    const stopped = (err as Error).name === "AbortError";
    update((r) => ({ ...r, status: stopped ? "stopped" : "error", error: stopped ? undefined : (err as Error).message, endedAt: performance.now() }));
  }
}

/** Live numbers for a run: final stats when done, estimates while streaming. */
export function runMetrics(r: Run, now: number) {
  const end = r.endedAt || now;
  return {
    end,
    liveRate: r.firstAt && r.chunks > 1 ? (r.chunks - 1) / ((end - r.firstAt) / 1000) : 0,
    firstToken: r.stats?.firstTokenMs ?? (r.firstAt ? r.firstAt - r.startedAt : 0),
    waiting: r.status === "running" && !r.firstAt,
  };
}
