import { getBeneficioIconConfig, normalizarNombreCatalogo } from "../components/beneficiosIcons";
import { opcionesMonto, useMontosCatalogo } from "../lib/montosCatalogo";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { CUOTAS, CUOTAS_BASE, formatearValorAddon, parsearValorAddon } from "../lib/calculo";
import { Aviso, Boton, Campo, Casilla, Seccion, inputChico, inputCls, numero, type Mensaje } from "../components/ui";

const TIPOS: [string, string][] = [
  ["hcm", "HCM"],
  ["emca", "Emergencia médica"],
  ["amy", "Adulto mayor"],
];

type Addon = { id: string; nombre: string; orden: number };
type PlanDB = {
  id: string;
  aseguradora_id: string;
  nombre: string;
  tipo: string;
  modalidad: string;
  grupo_min: number | null;
  grupo_max: number | null;
  recomendado: boolean;
  mas_vendido: boolean;
  activo: boolean;
  cuotas?: string[] | null;
  aseguradoras: { id: string; nombre: string } | null;
};
type TarifaDB = {
  id: string;
  cobertura_monto: number;
  edad_min: number;
  edad_max: number;
  prima_base: number;
  deducible: number;
  tamano_grupo: number;
  tarifa_addons: { addon_id: string; valor_original: string; incluido?: boolean }[];
};
type CfgAddon = { on: boolean; emin: string; emax: string; sa: string };

