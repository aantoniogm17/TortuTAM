"""Genera la migración de carga inicial a partir del Excel de la temporada 2025.

Lee la hoja "BD Lora 2021" de docs/BASE DE DATOS Lora_2025.xlsx (cada fila es
una anidación y, si tiene fecha de limpieza, su limpieza) y escribe:

- database/migrations/0035_seed_carga_inicial_excel_2025.sql: borra los
  registros de campo (anidaciones, limpiezas, marcas, conteos, varamientos,
  necropsias y sus fotos), conserva cuentas y catálogos, y carga el Excel con
  el número de ficha nuevo (ANI-/LIM-AAAAMMDDNNNN). El número del Excel se
  guarda en numero_ficha_original.
- database/carga-inicial/varadas_excel_2025.csv: las filas de tortugas varadas
  (acción 9/10 o uso final "varada"), que no se cargan como anidación.

Uso (desde la raíz del repositorio):
    py -3 database/carga-inicial/generar_carga_excel_2025.py

No requiere paquetes externos. El script es determinista: con el mismo Excel
genera exactamente la misma migración.
"""

import csv
import datetime
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
EXCEL = RAIZ / 'docs' / 'BASE DE DATOS Lora_2025.xlsx'
HOJA = 'BD Lora 2021'
SALIDA_SQL = RAIZ / 'database' / 'migrations' / '0035_seed_carga_inicial_excel_2025.sql'
SALIDA_VARADAS = RAIZ / 'database' / 'carga-inicial' / 'varadas_excel_2025.csv'

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
NS_REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'

# Columnas de la hoja (índice desde 0, A = 0).
C = dict(
    num=0, pasa=1, protegido=2, compl=3, crias_fugadas=4, numero_ficha=5, playa=6, estaca=7,
    zona=8, fecha=9, especie=10, accion=11, hora_a=12, uso_nido=13, sexo=14, hora_b=15,
    hora_c=16, corral=17, nido=18, huevos_colectados=19, huevos_rotos=20, formulo=22,
    pit_izq=23, pit_izq_nr=24, pit_der=25, pit_der_nr=26,
    marca_izq=27, leyenda_izq=28, marca_izq_nr=29, cic_izq=30, verif_izq=31,
    marca_der=32, leyenda_der=33, marca_der_nr=34, cic_der=35, verif_der=36,
    observaciones=37, posicion=38, tumor1_lugar=39, tumor1_tam=40, tumor2_lugar=41,
    tumor2_tam=42, bio_punta_larga=43, bio_punta_muesca=44, bio_muesca_muesca=45,
    bio_ancho=46, fecha_emergencia=50, fecha_limpieza=52, revisor=53,
    sup_vivas=54, sup_muertas=55, nido_vivas=56, nido_muertas=57, cascarones=59,
    ecl_vivas=61, ecl_muertas=62, fase1=63, fase2=64, fase3_vivas=65, fase3_muertas=66,
    hsda=71, huevos_desconocidos=72, huevos_depredados=73, obs_limpieza=74,
    hormigas=78, raices=79, larvas=80, piedras=81, huellas=82, otros=83, otros_cual=84,
    semidepredado=85, obs_depredacion=86, depredado=87, obs_final=88, uso_final=89,
)

CONTEO = [
    ('superficie_vivas', 'sup_vivas'), ('superficie_muertas', 'sup_muertas'),
    ('nido_vivas', 'nido_vivas'), ('nido_muertas', 'nido_muertas'),
    ('cascarones', 'cascarones'),
    ('eclosionando_vivas', 'ecl_vivas'), ('eclosionando_muertas', 'ecl_muertas'),
    ('no_ecl_fase1', 'fase1'), ('no_ecl_fase2', 'fase2'),
    ('no_ecl_fase3_vivas', 'fase3_vivas'), ('no_ecl_fase3_muertas', 'fase3_muertas'),
    ('sin_desarrollo', 'hsda'),
]

