import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { displayName, streamEvals, type EvalCase, type EvalCaseInput, type EvalEvent, type Evals, type EvalResult, type InstalledModel } from "../lib/api";
import { formatBytes } from "../lib/format";
import { useEvalActions, useEvals, useInstalledModels } from "../lib/hooks";
import { Card, EmptyState } from "../components/ui";
import { IconAlert, IconArrowLeft, IconChevronDown, IconPencil, IconPlay, IconPlus, IconScale, IconStar, IconStop, IconTrash } from "../components/icons";

const btn = "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition disabled:opacity-50";
const field = "w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none placeholder:text-zinc-600 focus:border-emerald-500/50";

const SAMPLES: EvalCaseInput[] = [
  { category: "Math", question: "A shop sells pens at 3 for 2 dollars. How much do 12 pens cost? Answer with the number and one sentence.", expected: "8 dollars. 12 pens are 4 groups of 3, and 4 × 2 = 8." },
  { category: "Code", question: "Write a Python function is_palindrome(s) that ignores case and spaces.", expected: "def is_palindrome(s):\n    t = s.replace(' ', '').lower()\n    return t == t[::-1]" },
  { category: "Türkçe", question: "\"Ağaç yaşken eğilir\" atasözünün anlamını tek cümleyle açıkla.", expected: "İnsan küçük yaşta kolay eğitilir ve alışkanlık kazanır, büyüyünce değiştirmek zorlaşır." },
  { category: "Knowledge", question: "What is the boiling point of water at sea level in Celsius and Fahrenheit?", expected: "100 °C, which is 212 °F." },
];

type Step = { caseId: number; model: string; phase: "answer" | "judge" };
type Skip = { caseId: number; model: string; error: string };
type Progress = { status: "running" | "done" | "stopped" | "error"; steps: number; total: number; current?: Step; skips: Skip[]; error?: string };

const key = (m: InstalledModel) => `${m.model}:${m.tag}`;
const label = (k: string) => displayName(k);

function scoreTone(score: number) {
  if (score >= 8) return { text: "text-emerald-400", bar: "bg-emerald-400", ring: "ring-emerald-500/30 bg-emerald-500/10" };
  if (score >= 5) return { text: "text-amber-300", bar: "bg-amber-400", ring: "ring-amber-500/30 bg-amber-500/10" };
  return { text: "text-red-400", bar: "bg-red-400", ring: "ring-red-500/30 bg-red-500/10" };
}

function avg(list: EvalResult[]) {
  return list.length ? list.reduce((s, r) => s + r.score, 0) / list.length : null;
}

function ScoreBadge({ score }: { score: number }) {
  return <span className={`inline-flex min-w-9 justify-center rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold ring-1 ring-inset ${scoreTone(score).ring} ${scoreTone(score).text}`}>{score}/10</span>;
}

function CaseForm({ initial, categories, onDone }: { initial?: EvalCase; categories: string[]; onDone: () => void }) {
  const { save } = useEvalActions();
  const [v, setV] = useState<EvalCaseInput>(initial ?? { category: categories[0] ?? "", question: "", expected: "" });
  const submit = () => save.mutate(v, { onSuccess: onDone });
  return (
    <div className="space-y-3">
      <div>
        <label className="text-[11px] uppercase tracking-wider text-zinc-500">Category</label>
        <input value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} list="eval-categories" placeholder="Code, Math, Summary…" className={`mt-1 ${field}`} />
        <datalist id="eval-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="text-[11px] uppercase tracking-wider text-zinc-500">Question</label>
          <textarea value={v.question} onChange={(e) => setV({ ...v, question: e.target.value })} rows={5} placeholder="What the model is asked" className={`mt-1 resize-y ${field}`} />
        </div>
        <div>
          <label className="text-[11px] uppercase tracking-wider text-zinc-500">Expected answer</label>
          <textarea value={v.expected} onChange={(e) => setV({ ...v, expected: e.target.value })} rows={5} placeholder="A reference answer the judge compares against" className={`mt-1 resize-y ${field}`} />
        </div>
      </div>
      {initial && <p className="text-xs text-zinc-500">Saving clears this question's scores, since they were graded against the old text.</p>}
      <div className="flex justify-end gap-2">
        <button onClick={onDone} className={`${btn} text-zinc-400 hover:text-white`}>Cancel</button>
        <button onClick={submit} disabled={save.isPending || !v.question.trim() || !v.expected.trim()} className={`${btn} bg-emerald-500 text-zinc-950 hover:bg-emerald-400`}>
          {initial ? "Save" : "Add question"}
        </button>
      </div>
    </div>
  );
}

