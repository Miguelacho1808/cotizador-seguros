// Documento imprimible de la cotización (hoja blanca): primas por aseguradora y comparativa de beneficios.
// Se usa en el detalle (para imprimir/PDF) y en el enlace público.

import { cuotasDelPlan } from "../lib/calculo";

export type PlanDoc = {
  aseguradora_nombre: string;
  plan_nombre: string;
  cobertura_monto: number;
  deducible: number;
  addons: string[];
  prima_anual: number;
  prima_semestral: number;
  prima_trimestral: number;
  prima_mensual: number;
  desglose?: {
    porPersona?: { nombre: string; edad: number; sexo?: "M" | "F" | string; base: number | null; addons: number; maternidad?: boolean }[];
    cuotas?: string[];
    destacado?: boolean;
    tipo?: string;
  } | null;
  beneficios: { nombre: string; estado: string }[];
  logo_url?: string | null;
};

export type DatosDoc = {
  numero: number;
  fecha: string;
  tipo: string;
  organizacion: string | null;
  organizacionLogo?: string | null;
  cliente: string;
  asegurados: { nombre: string; edad: number; sexo: string }[];
  planes: PlanDoc[];
};

const usd = (n: number) => `$${Number(n).toLocaleString("es-VE")}`;
const AZUL = "#12284c";
const CELESTE = "#dbeafe";

const TIPO_CLIENTE: Record<string, { texto: string; match: string[] }> = {
  hcm: { texto: "Salud", match: ["salud", "hcm"] },
  emca: { texto: "Emergencia médica", match: ["emergencia", "emca"] },
  amy: { texto: "Adulto mayor", match: ["adulto mayor", "amy", "mayor"] },
};

function etiquetaPlan(plan: string, tipo?: string): string {
  const limpio = plan.trim();
  const base = /^plan\b/i.test(limpio) ? limpio : `Plan ${limpio}`;
  const norm = limpio
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const info = tipo ? TIPO_CLIENTE[tipo] : undefined;
  if (info && !info.match.some((m) => norm.includes(m))) {
    return `${base} · ${info.texto}`;
  }
  return base;
}

type Grupo = { clave: string; aseguradora: string; plan: string; tipo?: string; planes: PlanDoc[]; logo: string | null };

function agrupar(planes: PlanDoc[]): Grupo[] {
  const m = new Map<string, Grupo>();
  for (const p of planes) {
    const clave = `${p.aseguradora_nombre}|${p.plan_nombre}`;
    const g = m.get(clave) ?? {
      clave,
      aseguradora: p.aseguradora_nombre,
      plan: p.plan_nombre,
      tipo: p.desglose?.tipo,
      planes: [],
      logo: p.logo_url ?? null,
    };
    if (!g.tipo && p.desglose?.tipo) g.tipo = p.desglose.tipo;
    g.planes.push(p);
    m.set(clave, g);
  }
  return [...m.values()]
    .map((g) => ({ ...g, planes: [...g.planes].sort((a, b) => a.cobertura_monto - b.cobertura_monto) }))
    .sort((a, b) => a.aseguradora.localeCompare(b.aseguradora));
}

