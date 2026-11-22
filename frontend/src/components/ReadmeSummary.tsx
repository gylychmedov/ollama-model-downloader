import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, displayName, streamSummary } from "../lib/api";
import { formatBytes } from "../lib/format";
import { useInstalledModels } from "../lib/hooks";
import { Card } from "./ui";
import { IconAlert, IconChevronDown, IconSparkle, IconStop } from "./icons";

const PICK_KEY = "summary-model";

type Run = { status: "idle" | "running" | "error"; tokens: number; thinking: boolean; startedAt: number; error?: string };

const idle: Run = { status: "idle", tokens: 0, thinking: false, startedAt: 0 };

function readPick() {
  try {
    return localStorage.getItem(PICK_KEY);
  } catch {
    return null;
  }
}

function Section({ title, tone, children }: { title: string; tone: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
      <h3 className={`text-xs font-semibold uppercase tracking-wider ${tone}`}>{title}</h3>
      <div className="mt-2 text-sm leading-relaxed text-zinc-300">{children}</div>
    </div>
  );
}

function Points({ items }: { items: string[] }) {
  if (!items.length) return <p className="text-zinc-500">README'de belirtilmemiş.</p>;
  return (
    <ul className="list-disc space-y-1 pl-4 marker:text-zinc-600">
      {items.map((it, i) => <li key={i}>{it}</li>)}
    </ul>
  );
}

export default function ReadmeSummary({ model }: { model: string }) {
  const qc = useQueryClient();
  const { data: summary } = useQuery({ queryKey: ["summary", model], queryFn: () => api.summary(model), staleTime: 60_000 });
  const { data: installed } = useInstalledModels();
  const candidates = (installed ?? []).filter((m) => !/embed/i.test(m.model));
  const [pick, setPick] = useState<string | null>(readPick);
  const chosen = candidates.find((m) => m.name === pick) ?? candidates.find((m) => m.model === model) ?? candidates[0];
  const [run, setRun] = useState<Run>(idle);
  const [now, setNow] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const running = run.status === "running";

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [running]);

  const choose = (name: string) => {
    setPick(name);
    try {
      localStorage.setItem(PICK_KEY, name);
    } catch {
      /* storage unavailable */
    }
  };

  const start = async () => {
    if (!chosen || running) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setNow(Date.now());
    setRun({ ...idle, status: "running", startedAt: Date.now() });
    try {
      await streamSummary(model, chosen.model, chosen.tag, (e) => {
        if (e.type === "token") setRun((r) => ({ ...r, tokens: r.tokens + 1 }));
        else if (e.type === "thinking") setRun((r) => (r.thinking ? r : { ...r, thinking: true }));
        else if (e.type === "done") {
          qc.setQueryData(["summary", model], e.summary);
          setRun(idle);
        } else if (e.type === "error") setRun((r) => ({ ...r, status: "error", error: e.error }));
      }, ctrl.signal);
      setRun((r) => (r.status === "running" ? { ...r, status: "error", error: "The stream ended without a summary" } : r));
    } catch (err) {
      const stopped = (err as Error).name === "AbortError";
      setRun(stopped ? idle : { ...idle, status: "error", error: (err as Error).message });
    }
  };

  const elapsed = running ? Math.max(0, Math.round((now - run.startedAt) / 1000)) : 0;

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <IconSparkle className="text-emerald-400" /> Türkçe özet
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">Summarized from the readme by a model installed on this computer.</p>
        </div>
        {candidates.length > 0 && (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
              <select
                value={chosen?.name}
                onChange={(e) => choose(e.target.value)}
                disabled={running}
                className="w-full appearance-none truncate rounded-xl border border-white/10 bg-black/30 py-2 pr-8 pl-3 text-sm outline-none focus:border-emerald-500/50 disabled:opacity-60"
              >
                {candidates.map((m) => (
                  <option key={m.name} value={m.name}>
                    {displayName(m.model)}:{m.tag} · {formatBytes(m.size)}
                  </option>
                ))}
              </select>
              <IconChevronDown className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-500" />
            </div>
            {running ? (
              <button onClick={() => abort.current?.abort()} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-sm font-medium text-red-300 transition hover:bg-red-500/20">
                <IconStop /> Stop
              </button>
            ) : (
              <button onClick={start} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-medium text-zinc-950 transition hover:bg-emerald-400">
                <IconSparkle /> {summary ? "Regenerate" : "Summarize"}
              </button>
            )}
          </div>
        )}
      </div>

      {running && (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-200">
          <span className="size-2 animate-pulse rounded-full bg-emerald-400" />
          <span>
            {run.tokens ? `Writing the summary… ${run.tokens} tokens` : run.thinking ? "Thinking…" : "Reading the readme… the first run may need to load the model."}
          </span>
          <span className="ml-auto font-mono text-xs text-emerald-300/70">{elapsed} s</span>
        </div>
      )}

      {run.status === "error" && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-red-300">
          <IconAlert className="mt-0.5 shrink-0" />
          <span>{run.error}</span>
        </div>
      )}

      {!summary && !running && (
        <p className="mt-4 text-sm text-zinc-400">
          {candidates.length
            ? "Get the strengths, license, recommended uses and caveats of this model in Turkish. The summary is saved, so it only runs once."
            : "Install a model to summarize this readme in Turkish."}
        </p>
      )}

      {summary && (
        <div className={running ? "opacity-50" : ""}>
          {summary.overview && <p className="mt-4 text-[15px] leading-relaxed text-zinc-200">{summary.overview}</p>}
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <Section title="Güçlü yanlar" tone="text-emerald-400"><Points items={summary.strengths} /></Section>
            <Section title="Önerilen kullanım alanları" tone="text-sky-400"><Points items={summary.useCases} /></Section>
            <Section title="Dikkat edilmesi gerekenler" tone="text-amber-400"><Points items={summary.caveats} /></Section>
            <Section title="Lisans" tone="text-fuchsia-400"><p>{summary.license || "README'de belirtilmemiş."}</p></Section>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
            <span>
              {displayName(summary.model)} · {new Date(summary.createdAt).toLocaleString()}
            </span>
            {summary.truncated && <span>Only the first part of a long readme was used.</span>}
            {summary.stale && <span className="text-amber-400">The readme changed since this summary was made.</span>}
          </div>
        </div>
      )}
    </Card>
  );
}
