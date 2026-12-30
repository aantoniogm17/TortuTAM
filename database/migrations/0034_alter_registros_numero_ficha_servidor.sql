-- Migración: 0034
-- Fecha: 2026-12-30
-- Cambio: número de ficha asignado por el servidor en los cuatro tipos de
-- registro (issue #106). Formato: prefijo del tipo + guion + AAAAMMDD de la
-- fecha de la ficha + consecutivo diario de 4 dígitos, por ejemplo
-- ANI-202612290001. Prefijos: ANI (anidación, fecha), LIM (limpieza,
-- fecha_limpieza), VAR (varamiento, fecha_varamiento) y NEC (necropsia,
-- fecha_necropsia). Cada tipo lleva su propio consecutivo por día.
--
-- - Crea contadores_numero_ficha: último consecutivo usado por tipo y
--   fecha. La API lo incrementa con bloqueo dentro de la misma
--   transacción que crea el registro; un número nunca se reutiliza,
--   aunque el registro se elimine.
-- - Agrega numero_ficha_original a fichas y fichas_limpieza (número con
--   el que se capturó la ficha antes de este esquema) y numero_ficha más
--   numero_ficha_original a varamientos y necropsias.
-- - Renumera los registros existentes ordenando por fecha, número
--   anterior e id, y deja los contadores en el último consecutivo usado.
-- - Amplía formulo de fichas y fichas_limpieza a 40 caracteres.
-- - necropsias.fecha_necropsia pasa a ser obligatoria; las que no la
--   tenían toman la fecha de su varamiento.
-- - Índice sobre fichas_limpieza.ficha_anidacion_id para ubicar rápido las
--   limpiezas de una anidación. No es único: aún no se decide si una
--   anidación admite más de una limpieza; la app solo avisa.

CREATE TABLE contadores_numero_ficha (
    tipo    CHAR(3) NOT NULL,
    fecha   DATE    NOT NULL,
    ultimo  INT     NOT NULL,
    CONSTRAINT pk_contadores_numero_ficha PRIMARY KEY (tipo, fecha),
    CONSTRAINT chk_contadores_tipo   CHECK (tipo IN ('ANI', 'LIM', 'VAR', 'NEC')),
    CONSTRAINT chk_contadores_ultimo CHECK (ultimo BETWEEN 0 AND 9999)
);
GO

-- "Formuló" admite varias iniciales separadas por guion (p. ej.
-- "can-mrc-jv"); 10 caracteres no alcanzaban para la carga del Excel.
ALTER TABLE fichas          ALTER COLUMN formulo VARCHAR(40) NULL;
ALTER TABLE fichas_limpieza ALTER COLUMN formulo VARCHAR(40) NULL;

ALTER TABLE fichas          ADD numero_ficha_original VARCHAR(30) NULL;
ALTER TABLE fichas_limpieza ADD numero_ficha_original VARCHAR(30) NULL;
ALTER TABLE varamientos     ADD numero_ficha VARCHAR(20) NULL, numero_ficha_original VARCHAR(30) NULL;
ALTER TABLE necropsias      ADD numero_ficha VARCHAR(20) NULL, numero_ficha_original VARCHAR(30) NULL;
GO

-- Necropsias sin fecha: toman la de su varamiento.
UPDATE n SET n.fecha_necropsia = v.fecha_varamiento
FROM necropsias n
JOIN varamientos v ON v.id = n.varamiento_id
WHERE n.fecha_necropsia IS NULL;

ALTER TABLE necropsias ALTER COLUMN fecha_necropsia DATE NOT NULL;
GO

-- Renumeración de los registros existentes.
WITH orden AS (
    SELECT id, numero_ficha, fecha,
           ROW_NUMBER() OVER (PARTITION BY fecha ORDER BY numero_ficha, id) AS n
    FROM fichas
)
UPDATE f SET
    numero_ficha_original = o.numero_ficha,
    numero_ficha = 'ANI-' + CONVERT(CHAR(8), o.fecha, 112) + RIGHT('0000' + CAST(o.n AS VARCHAR(4)), 4)
FROM fichas f JOIN orden o ON o.id = f.id;

WITH orden AS (
    SELECT id, numero_ficha, fecha_limpieza,
           ROW_NUMBER() OVER (PARTITION BY fecha_limpieza ORDER BY numero_ficha, id) AS n
    FROM fichas_limpieza
)
UPDATE f SET
    numero_ficha_original = o.numero_ficha,
    numero_ficha = 'LIM-' + CONVERT(CHAR(8), o.fecha_limpieza, 112) + RIGHT('0000' + CAST(o.n AS VARCHAR(4)), 4)
FROM fichas_limpieza f JOIN orden o ON o.id = f.id;

WITH orden AS (
    SELECT id, fecha_varamiento,
           ROW_NUMBER() OVER (PARTITION BY fecha_varamiento ORDER BY playa_id, numero_tortuga_dia, id) AS n
    FROM varamientos
)
UPDATE v SET
    numero_ficha = 'VAR-' + CONVERT(CHAR(8), o.fecha_varamiento, 112) + RIGHT('0000' + CAST(o.n AS VARCHAR(4)), 4)
FROM varamientos v JOIN orden o ON o.id = v.id;

WITH orden AS (
    SELECT id, fecha_necropsia,
           ROW_NUMBER() OVER (PARTITION BY fecha_necropsia ORDER BY id) AS n
    FROM necropsias
)
UPDATE x SET
    numero_ficha = 'NEC-' + CONVERT(CHAR(8), o.fecha_necropsia, 112) + RIGHT('0000' + CAST(o.n AS VARCHAR(4)), 4)
FROM necropsias x JOIN orden o ON o.id = x.id;
GO

ALTER TABLE varamientos ALTER COLUMN numero_ficha VARCHAR(20) NOT NULL;
ALTER TABLE necropsias  ALTER COLUMN numero_ficha VARCHAR(20) NOT NULL;
GO

CREATE UNIQUE INDEX uq_varamientos_numero_ficha ON varamientos (numero_ficha);
CREATE UNIQUE INDEX uq_necropsias_numero_ficha  ON necropsias (numero_ficha);
CREATE INDEX idx_fichas_numero_original   ON fichas (numero_ficha_original);
CREATE INDEX idx_limpieza_numero_original ON fichas_limpieza (numero_ficha_original);
CREATE INDEX idx_limpieza_ficha_anidacion
    ON fichas_limpieza (ficha_anidacion_id)
    WHERE ficha_anidacion_id IS NOT NULL;

ALTER TABLE fichas          ADD CONSTRAINT chk_fichas_numero_formato
    CHECK (numero_ficha LIKE 'ANI-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]');
ALTER TABLE fichas_limpieza ADD CONSTRAINT chk_limpieza_numero_formato
    CHECK (numero_ficha LIKE 'LIM-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]');
ALTER TABLE varamientos     ADD CONSTRAINT chk_varamientos_numero_formato
    CHECK (numero_ficha LIKE 'VAR-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]');
ALTER TABLE necropsias      ADD CONSTRAINT chk_necropsias_numero_formato
    CHECK (numero_ficha LIKE 'NEC-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]');
GO

-- Contadores en el último consecutivo usado por tipo y fecha.
INSERT INTO contadores_numero_ficha (tipo, fecha, ultimo)
SELECT 'ANI', fecha, COUNT(*) FROM fichas GROUP BY fecha
UNION ALL
SELECT 'LIM', fecha_limpieza, COUNT(*) FROM fichas_limpieza GROUP BY fecha_limpieza
UNION ALL
SELECT 'VAR', fecha_varamiento, COUNT(*) FROM varamientos GROUP BY fecha_varamiento
UNION ALL
SELECT 'NEC', fecha_necropsia, COUNT(*) FROM necropsias GROUP BY fecha_necropsia;
