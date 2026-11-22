import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { displayName, type InstalledModel } from "../lib/api";
import { SAMPLES, idleRun, runChat, runMetrics, secs, type Run } from "../lib/chatRun";
import { formatBytes } from "../lib/format";
import { useInstalledModels } from "../lib/hooks";
import { Card, EmptyState, ModelAvatar, PageHero } from "../components/ui";
import { IconAlert, IconArrowLeft, IconBolt, IconBrain, IconCheck, IconChevronDown, IconClock, IconColumns, IconMemory, IconPlay, IconStop } from "../components/icons";

const MAX = 3;
const btn = "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition disabled:opacity-50";
const cols: Record<number, string> = { 2: "lg:grid-cols-2", 3: "lg:grid-cols-3" };

type Lane = { model: InstalledModel; run: Run };
type Metric = { key: string; label: string; icon: ReactNode; better: "low" | "high"; value: (r: Run) => number | undefined; format: (v: number) => string; hint: string };

const METRICS: Metric[] = [
  { key: "ttft", label: "First token", icon: <IconClock />, better: "low", value: (r) => r.stats?.firstTokenMs, format: secs, hint: "Time until the first token, including loading the model" },
  { key: "speed", label: "Speed", icon: <IconBolt />, better: "high", value: (r) => r.stats?.tokensPerSec, format: (v) => `${v.toFixed(1)} t/s`, hint: "Output tokens per second while generating" },
  { key: "memory", label: "Memory", icon: <IconMemory />, better: "low", value: (r) => r.memory?.size, format: formatBytes, hint: "Memory Ollama uses for the loaded model, including its context" },
  { key: "total", label: "Total", icon: <IconClock />, better: "low", value: (r) => r.stats?.totalMs, format: secs, hint: "Time from sending the prompt to the last token" },
];

function best(lanes: Lane[], m: Metric) {
  const vals = lanes.map((l) => m.value(l.run)).filter((v): v is number => v !== undefined && v > 0);
  if (vals.length < 2) return undefined;
  return m.better === "low" ? Math.min(...vals) : Math.max(...vals);
}

function MiniStat({ label, value, hint, win }: { label: string; value: ReactNode; hint: string; win?: boolean }) {
  return (
    <div className={`rounded-lg border px-3 py-2 ${win ? "border-emerald-500/30 bg-emerald-500/10" : "border-white/[0.06] bg-white/[0.02]"}`} title={hint}>
      <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
        {win && <IconCheck className="text-emerald-400" />}
      </div>
      <div className={`mt-0.5 truncate font-mono text-base font-semibold ${win ? "text-emerald-400" : "text-white"}`}>{value}</div>
    </div>
  );
}

