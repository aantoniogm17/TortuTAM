-- NO EJECUTAR SIN CONFIRMACIÓN
-- Plantilla manual, fuera de las migraciones: no la aplica DbUp.
-- Asigna playa a las cuentas existentes. Rellenar un UPDATE por cuenta con
-- el código de playa de cat_playas y descomentarlo antes de ejecutar.

-- Consultas de apoyo: cuentas y catálogo de playas.
SELECT Id, UserName, NombreCompleto, Estado, PlayaId FROM identity_usuarios ORDER BY UserName;
SELECT id, codigo, nombre FROM cat_playas ORDER BY codigo;

-- BEGIN TRANSACTION;
-- UPDATE identity_usuarios SET PlayaId = (SELECT id FROM cat_playas WHERE codigo = '<CODIGO_PLAYA>') WHERE UserName = '<USUARIO_1>';
-- UPDATE identity_usuarios SET PlayaId = (SELECT id FROM cat_playas WHERE codigo = '<CODIGO_PLAYA>') WHERE UserName = '<USUARIO_2>';
-- SELECT UserName, PlayaId FROM identity_usuarios;
-- COMMIT TRANSACTION;   -- o ROLLBACK TRANSACTION si algo no cuadra
