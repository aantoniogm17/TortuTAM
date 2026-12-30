# Carga inicial desde el Excel 2025

`generar_carga_excel_2025.py` lee la hoja "BD Lora 2021" de `docs/BASE DE DATOS Lora_2025.xlsx` y genera:

- `database/migrations/0035_seed_carga_inicial_excel_2025.sql`: migración que borra los registros de campo y carga anidaciones, marcas, limpiezas y conteos con número nuevo (`ANI-AAAAMMDDNNNN` / `LIM-AAAAMMDDNNNN`). El número de la ficha de papel queda en `numero_ficha_original`.
- `varadas_excel_2025.csv`: las 48 filas marcadas como varada (acción 9 o 10, o uso final "varada"), que no se cargan.

Sin dependencias externas; se ejecuta desde la raíz del repositorio:

```
py -3 database/carga-inicial/generar_carga_excel_2025.py
```

## Criterios

- Cada fila del Excel con número, playa o especie es una anidación con su limpieza (si tiene fecha de limpieza).
- Numeración ANI por fecha de anidación y luego por número original; LIM por fecha de limpieza y luego por fecha de anidación.
- Las coordenadas solo existen en las observaciones de 426 fichas; el resto queda sin ubicación.
- Tumores y crías fugadas se agregan a observaciones.

DbUp aplica la migración 0035 una sola vez por base de datos; si se regenera el archivo después de aplicada, no se vuelve a ejecutar. Para otra recarga, crear una migración nueva.