function LaneCard({ lane, lanes, now }: { lane: Lane; lanes: Lane[]; now: number }) {
  const { model, run } = lane;
  const [showThinking, setShowThinking] = useState(false);
  const { end, liveRate, firstToken, waiting } = runMetrics(run, now);
  const running = run.status === "running";
  const win = (m: Metric) => {
    const v = m.value(run);
    return v !== undefined && v === best(lanes, m);
  };
  const live: Record<string, string> = {
    ttft: firstToken ? secs(firstToken) : waiting ? secs(now - run.startedAt) : "—",
    speed: run.stats ? `${run.stats.tokensPerSec.toFixed(1)} t/s` : liveRate ? `~${liveRate.toFixed(1)} t/s` : "—",
    memory: run.memory ? formatBytes(run.memory.size) : "—",
    total: run.stats ? secs(run.stats.totalMs) : run.startedAt ? secs(end - run.startedAt) : "—",
  };
  const vram = run.memory && run.memory.size_vram > 0 ? ` · ${Math.round((run.memory.size_vram / run.memory.size) * 100)}% on GPU` : "";

  return (
    <Card className="flex min-w-0 flex-col overflow-hidden">
      <div className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3">
        <ModelAvatar name={model.model} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{displayName(model.model)}:{model.tag}</div>
          <div className="truncate text-xs text-zinc-500">
            {[model.parameterSize, model.quantization, formatBytes(model.size)].filter(Boolean).join(" · ")}
          </div>
        </div>
        {running && <span className="size-2 animate-pulse rounded-full bg-emerald-400" />}
        {run.status === "idle" && <span className="text-xs text-zinc-500">Queued</span>}
      </div>

      <div className="grid grid-cols-2 gap-2 p-3 xl:grid-cols-4">
        {METRICS.map((m) => (
          <MiniStat key={m.key} label={m.label} value={live[m.key]} hint={m.key === "memory" ? m.hint + vram : m.hint} win={win(m)} />
        ))}
      </div>

      {run.status === "error" && (
        <div className="mx-3 mb-3 flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs text-red-300">
          <IconAlert className="mt-0.5 shrink-0" />
          <span>{run.error}</span>
        </div>
      )}

      {run.thinking && (
        <div className="border-t border-white/[0.06]">
          <button onClick={() => setShowThinking(!showThinking)} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-medium text-amber-300/90 hover:bg-white/[0.03]">
            <IconBrain /> {running && !run.text ? "Thinking…" : "Thought process"}
            <IconChevronDown className={`ml-auto transition ${showThinking ? "rotate-180" : ""}`} />
          </button>
          {showThinking && <pre className="max-h-60 overflow-auto px-4 pb-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-500">{run.thinking}</pre>}
        </div>
      )}

      <div className="max-h-[32rem] min-h-40 flex-1 overflow-auto border-t border-white/[0.06] px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap text-zinc-200">
        {run.text}
        {waiting && <span className="text-zinc-500">Waiting for the first token…</span>}
        {running && <span className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse bg-emerald-400" />}
        {run.status === "stopped" && <div className="mt-2 text-xs text-zinc-500">Stopped.</div>}
        {run.stats?.doneReason === "length" && <div className="mt-2 text-xs text-zinc-500">Stopped at the model's output length limit.</div>}
      </div>
    </Card>
  );
}

function Comparison({ lanes }: { lanes: Lane[] }) {
  return (
    <Card className="mt-4 p-5">
      <h2 className="text-sm font-semibold">Comparison</h2>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        {METRICS.map((m) => {
          const top = best(lanes, m);
          const max = Math.max(...lanes.map((l) => m.value(l.run) ?? 0));
          return (
            <div key={m.key}>
              <div className="flex items-center gap-1.5 text-xs text-zinc-400" title={m.hint}>
                {m.icon} {m.label}
                <span className="text-zinc-600">· {m.better === "low" ? "lower is better" : "higher is better"}</span>
              </div>
              <div className="mt-2 space-y-1.5">
                {lanes.map((l) => {
                  const v = m.value(l.run);
                  const isTop = v !== undefined && v === top;
                  return (
                    <div key={l.model.name} className="flex items-center gap-3 text-xs">
                      <span className="w-36 shrink-0 truncate text-zinc-400">{displayName(l.model.model)}:{l.model.tag}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                        {v !== undefined && max > 0 && (
                          <div className={`h-full rounded-full ${isTop ? "bg-emerald-400" : "bg-zinc-500"}`} style={{ width: `${Math.max(2, (v / max) * 100)}%` }} />
                        )}
                      </div>
                      <span className={`w-20 shrink-0 text-right font-mono ${isTop ? "text-emerald-400" : "text-zinc-300"}`}>{v !== undefined ? m.format(v) : "—"}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export default function ComparePage() {
  const { data: models, isLoading } = useInstalledModels();
  const [picked, setPicked] = useState<string[] | null>(null);
  const [prompt, setPrompt] = useState("");
  const [together, setTogether] = useState(true);
  const [lanes, setLanes] = useState<Lane[]>([]);
  const [now, setNow] = useState(0);
  const abort = useRef<AbortController | null>(null);

  const chosen = (picked ?? models?.slice(0, 2).map((m) => m.name) ?? []).filter((n) => models?.some((m) => m.name === n));
  const running = lanes.some((l) => l.run.status === "running" || l.run.status === "idle");

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(t);
  }, [running]);

  const toggle = (name: string) =>
    setPicked(chosen.includes(name) ? chosen.filter((n) => n !== name) : chosen.length < MAX ? [...chosen, name] : chosen);

  const start = async () => {
    const selected = chosen.map((n) => models!.find((m) => m.name === n)!);
    if (selected.length < 2 || !prompt.trim() || running) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setNow(performance.now());
    setLanes(selected.map((model) => ({ model, run: idleRun })));
    const go = (m: InstalledModel, i: number) =>
      runChat(m.model, m.tag, prompt, ctrl.signal, (f) => setLanes((ls) => ls.map((l, j) => (j === i ? { ...l, run: f(l.run) } : l))));
    if (together) await Promise.all(selected.map(go));
    else for (const [i, m] of selected.entries()) await go(m, i);
  };

  if (isLoading) return <div className="h-64 animate-pulse rounded-2xl bg-white/5" />;
  if ((models?.length ?? 0) < 2)
    return (
      <EmptyState icon={<IconColumns />} title="Install at least two models">
        <Link to="/" className="text-emerald-400 hover:underline">Download another one from the library</Link> to compare them side by side.
      </EmptyState>
    );

  const finished = lanes.filter((l) => l.run.status === "done").length >= 2;

  return (
    <div>
      <PageHero
        icon={<IconColumns />}
        gradient="from-fuchsia-400 to-purple-600"
        glow="bg-purple-500/10"
        kicker="Modules · Compare"
        title="Compare models"
        action={
          <Link to="/modules" className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-sm font-medium transition hover:bg-white/10">
            <IconArrowLeft /> Modules
          </Link>
        }
      >
        Send the same prompt to two or three installed models and watch the answers side by side, with first token time, speed and memory.
      </PageHero>

      <Card className="mt-6 p-5">
        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span>Models · pick 2–{MAX}</span>
          <span>{chosen.length} selected</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {models!.map((m) => {
            const on = chosen.includes(m.name);
            return (
              <button
                key={m.name}
                onClick={() => toggle(m.name)}
                disabled={running || (!on && chosen.length >= MAX)}
                className={`flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-xs transition disabled:opacity-40 ${
                  on ? "border-emerald-500/40 bg-emerald-500/10 text-white" : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-white"
                }`}
              >
                <ModelAvatar name={m.model} size="sm" />
                {displayName(m.model)}:{m.tag}
                <span className="text-zinc-500">{formatBytes(m.size)}</span>
                {on && <IconCheck className="text-emerald-400" />}
              </button>
            );
          })}
        </div>

        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              start();
            }
          }}
          rows={3}
          placeholder="One prompt for every selected model…"
          className="mt-4 w-full resize-y rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm leading-relaxed outline-none placeholder:text-zinc-600 focus:border-emerald-500/50"
        />

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {SAMPLES.map((p) => (
            <button
              key={p}
              onClick={() => setPrompt(p)}
              disabled={running}
              className="max-w-64 truncate rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs text-zinc-400 transition hover:border-white/20 hover:text-white disabled:opacity-50"
            >
              {p}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/[0.06] pt-4">
          <div className="flex rounded-full border border-white/[0.08] bg-white/[0.03] p-0.5 text-xs">
            {[
              [true, "At the same time"],
              [false, "One by one"],
            ].map(([v, label]) => (
              <button
                key={String(v)}
                onClick={() => setTogether(v as boolean)}
                disabled={running}
                className={`rounded-full px-3 py-1 transition ${together === v ? "bg-white text-zinc-900" : "text-zinc-400 hover:text-white"}`}
              >
                {label as string}
              </button>
            ))}
          </div>
          <span className="text-xs text-zinc-500">
            {together ? "Models share the CPU and GPU, so each is slower than when it runs alone." : "Each model runs alone, so speeds are fair to compare."}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-xs text-zinc-600 sm:inline">⌘↵ to run</span>
            {running ? (
              <button onClick={() => abort.current?.abort()} className={`${btn} border border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20`}>
                <IconStop /> Stop
              </button>
            ) : (
              <button onClick={start} disabled={!prompt.trim() || chosen.length < 2} className={`${btn} bg-emerald-500 text-zinc-950 hover:bg-emerald-400`}>
                <IconPlay /> Run {chosen.length}
              </button>
            )}
          </div>
        </div>
      </Card>

      {lanes.length > 0 && (
        <>
          <div className={`mt-6 grid gap-4 ${cols[lanes.length] ?? ""}`}>
            {lanes.map((l) => (
              <LaneCard key={l.model.name} lane={l} lanes={lanes} now={now} />
            ))}
          </div>
          {finished && <Comparison lanes={lanes} />}
        </>
      )}
    </div>
  );
}