export default function PlanEditor() {
  const { id } = useParams();
  const { perfil } = useAuth();
  const navigate = useNavigate();

  const [plan, setPlan] = useState<PlanDB | null>(null);
  const [addons, setAddons] = useState<Addon[]>([]);
  const [beneficios, setBeneficios] = useState<{ id: string; nombre: string; orden?: number; activo: boolean }[]>([]);
  const [tarifas, setTarifas] = useState<TarifaDB[]>([]);
  const [cargado, setCargado] = useState(false);

  // formularios
  const [d, setD] = useState({ nombre: "", tipo: "hcm", modalidad: "por_persona", gmin: "", gmax: "" });
  const [cuotas, setCuotas] = useState<string[]>(CUOTAS_BASE);
  const [flags, setFlags] = useState({ recomendado: false, mas_vendido: false, activo: true });
  const [cfg, setCfg] = useState<Record<string, CfgAddon>>({});
  const [ben, setBen] = useState<Record<string, string>>({});
  const [benGuardado, setBenGuardado] = useState<Record<string, string>>({});
  const [ocultos, setOcultos] = useState<Record<string, boolean>>({});
  const [colsIds, setColsIds] = useState<string[]>([]);

  const [msgDatos, setMsgDatos] = useState<Mensaje | null>(null);
  const [msgAddons, setMsgAddons] = useState<Mensaje | null>(null);
  const [msgBen, setMsgBen] = useState<Mensaje | null>(null);
  const [msgGlobal, setMsgGlobal] = useState<Mensaje | null>(null);
  const [filtroMonto, setFiltroMonto] = useState("");
  const [nueva, setNueva] = useState(false);
  const [crearBenOpen, setCrearBenOpen] = useState(false);
  const [nuevoBenNombre, setNuevoBenNombre] = useState("");

  const cargar = useCallback(async () => {
    const [p, ad, pa, bn, pb, tf] = await Promise.all([
      supabase.from("planes").select("*, aseguradoras(id,nombre)").eq("id", id!).single(),
      supabase.from("addons").select("id,nombre,orden").eq("activo", true).order("orden"),
      supabase.from("plan_addons").select("addon_id,edad_min,edad_max,suma_asegurada").eq("plan_id", id!),
      supabase.from("beneficios").select("id,nombre,orden,activo").order("orden"),
      supabase.from("plan_beneficios").select("beneficio_id,estado,oculto").eq("plan_id", id!),
      supabase
        .from("tarifas")
        .select(
          "id,cobertura_monto,edad_min,edad_max,prima_base,deducible,tamano_grupo,tarifa_addons(addon_id,valor_original,incluido)",
        )
        .eq("plan_id", id!)
        .order("cobertura_monto")
        .order("tamano_grupo")
        .order("edad_min"),
    ]);
    if (p.error) {
      setMsgGlobal({ tipo: "error", texto: p.error.message });
      return;
    }
    const pl = p.data as unknown as PlanDB;
    const listaAddons = (ad.data as unknown as Addon[]) ?? [];
    const listaTarifas = (tf.data as unknown as TarifaDB[]) ?? [];
    const pAddons = (pa.data as unknown as {
      addon_id: string;
      edad_min: number | null;
      edad_max: number | null;
      suma_asegurada: number | null;
    }[]) ?? [];

    setPlan(pl);
    setAddons(listaAddons);
    setBeneficios((bn.data as unknown as { id: string; nombre: string; orden?: number; activo: boolean }[]) ?? []);
    setTarifas(listaTarifas);
    setD({
      nombre: pl.nombre,
      tipo: pl.tipo,
      modalidad: pl.modalidad,
      gmin: pl.grupo_min === null ? "" : String(pl.grupo_min),
      gmax: pl.grupo_max === null ? "" : String(pl.grupo_max),
    });
    setCuotas(pl.cuotas && pl.cuotas.length > 0 ? pl.cuotas : CUOTAS_BASE);
    setFlags({ recomendado: pl.recomendado, mas_vendido: pl.mas_vendido, activo: pl.activo });

    const nuevoCfg: Record<string, CfgAddon> = {};
    for (const a of listaAddons) {
      const fila = pAddons.find((x) => x.addon_id === a.id);
      nuevoCfg[a.id] = {
        on: Boolean(fila),
        emin: fila?.edad_min == null ? "" : String(fila.edad_min),
        emax: fila?.edad_max == null ? "" : String(fila.edad_max),
        sa: fila?.suma_asegurada == null ? "" : String(fila.suma_asegurada),
      };
    }
    setCfg(nuevoCfg);

    const estados: Record<string, string> = {};
    const ocul: Record<string, boolean> = {};
    for (const b of (pb.data as unknown as { beneficio_id: string; estado: string; oculto: boolean }[]) ?? []) {
      estados[b.beneficio_id] = b.estado;
      ocul[b.beneficio_id] = b.oculto;
    }
    setBen(estados);
    setBenGuardado(estados);
    setOcultos(ocul);

    // Columnas de add-ons en la tabla de tarifas: solo los habilitados en el plan
    const usados = new Set<string>(pAddons.map((x) => x.addon_id));
    setColsIds(listaAddons.filter((a) => usados.has(a.id)).map((a) => a.id));
    setCargado(true);
  }, [id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (perfil?.rol !== "admin") {
    return <p className="text-zinc-400">Solo los administradores pueden editar planes.</p>;
  }
  if (!cargado || !plan) return <div>{msgGlobal ? <Aviso mensaje={msgGlobal} /> : <p className="text-zinc-400">Cargando…</p>}</div>;

  const porGrupo = d.modalidad === "por_grupo";
  const cols = addons.filter((a) => colsIds.includes(a.id));
  const montos = [...new Set(tarifas.map((t) => Number(t.cobertura_monto)))].sort((a, b) => a - b);
  const visibles = filtroMonto ? tarifas.filter((t) => String(Number(t.cobertura_monto)) === filtroMonto) : tarifas;

  const guardarDatos = async () => {
    setMsgDatos(null);
    if (!d.nombre.trim()) {
      setMsgDatos({ tipo: "error", texto: "El nombre es obligatorio." });
      return;
    }
    const gmin = numero(d.gmin);
    const gmax = numero(d.gmax);
    if (porGrupo && (gmin === null || gmax === null || Number.isNaN(gmin) || Number.isNaN(gmax))) {
      setMsgDatos({ tipo: "error", texto: "Indica el tamaño mínimo y máximo del grupo." });
      return;
    }
    if (cuotas.length === 0) {
      setMsgDatos({ tipo: "error", texto: "Elige al menos una forma de pago (cuotas)." });
      return;
    }
    const r = await supabase
      .from("planes")
      .update({
        nombre: d.nombre.trim(),
        tipo: d.tipo,
        modalidad: d.modalidad,
        grupo_min: porGrupo ? gmin : null,
        grupo_max: porGrupo ? gmax : null,
        cuotas,
        ...flags,
      })
      .eq("id", id!);
    setMsgDatos(r.error ? { tipo: "error", texto: r.error.message } : { tipo: "ok", texto: "Guardado." });
  };

  const agregarAddon = async () => {
    setMsgAddons(null);
    const nombre = window.prompt("Nombre del nuevo add-on (ej. Odontología)")?.trim();
    if (!nombre) return;
    if (addons.some((a) => a.nombre.toLowerCase() === nombre.toLowerCase())) {
      setMsgAddons({ tipo: "error", texto: `"${nombre}" ya existe en la lista.` });
      return;
    }
    // Si existe archivado con ese nombre, se reactiva (conserva sus precios)
    const previo = await supabase.from("addons").select("id,nombre,orden,activo").ilike("nombre", nombre).maybeSingle();
    if (previo.error) {
      setMsgAddons({ tipo: "error", texto: previo.error.message });
      return;
    }
    let fila = previo.data as { id: string; nombre: string; orden: number; activo: boolean } | null;
    if (fila) {
      const r = await supabase.from("addons").update({ activo: true }).eq("id", fila.id);
      if (r.error) {
        setMsgAddons({ tipo: "error", texto: r.error.message });
        return;
      }
    } else {
      const orden = Math.max(0, ...addons.map((a) => a.orden)) + 1;
      const r = await supabase.from("addons").insert({ nombre, orden }).select("id,nombre,orden,activo").single();
      if (r.error) {
        setMsgAddons({ tipo: "error", texto: r.error.message });
        return;
      }
      fila = r.data as { id: string; nombre: string; orden: number; activo: boolean };
    }
    setAddons([...addons, { id: fila.id, nombre: fila.nombre, orden: fila.orden }].sort((a, b) => a.orden - b.orden));
    setCfg({ ...cfg, [fila.id]: { on: false, emin: "", emax: "", sa: "" } });
    setMsgAddons({ tipo: "ok", texto: `"${fila.nombre}" agregado. Actívalo en este plan y guarda; sus costos se cargan en la tabla de tarifas.` });
  };

  const guardarAddons = async () => {
    setMsgAddons(null);
    const activos: Record<string, unknown>[] = [];
    const quitar: string[] = [];
    for (const a of addons) {
      const c = cfg[a.id];
      if (!c || !c.on) {
        quitar.push(a.id);
        continue;
      }
      const emin = numero(c.emin);
      const emax = numero(c.emax);
      const sa = numero(c.sa);
      if ([emin, emax, sa].some((n) => n !== null && Number.isNaN(n))) {
        setMsgAddons({ tipo: "error", texto: `Valor numérico inválido en ${a.nombre}.` });
        return;
      }
      activos.push({ plan_id: id, addon_id: a.id, edad_min: emin, edad_max: emax, suma_asegurada: sa });
    }
    if (activos.length > 0) {
      const r = await supabase.from("plan_addons").upsert(activos, { onConflict: "plan_id,addon_id" });
      if (r.error) {
        setMsgAddons({ tipo: "error", texto: r.error.message });
        return;
      }
    }
    if (quitar.length > 0) {
      const r = await supabase.from("plan_addons").delete().eq("plan_id", id!).in("addon_id", quitar);
      if (r.error) {
        setMsgAddons({ tipo: "error", texto: r.error.message });
        return;
      }
    }
    await cargar();
    setMsgAddons({ tipo: "ok", texto: "Guardado." });
  };

  // Los beneficios provienen del catálogo global (Configuración > Beneficios) y se configuran por plan en plan_beneficios.
  const delPlan = beneficios.filter((b) => b.id in ben);
  const visiblesPlan = delPlan.filter((b) => !ocultos[b.id]);
  const ocultosPlan = delPlan.filter((b) => ocultos[b.id]);
  const disponibles = beneficios.filter((b) => !(b.id in ben));
  const hayCambiosBen = delPlan.some((b) => (ben[b.id] ?? "incluido") !== (benGuardado[b.id] ?? "incluido"));

  const ciclarEstadoBeneficio = (beneficioId: string) => {
    const actual = ben[beneficioId] ?? "incluido";
    const siguiente = actual === "incluido" ? "opcional" : actual === "opcional" ? "no_ofrecido" : "incluido";
    setBen({ ...ben, [beneficioId]: siguiente });
  };

  const guardarBeneficios = async () => {
    setMsgBen(null);
    if (delPlan.length === 0) {
      setMsgBen({ tipo: "ok", texto: "Sin beneficios por guardar." });
      return;
    }
    const filas = delPlan.map((b) => ({
      plan_id: id,
      beneficio_id: b.id,
      estado: ben[b.id] ?? "incluido",
      oculto: Boolean(ocultos[b.id]),
    }));
    const r = await supabase.from("plan_beneficios").upsert(filas, { onConflict: "plan_id,beneficio_id" });
    if (r.error) {
      setMsgBen({ tipo: "error", texto: r.error.message });
    } else {
      setBenGuardado({ ...ben });
      setMsgBen({ tipo: "ok", texto: "Beneficios guardados." });
    }
  };

  const vincularBeneficioCatalogo = async (b: { id: string; nombre: string }) => {
    setMsgBen(null);
    const r = await supabase
      .from("plan_beneficios")
      .upsert({ plan_id: id, beneficio_id: b.id, estado: "incluido", oculto: false }, { onConflict: "plan_id,beneficio_id" });
    if (r.error) {
      setMsgBen({ tipo: "error", texto: r.error.message });
      return;
    }
    setBen({ ...ben, [b.id]: "incluido" });
    setBenGuardado({ ...benGuardado, [b.id]: "incluido" });
    setOcultos({ ...ocultos, [b.id]: false });
    setMsgBen({ tipo: "ok", texto: `"${b.nombre}" agregado a este plan desde el catálogo.` });
  };

  const nuevoBenNormalizado = normalizarNombreCatalogo(nuevoBenNombre);
  const coincidenciaCatalogo = nuevoBenNormalizado
    ? beneficios.find((x) => normalizarNombreCatalogo(x.nombre) === nuevoBenNormalizado)
    : undefined;

  const crearYAgregarBeneficio = async () => {
    setMsgBen(null);
    const nombreLimpio = nuevoBenNombre.trim().replace(/\s+/g, " ");
    if (!nombreLimpio) return;

    if (coincidenciaCatalogo) {
      if (coincidenciaCatalogo.id in ben) {
        if (ocultos[coincidenciaCatalogo.id]) {
          await ocultarBeneficio(coincidenciaCatalogo, false);
          setNuevoBenNombre("");
          setCrearBenOpen(false);
          return;
        }
        setMsgBen({ tipo: "error", texto: `"${coincidenciaCatalogo.nombre}" ya existe en el catálogo y está activo en este plan.` });
        return;
      }
      await vincularBeneficioCatalogo(coincidenciaCatalogo);
      setNuevoBenNombre("");
      setCrearBenOpen(false);
      return;
    }

    const orden = Math.max(0, ...beneficios.map((x) => x.orden ?? 0)) + 1;
    const nuevo = await supabase.from("beneficios").insert({ nombre: nombreLimpio, orden }).select("id,nombre,orden,activo").single();
    if (nuevo.error) {
      setMsgBen({ tipo: "error", texto: nuevo.error.message });
      return;
    }
    const b = nuevo.data as { id: string; nombre: string; orden: number; activo: boolean };
    setBeneficios([...beneficios, b]);
    const r = await supabase
      .from("plan_beneficios")
      .upsert({ plan_id: id, beneficio_id: b.id, estado: "incluido", oculto: false }, { onConflict: "plan_id,beneficio_id" });
    if (r.error) {
      setMsgBen({ tipo: "error", texto: r.error.message });
      return;
    }
    setBen({ ...ben, [b.id]: "incluido" });
    setBenGuardado({ ...benGuardado, [b.id]: "incluido" });
    setOcultos({ ...ocultos, [b.id]: false });
    setNuevoBenNombre("");
    setCrearBenOpen(false);
    setMsgBen({ tipo: "ok", texto: `"${b.nombre}" creado en el Catálogo de Beneficios y agregado a este plan.` });
  };

  const ocultarBeneficio = async (b: { id: string; nombre: string }, oculto: boolean) => {
    setMsgBen(null);
    const r = await supabase.from("plan_beneficios").update({ oculto }).eq("plan_id", id!).eq("beneficio_id", b.id);
    if (r.error) {
      setMsgBen({ tipo: "error", texto: r.error.message });
      return;
    }
    setOcultos({ ...ocultos, [b.id]: oculto });
    setMsgBen({
      tipo: "ok",
      texto: oculto
        ? `"${b.nombre}" oculto solo en este plan: no sale en su PDF ni en su enlace.`
        : `"${b.nombre}" se muestra de nuevo en este plan.`,
    });
  };

  const eliminarBeneficio = async (b: { id: string; nombre: string }) => {
    const ok = window.confirm(
      `¿Quitar "${b.nombre}" de ESTE plan? Seguirá disponible en el Catálogo de Beneficios y en los demás planes.`,
    );
    if (!ok) return;
    setMsgBen(null);
    const r = await supabase.from("plan_beneficios").delete().eq("plan_id", id!).eq("beneficio_id", b.id);
    if (r.error) {
      setMsgBen({ tipo: "error", texto: r.error.message });
      return;
    }
    const restoBen = { ...ben };
    const restoGuardado = { ...benGuardado };
    const restoOc = { ...ocultos };
    delete restoBen[b.id];
    delete restoGuardado[b.id];
    delete restoOc[b.id];
    setBen(restoBen);
    setBenGuardado(restoGuardado);
    setOcultos(restoOc);
    setMsgBen({ tipo: "ok", texto: `"${b.nombre}" quitado de este plan. Puedes reactivarlo desde el catálogo abajo.` });
  };

  const eliminarPlan = async () => {
    const ok = window.confirm(
      `Vas a eliminar el plan "${plan.nombre}" con sus ${tarifas.length} tarifas. No se puede deshacer. ¿Continuar?`,
    );
    if (!ok) return;
    const r = await supabase.from("planes").delete().eq("id", id!);
    if (r.error) setMsgGlobal({ tipo: "error", texto: r.error.message });
    else navigate(`/aseguradoras/${plan.aseguradora_id}`);
  };

  return (
    <div className="space-y-6">
      <div>
        <Link to={`/aseguradoras/${plan.aseguradora_id}`} className="text-sm text-indigo-300 hover:underline">
          ← {plan.aseguradoras?.nombre ?? "Aseguradora"}
        </Link>
        <h1 className="mt-1 text-3xl font-bold">{plan.nombre}</h1>
        <Aviso mensaje={msgGlobal} />
      </div>

      <Seccion titulo="Datos del plan">
        <div className="grid gap-3 md:grid-cols-2">
          <Campo etiqueta="Nombre *">
            <input value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} className={inputCls} />
          </Campo>
          <Campo etiqueta="Tipo de plan">
            <select value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })} className={inputCls}>
              {TIPOS.map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Modalidad de tarifa">
            <select
              value={d.modalidad}
              onChange={(e) => setD({ ...d, modalidad: e.target.value })}
              className={inputCls}
            >
              <option value="por_persona">Por persona (según edad)</option>
              <option value="por_grupo">Por grupo familiar (prima del grupo)</option>
            </select>
          </Campo>
          {porGrupo && (
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Personas mínimo">
                <input value={d.gmin} onChange={(e) => setD({ ...d, gmin: e.target.value })} className={inputCls} />
              </Campo>
              <Campo etiqueta="Personas máximo">
                <input value={d.gmax} onChange={(e) => setD({ ...d, gmax: e.target.value })} className={inputCls} />
              </Campo>
            </div>
          )}
        </div>
        <div>
          <p className="mb-2 text-sm text-zinc-400">Cuotas disponibles en este plan</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {CUOTAS.map((c) => (
              <Casilla
                key={c.clave}
                etiqueta={c.nombre}
                checked={cuotas.includes(c.clave)}
                onChange={(on) => setCuotas(on ? [...cuotas, c.clave] : cuotas.filter((x) => x !== c.clave))}
              />
            ))}
          </div>
          <p className="mt-1 text-xs text-zinc-500">
            Son las formas de pago que se muestran en la cotización y el PDF de este plan.
          </p>
        </div>
        <div className="flex flex-wrap gap-6">
          <Casilla
            etiqueta="Recomendado"
            checked={flags.recomendado}
            onChange={(v) => setFlags({ ...flags, recomendado: v })}
          />
          <Casilla
            etiqueta="Más vendido"
            checked={flags.mas_vendido}
            onChange={(v) => setFlags({ ...flags, mas_vendido: v })}
          />
          <Casilla etiqueta="Plan activo" checked={flags.activo} onChange={(v) => setFlags({ ...flags, activo: v })} />
        </div>
        <div className="flex items-center gap-3">
          <Boton onClick={guardarDatos}>Guardar datos</Boton>
          <Aviso mensaje={msgDatos} />
        </div>
      </Seccion>

      <Seccion
        titulo="Add-ons del plan"
        ayuda="Activa los add-ons que ofrece este plan. Los costos por tarifa se editan abajo."
      >
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-950 text-xs uppercase text-zinc-500">
              <tr>
                <th className="px-3 py-2">Add-on</th>
                <th className="px-3 py-2">Ofrecido</th>
              </tr>
            </thead>
            <tbody>
              {addons.map((a) => {
                const c = cfg[a.id] ?? { on: false, emin: "", emax: "", sa: "" };
                const cambiar = (parcial: Partial<CfgAddon>) => setCfg({ ...cfg, [a.id]: { ...c, ...parcial } });
                return (
                  <tr key={a.id} className="border-t border-zinc-800">
                    <td className="px-3 py-2">
                      {a.nombre}
                      {c.on && (c.emin !== "" || c.emax !== "") && (
                        <span className="ml-2 rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-zinc-400">
                          solo {c.emin || 0}–{c.emax || "+"} años
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <input type="checkbox" checked={c.on} onChange={(e) => cambiar({ on: e.target.checked })} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Boton onClick={guardarAddons}>Guardar add-ons</Boton>
          <Boton variante="secundario" onClick={agregarAddon}>
            + Agregar add-on
          </Boton>
          <Aviso mensaje={msgAddons} />
        </div>
      </Seccion>

      <Seccion
        titulo="Beneficios"
        ayuda="Sincronizados con el Catálogo de Beneficios. Haz clic en cada tarjeta para alternar su estado (✓ Incluido → Según add-on → ✗ No ofrecido)."
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            Beneficios (aparecen en tabla comparativa al final del PDF/enlace)
          </p>
          <Link to="/configuracion?s=beneficios" className="text-xs text-indigo-300 hover:underline">
            Administrar Catálogo de Beneficios →
          </Link>
        </div>

        <div className="grid gap-2.5 md:grid-cols-2">
          {visiblesPlan.map((b) => {
            const estado = ben[b.id] ?? "incluido";
            const iconCfg = getBeneficioIconConfig(b.nombre);
            const cardCls =
              estado === "incluido"
                ? "border-blue-500/45 bg-blue-500/[0.07] hover:border-blue-400/70"
                : estado === "opcional"
                  ? "border-zinc-700/80 bg-zinc-900/70 hover:border-zinc-500"
                  : "border-zinc-800 bg-zinc-950/50 opacity-65 hover:opacity-95";
            return (
              <div
                key={b.id}
                onClick={() => ciclarEstadoBeneficio(b.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    ciclarEstadoBeneficio(b.id);
                  }
                }}
                title="Clic para cambiar entre Incluido (✓), Según add-on y No ofrecido (✕)"
                className={`group flex cursor-pointer select-none items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition ${cardCls}`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${iconCfg.style}`}>
                    {iconCfg.icon}
                  </span>
                  <span className="truncate text-sm font-semibold text-zinc-100">{b.nombre}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {estado === "incluido" && <span className="text-sm font-bold text-zinc-100">✓</span>}
                  {estado === "opcional" && <span className="text-xs font-medium text-zinc-400">Según add-on</span>}
                  {estado === "no_ofrecido" && <span className="text-sm font-semibold text-zinc-500">✕</span>}
                  <div
                    className="flex items-center gap-1 opacity-70 transition group-hover:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => ocultarBeneficio(b, true)}
                      title="Ocultar solo en este plan (PDF y enlace)"
                      className="rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                    >
                      Ocultar
                    </button>
                    <button
                      type="button"
                      onClick={() => eliminarBeneficio(b)}
                      title="Quitar de este plan"
                      className="rounded px-1.5 py-0.5 text-[11px] text-red-400/80 hover:bg-red-500/15 hover:text-red-300"
                    >
                      Quitar
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {visiblesPlan.length === 0 && (
          <p className="rounded-lg border border-dashed border-zinc-800 p-4 text-center text-sm text-zinc-500">
            Este plan no tiene beneficios visibles aún. Actívalos desde el Catálogo de Beneficios abajo.
          </p>
        )}

        {disponibles.length > 0 && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-zinc-300">
                Disponibles en Catálogo de Beneficios ({disponibles.length})
              </p>
              <span className="text-[11px] text-zinc-500">Haz clic para agregarlos a este plan sin duplicar</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {disponibles.map((b) => {
                const iconCfg = getBeneficioIconConfig(b.nombre);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => vincularBeneficioCatalogo(b)}
                    className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-indigo-500/50 hover:bg-zinc-800"
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${iconCfg.style}`}>
                      {iconCfg.icon}
                    </span>
                    <span>{b.nombre}</span>
                    <span className="text-indigo-400">+</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {ocultosPlan.length > 0 && (
          <details className="rounded-lg border border-zinc-800 p-3 text-sm">
            <summary className="cursor-pointer text-zinc-400">
              Beneficios ocultos en este plan ({ocultosPlan.length})
            </summary>
            <div className="mt-2 space-y-2">
              {ocultosPlan.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">{b.nombre}</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => ocultarBeneficio(b, false)}
                      className="rounded-md border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800"
                    >
                      Mostrar
                    </button>
                    <button
                      type="button"
                      onClick={() => eliminarBeneficio(b)}
                      className="rounded-md border border-red-500/40 px-2 py-1 text-xs text-red-400 hover:bg-red-500/10"
                    >
                      Quitar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}

        {crearBenOpen && (
          <div className="space-y-2 rounded-xl border border-zinc-700 bg-zinc-900/90 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <input
                autoFocus
                value={nuevoBenNombre}
                onChange={(e) => setNuevoBenNombre(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void crearYAgregarBeneficio();
                  if (e.key === "Escape") {
                    setCrearBenOpen(false);
                    setNuevoBenNombre("");
                  }
                }}
                placeholder="Nombre del nuevo beneficio (ej. Odontología)…"
                className={`${inputCls} min-w-[240px] flex-1`}
              />
              <Boton onClick={crearYAgregarBeneficio} disabled={!nuevoBenNombre.trim()}>
                {coincidenciaCatalogo ? "Usar del catálogo" : "Crear en catálogo y agregar"}
              </Boton>
              <Boton
                variante="secundario"
                onClick={() => {
                  setCrearBenOpen(false);
                  setNuevoBenNombre("");
                }}
              >
                Cancelar
              </Boton>
            </div>
            {coincidenciaCatalogo && (
              <p className="text-xs text-amber-300">
                Ya existe en el Catálogo de Beneficios como &ldquo;{coincidenciaCatalogo.nombre}&rdquo;. Se usará el registro existente para evitar duplicados.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Boton onClick={guardarBeneficios}>Guardar beneficios</Boton>
          {!crearBenOpen && (
            <Boton variante="secundario" onClick={() => setCrearBenOpen(true)}>
              + Crear beneficio en catálogo
            </Boton>
          )}
          {hayCambiosBen && (
            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
              Cambios sin guardar
            </span>
          )}
          <Aviso mensaje={msgBen} />
        </div>
      </Seccion>

      <Seccion
        titulo={`Tarifas (${tarifas.length})`}
        ayuda="Cada fila se guarda con su propio botón. En los add-ons: un número es el costo anual, “Incluido” es incluido sin costo y vacío es no disponible."
      >
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={filtroMonto}
            onChange={(e) => setFiltroMonto(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm"
          >
            <option value="">Todas las coberturas</option>
            {montos.map((m) => (
              <option key={m} value={String(m)}>
                ${m.toLocaleString("es-VE")}
              </option>
            ))}
          </select>
          <Boton variante="secundario" onClick={() => setNueva(true)} disabled={nueva}>
            + Agregar tarifa
          </Boton>
          <span className="text-sm text-zinc-500">
            {visibles.length} de {tarifas.length} filas
          </span>
        </div>

        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-950 text-xs uppercase text-zinc-500">
              <tr>
                <th className="px-2 py-2">Cobertura</th>
                <th className="px-2 py-2">Edad desde</th>
                <th className="px-2 py-2">Edad hasta</th>
                {porGrupo && <th className="px-2 py-2">Personas</th>}
                <th className="px-2 py-2">{porGrupo ? "Prima grupo" : "Prima base"}</th>
                <th className="px-2 py-2">Deducible</th>
                {cols.map((a) => (
                  <th key={a.id} className="px-2 py-2">
                    {a.nombre}
                  </th>
                ))}
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {nueva && (
                <FilaTarifa
                  key="nueva"
                  t={null}
                  planId={id!}
                  cols={cols}
                  porGrupo={porGrupo}
                  onCambio={() => {
                    setNueva(false);
                    void cargar();
                  }}
                  onCancelar={() => setNueva(false)}
                />
              )}
              {visibles.map((t) => (
                <FilaTarifa
                  key={`${t.id}-${cols.map((c) => c.id).join(",")}`}
                  t={t}
                  planId={id!}
                  cols={cols}
                  porGrupo={porGrupo}
                  onCambio={() => void cargar()}
                />
              ))}
            </tbody>
          </table>
        </div>
      </Seccion>

      <Seccion titulo="Zona de peligro">
        <Boton variante="peligro" onClick={eliminarPlan}>
          Eliminar plan
        </Boton>
      </Seccion>
    </div>
  );
}

function FilaTarifa({
  t,
  planId,
  cols,
  porGrupo,
  onCambio,
  onCancelar,
}: {
  t: TarifaDB | null;
  planId: string;
  cols: Addon[];
  porGrupo: boolean;
  onCambio: () => void;
  onCancelar?: () => void;
}) {
  const [v, setV] = useState({
    monto: t ? String(Number(t.cobertura_monto)) : "",
    emin: t ? String(t.edad_min) : "",
    emax: t ? String(t.edad_max) : "",
    prima: t ? String(Number(t.prima_base)) : "",
    ded: t ? String(Number(t.deducible)) : "0",
    tam: t ? String(t.tamano_grupo) : porGrupo ? "3" : "0",
  });
  const [ad, setAd] = useState<Record<string, string>>(() =>
    Object.fromEntries(cols.map((c) => [c.id, formatearValorAddon(t?.tarifa_addons.find((x) => x.addon_id === c.id))])),
  );
  const [estado, setEstado] = useState<Mensaje | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const catalogo = useMontosCatalogo();

  const guardar = async () => {
    setEstado(null);
    const monto = numero(v.monto);
    const emin = numero(v.emin);
    const emax = numero(v.emax);
    const prima = numero(v.prima);
    const ded = numero(v.ded) ?? 0;
    const tam = porGrupo ? numero(v.tam) : 0;
    if (
      [monto, emin, emax, prima, ded, tam].some((n) => n === null || Number.isNaN(n)) ||
      (monto as number) <= 0 ||
      (prima as number) < 0 ||
      (emin as number) > (emax as number)
    ) {
      setEstado({ tipo: "error", texto: "Revisa los números (cobertura > 0, edades en orden, prima ≥ 0)." });
      return;
    }

    const upserts: Record<string, unknown>[] = [];
    const borrar: string[] = [];
    const fila = {
      plan_id: planId,
      cobertura_monto: monto,
      edad_min: emin,
      edad_max: emax,
      prima_base: prima,
      deducible: ded,
      tamano_grupo: tam,
    };

    setOcupado(true);
    let tarifaId = t?.id;
    if (tarifaId) {
      const r = await supabase.from("tarifas").update(fila).eq("id", tarifaId);
      if (r.error) {
        setOcupado(false);
        setEstado({ tipo: "error", texto: r.error.message });
        return;
      }
    } else {
      const r = await supabase.from("tarifas").insert(fila).select("id").single();
      if (r.error) {
        setOcupado(false);
        setEstado({ tipo: "error", texto: r.error.message });
        return;
      }
      tarifaId = (r.data as { id: string }).id;
    }

    for (const c of cols) {
      const parsed = parsearValorAddon(ad[c.id] ?? "");
      if (!parsed) {
        borrar.push(c.id);
        continue;
      }
      if (parsed === "invalido") {
        setOcupado(false);
        setEstado({ tipo: "error", texto: `Valor inválido en ${c.nombre}: usa un número, "Incluido" o déjalo vacío.` });
        return;
      }
      upserts.push({
        tarifa_id: tarifaId,
        addon_id: c.id,
        valor_original: parsed.valor_original,
        incluido: parsed.incluido,
        costo: parsed.costo,
      });
    }
    if (upserts.length > 0) {
      const r = await supabase.from("tarifa_addons").upsert(upserts, { onConflict: "tarifa_id,addon_id" });
      if (r.error) {
        setOcupado(false);
        setEstado({ tipo: "error", texto: r.error.message });
        return;
      }
    }
    if (borrar.length > 0) {
      const r = await supabase.from("tarifa_addons").delete().eq("tarifa_id", tarifaId!).in("addon_id", borrar);
      if (r.error) {
        setOcupado(false);
        setEstado({ tipo: "error", texto: r.error.message });
        return;
      }
    }
    setOcupado(false);
    setEstado({ tipo: "ok", texto: "✓" });
    if (!t) onCambio();
  };

  const eliminar = async () => {
    if (!t || !window.confirm("¿Eliminar esta tarifa?")) return;
    setOcupado(true);
    const r = await supabase.from("tarifas").delete().eq("id", t.id);
    setOcupado(false);
    if (r.error) setEstado({ tipo: "error", texto: r.error.message });
    else onCambio();
  };

  const campo = (k: keyof typeof v) => (
    <input value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={inputChico} />
  );

  return (
    <tr className="border-t border-zinc-800 align-top">
      <td className="px-2 py-1">
        <select value={v.monto} onChange={(e) => setV({ ...v, monto: e.target.value })} className={inputChico}>
          <option value="">Cobertura…</option>
          {opcionesMonto(catalogo, numero(v.monto) || null).map((m) => (
            <option key={m} value={String(m)}>
              ${m.toLocaleString("en-US")}
            </option>
          ))}
        </select>
      </td>
      <td className="px-2 py-1">{campo("emin")}</td>
      <td className="px-2 py-1">{campo("emax")}</td>
      {porGrupo && <td className="px-2 py-1">{campo("tam")}</td>}
      <td className="px-2 py-1">{campo("prima")}</td>
      <td className="px-2 py-1">{campo("ded")}</td>
      {cols.map((c) => (
        <td key={c.id} className="px-2 py-1">
          <input
            value={ad[c.id] ?? ""}
            onChange={(e) => setAd({ ...ad, [c.id]: e.target.value })}
            className={inputChico}
          />
        </td>
      ))}
      <td className="whitespace-nowrap px-2 py-1">
        <div className="flex items-center gap-2">
          <button
            onClick={guardar}
            disabled={ocupado}
            className="rounded-md bg-zinc-100 px-2 py-1 text-xs font-medium text-zinc-900 disabled:opacity-50"
          >
            Guardar
          </button>
          {t ? (
            <button
              onClick={eliminar}
              disabled={ocupado}
              className="rounded-md border border-red-500/40 px-2 py-1 text-xs text-red-300 disabled:opacity-50"
            >
              Eliminar
            </button>
          ) : (
            <button
              onClick={onCancelar}
              className="rounded-md border border-zinc-700 px-2 py-1 text-xs"
            >
              Cancelar
            </button>
          )}
          {estado && (
            <span className={`text-xs ${estado.tipo === "ok" ? "text-emerald-400" : "text-red-400"}`}>
              {estado.texto}
            </span>
          )}
        </div>
      </td>
    </tr>
  );
}
