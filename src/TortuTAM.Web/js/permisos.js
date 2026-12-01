/*
  Permisos por rol en la interfaz (issue #91). Lee la sesion guardada por
  js/auth.js y expone TortuTAM.permisos para que cada vista decida que
  mostrar. La API es quien hace cumplir los permisos; esto solo evita
  ofrecer acciones que el servidor rechazaria.

  Jerarquia: Tecnico < Veterinario < Coordinador < Jefe < Superadmin.

  Una sesion guardada con roles anteriores al nuevo esquema (UsuarioNormal,
  Administrador) ya no es valida: se descarta la sesion para pedir un nuevo
  inicio de sesion. Los registros pendientes de la cola offline (IndexedDB)
  no se tocan.
*/
(function(){
  var TOKEN_KEY = 'tortutam_token';
  var NOMBRE_KEY = 'tortutam_nombre_completo';
  var ROLES_KEY = 'tortutam_roles';
  var PLAYA_KEY = 'tortutam_playa_id';
  var ESTADO_KEY = 'tortutam_estado';

  var NIVEL = { Tecnico: 1, Veterinario: 2, Coordinador: 3, Jefe: 4, Superadmin: 5 };

  function leer(clave){
    try{ return localStorage.getItem(clave); }catch(e){ return null; }
  }

  function leerRoles(){
    var crudo = leer(ROLES_KEY);
    if(!crudo){ return []; }
    try{
      var roles = JSON.parse(crudo);
      return Array.isArray(roles) ? roles : [];
    }catch(e){
      return [];
    }
  }

  function nivel(){
    var max = 0;
    leerRoles().forEach(function(r){
      if(NIVEL[r] && NIVEL[r] > max){ max = NIVEL[r]; }
    });
    return max;
  }

  if(leer(TOKEN_KEY) && nivel() === 0){
    try{
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(NOMBRE_KEY);
      localStorage.removeItem(ROLES_KEY);
      localStorage.removeItem(PLAYA_KEY);
      localStorage.removeItem(ESTADO_KEY);
    }catch(e){
      /* sin localStorage no habia sesion que descartar */
    }
  }

  function rol(){
    var n = nivel();
    var nombre = null;
    Object.keys(NIVEL).forEach(function(r){ if(NIVEL[r] === n){ nombre = r; } });
    return nombre;
  }

  function playaId(){
    var v = leer(PLAYA_KEY);
    return (v === null || v === '') ? null : Number(v);
  }

  var ICONO_ELIMINAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';

  // Boton de eliminar para filas de listado; solo existe si el rol puede.
  // alConfirmar debe devolver una promesa; si falla se informa con alert.
  function botonEliminar(etiqueta, alConfirmar){
    if(!api_puedeEliminar()){ return null; }
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn is-danger';
    btn.title = 'Eliminar';
    btn.setAttribute('aria-label', 'Eliminar ' + etiqueta);
    btn.innerHTML = ICONO_ELIMINAR;
    btn.addEventListener('click', function(){
      if(!window.confirm('¿Eliminar ' + etiqueta + '? Esta acción no se puede deshacer.')){ return; }
      btn.disabled = true;
      Promise.resolve(alConfirmar()).catch(function(err){
        btn.disabled = false;
        var msg = (err && err.status === 403)
          ? 'Tu cuenta no tiene permiso para eliminar este registro.'
          : ((err && err.status) ? (err.message || 'El servidor rechazó la eliminación.') : 'Sin conexión: no se pudo eliminar. Intenta de nuevo con señal.');
        window.alert(msg);
      });
    });
    return btn;
  }

  function api_puedeEliminar(){ return nivel() >= NIVEL.Jefe; }

  // Roles que la cuenta actual puede asignar al aprobar un alta (#95).
  function rolesAsignables(){
    var n = nivel();
    if(n >= NIVEL.Jefe){ return ['Tecnico', 'Veterinario', 'Coordinador']; }
    if(n >= NIVEL.Coordinador){ return ['Tecnico', 'Veterinario']; }
    return [];
  }

  // Roles que la cuenta actual puede asignar al editar usuarios (#93).
  function rolesAsignablesUsuarios(){
    var n = nivel();
    if(n >= NIVEL.Superadmin){ return ['Tecnico', 'Veterinario', 'Coordinador', 'Jefe', 'Superadmin']; }
    return rolesAsignables();
  }

  window.TortuTAM = window.TortuTAM || {};
  window.TortuTAM.permisos = {
    puedeGestionarUsuarios: function(){ return nivel() >= NIVEL.Coordinador; },
    rolesAsignablesUsuarios: rolesAsignablesUsuarios,
    puedeGestionarTraslados: function(){ return nivel() >= NIVEL.Coordinador; },
    puedeGestionarAltas: function(){ return nivel() >= NIVEL.Coordinador; },
    puedeElegirPlayaEnAltas: function(){ return nivel() >= NIVEL.Jefe; },
    rolesAsignables: rolesAsignables,
    rol: rol,
    playaId: playaId,
    puedeCrearNecropsia: function(){ return nivel() >= NIVEL.Veterinario; },
    puedeEditarFichas: function(){ return nivel() >= NIVEL.Coordinador; },
    puedeVerPanel: function(){ return nivel() >= NIVEL.Coordinador; },
    puedeEliminarFichas: api_puedeEliminar,
    vePanelDeTodasLasPlayas: function(){ return nivel() >= NIVEL.Jefe; },
    botonEliminar: botonEliminar
  };
})();