PLAYAS = {'alt', 'tp', 'mir', 'lp', 'bag', 'mez'}
ESPECIES = {'lk', 'cm', 'cc', 'ei', 'dc', 'lo'}
ACCIONES_VARADA = {'9', '10'}
MESES = {'ene': 1, 'feb': 2, 'mar': 3, 'abr': 4, 'may': 5, 'jun': 6,
         'jul': 7, 'ago': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dic': 12}

# ----------------------------------------------------------------- lectura


def indice_columna(ref):
    letras = re.match(r'[A-Z]+', ref).group()
    n = 0
    for ch in letras:
        n = n * 26 + ord(ch) - 64
    return n - 1


def leer_hoja(ruta, nombre_hoja):
    z = zipfile.ZipFile(ruta)
    compartidas = []
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')).iter(NS + 'si'):
            compartidas.append(''.join(t.text or '' for t in si.iter(NS + 't')))
    libro = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    destinos = {r.get('Id'): r.get('Target') for r in rels}
    hoja = next(h for h in libro.iter(NS + 'sheet') if h.get('name') == nombre_hoja)
    destino = destinos[hoja.get(NS_REL + 'id')].lstrip('/')
    ruta_hoja = destino if destino.startswith('xl/') else 'xl/' + destino

    filas = []
    with z.open(ruta_hoja) as f:
        for _, el in ET.iterparse(f):
            if el.tag != NS + 'row':
                continue
            fila = {}
            for c in el.findall(NS + 'c'):
                v = c.find(NS + 'v')
                if v is None:
                    texto = c.find(NS + 'is')
                    valor = ''.join(t.text or '' for t in texto.iter(NS + 't')) if texto is not None else None
                else:
                    valor = compartidas[int(v.text)] if c.get('t') == 's' else v.text
                if valor is not None and valor.strip() != '':
                    fila[indice_columna(c.get('r'))] = valor.strip()
            filas.append((int(el.get('r')), fila))
            el.clear()
    return filas

# ------------------------------------------------------------ conversiones


def txt(fila, campo):
    v = fila.get(C[campo])
    return v.strip() if v else None


def es_numero(v):
    try:
        float(v)
        return True
    except (TypeError, ValueError):
        return False


def fecha(v):
    if v is None:
        return None
    if es_numero(v):
        return datetime.date(1899, 12, 30) + datetime.timedelta(days=int(float(v)))
    m = re.match(r'(\d{1,2})-([a-z]{3})\.?-(\d{2,4})$', v.lower())
    if m:
        anio = int(m.group(3))
        anio = anio + 2000 if anio < 100 else anio
        return datetime.date(anio, MESES[m.group(2)], int(m.group(1)))
    raise ValueError(f'fecha no reconocida: {v!r}')


def hora(v):
    if v is None or not es_numero(v):
        return None
    fraccion = float(v) % 1
    minutos = round(fraccion * 24 * 60) % (24 * 60)
    return f'{minutos // 60:02d}:{minutos % 60:02d}:00'


def entero(v):
    if v is None or not es_numero(v):
        return None
    return int(round(float(v)))


def decimal1(v):
    if v is None or not es_numero(v):
        return None
    n = round(float(v), 1)
    return n if n > 0 else None


def si(v):
    return v is not None and v.lower() in ('s', 'si', 'sí')


def sn(v):
    if v is None:
        return None
    v = v.lower()
    return 'S' if v in ('s', 'si', 'sí') else 'N' if v in ('n', 'no') else None


def coordenadas(texto):
    """Extrae latitud y longitud de observaciones del tipo
    "n: 24° 00' 41.94''  w: 097° 44' 00.99''" o "n: 24° 03.387'  w: 097° 43.027'"."""
    if not texto:
        return None, None
    m = re.search(r'\bn\s*:\s*(.+?)\bw\s*:\s*(.+)', texto, re.IGNORECASE)
    if not m:
        return None, None

    def grados(parte):
        numeros = re.findall(r'\d+(?:\.\d+)?', parte)[:3]
        if not numeros:
            return None
        valores = [float(x) for x in numeros] + [0, 0]
        return valores[0] + valores[1] / 60 + valores[2] / 3600

    lat, lng = grados(m.group(1)), grados(m.group(2))
    if lat is None or lng is None or not (17 <= lat <= 27) or not (95 <= lng <= 99):
        return None, None
    return round(lat, 6), round(-lng, 6)

# ------------------------------------------------------------------- SQL


def sql(v):
    if v is None:
        return 'NULL'
    if isinstance(v, bool):
        return '1' if v else '0'
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, datetime.date):
        return f"'{v.isoformat()}'"
    return "N'" + str(v).replace("'", "''") + "'"


