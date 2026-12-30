/*
  Pantalla de acceso (issue #42): login y creacion de cuenta. Se ejecuta
  antes de que el resto de los modulos (catalogos.js, panel.js, etc.)
  disparen sus llamadas a la API, para decidir si se muestra #authScreen o
  .app segun haya o no un token valido en localStorage.

  Los demas modulos ya asumen que hay token al cargar; por eso, en vez de
  manejar la sesion en memoria, al loguearse o registrarse con exito se
  guarda el token y se recarga la pagina (location.reload()) para que todo
  vuelva a arrancar limpio.

  Usa la misma clave de localStorage que js/api.js (TOKEN_KEY), no una
  nueva.
*/
(function(){
  var TOKEN_KEY = 'tortutam_token';
  var NOMBRE_KEY = 'tortutam_nombre_completo';
  var ROLES_KEY = 'tortutam_roles';
  var PLAYA_KEY = 'tortutam_playa_id';
  var ESTADO_KEY = 'tortutam_estado';

  var authScreen = document.getElementById('authScreen');
  var appShell = document.querySelector('.app');
  if(!authScreen || !appShell) return;

  var api = window.TortuTAM && window.TortuTAM.api;

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

  function val(id){
    var el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }

  function escapeHtml(str){
    return String(str).replace(/[&<>"']/g, function(ch){
      return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch];
    });
  }

  function getToken(){
    try{ return localStorage.getItem(TOKEN_KEY); }catch(e){ return null; }
  }

  function guardarSesion(data){
    try{
      localStorage.setItem(TOKEN_KEY, data.token);
    }catch(e){
      /* Sin localStorage disponible (modo privado estricto, cuota llena,
         etc.) no hay forma de mantener sesion. Se avisa al llamador para
         que no recargue como si hubiera funcionado. */
      return false;
    }
    try{
      if(data.nombreCompleto){ localStorage.setItem(NOMBRE_KEY, data.nombreCompleto); }
      if(data.roles){ localStorage.setItem(ROLES_KEY, JSON.stringify(data.roles)); }
      if(data.playaId !== null && data.playaId !== undefined){ localStorage.setItem(PLAYA_KEY, String(data.playaId)); }
      else { localStorage.removeItem(PLAYA_KEY); }
      if(data.estado !== null && data.estado !== undefined){ localStorage.setItem(ESTADO_KEY, String(data.estado)); }
    }catch(e){
      /* El token (lo minimo indispensable) ya quedo guardado; si estos
         datos secundarios fallan no se considera fallo de la sesion. */
    }
    return true;
  }

  /* "Recordarme" (issue #78). Marcado (por defecto): la sesión queda
     guardada en el dispositivo, necesario para trabajar sin señal en campo.
     Desmarcado: se deja una marca en localStorage y otra en sessionStorage;
     al cerrar el navegador sessionStorage se borra y js/api.js, que carga
     primero, cierra la sesión al detectar la marca huérfana. */
  var SESION_TEMPORAL_KEY = 'tortutam_sesion_temporal';
  var SESION_ACTIVA_KEY = 'tortutam_sesion_activa';

  function recordarme(){
    var chk = document.getElementById('login_recordarme');
    return !chk || chk.checked;
  }

  function marcarSesionTemporal(temporal){
    try{
      if(temporal){
        localStorage.setItem(SESION_TEMPORAL_KEY, '1');
        sessionStorage.setItem(SESION_ACTIVA_KEY, '1');
      } else {
        localStorage.removeItem(SESION_TEMPORAL_KEY);
      }
    }catch(e){ /* sin almacenamiento la sesión queda como persistente */ }
  }

  function mostrarAcceso(){
    appShell.hidden = true;
    authScreen.hidden = false;
  }

  function mostrarApp(){
    authScreen.hidden = true;
    appShell.hidden = false;
  }

  if(getToken()){
    mostrarApp();
  } else {
    mostrarAcceso();
  }

  /* ---------------- Cerrar sesión ---------------- */

  var sessionUser = document.getElementById('sessionUser');
  var logoutBtn = document.getElementById('logoutBtn');

  if(sessionUser){
    try{ sessionUser.textContent = localStorage.getItem(NOMBRE_KEY) || ''; }catch(e){}
  }

  function borrarSesion(){
    [TOKEN_KEY, NOMBRE_KEY, ROLES_KEY, PLAYA_KEY, ESTADO_KEY, 'tortutam_sesion_temporal',
      'tortutam_anidaciones_sin_limpieza'].forEach(function(k){
      try{ localStorage.removeItem(k); }catch(e){}
    });
    try{ sessionStorage.removeItem('tortutam_sesion_activa'); }catch(e){}
  }

  /* El token es un JWT sin estado en el servidor: cerrar sesión es borrarlo
     del dispositivo. Si hay registros sin sincronizar se avisa antes, porque
     la cola offline los enviaría con la cuenta que inicie sesión después. */
  if(logoutBtn){
    logoutBtn.addEventListener('click', function(){
      var cola = window.TortuTAM && window.TortuTAM.syncQueue;
      var conteo = cola ? cola.contarPendientes() : Promise.resolve({ total: 0 });
      logoutBtn.disabled = true;
      conteo.then(function(c){
        var total = (c && c.total) || 0;
        var mensaje = total > 0
          ? 'Hay ' + total + (total === 1 ? ' registro' : ' registros') + ' sin sincronizar en este dispositivo. ' +
            'Si cierras sesión se enviarán con la próxima cuenta que inicie sesión aquí. ¿Cerrar sesión de todos modos?'
          : '¿Cerrar sesión?';
        if(!window.confirm(mensaje)){
          logoutBtn.disabled = false;
          return;
        }
        borrarSesion();
        location.reload();
      }).catch(function(){
        logoutBtn.disabled = false;
      });
    });
  }

  /* ---------------- Vistas login / registro ---------------- */

  var panelLogin = document.getElementById('authPanelLogin');
  var panelRegistro = document.getElementById('authPanelRegistro');
  var goToRegistro = document.getElementById('goToRegistro');
  var goToLogin = document.getElementById('goToLogin');

  /* Sin pestañas: la pantalla abre en "Iniciar sesión" y el enlace
     "Crear una" / "Inicia sesión" alterna entre las dos vistas. Al cambiar
     se enfoca el título para que el lector de pantalla anuncie la vista. */
  function cambiarVista(activa){
    var esLogin = activa === 'login';
    panelLogin.hidden = !esLogin;
    panelRegistro.hidden = esLogin;
    window.scrollTo(0, 0);
    var titulo = document.getElementById(esLogin ? 'authLoginTitle' : 'authRegistroTitle');
    if(titulo){ titulo.focus(); }
  }

  if(goToRegistro){ goToRegistro.addEventListener('click', function(){ cambiarVista('registro'); }); }
  if(goToLogin){ goToLogin.addEventListener('click', function(){ cambiarVista('login'); }); }

  /* ---------------- Playas del registro ---------------- */

  var regPlaya = document.getElementById('reg_playa');
  var playasCargadas = false;

  function cargarPlayasRegistro(){
    if(!regPlaya || playasCargadas || !api){ return; }
    api.getPlayasPublicas().then(function(playas){
      var opciones = '<option value="">Selecciona tu playa</option>';
      (playas || []).forEach(function(p){
        opciones += '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.nombre || p.codigo) + '</option>';
      });
      regPlaya.innerHTML = opciones;
      playasCargadas = true;
    }).catch(function(){
      regPlaya.innerHTML = '<option value="">No se pudieron cargar las playas</option>';
    });
  }

  if(goToRegistro){ goToRegistro.addEventListener('click', cargarPlayasRegistro); }

  /* ---------------- Mostrar / ocultar contraseña ---------------- */

  function habilitarTogglePassword(inputId, btnId){
    var input = document.getElementById(inputId);
    var btn = document.getElementById(btnId);
    if(!input || !btn) return;
    btn.addEventListener('click', function(){
      var seVaAMostrar = input.type === 'password';
      input.type = seVaAMostrar ? 'text' : 'password';
      btn.classList.toggle('is-visible', seVaAMostrar);
      btn.setAttribute('aria-pressed', seVaAMostrar ? 'true' : 'false');
      btn.setAttribute('aria-label', seVaAMostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
    });
  }

  habilitarTogglePassword('login_password', 'login_togglePassword');
  habilitarTogglePassword('reg_password', 'reg_togglePassword');

  /* ---------------- Requisitos de contraseña (registro) ---------------- */

  var regPassword = document.getElementById('reg_password');
  var requisitos = document.querySelectorAll('#reg_passwordHint li');

  function actualizarRequisitos(){
    var v = regPassword ? regPassword.value : '';
    requisitos.forEach(function(li){
      var req = li.dataset.req;
      var cumple = false;
      if(req === 'len'){ cumple = v.length >= 8; }
      else if(req === 'upper'){ cumple = /[A-Z]/.test(v); }
      else if(req === 'lower'){ cumple = /[a-z]/.test(v); }
      else if(req === 'digit'){ cumple = /\d/.test(v); }
      li.classList.toggle('is-met', cumple);
    });
  }

  if(regPassword){
    regPassword.addEventListener('input', actualizarRequisitos);
  }

  /* ---------------- Errores de campo ---------------- */

  function showFieldError(id, mensaje){
    var el = document.getElementById(id);
    if(!el) return;
    var campo = el.closest('.field');
    if(campo){ campo.classList.add('has-error'); }
    el.setAttribute('aria-invalid', 'true');
    var errorEl = document.getElementById('err_' + id);
    if(errorEl){ errorEl.textContent = mensaje; }
  }

  function clearFieldError(id){
    var el = document.getElementById(id);
    if(!el) return;
    var campo = el.closest('.field');
    if(campo){ campo.classList.remove('has-error'); }
    el.removeAttribute('aria-invalid');
    var errorEl = document.getElementById('err_' + id);
    if(errorEl){ errorEl.textContent = ''; }
  }

  function clearFieldErrors(ids){
    ids.forEach(clearFieldError);
  }

  /* ---------------- Estado de envio ---------------- */

  function setStatus(banner, mensajeOMensajes, tipo){
    banner.className = 'status-banner is-visible is-' + tipo;
    banner.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
    var spinner = tipo === 'loading' ? '<svg class="spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="12" cy="12" r="9" opacity="0.25"/><path d="M21 12a9 9 0 0 0-9-9"/></svg>' : '';

    if(Array.isArray(mensajeOMensajes)){
      var items = mensajeOMensajes.map(function(m){
        var texto = (typeof m === 'string') ? m : ((m && (m.mensaje || m.description || m.message)) || String(m));
        return '<li>' + escapeHtml(texto) + '</li>';
      }).join('');
      banner.innerHTML = spinner + '<ul class="form-errors-list">' + items + '</ul>';
    } else {
      banner.innerHTML = spinner + '<span>' + escapeHtml(mensajeOMensajes) + '</span>';
    }
  }

  function clearStatus(banner){
    banner.className = 'status-banner';
    banner.innerHTML = '';
  }

  function esFallaDeRed(err){
    return !(err && typeof err.status === 'number');
  }

  /* ---------------- Login ---------------- */

  var loginForm = document.getElementById('loginForm');
  var loginStatus = document.getElementById('loginStatus');
  var loginSubmitBtn = document.getElementById('loginSubmitBtn');

  function validarLogin(){
    clearFieldErrors(['login_email', 'login_password']);
    var ok = true;
    var email = val('login_email');
    if(!email){
      showFieldError('login_email', 'Ingresa tu correo.');
      ok = false;
    } else if(!EMAIL_RE.test(email)){
      showFieldError('login_email', 'Ingresa un correo válido.');
      ok = false;
    }
    if(!val('login_password')){
      showFieldError('login_password', 'Ingresa tu contraseña.');
      ok = false;
    }
    return ok;
  }

  try{
    var avisoSesion = sessionStorage.getItem('tortutam_aviso_sesion');
    if(avisoSesion){
      sessionStorage.removeItem('tortutam_aviso_sesion');
      if(!getToken() && loginStatus){ setStatus(loginStatus, avisoSesion, 'warning'); }
    }
  }catch(e){ /* sin sessionStorage no hay aviso */ }

  if(loginForm){
    loginForm.addEventListener('submit', function(evt){
      evt.preventDefault();

      if(!api){
        setStatus(loginStatus, 'No se pudo conectar con la API. Revisa la configuración.', 'error');
        return;
      }

      if(!validarLogin()){
        setStatus(loginStatus, 'Revisa los campos marcados.', 'error');
        return;
      }

      setStatus(loginStatus, 'Iniciando sesión…', 'loading');
      loginSubmitBtn.disabled = true;

      api.login(val('login_email'), val('login_password')).then(function(data){
        if(data && (data.estado === 'Pendiente' || data.estado === 0 ||
            (typeof data.estado === 'string' && /traslado/i.test(data.estado)))){
          loginSubmitBtn.disabled = false;
          setStatus(loginStatus, 'Cuenta en revisión', 'warning');
          return;
        }
        if(!guardarSesion(data)){
          loginSubmitBtn.disabled = false;
          setStatus(loginStatus, 'No se pudo guardar la sesión en este navegador (almacenamiento bloqueado o modo privado). Habilita el almacenamiento local e intenta de nuevo.', 'error');
          return;
        }
        marcarSesionTemporal(!recordarme());
        clearStatus(loginStatus);
        location.reload();
      }).catch(function(err){
        loginSubmitBtn.disabled = false;
        var mensajeApi = (err && err.data && err.data.mensaje) || '';
        if(err && err.status === 401 && /revisi[oó]n|traslado/i.test(mensajeApi)){
          setStatus(loginStatus, 'Cuenta en revisión', 'warning');
        } else if(err && err.status === 401){
          setStatus(loginStatus, mensajeApi || 'Correo o contraseña incorrectos.', 'error');
        } else if(err && err.status === 403){
          setStatus(loginStatus, 'Tu cuenta no tiene una playa asignada. Pide a tu coordinador o jefe que te asigne una para poder entrar.', 'error');
        } else if(esFallaDeRed(err)){
          setStatus(loginStatus, 'No hay conexión con el servidor. Verifica tu conexión e intenta de nuevo.', 'error');
        } else {
          setStatus(loginStatus, (err && err.message) || 'No se pudo iniciar sesión. Intenta de nuevo.', 'error');
        }
      });
    });
  }

  /* ---------------- Registro ---------------- */

  var registroForm = document.getElementById('registroForm');
  var registroStatus = document.getElementById('registroStatus');
  var registroSubmitBtn = document.getElementById('registroSubmitBtn');

  function validarRegistro(){
    clearFieldErrors(['reg_nombre', 'reg_apellido', 'reg_email', 'reg_playa', 'reg_password']);
    var ok = true;

    if(!val('reg_nombre')){
      showFieldError('reg_nombre', 'Ingresa tu nombre.');
      ok = false;
    }
    if(!val('reg_apellido')){
      showFieldError('reg_apellido', 'Ingresa tu apellido.');
      ok = false;
    }

    var email = val('reg_email');
    if(!email){
      showFieldError('reg_email', 'Ingresa tu correo.');
      ok = false;
    } else if(!EMAIL_RE.test(email)){
      showFieldError('reg_email', 'Ingresa un correo válido.');
      ok = false;
    }

    if(!val('reg_playa')){
      showFieldError('reg_playa', 'Selecciona tu playa.');
      ok = false;
    }

    var password = val('reg_password');
    if(!PASSWORD_RE.test(password)){
      showFieldError('reg_password', 'La contraseña no cumple los requisitos de abajo.');
      ok = false;
    }

    return ok;
  }

  if(registroForm){
    registroForm.addEventListener('submit', function(evt){
      evt.preventDefault();

      if(!api){
        setStatus(registroStatus, 'No se pudo conectar con la API. Revisa la configuración.', 'error');
        return;
      }

      if(!validarRegistro()){
        setStatus(registroStatus, 'Revisa los campos marcados.', 'error');
        return;
      }

      var payload = {
        nombre: val('reg_nombre'),
        apellido: val('reg_apellido'),
        email: val('reg_email'),
        playaId: Number(val('reg_playa')),
        password: val('reg_password')
      };

      setStatus(registroStatus, 'Creando cuenta...', 'loading');
      registroSubmitBtn.disabled = true;

      api.registrar(payload).then(function(){
        registroSubmitBtn.disabled = false;
        clearStatus(registroStatus);
        registroForm.reset();
        actualizarRequisitos();
        cambiarVista('login');
        setStatus(loginStatus, 'Su cuenta se encuentra en revisión', 'success');
      }).catch(function(err){
        registroSubmitBtn.disabled = false;

        if(err && err.status === 409){
          var mensaje = (err.data && err.data.mensaje) || 'Ese correo ya está registrado.';
          showFieldError('reg_email', mensaje);
          setStatus(registroStatus, mensaje, 'error');
        } else if(err && err.status === 400 && err.data && Array.isArray(err.data.errores) && err.data.errores.length){
          showFieldError('reg_password', 'La contraseña no cumple los requisitos.');
          setStatus(registroStatus, err.data.errores, 'error');
        } else if(esFallaDeRed(err)){
          setStatus(registroStatus, 'No hay conexión con el servidor. Verifica tu conexión e intenta de nuevo.', 'error');
        } else {
          setStatus(registroStatus, (err && err.message) || 'No se pudo crear la cuenta. Intenta de nuevo.', 'error');
        }
      });
    });
  }
})();
