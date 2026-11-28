import { useEffect, useState } from "react";
import { useSaveSettings, useSettings } from "../lib/hooks";
import { formatBytes } from "../lib/format";
import { Card } from "./ui";

const UNITS = { KB: 1024, MB: 1024 ** 2 } as const;
type Unit = keyof typeof UNITS;

function split(bps: number): { value: string; unit: Unit } {
  if (!bps) return { value: "", unit: "MB" };
  if (bps >= UNITS.MB) return { value: String(+(bps / UNITS.MB).toFixed(2)), unit: "MB" };
  return { value: String(+(bps / UNITS.KB).toFixed(1)), unit: "KB" };
}

export default function SpeedLimitSettings() {
  const { data } = useSettings();
  const save = useSaveSettings();
  const current = data?.speedLimit ?? 0;
  const [value, setValue] = useState("");
  const [unit, setUnit] = useState<Unit>("MB");

  useEffect(() => {
    const s = split(current);
    setValue(s.value);
    setUnit(s.unit);
  }, [current]);

  const apply = (v: string, u: Unit) => {
    if (!data) return;
    const n = parseFloat(v.replace(",", "."));
    const bps = isFinite(n) && n > 0 ? Math.round(n * UNITS[u]) : 0;
    if (bps === current) {
      if (!bps) setValue("");
      return;
    }
    save.mutate({ ...data, speedLimit: bps });
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-4 px-5 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Speed limit</div>
          <div className="text-xs text-zinc-500">
            {current ? `All downloads together stay under ${formatBytes(current)}/s` : "No limit — downloads use all the bandwidth they can get"} · leave empty for no limit
          </div>
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            apply(value, unit);
          }}
        >
          <input
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            aria-label="Speed limit"
            placeholder="No limit"
            disabled={!data}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => apply(value, unit)}
            className="w-28 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 font-mono text-sm outline-none focus:border-emerald-500/50 disabled:opacity-40"
          />
          <select
            aria-label="Unit"
            disabled={!data}
            value={unit}
            onChange={(e) => {
              const u = e.target.value as Unit;
              setUnit(u);
              if (value) apply(value, u);
            }}
            className="rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm outline-none focus:border-emerald-500/50 disabled:opacity-40"
          >
            <option value="KB">KB/s</option>
            <option value="MB">MB/s</option>
          </select>
          {current > 0 && (
            <button type="button" onClick={() => data && save.mutate({ ...data, speedLimit: 0 })} className="text-xs text-emerald-400 hover:underline">
              Remove
            </button>
          )}
        </form>
      </div>
    </Card>
  );
}
