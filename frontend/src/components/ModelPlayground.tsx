import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { streamPlayground, type ChatStats, type PlaygroundMessage, type ToolCall } from "../lib/api";
import { Card } from "./ui";
import { IconAlert, IconBrain, IconChevronDown, IconEye, IconImage, IconPlay, IconStop, IconWrench, IconX } from "./icons";

const btn = "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition disabled:opacity-50";
const field = "w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm leading-relaxed outline-none placeholder:text-zinc-600 focus:border-emerald-500/50";
const chip = "max-w-72 truncate rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs text-zinc-400 transition hover:border-white/20 hover:text-white disabled:opacity-50";

type Turn = {
  status: "idle" | "running" | "done" | "error" | "stopped";
  text: string;
  thinking: string;
  calls: ToolCall[];
  startedAt: number;
  stats?: ChatStats;
  error?: string;
};

const idleTurn: Turn = { status: "idle", text: "", thinking: "", calls: [], startedAt: 0 };

function useTurn(model: string, tag: string) {
  const [turn, setTurn] = useState<Turn>(idleTurn);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const run = async (messages: PlaygroundMessage[], tools?: unknown[]) => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setTurn({ ...idleTurn, status: "running", startedAt: performance.now() });
    try {
      await streamPlayground(model, tag, messages, tools, (e) => {
        setTurn((t) => {
          if (e.type === "token" || e.type === "thinking") return e.type === "token" ? { ...t, text: t.text + e.text } : { ...t, thinking: t.thinking + e.text };
          if (e.type === "tool_call") return { ...t, calls: [...t.calls, e.call] };
          if (e.type === "done") return { ...t, status: "done", stats: e.stats };
          if (e.type === "error") return { ...t, status: "error", error: e.error };
          return t;
        });
      }, ctrl.signal);
      setTurn((t) => (t.status === "running" ? { ...t, status: "error", error: "The stream ended without a result" } : t));
    } catch (err) {
      const stopped = (err as Error).name === "AbortError";
      setTurn((t) => ({ ...t, status: stopped ? "stopped" : "error", error: stopped ? undefined : (err as Error).message }));
    }
  };

  return { turn, run, stop: () => abort.current?.abort(), reset: () => setTurn(idleTurn) };
}

function secs(ms: number) {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function useElapsed(turn: Turn) {
  const [now, setNow] = useState(0);
  const running = turn.status === "running";
  useEffect(() => {
    if (!running) return;
    setNow(performance.now());
    const t = setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(t);
  }, [running]);
  return running ? Math.max(0, now - turn.startedAt) : 0;
}

function RunButton({ running, disabled, onRun, onStop, label = "Run" }: { running: boolean; disabled?: boolean; onRun: () => void; onStop: () => void; label?: string }) {
  return running ? (
    <button onClick={onStop} className={`${btn} border border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20`}>
      <IconStop /> Stop
    </button>
  ) : (
    <button onClick={onRun} disabled={disabled} className={`${btn} bg-emerald-500 text-zinc-950 hover:bg-emerald-400`}>
      <IconPlay /> {label}
    </button>
  );
}

function TurnView({ turn, waitingText }: { turn: Turn; waitingText: string }) {
  const [showThinking, setShowThinking] = useState(false);
  const elapsed = useElapsed(turn);
  const running = turn.status === "running";
  const s = turn.stats;
  const empty = !turn.text && !turn.calls.length;
  if (turn.status === "idle") return null;

  return (
    <div className="mt-4 space-y-3">
      {turn.status === "error" && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-red-300">
          <IconAlert className="mt-0.5 shrink-0" />
          <span>{turn.error}</span>
        </div>
      )}
      {(turn.text || turn.thinking || running) && (
        <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.02]">
          {turn.thinking && (
            <div className="border-b border-white/[0.06]">
              <button onClick={() => setShowThinking(!showThinking)} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-medium text-amber-300/90 hover:bg-white/[0.03]">
                <IconBrain /> {running && empty ? "Thinking…" : "Thought process"}
                <IconChevronDown className={`ml-auto transition ${showThinking ? "rotate-180" : ""}`} />
              </button>
              {showThinking && <pre className="max-h-72 overflow-auto px-4 pb-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-500">{turn.thinking}</pre>}
            </div>
          )}
          {(turn.text || running) && (
            <div className="px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap text-zinc-200">
              {turn.text}
              {running && empty && !turn.thinking && <span className="text-zinc-500">{waitingText} {secs(elapsed)}</span>}
              {running && <span className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse bg-emerald-400" />}
            </div>
          )}
        </div>
      )}
      {s && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-zinc-500">
          <span title="Time until the first output, including loading the model">first token {secs(s.firstTokenMs)}</span>
          <span>{s.tokensPerSec.toFixed(1)} t/s</span>
          <span title="Images count as prompt tokens">{s.promptTokens} prompt tokens</span>
          <span>total {secs(s.totalMs)}</span>
        </div>
      )}
      {turn.status === "stopped" && <p className="text-xs text-zinc-500">Stopped.</p>}
    </div>
  );
}

