"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, CircleMarker, useMap } from "react-leaflet";
import { Maximize2, Minimize2 } from "lucide-react";
import "leaflet/dist/leaflet.css";

export interface ReclamoPunto {
  id_incidencia: number;
  conexion: string;
  lat: number;
  lng: number;
  problema: string | null;
  cuadrilla: string | null;
  dias: number;
}

// CARTO empezó a pedir API key en sus tiles oscuros (mismo problema ya resuelto en
// MapaLeaflet.tsx), por eso usamos el canvas oscuro de Esri, que no requiere clave.
const DARK_TILE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const DARK_ATTRIBUTION = "Esri, HERE, Garmin, &copy; OpenStreetMap contributors, and the GIS User Community";
// Capa de referencia (calles, nombres, límites) pensada por Esri para ir encima del canvas
// oscuro de arriba: mantiene el mismo estilo minimalista pero agrega detalle de cuadras.
const DARK_REFERENCE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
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

function FitBounds({ puntos }: { puntos: ReclamoPunto[] }) {
  const map = useMap();
  useEffect(() => {
    if (puntos.length === 0) return;
    const lats = puntos.map((p) => p.lat);
    const lngs = puntos.map((p) => p.lng);
    map.fitBounds(
      [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]],
      { padding: [30, 30] }
    );
  }, [puntos, map]);
  return null;
}

// Al entrar/salir de pantalla completa el contenedor cambia de tamaño, pero Leaflet no
// lo detecta solo: hay que forzarlo a recalcular con invalidateSize().
function InvalidateOnFullscreenChange() {
  const map = useMap();
  useEffect(() => {
    const handler = () => setTimeout(() => map.invalidateSize(), 50);
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, [map]);
  return null;
}

export default function ReclamosMapa({
  puntos,
  onSelect,
  coloresProblema,
}: {
  puntos: ReclamoPunto[];
  onSelect?: (idIncidencia: number) => void;
  // Mismo color que la tarjeta "Tipos de reclamo" del dashboard: { [problema]: colorHex }.
  coloresProblema: Record<string, string>;
}) {
  const centro: [number, number] = puntos.length > 0 ? [puntos[0].lat, puntos[0].lng] : CENTRO_DEFAULT;

  const [filtro, setFiltro] = useState<string | null>(null);
  const [filtroCuadrilla, setFiltroCuadrilla] = useState<string | null>(null);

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
      (!filtroCuadrilla || p.cuadrilla === filtroCuadrilla)
  );

  const wrapperRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const handler = () => setFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else wrapperRef.current?.requestFullscreen();
  };

  return (
    <div ref={wrapperRef} style={{ position: "relative", height: "100%", width: "100%", background: "#0f172a" }}>
      <MapContainer center={centro} zoom={13} style={{ height: "100%", width: "100%" }} className="z-0">
        <TileLayer url={DARK_TILE_URL} attribution={DARK_ATTRIBUTION} maxNativeZoom={16} maxZoom={19} />
        <TileLayer url={DARK_REFERENCE_URL} maxNativeZoom={16} maxZoom={19} />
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
                  pathOptions={{
                    className: `mapa-punto-ring ${PULSE_DELAYS[p.id_incidencia % PULSE_DELAYS.length]}`,
                    color,
                    fillOpacity: 0,
                    opacity: 0.9,
                    weight: 2,
                  }}
                  interactive={false}
                />
              )}
              <CircleMarker
                center={[p.lat, p.lng]}
                radius={7}
                pathOptions={{ fillColor: color, fillOpacity: 0.9, color: "#0f172a", weight: 0.75 }}
                eventHandlers={onSelect ? { click: () => onSelect(p.id_incidencia) } : undefined}
              />
            </Fragment>
          );
        })}
      </MapContainer>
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
        <div className="absolute bottom-2 left-2 z-[1000] bg-slate-900/85 border border-slate-700 rounded-lg px-3 py-2 flex flex-col gap-1 max-w-[180px]">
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
      )}
    </div>
  );
}
