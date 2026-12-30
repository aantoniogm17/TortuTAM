# Changelog de base de datos

Índice de una línea por migración aplicada, en orden. El detalle de cada cambio vive en su archivo dentro de [`migrations/`](migrations/).

| Migración | Fecha | Descripción |
|---|---|---|
| 0001 | 2026-09-07 | Crea `cat_playas`. |
| 0002 | 2026-09-07 | Crea `cat_especies`. |
| 0003 | 2026-09-07 | Crea `cat_acciones` con su semilla (11 acciones de la ficha física). |
| 0004 | 2026-09-07 | Crea `cat_uso_nido` con su semilla (9 usos de la ficha física). |
| 0005 | 2026-09-07 | Crea `cat_categorias_conteo` con su semilla (12 categorías de conteo). |
| 0006 | 2026-09-07 | Crea `fichas` (ficha de anidación). |
| 0007 | 2026-09-07 | Trigger de `actualizado_en` en `fichas`. |
| 0008 | 2026-09-07 | Crea `marcas` (marcado por aleta). |
| 0009 | 2026-09-07 | Crea `fichas_limpieza`. |
| 0010 | 2026-09-07 | Trigger de `actualizado_en` en `fichas_limpieza`. |
| 0011 | 2026-09-07 | Crea `limpieza_conteos`. |
| 0012 | 2026-09-07 | Crea vista `vw_exito_eclosion`. |
| 0013 | 2026-09-07 | Crea vista `vw_estatus_nidos`. |
| 0014 | 2026-09-07 | Crea índices de apoyo (fecha, playa, PIT, corral/nido). |
| 0015 | 2026-09-07 | Agrega columna `temperatura_c` a `fichas`. |
| 0016 | 2026-09-08 | Agrega columna `idempotency_key` a `fichas` (índice único filtrado) para sincronización offline sin duplicados. |
| 0017 | 2026-09-08 | Crea `ficha_fotos` (fotos adjuntas a la ficha de anidación). |
| 0018 | 2026-09-17 | Agrega a `cat_uso_nido` los códigos 10 y 13, faltantes según el protocolo oficial (ver `docs/protocolo-captura-lora.md`). |
| 0019 | 2026-09-17 | Siembra `cat_playas` con las 5 playas del protocolo oficial. |
| 0020 | 2026-09-17 | Siembra `cat_especies` con las 5 especies del protocolo oficial (código de lora: `lk`). |
| 0021 | 2026-09-17 | Agrega a `fichas` los campos `protegido` y `compl_div_jun` del protocolo oficial. |
| 0022 | 2026-09-17 | Agrega a `fichas_limpieza` el campo `pasa` del protocolo oficial. |
| 0023 | 2026-09-23 | Corrige en `cat_especies` el nombre científico de la lora (código `lk`) a `Lepidochelys kempii`. |
| 0024 | 2026-09-23 | Ajusta `cat_playas` al alcance confirmado con el equipo de campo: `alt`, `tp`, `mir`, `lp`, `bag`, `mez`. |
| 0025 | 2026-10-27 | Agrega a `cat_especies` la golfina (`lo`, *Lepidochelys olivacea*) y "No identificada" (`ni`). |
| 0026 | 2026-10-27 | Crea `varamientos` (ficha de varamiento NOAA). |
| 0027 | 2026-10-27 | Trigger de `actualizado_en` en `varamientos`. |
| 0028 | 2026-10-27 | Crea `varamiento_etiquetas`, `varamiento_hallazgos` y `varamiento_fotos`. |
| 0029 | 2026-10-27 | Crea `necropsias` (relación 1 a 0/1 con `varamientos`). |
| 0030 | 2026-10-27 | Trigger de `actualizado_en` en `necropsias`. |
| 0031 | 2026-12-01 | Nuevo esquema de roles: agrega `PlayaId` y `Estado` a `identity_usuarios`, renombra el rol `UsuarioNormal` a `Tecnico`, crea los roles `Veterinario`, `Coordinador` y `Jefe`, y crea `solicitudes_traslado`. |
| 0032 | 2026-12-01 | Agrega el estado `EnTraslado` (3) a `identity_usuarios` e índices de pendientes en `solicitudes_traslado` (uno único por usuario). |
| 0033 | 2026-12-01 | Agrega `es_evidencia` a `ficha_fotos` y `varamiento_fotos`; crea `limpieza_fotos` y `necropsia_fotos` (evidencia de la ficha física, issue #82); agrega `idempotency_key` (índice único filtrado) a `fichas_limpieza` y `necropsias`. |
| 0034 | 2026-12-30 | Número de ficha asignado por el servidor (issue #106): crea `contadores_numero_ficha`, agrega `numero_ficha` a `varamientos` y `necropsias` y `numero_ficha_original` a las cuatro tablas, renumbera con formato `PREFIJO-AAAAMMDDNNNN` (ANI, LIM, VAR, NEC), hace obligatoria `fecha_necropsia` (los nulos toman la fecha del varamiento), indexa `fichas_limpieza.ficha_anidacion_id` y amplía `formulo` a 40 caracteres. |
| 0035 | 2026-12-30 | Carga inicial desde `docs/BASE DE DATOS Lora_2025.xlsx`: borra los registros de campo (anidación, limpieza, varamientos y necropsias; conserva cuentas y catálogos) y carga 3,377 anidaciones y 3,330 limpiezas renumeradas, con el número de papel en `numero_ficha_original`. Generada por `carga-inicial/generar_carga_excel_2025.py`. |
| 0036 | 2026-12-30 | Agrega `creado_por` (cuenta que creó el registro) a `fichas`, `fichas_limpieza`, `varamientos` y `necropsias`, con índices filtrados; los registros cargados del Excel quedan en NULL (issue #114). Consulta de registros de prueba en `scripts-manuales/registros_cuentas_demo.sql`. |
