export type LibraryModel = {
  name: string;
  description: string;
  capabilities: string[];
  sizes: string[];
  pulls: string;
};

export type ModelInfo = {
  name: string;
  summary: string;
  downloads: string;
  updated: string;
  updatedAt: string;
  capabilities: string[];
  sizes: string[];
  readme: string;
  url: string;
};

export type ModelTag = {
  name: string;
  param: string;
  digest: string;
  size: string;
  context: string;
};

export type DownloadStatus =
  | "downloading"
  | "paused"
  | "completed"
  | "installing"
  | "installed"
  | "error";

export type Download = {
  id: number;
  model: string;
  tag: string;
  status: DownloadStatus;
  totalBytes: number;
  downloadedBytes: number;
  error: string;
  createdAt: string;
  updatedAt: string;
  blobs?: { digest: string; mediaType: string; size: number; downloaded: number; done: boolean }[];
  live: {
    active: boolean;
    phase: string;
    downloadedBytes: number;
    speed: number;
    retries: number;
    lastError: string;
  } | null;
};

export type InstalledModel = {
  name: string;
  model: string;
  tag: string;
  size: number;
  modifiedAt: string;
  format: string;
  family: string;
  parameterSize: string;
  quantization: string;
};

export type ModelArch = {
  architecture: string;
  name: string;
  basename: string;
  sizeLabel: string;
  license: string;
  parameterCount: number;
  contextLength: number;
  embeddingLength: number;
  blockCount: number;
  headCount: number;
  headCountKv: number;
  expertCount: number;
  expertUsedCount: number;
  vocabSize: number;
  vision: boolean;
  pooling: boolean;
};

export type ModelDetail = InstalledModel & {
  id: string;
  host: string;
  path: string;
  capabilities: string[];
  layers: { kind: string; mediaType: string; digest: string; size: number; shared: boolean }[];
  uniqueBytes: number;
  params: Record<string, unknown> | null;
  template: string;
  system: string;
  license: string;
  arch: ModelArch | null;
  archError?: string;
};

export type SystemInfo = {
  hostname: string;
  os: string;
  osVersion: string;
  arch: string;
  cpu: string;
  cores: number;
  memoryTotal: number;
  memoryAvailable: number;
  diskTotal: number;
  diskFree: number;
};

export type LoadedModel = { name: string; size: number; size_vram: number; expires_at: string; context_length?: number };

export type LiveStats = {
  system: Pick<SystemInfo, "memoryTotal" | "memoryAvailable" | "diskTotal" | "diskFree">;
  ollama: Dashboard["ollama"];
  staging: number;
};

export type Dashboard = {
  system: SystemInfo;
  ollama: { url: string; running: boolean; version: string; loaded: LoadedModel[] };
  modelsDir: string;
  storage: { models: number; staging: number };
  models: InstalledModel[];
};

export type TransferStatus = "copying" | "ready" | "verifying" | "installing" | "installed" | "exporting" | "error" | "invalid";

export type TransferPackage = {
  name: string;
  path: string;
  models: { name: string; host: string; size: number; installed: boolean }[];
  status: TransferStatus;
  totalBytes: number;
  presentBytes: number;
  progressBytes: number;
  progressTotal: number;
  error: string;
  modifiedAt: string;
};

export type UpdateStatus = {
  name: string;
  model: string;
  tag: string;
  available: boolean;
  downloadBytes: number;
  checkedAt: string;
  error?: string;
};

export type Transfers = { dir: string; packages: TransferPackage[] };

export type CleanupCategory = "staging" | "orphan" | "unused";

export type CleanupItem = {
  id: string;
  category: CleanupCategory;
  kind: "staging" | "download" | "temp" | "blob" | "model";
  name: string;
  detail: string;
  bytes: number;
  modifiedAt: string;
  lastUsed?: string;
};

export type CleanupReport = { items: CleanupItem[]; unusedDays: number; staleDays: number; trackingSince: string; scannedAt: string };

export type CleanupResult = { freedBytes: number; removed: number; skipped: number; errors: string[] };

