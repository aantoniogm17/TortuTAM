/*
  Cliente HTTP compartido hacia la API de TortuTAM. Pensado para que las
  vistas "Fichas" (#12), "Limpieza de nido" (#13), "Mapa de nidos" (#14),
  "Varamientos" y "Necropsia" reutilicen TortuTAM.api en lugar de repetir
  fetch() en cada una.

  El GPS es siempre obligatorio al crear una limpieza (a diferencia de la
  ficha de anidacion, donde solo es obligatorio si hay PIT); esa validacion
  se hace en el cliente antes de llamar a crearLimpieza, no aqui.

  Autenticacion: el token se lee desde localStorage bajo la clave
  TOKEN_KEY. js/auth.js (issue #42) es quien lo guarda ahi tras un login o
  registro exitoso, antes de recargar la pagina.
*/
(function(){
  var TOKEN_KEY = 'tortutam_token';
  var API_BASE = (window.TortuTAM_CONFIG && window.TortuTAM_CONFIG.apiBase) || '/api';

  /* Sesión sin "Recordarme" (ver js/auth.js): si quedó la marca de sesión
     temporal en localStorage pero ya no está la de sessionStorage, el
     navegador se cerró desde el login y la sesión se descarta. Va aquí
     porque api.js es el primer script que lee el token. */
  try{
    if(localStorage.getItem('tortutam_sesion_temporal') === '1' &&
       !sessionStorage.getItem('tortutam_sesion_activa')){
      limpiarSesionLocal();
    }
  }catch(e){ /* sin almacenamiento no hay sesión que revisar */ }

  function getToken(){
    try{
      return localStorage.getItem(TOKEN_KEY);
    }catch(e){
      return null;
    }
  }

  function buildHeaders(extra){
    var headers = {};
    if(extra){
      Object.keys(extra).forEach(function(key){ headers[key] = extra[key]; });
    }
    var token = getToken();
    if(token){
      headers['Authorization'] = 'Bearer ' + token;
    }
    return headers;
  }

  function parseErrorBody(response){
    return response.json().catch(function(){ return null; });
  }

  // Un 401 con token significa que la sesion guardada ya no es valida
  // (vencida, o firmada con otra llave). js/auth.js solo revisa que exista
  // un token, asi que sin esto la app se queda mostrando errores 401 sin
  // volver al login. Se borra la sesion y se recarga una sola vez; los
  // registros pendientes de la cola offline siguen en IndexedDB.
  var sesionCerrada = false;
  function cerrarSesionVencida(){
    if(sesionCerrada) return;
    sesionCerrada = true;
    try{
      sessionStorage.setItem('tortutam_aviso_sesion', 'Su sesión se cerró; vuelva a iniciar sesión');
    }catch(e){ /* sin sessionStorage solo se omite el aviso */ }
    limpiarSesionLocal();
    location.reload();
  }

  function limpiarSesionLocal(){
    try{
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem('tortutam_nombre_completo');
      localStorage.removeItem('tortutam_roles');
      localStorage.removeItem('tortutam_playa_id');
      localStorage.removeItem('tortutam_estado');
      localStorage.removeItem('tortutam_sesion_temporal');
      localStorage.removeItem('tortutam_anidaciones_sin_limpieza');
    }catch(e){ /* sin localStorage no habia sesion que borrar */ }
  }

  function request(path, options){
    options = options || {};
    var isFormData = (typeof FormData !== 'undefined') && (options.body instanceof FormData);
    var headers = buildHeaders(options.headers);
    var body = options.body;

    if(!isFormData && body !== undefined && typeof body !== 'string'){
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }

    return fetch(API_BASE + path, {
      method: options.method || 'GET',
      headers: headers,
      body: body
    }).then(function(response){
      if(response.status === 401 && headers['Authorization'] && path.indexOf('/auth/') !== 0){
        cerrarSesionVencida();
      }
      if(!response.ok){
        return parseErrorBody(response).then(function(data){
          if(response.status === 403 && headers['Authorization'] && path.indexOf('/auth/') !== 0 &&
             data && /traslado/i.test(String(data.mensaje || data.title || ''))){
            cerrarSesionVencida();
          }
          var mensaje = (data && (data.mensaje || data.title)) || ('El servidor respondió con un error (' + response.status + ').');
          var error = new Error(mensaje);
          error.status = response.status;
          error.data = data;
          throw error;
        });
      }
      if(response.status === 204){ return null; }
      return response.json().catch(function(){ return null; });
    });
  }

  function buildQueryString(params){
    var esc = encodeURIComponent;
    var partes = [];
    Object.keys(params || {}).forEach(function(key){
      var valor = params[key];
      if(valor === undefined || valor === null || valor === ''){ return; }
      partes.push(esc(key) + '=' + esc(valor));
    });
    return partes.length ? ('?' + partes.join('&')) : '';
  }

  // Sube una foto a /{ruta}/{id}/fotos (campo multipart "archivos"). Con
  // evidencia = true se agrega ?evidencia=true.
  function subirArchivoFoto(ruta, id, file, evidencia){
    var formData = new FormData();
    formData.append('archivos', file);
    return request('/' + ruta + '/' + id + '/fotos' + (evidencia ? '?evidencia=true' : ''), { method:'POST', body: formData });
  }

  function descargarArchivoFoto(ruta, id, fotoId){
    return fetch(API_BASE + '/' + ruta + '/' + id + '/fotos/' + fotoId + '/archivo', {
      headers: buildHeaders()
    }).then(function(response){
      if(!response.ok){
        var error = new Error('No se pudo descargar la foto (' + response.status + ').');
        error.status = response.status;
        throw error;
      }
      return response.blob();
    });
  }

  window.TortuTAM = window.TortuTAM || {};
  window.TortuTAM.api = {
    // Unicos endpoints publicos: no requieren Authorization. buildHeaders
    // igual agrega el header si ya hay un token viejo en localStorage, pero
    // el servidor no lo exige aqui, asi que no rompe nada.
    login: function(email, password){
      return request('/auth/login', { method:'POST', body:{ email: email, password: password } });
    },

    registrar: function(payload){
      return request('/auth/registro', { method:'POST', body: payload });
    },

    getPlayas: function(){ return request('/catalogos/playas'); },
    getPlayasPublicas: function(){ return request('/auth/playas'); },
    getEspecies: function(){ return request('/catalogos/especies'); },
    getAcciones: function(){ return request('/catalogos/acciones'); },
    getUsoNido: function(){ return request('/catalogos/uso-nido'); },
    getCategoriasConteo: function(){ return request('/catalogos/categorias-conteo'); },

    // headers es opcional; js/sync-queue.js (#15) lo usa para reenviar
    // Idempotency-Key al reintentar una ficha encolada sin conexion.
    crearFicha: function(payload, headers){
      return request('/fichas', { method:'POST', body: payload, headers: headers });
    },

    listarFichas: function(filtros){
      return request('/fichas' + buildQueryString(filtros));
    },

    obtenerFicha: function(id){
      return request('/fichas/' + id);
    },

    // Anidaciones sin limpieza de la playa del usuario (issue #106): se
    // guardan en el dispositivo para buscar la ficha de anidación en
    // Limpieza sin conexión.
    listarAnidacionesSinLimpieza: function(){
      return request('/fichas/sin-limpieza');
    },

    actualizarFicha: function(id, payload){
      return request('/fichas/' + id, { method:'PUT', body: payload });
    },

    // evidencia = true marca la foto como foto de la ficha fisica
    // (POST .../fotos?evidencia=true).
    subirFoto: function(fichaId, file, evidencia){
      return subirArchivoFoto('fichas', fichaId, file, evidencia);
    },

    // Metodos genericos por recurso ('fichas' | 'limpiezas' | 'varamientos' |
    // 'necropsias'); los usa la cola offline y el detalle de evidencia.
    subirFotoRegistro: function(ruta, id, file, evidencia){
      return subirArchivoFoto(ruta, id, file, evidencia);
    },

    listarFotos: function(ruta, id){
      return request('/' + ruta + '/' + id + '/fotos');
    },

    obtenerArchivoFoto: function(ruta, id, fotoId){
      return descargarArchivoFoto(ruta, id, fotoId);
    },

    listarFotosFicha: function(id){ return request('/fichas/' + id + '/fotos'); },
    listarFotosLimpieza: function(id){ return request('/limpiezas/' + id + '/fotos'); },
    listarFotosVaramiento: function(id){ return request('/varamientos/' + id + '/fotos'); },
    listarFotosNecropsia: function(id){ return request('/necropsias/' + id + '/fotos'); },

    subirFotoLimpieza: function(limpiezaId, file, evidencia){
      return subirArchivoFoto('limpiezas', limpiezaId, file, evidencia);
    },

    subirFotoNecropsia: function(necropsiaId, file, evidencia){
      return subirArchivoFoto('necropsias', necropsiaId, file, evidencia);
    },

    // headers es opcional, igual que en crearFicha (Idempotency-Key).
    crearLimpieza: function(payload, headers){
      return request('/limpiezas', { method:'POST', body: payload, headers: headers });
    },

    listarLimpiezas: function(filtros){
      return request('/limpiezas' + buildQueryString(filtros));
    },

    obtenerLimpieza: function(id){
      return request('/limpiezas/' + id);
    },

    // headers es opcional, igual que en crearFicha: la cola offline reenvia
    // el mismo Idempotency-Key en cada reintento.
    crearVaramiento: function(payload, headers){
      return request('/varamientos', { method:'POST', body: payload, headers: headers });
    },

    listarVaramientos: function(filtros){
      return request('/varamientos' + buildQueryString(filtros));
    },

    obtenerVaramiento: function(id){
      return request('/varamientos/' + id);
    },

    // Acepta un File o un arreglo de File; cada foto se manda en su propio
    // POST multipart (campo "archivos", el nombre del parámetro en la API), igual que las fotos de fichas.
    subirFotosVaramiento: function(varamientoId, fotos, evidencia){
      function subirUna(file){
        return subirArchivoFoto('varamientos', varamientoId, file, evidencia);
      }
      if(Array.isArray(fotos)){ return Promise.all(fotos.map(subirUna)); }
      return subirUna(fotos);
    },

    // Descarga el archivo de una foto con el token de sesion y lo devuelve
    // como Blob, para mostrarlo con URL.createObjectURL (un <img src> directo
    // no manda el header Authorization).
    obtenerArchivoFotoVaramiento: function(varamientoId, fotoId){
      return descargarArchivoFoto('varamientos', varamientoId, fotoId);
    },

    crearNecropsia: function(payload, headers){
      return request('/necropsias', { method:'POST', body: payload, headers: headers });
    },

    listarNecropsias: function(filtros){
      return request('/necropsias' + buildQueryString(filtros));
    },

    obtenerNecropsia: function(id){
      return request('/necropsias/' + id);
    },

    eliminarFicha: function(id){ return request('/fichas/' + id, { method:'DELETE' }); },
    eliminarLimpieza: function(id){ return request('/limpiezas/' + id, { method:'DELETE' }); },
    eliminarVaramiento: function(id){ return request('/varamientos/' + id, { method:'DELETE' }); },
    eliminarNecropsia: function(id){ return request('/necropsias/' + id, { method:'DELETE' }); },

    obtenerEstadisticasPanel: function(limite){
      return request('/panel/estadisticas' + buildQueryString({ limite: limite }));
    },

    obtenerReporteCorte: function(fecha, playaId){
      return request('/reportes/corte' + buildQueryString({ fecha: fecha, playaId: playaId }));
    },

    listarAltasPendientes: function(){
      return request('/usuarios/pendientes');
    },

    aprobarAlta: function(id, rol, playaId){
      var body = { rol: rol };
      if(playaId !== undefined && playaId !== null && playaId !== ''){ body.playaId = Number(playaId); }
      return request('/usuarios/' + encodeURIComponent(id) + '/aprobar', { method:'POST', body: body });
    },

    rechazarAlta: function(id){
      return request('/usuarios/' + encodeURIComponent(id) + '/rechazar', { method:'POST' });
    },

    listarUsuarios: function(filtros){
      return request('/usuarios' + buildQueryString(filtros));
    },

    actualizarUsuario: function(id, nombreCompleto){
      return request('/usuarios/' + encodeURIComponent(id), { method:'PUT', body:{ nombreCompleto: nombreCompleto } });
    },

    cambiarRolUsuario: function(id, rol){
      return request('/usuarios/' + encodeURIComponent(id) + '/rol', { method:'PUT', body:{ rol: rol } });
    },

    solicitarTrasladoUsuario: function(id, playaDestinoId, comentario){
      return request('/usuarios/' + encodeURIComponent(id) + '/playa', {
        method:'PUT',
        body:{ playaDestinoId: Number(playaDestinoId), comentario: comentario }
      });
    },

    listarTraslados: function(tipo, estado){
      return request('/traslados' + buildQueryString({ tipo: tipo, estado: estado }));
    },

    aceptarTraslado: function(id){
      return request('/traslados/' + encodeURIComponent(id) + '/aceptar', { method:'POST' });
    },

    rechazarTraslado: function(id){
      return request('/traslados/' + encodeURIComponent(id) + '/rechazar', { method:'POST' });
    },

    desactivarUsuario: function(id){
      return request('/usuarios/' + encodeURIComponent(id) + '/desactivar', { method:'POST' });
    },

    reactivarUsuario: function(id){
      return request('/usuarios/' + encodeURIComponent(id) + '/reactivar', { method:'POST' });
    },

    obtenerNidosMapa: function(){
      return request('/nidos/mapa');
    }
  };
})();
