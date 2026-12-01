-- Migración: 0033
-- Fecha: 2026-12-01
-- Cambio: evidencia fotográfica de la ficha física (issue #82).
--   - Agrega es_evidencia a ficha_fotos y varamiento_fotos.
--   - Crea limpieza_fotos (fichas_limpieza) y necropsia_fotos (necropsias),
--     mismo diseño que ficha_fotos (migración 0017) más es_evidencia.
--   - Agrega idempotency_key (VARCHAR(100) NULL, índice único filtrado) a
--     fichas_limpieza y necropsias, igual que fichas (0016) y varamientos (0026).
--   Las fotos y fichas existentes quedan con es_evidencia = 0; la BD no
--   exige evidencia en ninguna ficha.
-- Rollback (manual, descarta las fotos de limpieza y necropsia):
--   DROP INDEX uq_necropsias_idempotency_key ON necropsias;
--   ALTER TABLE necropsias DROP COLUMN idempotency_key;
--   DROP INDEX uq_fichas_limpieza_idempotency_key ON fichas_limpieza;
--   ALTER TABLE fichas_limpieza DROP COLUMN idempotency_key;
--   DROP TABLE IF EXISTS necropsia_fotos;
--   DROP TABLE IF EXISTS limpieza_fotos;
--   ALTER TABLE varamiento_fotos DROP CONSTRAINT df_varamiento_fotos_es_evidencia;
--   ALTER TABLE varamiento_fotos DROP COLUMN es_evidencia;
--   ALTER TABLE ficha_fotos DROP CONSTRAINT df_ficha_fotos_es_evidencia;
--   ALTER TABLE ficha_fotos DROP COLUMN es_evidencia;

IF COL_LENGTH('ficha_fotos', 'es_evidencia') IS NULL
    ALTER TABLE ficha_fotos
        ADD es_evidencia BIT NOT NULL CONSTRAINT df_ficha_fotos_es_evidencia DEFAULT 0;
GO

IF COL_LENGTH('varamiento_fotos', 'es_evidencia') IS NULL
    ALTER TABLE varamiento_fotos
        ADD es_evidencia BIT NOT NULL CONSTRAINT df_varamiento_fotos_es_evidencia DEFAULT 0;
GO

IF OBJECT_ID('limpieza_fotos', 'U') IS NULL
BEGIN
    CREATE TABLE limpieza_fotos (
        id                 INT IDENTITY(1,1) PRIMARY KEY,
        ficha_limpieza_id  INT NOT NULL,
        ruta_relativa      NVARCHAR(260) NOT NULL,
        es_evidencia       BIT NOT NULL CONSTRAINT df_limpieza_fotos_es_evidencia DEFAULT 0,
        creado_en          DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),

        CONSTRAINT fk_limpieza_foto_ficha FOREIGN KEY (ficha_limpieza_id) REFERENCES fichas_limpieza(id) ON DELETE CASCADE
    );

    CREATE INDEX idx_limpieza_fotos_ficha ON limpieza_fotos(ficha_limpieza_id);
END
GO

IF OBJECT_ID('necropsia_fotos', 'U') IS NULL
BEGIN
    CREATE TABLE necropsia_fotos (
        id             INT IDENTITY(1,1) PRIMARY KEY,
        necropsia_id   INT NOT NULL,
        ruta_relativa  NVARCHAR(260) NOT NULL,
        es_evidencia   BIT NOT NULL CONSTRAINT df_necropsia_fotos_es_evidencia DEFAULT 0,
        creado_en      DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),

        CONSTRAINT fk_necropsia_foto_necropsia FOREIGN KEY (necropsia_id) REFERENCES necropsias(id) ON DELETE CASCADE
    );

    CREATE INDEX idx_necropsia_fotos_necropsia ON necropsia_fotos(necropsia_id);
END
GO

IF COL_LENGTH('fichas_limpieza', 'idempotency_key') IS NULL
    ALTER TABLE fichas_limpieza
        ADD idempotency_key VARCHAR(100) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'uq_fichas_limpieza_idempotency_key' AND object_id = OBJECT_ID('fichas_limpieza'))
    CREATE UNIQUE INDEX uq_fichas_limpieza_idempotency_key
        ON fichas_limpieza (idempotency_key)
        WHERE idempotency_key IS NOT NULL;
GO

IF COL_LENGTH('necropsias', 'idempotency_key') IS NULL
    ALTER TABLE necropsias
        ADD idempotency_key VARCHAR(100) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'uq_necropsias_idempotency_key' AND object_id = OBJECT_ID('necropsias'))
    CREATE UNIQUE INDEX uq_necropsias_idempotency_key
        ON necropsias (idempotency_key)
        WHERE idempotency_key IS NOT NULL;
GO
