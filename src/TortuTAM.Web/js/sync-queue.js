/*
  Cola de sincronizacion offline (issue #15). Cuando POST /api/fichas o
  POST /api/limpiezas fallan por falta de conexion, js/ficha-nueva.js y
  js/limpieza-nueva.js encolan el registro aqui en vez de solo mostrar un
  error. La cola vive en IndexedDB (no localStorage) porque una ficha puede
  traer fotos adjuntas como archivos binarios y localStorage no las soporta
  ni tiene espacio suficiente.

  Forma de cada registro guardado en el object store 'cola':
    {
      id: number (autoincrement),
      tipo: 'ficha' | 'limpieza' | 'varamiento' | 'necropsia',
      payload: object,          // mismo body que se le manda a la API
      fotos: File[],            // fotos generales; [] si no hay
      evidencias: File[],       // fotos de la ficha fisica (evidencia); los registros
                                // encolados antes del issue #82 no traen este campo
      idempotencyKey: string|null,  // registros nuevos de los 4 tipos; null en los
                                // limpieza/necropsia encolados antes del issue #82
      numeroFicha: string,      // descripcion para mostrar/depurar, no se usa para logica
                                // fichaIdServidor guarda tambien el id del varamiento creado
      estado: 'pendiente' | 'fotos_pendientes' | 'atencion',
      fichaIdServidor: number|null, // id que devolvio el servidor una vez creada la ficha
      intentos: number,
      mensajeError: string|null,
      creadoEn: string (ISO),
      actualizadoEn: string (ISO)
    }

  Estados:
    - pendiente: todavia no se logro enviar el POST principal (ficha o limpieza).
    - fotos_pendientes: la ficha ya se creo en el servidor (fichaIdServidor
      quedo lleno) pero aun faltan fotos por subir con
      POST /api/{tipo}/{id}/fotos. Primero se suben las evidencias
      (?evidencia=true) y despues las fotos generales.
    - atencion: el servidor respondio un error 4xx distinto de 409 (datos
      invalidos). No se reintenta solo: alguien debe revisar el registro.

  Idempotencia: POST /api/fichas, /limpiezas, /varamientos y /necropsias
  aceptan un header opcional Idempotency-Key (el registro que no trae
  llave, por haberse encolado antes, se reenvia sin el header).
  Se genera una vez al encolar y se reenvia igual en cada reintento, para
  que un mismo registro no se duplique si el POST tuvo exito en el servidor
  pero la respuesta no llego al cliente (p. ej. se perdio la señal justo
  despues de guardar). Ademas, en limpiezas y necropsias una respuesta 409 se
  trata como "ya se habia sincronizado antes" (numero_ficha y varamiento_id
  son unicos).

  Este modulo no toca el DOM: dispara el evento 'tortutam:cola-cambio' en
  window con el conteo actualizado ({pendientes, atencion, total}) despues
  de cualquier cambio, para que js/pwa.js actualice el indicador sin que
  ambos archivos se acoplen directamente.
*/
(function(){
  var api = window.TortuTAM && window.TortuTAM.api;

  var DB_NAME = 'tortutam-sync-queue';
  var DB_VERSION = 1;
  var NOMBRE_STORE = 'cola';

  var dbPromise = null;

  function abrirDb(){
    if(dbPromise){ return dbPromise; }
    dbPromise = new Promise(function(resolve, reject){
      if(!window.indexedDB){
        reject(new Error('Este navegador no soporta IndexedDB; la cola de sincronización offline no está disponible.'));
        return;
      }
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function(){
        var db = req.result;
        if(!db.objectStoreNames.contains(NOMBRE_STORE)){
          db.createObjectStore(NOMBRE_STORE, { keyPath: 'id', autoIncrement: true });
        }
      };
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error); };
    });
    return dbPromise;
  }

  function generarIdempotencyKey(){
    if(window.crypto && typeof window.crypto.randomUUID === 'function'){
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c){
      var r = Math.random() * 16 | 0;
      var v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  /* ---------------- Acceso a IndexedDB ---------------- */

  function agregarRegistro(registro){
    return abrirDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction(NOMBRE_STORE, 'readwrite');
        var req = tx.objectStore(NOMBRE_STORE).add(registro);
        req.onsuccess = function(){ resolve(req.result); };
        req.onerror = function(){ reject(req.error); };
      });
    });
  }

  function guardarRegistro(registro){
    registro.actualizadoEn = new Date().toISOString();
    return abrirDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction(NOMBRE_STORE, 'readwrite');
        tx.objectStore(NOMBRE_STORE).put(registro);
        tx.oncomplete = function(){ resolve(); };
        tx.onerror = function(){ reject(tx.error); };
      });
    });
  }

  function eliminarRegistro(id){
    return abrirDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction(NOMBRE_STORE, 'readwrite');
        tx.objectStore(NOMBRE_STORE).delete(id);
        tx.oncomplete = function(){ resolve(); };
        tx.onerror = function(){ reject(tx.error); };
      });
    });
  }

  function listarPendientes(){
    return abrirDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction(NOMBRE_STORE, 'readonly');
        var req = tx.objectStore(NOMBRE_STORE).getAll();
        req.onsuccess = function(){ resolve(req.result || []); };
        req.onerror = function(){ reject(req.error); };
      });
    });
  }

  function contarPendientes(){
    return listarPendientes().then(function(items){
      var atencion = items.filter(function(r){ return r.estado === 'atencion'; }).length;
      return { pendientes: items.length - atencion, atencion: atencion, total: items.length };
    }).catch(function(){
      return { pendientes: 0, atencion: 0, total: 0 };
    });
  }

  /* ---------------- Notificacion al indicador (js/pwa.js) ---------------- */

  function notificarCambio(counts){
    function emitir(c){
      try{
        window.dispatchEvent(new CustomEvent('tortutam:cola-cambio', { detail: c }));
      }catch(e){
        /* CustomEvent no disponible en este navegador: el indicador se
           actualizara igual en la siguiente carga de la app. */
      }
    }
    if(counts){ emitir(counts); return Promise.resolve(counts); }
    return contarPendientes().then(function(c){ emitir(c); return c; });
  }

  /* ---------------- Encolar ---------------- */

  var TIPOS_VALIDOS = ['ficha', 'limpieza', 'varamiento', 'necropsia'];

  // Los 4 tipos aceptan Idempotency-Key y pueden llevar fotos y evidencias
  // que se suben despues de crear el registro.
  var RUTAS_API = {
    ficha: 'fichas',
    limpieza: 'limpiezas',
    varamiento: 'varamientos',
    necropsia: 'necropsias'
  };

  function copiarArchivos(lista){
    return (lista && lista.length) ? Array.prototype.slice.call(lista) : [];
  }

  function descripcionRegistro(tipo, payload){
    if(!payload){ return ''; }
    if(tipo === 'varamiento'){
      return 'Varamiento ' + (payload.fechaVaramiento || '') + ' #' + (payload.numeroTortugaDia || '');
    }
    if(tipo === 'necropsia'){
      return 'Necropsia del varamiento ' + (payload.varamientoId || '');
    }
    // El número de ficha lo asigna el servidor al sincronizar (issue #106).
    if(tipo === 'limpieza'){
      return 'Limpieza del ' + (payload.fechaLimpieza || '') + (payload.nido ? ' · nido ' + payload.nido : '');
    }
    return 'Anidación del ' + (payload.fecha || '') + (payload.numeroNido ? ' · nido ' + payload.numeroNido : '');
  }

  function encolar(tipo, payload, fotos, evidencias){
    if(TIPOS_VALIDOS.indexOf(tipo) === -1){
      return Promise.reject(new Error('Tipo de registro no reconocido: ' + tipo));
    }
    var ahora = new Date().toISOString();
    var registro = {
      tipo: tipo,
      payload: payload,
      fotos: copiarArchivos(fotos),
      evidencias: copiarArchivos(evidencias),
      idempotencyKey: generarIdempotencyKey(),
      numeroFicha: descripcionRegistro(tipo, payload),
      estado: 'pendiente',
      fichaIdServidor: null,
      intentos: 0,
      mensajeError: null,
      creadoEn: ahora,
      actualizadoEn: ahora
    };
    return agregarRegistro(registro).then(function(id){
      registro.id = id;
      return notificarCambio().then(function(){ return registro; });
    });
  }

  // Registro ya creado en el servidor cuyas imagenes no se pudieron subir
  // (p. ej. se fue la señal justo despues de guardar): entra directo en
  // 'fotos_pendientes' para que se reintente la subida sin volver a crearlo.
  function encolarFotosPendientes(tipo, idServidor, descripcion, fotos, evidencias){
    if(TIPOS_VALIDOS.indexOf(tipo) === -1 || !idServidor){
      return Promise.reject(new Error('No se puede encolar la subida de fotos.'));
    }
    var ahora = new Date().toISOString();
    var registro = {
      tipo: tipo,
      payload: {},
      fotos: copiarArchivos(fotos),
      evidencias: copiarArchivos(evidencias),
      idempotencyKey: null,
      numeroFicha: descripcion || '',
      estado: 'fotos_pendientes',
      fichaIdServidor: idServidor,
      intentos: 0,
      mensajeError: null,
      creadoEn: ahora,
      actualizadoEn: ahora
    };
    return agregarRegistro(registro).then(function(id){
      registro.id = id;
      return notificarCambio().then(function(){ return registro; });
    });
  }

  /* ---------------- Sincronizacion ---------------- */

  function esFallaDeRed(err){
    return !(err && typeof err.status === 'number');
  }

  function manejarErrorEnvio(registro, err){
    if(err && err.status === 409 && (registro.tipo === 'varamiento' || registro.idempotencyKey)){
      // Con Idempotency-Key el reenvio duplicado ya lo resuelve el servidor
      // (responde 200 con la ficha ya creada). Un 409 significa entonces que
      // otro registro ya ocupa el mismo numero o la misma clave unica: requiere
      // revision manual y no se descarta, para no perder la evidencia encolada.
      registro.estado = 'atencion';
      registro.mensajeError = err.message || 'ya existe un registro con los mismos datos únicos (número de ficha o varamiento).';
      return guardarRegistro(registro).then(function(){ return 'atencion'; });
    }
    if(err && err.status === 409){
      // numero_ficha ya existe en el servidor: ya se habia sincronizado en
      // un intento anterior cuya respuesta no llego al cliente.
      return eliminarRegistro(registro.id).then(function(){ return 'sincronizado'; });
    }
    if(esFallaDeRed(err)){
      return guardarRegistro(registro).then(function(){ return 'pendiente'; });
    }
    if(typeof err.status === 'number' && err.status >= 400 && err.status < 500){
      registro.estado = 'atencion';
      registro.mensajeError = err.message || ('el servidor respondió con un error (' + err.status + ').');
      return guardarRegistro(registro).then(function(){ return 'atencion'; });
    }
    // Errores 5xx u otros inesperados: se tratan como transitorios y se
    // reintentan mas adelante, sin marcar el registro para revision manual.
    registro.mensajeError = (err && err.message) || null;
    return guardarRegistro(registro).then(function(){ return 'pendiente'; });
  }

  // Sube una lista de archivos y devuelve los que fallaron.
  function subirLista(registro, archivos, evidencia){
    var ruta = RUTAS_API[registro.tipo];
    var fallidos = [];
    var tareas = archivos.map(function(archivo){
      return api.subirFotoRegistro(ruta, registro.fichaIdServidor, archivo, evidencia).then(function(){
        return true;
      }).catch(function(){
        fallidos.push(archivo);
        return false;
      });
    });
    return Promise.all(tareas).then(function(){ return fallidos; });
  }

  // Registros anteriores al issue #82 no traen "evidencias".
  function archivosPendientes(registro){
    return (registro.evidencias ? registro.evidencias.length : 0) + (registro.fotos ? registro.fotos.length : 0);
  }

  function subirFotosPendientes(registro){
    if(!archivosPendientes(registro)){
      return eliminarRegistro(registro.id).then(function(){ return 'sincronizado'; });
    }
    return subirLista(registro, registro.evidencias || [], true).then(function(evidenciasFallidas){
      registro.evidencias = evidenciasFallidas;
      return subirLista(registro, registro.fotos || [], false);
    }).then(function(fotosFallidas){
      registro.fotos = fotosFallidas;
      if(!archivosPendientes(registro)){
        return eliminarRegistro(registro.id).then(function(){ return 'sincronizado'; });
      }
      return guardarRegistro(registro).then(function(){ return 'fotos_pendientes'; });
    });
  }

  function sincronizarConFotos(registro){
    registro.intentos += 1;
    var crear = {
      ficha: api.crearFicha,
      limpieza: api.crearLimpieza,
      varamiento: api.crearVaramiento,
      necropsia: api.crearNecropsia
    }[registro.tipo];
    var encabezados = registro.idempotencyKey ? { 'Idempotency-Key': registro.idempotencyKey } : undefined;
    return crear(registro.payload, encabezados).then(function(ficha){
      var fichaId = ficha && ficha.id;
      if(archivosPendientes(registro) && fichaId){
        registro.fichaIdServidor = fichaId;
        registro.estado = 'fotos_pendientes';
        registro.mensajeError = null;
        return guardarRegistro(registro).then(function(){ return subirFotosPendientes(registro); });
      }
      return eliminarRegistro(registro.id).then(function(){ return 'sincronizado'; });
    }).catch(function(err){
      return manejarErrorEnvio(registro, err);
    });
  }

  // Registros encolados antes del cambio de roles traen el nombre del
  // observador y las iniciales; el servidor ahora los toma de la cuenta.
  function limpiarCamposObsoletos(registro){
    if(registro.payload && typeof registro.payload === 'object'){
      delete registro.payload.formulo;
      delete registro.payload.observadorNombre;
    }
  }

  function procesarRegistro(registro){
    if(!api){ return Promise.resolve('pendiente'); }
    limpiarCamposObsoletos(registro);
    if(registro.estado === 'atencion'){ return Promise.resolve('atencion'); }
    if(registro.estado === 'fotos_pendientes'){ return subirFotosPendientes(registro); }
    return sincronizarConFotos(registro);
  }

  function intentarSincronizar(){
    return listarPendientes().then(function(items){
      // Se procesa un registro a la vez (no en paralelo) para no saturar
      // una conexion movil recien recuperada y para mantener el orden de
      // captura en campo.
      return items.reduce(function(promesa, registro){
        return promesa.then(function(){ return procesarRegistro(registro); });
      }, Promise.resolve());
    }).catch(function(){
      /* fallo al leer la cola (p. ej. IndexedDB no disponible): no hay nada
         que sincronizar en este intento. */
    }).then(function(){
      return contarPendientes();
    }).then(function(counts){
      return notificarCambio(counts).then(function(){ return counts; });
    });
  }

  window.TortuTAM = window.TortuTAM || {};
  window.TortuTAM.syncQueue = {
    encolar: encolar,
    encolarFotosPendientes: encolarFotosPendientes,
    listarPendientes: listarPendientes,
    contarPendientes: contarPendientes,
    intentarSincronizar: intentarSincronizar
  };
})();
