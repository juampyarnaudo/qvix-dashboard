"use client";
import { useState, useEffect, useMemo, useCallback, useRef, Fragment } from "react";
import dynamic from "next/dynamic";
import {
  ChevronLeft, ChevronDown, Loader2, AlertCircle, X,
  Clock, Users, Network, CheckCircle2,
  RefreshCw, Maximize2, Minimize2, TrendingUp, TrendingDown,
  Bell, Bot, Wrench, UserCheck, ShieldAlert,
  WifiOff, Signal, Router, Tv, Search, Gauge, Cable, Zap, ArrowDownToLine, HelpCircle,
  Sun, CloudSun, Cloud, CloudFog, CloudDrizzle, CloudRain, CloudSnow, CloudLightning, Moon, CloudMoon,
} from "lucide-react";
import type { ComponentType, CSSProperties } from "react";
import type { ReclamoPunto } from "./ReclamosMapa";

const ReclamosMapa = dynamic(() => import("./ReclamosMapa"), { ssr: false });

const SUCURSALES: Record<number, string> = {
  1: "Chumbicha", 4: "Valle Viejo",
  5: "Tinogasta", 6: "Rodeo", 7: "La Puerta", 8: "Fiambalá",
};

// Coordenadas aproximadas de cada localidad (Catamarca), para el clima del modo TV.
const SUCURSAL_COORDS: Record<string, { lat: number; lon: number }> = {
  "Chumbicha": { lat: -28.87, lon: -66.23 },
  "Valle Viejo": { lat: -28.42, lon: -65.77 },
  "Tinogasta": { lat: -28.07, lon: -67.57 },
  "Rodeo": { lat: -28.35, lon: -65.70 },
  "La Puerta": { lat: -28.50, lon: -65.83 },
  "Fiambalá": { lat: -27.68, lon: -67.62 },
};

// Códigos WMO (Open-Meteo) → ícono representativo. isDay=false usa la variante lunar
// para que un cielo despejado de madrugada no muestre un sol.
function climaIcono(code: number | null, isDay: boolean): ComponentType<{ size?: number; className?: string }> {
  if (code === null) return Cloud;
  if (code === 0) return isDay ? Sun : Moon;
  if (code === 1 || code === 2) return isDay ? CloudSun : CloudMoon;
  if (code === 3) return Cloud;
  if (code === 45 || code === 48) return CloudFog;
  if ([51, 53, 55, 56, 57].includes(code)) return CloudDrizzle;
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return CloudRain;
  if ([71, 73, 75, 77, 85, 86].includes(code)) return CloudSnow;
  if ([95, 96, 99].includes(code)) return CloudLightning;
  return Cloud;
}

function useClima(nombreSucursal: string) {
  const [clima, setClima] = useState<{ temp: number | null; code: number | null; isDay: boolean }>(
    { temp: null, code: null, isDay: true }
  );
  useEffect(() => {
    const coords = SUCURSAL_COORDS[nombreSucursal];
    if (!coords) return;
    let cancelled = false;
    const fetchClima = () => {
      fetch(`https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lon}&current=temperature_2m,weather_code,is_day&timezone=auto`)
        .then((r) => r.json())
        .then((d) => {
          if (cancelled) return;
          setClima({
            temp: d?.current?.temperature_2m ?? null,
            code: d?.current?.weather_code ?? null,
            isDay: d?.current?.is_day !== 0,
          });
        })
        .catch(() => {});
    };
    fetchClima();
    const t = setInterval(fetchClima, 15 * 60 * 1000);
    return () => { cancelled = true; clearInterval(t); };
  }, [nombreSucursal]);
  return clima;
}

interface Row {
  id_incidencia: number;
  conexion: string;
  cod_sucursal: number;
  estado_incidencia: number;
  nap: string | null;
  fecha: string;
  dias: number;
  dias_hasta_asignacion: number | null;
  problema: string | null;
  cuadrilla: string | null;
  atencion: string | null;
  lat: number | null;
  lng: number | null;
  cliente: string | null;
}

interface ReclamoDetalle {
  id_incidencia: number;
  conexion: string;
  cod_sucursal: number;
  estado_incidencia: number;
  problema: string | null;
  problema_detalle: string | null;
  cuadrilla: string | null;
  usuario_carga: string | null;
  observaciones: string | null;
  atencion: string | null;
  obs_cierre: string | null;
  solucion: string | null;
  fecha: string;
  dias: number;
  dias_resolucion: number;
  nap: string | null;
  materiales: { material: string; cantidad: number }[];
  cliente: { nombre: string | null; documento: string | null; direccion: string; telefono: string | null };
}

function esBot(atencion: string | null) {
  return atencion?.toUpperCase() === "WHATSAPP";
}

interface SemanaData {
  cerradosEstaSemana: number;
  cerradosSemanaAnterior: number;
  promedioCierreGlobal: number | null;
  nuevosEstaSemana: number;
  nuevosSemanaAnterior: number;
  problemaFrecuente: { problema: string; cantidad: number } | null;
  cuadrillaPromedios: Record<string, number>;
}

type ListadoFiltro = "total" | "asignados" | "pendientes" | "urgentes" | "bot";

const LISTADO_LABEL: Record<ListadoFiltro, string> = {
  total: "Total activos",
  asignados: "Asignados",
  pendientes: "Pendientes",
  urgentes: "Urgentes (+7 días)",
  bot: "Vía Bot (WhatsApp)",
};

function pct(n: number, total: number) {
  return total === 0 ? 0 : Math.round((n / total) * 100);
}