def bloques_insert(encabezado, columnas, filas, cola, tam=500):
    salida = []
    for i in range(0, len(filas), tam):
        valores = ',\n'.join('    (' + ', '.join(sql(x) for x in f) + ')' for f in filas[i:i + tam])
        salida.append(f'{encabezado}\nSELECT {cola[0]}\nFROM (VALUES\n{valores}\n) AS v ({", ".join(columnas)})\n{cola[1]};\n')
    return '\n'.join(salida)

# --------------------------------------------------------------- proceso


def main():
    filas = leer_hoja(EXCEL, HOJA)
    encabezado = filas[0][1]
    assert encabezado.get(C['numero_ficha'], '').lower().startswith('n'), 'la columna F debe ser "núm. ficha"'
    assert encabezado.get(C['fecha_limpieza'], '').lower().startswith('fecha de limpieza'), 'la columna BA debe ser "fecha de limpieza"'

    anidaciones, varadas, descartadas = [], [], []
    for numero_fila, f in filas[1:]:
        if not es_numero(f.get(C['fecha'])):
            # Las filas de plantilla solo traen el consecutivo y fórmulas; se
            # reportan únicamente las que tienen datos de captura.
            if f.get(C['numero_ficha']) or f.get(C['playa']) or f.get(C['especie']):
                descartadas.append((numero_fila, 'sin fecha de observación válida'))
            continue
        accion = txt(f, 'accion')
        if accion in ACCIONES_VARADA or (txt(f, 'uso_final') or '').lower() == 'varada':
            varadas.append((numero_fila, f))
            continue
        anidaciones.append((numero_fila, f))

    errores = []
    fichas, limpiezas, conteos, marcas = [], [], [], []

    def clave_orden(item):
        numero_fila, f = item
        original = txt(f, 'numero_ficha')
        return (fecha(txt(f, 'fecha')), entero(original) if es_numero(original) else 10 ** 9, numero_fila)

    anidaciones.sort(key=clave_orden)
    consecutivo = defaultdict(int)

    registros = []
    for numero_fila, f in anidaciones:
        fecha_ficha = fecha(txt(f, 'fecha'))
        consecutivo[('ANI', fecha_ficha)] += 1
        numero = f"ANI-{fecha_ficha:%Y%m%d}{consecutivo[('ANI', fecha_ficha)]:04d}"
        registros.append((numero_fila, f, numero, fecha_ficha))

    for numero_fila, f, numero, fecha_ficha in registros:
        playa = (txt(f, 'playa') or '').lower()
        especie = (txt(f, 'especie') or '').lower() or None
        if playa not in PLAYAS:
            errores.append(f'fila {numero_fila}: playa desconocida {playa!r}')
        if especie and especie not in ESPECIES:
            errores.append(f'fila {numero_fila}: especie desconocida {especie!r}')
        sexo = {'h': 'H', 'm': 'M', 'nd': 'ND'}.get((txt(f, 'sexo') or '').lower())
        posicion = entero(txt(f, 'posicion'))
        compl = (txt(f, 'compl') or '').lower() or None
        if compl not in (None, 'c', 'd', 'j'):
            errores.append(f'fila {numero_fila}: compl/div/junt desconocido {compl!r}')

        extras = []
        for n in (1, 2):
            lugar, tam = txt(f, f'tumor{n}_lugar'), txt(f, f'tumor{n}_tam')
            if lugar or tam:
                extras.append(f'Tumor {n}: {lugar or "sin lugar"}' + (f' (tamaño {tam})' if tam else ''))
        if txt(f, 'crias_fugadas'):
            extras.append(f'Crías fugadas: {txt(f, "crias_fugadas")}')
        observaciones = ' | '.join(x for x in [txt(f, 'observaciones')] + extras if x) or None
        tumores = bool(txt(f, 'tumor1_lugar') or txt(f, 'tumor2_lugar') or txt(f, 'tumor1_tam') or txt(f, 'tumor2_tam'))
        lat, lng = coordenadas(txt(f, 'observaciones'))

        fichas.append((
            numero, txt(f, 'numero_ficha'), playa, txt(f, 'estaca'), txt(f, 'zona'), fecha_ficha, especie, sexo,
            entero(txt(f, 'accion')), hora(txt(f, 'hora_a')), hora(txt(f, 'hora_b')), hora(txt(f, 'hora_c')),
            entero(txt(f, 'uso_nido')), txt(f, 'corral'), txt(f, 'nido'),
            entero(txt(f, 'huevos_colectados')), entero(txt(f, 'huevos_rotos')),
            posicion if posicion in (1, 2, 3, 4) else None, lat, lng, txt(f, 'formulo'), observaciones,
            tumores, decimal1(txt(f, 'bio_punta_larga')), decimal1(txt(f, 'bio_punta_muesca')),
            decimal1(txt(f, 'bio_muesca_muesca')), decimal1(txt(f, 'bio_ancho')),
            (txt(f, 'protegido') or '').lower() or None, compl,
        ))

        for aleta, pit, pit_nr, marca, leyenda, marca_nr, cic, verif in (
            ('izquierda', 'pit_izq', 'pit_izq_nr', 'marca_izq', 'leyenda_izq', 'marca_izq_nr', 'cic_izq', 'verif_izq'),
            ('derecha', 'pit_der', 'pit_der_nr', 'marca_der', 'leyenda_der', 'marca_der_nr', 'cic_der', 'verif_der'),
        ):
            if txt(f, pit) or txt(f, marca):
                nr = (txt(f, marca_nr) or txt(f, pit_nr) or '').upper() or None
                marcas.append((numero, aleta, txt(f, pit), txt(f, marca), txt(f, leyenda),
                               nr if nr in ('N', 'R') else None, si(txt(f, cic)), si(txt(f, verif))))

    # Limpiezas: una por anidación con fecha de limpieza.
    con_limpieza = []
    for numero_fila, f, numero, fecha_ficha in registros:
        if txt(f, 'fecha_limpieza'):
            con_limpieza.append((fecha(txt(f, 'fecha_limpieza')), fecha_ficha, numero, numero_fila, f))
    con_limpieza.sort(key=lambda x: (x[0], x[1], x[2]))
    ficha_por_numero = {x[0]: x for x in fichas}
    for fecha_limp, fecha_ficha, numero_ani, numero_fila, f in con_limpieza:
        if fecha_limp < fecha_ficha:
            errores.append(f'fila {numero_fila}: la limpieza es anterior a la anidación')
        consecutivo[('LIM', fecha_limp)] += 1
        numero = f"LIM-{fecha_limp:%Y%m%d}{consecutivo[('LIM', fecha_limp)]:04d}"
        ani = ficha_por_numero[numero_ani]

        notas = []
        for etiqueta, campo in (('', 'obs_limpieza'), ('Otros', 'otros_cual'), ('', 'obs_final')):
            if txt(f, campo):
                notas.append((etiqueta + ': ' if etiqueta else '') + txt(f, campo))
        if si(txt(f, 'semidepredado')):
            notas.append('Semidepredado' + (f': {txt(f, "obs_depredacion")}' if txt(f, 'obs_depredacion') else ''))
        elif txt(f, 'obs_depredacion'):
            notas.append(f'Depredación: {txt(f, "obs_depredacion")}')
        if si(txt(f, 'depredado')):
            notas.append('Depredado')
        if entero(txt(f, 'huevos_depredados')):
            notas.append(f'Huevos depredados: {entero(txt(f, "huevos_depredados"))}')
        if entero(txt(f, 'huevos_desconocidos')):
            notas.append(f'Huevos desconocidos (no pasa): {entero(txt(f, "huevos_desconocidos"))}')

        pasa = {'no': 'n', 'n': 'n', 's': 's', 'si': 's', 'd': 'd'}.get((txt(f, 'pasa') or '').lower())
        limpiezas.append((
            numero, numero_ani, ani[2], txt(f, 'corral'), txt(f, 'nido'),
            fecha(txt(f, 'fecha_emergencia')), fecha_limp, ani[6], ani[12], txt(f, 'revisor'),
            ani[18], ani[19],
            sn(txt(f, 'hormigas')), sn(txt(f, 'raices')), sn(txt(f, 'larvas')), sn(txt(f, 'piedras')),
            sn(txt(f, 'huellas')), sn(txt(f, 'otros')), ' | '.join(notas) or None, pasa,
        ))
        for categoria, campo in CONTEO:
            total = entero(txt(f, campo))
            if total is not None:
                conteos.append((numero, categoria, total))

    # Validaciones de longitud contra el esquema.
    for nombre, indice, maximo, datos in (
        ('estaca', 3, 20, fichas), ('zona', 4, 40, fichas), ('corral', 13, 20, fichas),
        ('numero_nido', 14, 20, fichas), ('formulo', 20, 40, fichas),
        ('formulo limpieza', 9, 40, limpiezas), ('pit', 2, 30, marcas), ('marca', 3, 30, marcas),
        ('leyenda', 4, 80, marcas),
    ):
        for fila in datos:
            if fila[indice] and len(str(fila[indice])) > maximo:
                errores.append(f'{nombre} excede {maximo} caracteres: {fila[indice]!r}')
    if max(consecutivo.values()) > 9999:
        errores.append('un día supera 9,999 registros')

    if errores:
        print('No se generó la migración. Errores:', *errores, sep='\n  ')
        sys.exit(1)

    escribir_sql(fichas, limpiezas, conteos, marcas, consecutivo)
    escribir_varadas(varadas)

    con_coordenadas = sum(1 for x in fichas if x[18] is not None)
    print(f'Anidaciones: {len(fichas)} (con coordenadas: {con_coordenadas})')
    print(f'Limpiezas: {len(limpiezas)}  Conteos: {len(conteos)}  Marcas: {len(marcas)}')
    print(f'Varadas excluidas: {len(varadas)} -> {SALIDA_VARADAS.relative_to(RAIZ)}')
    print(f'Filas descartadas: {len(descartadas)} {descartadas}')
    print(f'Números de ficha originales repetidos: {sum(1 for _, n in Counter(x[1] for x in fichas if x[1]).items() if n > 1)}')
    print(f'Anidaciones sin número original: {sum(1 for x in fichas if not x[1])}')


