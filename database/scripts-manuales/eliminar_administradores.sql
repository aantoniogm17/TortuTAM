-- NO EJECUTAR SIN CONFIRMACIÓN
-- Script manual, fuera de las migraciones: no lo aplica DbUp.
-- Elimina las cuentas con rol Administrador y el rol Administrador.
-- Las tablas de datos (fichas, varamientos, etc.) no tienen columna de
-- autoría que apunte a identity_usuarios (el observador se guarda como
-- texto libre), así que no hay fichas que reasignar; la reasignación solo
-- cubre referencias dentro de solicitudes_traslado.
-- Requiere exactamente una cuenta con rol Superadmin.
-- Por defecto solo muestra lo que se afectaría; poner @Confirmar = 1 para aplicar.

SET XACT_ABORT ON;

DECLARE @Confirmar BIT = 0;

DECLARE @RolAdmin UNIQUEIDENTIFIER = (SELECT Id FROM identity_roles WHERE NormalizedName = N'ADMINISTRADOR');
DECLARE @RolSuper UNIQUEIDENTIFIER = (SELECT Id FROM identity_roles WHERE NormalizedName = N'SUPERADMIN');
DECLARE @Super UNIQUEIDENTIFIER = (SELECT TOP 1 UserId FROM identity_usuario_roles WHERE RoleId = @RolSuper);

IF @RolAdmin IS NULL OR @Super IS NULL
BEGIN
    PRINT 'No existe el rol Administrador o no hay cuenta Superadmin. Sin cambios.';
    RETURN;
END;

IF (SELECT COUNT(*) FROM identity_usuario_roles WHERE RoleId = @RolSuper) <> 1
BEGIN
    PRINT 'Hay más de una cuenta Superadmin; definir cuál recibe los registros. Sin cambios.';
    RETURN;
END;

-- Verificación previa: lo que se va a afectar.
SELECT u.Id, u.UserName, u.NombreCompleto
FROM identity_usuarios u
JOIN identity_usuario_roles ur ON ur.UserId = u.Id AND ur.RoleId = @RolAdmin;

SELECT COUNT(*) AS solicitudes_traslado_afectadas
FROM solicitudes_traslado
WHERE usuario_id     IN (SELECT UserId FROM identity_usuario_roles WHERE RoleId = @RolAdmin)
   OR solicitante_id IN (SELECT UserId FROM identity_usuario_roles WHERE RoleId = @RolAdmin)
   OR resuelta_por_id IN (SELECT UserId FROM identity_usuario_roles WHERE RoleId = @RolAdmin);

IF @Confirmar = 0
BEGIN
    PRINT 'Solo verificación. Poner @Confirmar = 1 para aplicar.';
    RETURN;
END;

BEGIN TRANSACTION;

DECLARE @Admins TABLE (Id UNIQUEIDENTIFIER PRIMARY KEY);
INSERT INTO @Admins SELECT UserId FROM identity_usuario_roles WHERE RoleId = @RolAdmin;

UPDATE solicitudes_traslado SET resuelta_por_id = @Super WHERE resuelta_por_id IN (SELECT Id FROM @Admins);
UPDATE solicitudes_traslado SET solicitante_id  = @Super WHERE solicitante_id  IN (SELECT Id FROM @Admins);
DELETE FROM solicitudes_traslado WHERE usuario_id IN (SELECT Id FROM @Admins);

DELETE FROM identity_usuario_claims WHERE UserId IN (SELECT Id FROM @Admins);
DELETE FROM identity_usuario_logins WHERE UserId IN (SELECT Id FROM @Admins);
DELETE FROM identity_usuario_tokens WHERE UserId IN (SELECT Id FROM @Admins);
DELETE FROM identity_usuario_roles  WHERE UserId IN (SELECT Id FROM @Admins);
DELETE FROM identity_usuarios       WHERE Id     IN (SELECT Id FROM @Admins);
DELETE FROM identity_rol_claims     WHERE RoleId = @RolAdmin;
DELETE FROM identity_roles          WHERE Id     = @RolAdmin;

COMMIT TRANSACTION;
