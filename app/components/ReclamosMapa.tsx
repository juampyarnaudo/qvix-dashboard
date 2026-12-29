"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, CircleMarker, useMap } from "react-leaflet";
import { Clock, Maximize2, Minimize2, Network, UserCheck, Users, X } from "lucide-react";
import "leaflet/dist/leaflet.css";

export interface ReclamoPunto {
  id_incidencia: number;
  conexion: string;
  lat: number;
  lng: number;
  problema: string | null;
  cuadrilla: string | null;
  dias: number;
  nap: string | null;
  cliente: string | null;
  estado_incidencia: number;
}

// CARTO empezó a pedir API key en sus tiles oscuros, y el canvas oscuro de Esri (y su capa
// de referencia) no tienen buena cobertura fuera del radio urbano: devuelven mosaicos de
// relleno con una cuadrícula y flechas visibles. OpenStreetMap tiene cobertura global
// uniforme (misma calidad en zonas rurales), así que se oscurece con un filtro CSS.
const DARK_TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const DARK_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const CENTRO_DEFAULT: [number, number] = [-28.47, -65.78];
const SIN_CLASIFICAR_COLOR = "#94a3b8";
const PULSE_DELAYS = ["mapa-punto-pulse-d0", "mapa-punto-pulse-d1", "mapa-punto-pulse-d2", "mapa-punto-pulse-d3"];

function normalizar(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Solo estos dos tipos de reclamo llevan el halo pulsante en el mapa.
function tieneHalo(problema: string | null) {
  if (!problema) return false;
  const n = normalizar(problema);
  return n.includes("sin servicio") || n.includes("problemas de senal");
}

// Minutos sin interacción (pan/zoom/click) tras los cuales el mapa vuelve solo a la vista inicial.
const IDLE_RESET_MS = 2 * 60 * 1000;

// Encuadra una vez, la primera vez que llegan puntos (no en cada actualización de datos,
// porque eso le resetearía el zoom/paneo al usuario mientras mira un punto en particular),
// y guarda ese encuadre como "home". Si pasa IDLE_RESET_MS sin que el usuario toque el mapa,
// vuelve solo a esa vista inicial.
function FitBounds({ puntos }: { puntos: ReclamoPunto[] }) {
  const map = useMap();
  const ajustadoRef = useRef(false);
  const homeBoundsRef = useRef<[[number, number], [number, number]] | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (ajustadoRef.current || puntos.length === 0) return;
    ajustadoRef.current = true;
    const lats = puntos.map((p) => p.lat);
    const lngs = puntos.map((p) => p.lng);
    const bounds: [[number, number], [number, number]] = [
      [Math.min(...lats), Math.min(...lngs)],
      [Math.max(...lats), Math.max(...lngs)],
    ];
    homeBoundsRef.current = bounds;
    map.fitBounds(bounds, { padding: [30, 30] });
  }, [puntos, map]);

  useEffect(() => {
    const resetTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        if (homeBoundsRef.current) map.fitBounds(homeBoundsRef.current, { padding: [30, 30] });
      }, IDLE_RESET_MS);
    };
    const el = map.getContainer();
    const eventos: (keyof HTMLElementEventMap)[] = ["mousedown", "wheel", "touchstart"];
    eventos.forEach((e) => el.addEventListener(e, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      eventos.forEach((e) => el.removeEventListener(e, resetTimer));
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [map]);

  return null;
}

