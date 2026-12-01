-- Migración: 0031
-- Fecha: 2026-12-01
-- Cambio: nuevo esquema de roles (issue #91). Agrega PlayaId y Estado a
-- identity_usuarios (las cuentas existentes quedan Activa), renombra el rol
-- UsuarioNormal a Tecnico conservando sus vínculos, inserta los roles
-- Veterinario, Coordinador y Jefe, y crea solicitudes_traslado (solo la
-- tabla). No borra el rol Administrador ni ninguna cuenta.
-- Estado: 0 = Pendiente, 1 = Activa, 2 = Desactivada.
-- Rollback manual: eliminar solicitudes_traslado; eliminar los roles
-- Veterinario, Coordinador y Jefe si no tienen usuarios; renombrar Tecnico a
-- UsuarioNormal (Name y NormalizedName); eliminar IX_identity_usuarios_PlayaId,
-- FK_identity_usuarios_cat_playas, CK_identity_usuarios_Estado,
-- DF_identity_usuarios_Estado y las columnas PlayaId y Estado.

IF COL_LENGTH('identity_usuarios', 'PlayaId') IS NULL
    EXEC('ALTER TABLE identity_usuarios ADD PlayaId INT NULL');

IF COL_LENGTH('identity_usuarios', 'Estado') IS NULL
    EXEC('ALTER TABLE identity_usuarios ADD Estado TINYINT NOT NULL CONSTRAINT DF_identity_usuarios_Estado DEFAULT 1');

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_identity_usuarios_Estado')
    EXEC('ALTER TABLE identity_usuarios ADD CONSTRAINT CK_identity_usuarios_Estado CHECK (Estado IN (0, 1, 2))');

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_identity_usuarios_cat_playas')
    EXEC('ALTER TABLE identity_usuarios ADD CONSTRAINT FK_identity_usuarios_cat_playas FOREIGN KEY (PlayaId) REFERENCES cat_playas (id)');

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_identity_usuarios_PlayaId' AND object_id = OBJECT_ID('identity_usuarios'))
    EXEC('CREATE INDEX IX_identity_usuarios_PlayaId ON identity_usuarios (PlayaId)');

IF EXISTS (SELECT 1 FROM identity_roles WHERE NormalizedName = N'USUARIONORMAL')
   AND NOT EXISTS (SELECT 1 FROM identity_roles WHERE NormalizedName = N'TECNICO')
    UPDATE identity_roles
    SET Name = N'Tecnico',
        NormalizedName = N'TECNICO',
        ConcurrencyStamp = CONVERT(NVARCHAR(36), NEWID())
    WHERE NormalizedName = N'USUARIONORMAL';

INSERT INTO identity_roles (Id, Name, NormalizedName, ConcurrencyStamp)
SELECT NEWID(), v.Nombre, v.Normalizado, CONVERT(NVARCHAR(36), NEWID())
FROM (VALUES (N'Tecnico', N'TECNICO'),
             (N'Veterinario', N'VETERINARIO'),
             (N'Coordinador', N'COORDINADOR'),
             (N'Jefe', N'JEFE')) AS v (Nombre, Normalizado)
WHERE NOT EXISTS (SELECT 1 FROM identity_roles r WHERE r.NormalizedName = v.Normalizado);

IF OBJECT_ID('solicitudes_traslado', 'U') IS NULL
BEGIN
    CREATE TABLE solicitudes_traslado (
        id                INT IDENTITY(1,1) PRIMARY KEY,
        usuario_id        UNIQUEIDENTIFIER NOT NULL,
        playa_origen_id   INT NULL,
        playa_destino_id  INT NOT NULL,
        solicitante_id    UNIQUEIDENTIFIER NOT NULL,
        comentario        NVARCHAR(500) NULL,
        estado            VARCHAR(10) NOT NULL
            CONSTRAINT DF_solicitudes_traslado_estado DEFAULT 'pendiente'
            CONSTRAINT CK_solicitudes_traslado_estado CHECK (estado IN ('pendiente', 'aceptada', 'rechazada')),
        fecha_solicitud   DATETIME2 NOT NULL
            CONSTRAINT DF_solicitudes_traslado_fecha DEFAULT SYSUTCDATETIME(),
        fecha_resolucion  DATETIME2 NULL,
        resuelta_por_id   UNIQUEIDENTIFIER NULL,
        CONSTRAINT FK_solicitudes_traslado_usuario     FOREIGN KEY (usuario_id)       REFERENCES identity_usuarios (Id),
        CONSTRAINT FK_solicitudes_traslado_solicitante FOREIGN KEY (solicitante_id)   REFERENCES identity_usuarios (Id),
        CONSTRAINT FK_solicitudes_traslado_resuelta    FOREIGN KEY (resuelta_por_id)  REFERENCES identity_usuarios (Id),
        CONSTRAINT FK_solicitudes_traslado_origen      FOREIGN KEY (playa_origen_id)  REFERENCES cat_playas (id),
        CONSTRAINT FK_solicitudes_traslado_destino     FOREIGN KEY (playa_destino_id) REFERENCES cat_playas (id)
    );
    CREATE INDEX IX_solicitudes_traslado_usuario ON solicitudes_traslado (usuario_id, estado);
END;
