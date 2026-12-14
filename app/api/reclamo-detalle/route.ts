import { NextRequest, NextResponse } from "next/server";
import { getPool } from "@/app/lib/db";
import { getSession } from "@/app/lib/session";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session.user) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { sucursales: sucursalesPermitidas } = session.user;
  const idParam = req.nextUrl.searchParams.get("id_incidencia");
  const idIncidencia = idParam ? parseInt(idParam, 10) : NaN;
  if (isNaN(idIncidencia)) return NextResponse.json({ error: "id_incidencia inválido" }, { status: 400 });

  try {
    const pool = await getPool();

    const result = await pool.request().input("idIncidencia", idIncidencia).query(`
      SELECT
        ih.id_incidencia,
        ih.id_conexion                                AS conexion,
        id.cod_sucursal,
        ih.estado_incidencia,
        ps.problema_descripcion                       AS problema,
        id.problema_detalle,
        cu.descripcion                                AS cuadrilla,
        u.desc_usr                                    AS usuario_carga,
        ih.observaciones,
        ih.atencion,
        ih.observacion_solucion                       AS obs_cierre,
        sol.solucion,
        CONVERT(VARCHAR, ih.fecha_carga, 5)           AS fecha,
        DATEDIFF(DAY, ih.fecha_carga, GETDATE())      AS dias,
        CASE
          WHEN ih.estado_incidencia >= 3 AND vos.fecha_solucion IS NOT NULL
          THEN DATEDIFF(DAY, ih.fecha_carga, vos.fecha_solucion)
          ELSE DATEDIFF(DAY, ih.fecha_carga, GETDATE())
        END                                           AS dias_resolucion,
        CONCAT('N', cr.nap_primer_nivel, '.', cr.nap_segundo_nivel) AS nap,
        vcd2.apellido_nombre,
        vcd2.documento_numero,
        vcd2.nom_calle,
        vcd2.dom_numero,
        vcd2.nom_barrio,
        vcd2.telefono,
        vcd2.celular
      FROM incidencias_header ih WITH (NOLOCK)
      LEFT JOIN incidencias_detalle id   WITH (NOLOCK) ON id.id_incidencia = ih.id_incidencia
      OUTER APPLY (
        SELECT TOP 1 o.id_cuadrilla, o.fecha_solucion
        FROM v_ordenes_servicios o WITH (NOLOCK)
        WHERE o.id_incidencia = ih.id_incidencia
        ORDER BY o.id_Orden_Servicio DESC
      ) vos
      OUTER APPLY (
        SELECT TOP 1 ta.asistencia AS solucion
        FROM incidencias_soluciones is2 WITH (NOLOCK)
        LEFT JOIN tipo_asistencia ta WITH (NOLOCK) ON ta.tipo_asistencia = is2.tipo_asistencia
        WHERE is2.id_incidencia = ih.id_incidencia
        ORDER BY is2.fecha_carga DESC
      ) sol
      LEFT JOIN problemas ps              WITH (NOLOCK) ON ps.id_problema     = id.id_problema
      LEFT JOIN cuadrillas cu             WITH (NOLOCK) ON cu.id_cuadrilla    = vos.id_cuadrilla
      LEFT JOIN usuarios u                WITH (NOLOCK) ON u.id_usuario       = ih.id_usuario
      LEFT JOIN conexiones_referencia cr  WITH (NOLOCK) ON cr.id_conexion     = ih.id_conexion
      LEFT JOIN v_conexiones_domicilio vcd2 WITH (NOLOCK) ON vcd2.id_conexion = ih.id_conexion
      WHERE ih.id_incidencia = @idIncidencia
    `);

    const row = result.recordset[0];
    if (!row) return NextResponse.json({ error: "Reclamo no encontrado" }, { status: 404 });

    if (sucursalesPermitidas !== null && !sucursalesPermitidas.includes(Number(row.cod_sucursal)))
      return NextResponse.json({ error: "Sin acceso" }, { status: 403 });

    const matResult = await pool.request().input("idIncidencia", idIncidencia).query(`
      SELECT
        d.nombre_dispositivo  AS material,
        SUM(im.cantidad)      AS cantidad
      FROM incidencias_materiales im WITH (NOLOCK)
      INNER JOIN DISPOSITIVOS d WITH (NOLOCK) ON d.id_dispositivo = im.id_dispositivo
      WHERE im.id_incidencia = @idIncidencia
      GROUP BY d.nombre_dispositivo
      HAVING SUM(im.cantidad) > 0
      ORDER BY SUM(im.cantidad) DESC
    `);

    return NextResponse.json({
      id_incidencia: row.id_incidencia,
      conexion: row.conexion,
      cod_sucursal: row.cod_sucursal,
      estado_incidencia: row.estado_incidencia,
      problema: row.problema,
      problema_detalle: row.problema_detalle,
      cuadrilla: row.cuadrilla,
      usuario_carga: row.usuario_carga,
      observaciones: row.observaciones,
      atencion: row.atencion,
      obs_cierre: row.obs_cierre,
      solucion: row.solucion,
      fecha: row.fecha,
      dias: row.dias,
      dias_resolucion: row.dias_resolucion,
      nap: row.nap,
      materiales: matResult.recordset,
      cliente: {
        nombre: row.apellido_nombre ?? null,
        documento: row.documento_numero ?? null,
        direccion: [row.nom_calle, row.dom_numero].filter(Boolean).join(" ") + (row.nom_barrio ? ` (${row.nom_barrio})` : ""),
        telefono: row.celular || row.telefono || null,
      },
    });
  } catch (err: unknown) {
    console.error("[reclamo-detalle]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
