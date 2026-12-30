/*
  Logica del formulario "Nueva limpieza" (subvista #sub-limpieza-nueva,
  issue #13). Depende de js/api.js (window.TortuTAM.api) y js/catalogos.js
  (window.TortuTAM.catalogos), que deben cargarse antes.

  A diferencia de "Nueva ficha", aqui el GPS es siempre obligatorio (no solo
  cuando hay PIT), asi que se valida sin condicion antes de enviar.

  No hay modo de edicion: el contrato de la API solo define POST /api/limpiezas
  (crear). Al guardar con exito, si js/limpiezas.js ya expuso
  window.TortuTAM.limpiezas.refrescar (definido cuando la subvista de listado
  se activo al menos una vez), se llama para que el listado quede al dia sin
  acoplar ambos archivos directamente.

  Cola offline (issue #15, ver js/sync-queue.js): si el POST falla por falta
  de conexion, la limpieza se encola en IndexedDB y se muestra un aviso de
  "guardado, pendiente de sincronizar" en vez del banner de error; los
  errores reales del servidor (datos invalidos, etc.) siguen mostrando el
  banner de error como antes. La cola reenvia el mismo Idempotency-Key en
  cada reintento y, ademas, un 409 significa que numero_ficha ya se habia
  sincronizado antes.

  La foto de la ficha fisica (evidencia, issue #82) es obligatoria: se
  sube despues de crear la limpieza con POST /api/limpiezas/{id}/fotos?evidencia=true,
  o viaja en la cola offline en el campo "evidencias".
*/
(function(){
  var form = document.getElementById('limpiezaForm');
  if(!form) return;

  var api = window.TortuTAM && window.TortuTAM.api;
  var catalogos = window.TortuTAM && window.TortuTAM.catalogos;

  function val(id){
    var el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }

  function numOrNull(str){
    if(str === null || str === undefined || str === ''){ return null; }
    var n = Number(str);
    return isNaN(n) ? null : n;
  }

  function escapeHtml(str){
    return String(str).replace(/[&<>"']/g, function(ch){
      return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch];
    });
  }

  /* ---------------- Catalogos (playa, especie, uso de nido) ---------------- */

  var PREFERIDOS = {
    l_playa: function(){ return U.playaPorDefecto(); },
    l_especie: function(){ return 'lk'; },
    l_uso_nido: function(){ return 1; }
  };

  function aplicarDefaults(){
    var fecha = document.getElementById('l_fecha_limpieza');
    if(!fecha.value){ fecha.value = U.hoyIso(); }
    Object.keys(PREFERIDOS).forEach(function(id){
      U.seleccionarPorDefecto(document.getElementById(id), PREFERIDOS[id]());
    });
  }

  function llenarSelect(select, promesa, mapFn, textoVacio){
    if(!select || !promesa) return;
    select.disabled = true;
    select.innerHTML = '<option value="">Cargando...</option>';
    promesa.then(function(items){
      var opciones = '<option value="">' + escapeHtml(textoVacio) + '</option>';
      (items || []).forEach(function(item){
        var mapped = mapFn(item);
        opciones += '<option value="' + escapeHtml(mapped.value) + '">' + escapeHtml(mapped.label) + '</option>';
      });
      select.innerHTML = opciones;
      select.disabled = false;
      U.seleccionarPorDefecto(select, PREFERIDOS[select.id]());
    }).catch(function(){
      select.innerHTML = '<option value="">No se pudieron cargar las opciones</option>';
      select.disabled = false;
    });
  }

  function cargarCatalogos(){
    if(!catalogos){
      ['l_playa','l_especie','l_uso_nido'].forEach(function(id){
        var select = document.getElementById(id);
        if(select){ select.innerHTML = '<option value="">No se pudo conectar con la API</option>'; select.disabled = true; }
      });
      return;
    }
    llenarSelect(document.getElementById('l_playa'), catalogos.getPlayas(), function(p){
      return { value: p.id, label: p.nombre };
    }, 'Selecciona una playa');

    llenarSelect(document.getElementById('l_especie'), catalogos.getEspecies(), function(e){
      return { value: e.codigo, label: e.nombreComun };
    }, 'Selecciona una especie');

    llenarSelect(document.getElementById('l_uso_nido'), catalogos.getUsoNido(), function(u){
      return { value: u.codigo, label: u.descripcion };
    }, '—');
  }

  /* ---------------- Tabla de conteo (categorias desde la API) ---------------- */

  var conteoTableBody = document.getElementById('conteoTableBody');
  var categoriasCargadas = [];

  var ETIQUETAS_CAMPO = {
    normales: 'Normales',
    albina: 'Albina',
    deforme: 'Deforme',
    albinasDeformes: 'Albinas y deformes',
    total: 'Total'
  };

  function crearInputConteo(cat, campo){
    var input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.step = '1';
    input.inputMode = 'numeric';
    input.dataset.field = campo;
    input.className = 'conteo-input';
    input.setAttribute('aria-label', (cat.descripcion || cat.codigo) + ' - ' + ETIQUETAS_CAMPO[campo]);
    return input;
  }

  function wireAutoTotal(tr){
    var totalInput = tr.querySelector('input[data-field="total"]');
    var sumInputs = Array.prototype.slice.call(
      tr.querySelectorAll('input[data-field="normales"], input[data-field="albina"], input[data-field="deforme"], input[data-field="albinasDeformes"]')
    );
    if(!totalInput || !sumInputs.length) return;

    totalInput.addEventListener('input', function(){
      totalInput.dataset.manual = totalInput.value === '' ? '' : '1';
    });

    sumInputs.forEach(function(input){
      input.addEventListener('input', function(){
        if(totalInput.dataset.manual === '1') return;
        var algunoConValor = false;
        var suma = sumInputs.reduce(function(acc, i){
          if(i.value !== ''){ algunoConValor = true; }
          var n = Number(i.value);
          return acc + (i.value !== '' && !isNaN(n) ? n : 0);
        }, 0);
        totalInput.value = algunoConValor ? String(suma) : '';
      });
    });
  }

  function construirFilaConteo(cat){
    var tr = document.createElement('tr');
    tr.dataset.categoria = cat.codigo;

    /* El flex va en un div interno: con display:flex en el <td> la celda
       deja de comportarse como celda y las filas se desalinean. */
    var tdNombre = document.createElement('td');
    var nombre = document.createElement('div');
    nombre.className = 'cat-name';
    /* "Crías eclosionando · Muertas": lo que cambia de fila a fila
       ("Muertas") es el título y lo que se repite ("Crías eclosionando")
       queda como subtítulo debajo. */
    var descripcion = cat.descripcion || cat.codigo;
    var partes = String(descripcion).split(' · ');
    var titulo = document.createElement('span');
    titulo.className = 'cat-titulo';
    titulo.textContent = partes.length > 1 ? partes.slice(1).join(' · ') : descripcion;
    nombre.appendChild(titulo);
    if(partes.length > 1){
      var subtitulo = document.createElement('span');
      subtitulo.className = 'cat-subtitulo';
      subtitulo.textContent = partes[0];
      nombre.appendChild(subtitulo);
    }
    if(cat.soloTotal){
      var nota = document.createElement('span');
      nota.className = 'cat-note';
      nota.textContent = 'Solo total';
      nombre.appendChild(nota);
    }
    tdNombre.appendChild(nombre);
    tr.appendChild(tdNombre);

    ['normales', 'albina', 'deforme', 'albinasDeformes'].forEach(function(campo){
      var td = document.createElement('td');
      if(cat.soloTotal){
        td.className = 'cell-na';
        td.innerHTML = '<span class="sr-only">No aplica</span><span aria-hidden="true">—</span>';
      }else{
        td.appendChild(crearInputConteo(cat, campo));
      }
      tr.appendChild(td);
    });

    var tdTotal = document.createElement('td');
    tdTotal.appendChild(crearInputConteo(cat, 'total'));
    tr.appendChild(tdTotal);

    wireAutoTotal(tr);
    return tr;
  }

  function renderConteoTabla(categorias){
    categoriasCargadas = categorias || [];
    conteoTableBody.innerHTML = '';
    if(!categoriasCargadas.length){
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'cell-na';
      td.textContent = 'No se pudieron cargar las categorías de conteo.';
      tr.appendChild(td);
      conteoTableBody.appendChild(tr);
      return;
    }
    categoriasCargadas.forEach(function(cat){
      conteoTableBody.appendChild(construirFilaConteo(cat));
    });
  }

  function cargarCategoriasConteo(){
    if(!catalogos){
      renderConteoTabla([]);
      return;
    }
    catalogos.getCategoriasConteo().then(function(categorias){
      renderConteoTabla(categorias);
    }).catch(function(){
      renderConteoTabla([]);
    });
  }

  function buildConteos(){
    var filas = Array.prototype.slice.call(conteoTableBody.querySelectorAll('tr[data-categoria]'));
    return filas.map(function(tr){
      function campo(nombre){
        var input = tr.querySelector('input[data-field="' + nombre + '"]');
        return input ? numOrNull(input.value) : null;
      }
      return {
        categoriaCodigo: tr.dataset.categoria,
        normales: campo('normales'),
        albina: campo('albina'),
        deforme: campo('deforme'),
        albinasDeformes: campo('albinasDeformes'),
        total: campo('total')
      };
    });
  }

  function resetConteoManualFlags(){
    Array.prototype.forEach.call(conteoTableBody.querySelectorAll('input[data-field="total"]'), function(input){
      input.dataset.manual = '';
    });
  }

  /* ---------------- Condiciones del nido (chips Si/No) ---------------- */

  function radioVal(nombre){
    var marcado = form.querySelector('input[type="radio"][name="' + nombre + '"]:checked');
    return marcado ? marcado.value : '';
  }

  function setRadio(nombre, valor){
    Array.prototype.forEach.call(form.querySelectorAll('input[type="radio"][name="' + nombre + '"]'), function(r){
      r.checked = valor !== '' && r.value === valor;
    });
  }

  var condiciones = ['l_hormigas','l_raices','l_larvas','l_piedras','l_huellas','l_otros'];

  var radiosPrevios = {};

  function resetChips(){
    condiciones.forEach(function(nombre){
      setRadio(nombre, '');
      radiosPrevios[nombre] = '';
    });
  }

  condiciones.forEach(function(nombre){
    Array.prototype.forEach.call(form.querySelectorAll('input[type="radio"][name="' + nombre + '"]'), function(r){
      r.addEventListener('click', function(){
        if(radiosPrevios[nombre] === r.value){
          r.checked = false;
          radiosPrevios[nombre] = '';
        } else {
          radiosPrevios[nombre] = r.value;
        }
      });
    });
  });

  /* ---------------- Vinculo con la ficha de anidacion ---------------- */

  /* "Ficha de anidación" (issues #78 y #106): obligatoria. Al escribir el
     número (nuevo o el original de la ficha de papel, con o sin guion) se
     busca la ficha y se llenan playa, corral, nido, especie, uso de nido y
     ubicación; esos campos quedan bloqueados mientras esté vinculada.
     Para trabajar sin señal, el dispositivo guarda las anidaciones de su
     playa que aún no tienen limpieza y busca primero ahí. El "No. de
     ficha" de la limpieza lo asigna el servidor. */
  var fichaAnidacionInput = document.getElementById('l_ficha_anidacion');
  var fichaAnidacionHint = document.getElementById('l_fichaAnidacionHint');
  var fichaIdInput = document.getElementById('l_ficha_id');
  var TEXTO_FICHA_DEFECTO = fichaAnidacionHint ? fichaAnidacionHint.textContent : '';
  var busquedaFicha = 0;

  function camposAutollenado(){
    return Array.prototype.slice.call(form.querySelectorAll('[data-autollenado]'));
  }

  function bloquearCampo(el, bloquear){
    if(el.tagName === 'SELECT'){ el.disabled = bloquear; }
    else { el.readOnly = bloquear; }
    el.classList.toggle('is-autollenado', bloquear);
  }

  function setFichaHint(texto, tipo){
    if(!fichaAnidacionHint) return;
    fichaAnidacionHint.textContent = texto;
    fichaAnidacionHint.className = 'hint' + (tipo ? ' is-' + tipo : '');
  }

  function limpiarFichaEncontrada(){
    if(fichaIdInput){ fichaIdInput.value = ''; }
    /* Lo que vino de otra ficha se borra para no guardar datos de un nido
       distinto; lo capturado a mano (sin bloqueo) se respeta. */
    camposAutollenado().forEach(function(el){
      if(el.classList.contains('is-autollenado')){
        el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      bloquearCampo(el, false);
    });
    var btnUbicacion = document.getElementById('l_locateBtn');
    if(btnUbicacion){ btnUbicacion.disabled = false; }
    setFichaHint(TEXTO_FICHA_DEFECTO);
  }

  function asignar(id, valor){
    var el = document.getElementById(id);
    if(!el || valor === null || valor === undefined || valor === '') return false;
    el.value = String(valor);
    if(el.value !== String(valor)) return false; /* opción inexistente en un select */
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    bloquearCampo(el, true);
    return true;
  }

  function aplicarFichaAnidacion(detalle, limpiezasPrevias){
    if(fichaIdInput){ fichaIdInput.value = detalle.id; }
    asignar('l_playa', detalle.playaId);
    asignar('l_corral', detalle.corral);
    asignar('l_nido', detalle.numeroNido);
    asignar('l_especie', detalle.especieCodigo);
    asignar('l_uso_nido', detalle.usoNidoCodigo);
    var conUbicacion = asignar('l_lat', detalle.latitud) & asignar('l_lng', detalle.longitud);
    if(conUbicacion){
      var btnUbicacion = document.getElementById('l_locateBtn');
      if(btnUbicacion){ btnUbicacion.disabled = true; }
      clearFieldError('l_lat');
      clearFieldError('l_lng');
      setGeoStatus('Ubicación tomada de la ficha de anidación.', 'ok');
    }
    var aviso = limpiezasPrevias && limpiezasPrevias.length
      ? ' Atención: esta anidación ya tiene ' + (limpiezasPrevias.length === 1 ? 'la limpieza ' : 'las limpiezas ') +
        limpiezasPrevias.map(function(l){ return l.numeroFicha; }).join(', ') + '; revisa que no sea un registro repetido.'
      : '';
    setFichaHint('Ficha ' + detalle.numeroFicha + ' vinculada; los datos del nido se tomaron de ella.' +
      (conUbicacion ? '' : ' No tiene ubicación registrada: captúrala abajo.') + aviso, aviso ? 'aviso' : 'ok');
  }

  var CLAVE_CACHE_ANIDACIONES = 'tortutam_anidaciones_sin_limpieza';

  function normalizarNumero(texto){
    return String(texto || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  /* Coincide con el número nuevo (con o sin prefijo "ANI") o con el
     número original de la ficha de papel. */
  function coincideNumero(ficha, buscado){
    var nuevo = normalizarNumero(ficha.numeroFicha);
    return nuevo === buscado || nuevo === 'ANI' + buscado ||
      (!!ficha.numeroFichaOriginal && normalizarNumero(ficha.numeroFichaOriginal) === buscado);
  }

  function leerCacheAnidaciones(){
    try{
      var datos = JSON.parse(localStorage.getItem(CLAVE_CACHE_ANIDACIONES) || 'null');
      return datos && Array.isArray(datos.elementos) ? datos : null;
    }catch(e){ return null; }
  }

  function guardarCacheAnidaciones(elementos){
    try{
      localStorage.setItem(CLAVE_CACHE_ANIDACIONES, JSON.stringify({ actualizado: new Date().toISOString(), elementos: elementos }));
    }catch(e){ /* sin espacio: la búsqueda en línea sigue funcionando */ }
  }

  function quitarDeCacheAnidaciones(fichaId){
    var cache = leerCacheAnidaciones();
    if(!cache || !fichaId) return;
    guardarCacheAnidaciones(cache.elementos.filter(function(f){ return f.id !== fichaId; }));
  }

  function actualizarCacheAnidaciones(){
    if(!api || !api.listarAnidacionesSinLimpieza || !navigator.onLine) return;
    var token = null;
    try{ token = localStorage.getItem('tortutam_token'); }catch(e){}
    if(!token) return;
    api.listarAnidacionesSinLimpieza().then(function(elementos){
      if(Array.isArray(elementos)){ guardarCacheAnidaciones(elementos); }
    }).catch(function(){ /* se reintenta al volver la señal */ });
  }

  function buscarFichaAnidacion(){
    var numero = fichaAnidacionInput.value.trim();
    var buscado = normalizarNumero(numero);
    limpiarFichaEncontrada();
    if(!buscado) return;
    var turno = ++busquedaFicha;

    var cache = leerCacheAnidaciones();
    var enCache = cache ? cache.elementos.filter(function(f){ return coincideNumero(f, buscado); }) : [];
    if(enCache.length === 1){
      aplicarFichaAnidacion(enCache[0]);
      return;
    }

    if(!api || !navigator.onLine){
      setFichaHint('No está entre las fichas de anidación guardadas en este dispositivo (solo se guardan las que aún no tienen limpieza). Revisa el número o conéctate para buscarla.', 'error');
      return;
    }

    setFichaHint('Buscando ficha…');
    api.listarFichas({ numeroFicha: numero, page: 1, pageSize: 10 }).then(function(resp){
      if(turno !== busquedaFicha) return null;
      var elementos = (resp && resp.elementos) || [];
      var exacto = elementos.filter(function(f){ return coincideNumero(f, buscado); });
      if(exacto.length !== 1){
        setFichaHint(exacto.length > 1
          ? 'Hay varias fichas con ese número original; escribe el número nuevo (ANI-…).'
          : 'No se encontró una ficha de anidación con ese número.', 'error');
        return null;
      }
      var encontrada = exacto[0];
      // Si la anidación ya tiene limpieza se avisa, sin impedir el registro:
      // aún no está definido si un nido admite más de una limpieza.
      var previas = api.listarLimpiezas({ numeroFicha: encontrada.numeroFicha, page: 1, pageSize: 10 })
        .then(function(lims){
          return ((lims && lims.elementos) || []).filter(function(l){
            return l.numeroFichaAnidacion === encontrada.numeroFicha;
          });
        })
        .catch(function(){ return []; });
      return Promise.all([api.obtenerFicha(encontrada.id), previas]);
    }).then(function(r){
      if(r && turno === busquedaFicha && normalizarNumero(fichaAnidacionInput.value) === buscado){
        aplicarFichaAnidacion(r[0], r[1]);
      }
    }).catch(function(){
      if(turno !== busquedaFicha) return;
      setFichaHint('Sin conexión para buscar la ficha y no está guardada en este dispositivo.', 'error');
    });
  }

  actualizarCacheAnidaciones();
  window.addEventListener('online', actualizarCacheAnidaciones);
  document.addEventListener('visibilitychange', function(){
    if(document.visibilityState === 'visible'){ actualizarCacheAnidaciones(); }
  });

  if(fichaAnidacionInput){
    fichaAnidacionInput.addEventListener('input', function(){ busquedaFicha++; limpiarFichaEncontrada(); });
    fichaAnidacionInput.addEventListener('change', buscarFichaAnidacion);
    fichaAnidacionInput.addEventListener('keydown', function(e){
      if(e.key === 'Enter'){ e.preventDefault(); buscarFichaAnidacion(); }
    });
  }

  /* ---------------- Geolocalizacion (siempre obligatoria) ---------------- */

  var geoStatus = document.getElementById('l_geoStatus');
  var locateBtn = document.getElementById('l_locateBtn');
  var latInput = document.getElementById('l_lat');
  var lngInput = document.getElementById('l_lng');
  var TEXTO_GEO_DEFECTO = 'Toca el botón parado junto al nido, o captura las coordenadas manualmente.';

  function setGeoStatus(mensaje, tipo){
    geoStatus.textContent = mensaje;
    geoStatus.classList.remove('is-error', 'is-ok');
    if(tipo){ geoStatus.classList.add('is-' + tipo); }
  }

  function mensajeErrorGeo(err){
    if(!err) return 'error desconocido';
    if(err.code === 1) return 'permiso de ubicación denegado';
    if(err.code === 2) return 'ubicación no disponible';
    if(err.code === 3) return 'tiempo de espera agotado';
    return err.message || 'error desconocido';
  }

  if(locateBtn){
    locateBtn.addEventListener('click', function(){
      if(!navigator.geolocation){
        setGeoStatus('Este dispositivo no soporta geolocalización. Captura las coordenadas manualmente.', 'error');
        return;
      }
      setGeoStatus('Obteniendo ubicación...');
      locateBtn.disabled = true;
      navigator.geolocation.getCurrentPosition(function(pos){
        locateBtn.disabled = false;
        latInput.value = pos.coords.latitude.toFixed(6);
        lngInput.value = pos.coords.longitude.toFixed(6);
        latInput.dispatchEvent(new Event('input'));
        lngInput.dispatchEvent(new Event('input'));
        clearFieldError('l_lat');
        clearFieldError('l_lng');
        setGeoStatus('Ubicación capturada (precisión aprox. ' + Math.round(pos.coords.accuracy) + ' m).', 'ok');
      }, function(err){
        locateBtn.disabled = false;
        setGeoStatus('No se pudo obtener la ubicación: ' + mensajeErrorGeo(err) + '. Captura las coordenadas manualmente.', 'error');
      }, { enableHighAccuracy: true, timeout: 10000 });
    });
  }

  /* ---------------- Foto de la ficha fisica (evidencia) ---------------- */

  var U = window.TortuTAM && window.TortuTAM.formUtils;
  var coordFoto = U.conectarCoordenadasFoto({
    lat: latInput,
    lng: lngInput,
    ancla: geoStatus,
    validador: { limpiar: clearFieldError }
  });
  /* Ficha física: hasta 2 imágenes (una por página de la ficha de papel). */
  var evidencia = U.crearSelectorEvidencia('l_evidencia', function(){ clearFieldError('l_evidencia'); }, coordFoto.procesar, 2);

  /* ---------------- Validacion ---------------- */

  var camposConError = {};

  function showFieldError(id, mensaje){
    var el = document.getElementById(id);
    if(!el) return;
    var campo = el.closest('.field');
    if(campo){ campo.classList.add('has-error'); }
    el.setAttribute('aria-invalid', 'true');
    var errorEl = document.getElementById('err_' + id);
    if(errorEl){ errorEl.textContent = mensaje; }
    camposConError[id] = true;
  }

  function clearFieldError(id){
    var el = document.getElementById(id);
    if(!el) return;
    var campo = el.closest('.field');
    if(campo){ campo.classList.remove('has-error'); }
    el.removeAttribute('aria-invalid');
    var errorEl = document.getElementById('err_' + id);
    if(errorEl){ errorEl.textContent = ''; }
    delete camposConError[id];
  }

  function clearAllFieldErrors(){
    Object.keys(camposConError).forEach(clearFieldError);
  }

  function validar(){
    var errores = [];
    if(!val('l_ficha_id')){
      errores.push({ id: 'l_ficha_anidacion', mensaje: val('l_ficha_anidacion')
        ? 'No se encontró esa ficha de anidación; revisa el número.'
        : 'Indica la ficha de anidación del nido.' });
    }
    if(!val('l_fecha_limpieza')){ errores.push({ id: 'l_fecha_limpieza', mensaje: 'Ingresa la fecha de limpieza.' }); }
    if(!val('l_lat')){ errores.push({ id: 'l_lat', mensaje: 'La latitud es obligatoria.' }); }
    if(!val('l_lng')){ errores.push({ id: 'l_lng', mensaje: 'La longitud es obligatoria.' }); }
    if(!evidencia.cantidad()){ errores.push({ id: 'l_evidencia', mensaje: U.mensajeEvidenciaObligatoria }); }
    return errores;
  }

  /* ---------------- Construccion del payload ---------------- */

  function buildPayload(){
    return {
      fichaAnidacionId: numOrNull(val('l_ficha_id')),
      playaId: numOrNull(val('l_playa')),
      corral: val('l_corral') || null,
      nido: val('l_nido') || null,
      fechaPrimeraEmergencia: val('l_fecha_emergencia') || null,
      fechaLimpieza: val('l_fecha_limpieza'),
      especieCodigo: val('l_especie') || null,
      usoNidoCodigo: numOrNull(val('l_uso_nido')),
      latitud: numOrNull(val('l_lat')),
      longitud: numOrNull(val('l_lng')),
      hormigas: radioVal('l_hormigas') || null,
      raices: radioVal('l_raices') || null,
      larvas: radioVal('l_larvas') || null,
      piedras: radioVal('l_piedras') || null,
      huellas: radioVal('l_huellas') || null,
      otros: radioVal('l_otros') || null,
      otrosDetalle: val('l_otros_detalle') || null,
      conteos: buildConteos()
    };
  }

  /* ---------------- Estado de envio ---------------- */

  var statusBanner = document.getElementById('l_status');
  var submitBtn = document.getElementById('guardarLimpiezaBtn');

  function setStatus(mensaje, tipo){
    statusBanner.className = 'status-banner is-visible is-' + tipo;
    statusBanner.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
    var spinner = tipo === 'loading' ? '<svg class="spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="12" cy="12" r="9" opacity="0.25"/><path d="M21 12a9 9 0 0 0-9-9"/></svg>' : '';
    statusBanner.innerHTML = spinner + '<span>' + escapeHtml(mensaje) + '</span>';
  }

  function clearStatus(){
    statusBanner.className = 'status-banner';
    statusBanner.innerHTML = '';
  }

  function toggleSubmitting(activo){
    submitBtn.disabled = activo;
  }

  function mensajeErrorGuardado(err){
    if(err && err.status){
      return err.message || ('el servidor respondió con un error (' + err.status + ').');
    }
    return 'no se pudo guardar, sin conexión o el servidor no respondió.';
  }

  function esFallaDeRed(err){
    return !(err && typeof err.status === 'number');
  }

  /* ---------------- Reset ---------------- */

  function resetForm(){
    form.reset();
    limpiarFichaEncontrada();
    resetChips();
    resetConteoManualFlags();
    clearAllFieldErrors();
    evidencia.limpiar();
    setGeoStatus(TEXTO_GEO_DEFECTO);
    aplicarDefaults();
    if(progreso){ progreso.reiniciar(); }
  }

  var resetBtn = document.getElementById('resetLimpiezaBtn');
  if(resetBtn){
    resetBtn.addEventListener('click', function(){
      resetForm();
      clearStatus();
    });
  }

  /* ---------------- Envio ---------------- */

  form.addEventListener('submit', function(evt){
    evt.preventDefault();

    if(!api){
      setStatus('No se pudo conectar con la API. Revisa la configuración antes de guardar.', 'error');
      return;
    }

    clearAllFieldErrors();
    var errores = validar();
    if(errores.length){
      errores.forEach(function(e){ showFieldError(e.id, e.mensaje); });
      var primero = document.getElementById(errores[0].id);
      if(primero){ primero.focus(); }
      setStatus('Revisa los campos marcados antes de guardar.', 'error');
      return;
    }

    var payload = buildPayload();
    setStatus('Guardando limpieza...', 'loading');
    toggleSubmitting(true);

    var archivosEvidencia = evidencia.obtener();

    var etiquetaAnidacion = val('l_ficha_anidacion');

    api.crearLimpieza(payload).then(function(limpieza){
      var numeroAsignado = (limpieza && limpieza.numeroFicha) || '';
      var descripcion = 'Limpieza ' + numeroAsignado;
      quitarDeCacheAnidaciones(payload.fichaAnidacionId);
      return U.subirEvidencias('limpiezas', 'limpieza', limpieza && limpieza.id, descripcion, archivosEvidencia).then(function(resultado){
        toggleSubmitting(false);
        var aviso = U.avisoEvidenciaFallida(resultado);
        if(aviso){
          setStatus('Limpieza ' + numeroAsignado + ' guardada.' + aviso, 'warning');
        }else{
          setStatus('Limpieza ' + numeroAsignado + ' guardada correctamente. Anota este número en la ficha de papel.', 'success');
        }
        resetForm();
        if(window.TortuTAM && window.TortuTAM.limpiezas && window.TortuTAM.limpiezas.refrescar){
          window.TortuTAM.limpiezas.refrescar();
        }
      });
    }).catch(function(err){
      toggleSubmitting(false);

      var syncQueue = window.TortuTAM && window.TortuTAM.syncQueue;
      if(esFallaDeRed(err) && syncQueue){
        syncQueue.encolar('limpieza', payload, [], archivosEvidencia).then(function(){
          quitarDeCacheAnidaciones(payload.fichaAnidacionId);
          setStatus('Sin conexión: la limpieza de la ficha de anidación ' + etiquetaAnidacion + ' se guardó en este dispositivo y se sincronizará automáticamente cuando haya señal. Su número se asigna al sincronizar.', 'warning');
          resetForm();
        }).catch(function(){
          setStatus('No se pudo guardar la limpieza ni dejarla lista para sincronizar después:' + mensajeErrorGuardado(err), 'error');
        });
        return;
      }

      setStatus('No se pudo guardar la limpieza: ' + mensajeErrorGuardado(err), 'error');
    });
  });

  cargarCatalogos();
  aplicarDefaults();
  cargarCategoriasConteo();

  /* ---------------- Avance por secciones (issue #78) ---------------- */

  var progreso = null;
  var formProgress = window.TortuTAM && window.TortuTAM.formProgress;
  if(formProgress){
    var seccionesLimpieza = Array.prototype.slice.call(form.querySelectorAll(':scope > .form-section'));
    progreso = formProgress.crear({
      form: form,
      nav: document.getElementById('limpiezaProgreso'),
      secciones: seccionesLimpieza.map(function(el){
        if(el.contains(conteoTableBody)){
          /* Conteo: solo se capturan las categorías que vienen en la ficha
             física, así que basta con un valor para darla por completa. */
          return { el: el, obligatoria: false, completa: function(){
            return Array.prototype.some.call(conteoTableBody.querySelectorAll('input'), function(i){ return i.value !== ''; });
          } };
        }
        if(el.querySelector('input[name="l_hormigas"]')){
          /* Condiciones: completa cuando las seis tienen Sí o No. */
          return { el: el, obligatoria: false, completa: function(){
            return condiciones.every(function(nombre){ return radioVal(nombre) !== ''; });
          } };
        }
        if(el.contains(document.getElementById('l_evidencia'))){
          return { el: el, obligatoria: true, completa: function(){ return evidencia.cantidad() > 0; } };
        }
        return { el: el, obligatoria: !!el.querySelector('[required]') };
      })
    });
  }
})();