export type Settings = { autoInstall: boolean; notifyDesktop: boolean; speedLimit: number };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? res.statusText);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  library: (q: string, sort: string) => request<LibraryModel[]>(`/library?q=${encodeURIComponent(q)}&sort=${sort}`),
  info: (model: string) => request<ModelInfo>(`/models/${model}`),
  tags: (model: string) => request<{ name: string; tags: ModelTag[] }>(`/models/${model}/tags`),
  summary: (model: string) => request<ReadmeSummary | null>(`/models/${model}/summary`),
  installed: () => request<string[]>("/installed"),
  downloads: () => request<Download[]>("/downloads"),
  createDownload: (model: string, tag: string) =>
    request<Download>("/downloads", { method: "POST", body: JSON.stringify({ model, tag }) }),
  pause: (id: number) => request<void>(`/downloads/${id}/pause`, { method: "POST" }),
  resume: (id: number) => request<void>(`/downloads/${id}/resume`, { method: "POST" }),
  install: (id: number) => request<void>(`/downloads/${id}/install`, { method: "POST" }),
  reveal: (id: number) => request<void>(`/downloads/${id}/reveal`, { method: "POST" }),
  remove: (id: number) => request<void>(`/downloads/${id}`, { method: "DELETE" }),
  installedModels: () => request<InstalledModel[]>("/installed/models"),
  installedDetail: (model: string, tag: string) =>
    request<ModelDetail>(`/installed/detail?model=${encodeURIComponent(model)}&tag=${encodeURIComponent(tag)}`),
  deleteInstalled: (model: string, tag: string) =>
    request<{ freedBytes: number }>(`/installed?model=${encodeURIComponent(model)}&tag=${encodeURIComponent(tag)}`, { method: "DELETE" }),
  updates: (refresh = false) => request<UpdateStatus[]>(`/updates${refresh ? "?refresh=1" : ""}`),
  updateModel: (model: string, tag: string) =>
    request<Download>("/installed/update", { method: "POST", body: JSON.stringify({ model, tag }) }),
  dashboard: () => request<Dashboard>("/dashboard"),
  cleanup: (days: number) => request<CleanupReport>(`/cleanup?days=${days}`),
  runCleanup: (ids: string[], days: number) => request<CleanupResult>("/cleanup", { method: "POST", body: JSON.stringify({ ids, days }) }),
  exportModel: (model: string, tag: string) =>
    request<{ name: string }>("/installed/export", { method: "POST", body: JSON.stringify({ model, tag }) }),
  transfers: () => request<Transfers>("/transfers"),
  openTransferDir: () => request<void>("/transfers/open", { method: "POST" }),
  installTransfer: (name: string) => request<void>(`/transfers/${encodeURIComponent(name)}/install`, { method: "POST" }),
  revealTransfer: (name: string) => request<void>(`/transfers/${encodeURIComponent(name)}/reveal`, { method: "POST" }),
  settings: () => request<Settings>("/settings"),
  saveSettings: (v: Settings) => request<Settings>("/settings", { method: "PUT", body: JSON.stringify(v) }),
  testNotification: () => request<void>("/settings/test-notification", { method: "POST" }),
  removeTransfer: (name: string) => request<void>(`/transfers/${encodeURIComponent(name)}`, { method: "DELETE" }),
  evals: () => request<Evals>("/evals"),
  saveEvalCase: (c: EvalCaseInput) =>
    request<EvalCase>(c.id ? `/evals/cases/${c.id}` : "/evals/cases", { method: c.id ? "PUT" : "POST", body: JSON.stringify(c) }),
  deleteEvalCase: (id: number) => request<void>(`/evals/cases/${id}`, { method: "DELETE" }),
  clearEvalResults: (model = "") => request<void>(`/evals/results?model=${encodeURIComponent(model)}`, { method: "DELETE" }),
};

