/*
  Vista "Altas pendientes" (issue #95): cuentas registradas que esperan
  aprobacion. Visible para Coordinador, Jefe y Superadmin; la API es quien
  hace cumplir los permisos. Depende de js/api.js, js/permisos.js,
  js/catalogos.js y js/form-utils.js.
*/
(function(){
  var tbody = document.getElementById('altasTableBody');
  if(!tbody) return;

  var T = window.TortuTAM || {};
  var api = T.api;
  var P = T.permisos;
  var U = T.formUtils;
  var catalogos = T.catalogos;
  if(!api || !P || !U || !P.puedeGestionarAltas()) return;

  var tablaScroll = document.getElementById('altasTableScroll');
  var emptyState = document.getElementById('altasEmptyState');
  var thPlaya = document.getElementById('altasThPlaya');
  var estado = U.crearBanner(document.getElementById('altasStatus'));

  var puedeElegirPlaya = P.puedeElegirPlayaEnAltas();
  var roles = P.rolesAsignables();
  var ETIQUETA_ROL = { Tecnico: 'Técnico', Veterinario: 'Veterinario', Coordinador: 'Coordinador' };

  var playas = [];
  var playasListas = false;
  var cargando = false;

  if(thPlaya){ thPlaya.hidden = !puedeElegirPlaya; }

  function textoONulo(valor){
    return (valor === null || valor === undefined || valor === '') ? '—' : String(valor);
  }

  function cargarPlayas(){
    if(playasListas || !puedeElegirPlaya || !catalogos){ return Promise.resolve(); }
    return catalogos.getPlayas().then(function(lista){
      playas = lista || [];
      playasListas = true;
    }).catch(function(){ /* el selector queda con la playa elegida */ });
  }

  function selectRol(){
    var sel = document.createElement('select');
    sel.className = 'altas-select';
    roles.forEach(function(r){
      var op = document.createElement('option');
      op.value = r;
      op.textContent = ETIQUETA_ROL[r] || r;
      sel.appendChild(op);
    });
    return sel;
  }

  function selectPlaya(alta){
    var sel = document.createElement('select');
    sel.className = 'altas-select';
    var hayElegida = false;
    playas.forEach(function(p){
      var op = document.createElement('option');
      op.value = String(p.id);
      op.textContent = p.nombre;
      if(alta.playaId !== null && alta.playaId !== undefined && String(p.id) === String(alta.playaId)){
        op.selected = true;
        hayElegida = true;
      }
      sel.appendChild(op);
    });
    if(!hayElegida){
      var vacio = document.createElement('option');
      vacio.value = '';
      vacio.textContent = 'Selecciona una playa';
      sel.insertBefore(vacio, sel.firstChild);
      sel.value = '';
    }
    return sel;
  }

  function celda(etiqueta, contenido){
    var td = document.createElement('td');
    td.setAttribute('data-label', etiqueta);
    if(typeof contenido === 'string'){ td.textContent = contenido; }
    else if(contenido){ td.appendChild(contenido); }
    return td;
  }

  function mensajeAccion(err){
    if(err && err.status === 403){ return err.message || 'Tu cuenta no tiene permiso para esta acción.'; }
    if(err && err.status === 404){ return err.message || 'La solicitud ya no existe; se actualizó la lista.'; }
    if(err && err.status === 409){ return err.message || 'La solicitud ya fue atendida; se actualizó la lista.'; }
    return U.mensajeError(err);
  }

  function ejecutar(botones, texto, accion, exito){
    botones.forEach(function(b){ b.disabled = true; });
    estado.mostrar(texto, 'loading');
    accion().then(function(){
      return recargar(exito);
    }).catch(function(err){
      botones.forEach(function(b){ b.disabled = false; });
      estado.mostrar(mensajeAccion(err), 'error');
      if(err && (err.status === 404 || err.status === 409)){ recargar(null, mensajeAccion(err)); }
    });
  }

  function construirFila(alta){
    var tr = document.createElement('tr');
    var nombre = alta.nombreCompleto || alta.email || 'la cuenta';

    tr.appendChild(celda('Nombre', textoONulo(alta.nombreCompleto)));
    tr.appendChild(celda('Correo', textoONulo(alta.email)));
    tr.appendChild(celda('Playa elegida', textoONulo(alta.playaNombre)));
    tr.appendChild(celda('Solicitud', alta.fechaSolicitud ? U.formatFechaHora(alta.fechaSolicitud) : '—'));

    var rolSel = selectRol();
    rolSel.setAttribute('aria-label', 'Rol para ' + nombre);
    tr.appendChild(celda('Rol', rolSel));

    var playaSel = null;
    if(puedeElegirPlaya){
      playaSel = selectPlaya(alta);
      playaSel.setAttribute('aria-label', 'Playa para ' + nombre);
      tr.appendChild(celda('Playa asignada', playaSel));
    }

    var acciones = document.createElement('div');
    acciones.className = 'altas-acciones';

    var aceptar = document.createElement('button');
    aceptar.type = 'button';
    aceptar.className = 'btn small';
    aceptar.textContent = 'Aceptar';
    aceptar.setAttribute('aria-label', 'Aceptar a ' + nombre);

    var rechazar = document.createElement('button');
    rechazar.type = 'button';
    rechazar.className = 'btn ghost small altas-rechazar';
    rechazar.textContent = 'Rechazar';
    rechazar.setAttribute('aria-label', 'Rechazar a ' + nombre);

    var botones = [aceptar, rechazar];

    aceptar.addEventListener('click', function(){
      var playaId = null;
      if(playaSel){
        if(!playaSel.value){
          estado.mostrar('Selecciona la playa de ' + nombre + ' antes de aceptar.', 'error');
          playaSel.focus();
          return;
        }
        playaId = playaSel.value;
      }
      ejecutar(botones.concat([rolSel, playaSel].filter(Boolean)), 'Aceptando la cuenta...', function(){
        return api.aprobarAlta(alta.id, rolSel.value, playaId);
      }, 'Cuenta de ' + nombre + ' aceptada como ' + (ETIQUETA_ROL[rolSel.value] || rolSel.value) + '.');
    });

    rechazar.addEventListener('click', function(){
      if(!window.confirm('¿Rechazar la solicitud de ' + nombre + '? Se eliminará la cuenta y el correo quedará libre para un nuevo registro.')){ return; }
      ejecutar(botones.concat([rolSel, playaSel].filter(Boolean)), 'Rechazando la solicitud...', function(){
        return api.rechazarAlta(alta.id);
      }, 'Solicitud de ' + nombre + ' rechazada.');
    });

    acciones.appendChild(aceptar);
    acciones.appendChild(rechazar);
    tr.appendChild(celda('Acciones', acciones));
    return tr;
  }

  function render(lista){
    tbody.innerHTML = '';
    tablaScroll.hidden = !lista.length;
    emptyState.hidden = !!lista.length;
    lista.forEach(function(alta){ tbody.appendChild(construirFila(alta)); });
  }

  // mensajeOk se muestra tras recargar; mensajeError conserva un error previo.
  function recargar(mensajeOk, mensajeError){
    if(cargando){ return Promise.resolve(); }
    cargando = true;
    if(!mensajeOk && !mensajeError){ estado.mostrar('Cargando altas pendientes...', 'loading'); }
    return cargarPlayas().then(function(){
      return api.listarAltasPendientes();
    }).then(function(lista){
      render(Array.isArray(lista) ? lista : []);
      if(mensajeError){ estado.mostrar(mensajeError, 'error'); }
      else if(mensajeOk){ estado.mostrar(mensajeOk, 'success'); }
      else { estado.ocultar(); }
    }).catch(function(err){
      tbody.innerHTML = '';
      tablaScroll.hidden = true;
      emptyState.hidden = true;
      estado.mostrar('No se pudieron cargar las altas pendientes: ' + U.mensajeError(err), 'error');
    }).then(function(){
      cargando = false;
    });
  }

  window.addEventListener('tortutam:vista-cambio', function(e){
    if(e && e.detail && e.detail.vista === 'altas'){ recargar(); }
  });
})();
