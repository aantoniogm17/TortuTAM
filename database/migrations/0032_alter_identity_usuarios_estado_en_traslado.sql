-- Migración: 0032
-- Fecha: 2026-12-01
-- Cambio: traslados de usuarios entre playas (issue #96). Amplía
-- CK_identity_usuarios_Estado para aceptar 3 = EnTraslado (0 = Pendiente,
-- 1 = Activa, 2 = Desactivada, 3 = EnTraslado) y agrega a solicitudes_traslado
-- un índice para buscar pendientes por playa destino y un índice único
-- filtrado que impide dos solicitudes pendientes para el mismo usuario.
-- No modifica columnas ni datos.
-- Rollback manual:
--   DROP INDEX UX_solicitudes_traslado_usuario_pendiente ON solicitudes_traslado;
--   DROP INDEX IX_solicitudes_traslado_destino_pendiente ON solicitudes_traslado;
--   UPDATE identity_usuarios SET Estado = 1 WHERE Estado = 3;
--   ALTER TABLE identity_usuarios DROP CONSTRAINT CK_identity_usuarios_Estado;
--   ALTER TABLE identity_usuarios ADD CONSTRAINT CK_identity_usuarios_Estado CHECK (Estado IN (0, 1, 2));

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = 'CK_identity_usuarios_Estado'
      AND parent_object_id = OBJECT_ID('identity_usuarios')
      AND definition LIKE '%3%')
BEGIN
    IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_identity_usuarios_Estado' AND parent_object_id = OBJECT_ID('identity_usuarios'))
        EXEC('ALTER TABLE identity_usuarios DROP CONSTRAINT CK_identity_usuarios_Estado');
    EXEC('ALTER TABLE identity_usuarios ADD CONSTRAINT CK_identity_usuarios_Estado CHECK (Estado IN (0, 1, 2, 3))');
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_solicitudes_traslado_destino_pendiente' AND object_id = OBJECT_ID('solicitudes_traslado'))
    EXEC('CREATE INDEX IX_solicitudes_traslado_destino_pendiente ON solicitudes_traslado (playa_destino_id, usuario_id) WHERE estado = ''pendiente''');

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_solicitudes_traslado_usuario_pendiente' AND object_id = OBJECT_ID('solicitudes_traslado'))
    EXEC('CREATE UNIQUE INDEX UX_solicitudes_traslado_usuario_pendiente ON solicitudes_traslado (usuario_id) WHERE estado = ''pendiente''');