/** Uploads one file of a model folder. Uses XHR because fetch has no upload progress. */
export function uploadTransferFile(pkg: string, path: string, file: File, onProgress: (loaded: number) => void, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `/api/transfers/upload?package=${encodeURIComponent(pkg)}&path=${encodeURIComponent(path)}`);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status < 300) return resolve();
      let msg = xhr.statusText;
      try {
        msg = JSON.parse(xhr.responseText).error ?? msg;
      } catch {
        /* not JSON */
      }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("Upload failed — is the backend running?"));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort());
    xhr.send(file);
  });
}

/** Folder name the backend uses for an exported model (mirrors transfer.ExportName). */
export const exportName = (model: string, tag: string) => `${model.replace(/^library\//, "").replaceAll("/", "-")}-${tag}`;

export const displayName = (model: string) => model.replace(/^library\//, "");

export type ChatStats = {
  firstTokenMs: number;
  totalMs: number;
  loadMs: number;
  promptTokens: number;
  promptMs: number;
  outputTokens: number;
  outputMs: number;
  tokensPerSec: number;
  promptPerSec: number;
  doneReason: string;
};

export type ChatEvent =
  | { type: "token" | "thinking"; text: string }
  | { type: "done"; stats: ChatStats; memory?: LoadedModel }
  | { type: "error"; error: string };

async function streamNDJSON<E>(path: string, body: unknown, onEvent: (e: E) => void, signal: AbortSignal) {
  const res = await fetch(`/api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error ?? res.statusText);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) if (line.trim()) onEvent(JSON.parse(line));
  }
}

export const streamChat = (model: string, tag: string, prompt: string, onEvent: (e: ChatEvent) => void, signal: AbortSignal) =>
  streamNDJSON("/chat", { model, tag, prompt }, onEvent, signal);

export type ReadmeSummary = {
  overview: string;
  strengths: string[];
  license: string;
  useCases: string[];
  caveats: string[];
  model: string;
  truncated: boolean;
  createdAt: string;
  stale: boolean;
};

export type SummaryEvent =
  | { type: "token" | "thinking"; text: string }
  | { type: "done"; summary: ReadmeSummary }
  | { type: "error"; error: string };

export const streamSummary = (name: string, model: string, tag: string, onEvent: (e: SummaryEvent) => void, signal: AbortSignal) =>
  streamNDJSON(`/models/${name}/summary`, { model, tag }, onEvent, signal);

export type ToolCall = { function: { name: string; arguments: Record<string, unknown> } };

export type PlaygroundMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: string[];
  tool_calls?: ToolCall[];
  tool_name?: string;
};

export type PlaygroundEvent =
  | { type: "token" | "thinking"; text: string }
  | { type: "tool_call"; call: ToolCall }
  | { type: "done"; stats: ChatStats }
  | { type: "error"; error: string };

export const streamPlayground = (
  model: string,
  tag: string,
  messages: PlaygroundMessage[],
  tools: unknown[] | undefined,
  onEvent: (e: PlaygroundEvent) => void,
  signal: AbortSignal,
) => streamNDJSON("/playground", { model, tag, messages, tools }, onEvent, signal);

export type EvalCase = { id: number; category: string; question: string; expected: string; createdAt: string };

export type EvalCaseInput = { id?: number; category: string; question: string; expected: string };

export type EvalResult = {
  caseId: number;
  model: string;
  answer: string;
  score: number;
  reason: string;
  judge: string;
  answerMs: number;
  createdAt: string;
};

export type Evals = { cases: EvalCase[]; results: EvalResult[] };

export type EvalEvent =
  | { type: "start"; caseId: number; model: string; phase: "answer" | "judge" }
  | { type: "result"; result: EvalResult }
  | { type: "skip"; caseId: number; model: string; error: string }
  | { type: "done" }
  | { type: "error"; error: string };

type ModelRef = { model: string; tag: string };

export const streamEvals = (models: ModelRef[], judge: ModelRef, caseIds: number[], onEvent: (e: EvalEvent) => void, signal: AbortSignal) =>
  streamNDJSON("/evals/run", { models, judge, caseIds }, onEvent, signal);

export const chatHref = (model: string, tag: string) => `/chat?model=${encodeURIComponent(model)}&tag=${encodeURIComponent(tag)}`;
