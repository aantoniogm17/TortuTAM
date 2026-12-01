/*
  Vista "Usuarios" (issue #93): consulta y edicion de cuentas. Visible para
  Coordinador, Jefe y Superadmin; la API decide que filas se pueden editar
  (puedeEditar) y hace cumplir los permisos. Depende de js/api.js,
  js/permisos.js, js/catalogos.js y js/form-utils.js.
*/
(function(){
  var tbody = document.getElementById('usuariosTableBody');
  if(!tbody) return;

  var T = window.TortuTAM || {};
  var api = T.api;
  var P = T.permisos;
  var U = T.formUtils;
  var catalogos = T.catalogos;
  if(!api || !P || !U || !P.puedeGestionarUsuarios()) return;

  var tablaScroll = document.getElementById('usuariosTableScroll');
  var emptyState = document.getElementById('usuariosEmptyState');
  var estado = U.crearBanner(document.getElementById('usuariosStatus'));
  var buscar = document.getElementById('usuariosBuscar');
  var filtroRol = document.getElementById('usuariosFiltroRol');
  var filtroPlayaWrap = document.getElementById('usuariosFiltroPlayaWrap');
  var filtroPlaya = document.getElementById('usuariosFiltroPlaya');

  var dialogo = document.getElementById('usuariosDialogo');
  var form = document.getElementById('usuariosForm');
  var editNombre = document.getElementById('usuariosEditNombre');
  var editCorreo = document.getElementById('usuariosEditCorreo');
  var editRol = document.getElementById('usuariosEditRol');
  var editPlaya = document.getElementById('usuariosEditPlaya');
  var btnGuardar = document.getElementById('usuariosGuardar');
  var btnCancelar = document.getElementById('usuariosCancelar');
  var estadoDialogo = U.crearBanner(document.getElementById('usuariosDialogoStatus'));
  var motivoWrap = document.getElementById('usuariosMotivoWrap');
  var editMotivo = document.getElementById('usuariosEditMotivo');
  var playaOriginal = '';

  var ETIQUETA_ROL = {
    Tecnico: 'Técnico', Veterinario: 'Veterinario', Coordinador: 'Coordinador',
    Jefe: 'Jefe', Superadmin: 'Superadmin'
  };
  var TODOS_LOS_ROLES = ['Tecnico', 'Veterinario', 'Coordinador', 'Jefe', 'Superadmin'];

  var puedeFiltrarPlaya = P.vePanelDeTodasLasPlayas();
  var rolesAsignables = P.rolesAsignablesUsuarios();
  var playasListas = false;
  var cargando = false;
  var pendiente = false;
  var temporizador = null;
  var enEdicion = null;
  var miId = idPropio();

  function idPropio(){
    try{
      var token = localStorage.getItem('tortutam_token');
      if(!token){ return null; }
      var parte = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      var datos = JSON.parse(decodeURIComponent(escape(atob(parte))));
      var id = datos.sub || datos.nameid ||
        datos['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'];
      return id ? String(id).toLowerCase() : null;
    }catch(e){
      return null;
    }
  }

  function etiquetaRol(r){ return ETIQUETA_ROL[r] || r || '—'; }

  function textoONulo(valor){
    return (valor === null || valor === undefined || valor === '') ? '—' : String(valor);
  }

  function opcion(valor, texto){
    var op = document.createElement('option');
    op.value = valor;
    op.textContent = texto;
    return op;
  }

  TODOS_LOS_ROLES.forEach(function(r){ filtroRol.appendChild(opcion(r, etiquetaRol(r))); });

  if(puedeFiltrarPlaya){
    filtroPlayaWrap.hidden = false;
  }

  function cargarPlayas(){
    if(playasListas || !puedeFiltrarPlaya || !catalogos){ return Promise.resolve(); }
    return catalogos.getPlayas().then(function(lista){
      (lista || []).forEach(function(p){ filtroPlaya.appendChild(opcion(String(p.id), p.nombre)); });
      playasListas = true;
    }).catch(function(){ /* el filtro queda en "Todas" */ });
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
    if(err && err.status === 404){ return err.message || 'El usuario ya no existe; se actualizó la lista.'; }
    return U.mensajeError(err);
  }

  function esPropia(u){
    return !!miId && String(u.id).toLowerCase() === miId;
  }

  function enTraslado(u){
    return typeof u.estado === 'string' && /traslado/i.test(u.estado);
  }

  function insignia(u){
    var span = document.createElement('span');
    var activa = u.estado === 'Activa';
    if(enTraslado(u)){
      span.className = 'usuarios-estado is-traslado';
      span.textContent = 'En traslado';
      return span;
    }
    span.className = 'usuarios-estado ' + (activa ? 'is-activa' : 'is-desactivada');
    span.textContent = activa ? 'Activa' : 'Desactivada';
    return span;
  }

  function construirFila(u){
    var tr = document.createElement('tr');
    var nombre = u.nombreCompleto || u.email || 'la cuenta';
    var propia = esPropia(u);

    var celdaNombre = document.createElement('span');
    celdaNombre.textContent = textoONulo(u.nombreCompleto);
    if(propia){
      var tuyo = document.createElement('span');
      tuyo.className = 'usuarios-tu';
      tuyo.textContent = 'Tú';
      celdaNombre.appendChild(document.createTextNode(' '));
      celdaNombre.appendChild(tuyo);
    }

    tr.appendChild(celda('Nombre', celdaNombre));
    tr.appendChild(celda('Correo', textoONulo(u.email)));
    tr.appendChild(celda('Rol', etiquetaRol(u.rol)));
    tr.appendChild(celda('Playa', textoONulo(u.playaNombre)));
    tr.appendChild(celda('Estado', insignia(u)));

    var acciones = document.createElement('div');
    acciones.className = 'usuarios-acciones';

    if(u.puedeEditar && !enTraslado(u)){
      var editar = document.createElement('button');
      editar.type = 'button';
      editar.className = 'btn small';
      editar.textContent = 'Editar';
      editar.setAttribute('aria-label', 'Editar a ' + nombre);
      editar.addEventListener('click', function(){ abrirDialogo(u); });
      acciones.appendChild(editar);

      if(!propia){
        var activa = u.estado === 'Activa';
        var alternar = document.createElement('button');
        alternar.type = 'button';
        alternar.className = 'btn ghost small' + (activa ? ' usuarios-desactivar' : '');
        alternar.textContent = activa ? 'Desactivar' : 'Reactivar';
        alternar.setAttribute('aria-label', (activa ? 'Desactivar a ' : 'Reactivar a ') + nombre);
        alternar.addEventListener('click', function(){
          var pregunta = activa
            ? '¿Desactivar la cuenta de ' + nombre + '? No podrá iniciar sesión hasta que se reactive.'
            : '¿Reactivar la cuenta de ' + nombre + '?';
          if(!window.confirm(pregunta)){ return; }
          var botones = Array.prototype.slice.call(acciones.querySelectorAll('button'));
          botones.forEach(function(b){ b.disabled = true; });
          estado.mostrar(activa ? 'Desactivando la cuenta...' : 'Reactivando la cuenta...', 'loading');
          var peticion = activa ? api.desactivarUsuario(u.id) : api.reactivarUsuario(u.id);
          peticion.then(function(){
            return recargar('Cuenta de ' + nombre + (activa ? ' desactivada.' : ' reactivada.'));
          }).catch(function(err){
            botones.forEach(function(b){ b.disabled = false; });
            estado.mostrar(mensajeAccion(err), 'error');
            if(err && err.status === 404){ recargar(null, mensajeAccion(err)); }
          });
        });
        acciones.appendChild(alternar);
      }
    }

    tr.appendChild(celda('Acciones', acciones.children.length ? acciones : ''));
    return tr;
  }

  function render(lista){
    tbody.innerHTML = '';
    tablaScroll.hidden = !lista.length;
    emptyState.hidden = !!lista.length;
    lista.forEach(function(u){ tbody.appendChild(construirFila(u)); });
  }

  function filtros(){
    return {
      texto: buscar.value.trim(),
      rol: filtroRol.value,
      playaId: puedeFiltrarPlaya ? filtroPlaya.value : ''
    };
  }

  // mensajeOk se muestra tras recargar; mensajeError conserva un error previo.
  function recargar(mensajeOk, mensajeError){
    if(cargando){ pendiente = true; return Promise.resolve(); }
    cargando = true;
    if(!mensajeOk && !mensajeError){ estado.mostrar('Cargando usuarios...', 'loading'); }
    return cargarPlayas().then(function(){
      return api.listarUsuarios(filtros());
    }).then(function(lista){
      render(Array.isArray(lista) ? lista : []);
      if(mensajeError){ estado.mostrar(mensajeError, 'error'); }
      else if(mensajeOk){ estado.mostrar(mensajeOk, 'success'); }
      else { estado.ocultar(); }
    }).catch(function(err){
      tbody.innerHTML = '';
      tablaScroll.hidden = true;
      emptyState.hidden = true;
      estado.mostrar('No se pudieron cargar los usuarios: ' + U.mensajeError(err), 'error');
    }).then(function(){
      cargando = false;
      if(pendiente){ pendiente = false; recargar(); }
    });
  }

  function programarBusqueda(){
    clearTimeout(temporizador);
    temporizador = setTimeout(function(){ recargar(); }, 300);
  }

  buscar.addEventListener('input', programarBusqueda);
  filtroRol.addEventListener('change', function(){ recargar(); });
  filtroPlaya.addEventListener('change', function(){ recargar(); });

  function abrirDialogo(u){
    enEdicion = u;
    estadoDialogo.ocultar();
    editNombre.value = u.nombreCompleto || '';
    editCorreo.value = u.email || '';
    editMotivo.value = '';
    motivoWrap.hidden = true;
    editPlaya.disabled = true;
    editPlaya.innerHTML = '';
    editPlaya.appendChild(opcion(u.playaId != null ? String(u.playaId) : '', u.playaNombre || '—'));
    playaOriginal = u.playaId != null ? String(u.playaId) : '';
    editPlaya.value = playaOriginal;
    if(catalogos){
      catalogos.getPlayas().then(function(lista){
        if(enEdicion !== u){ return; }
        editPlaya.innerHTML = '';
        if(!playaOriginal){ editPlaya.appendChild(opcion('', u.playaNombre || '—')); }
        (lista || []).forEach(function(p){ editPlaya.appendChild(opcion(String(p.id), p.nombre)); });
        editPlaya.value = playaOriginal;
        editPlaya.disabled = false;
      }).catch(function(){ /* la playa queda sin cambio */ });
    }

    editRol.innerHTML = '';
    var roles = rolesAsignables.slice();
    if(roles.indexOf(u.rol) === -1 && u.rol){ roles.unshift(u.rol); }
    roles.forEach(function(r){ editRol.appendChild(opcion(r, etiquetaRol(r))); });
    editRol.value = u.rol;
    editRol.disabled = esPropia(u);
    btnGuardar.disabled = false;
    btnCancelar.disabled = false;

    if(typeof dialogo.showModal === 'function'){ dialogo.showModal(); }
    else { dialogo.setAttribute('open', ''); }
    editNombre.focus();
  }

  function cerrarDialogo(){
    enEdicion = null;
    if(typeof dialogo.close === 'function'){ dialogo.close(); }
    else { dialogo.removeAttribute('open'); }
  }

  btnCancelar.addEventListener('click', cerrarDialogo);

  function cambiaPlaya(){
    return !editPlaya.disabled && editPlaya.value !== '' && editPlaya.value !== playaOriginal;
  }

  editPlaya.addEventListener('change', function(){
    motivoWrap.hidden = !cambiaPlaya();
    if(motivoWrap.hidden){ editMotivo.value = ''; }
  });

  form.addEventListener('submit', function(e){
    e.preventDefault();
    if(!enEdicion){ return; }
    var u = enEdicion;
    var nombre = editNombre.value.trim();
    if(!nombre){
      estadoDialogo.mostrar('Ingresa el nombre completo.', 'error');
      editNombre.focus();
      return;
    }
    var cambiaNombre = nombre !== (u.nombreCompleto || '');
    var cambiaRol = !editRol.disabled && editRol.value !== u.rol;
    var traslado = cambiaPlaya();
    var motivo = editMotivo.value.trim();
    if(traslado && !motivo){
      estadoDialogo.mostrar('Ingresa el motivo del traslado.', 'error');
      editMotivo.focus();
      return;
    }
    if(!cambiaNombre && !cambiaRol && !traslado){ cerrarDialogo(); return; }

    btnGuardar.disabled = true;
    btnCancelar.disabled = true;
    estadoDialogo.mostrar('Guardando cambios...', 'loading');

    var paso = Promise.resolve();
    if(cambiaNombre){ paso = paso.then(function(){ return api.actualizarUsuario(u.id, nombre); }); }
    if(cambiaRol){ paso = paso.then(function(){ return api.cambiarRolUsuario(u.id, editRol.value); }); }

    if(traslado){ paso = paso.then(function(){ return api.solicitarTrasladoUsuario(u.id, editPlaya.value, motivo); }); }

    paso.then(function(){
      cerrarDialogo();
      return recargar(traslado
        ? 'Solicitud de traslado enviada: el usuario queda en espera hasta que se acepte'
        : 'Usuario ' + nombre + ' actualizado.');
    }).catch(function(err){
      btnGuardar.disabled = false;
      btnCancelar.disabled = false;
      estadoDialogo.mostrar(mensajeAccion(err), 'error');
      if((cambiaNombre ? 1 : 0) + (cambiaRol ? 1 : 0) + (traslado ? 1 : 0) > 1){ recargar(); }
    });
  });

  dialogo.addEventListener('close', function(){ enEdicion = null; });

  window.addEventListener('tortutam:vista-cambio', function(e){
    if(e && e.detail && e.detail.vista === 'usuarios'){ recargar(); }
  });
})();