type Picture = { data: string; preview: string; name: string };

const MAX_IMAGES = 4;
const MAX_SIDE = 1600;

const VISION_SAMPLES = [
  "Describe this image in detail.",
  "Bu görselde ne var? Türkçe anlat.",
  "Read all the text in this image.",
  "List every object you can see.",
];

async function loadPicture(file: File): Promise<Picture> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error(`Could not read ${file.name}. Use a PNG, JPEG, WebP or GIF image.`);
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot process images");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const preview = canvas.toDataURL("image/jpeg", 0.9);
    return { data: preview.slice(preview.indexOf(",") + 1), preview, name: file.name };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function VisionTest({ model, tag }: { model: string; tag: string }) {
  const { turn, run, stop } = useTurn(model, tag);
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [question, setQuestion] = useState(VISION_SAMPLES[0]);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const running = turn.status === "running";

  const add = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) {
      if (files.length) setProblem("Only image files can be added.");
      return;
    }
    const room = MAX_IMAGES - pictures.length;
    setProblem(images.length > room ? `Up to ${MAX_IMAGES} images can be sent at once.` : "");
    try {
      const loaded = await Promise.all(images.slice(0, Math.max(0, room)).map(loadPicture));
      setPictures((p) => [...p, ...loaded].slice(0, MAX_IMAGES));
    } catch (err) {
      setProblem((err as Error).message);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void add([...e.dataTransfer.files]);
  };

  const onPaste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    void add(files);
  };

  const start = () => {
    if (!pictures.length || !question.trim() || running) return;
    void run([{ role: "user", content: question, images: pictures.map((p) => p.data) }]);
  };

  return (
    <div onPaste={onPaste}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => !pictures.length && input.current?.click()}
        className={`rounded-xl border border-dashed p-4 transition ${dragging ? "border-emerald-400 bg-emerald-500/10" : "border-white/15 bg-black/20"} ${pictures.length ? "" : "cursor-pointer hover:border-white/30"}`}
      >
        {pictures.length ? (
          <div className="flex flex-wrap gap-3">
            {pictures.map((p, i) => (
              <div key={i} className="group relative">
                <img src={p.preview} alt={p.name} title={p.name} className="size-28 rounded-lg object-cover ring-1 ring-white/10" />
                <button
                  onClick={() => setPictures(pictures.filter((_, j) => j !== i))}
                  disabled={running}
                  title="Remove"
                  className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full bg-zinc-900 text-zinc-300 ring-1 ring-white/20 transition hover:text-white disabled:opacity-50"
                >
                  <IconX className="size-3.5" />
                </button>
              </div>
            ))}
            {pictures.length < MAX_IMAGES && (
              <button
                onClick={() => input.current?.click()}
                disabled={running}
                className="grid size-28 place-items-center rounded-lg border border-dashed border-white/15 text-xs text-zinc-500 transition hover:border-white/30 hover:text-white"
              >
                + Add
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-zinc-400">
            <IconImage className="size-7 text-zinc-500" />
            <span>Drag an image here, paste it, or click to choose</span>
            <span className="text-xs text-zinc-600">Up to {MAX_IMAGES} images. Large images are scaled down to {MAX_SIDE}px.</span>
          </div>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>
      {problem && <p className="mt-2 text-xs text-amber-400">{problem}</p>}

      <textarea
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            start();
          }
        }}
        rows={2}
        placeholder="Ask something about the image…"
        className={`${field} mt-3 resize-y`}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {VISION_SAMPLES.map((q) => (
          <button key={q} onClick={() => setQuestion(q)} disabled={running} className={chip}>{q}</button>
        ))}
        <div className="ml-auto">
          <RunButton running={running} disabled={!pictures.length || !question.trim()} onRun={start} onStop={stop} label="Ask" />
        </div>
      </div>
      <TurnView turn={turn} waitingText="Looking at the image… the first run may need to load the model." />
    </div>
  );
}

type Args = Record<string, unknown>;

type Preset = { label: string; prompt: string; tool: object; mock: (a: Args) => unknown };

const RATES: Record<string, number> = { USD: 1, EUR: 0.92, GBP: 0.79, TRY: 42.5, JPY: 155 };

