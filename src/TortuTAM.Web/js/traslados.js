/*
  Vista "Traslados" (issue #96): solicitudes de traslado de usuarios entre
  playas. Visible para Coordinador, Jefe y Superadmin. "Recibidas" permite
  aceptar o rechazar (puedeResolver lo decide la API); "Enviadas" es de solo
  lectura con filtro por estado. Depende de js/api.js, js/permisos.js y
  js/form-utils.js.
*/
(function(){
  var tbody = document.getElementById('trasladosTableBody');
  if(!tbody) return;

  var T = window.TortuTAM || {};
  var api = T.api;
  var P = T.permisos;
  var U = T.formUtils;
  if(!api || !P || !U || !P.puedeGestionarTraslados()) return;

  var tablaScroll = document.getElementById('trasladosTableScroll');
  var emptyState = document.getElementById('trasladosEmptyState');
  var emptyTexto = document.getElementById('trasladosEmptyTexto');
  var estado = U.crearBanner(document.getElementById('trasladosStatus'));
  var filtroWrap = document.getElementById('trasladosFiltroWrap');
  var filtroEstado = document.getElementById('trasladosFiltroEstado');
  var colEstado = document.getElementById('trasladosColEstado');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.traslados-tab'));

  var ETIQUETA_ROL = {
    Tecnico: 'Técnico', Veterinario: 'Veterinario', Coordinador: 'Coordinador',
    Jefe: 'Jefe', Superadmin: 'Superadmin'
  };
  var ETIQUETA_ESTADO = { pendiente: 'Pendiente', aceptada: 'Aceptada', rechazada: 'Rechazada' };

  var tipo = 'recibidas';
  var cargando = false;
  var pendiente = false;

  function textoONulo(valor){
    return (valor === null || valor === undefined || valor === '') ? '—' : String(valor);
  }

  function formatearFecha(valor){
    if(!valor){ return '—'; }
    var d = new Date(valor);
    if(isNaN(d.getTime())){ return String(valor); }
    return d.toLocaleDateString('es-MX', { day:'2-digit', month:'short', year:'numeric' }) + ' ' +
      d.toLocaleTimeString('es-MX', { hour:'2-digit', minute:'2-digit' });
  }

  function celda(etiqueta, contenido){
    var td = document.createElement('td');
    td.setAttribute('data-label', etiqueta);
    if(typeof contenido === 'string'){ td.textContent = contenido; }
    else if(contenido){ td.appendChild(contenido); }
    return td;
  }

  function bloque(principal, secundario){
    var wrap = document.createElement('div');
    wrap.className = 'traslados-bloque';
    var a = document.createElement('strong');
    a.textContent = textoONulo(principal);
    wrap.appendChild(a);
    (Array.isArray(secundario) ? secundario : [secundario]).forEach(function(texto){
      if(!texto){ return; }
      var b = document.createElement('span');
      b.textContent = texto;
      wrap.appendChild(b);
    });
    return wrap;
  }

  function insignia(t){
    var clave = String(t.estado || '').toLowerCase();
    var span = document.createElement('span');
    span.className = 'traslados-estado is-' + (ETIQUETA_ESTADO[clave] ? clave : 'pendiente');
    span.textContent = ETIQUETA_ESTADO[clave] || textoONulo(t.estado);
    return span;
  }

  function mensajeAccion(err){
    if(err && (err.status === 403 || err.status === 404 || err.status === 409)){
      return err.message || 'No se pudo completar la acción.';
    }
    return U.mensajeError(err);
  }

  function resolver(t, aceptar, botones){
    var nombre = t.usuarioNombre || t.usuarioEmail || 'el usuario';
    var pregunta = aceptar
      ? '¿Aceptar el traslado de ' + nombre + ' a ' + textoONulo(t.playaDestinoNombre) +
        '? El usuario cambiará de playa y se cerrará su sesión.'
      : '¿Rechazar el traslado de ' + nombre + ' a ' + textoONulo(t.playaDestinoNombre) + '?';
    if(!window.confirm(pregunta)){ return; }
    botones.forEach(function(b){ b.disabled = true; });
    estado.mostrar(aceptar ? 'Aceptando el traslado...' : 'Rechazando el traslado...', 'loading');
    var peticion = aceptar ? api.aceptarTraslado(t.id) : api.rechazarTraslado(t.id);
    peticion.then(function(){
      return recargar(aceptar ? 'Traslado de ' + nombre + ' aceptado.' : 'Traslado de ' + nombre + ' rechazado.');
    }).catch(function(err){
      botones.forEach(function(b){ b.disabled = false; });
      estado.mostrar(mensajeAccion(err), 'error');
      if(err && (err.status === 404 || err.status === 409)){ recargar(null, mensajeAccion(err)); }
    });
  }

  function construirFila(t){
    var tr = document.createElement('tr');
    var recibidas = tipo === 'recibidas';

    var rol = ETIQUETA_ROL[t.rol] || t.rol;
    tr.appendChild(celda('Usuario', bloque(t.usuarioNombre, [t.usuarioEmail, rol])));
    tr.appendChild(celda('Traslado', bloque(
      textoONulo(t.playaOrigenNombre) + ' → ' + textoONulo(t.playaDestinoNombre), null)));
    tr.appendChild(celda('Solicita', textoONulo(t.solicitanteNombre)));
    tr.appendChild(celda('Comentarios', textoONulo(t.comentario)));

    if(recibidas){
      tr.appendChild(celda('Fecha', formatearFecha(t.fechaSolicitud)));
      var acciones = document.createElement('div');
      acciones.className = 'traslados-acciones';
      if(t.puedeResolver){
        var aceptar = document.createElement('button');
        aceptar.type = 'button';
        aceptar.className = 'btn small';
        aceptar.textContent = 'Aceptar';
        var rechazar = document.createElement('button');
        rechazar.type = 'button';
        rechazar.className = 'btn ghost small traslados-rechazar';
        rechazar.textContent = 'Rechazar';
        var botones = [aceptar, rechazar];
        aceptar.addEventListener('click', function(){ resolver(t, true, botones); });
        rechazar.addEventListener('click', function(){ resolver(t, false, botones); });
        acciones.appendChild(aceptar);
        acciones.appendChild(rechazar);
      }
      tr.appendChild(celda('Acciones', acciones.children.length ? acciones : ''));
    } else {
      var fechas = document.createElement('div');
      fechas.className = 'traslados-bloque';
      var solicitada = document.createElement('span');
      solicitada.textContent = 'Solicitada: ' + formatearFecha(t.fechaSolicitud);
      fechas.appendChild(solicitada);
      if(t.fechaResolucion){
        var resuelta = document.createElement('span');
        resuelta.textContent = 'Resuelta: ' + formatearFecha(t.fechaResolucion);
        fechas.appendChild(resuelta);
      }
      tr.appendChild(celda('Fecha', fechas));
      tr.appendChild(celda('Estado', insignia(t)));
    }
    return tr;
  }

  function prepararEncabezado(){
    var recibidas = tipo === 'recibidas';
    filtroWrap.hidden = recibidas;
    colEstado.hidden = recibidas;
    emptyTexto.textContent = recibidas
      ? 'No hay solicitudes de traslado pendientes'
      : 'No hay solicitudes de traslado enviadas';
  }

  function render(lista){
    prepararEncabezado();
    tbody.innerHTML = '';
    tablaScroll.hidden = !lista.length;
    emptyState.hidden = !!lista.length;
    lista.forEach(function(t){ tbody.appendChild(construirFila(t)); });
  }

  function recargar(mensajeOk, mensajeError){
    if(cargando){ pendiente = true; return Promise.resolve(); }
    cargando = true;
    var tipoPedido = tipo;
    var estadoPedido = tipoPedido === 'recibidas' ? 'pendiente' : filtroEstado.value;
    if(!mensajeOk && !mensajeError){ estado.mostrar('Cargando traslados...', 'loading'); }
    return api.listarTraslados(tipoPedido, estadoPedido).then(function(lista){
      if(tipoPedido !== tipo){ pendiente = true; return; }
      render(Array.isArray(lista) ? lista : []);
      if(mensajeError){ estado.mostrar(mensajeError, 'error'); }
      else if(mensajeOk){ estado.mostrar(mensajeOk, 'success'); }
      else { estado.ocultar(); }
    }).catch(function(err){
      tbody.innerHTML = '';
      tablaScroll.hidden = true;
      emptyState.hidden = true;
      estado.mostrar('No se pudieron cargar los traslados: ' + U.mensajeError(err), 'error');
    }).then(function(){
      cargando = false;
      if(pendiente){ pendiente = false; recargar(); }
    });
  }

  function activarTab(nuevo){
    tipo = nuevo;
    tabs.forEach(function(tab){
      var activa = tab.dataset.tipo === nuevo;
      tab.classList.toggle('is-active', activa);
      tab.setAttribute('aria-selected', activa ? 'true' : 'false');
      tab.tabIndex = activa ? 0 : -1;
    });
    tbody.innerHTML = '';
    tablaScroll.hidden = true;
    emptyState.hidden = true;
    prepararEncabezado();
    recargar();
  }

  tabs.forEach(function(tab){
    tab.addEventListener('click', function(){ activarTab(tab.dataset.tipo); });
  });
  filtroEstado.addEventListener('change', function(){ recargar(); });

  prepararEncabezado();

  window.addEventListener('tortutam:vista-cambio', function(e){
    if(e && e.detail && e.detail.vista === 'traslados'){ recargar(); }
  });
})();
