"use client";
import { useState } from "react";
import { MdCheckCircle, MdInventory2, MdPrint, MdSchedule, MdTrendingUp } from "react-icons/md";
import { SUSPICIOUS_PRODUCTIVITY_PCT, summarizeRuns } from "@/lib/production-calculator";
import { efficiencyTone } from "@/lib/production-tone";
import { fmtDateOnly } from "@/lib/date";
import { SimpleSelect } from "../_components/simple-select";
import { DateRange, Kpi, Section, Table, labelCls } from "../_components/ops-ui";
import { Block, PrintReport } from "../ensamble/_components/report";

type Run = Parameters<typeof summarizeRuns>[0][number] & {
  productionDate: string;
  machine: { id: string; name: string };
  operator: { id: string; fullName: string };
  product: { id: string; name: string } | null;
  manualProductName: string | null;
};

const fmtNum = (n: number) => n.toLocaleString("es-CO", { maximumFractionDigits: 1 });
const fmtPct = (n: number | null) => (n === null ? "Sin datos" : `${fmtNum(n)} %`);
const fmtHours = (min: number) => `${fmtNum(min / 60)} h`;
const day = (r: Run) => r.productionDate.slice(0, 10);

function Chip({ value }: { value: number | null }) {
  const tone = efficiencyTone(value);
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${tone.chip}`}>{value === null ? "Sin datos" : `${Math.round(value)} % · ${tone.label}`}</span>;
}

function groupBy(runs: Run[], key: (r: Run) => string) {
  const groups = new Map<string, Run[]>();
  for (const r of runs) {
    const k = key(r);
    const group = groups.get(k);
    if (group) group.push(r); else groups.set(k, [r]);
  }
  return [...groups].map(([name, list]) => ({ name, list, ...summarizeRuns(list) }));
}

export function IndicatorsTab({ runs }: { runs: Run[] }) {
  // Por defecto: los 30 días que terminan en la última corrida registrada.
  const [range, setRange] = useState(() => {
    const to = runs.map(day).sort().at(-1) ?? new Date().toISOString().slice(0, 10);
    const start = new Date(`${to}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - 29);
    return { from: start.toISOString().slice(0, 10), to };
  });
  const [machineId, setMachineId] = useState("all");

  const machines = [...new Map(runs.map((r) => [r.machine.id, r.machine.name]))];
  const filtered = runs.filter((r) => day(r) >= range.from && day(r) <= range.to && (machineId === "all" || r.machine.id === machineId));
  const t = summarizeRuns(filtered);

  const head = (first: string) => [first, "Recorridas", "En marcha", "Parada", "Producidas", "Buenas", "Calidad", "Productividad"];
  const rows = (groups: ReturnType<typeof groupBy>) => groups.map((g) => [
    <b key="n">{g.name}</b>, String(g.count), fmtHours(g.runMinutes), fmtHours(g.downtimeMinutes),
    fmtNum(g.produced), fmtNum(g.good), fmtPct(g.quality), <Chip key="p" value={g.productivity} />,
  ]);
  const byProduced = (key: (r: Run) => string) => groupBy(filtered, key).sort((a, b) => b.produced - a.produced);
  const byDay = groupBy(filtered, day).sort((a, b) => b.name.localeCompare(a.name))
    .map((g) => ({ ...g, name: fmtDateOnly(g.name, { weekday: "short", day: "2-digit", month: "short" }) }));

  const tables = [
    { title: "Por operario", first: "Operario", rows: rows(byProduced((r) => r.operator.fullName)) },
    { title: "Por máquina", first: "Máquina", rows: rows(byProduced((r) => r.machine.name)) },
    { title: "Por producto", first: "Producto", rows: rows(byProduced((r) => r.product?.name ?? r.manualProductName ?? "Sin producto")) },
    { title: "Por día", first: "Fecha", rows: rows(byDay) },
  ];
  const kpis = [
    { icon: <MdTrendingUp size={18} />, label: "Productividad ponderada", value: fmtPct(t.productivity), color: "#15803D" },
    { icon: <MdSchedule size={18} />, label: `Horas en marcha (paradas: ${fmtHours(t.downtimeMinutes)})`, value: fmtHours(t.runMinutes), color: "#27B1B8" },
    { icon: <MdInventory2 size={18} />, label: "Piezas producidas", value: fmtNum(t.produced), color: "#6D28D9" },
    { icon: <MdCheckCircle size={18} />, label: "Calidad (piezas buenas)", value: t.produced ? fmtPct(t.quality) : "Sin datos", color: "#0E7C82" },
  ];
  const note = [
    "Productividad = piezas producidas ÷ piezas posibles según ciclo, cavidades y tiempo en marcha.",
    t.excluded > 0 && `Recorridas excluidas por ciclo dudoso (>${SUSPICIOUS_PRODUCTIVITY_PCT} %): ${t.excluded}.`,
    // ponytail: calcula sobre las 500 corridas que devuelve la API; agregar en servidor cuando se queden cortas.
    runs.length >= 500 && "Solo se incluyen las últimas 500 recorridas.",
  ].filter(Boolean).join(" ");

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end gap-2">
        <DateRange from={range.from} to={range.to} onFrom={(from) => setRange((r) => ({ ...r, from }))} onTo={(to) => setRange((r) => ({ ...r, to }))} />
        <div className="w-48">
          <label className={labelCls}>Máquina</label>
          <SimpleSelect value={machineId} portal
            options={[{ value: "all", label: "Todas" }, ...machines.map(([value, label]) => ({ value, label }))]}
            onChange={setMachineId} />
        </div>
        <button type="button" onClick={() => window.print()}
          className="ml-auto flex items-center gap-2 rounded-xl bg-[#27B1B8] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0E7C82]">
          <MdPrint size={18} /> Imprimir / PDF
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => <Kpi key={k.label} {...k} />)}
      </div>
      <p className="-mt-4 text-xs text-[#94A3B8]">{note}</p>

      {tables.map((s) => (
        <Section key={s.title} title={s.title}>
          <Table head={head(s.first)} rows={s.rows} empty="Sin recorridas en este rango." />
        </Section>
      ))}

      <PrintReport title="Indicadores de Inyección" from={range.from} to={range.to} kpis={kpis} note={note}
        filter={["Máquina", machines.find(([id]) => id === machineId)?.[1] ?? "Todas"]}>
        {tables.map((s) => <Block key={s.title} title={s.title} head={head(s.first)} rows={s.rows} empty="Sin recorridas en este rango." />)}
      </PrintReport>
    </div>
  );
}