function Scoreboard({ data, models, onClear }: { data: Evals; models: string[]; onClear: () => void }) {
  const byCase = new Map(data.cases.map((c) => [c.id, c]));
  const categories = [...new Set(data.cases.map((c) => c.category))];
  const cell = (model: string, category?: string) =>
    data.results.filter((r) => r.model === model && (!category || byCase.get(r.caseId)?.category === category));
  const rows = [...categories.map((c) => ({ name: c, category: c as string | undefined })), { name: "Overall", category: undefined }];
  const judges = [...new Set(data.results.map((r) => label(r.judge)))];

  return (
    <Card className="mt-6 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3">
        <div>
          <h2 className="font-semibold">Scoreboard</h2>
          <p className="text-xs text-zinc-500">Average score out of 10 per category. The best model in each row has a star. Judged by {judges.join(", ")}.</p>
        </div>
        <button onClick={onClear} className={`${btn} text-xs text-zinc-400 hover:text-red-300`}><IconTrash /> Clear scores</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-max text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-zinc-500">
              <th className="px-5 py-2.5 font-medium">Category</th>
              {models.map((m) => <th key={m} className="px-4 py-2.5 font-medium normal-case tracking-normal text-zinc-300">{label(m)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const scores = models.map((m) => avg(cell(m, row.category)));
              const best = Math.max(...scores.map((s) => s ?? -1));
              const total = row.category ? data.cases.filter((c) => c.category === row.category).length : data.cases.length;
              return (
                <tr key={row.name} className={`border-t border-white/[0.06] ${row.category ? "" : "bg-white/[0.03] font-semibold"}`}>
                  <td className="px-5 py-3">
                    {row.name}
                    <span className="ml-2 text-xs font-normal text-zinc-500">{total} q</span>
                  </td>
                  {scores.map((s, i) => {
                    const n = cell(models[i], row.category).length;
                    return (
                      <td key={models[i]} className="px-4 py-3" title={`${n} of ${total} questions scored`}>
                        {s === null ? (
                          <span className="text-zinc-600">—</span>
                        ) : (
                          <div className="w-28">
                            <div className={`flex items-center gap-1 font-mono ${scoreTone(s).text}`}>
                              {s.toFixed(1)}
                              {s === best && models.length > 1 && <IconStar className="text-amber-300" />}
                              {n < total && <span className="text-[10px] font-normal text-zinc-500">{n}/{total}</span>}
                            </div>
                            <div className="mt-1 h-1 rounded-full bg-white/5">
                              <div className={`h-full rounded-full ${scoreTone(s).bar}`} style={{ width: `${s * 10}%` }} />
                            </div>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function CaseRow({ c, results, models, categories, active }: { c: EvalCase; results: EvalResult[]; models: string[]; categories: string[]; active?: Step }) {
  const { remove } = useEvalActions();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const mine = models.map((m) => results.find((r) => r.caseId === c.id && r.model === m)).filter((r): r is EvalResult => !!r);

  if (editing) return <div className="border-t border-white/[0.06] px-5 py-4"><CaseForm initial={c} categories={categories} onDone={() => setEditing(false)} /></div>;
  return (
    <div className="border-t border-white/[0.06]">
      <div className="flex items-start gap-3 px-5 py-3">
        <button onClick={() => setOpen(!open)} className="min-w-0 flex-1 text-left">
          <div className="line-clamp-2 text-sm text-zinc-200">{c.question}</div>
          <div className="mt-1 line-clamp-1 text-xs text-zinc-500">Expected: {c.expected}</div>
          {active?.caseId === c.id && (
            <div className="mt-1 text-xs text-emerald-400">{label(active.model)} is {active.phase === "answer" ? "answering…" : "being judged…"}</div>
          )}
        </button>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
          {mine.map((r) => <span key={r.model} title={label(r.model)}><ScoreBadge score={r.score} /></span>)}
        </div>
        <button onClick={() => setOpen(!open)} className="p-1 text-zinc-500 hover:text-white" title="Show answers"><IconChevronDown className={`transition ${open ? "rotate-180" : ""}`} /></button>
        <button onClick={() => setEditing(true)} className="p-1 text-zinc-500 hover:text-white" title="Edit"><IconPencil /></button>
        <button onClick={() => confirm("Delete this question and its scores?") && remove.mutate(c.id)} className="p-1 text-zinc-500 hover:text-red-300" title="Delete"><IconTrash /></button>
      </div>
      {open && (
        <div className="space-y-3 px-5 pb-4">
          <div className="rounded-xl border border-emerald-500/15 bg-emerald-500/[0.04] px-4 py-3">
            <div className="text-[11px] uppercase tracking-wider text-emerald-400/80">Expected answer</div>
            <div className="mt-1 text-sm whitespace-pre-wrap text-zinc-300">{c.expected}</div>
          </div>
          {mine.length === 0 && <p className="text-xs text-zinc-500">No scores yet. Run the test to see each model's answer here.</p>}
          {mine.map((r) => (
            <div key={r.model} className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{label(r.model)}</span>
                <ScoreBadge score={r.score} />
                <span className="text-xs text-zinc-500">{(r.answerMs / 1000).toFixed(1)} s · judged by {label(r.judge)}</span>
              </div>
              <p className={`mt-2 text-xs ${scoreTone(r.score).text}`}>{r.reason}</p>
              <pre className="mt-2 max-h-64 overflow-auto font-sans text-sm leading-relaxed whitespace-pre-wrap text-zinc-300">{r.answer || <span className="text-zinc-600">(empty)</span>}</pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function EvalsPage() {
  const qc = useQueryClient();
  const { data: models, isLoading } = useInstalledModels();
  const { data } = useEvals();
  const { save, clear } = useEvalActions();
  const [picked, setPicked] = useState<string[] | null>(null);
  const [judgeKey, setJudgeKey] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [adding, setAdding] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const bySize = useMemo(() => [...(models ?? [])].sort((a, b) => b.size - a.size), [models]);
  const judge = bySize.find((m) => key(m) === judgeKey) ?? bySize[0];
  const candidates = picked ?? bySize.filter((m) => m !== judge).slice(-3).map(key);
  const chosen = bySize.filter((m) => candidates.includes(key(m)));
  const cases = data?.cases ?? [];
  const categories = [...new Set(cases.map((c) => c.category))];
  const runCases = category ? cases.filter((c) => c.category === category) : cases;
  const running = progress?.status === "running";
  const resultModels = [...new Set([...chosen.map(key), ...(data?.results ?? []).map((r) => r.model)])].filter((m) => data?.results.some((r) => r.model === m));

  const toggle = (k: string) => setPicked(candidates.includes(k) ? candidates.filter((x) => x !== k) : [...candidates, k]);

  const run = async () => {
    if (!judge || !chosen.length || !runCases.length || running) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setProgress({ status: "running", steps: 0, total: chosen.length * runCases.length * 2, skips: [] });
    const onEvent = (e: EvalEvent) => {
      if (e.type === "result") {
        qc.setQueryData<Evals>(["evals"], (old) =>
          old && { ...old, results: [...old.results.filter((r) => !(r.caseId === e.result.caseId && r.model === e.result.model)), e.result] },
        );
        return;
      }
      setProgress((p) => {
        if (!p) return p;
        switch (e.type) {
          case "start":
            return { ...p, steps: p.steps + 1, current: e };
          case "skip":
            return { ...p, steps: p.steps + (p.current?.phase === "answer" ? 1 : 0), skips: [...p.skips, e] };
          case "done":
            return { ...p, status: "done", steps: p.total, current: undefined };
          case "error":
            return { ...p, status: "error", error: e.error, current: undefined };
        }
      });
    };
    try {
      await streamEvals(chosen.map(({ model, tag }) => ({ model, tag })), { model: judge.model, tag: judge.tag }, runCases.map((c) => c.id), onEvent, ctrl.signal);
      setProgress((p) => (p?.status === "running" ? { ...p, status: "error", error: "The run ended without finishing", current: undefined } : p));
    } catch (err) {
      const stopped = (err as Error).name === "AbortError";
      setProgress((p) => p && { ...p, status: stopped ? "stopped" : "error", error: stopped ? undefined : (err as Error).message, current: undefined });
    } finally {
      qc.invalidateQueries({ queryKey: ["evals"] });
    }
  };

  if (isLoading || !data) return <div className="h-64 animate-pulse rounded-2xl bg-white/5" />;
  if (!models?.length)
    return (
      <EmptyState icon={<IconScale />} title="No models installed">
        <Link to="/" className="text-emerald-400 hover:underline">Download a few models</Link> to compare their answers here.
      </EmptyState>
    );

  const caseName = (id: number) => cases.find((c) => c.id === id)?.question ?? `#${id}`;
  const pct = progress ? Math.min(100, Math.round((Math.max(progress.steps - (running ? 1 : 0), 0) / Math.max(progress.total, 1)) * 100)) : 0;

  return (
    <div>
      <Link to="/modules" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 transition hover:text-white">
        <IconArrowLeft /> Modules
      </Link>
      <h1 className="mt-4 flex items-center gap-2 text-3xl font-semibold tracking-tight"><IconScale className="text-emerald-400" /> Quality test</h1>
      <p className="mt-1 max-w-3xl text-sm text-zinc-400">
        Write your own questions with the answer you expect. The models you pick answer each one, a larger judge model scores every answer from 1 to 10 against yours, and the scoreboard shows which model is best at which kind of task.
      </p>

      <Card className="mt-6 p-5">
        <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-zinc-500">Models to test</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {bySize.map((m) => {
                const on = candidates.includes(key(m));
                return (
                  <button
                    key={m.name}
                    onClick={() => toggle(key(m))}
                    disabled={running}
                    className={`rounded-full border px-3 py-1 text-xs transition disabled:opacity-60 ${on ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200" : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-white"}`}
                  >
                    {displayName(m.model)}:{m.tag} <span className="text-zinc-500">{m.parameterSize || formatBytes(m.size)}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-zinc-500">Judge</div>
              <div className="relative mt-2">
                <select value={judge ? key(judge) : ""} onChange={(e) => setJudgeKey(e.target.value)} disabled={running} className={`appearance-none pr-9 ${field}`}>
                  {bySize.map((m) => <option key={m.name} value={key(m)}>{displayName(m.model)}:{m.tag} · {formatBytes(m.size)}</option>)}
                </select>
                <IconChevronDown className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-zinc-500" />
              </div>
            </div>
            {categories.length > 1 && (
              <div className="relative">
                <select value={category} onChange={(e) => setCategory(e.target.value)} disabled={running} className={`appearance-none pr-9 ${field}`}>
                  <option value="">All categories ({cases.length} q)</option>
                  {categories.map((c) => <option key={c} value={c}>{c} ({cases.filter((x) => x.category === c).length} q)</option>)}
                </select>
                <IconChevronDown className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-zinc-500" />
              </div>
            )}
          </div>
        </div>

        {judge && candidates.includes(key(judge)) && (
          <p className="mt-4 flex items-center gap-2 text-xs text-amber-300/90"><IconAlert /> The judge is also being tested. Models tend to grade their own answers generously.</p>
        )}
        {judge && chosen.some((m) => m.size > judge.size) && (
          <p className="mt-2 flex items-center gap-2 text-xs text-amber-300/90"><IconAlert /> The judge is smaller than a tested model, so its scores may be less reliable.</p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/[0.06] pt-4">
          <span className="text-xs text-zinc-500">
            {chosen.length} model{chosen.length === 1 ? "" : "s"} × {runCases.length} question{runCases.length === 1 ? "" : "s"}. Answers use temperature 0. Earlier scores for the same model and question are replaced.
          </span>
          <div className="ml-auto">
            {running ? (
              <button onClick={() => abort.current?.abort()} className={`${btn} border border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20`}><IconStop /> Stop</button>
            ) : (
              <button onClick={run} disabled={!judge || !chosen.length || !runCases.length} className={`${btn} bg-emerald-500 text-zinc-950 hover:bg-emerald-400`}><IconPlay /> Run test</button>
            )}
          </div>
        </div>

        {progress && (
          <div className="mt-4">
            <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
              <div className={`h-full rounded-full transition-all ${progress.status === "error" ? "bg-red-400" : "bg-emerald-400"}`} style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-2 text-xs text-zinc-400">
              {progress.current
                ? `${label(progress.current.model)} ${progress.current.phase === "answer" ? "is answering" : `answer is being judged by ${label(key(judge!))}`}: “${caseName(progress.current.caseId).slice(0, 80)}”`
                : progress.status === "done"
                  ? "Finished."
                  : progress.status === "stopped"
                    ? "Stopped. Scores finished so far are saved."
                    : progress.error}
              {running && progress.steps <= 1 && " The first step may need to load the model into memory."}
            </div>
            {progress.skips.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-red-300">
                {progress.skips.map((s, i) => <li key={i}>Skipped {label(s.model)} on “{caseName(s.caseId).slice(0, 60)}”: {s.error}</li>)}
              </ul>
            )}
          </div>
        )}
      </Card>

      {resultModels.length > 0 && <Scoreboard data={data} models={resultModels} onClear={() => confirm("Delete all scores? Your questions are kept.") && clear.mutate(undefined)} />}

      <Card className="mt-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
          <div>
            <h2 className="font-semibold">Test questions</h2>
            <p className="text-xs text-zinc-500">{cases.length} question{cases.length === 1 ? "" : "s"} in {categories.length} categor{categories.length === 1 ? "y" : "ies"}</p>
          </div>
          {!adding && <button onClick={() => setAdding(true)} disabled={running} className={`${btn} border border-white/10 text-zinc-300 hover:border-white/20 hover:text-white`}><IconPlus /> Add question</button>}
        </div>
        {adding && (
          <div className="border-t border-white/[0.06] px-5 py-4">
            <CaseForm categories={categories} onDone={() => setAdding(false)} />
          </div>
        )}
        {cases.length === 0 && !adding && (
          <div className="border-t border-white/[0.06] px-5 py-8 text-center text-sm text-zinc-400">
            No questions yet. Add your own, or start with a few examples.
            <div className="mt-3">
              <button onClick={() => SAMPLES.forEach((s) => save.mutate(s))} disabled={save.isPending} className={`${btn} border border-white/10 text-zinc-300 hover:border-white/20 hover:text-white`}>
                <IconPlus /> Add {SAMPLES.length} example questions
              </button>
            </div>
          </div>
        )}
        {categories.map((cat) => (
          <div key={cat}>
            <div className="flex items-center gap-2 border-t border-white/[0.06] bg-white/[0.02] px-5 py-2 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              {cat}
            </div>
            {cases.filter((c) => c.category === cat).map((c) => (
              <CaseRow key={c.id} c={c} results={data.results} models={resultModels} categories={categories} active={progress?.current} />
            ))}
          </div>
        ))}
      </Card>
    </div>
  );
}
