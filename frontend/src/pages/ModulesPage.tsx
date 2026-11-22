import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useEvals, useInstalledModels, useTransfers } from "../lib/hooks";
import { Card } from "../components/ui";
import { IconArrowRight, IconChat, IconColumns, IconScale, IconUpload, IconUsb } from "../components/icons";

type Accent = { tile: string; glow: string };

const accents: Record<string, Accent> = {
  emerald: { tile: "from-emerald-400 to-teal-600 shadow-emerald-500/30", glow: "bg-emerald-500/20" },
  amber: { tile: "from-amber-300 to-orange-600 shadow-orange-500/30", glow: "bg-orange-500/20" },
  purple: { tile: "from-fuchsia-400 to-purple-600 shadow-purple-500/30", glow: "bg-purple-500/20" },
  sky: { tile: "from-sky-400 to-indigo-600 shadow-indigo-500/30", glow: "bg-indigo-500/20" },
};

function Shell({ accent, icon, title, line, children }: { accent: Accent; icon: ReactNode; title: string; line: string; children: ReactNode }) {
  return (
    <Card className="relative flex h-full min-h-72 flex-col overflow-hidden p-7 transition duration-300 group-hover:-translate-y-1 group-hover:border-white/20">
      <div className={`pointer-events-none absolute -top-24 -right-24 size-64 rounded-full opacity-60 blur-3xl transition duration-500 group-hover:opacity-100 ${accent.glow}`} />
      <div className={`relative grid size-14 place-items-center rounded-2xl bg-gradient-to-br text-2xl text-[#fff] shadow-lg ring-1 ring-white/20 ${accent.tile}`}>{icon}</div>
      <h2 className="relative mt-6 text-2xl font-semibold tracking-tight">{title}</h2>
      <p className="relative mt-1 text-sm text-zinc-400">{line}</p>
      <div className="relative mt-auto pt-8">{children}</div>
    </Card>
  );
}

function Count({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <div className="font-mono text-3xl font-semibold tracking-tight">{value}</div>
      <div className="text-xs text-zinc-500">{label}</div>
    </div>
  );
}

function LinkModule({ to, accent, icon, title, line, value, label }: { to: string; accent: Accent; icon: ReactNode; title: string; line: string; value: ReactNode; label: string }) {
  return (
    <Link to={to} className="group block">
      <Shell accent={accent} icon={icon} title={title} line={line}>
        <div className="flex items-end justify-between">
          <Count value={value} label={label} />
          <span className="grid size-11 place-items-center rounded-full border border-white/10 bg-white/5 text-lg transition duration-300 group-hover:border-transparent group-hover:bg-white group-hover:text-zinc-900">
            <IconArrowRight className="transition duration-300 group-hover:translate-x-0.5" />
          </span>
        </div>
      </Shell>
    </Link>
  );
}

function Action({ to, icon, title, hint }: { to: string; icon: ReactNode; title: string; hint: string }) {
  return (
    <Link to={to} className="group/a flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 transition hover:border-white/20 hover:bg-white/[0.07]">
      <span className="grid size-9 place-items-center rounded-xl bg-sky-500/10 text-sky-300 ring-1 ring-inset ring-sky-500/25">{icon}</span>
      <span className="flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-zinc-500">{hint}</span>
      </span>
      <IconArrowRight className="text-zinc-500 transition group-hover/a:translate-x-0.5 group-hover/a:text-white" />
    </Link>
  );
}

export default function ModulesPage() {
  const { data: models } = useInstalledModels();
  const { data: evals } = useEvals();
  const { data: transfers } = useTransfers();
  const ready = transfers?.packages.filter((p) => p.status === "ready").length;
  const n = (v: number | undefined) => v ?? "—";

  return (
    <div>
      <h1 className="text-4xl font-semibold tracking-tight">Modules</h1>
      <p className="mt-2 text-zinc-400">Tools for your installed models.</p>

      <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <LinkModule to="/chat" accent={accents.emerald} icon={<IconChat />} title="Try" line="Chat with a model and see its speed." value={n(models?.length)} label="models ready" />
        <LinkModule to="/compare" accent={accents.purple} icon={<IconColumns />} title="Compare" line="Race two or three models on one prompt." value={n(models?.length)} label="models to pick from" />
        <LinkModule to="/evals" accent={accents.amber} icon={<IconScale />} title="Judge" line="Score models on your own questions." value={n(evals?.cases.length)} label="questions" />
        <div className="group">
          <Shell accent={accents.sky} icon={<IconUsb />} title="Copy & install" line="Move models between computers.">
            <div className="space-y-2">
              <Action to="/installed" icon={<IconUsb />} title="Copy" hint="Model → folder for USB" />
              <Action to="/downloads#import" icon={<IconUpload />} title="Install" hint={ready ? `${ready} ready to install` : "Folder → this computer"} />
            </div>
          </Shell>
        </div>
      </div>
    </div>
  );
}
