import { NextRequest, NextResponse } from "next/server";
import Papa from "papaparse";
import sql from "mssql";
import { getPool } from "@/app/lib/db";

// Endpoint que recibe el reporte diario "Detallado de Encuestas" (Yoizen),
// enviado por el workflow de GitHub Actions scripts/yoizen-encuestas/descargar.py.
// Protegido por un token compartido (no usa la sesion de usuarios del dashboard).
// Hace upsert por "Codigo del Caso": el script manda una ventana de varios dias
// hacia atras en cada corrida, asi que los casos ya cargados se actualizan en vez
// de duplicarse (util para encuestas que se completan dias despues de enviadas).

function parseFechaAR(s: string | undefined): Date | null {
  if (!s || !s.trim()) return null;
  const [fecha, hora] = s.trim().split(" ");
  const [d, m, y] = fecha.split("/").map(Number);
  const [hh, mm, ss] = (hora ?? "0:0:0").split(":").map(Number);
  if (!d || !m || !y) return null;
  return new Date(y, m - 1, d, hh || 0, mm || 0, ss || 0);
}

function parseIntOrNull(s: string | undefined): number | null {
  if (s === undefined || s.trim() === "") return null;
  const n = parseInt(s, 10);
  return Number.isNaN(n) ? null : n;
}

interface FilaCSV {
  "Código del Caso": string;
  "Fecha de Inicio del Caso": string;
  "Fecha de Cierre del Caso": string;
  "Perfil de usuario": string;
  Cola: string;
  "Cerrado por": string;
  "Último Agente/Supervisor": string;
  Encuesta: string;
  "Fecha de Envío": string;
  "Fecha de Inicio": string;
  "Fecha de Finalización": string;
  Estado: string;
  "Cantidad Preguntas": string;
  "Cantidad Respuestas": string;
  "Cantidad Top Box": string;
  "Cantidad Top N Box": string;
  "Cantidad Bottom Box": string;
  "Cantidad Computables": string;
  "Username de último Agente/Supervisor": string;
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token || token !== process.env.ENCUESTAS_IMPORT_TOKEN) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const form = await req.formData();
  const archivo = form.get("archivo");
  if (!(archivo instanceof File)) {
    return NextResponse.json({ error: "Falta el archivo" }, { status: 400 });
  }

  const texto = await archivo.text();
  const parsed = Papa.parse<FilaCSV>(texto, { header: true, delimiter: ";", skipEmptyLines: true });

  const pool = await getPool();
  let cargados = 0;

  for (const fila of parsed.data) {
    const codigoCaso = parseIntOrNull(fila["Código del Caso"]);
    if (codigoCaso === null) continue;

    await pool
      .request()
      .input("codigo_caso", sql.BigInt, codigoCaso)
      .input("fecha_inicio_caso", sql.DateTime2, parseFechaAR(fila["Fecha de Inicio del Caso"]))
      .input("fecha_cierre_caso", sql.DateTime2, parseFechaAR(fila["Fecha de Cierre del Caso"]))
      .input("perfil_usuario", sql.NVarChar(200), fila["Perfil de usuario"] || null)
      .input("cola", sql.NVarChar(100), fila["Cola"] || null)
      .input("cerrado_por", sql.NVarChar(100), fila["Cerrado por"] || null)
      .input("ultimo_agente", sql.NVarChar(200), fila["Último Agente/Supervisor"] || null)
      .input("encuesta", sql.NVarChar(100), fila["Encuesta"] || null)
      .input("fecha_envio", sql.DateTime2, parseFechaAR(fila["Fecha de Envío"]))
      .input("fecha_inicio_encuesta", sql.DateTime2, parseFechaAR(fila["Fecha de Inicio"]))
      .input("fecha_finalizacion", sql.DateTime2, parseFechaAR(fila["Fecha de Finalización"]))
      .input("estado", sql.NVarChar(50), fila["Estado"] || null)
      .input("cantidad_preguntas", sql.Int, parseIntOrNull(fila["Cantidad Preguntas"]))
      .input("cantidad_respuestas", sql.Int, parseIntOrNull(fila["Cantidad Respuestas"]))
      .input("cantidad_top_box", sql.Int, parseIntOrNull(fila["Cantidad Top Box"]))
      .input("cantidad_topn_box", sql.Int, parseIntOrNull(fila["Cantidad Top N Box"]))
      .input("cantidad_bottom_box", sql.Int, parseIntOrNull(fila["Cantidad Bottom Box"]))
      .input("cantidad_computables", sql.Int, parseIntOrNull(fila["Cantidad Computables"]))
      .input("username_agente", sql.NVarChar(100), fila["Username de último Agente/Supervisor"] || null)
      .query(`
        MERGE analytics_encuestas_satisfaccion AS target
        USING (SELECT @codigo_caso AS codigo_caso) AS source
        ON target.codigo_caso = source.codigo_caso
        WHEN MATCHED THEN UPDATE SET
          fecha_inicio_caso = @fecha_inicio_caso,
          fecha_cierre_caso = @fecha_cierre_caso,
          perfil_usuario = @perfil_usuario,
          cola = @cola,
          cerrado_por = @cerrado_por,
          ultimo_agente = @ultimo_agente,
          encuesta = @encuesta,
          fecha_envio = @fecha_envio,
          fecha_inicio_encuesta = @fecha_inicio_encuesta,
          fecha_finalizacion = @fecha_finalizacion,
          estado = @estado,
          cantidad_preguntas = @cantidad_preguntas,
          cantidad_respuestas = @cantidad_respuestas,
          cantidad_top_box = @cantidad_top_box,
          cantidad_topn_box = @cantidad_topn_box,
          cantidad_bottom_box = @cantidad_bottom_box,
          cantidad_computables = @cantidad_computables,
          username_agente = @username_agente,
          actualizado_en = GETDATE()
        WHEN NOT MATCHED THEN INSERT (
          codigo_caso, fecha_inicio_caso, fecha_cierre_caso, perfil_usuario, cola,
          cerrado_por, ultimo_agente, encuesta, fecha_envio, fecha_inicio_encuesta,
          fecha_finalizacion, estado, cantidad_preguntas, cantidad_respuestas,
          cantidad_top_box, cantidad_topn_box, cantidad_bottom_box, cantidad_computables,
          username_agente
        ) VALUES (
          @codigo_caso, @fecha_inicio_caso, @fecha_cierre_caso, @perfil_usuario, @cola,
          @cerrado_por, @ultimo_agente, @encuesta, @fecha_envio, @fecha_inicio_encuesta,
          @fecha_finalizacion, @estado, @cantidad_preguntas, @cantidad_respuestas,
          @cantidad_top_box, @cantidad_topn_box, @cantidad_bottom_box, @cantidad_computables,
          @username_agente
        );
      `);
    cargados++;
  }

  return NextResponse.json({ ok: true, archivo: archivo.name, filas: parsed.data.length, cargados });
}
