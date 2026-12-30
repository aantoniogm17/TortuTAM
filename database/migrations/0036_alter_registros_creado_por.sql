-- Migración: 0036
-- Fecha: 2026-12-30
-- Cambio: agrega creado_por (id de la cuenta que creó el registro) a fichas,
-- fichas_limpieza, varamientos y necropsias (issue #114).
--
-- - La API lo llena al crear con la cuenta de la sesión y no cambia al editar.
-- - Los registros cargados del Excel (0035) y los anteriores quedan en NULL.
-- - Sin llave foránea: las cuentas viven en identity_usuarios, que administra
--   ASP.NET Core Identity; borrar una cuenta no debe tocar los registros.
-- - Sirve para separar los registros de prueba de las cuentas demo:
--     SELECT f.* FROM fichas f
--     JOIN identity_usuarios u ON u.Id = f.creado_por
--     WHERE u.Email LIKE '%@demo.com';

ALTER TABLE fichas          ADD creado_por UNIQUEIDENTIFIER NULL;
ALTER TABLE fichas_limpieza ADD creado_por UNIQUEIDENTIFIER NULL;
ALTER TABLE varamientos     ADD creado_por UNIQUEIDENTIFIER NULL;
ALTER TABLE necropsias      ADD creado_por UNIQUEIDENTIFIER NULL;
GO

CREATE INDEX idx_fichas_creado_por      ON fichas (creado_por)          WHERE creado_por IS NOT NULL;
CREATE INDEX idx_limpieza_creado_por    ON fichas_limpieza (creado_por) WHERE creado_por IS NOT NULL;
CREATE INDEX idx_varamientos_creado_por ON varamientos (creado_por)     WHERE creado_por IS NOT NULL;
CREATE INDEX idx_necropsias_creado_por  ON necropsias (creado_por)      WHERE creado_por IS NOT NULL;