const PRESETS: Preset[] = [
  {
    label: "Weather",
    prompt: "İstanbul'da hava şu an nasıl?",
    tool: {
      type: "function",
      function: {
        name: "get_current_weather",
        description: "Get the current weather for a city",
        parameters: {
          type: "object",
          properties: {
            city: { type: "string", description: "City name, e.g. Ankara" },
            unit: { type: "string", enum: ["celsius", "fahrenheit"] },
          },
          required: ["city"],
        },
      },
    },
    mock: (a) => ({ city: a.city ?? "İstanbul", temperature: a.unit === "fahrenheit" ? 64 : 18, unit: a.unit ?? "celsius", condition: "partly cloudy", humidity: 62 }),
  },
  {
    label: "Currency",
    prompt: "How much is 250 US dollars in Turkish lira?",
    tool: {
      type: "function",
      function: {
        name: "convert_currency",
        description: "Convert an amount between currencies at today's rate",
        parameters: {
          type: "object",
          properties: {
            amount: { type: "number" },
            from: { type: "string", description: "ISO code, e.g. USD" },
            to: { type: "string", description: "ISO code, e.g. TRY" },
          },
          required: ["amount", "from", "to"],
        },
      },
    },
    mock: (a) => {
      const from = String(a.from ?? "").toUpperCase();
      const to = String(a.to ?? "").toUpperCase();
      if (!RATES[from] || !RATES[to]) return { error: `unknown currency ${RATES[from] ? to : from}` };
      const rate = RATES[to] / RATES[from];
      return { amount: Number(a.amount), from, to, rate: +rate.toFixed(4), result: +(Number(a.amount) * rate).toFixed(2) };
    },
  },
  {
    label: "Calculator",
    prompt: "What is 1234 multiplied by 5678?",
    tool: {
      type: "function",
      function: {
        name: "calculate",
        description: "Do exact arithmetic on two numbers",
        parameters: {
          type: "object",
          properties: {
            a: { type: "number" },
            b: { type: "number" },
            operation: { type: "string", enum: ["add", "subtract", "multiply", "divide"] },
          },
          required: ["a", "b", "operation"],
        },
      },
    },
    mock: (x) => {
      const a = Number(x.a);
      const b = Number(x.b);
      const ops: Record<string, number> = { add: a + b, subtract: a - b, multiply: a * b, divide: a / b };
      return x.operation && String(x.operation) in ops ? { result: ops[String(x.operation)] } : { error: "unknown operation" };
    },
  },
];

const pretty = (v: unknown) => JSON.stringify(v, null, 2);