function diasBadge(dias: number, small = false) {
  const sz = small ? "text-[11px] px-1.5 py-0" : "text-xs px-2 py-0.5";
  if (dias >= 7) return <span className={`${sz} rounded font-bold bg-red-500/25 text-red-400`}>{dias}d</span>;
  if (dias >= 3) return <span className={`${sz} rounded font-bold bg-amber-500/25 text-amber-400`}>{dias}d</span>;
  return <span className={`${sz} rounded font-bold bg-emerald-500/25 text-emerald-400`}>{dias}d</span>;
}

const COLORES_PROBLEMA = [
  "#f43f5e","#f97316","#eab308","#6366f1","#10b981","#06b6d4","#a855f7","#ec4899","#64748b",
];

function normalizar(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function iconoProblema(nombre: string): ComponentType<{ size?: number; className?: string; style?: CSSProperties }> {
  const n = normalizar(nombre);
  if (n.includes("sin servicio")) return WifiOff;
  if (n.includes("senal")) return Signal;
  if (n.includes("modem")) return Router;
  if (n.includes("deco") || n.includes("tv")) return Tv;
  if (n.includes("verificar")) return Search;
  if (n.includes("lenta") || n.includes("navegacion")) return Gauge;
  if (n.includes("suelo") || n.includes("cable")) return Cable;
  if (n.includes("fuente") || n.includes("ont")) return Zap;
  if (n.includes("bajada")) return ArrowDownToLine;
  return HelpCircle;
}

function HBar({ label, n, max, color = "#6366f1", selected = false, onClick }: {
  label: string; n: number; max: number; color?: string; selected?: boolean; onClick?: () => void;
}) {
  const Icon = iconoProblema(label);
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col gap-1.5 w-full text-left rounded-lg px-2 py-1.5 -mx-2 border transition-colors ${
        selected ? "border-indigo-500 bg-indigo-950/30" : "border-transparent hover:bg-slate-700/30"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm text-slate-200 truncate">
          <span className="flex items-center justify-center w-6 h-6 rounded-md flex-shrink-0" style={{ backgroundColor: `${color}26` }}>
            <Icon size={13} style={{ color }} />
          </span>
          <span className="truncate">{label}</span>
        </span>
        <span className="text-sm font-bold flex-shrink-0" style={{ color }}>{n}</span>
      </div>
      <div className="w-full h-3 bg-slate-700/60 rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct(n, max)}%`, backgroundColor: color }} />
      </div>
    </button>
  );
}

// inverse=true: subir es malo (Total, Pendientes, Urgentes)
// inverse=false: subir es bueno (Asignados)
function Delta({ prev, curr, inverse = false }: { prev: number; curr: number; inverse?: boolean }) {
  const diff = curr - prev;
  if (diff === 0) return null;
  const bad = inverse ? diff > 0 : diff < 0;
  return (
    <span className={`flex items-center gap-0.5 text-xs font-semibold ${bad ? "text-red-400" : "text-emerald-400"}`}>
      {diff > 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
      {diff > 0 ? `+${diff}` : diff}
    </span>
  );
}

// Cuenta regresiva/ascendente suave entre el valor anterior y el nuevo (ease-out, ~500ms).
function useAnimatedNumber(value: number, duration = 500) {
  const [display, setDisplay] = useState(value);
  const displayRef = useRef(value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (displayRef.current === value) return;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    const from = displayRef.current;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(from + (value - from) * eased);
      displayRef.current = next;
      setDisplay(next);
      rafRef.current = t < 1 ? requestAnimationFrame(step) : null;
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [value, duration]);

  return display;
}

// Color de acento fijo por indicador, para el resplandor y el "+N" que se funden al cambiar.
const KPI_ACCENT: Record<ListadoFiltro, string> = {
  total: "text-slate-300",
  asignados: "text-emerald-400",
  pendientes: "text-amber-400",
  urgentes: "text-red-400",
  bot: "text-sky-400",
};

function KpiTile({
  tileKey, label, value, color, labelColor, icon: Icon, iconBg, sub,
  selected, alert = false, onClick, size = "normal", prevVal, inverse = false, dimmed = false,
}: {
  tileKey: ListadoFiltro;
  label: string;
  value: number;
  color: string;
  labelColor: string;
  icon: ComponentType<{ size?: number }>;
  iconBg: string;
  sub?: string;
  selected: boolean;
  alert?: boolean;
  onClick: () => void;
  size?: "tv" | "normal";
  prevVal?: number;
  inverse?: boolean;
  dimmed?: boolean;
}) {
  const displayValue = useAnimatedNumber(value, 500);
  const prevValueRef = useRef(value);
  const firstRunRef = useRef(true);
  const [changeToken, setChangeToken] = useState(0);
  const [diff, setDiff] = useState<number | null>(null);

  useEffect(() => {
    if (firstRunRef.current) {
      firstRunRef.current = false;
      prevValueRef.current = value;
      return;
    }
    if (value === prevValueRef.current) return;
    setDiff(value - prevValueRef.current);
    prevValueRef.current = value;
    setChangeToken((t) => t + 1);
    const timer = setTimeout(() => setDiff(null), 1500);
    return () => clearTimeout(timer);
  }, [value]);

  return (
    <button
      onClick={onClick}
      className={`relative rounded-2xl p-5 text-center border shadow-lg transition-all duration-300 ${
        selected
          ? "border-indigo-500 bg-indigo-950/40 shadow-indigo-950/40"
          : alert && value > 0 ? "border-transparent bg-red-950/30 shadow-red-950/30 hover:border-red-500" : "border-transparent bg-slate-800 shadow-black/20 hover:border-slate-500 hover:shadow-xl hover:shadow-black/30"
      }`}
    >
      {changeToken > 0 && (
        <div key={changeToken} className={`pointer-events-none absolute inset-0 rounded-2xl kpi-flash-${tileKey}`} />
      )}
      <div className={`inline-flex items-center justify-center w-9 h-9 rounded-xl mb-2 ${iconBg}`}>
        <Icon size={18} />
      </div>
      <p className={`text-xs uppercase tracking-widest mb-2 ${labelColor}`}>{label}</p>
      <p className={`${size === "tv" ? "text-7xl" : "text-4xl"} font-black tabular-nums transition-opacity duration-500 ${color} ${dimmed ? "opacity-40" : "opacity-100"}`}>
        {displayValue}
      </p>
      {diff !== null && (
        <span key={`d${changeToken}`} className={`pointer-events-none absolute top-2.5 right-3 text-xs font-bold kpi-delta ${KPI_ACCENT[tileKey]}`}>
          {diff > 0 ? `+${diff}` : diff}
        </span>
      )}
      {size === "normal" ? (
        <div className="flex items-center justify-center gap-2 mt-1 min-h-[20px]">
          {sub && <p className="text-xs text-slate-500">{sub}</p>}
          {prevVal !== undefined && <Delta prev={prevVal} curr={value} inverse={inverse} />}
        </div>
      ) : (
        sub ? <p className="text-xs text-slate-600 mt-2">{sub}</p> : null
      )}
    </button>
  );
}

function CuadrillaCard({ nombre, total, problemas, totalGeneral, promedioDias, selected = false, onClick }: {
  nombre: string;
  total: number;
  problemas: { problema: string; cantidad: number }[];
  totalGeneral: number;
  promedioDias?: number | null;
  selected?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left bg-slate-900/70 border rounded-xl p-3 flex flex-col gap-2 transition-colors ${
        selected ? "border-indigo-500 bg-indigo-950/30" : "border-slate-600 hover:border-slate-500"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <p className="text-sm font-semibold text-slate-100 leading-tight truncate">{nombre}</p>
          {promedioDias != null && (
            <span className="text-[11px] text-slate-500 flex-shrink-0">{promedioDias}d prom.</span>
          )}
        </div>
        <span className="text-xl font-bold text-cyan-400 flex-shrink-0">{total}</span>
      </div>
      <div className="w-full h-3 bg-slate-700/60 rounded-full overflow-hidden">
        <div className="h-full rounded-full bg-cyan-500/80 transition-all" style={{ width: `${pct(total, totalGeneral)}%` }} />
      </div>
      <div className="flex flex-wrap gap-1">
        {problemas.map((p) => (
          <span key={p.problema} className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-700 text-[11px]">
            <span className="font-bold text-slate-200">{p.cantidad}</span>
            <span className="text-slate-400 max-w-[120px] truncate">{p.problema}</span>
          </span>
        ))}
      </div>
    </button>
  );
}

function ReclamoDetalleModal({ idIncidencia, onClose }: { idIncidencia: number; onClose: () => void }) {
  const [data, setData]       = useState<ReclamoDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    setLoading(true);
    fetch(`/api/reclamo-detalle?id_incidencia=${idIncidencia}`)
      .then((r) => r.json())
      .then((d) => { if (d.error) throw new Error(d.error); setData(d); })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [idIncidencia]);

  const Icon = data ? iconoProblema(data.problema ?? "") : HelpCircle;

  return (
    <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto scroll-subtle"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 sticky top-0 bg-slate-900">
          <h2 className="text-base font-bold text-slate-100">Reclamo #{idIncidencia}</h2>
          <button onClick={onClose} className="p-1 text-slate-500 hover:text-slate-300 transition-colors">
            <X size={18} />
          </button>
        </div>

        {loading && (
          <div className="flex items-center gap-3 text-slate-400 px-5 py-8 justify-center">
            <Loader2 size={20} className="animate-spin" /> Cargando…
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 text-red-400 text-sm bg-red-950/30 border border-red-800 rounded-lg mx-5 my-4 px-4 py-3">
            <AlertCircle size={16} /> {error}
          </div>
        )}

        {data && (
          <div className="p-5 space-y-5">
            <div className="flex items-center gap-3">
              <span className="flex items-center justify-center w-10 h-10 rounded-lg bg-indigo-500/20 flex-shrink-0">
                <Icon size={18} className="text-indigo-400" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-100 truncate">{data.problema ?? "Sin clasificar"}</p>
                <p className="text-xs text-slate-500">Conexión {data.conexion} · {SUCURSALES[data.cod_sucursal] ?? data.cod_sucursal}</p>
              </div>
              <span className={`ml-auto px-2 py-0.5 rounded-full text-xs flex-shrink-0 ${data.estado_incidencia === 1 ? "bg-amber-500/20 text-amber-400" : data.estado_incidencia === 2 ? "bg-emerald-500/20 text-emerald-400" : "bg-slate-500/20 text-slate-400"}`}>
                {data.estado_incidencia === 1 ? "Pendiente" : data.estado_incidencia === 2 ? "Asignado" : "Cerrado"}
              </span>
            </div>

            {data.problema_detalle?.trim() && (
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider mb-1">Descripción del problema</p>
                <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap bg-slate-800/60 border border-slate-700 rounded-xl px-3 py-2">{data.problema_detalle}</p>
              </div>
            )}

            <div>
              <p className="text-xs text-slate-500 uppercase tracking-wider mb-2">Datos del cliente</p>
              <div className="bg-slate-800/60 border border-slate-700 rounded-xl px-4 py-3 space-y-1.5 text-sm">
                <p className="text-slate-200 font-medium">{data.cliente.nombre || "Sin nombre registrado"}</p>
                {data.cliente.documento && <p className="text-slate-400">DNI {data.cliente.documento}</p>}
                {data.cliente.direccion.trim() && <p className="text-slate-400">{data.cliente.direccion}</p>}
                {data.cliente.telefono && <p className="text-slate-400">Tel. {data.cliente.telefono}</p>}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="bg-slate-800/60 border border-slate-700 rounded-xl px-3 py-2">
                <p className="text-[11px] text-slate-500 uppercase tracking-wider">NAP</p>
                <p className="text-slate-200 font-mono">{data.nap || "—"}</p>
              </div>
              <div className="bg-slate-800/60 border border-slate-700 rounded-xl px-3 py-2">
                <p className="text-[11px] text-slate-500 uppercase tracking-wider">Cuadrilla</p>
                <p className="text-slate-200">{data.cuadrilla ?? "Sin asignar"}</p>
              </div>
              <div className="bg-slate-800/60 border border-slate-700 rounded-xl px-3 py-2">
                <p className="text-[11px] text-slate-500 uppercase tracking-wider">Origen</p>
                <p className="text-slate-200 flex items-center gap-1.5">
                  {esBot(data.atencion) ? (<><Bot size={13} className="text-sky-400" /> Bot (WhatsApp)</>) : "Manual"}
                </p>
              </div>
              <div className="bg-slate-800/60 border border-slate-700 rounded-xl px-3 py-2">
                <p className="text-[11px] text-slate-500 uppercase tracking-wider">Fecha de carga</p>
                <p className="text-slate-200">{data.fecha} {diasBadge(data.dias)}</p>
              </div>
            </div>

            {data.usuario_carga && (
              <p className="text-xs text-slate-500">Cargado por <span className="text-slate-300">{data.usuario_carga}</span></p>
            )}

            {data.observaciones?.trim() && (
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider mb-1">Observaciones</p>
                <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">{data.observaciones}</p>
              </div>
            )}

            {(data.solucion || data.obs_cierre?.trim()) && (
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider mb-1">Solución</p>
                {data.solucion && <p className="text-sm text-emerald-300 font-medium">{data.solucion}</p>}
                {data.obs_cierre?.trim() && <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap mt-1">{data.obs_cierre}</p>}
              </div>
            )}

            {data.materiales.length > 0 && (
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider mb-2">Materiales utilizados</p>
                <div className="flex flex-wrap gap-2">
                  {data.materiales.map((m) => (
                    <span key={m.material} className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-800 border border-slate-700 rounded-lg text-xs">
                      <span className="font-bold text-slate-200">{m.cantidad}</span>
                      <span className="text-slate-400">{m.material}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function useNow() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const REFRESH_INTERVAL = 2 * 60 * 1000;

// Resolución de diseño del modo TV: el contenido se escala para ocupar toda la
// pantalla sin cortarse, sin importar el zoom del navegador o el escalado del
// sistema operativo del equipo que lo muestra.
const TV_DESIGN_WIDTH = 1920;
const TV_DESIGN_HEIGHT = 1080;

function useFitScale(designWidth: number, designHeight: number) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const update = () => {
      setScale(Math.min(window.innerWidth / designWidth, window.innerHeight / designHeight));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [designWidth, designHeight]);
  return scale;
}

// ── MODO TV ──────────────────────────────────────────────────────────────────
function TVMode({
  nombre, rows, semana, isRefreshing, onRefresh, lastUpdate,
  onBack, onClose, mostrarVolver, nuevos, onDismissNuevos,
}: {
  nombre: string;
  rows: Row[];
  semana: SemanaData | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  lastUpdate: Date | null;
  onBack: () => void;
  onClose: () => void;
  mostrarVolver: boolean;
  nuevos: string[];
  onDismissNuevos: () => void;
}) {
  const now = useNow();
  const scale = useFitScale(TV_DESIGN_WIDTH, TV_DESIGN_HEIGHT);
  const clima = useClima(nombre);
  const ClimaIcon = climaIcono(clima.code, clima.isDay);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const handler = () => setFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement === wrapperRef.current) document.exitFullscreen();
    else wrapperRef.current?.requestFullscreen();
  };
  const [listado, setListado] = useState<ListadoFiltro | null>(null);
  const [napExpanded, setNapExpanded] = useState(false);
  const [napGrupoAbierto, setNapGrupoAbierto] = useState<string | null>(null);
  const [detalleId, setDetalleId] = useState<number | null>(null);
  const [cuadrillaFiltro, setCuadrillaFiltro] = useState<string | null>(null);
  const [problemaFiltroMapa, setProblemaFiltroMapa] = useState<string | null>(null);
  const [napFiltroMapa, setNapFiltroMapa] = useState<string | null>(null);
  const total     = rows.length;
  const asignados = rows.filter((r) => r.estado_incidencia === 2).length;
  const pendientes= rows.filter((r) => r.estado_incidencia === 1).length;
  const urgentes  = rows.filter((r) => r.dias >= 7).length;
  const viaBot    = rows.filter((r) => esBot(r.atencion)).length;

  const listadoRows = useMemo(() => {
    if (listado === "asignados") return rows.filter((r) => r.estado_incidencia === 2);
    if (listado === "pendientes") return rows.filter((r) => r.estado_incidencia === 1);
    if (listado === "urgentes") return rows.filter((r) => r.dias >= 7);
    if (listado === "bot") return rows.filter((r) => esBot(r.atencion));
    if (listado === "total") return rows;
    return [];
  }, [rows, listado]);

  const porProblema = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) { const k = r.problema ?? "Sin clasificar"; map.set(k, (map.get(k) ?? 0) + 1); }
    return [...map.entries()].map(([n, c]) => ({ nombre: n, cantidad: c })).sort((a, b) => b.cantidad - a.cantidad);
  }, [rows]);
  const maxP = Math.max(...porProblema.map((p) => p.cantidad), 1);
  const coloresProblema = useMemo(() => {
    const m: Record<string, string> = {};
    porProblema.forEach((p, i) => { m[p.nombre] = COLORES_PROBLEMA[i % COLORES_PROBLEMA.length]; });
    return m;
  }, [porProblema]);

  const porCuadrilla = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    for (const r of rows) {
      if (!r.cuadrilla) continue;
      if (!map.has(r.cuadrilla)) map.set(r.cuadrilla, new Map());
      const sub = map.get(r.cuadrilla)!;
      const k = r.problema ?? "Sin clasificar";
      sub.set(k, (sub.get(k) ?? 0) + 1);
    }
    return [...map.entries()]
      .map(([n, sub]) => ({
        nombre: n,
        total: [...sub.values()].reduce((a, b) => a + b, 0),
        problemas: [...sub.entries()].map(([p, c]) => ({ problema: p, cantidad: c })).sort((a, b) => b.cantidad - a.cantidad),
      }))
      .sort((a, b) => b.total - a.total);
  }, [rows]);

  const cuadrillaRows = useMemo(
    () => (cuadrillaFiltro ? rows.filter((r) => r.cuadrilla === cuadrillaFiltro) : []),
    [rows, cuadrillaFiltro]
  );

  const porNapGrupo = useMemo(() => {
    const grupos = new Map<string, Map<string, number>>();
    for (const r of rows) {
      if (!r.nap || r.nap === "N.") continue;
      if (!r.problema?.toLowerCase().includes("sin servicio")) continue;
      const primerNivel = r.nap.split(".")[0];
      const sub = grupos.get(primerNivel) ?? new Map<string, number>();
      sub.set(r.nap, (sub.get(r.nap) ?? 0) + 1);
      grupos.set(primerNivel, sub);
    }
    return [...grupos.entries()]
      .map(([primerNivel, sub]) => ({
        primerNivel,
        total: [...sub.values()].reduce((a, b) => a + b, 0),
        naps: [...sub.entries()].map(([nap, cantidad]) => ({ nap, cantidad })).sort((a, b) => parseFloat(a.nap.split(".")[1]) - parseFloat(b.nap.split(".")[1])),
      }))
      .sort((a, b) => b.total - a.total || parseFloat(a.primerNivel.slice(1)) - parseFloat(b.primerNivel.slice(1)));
  }, [rows]);
  const totalNaps = useMemo(() => porNapGrupo.reduce((acc, g) => acc + g.naps.length, 0), [porNapGrupo]);

  // Si el NAP filtrado en el mapa ya no está presente (cambió el conjunto de datos), se limpia.
  useEffect(() => {
    if (!napFiltroMapa) return;
    const existe = porNapGrupo.some((g) => g.primerNivel === napFiltroMapa || g.naps.some((n) => n.nap === napFiltroMapa));
    if (!existe) setNapFiltroMapa(null);
  }, [porNapGrupo, napFiltroMapa]);

  const puntosMapa: ReclamoPunto[] = useMemo(
    () => rows
      .filter((r) => r.lat && r.lng)
      .map((r) => ({ id_incidencia: r.id_incidencia, conexion: r.conexion, lat: r.lat!, lng: r.lng!, problema: r.problema, cuadrilla: r.cuadrilla, dias: r.dias, nap: r.nap, cliente: r.cliente, estado_incidencia: r.estado_incidencia })),
    [rows]
  );

  const hora  = now.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  const fecha = now.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div ref={wrapperRef} className="fixed inset-0 z-50 bg-slate-900 flex items-center justify-center overflow-hidden">
      <div
        style={{ width: TV_DESIGN_WIDTH, height: TV_DESIGN_HEIGHT, transform: `scale(${scale})`, transformOrigin: "center center" }}
        className="text-white flex flex-col overflow-hidden flex-shrink-0"
      >
      <div className="flex items-center justify-between px-8 py-4 border-b border-slate-800 flex-shrink-0 gap-4">
        <div className="flex items-center gap-4 min-w-0">
          {mostrarVolver && (
            <button onClick={onBack} className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-500 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex-shrink-0">
              <ChevronLeft size={14} /> Volver al resumen
            </button>
          )}
          <img src="/ultranet.png" alt="Ultranet Analytics" style={{ width: 150 }} className="opacity-90 object-contain flex-shrink-0" />
        </div>
        <div className="flex-1 flex items-baseline justify-center gap-3 min-w-0">
          <span className="text-3xl font-black text-slate-100 tracking-tight">Dashboard de Reclamos - Sucursal</span>
          <h1 className="text-3xl font-black text-slate-100 tracking-tight">{nombre}</h1>
        </div>
        <div className="flex items-center gap-4 flex-shrink-0">
          {clima.temp !== null && (
            <>
              <div className="flex items-center gap-2">
                <ClimaIcon size={26} className="text-sky-300" />
                <div className="text-right leading-tight">
                  <p className="text-[11px] text-slate-500">Clima</p>
                  <p className="text-xl font-mono font-medium text-slate-300 tabular-nums">{Math.round(clima.temp)}°</p>
                </div>
              </div>
              <div className="w-px h-7 bg-slate-700" />
            </>
          )}
          <div className="text-right leading-tight">
            <p className="text-[11px] text-slate-500 capitalize">{fecha}</p>
            <p className={`text-xl font-mono font-medium text-slate-300 tabular-nums transition-opacity duration-500 ${isRefreshing ? "opacity-40" : "opacity-100"}`}>
              {hora}
            </p>
          </div>
          <button onClick={onRefresh} disabled={isRefreshing} className="p-2 text-slate-600 hover:text-slate-400 transition-colors disabled:opacity-30">
            <RefreshCw size={16} className={isRefreshing ? "animate-spin" : ""} />
          </button>
          <button onClick={toggleFullscreen} className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 text-xs rounded-lg transition-colors">
            {fullscreen ? <><Minimize2 size={13} /> Salir de pantalla completa</> : <><Maximize2 size={13} /> Pantalla completa</>}
          </button>
          <button onClick={onClose} className="p-1.5 text-slate-600 hover:text-slate-400 transition-colors">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="flex-1 px-8 py-6 flex flex-col gap-5 overflow-hidden">
        {nuevos.length > 0 && (
          <div className="flex items-center gap-3 flex-wrap bg-amber-950/50 border border-amber-700 rounded-xl px-4 py-3 text-sm flex-shrink-0">
            <Bell size={16} className="text-amber-400 flex-shrink-0" />
            <span className="text-amber-300 font-medium">{nuevos.length} reclamo{nuevos.length > 1 ? "s" : ""} nuevo{nuevos.length > 1 ? "s" : ""}:</span>
            <span className="text-slate-400 font-mono break-all">{nuevos.join(", ")}</span>
            <button onClick={onDismissNuevos} className="ml-auto text-amber-600 hover:text-amber-400">
              <X size={14} />
            </button>
          </div>
        )}
        {total === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4">
            <CheckCircle2 size={72} className="text-emerald-500 opacity-40" />
            <p className="text-3xl font-semibold text-slate-300">Todo al día</p>
            <p className="text-slate-500 text-lg">No hay incidencias activas</p>
          </div>
        ) : (
          <div className="flex-1 flex flex-col gap-5 min-h-0">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 flex-shrink-0">
              {[
                { tileKey: "total" as const, label: "Total activos", value: total, color: "text-slate-100",   labelColor: "text-slate-500", icon: Wrench, iconBg: "bg-slate-700/40 text-slate-300" },
                { tileKey: "asignados" as const, label: "Asignados", value: asignados, color: "text-emerald-400", labelColor: "text-emerald-600", sub: `${pct(asignados, total)}%`, icon: UserCheck, iconBg: "bg-emerald-500/10 text-emerald-400" },
                { tileKey: "pendientes" as const, label: "Pendientes", value: pendientes, color: pendientes > 0 ? "text-amber-400" : "text-slate-500", labelColor: "text-amber-600", icon: Clock, iconBg: pendientes > 0 ? "bg-amber-500/10 text-amber-400" : "bg-slate-700/40 text-slate-400" },
                { tileKey: "urgentes" as const, label: "Urgentes +7d", value: urgentes, color: urgentes > 0 ? "text-red-400" : "text-slate-500", labelColor: urgentes > 0 ? "text-red-500" : "text-slate-500", alert: urgentes > 0, icon: ShieldAlert, iconBg: urgentes > 0 ? "bg-red-500/10 text-red-400" : "bg-emerald-500/10 text-emerald-400" },
                { tileKey: "bot" as const, label: "Vía Bot", value: viaBot, color: "text-sky-400", labelColor: "text-sky-600", sub: `${pct(viaBot, total)}%`, icon: Bot, iconBg: "bg-sky-500/10 text-sky-400" },
              ].map((k) => (
                <KpiTile key={k.tileKey} {...k} size="tv" dimmed={isRefreshing}
                  selected={listado === k.tileKey}
                  onClick={() => setListado(listado === k.tileKey ? null : k.tileKey)} />
              ))}
            </div>

            {listado && (
              <div className="bg-slate-800 border border-indigo-700/50 rounded-2xl p-5 flex-shrink-0">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-200">
                    {LISTADO_LABEL[listado]} <span className="text-slate-500 font-normal">({listadoRows.length})</span>
                  </h3>
                  <button onClick={() => setListado(null)} className="text-slate-500 hover:text-slate-300 transition-colors">
                    <X size={16} />
                  </button>
                </div>
                <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-slate-400 uppercase tracking-wider border-b border-slate-700">
                        <th className="text-left py-2 px-3">Conexión</th>
                        <th className="text-left py-2 px-3">NAP</th>
                        <th className="text-left py-2 px-3">Problema</th>
                        <th className="text-left py-2 px-3">Cuadrilla</th>
                        <th className="text-left py-2 px-3">Estado</th>
                        <th className="text-left py-2 px-3">Origen</th>
                        <th className="text-left py-2 px-3">Fecha</th>
                        <th className="text-right py-2 px-3">Días</th>
                      </tr>
                    </thead>
                    <tbody>
                      {listadoRows.slice(0, 200).map((r, i) => (
                        <tr key={i} onClick={() => setDetalleId(r.id_incidencia)} className="border-b border-slate-800 hover:bg-slate-700/30 transition-colors cursor-pointer">
                          <td className="py-2 px-3 font-mono text-slate-200">{r.conexion}</td>
                          <td className="py-2 px-3 font-mono text-slate-300">{r.nap || "—"}</td>
                          <td className="py-2 px-3 text-slate-300 max-w-[160px] truncate">{r.problema ?? "—"}</td>
                          <td className="py-2 px-3 text-slate-400">{r.cuadrilla ?? "—"}</td>
                          <td className="py-2 px-3">
                            <span className={`px-2 py-0.5 rounded-full ${r.estado_incidencia === 1 ? "bg-amber-500/20 text-amber-400" : "bg-emerald-500/20 text-emerald-400"}`}>
                              {r.estado_incidencia === 1 ? "Pendiente" : "Asignado"}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            {esBot(r.atencion) ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-400">
                                <Bot size={11} /> Bot
                              </span>
                            ) : (
                              <span className="text-slate-600">Manual</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-400">{r.fecha}</td>
                          <td className="py-2 px-3 text-right">{diasBadge(r.dias)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {listadoRows.length === 0 && <p className="text-slate-500 text-sm text-center py-6">Sin reclamos en esta categoría</p>}
                  {listadoRows.length > 200 && (
                    <p className="text-xs text-slate-500 mt-3 text-center">Mostrando 200 de {listadoRows.length}</p>
                  )}
                </div>
              </div>
            )}

            {!listado && (
            <div className="grid grid-cols-[0.8fr_0.8fr_1.4fr] gap-4 flex-1 min-h-0">
              <div className="bg-slate-800 rounded-2xl shadow-lg shadow-black/20 p-5 overflow-y-auto scroll-subtle">
                <h3 className="text-base font-semibold text-slate-200 mb-4 flex items-center gap-2">
                  <AlertCircle size={16} className="text-rose-400" /> Tipos de reclamo
                </h3>
                <div className="space-y-4">
                  {porProblema.map((p, i) => (
                    <HBar key={p.nombre} label={p.nombre} n={p.cantidad} max={maxP} color={COLORES_PROBLEMA[i % COLORES_PROBLEMA.length]}
                      selected={problemaFiltroMapa === p.nombre}
                      onClick={() => setProblemaFiltroMapa(problemaFiltroMapa === p.nombre ? null : p.nombre)} />
                  ))}
                </div>
              </div>
              <div className="bg-slate-800 rounded-2xl shadow-lg shadow-black/20 p-5 overflow-y-auto scroll-subtle">
                <h3 className="text-base font-semibold text-slate-200 mb-3 flex items-center gap-2">
                  <Users size={16} className="text-cyan-400" /> Reclamos por cuadrilla
                  <span className="text-xs font-normal text-slate-500 ml-1">{porCuadrilla.length} activas</span>
                </h3>
                {porCuadrilla.length === 0 ? (
                  <p className="text-slate-500 text-sm">Sin cuadrillas asignadas</p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {porCuadrilla.map((c) => (
                      <div key={c.nombre}>
                        <CuadrillaCard nombre={c.nombre} total={c.total}
                          problemas={c.problemas} totalGeneral={total}
                          promedioDias={semana?.cuadrillaPromedios?.[c.nombre] ?? null}
                          selected={cuadrillaFiltro === c.nombre}
                          onClick={() => setCuadrillaFiltro(cuadrillaFiltro === c.nombre ? null : c.nombre)} />
                        {cuadrillaFiltro === c.nombre && (
                          <div className="mt-2 bg-slate-900/70 border border-indigo-700/40 rounded-xl p-2">
                            {cuadrillaRows.length === 0 ? (
                              <p className="text-slate-500 text-xs text-center py-2">Sin reclamos</p>
                            ) : (
                              <>
                                <div className="grid grid-cols-[56px_1fr_48px_36px] gap-3 px-2 pb-1 text-[10px] text-slate-500 uppercase tracking-wider">
                                  <span>Conexión</span>
                                  <span>Problema</span>
                                  <span>NAP</span>
                                  <span className="text-right">Días</span>
                                </div>
                                <div className="space-y-1 max-h-48 overflow-y-auto scroll-subtle">
                                  {cuadrillaRows.map((r) => (
                                    <button key={r.id_incidencia} onClick={() => setDetalleId(r.id_incidencia)}
                                      className="w-full grid grid-cols-[56px_1fr_48px_36px] items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-slate-800 transition-colors text-left">
                                      <span className="font-mono text-xs text-slate-200">{r.conexion}</span>
                                      <span className="text-xs text-slate-300 truncate">{r.problema ?? "—"}</span>
                                      <span className="font-mono text-[11px] text-slate-500 truncate">{r.nap || "—"}</span>
                                      <span className="flex justify-end">{diasBadge(r.dias, true)}</span>
                                    </button>
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-col">
                <div className="flex-1 rounded-xl overflow-hidden">
                  <ReclamosMapa puntos={puntosMapa} coloresProblema={coloresProblema}
                    filtro={problemaFiltroMapa} onFiltroChange={setProblemaFiltroMapa}
                    filtroCuadrilla={cuadrillaFiltro} onFiltroCuadrillaChange={setCuadrillaFiltro}
                    filtroNap={napFiltroMapa} />
                </div>
              </div>
            </div>
            )}

            {/* NAPs con reclamos sin servicio */}
            <div className="bg-slate-800 rounded-2xl shadow-lg shadow-black/20 p-5 flex-shrink-0">
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-semibold text-slate-300 flex items-center gap-2">
                  <Network size={14} className="text-indigo-400" />
                  NAPs con reclamos sin servicio
                </p>
                <span className="text-2xl font-black text-red-400">{totalNaps}</span>
              </div>
              {porNapGrupo.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {(napExpanded ? porNapGrupo : porNapGrupo.slice(0, 18)).map((g) => {
                    const abierto = napGrupoAbierto === g.primerNivel;
                    const filtroActivo = napFiltroMapa === g.primerNivel;
                    return (
                      <Fragment key={g.primerNivel}>
                        <button type="button"
                          onClick={() => {
                            if (g.naps.length > 1) setNapGrupoAbierto(abierto ? null : g.primerNivel);
                            setNapFiltroMapa((f) => (f === g.primerNivel ? null : g.primerNivel));
                            setListado(null);
                          }}
                          className={`flex items-center justify-between gap-3 min-w-[110px] px-3 py-2 rounded-xl text-sm border transition-colors hover:border-slate-500 ${g.total >= 2 ? "bg-red-950/40 border-red-700/60" : "bg-slate-900/60 border-slate-700"} ${abierto || filtroActivo ? "ring-1 ring-indigo-500/60" : ""}`}>
                          <span className={`font-mono ${g.total >= 2 ? "text-red-300" : "text-slate-300"}`}>{g.primerNivel}</span>
                          <span className="flex items-center gap-1.5">
                            <span className="font-bold text-red-400">{g.total}</span>
                            {g.naps.length > 1 && (
                              <ChevronDown size={13} className={`text-slate-500 transition-transform ${abierto ? "rotate-180" : ""}`} />
                            )}
                          </span>
                        </button>
                        {abierto && g.naps.length > 1 && (
                          <div className="basis-full flex flex-wrap gap-1.5 pl-3 -mt-0.5 mb-1">
                            {g.naps.map((n) => (
                              <button key={n.nap} type="button"
                                onClick={() => {
                                  setNapFiltroMapa((f) => (f === n.nap ? null : n.nap));
                                  setListado(null);
                                }}
                                className={`flex items-center gap-2 px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                                  napFiltroMapa === n.nap ? "bg-indigo-950/40 border-indigo-500/60" : "bg-slate-900/60 border-slate-700 hover:border-slate-500"
                                }`}>
                                <span className="font-mono text-slate-400">{n.nap}</span>
                                <span className="font-bold text-red-400">{n.cantidad}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </Fragment>
                    );
                  })}
                  {porNapGrupo.length > 18 && (
                    <button onClick={() => setNapExpanded((v) => !v)}
                      className="flex items-center px-3 py-2 bg-slate-900/40 border border-slate-800 hover:border-slate-600 rounded-xl text-sm text-slate-500 hover:text-slate-300 transition-colors">
                      {napExpanded ? "Ver menos" : `+${porNapGrupo.length - 18} NAPs`}
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-slate-600 text-sm">Ningún NAP con reclamos de Sin Servicio</p>
              )}
            </div>
          </div>
        )}
      </div>
      </div>
      {detalleId !== null && <ReclamoDetalleModal idIncidencia={detalleId} onClose={() => setDetalleId(null)} />}
    </div>
  );
}

// ── VISTA NORMAL ─────────────────────────────────────────────────────────────
export default function ReclamosSucursalDashboard({
  codSucursal,
  onBack,
  onClose,
  mostrarVolver = true,
}: {
  codSucursal: number;
  onBack: () => void;
  onClose: () => void;
  mostrarVolver?: boolean;
}) {
  const [rows, setRows]           = useState<Row[]>([]);
  const [loading, setLoading]     = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError]         = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [semana, setSemana]       = useState<SemanaData | null>(null);
  const [semanaLoading, setSemanaLoading] = useState(true);
  const [nuevos, setNuevos]       = useState<string[]>([]);
  const prevIdsRef                = useRef<Set<string>>(new Set());

  const nombre = SUCURSALES[codSucursal] ?? `Sucursal ${codSucursal}`;

  const fetchData = useCallback((isFirst = false) => {
    if (!isFirst) setIsRefreshing(true);

    const mainFetch = fetch(`/api/incidencias-activas?sucursal=${codSucursal}`)
      .then((r) => r.json())
      .then((data: Row[]) => {
        if ((data as unknown as { error: string }).error) throw new Error((data as unknown as { error: string }).error);

        // Detectar reclamos nuevos
        const newIds = new Set(data.map((r) => r.conexion));
        if (prevIdsRef.current.size > 0) {
          const appeared = data.filter((r) => !prevIdsRef.current.has(r.conexion)).map((r) => r.conexion);
          if (appeared.length > 0) {
            setNuevos(appeared);
            setTimeout(() => setNuevos([]), 8000);
          }
        }
        prevIdsRef.current = newIds;

        setRows(data);
        setLastUpdate(new Date());
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => { setLoading(false); setIsRefreshing(false); });

    const semanaFetch = fetch(`/api/incidencias-semana?sucursal=${codSucursal}`)
      .then((r) => r.json())
      .then((data: SemanaData) => { if (!(data as unknown as { error: string }).error) setSemana(data); })
      .finally(() => setSemanaLoading(false));

    return Promise.all([mainFetch, semanaFetch]);
  }, [codSucursal]);

  useEffect(() => { fetchData(true); }, [fetchData]);

  useEffect(() => {
    const t = setInterval(() => fetchData(false), REFRESH_INTERVAL);
    return () => clearInterval(t);
  }, [fetchData]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-400">
          <Loader2 size={24} className="animate-spin" />
          <span className="text-lg">Cargando {nombre}…</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-slate-900 text-white">
        <div className="max-w-screen-xl mx-auto px-4 sm:px-6 py-8">
          {mostrarVolver ? (
            <button onClick={onBack} className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-500 px-4 py-2 rounded-lg text-sm font-semibold transition-colors mb-4">
              <ChevronLeft size={16} /> Volver al resumen
            </button>
          ) : (
            <button onClick={onClose} className="flex items-center gap-1.5 text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-500 px-4 py-2 rounded-lg text-sm transition-colors mb-4">
              <X size={16} /> Cerrar
            </button>
          )}
          <div className="flex items-center gap-2 text-red-400 text-sm bg-red-950/30 border border-red-800 rounded-lg px-4 py-3">
            <AlertCircle size={16} /> {error}
          </div>
        </div>
      </div>
    );
  }

  return (
    <TVMode
      nombre={nombre}
      rows={rows}
      semana={semana}
      isRefreshing={isRefreshing}
      onRefresh={() => fetchData(false)}
      lastUpdate={lastUpdate}
      onBack={onBack}
      onClose={onClose}
      mostrarVolver={mostrarVolver}
      nuevos={nuevos}
      onDismissNuevos={() => setNuevos([])}
    />
  );
}