def escribir_sql(fichas, limpiezas, conteos, marcas, consecutivo):
    partes = [f"""-- Migración: 0035
-- Fecha: 2026-12-30
-- Cambio: carga inicial de la temporada 2025 desde el Excel
-- "docs/BASE DE DATOS Lora_2025.xlsx" (hoja "{HOJA}"), issue #106.
-- Generada por database/carga-inicial/generar_carga_excel_2025.py; no se
-- edita a mano: si cambia el Excel, se corrige el script y se genera una
-- migración nueva.
--
-- Borra los registros de campo (anidaciones con sus marcas y fotos,
-- limpiezas con sus conteos y fotos, varamientos con sus etiquetas,
-- hallazgos, fotos y necropsias) y los contadores de número de ficha.
-- Conserva cuentas, roles y catálogos. Después carga {len(fichas)} anidaciones,
-- {len(limpiezas)} limpiezas, {len(conteos)} conteos y {len(marcas)} marcas con el número de
-- ficha nuevo; el número del Excel queda en numero_ficha_original. Las
-- tortugas varadas del Excel no se cargan (ver
-- database/carga-inicial/varadas_excel_2025.csv).
-- Todo corre en una sola transacción: si algo falla, no se aplica nada.

SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRANSACTION;

DELETE FROM varamientos;
DELETE FROM fichas_limpieza;
DELETE FROM fichas;
DELETE FROM contadores_numero_ficha;

DBCC CHECKIDENT ('fichas', RESEED, 0) WITH NO_INFOMSGS;
DBCC CHECKIDENT ('fichas_limpieza', RESEED, 0) WITH NO_INFOMSGS;
DBCC CHECKIDENT ('limpieza_conteos', RESEED, 0) WITH NO_INFOMSGS;
DBCC CHECKIDENT ('marcas', RESEED, 0) WITH NO_INFOMSGS;
DBCC CHECKIDENT ('varamientos', RESEED, 0) WITH NO_INFOMSGS;
DBCC CHECKIDENT ('necropsias', RESEED, 0) WITH NO_INFOMSGS;
"""]

    cols_f = ['numero_ficha', 'numero_ficha_original', 'playa', 'estaca', 'zona', 'fecha', 'especie_codigo', 'sexo',
              'accion_codigo', 'hora_a', 'hora_b_colecta', 'hora_c_siembra', 'uso_nido_codigo', 'corral',
              'numero_nido', 'huevos_colectados', 'huevos_rotos', 'posicion_codigo', 'latitud', 'longitud',
              'formulo', 'observaciones', 'tumores_presentes', 'bio_muesca_punta_larga_cm',
              'bio_punta_muesca_cm', 'bio_muesca_muesca_cm', 'bio_ancho_cm', 'protegido', 'compl_div_jun']
    destino_f = [c if c != 'playa' else 'playa_id' for c in cols_f]
    seleccion_f = ', '.join(
        'p.id' if c == 'playa' else
        f'CAST(v.{c} AS TIME)' if c.startswith('hora') else
        f'CAST(v.{c} AS DATE)' if c == 'fecha' else
        f'CAST(v.{c} AS BIT)' if c == 'tumores_presentes' else
        f'v.{c}' for c in cols_f)
    partes.append('-- Anidaciones\n' + bloques_insert(
        f'INSERT INTO fichas ({", ".join(destino_f)})', cols_f, fichas,
        (seleccion_f, 'JOIN cat_playas p ON p.codigo = v.playa')))

    cols_m = ['ficha', 'aleta', 'pit', 'marca', 'leyenda', 'nueva_o_recap', 'cicatriz_marca', 'verifico']
    partes.append('-- Marcas\n' + bloques_insert(
        'INSERT INTO marcas (ficha_id, aleta, pit, marca, leyenda, nueva_o_recap, cicatriz_marca, verifico)',
        cols_m, marcas,
        ('f.id, v.aleta, v.pit, v.marca, v.leyenda, v.nueva_o_recap, CAST(v.cicatriz_marca AS BIT), CAST(v.verifico AS BIT)',
         'JOIN fichas f ON f.numero_ficha = v.ficha')))

    cols_l = ['numero_ficha', 'ficha', 'playa', 'corral', 'nido', 'fecha_primera_emergencia', 'fecha_limpieza',
              'especie_codigo', 'uso_nido_codigo', 'formulo', 'latitud', 'longitud', 'hormigas', 'raices',
              'larvas', 'piedras', 'huellas', 'otros', 'otros_detalle', 'pasa']
    partes.append('-- Limpiezas\n' + bloques_insert(
        'INSERT INTO fichas_limpieza (numero_ficha, ficha_anidacion_id, playa_id, corral, nido, '
        'fecha_primera_emergencia, fecha_limpieza, especie_codigo, uso_nido_codigo, formulo, latitud, longitud, '
        'hormigas, raices, larvas, piedras, huellas, otros, otros_detalle, pasa)',
        cols_l, limpiezas,
        ('v.numero_ficha, f.id, p.id, v.corral, v.nido, CAST(v.fecha_primera_emergencia AS DATE), '
         'CAST(v.fecha_limpieza AS DATE), v.especie_codigo, v.uso_nido_codigo, v.formulo, v.latitud, v.longitud, '
         'v.hormigas, v.raices, v.larvas, v.piedras, v.huellas, v.otros, v.otros_detalle, v.pasa',
         'JOIN fichas f ON f.numero_ficha = v.ficha\nJOIN cat_playas p ON p.codigo = v.playa')))

    partes.append('-- Conteos de la limpieza\n' + bloques_insert(
        'INSERT INTO limpieza_conteos (ficha_limpieza_id, categoria_codigo, total)',
        ['limpieza', 'categoria', 'total'], conteos,
        ('l.id, v.categoria, v.total', 'JOIN fichas_limpieza l ON l.numero_ficha = v.limpieza'), tam=1000))

    contadores = sorted((t, fch, n) for (t, fch), n in consecutivo.items())
    partes.append('-- Contadores en el último consecutivo usado\n' + bloques_insert(
        'INSERT INTO contadores_numero_ficha (tipo, fecha, ultimo)', ['tipo', 'fecha', 'ultimo'], contadores,
        ('v.tipo, CAST(v.fecha AS DATE), v.ultimo', ''), tam=1000))

    partes.append(f"""-- Verificación: si algún registro no entró (playa o ficha sin coincidencia),
-- se revierte toda la carga.
IF (SELECT COUNT(*) FROM fichas) <> {len(fichas)}
    THROW 50001, 'Carga inicial: el número de anidaciones no coincide.', 1;
IF (SELECT COUNT(*) FROM fichas_limpieza) <> {len(limpiezas)}
    THROW 50002, 'Carga inicial: el número de limpiezas no coincide.', 1;
IF (SELECT COUNT(*) FROM limpieza_conteos) <> {len(conteos)}
    THROW 50003, 'Carga inicial: el número de conteos no coincide.', 1;
IF (SELECT COUNT(*) FROM marcas) <> {len(marcas)}
    THROW 50004, 'Carga inicial: el número de marcas no coincide.', 1;

COMMIT TRANSACTION;
""")
    SALIDA_SQL.write_text('\n'.join(partes), encoding='utf-8')


def escribir_varadas(varadas):
    with SALIDA_VARADAS.open('w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f)
        w.writerow(['fila_excel', 'num', 'numero_ficha', 'fecha', 'playa', 'especie', 'accion', 'uso_final',
                    'sexo', 'formulo', 'observaciones'])
        for numero_fila, r in varadas:
            fch = fecha(txt(r, 'fecha'))
            w.writerow([numero_fila, txt(r, 'num'), txt(r, 'numero_ficha'), fch.isoformat() if fch else '',
                        txt(r, 'playa'), txt(r, 'especie'),
                        {'9': 'varada viva', '10': 'varada muerta'}.get(txt(r, 'accion'), txt(r, 'accion')),
                        txt(r, 'uso_final'), txt(r, 'sexo'), txt(r, 'formulo'), txt(r, 'observaciones')])


if __name__ == '__main__':
    main()
