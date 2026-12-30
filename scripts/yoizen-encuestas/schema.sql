-- Tabla para el reporte "Detallado de Encuestas" de Yoizen.
-- Ejecutar una sola vez contra la base del dashboard antes de activar el workflow.
-- Sigue la misma convencion de nombres que analytics_bajasqvix (tabla propia del
-- dashboard, no del sistema de incidencias).

CREATE TABLE analytics_encuestas_satisfaccion (
    codigo_caso           BIGINT       NOT NULL PRIMARY KEY,
    fecha_inicio_caso     DATETIME2    NULL,
    fecha_cierre_caso     DATETIME2    NULL,
    perfil_usuario        NVARCHAR(200) NULL,
    cola                  NVARCHAR(100) NULL,
    cerrado_por           NVARCHAR(100) NULL,
    ultimo_agente         NVARCHAR(200) NULL,
    encuesta              NVARCHAR(100) NULL,
    fecha_envio           DATETIME2    NULL,
    fecha_inicio_encuesta DATETIME2    NULL,
    fecha_finalizacion    DATETIME2    NULL,
    estado                NVARCHAR(50)  NULL,
    cantidad_preguntas    INT NULL,
    cantidad_respuestas   INT NULL,
    cantidad_top_box      INT NULL,
    cantidad_topn_box     INT NULL,
    cantidad_bottom_box   INT NULL,
    cantidad_computables  INT NULL,
    username_agente       NVARCHAR(100) NULL,
    actualizado_en        DATETIME2    NOT NULL DEFAULT GETDATE()
);
