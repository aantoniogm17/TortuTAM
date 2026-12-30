-- Registros de prueba creados por las cuentas demo (issue #114).
--
-- Durante la fase de pruebas, todo lo que capturen las cuentas @demo.com es de
-- prueba. Este script los lista y, cuando se decida, los elimina.
-- Se ejecuta a mano (sqlcmd -I -f 65001) contra la base de producción; no es migración.
--
-- Al eliminar, las tablas hijas (marcas, conteos, etiquetas, hallazgos,
-- necropsia del varamiento y registros de fotos) se borran en cascada. Los
-- archivos de las fotos quedan en el disco del servidor (Storage:FichasFotosPath):
-- antes de borrar, guardar la lista de rutas de la sección 3.

SET NOCOUNT ON;

-- 1. Resumen por cuenta y tipo de registro.
WITH demo AS (
    SELECT Id, Email FROM identity_usuarios WHERE Email LIKE '%@demo.com'
)
SELECT d.Email, 'Anidación' AS tipo, COUNT(f.id) AS registros
FROM demo d LEFT JOIN fichas f ON f.creado_por = d.Id GROUP BY d.Email
UNION ALL
SELECT d.Email, 'Limpieza', COUNT(l.id)
FROM demo d LEFT JOIN fichas_limpieza l ON l.creado_por = d.Id GROUP BY d.Email
UNION ALL
SELECT d.Email, 'Varamiento', COUNT(v.id)
FROM demo d LEFT JOIN varamientos v ON v.creado_por = d.Id GROUP BY d.Email
UNION ALL
SELECT d.Email, 'Necropsia', COUNT(n.id)
FROM demo d LEFT JOIN necropsias n ON n.creado_por = d.Id GROUP BY d.Email
ORDER BY 1, 2;

-- 2. Detalle de los registros.
SELECT 'Anidación' AS tipo, f.id, f.numero_ficha, f.fecha AS fecha_registro, u.Email, f.creado_en
FROM fichas f JOIN identity_usuarios u ON u.Id = f.creado_por WHERE u.Email LIKE '%@demo.com'
UNION ALL
SELECT 'Limpieza', l.id, l.numero_ficha, l.fecha_limpieza, u.Email, l.creado_en
FROM fichas_limpieza l JOIN identity_usuarios u ON u.Id = l.creado_por WHERE u.Email LIKE '%@demo.com'
UNION ALL
SELECT 'Varamiento', v.id, v.numero_ficha, v.fecha_varamiento, u.Email, v.creado_en
FROM varamientos v JOIN identity_usuarios u ON u.Id = v.creado_por WHERE u.Email LIKE '%@demo.com'
UNION ALL
SELECT 'Necropsia', n.id, n.numero_ficha, n.fecha_necropsia, u.Email, n.creado_en
FROM necropsias n JOIN identity_usuarios u ON u.Id = n.creado_por WHERE u.Email LIKE '%@demo.com'
ORDER BY 1, 3;

-- 3. Fotos de esos registros (rutas de archivo a borrar del disco).
SELECT 'Anidación' AS tipo, ff.ruta_relativa
FROM ficha_fotos ff JOIN fichas f ON f.id = ff.ficha_id
JOIN identity_usuarios u ON u.Id = f.creado_por WHERE u.Email LIKE '%@demo.com'
UNION ALL
SELECT 'Limpieza', lf.ruta_relativa
FROM limpieza_fotos lf JOIN fichas_limpieza l ON l.id = lf.ficha_limpieza_id
JOIN identity_usuarios u ON u.Id = l.creado_por WHERE u.Email LIKE '%@demo.com'
UNION ALL
SELECT 'Varamiento', vf.ruta_relativa
FROM varamiento_fotos vf JOIN varamientos v ON v.id = vf.varamiento_id
JOIN identity_usuarios u ON u.Id = v.creado_por WHERE u.Email LIKE '%@demo.com'
UNION ALL
SELECT 'Necropsia', nf.ruta_relativa
FROM necropsia_fotos nf JOIN necropsias n ON n.id = nf.necropsia_id
JOIN identity_usuarios u ON u.Id = n.creado_por WHERE u.Email LIKE '%@demo.com';

-- 4. Eliminación. Descomentar solo cuando se decida borrar los registros de
--    prueba (revisar antes las secciones 1 a 3).
/*
BEGIN TRANSACTION;
DECLARE @demo TABLE (Id UNIQUEIDENTIFIER PRIMARY KEY);
INSERT INTO @demo SELECT Id FROM identity_usuarios WHERE Email LIKE '%@demo.com';

DELETE n FROM necropsias n      JOIN @demo d ON d.Id = n.creado_por;
DELETE v FROM varamientos v     JOIN @demo d ON d.Id = v.creado_por;
DELETE l FROM fichas_limpieza l JOIN @demo d ON d.Id = l.creado_por;
DELETE f FROM fichas f          JOIN @demo d ON d.Id = f.creado_por;
COMMIT;
*/