function parseTools(text: string): { tools?: unknown[]; error?: string } {
  try {
    const v = JSON.parse(text);
    const tools = Array.isArray(v) ? v : [v];
    if (!tools.length || tools.some((t) => !t || typeof t !== "object" || Array.isArray(t))) return { error: "Write one tool object or an array of them." };
    return { tools };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

function defaultResult(call: ToolCall) {
  const preset = PRESETS.find((p) => (p.tool as { function: { name: string } }).function.name === call.function.name);
  return pretty(preset ? preset.mock(call.function.arguments ?? {}) : { result: "" });
}

function CallCard({ call, children }: { call: ToolCall; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-sky-300">
        <IconWrench /> Model called <span className="font-mono">{call.function.name}</span>
      </div>
      <pre className="mt-2 overflow-auto rounded-lg bg-black/30 px-3 py-2 font-mono text-xs text-zinc-200">{pretty(call.function.arguments ?? {})}</pre>
      {children}
    </div>
  );
}

function ToolTest({ model, tag }: { model: string; tag: string }) {
  const { turn, run, stop, reset } = useTurn(model, tag);
  const [toolsText, setToolsText] = useState(pretty(PRESETS[0].tool));
  const [prompt, setPrompt] = useState(PRESETS[0].prompt);
  const [history, setHistory] = useState<PlaygroundMessage[]>([]);
  const [results, setResults] = useState<Record<number, string>>({});
  const parsed = parseTools(toolsText);
  const running = turn.status === "running";
  const pending = turn.status === "done" && turn.calls.length > 0;
  const resultText = (i: number) => results[i] ?? defaultResult(turn.calls[i]);

  const choose = (p: Preset) => {
    setToolsText(pretty(p.tool));
    setPrompt(p.prompt);
    setHistory([]);
    setResults({});
    reset();
  };

  const start = () => {
    if (!parsed.tools || !prompt.trim() || running) return;
    const msgs: PlaygroundMessage[] = [{ role: "user", content: prompt }];
    setHistory(msgs);
    setResults({});
    void run(msgs, parsed.tools);
  };

  const sendResults = () => {
    if (!parsed.tools || !pending) return;
    const next: PlaygroundMessage[] = [
      ...history,
      { role: "assistant", content: turn.text, tool_calls: turn.calls },
      ...turn.calls.map((c, i): PlaygroundMessage => ({ role: "tool", tool_name: c.function.name, content: resultText(i) })),
    ];
    setHistory(next);
    setResults({});
    void run(next, parsed.tools);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-zinc-500">Example:</span>
        {PRESETS.map((p) => (
          <button key={p.label} onClick={() => choose(p)} disabled={running} className={chip}>{p.label}</button>
        ))}
      </div>
      <label className="mt-3 block text-xs font-medium text-zinc-400">Function definition (JSON, one tool or an array)</label>
      <textarea
        value={toolsText}
        onChange={(e) => setToolsText(e.target.value)}
        spellCheck={false}
        rows={10}
        className={`${field} mt-1.5 resize-y font-mono text-xs`}
      />
      {parsed.error && <p className="mt-1 text-xs text-amber-400">{parsed.error}</p>}

      <label className="mt-3 block text-xs font-medium text-zinc-400">Prompt</label>
      <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && start()}
          placeholder="Ask something that needs the tool…"
          className={`${field} py-2`}
        />
        <div className="shrink-0">
          <RunButton running={running && history.length <= 1} disabled={!parsed.tools || !prompt.trim() || running} onRun={start} onStop={stop} />
        </div>
      </div>

      {history.length > 1 && (
        <div className="mt-4 space-y-3">
          {history.slice(1).map((m, i) =>
            m.role === "assistant" ? (
              <div key={i} className="space-y-3">
                {m.content && <p className="text-sm whitespace-pre-wrap text-zinc-300">{m.content}</p>}
                {m.tool_calls?.map((c, j) => <CallCard key={j} call={c} />)}
              </div>
            ) : (
              <div key={i} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="text-xs font-medium text-zinc-400">Result of <span className="font-mono">{m.tool_name}</span></div>
                <pre className="mt-2 overflow-auto font-mono text-xs text-zinc-300">{m.content}</pre>
              </div>
            ),
          )}
        </div>
      )}

      <TurnView turn={turn} waitingText="Waiting for the model… the first run may need to load it." />

      {turn.calls.length > 0 && (
        <div className="mt-3 space-y-3">
          {turn.calls.map((c, i) => (
            <CallCard key={i} call={c}>
              {pending && (
                <>
                  <label className="mt-3 block text-xs text-zinc-400">Result to send back (sample data, edit it freely)</label>
                  <textarea
                    value={resultText(i)}
                    onChange={(e) => setResults({ ...results, [i]: e.target.value })}
                    spellCheck={false}
                    rows={Math.min(8, resultText(i).split("\n").length)}
                    className={`${field} mt-1.5 resize-y py-2 font-mono text-xs`}
                  />
                </>
              )}
            </CallCard>
          ))}
          {pending && (
            <div className="flex justify-end">
              <button onClick={sendResults} className={`${btn} bg-sky-500 text-zinc-950 hover:bg-sky-400`}>
                <IconPlay /> Send {turn.calls.length > 1 ? "results" : "result"} to the model
              </button>
            </div>
          )}
        </div>
      )}
      {running && history.length > 1 && (
        <div className="mt-3 flex justify-end">
          <RunButton running onRun={() => {}} onStop={stop} />
        </div>
      )}
      {turn.status === "done" && !turn.calls.length && history.length === 1 && (
        <p className="mt-3 text-xs text-amber-400">The model answered without calling the tool. Try a prompt that clearly needs it.</p>
      )}
    </div>
  );
}

type Mode = "vision" | "tools";

const MODES: Record<Mode, { label: string; hint: string; icon: ReactNode }> = {
  vision: { label: "Vision", hint: "Drop an image and ask the model about it.", icon: <IconEye /> },
  tools: { label: "Tool calling", hint: "Give the model a function and see whether it calls it with the right arguments.", icon: <IconWrench /> },
};

export default function ModelPlayground({ model, tag, caps }: { model: string; tag: string; caps: string[] }) {
  const modes = (["vision", "tools"] as Mode[]).filter((m) => caps.includes(m));
  const [mode, setMode] = useState<Mode | null>(null);
  const active = mode && modes.includes(mode) ? mode : modes[0];
  if (!active) return null;

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-white">{MODES[active].icon} {MODES[active].label} test</h3>
          <p className="mt-0.5 text-xs text-zinc-500">{MODES[active].hint}</p>
        </div>
        {modes.length > 1 && (
          <div className="flex rounded-xl border border-white/10 bg-black/30 p-0.5">
            {modes.map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${m === active ? "bg-white/10 text-white" : "text-zinc-400 hover:text-white"}`}
              >
                {MODES[m].icon} {MODES[m].label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mt-4">
        {modes.map((m) => (
          <div key={m} hidden={m !== active}>
            {m === "vision" ? <VisionTest model={model} tag={tag} /> : <ToolTest model={model} tag={tag} />}
          </div>
        ))}
      </div>
    </Card>
  );
}