function Bloque({ g, asegurados }: { g: Grupo; asegurados: DatosDoc["asegurados"] }) {
  const etiquetaPlanTexto = etiquetaPlan(g.plan, g.tipo);
  const personas = g.planes[0].desglose?.porPersona ?? [];
  const esGrupo = personas.length > 0 && personas.every((p) => p.base === null);
  const textoMaternidad = (pp: { edad: number; sexo?: string; maternidad?: boolean }, i: number, forzarMat = false) => {
    const sexoTxt = pp.sexo ?? asegurados[i]?.sexo ?? "";
    const tieneMat = forzarMat || Boolean(pp.maternidad || g.planes.some((p) => p.desglose?.porPersona?.[i]?.maternidad));
    return `${pp.edad} años${sexoTxt ? ` ${sexoTxt}` : ""}${tieneMat ? " (con maternidad)" : ""}`;
  };
  const matGrupo = esGrupo
    ? personas
        .map((pp, i) =>
          pp.maternidad || g.planes.some((p) => p.desglose?.porPersona?.[i]?.maternidad)
            ? textoMaternidad(pp, i, true)
            : null,
        )
        .filter((x): x is string => x !== null)
    : [];
  const filas = esGrupo
    ? [
        {
          etiqueta: `Grupo (${personas.length} personas)${matGrupo.length > 0 ? ` · ${matGrupo.join(", ")}` : ""}`,
          valores: g.planes.map((p) => sumaPersonas(p)),
        },
      ]
    : personas.map((pp, i) => ({
        etiqueta: textoMaternidad(pp, i),
        valores: g.planes.map((p) => {
          const x = p.desglose?.porPersona?.[i];
          return x ? (x.base ?? 0) + x.addons : null;
        }),
      }));
  const addons = [...new Set(g.planes.flatMap((p) => p.addons))];
  // Formas de pago del plan (varían por plan); "Inicial 40% + 4 cuotas" se divide en dos filas
  const filasCuotas = cuotasDelPlan(g.planes[0].prima_anual, g.planes[0].desglose?.cuotas).flatMap((c) => {
    const valorDe = (p: PlanDoc) => cuotasDelPlan(p.prima_anual, g.planes[0].desglose?.cuotas).find((x) => x.clave === c.clave)!;
    if (c.clave === "inicial_40_4")
      return [
        { clave: `${c.clave}_i`, nombre: "Inicial 40%", valor: (p: PlanDoc) => valorDe(p).inicial ?? 0 },
        { clave: `${c.clave}_c`, nombre: "4 cuotas de", valor: (p: PlanDoc) => valorDe(p).valor },
      ];
    return [{ clave: c.clave, nombre: c.nombre, valor: (p: PlanDoc) => valorDe(p).valor }];
  });
  const celda = "px-2 py-1 text-right";
  const etiqueta = "px-2 py-1 text-left";

  return (
    <div className="sin-corte overflow-hidden rounded border border-zinc-300 text-[11px] text-zinc-800">
      <div className="px-2 py-2 text-center" style={{ background: AZUL, color: "#fff" }}>
        {g.logo ? (
          <div className="mx-auto flex h-10 w-40 items-center justify-center rounded bg-white px-2 py-1">
            <img src={g.logo} alt={g.aseguradora} className="max-h-full max-w-full object-contain" />
          </div>
        ) : (
          <p className="text-sm font-bold">{g.aseguradora}</p>
        )}
        {g.logo && <p className="mt-1 text-[10px] font-medium opacity-90">{g.aseguradora}</p>}
        <div className="mt-1">
          <span
            className="inline-block rounded-full border border-blue-200 px-2.5 py-0.5 text-[10px] font-bold tracking-wide"
            style={{ background: CELESTE, color: AZUL }}
          >
            {etiquetaPlanTexto}
          </span>
        </div>
      </div>
      <table className="w-full">
        <thead>
          <tr className="font-semibold">
            <td className={etiqueta}>Coberturas</td>
            {g.planes.map((p, i) => (
              <td key={i} className={celda}>
                {usd(p.cobertura_monto)}
              </td>
            ))}
          </tr>
          <tr className="text-zinc-500">
            <td className={etiqueta}>Deducible</td>
            {g.planes.map((p, i) => (
              <td key={i} className={celda}>
                {Number(p.deducible) > 0 ? usd(p.deducible) : "—"}
              </td>
            ))}
          </tr>
          <tr className="text-zinc-500">
            <td className={etiqueta}>{esGrupo ? "" : "Edad"}</td>
            {g.planes.map((_, i) => (
              <td key={i} className={celda}>
                Prima Anual
              </td>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i}>
              <td className={etiqueta}>{f.etiqueta}</td>
              {f.valores.map((v, j) => (
                <td key={j} className={celda}>
                  {v === null ? "—" : usd(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tbody>
          <tr>
            <td colSpan={g.planes.length + 1} className="px-2 pb-0 pt-2 font-bold">
              Total Primas
            </td>
          </tr>
          {filasCuotas.map((f, k) => (
            <tr key={f.clave} style={k % 2 === 0 ? { background: CELESTE } : undefined} className="font-semibold">
              <td className={etiqueta}>{f.nombre}</td>
              {g.planes.map((p, i) => (
                <td key={i} className={celda}>
                  {usd(f.valor(p))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {addons.length > 0 && <p className="px-2 py-1 text-[10px] text-zinc-500">Incluye add-ons: {addons.join(", ")}</p>}
    </div>
  );
}

function sumaPersonas(p: PlanDoc): number | null {
  const x = p.desglose?.porPersona;
  if (!x || x.length === 0) return p.prima_anual;
  // En planes por grupo, porPersona tiene base === null y representa a los integrantes,
  // pero la prima ya está guardada como prima total del grupo en p.prima_anual.
  if (x.every((y) => y.base === null)) return p.prima_anual;
  return x.reduce((s, y) => s + (y.base ?? 0) + y.addons, 0);
}

function Marca({ estado, beneficio, addOnSeleccionado }: { estado: string | undefined; beneficio: string; addOnSeleccionado: boolean }) {
  if (/maternidad/i.test(beneficio)) return addOnSeleccionado ? <span className="font-bold text-amber-600">✓</span> : null; if (estado === "incluido") return <span className="font-bold text-emerald-600">✓</span>;
  if (estado === "opcional") return <span className="text-[10px] font-semibold text-amber-600">Según add-on</span>;
  if (estado === "no_ofrecido") return <span className="font-bold text-red-500">✗</span>;
  return <span className="text-zinc-400">—</span>;
}

export default function DocumentoCotizacion({ d }: { d: DatosDoc }) {
  const grupos = agrupar(d.planes);
  const beneficios = [...new Set(d.planes.flatMap((p) => p.beneficios.map((b) => b.nombre)))].filter(
    (nombre) => !/maternidad/i.test(nombre) || d.planes.some((p) => p.addons.some((addon) => /maternidad/i.test(addon))),
  );
  // Orden de beneficios: el de la primera aseguradora que los trae
  const orden = (d.planes.find((p) => p.beneficios.length > 0)?.beneficios ?? []).map((b) => b.nombre);
  beneficios.sort((a, b) => (orden.indexOf(a) + 1 || 999) - (orden.indexOf(b) + 1 || 999));

  return (
    <div className="hoja mx-auto w-full max-w-[860px] space-y-4 bg-white p-5 text-zinc-800 print:max-w-none print:space-y-3 print:p-[10mm]">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b-2 pb-2" style={{ borderColor: AZUL }}>
        <div>
          <p className="text-lg font-bold" style={{ color: AZUL }}>
            Cotización de Salud #{d.numero}
          </p>
          <p className="text-xs text-zinc-600">
            {d.cliente} · {new Date(d.fecha).toLocaleDateString("es-VE")} ·{" "}
            {d.tipo === "renovacion" ? "Renovación" : "Nueva póliza"}
          </p>
        </div>
        {d.organizacionLogo ? (
          <img src={d.organizacionLogo} alt={d.organizacion ?? ""} className="max-h-12 max-w-[180px] object-contain" />
        ) : (
          d.organizacion && <p className="text-sm font-semibold text-zinc-600">{d.organizacion}</p>
        )}
      </div>
      <p className="text-xs text-zinc-600">
        Asegurados: {d.asegurados.map((a) => `${a.nombre} (${a.edad} años)`).join(", ")}
      </p>

      <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        {grupos.map((g) => (
          <Bloque key={g.clave} g={g} asegurados={d.asegurados} />
        ))}
      </div>

      {beneficios.length > 0 && (
        <div className="sin-corte overflow-hidden rounded border border-zinc-300 text-[11px]">
          <p className="px-3 py-2 text-xs font-bold tracking-wide" style={{ background: CELESTE, color: "#1d4ed8" }}>
            BENEFICIOS DE SALUD POR ASEGURADORA
          </p>
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-200 text-left">
                <th className="px-3 py-2">Beneficio</th>
                {grupos.map((g) => (
                  <th key={g.clave} className="px-2 py-2 text-center">
                    {g.logo ? (
                      <img src={g.logo} alt={g.aseguradora} className="mx-auto mb-0.5 h-6 max-w-[90px] object-contain" />
                    ) : (
                      <span className="block">{g.aseguradora}</span>
                    )}
                    <span
                      className="mt-1 inline-block rounded-full border border-blue-200 px-2 py-0.5 text-[9px] font-semibold"
                      style={{ background: CELESTE, color: AZUL }}
                    >
                      {etiquetaPlan(g.plan, g.tipo)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {beneficios.map((n) => (
                <tr key={n} className="border-b border-zinc-100">
                  <td className="px-3 py-1.5 print:py-0.5">{n}</td>
                  {grupos.map((g) => (
                    <td key={g.clave} className="px-2 py-1.5 text-center print:py-0.5">
                      <Marca beneficio={n} addOnSeleccionado={g.planes.some((p) => p.addons.some((addon) => /maternidad/i.test(addon)))} estado={g.planes[0].beneficios.find((b) => b.nombre === n)?.estado} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