// Al entrar/salir de pantalla completa el contenedor cambia de tamaño, pero Leaflet no
// lo detecta solo: hay que forzarlo a recalcular con invalidateSize().
function InvalidateOnFullscreenChange() {
  const map = useMap();
  useEffect(() => {
    const handler = () => {
      // El contenedor puede quedar momentáneamente sin tamaño mientras el navegador
      // hace la transición a/desde pantalla completa; invalidateSize() en ese instante
      // rompe el estado interno de Leaflet (y con eso, el redibujado de los puntos).
      setTimeout(() => {
        const el = map.getContainer();
        if (!el.isConnected || el.offsetWidth === 0 || el.offsetHeight === 0) return;
        try {
          map.invalidateSize();
        } catch {
          // ignorar: puede fallar si la transición todavía no terminó
        }
      }, 150);
    };
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, [map]);
  return null;
}

function colorDias(dias: number) {
  if (dias >= 7) return "#f87171";
  if (dias >= 3) return "#fb923c";
  return "#34d399";
}

// Recuadro de info anclado al punto seleccionado: se reposiciona al paso/zoom del mapa
// usando la conversión lat/lng -> píxeles de Leaflet, así queda siempre pegado al punto.
// Se divide en un div de posicionamiento puro (afuera) y uno de contenido animado (adentro,
// con key=id_incidencia) para que el "pop" solo se reproduzca al cambiar de punto, no en
// cada reposicionamiento por paneo/zoom del mismo punto.
function InfoPopup({ punto, color, onClose }: { punto: ReclamoPunto; color: string; onClose: () => void }) {
  const map = useMap();
  const [pos, setPos] = useState(() => map.latLngToContainerPoint([punto.lat, punto.lng]));

  useEffect(() => {
    const actualizar = () => setPos(map.latLngToContainerPoint([punto.lat, punto.lng]));
    actualizar();
    map.on("move zoom resize", actualizar);
    return () => {
      map.off("move zoom resize", actualizar);
    };
  }, [map, punto]);

  return (
    <div
      style={{ position: "absolute", left: pos.x, top: pos.y, transform: "translate(-50%, calc(-100% - 12px))" }}
      className="z-[1000]"
    >
      <div
        key={punto.id_incidencia}
        className="relative mapa-popup-in w-[240px] bg-slate-900/95 backdrop-blur border border-slate-700 rounded-2xl shadow-2xl px-3.5 pt-3 pb-3"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-2.5 right-2.5 text-slate-500 hover:text-slate-300"
        >
          <X size={14} />
        </button>

        <span
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide"
          style={{ backgroundColor: `${color}22`, color, border: `1px solid ${color}55` }}
        >
          <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
          {punto.problema ?? "Sin clasificar"}
        </span>

        <p className="text-base font-bold text-slate-100 leading-tight mt-2 pr-4">Conexión #{punto.conexion}</p>
        <p className="text-xs text-slate-500 mt-0.5 truncate">{punto.cliente ?? "Sin nombre registrado"}</p>

        <div className="h-px bg-slate-700/60 my-2.5" />

        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <Clock size={12} />
          Antigüedad del reclamo
        </div>
        <p className="text-xl font-bold mt-0.5" style={{ color: colorDias(punto.dias) }}>
          {punto.dias} día{punto.dias === 1 ? "" : "s"}
        </p>

        <div className="h-px bg-slate-700/60 my-2.5" />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <p className="flex items-center gap-1 text-[10px] text-slate-500">
              <Users size={11} /> Cuadrilla
            </p>
            <p className="text-sm font-semibold text-slate-200 mt-0.5 truncate">{punto.cuadrilla ?? "—"}</p>
          </div>
          <div>
            <p className="flex items-center gap-1 text-[10px] text-slate-500">
              <Network size={11} /> NAP
            </p>
            <p className="text-sm font-semibold text-slate-200 mt-0.5 truncate">{punto.nap ?? "—"}</p>
          </div>
        </div>

        <div className="absolute left-1/2 -translate-x-1/2 top-full w-px h-2.5" style={{ backgroundColor: color }} />
        <div
          className="absolute left-1/2 -translate-x-1/2 w-2 h-2 rounded-full"
          style={{ top: "calc(100% + 10px)", backgroundColor: color }}
        />
      </div>
    </div>
  );
}

export default function ReclamosMapa({
  puntos,
  coloresProblema,
  filtro: filtroControlado,
  onFiltroChange,
  filtroCuadrilla: filtroCuadrillaControlado,
  onFiltroCuadrillaChange,
  filtroNap,
}: {
  puntos: ReclamoPunto[];
  // Mismo color que la tarjeta "Tipos de reclamo" del dashboard: { [problema]: colorHex }.
  coloresProblema: Record<string, string>;
  // Filtro por tipo de problema controlado desde afuera (ej: al tocar "Tipos de reclamo" en el dashboard).
  // Si no se pasa, el mapa maneja su propio filtro interno (click en la leyenda).
  filtro?: string | null;
  onFiltroChange?: (filtro: string | null) => void;
  // Idem, filtro por cuadrilla controlado desde afuera (ej: al tocar "Reclamos por cuadrilla").
  filtroCuadrilla?: string | null;
  onFiltroCuadrillaChange?: (filtro: string | null) => void;
  // Filtro por NAP controlado desde afuera (ej: al tocar un NAP en "NAPs con reclamos sin servicio").
  // Puede ser el primer nivel ("N148", matchea todos sus hijos) o un NAP exacto ("N148.4").
  filtroNap?: string | null;
}) {
  const centro: [number, number] = puntos.length > 0 ? [puntos[0].lat, puntos[0].lng] : CENTRO_DEFAULT;

  const [filtroInterno, setFiltroInterno] = useState<string | null>(null);
  const filtro = filtroControlado !== undefined ? filtroControlado : filtroInterno;
  const setFiltro = (updater: string | null | ((f: string | null) => string | null)) => {
    const next = typeof updater === "function" ? updater(filtro) : updater;
    if (onFiltroChange) onFiltroChange(next);
    else setFiltroInterno(next);
  };
  const [filtroCuadrillaInterno, setFiltroCuadrillaInterno] = useState<string | null>(null);
  const filtroCuadrilla = filtroCuadrillaControlado !== undefined ? filtroCuadrillaControlado : filtroCuadrillaInterno;
  const setFiltroCuadrilla = (updater: string | null | ((f: string | null) => string | null)) => {
    const next = typeof updater === "function" ? updater(filtroCuadrilla) : updater;
    if (onFiltroCuadrillaChange) onFiltroCuadrillaChange(next);
    else setFiltroCuadrillaInterno(next);
  };
  // Filtro por estado (1 = pendiente, 2 = asignado), solo interno al mapa.
  const [filtroEstado, setFiltroEstado] = useState<number | null>(null);

  const colorDe = (problema: string | null) => coloresProblema[problema ?? "Sin clasificar"] ?? SIN_CLASIFICAR_COLOR;

  const leyenda = useMemo(() => {
    const presentes = new Map<string, string>();
    for (const p of puntos) {
      const nombre = p.problema ?? "Sin clasificar";
      if (!presentes.has(nombre)) presentes.set(nombre, colorDe(p.problema));
    }
    return [...presentes.entries()];
  }, [puntos, coloresProblema]);

  const cuadrillas = useMemo(
    () => [...new Set(puntos.map((p) => p.cuadrilla).filter((c): c is string => !!c))].sort(),
    [puntos]
  );

  // Si la referencia o la cuadrilla activa desaparece (cambió el conjunto de puntos), se limpia el filtro.
  useEffect(() => {
    if (filtro && !leyenda.some(([nombre]) => nombre === filtro)) setFiltro(null);
  }, [leyenda, filtro]);
  useEffect(() => {
    if (filtroCuadrilla && !cuadrillas.includes(filtroCuadrilla)) setFiltroCuadrilla(null);
  }, [cuadrillas, filtroCuadrilla]);

  const puntosVisibles = puntos.filter(
    (p) =>
      (!filtro || (p.problema ?? "Sin clasificar") === filtro) &&
      (!filtroCuadrilla || p.cuadrilla === filtroCuadrilla) &&
      (!filtroNap || p.nap === filtroNap || (p.nap?.startsWith(`${filtroNap}.`) ?? false)) &&
      (!filtroEstado || p.estado_incidencia === filtroEstado)
  );

  const [seleccionado, setSeleccionado] = useState<ReclamoPunto | null>(null);

  // Si el punto seleccionado ya no está en el conjunto actual, se cierra el recuadro.
  useEffect(() => {
    if (seleccionado && !puntos.some((p) => p.id_incidencia === seleccionado.id_incidencia)) {
      setSeleccionado(null);
    }
  }, [puntos, seleccionado]);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const handler = () => setFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, []);

  const toggleFullscreen = () => {
    // Ojo: comparar contra este wrapper puntual, no contra "hay algo en pantalla completa"
    // (el dashboard que lo contiene también puede estar en pantalla completa a la vez).
    if (document.fullscreenElement === wrapperRef.current) document.exitFullscreen();
    else wrapperRef.current?.requestFullscreen();
  };

  return (
    <div ref={wrapperRef} style={{ position: "relative", height: "100%", width: "100%", background: "#0f172a" }}>
      <MapContainer center={centro} zoom={13} zoomControl={false} style={{ height: "100%", width: "100%" }} className="z-0">
        <TileLayer url={DARK_TILE_URL} attribution={DARK_ATTRIBUTION} className="mapa-tiles-oscuro" maxZoom={19} />
        <FitBounds puntos={puntos} />
        <InvalidateOnFullscreenChange />
        {puntosVisibles.map((p) => {
          const color = colorDe(p.problema);
          return (
            <Fragment key={p.id_incidencia}>
              {tieneHalo(p.problema) && (
                <CircleMarker
                  center={[p.lat, p.lng]}
                  radius={7}
                  className={`mapa-punto-ring ${PULSE_DELAYS[p.id_incidencia % PULSE_DELAYS.length]}`}
                  color={color}
                  fillOpacity={0}
                  opacity={0.9}
                  weight={2}
                  interactive={false}
                />
              )}
              <CircleMarker
                center={[p.lat, p.lng]}
                radius={7}
                fillColor={color}
                fillOpacity={0.9}
                color="#0f172a"
                weight={0.75}
                eventHandlers={{ click: () => setSeleccionado(p) }}
              />
            </Fragment>
          );
        })}
        {seleccionado && (
          <InfoPopup punto={seleccionado} color={colorDe(seleccionado.problema)} onClose={() => setSeleccionado(null)} />
        )}
      </MapContainer>
      <div className="absolute top-2 left-2 z-[1000] flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setFiltroEstado((f) => (f === 2 ? null : 2))}
          title="Filtrar asignados"
          className={`rounded-lg p-1.5 border transition-colors ${
            filtroEstado === 2
              ? "bg-emerald-950/60 border-emerald-500 text-emerald-400"
              : "bg-slate-900/85 border-slate-700 hover:bg-slate-800 text-slate-300"
          }`}
        >
          <UserCheck size={15} />
        </button>
        <button
          type="button"
          onClick={() => setFiltroEstado((f) => (f === 1 ? null : 1))}
          title="Filtrar pendientes"
          className={`rounded-lg p-1.5 border transition-colors ${
            filtroEstado === 1
              ? "bg-amber-950/60 border-amber-500 text-amber-400"
              : "bg-slate-900/85 border-slate-700 hover:bg-slate-800 text-slate-300"
          }`}
        >
          <Clock size={15} />
        </button>
      </div>
      <div className="absolute top-2 right-2 z-[1000] flex items-center gap-2">
        {cuadrillas.length > 0 && (
          <select
            value={filtroCuadrilla ?? ""}
            onChange={(e) => setFiltroCuadrilla(e.target.value || null)}
            className="bg-slate-900/85 border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs rounded-lg pl-2 pr-1 py-1.5 outline-none w-[148px]"
          >
            <option value="">Todas las cuadrillas</option>
            {cuadrillas.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        )}
        <button
          type="button"
          onClick={toggleFullscreen}
          title={fullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
          className="bg-slate-900/85 border border-slate-700 hover:bg-slate-800 text-slate-300 rounded-lg p-1.5 transition-colors"
        >
          {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
      </div>
      {leyenda.length > 0 && (
        <div className="absolute bottom-2 left-2 z-[1000] group">
          <div className="flex items-center gap-1 bg-slate-900/85 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-400 group-hover:hidden">
            <span className="flex -space-x-1">
              {leyenda.slice(0, 4).map(([nombre, color]) => (
                <span
                  key={nombre}
                  className="w-2.5 h-2.5 rounded-full border border-slate-900"
                  style={{ backgroundColor: color }}
                />
              ))}
            </span>
            Referencias
          </div>
          <div className="hidden group-hover:flex bg-slate-900/85 border border-slate-700 rounded-lg px-3 py-2 flex-col gap-1 max-w-[180px]">
            {leyenda.map(([nombre, color]) => {
              const activo = filtro === nombre;
              const atenuado = filtro !== null && !activo;
              return (
                <button
                  key={nombre}
                  type="button"
                  onClick={() => setFiltro((f) => (f === nombre ? null : nombre))}
                  className={`flex items-center gap-1.5 text-[11px] leading-tight text-left rounded px-1 -mx-1 transition-colors ${
                    activo ? "bg-slate-700/70 text-slate-100" : atenuado ? "text-slate-500 hover:text-slate-300" : "text-slate-300 hover:text-slate-100"
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: color, opacity: atenuado ? 0.4 : 1 }}
                  />
                  <span className="truncate">{nombre}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
