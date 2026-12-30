(function(){
  var permisos = (window.TortuTAM && window.TortuTAM.permisos) || null;

  function vistaPermitida(name){
    if(!permisos){ return true; }
    if(name === 'panel'){ return permisos.puedeVerPanel(); }
    if(name === 'necropsia'){ return permisos.puedeCrearNecropsia(); }
    if(name === 'altas'){ return permisos.puedeGestionarAltas(); }
    if(name === 'usuarios'){ return permisos.puedeGestionarUsuarios(); }
    if(name === 'traslados'){ return permisos.puedeGestionarTraslados(); }
    return true;
  }

  var views = ['panel', 'nueva', 'limpieza', 'varamientos', 'necropsia', 'fichas', 'mapa', 'altas', 'usuarios', 'traslados'].filter(vistaPermitida);
  var vistaInicial = views.indexOf('panel') !== -1 ? 'panel' : 'nueva';

  document.querySelectorAll('.nav-item, .view').forEach(function(el){
    if(views.indexOf(el.dataset.view) === -1){
      el.hidden = true;
      el.classList.remove('is-active');
    }
  });

  /* ---------- Submenú "Nuevo registro" (issue #111) ----------
     Agrupa las capturas. En escritorio se despliega dentro del menú
     lateral y queda abierto mientras la vista activa sea una captura; en
     teléfono (barra horizontal) se abre como lista flotante bajo la barra
     y se cierra al elegir, al tocar fuera o con Escape. */
  var grupo = document.getElementById('navGrupoRegistro');
  var toggle = document.getElementById('navNuevoRegistro');
  var submenu = document.getElementById('navSubmenuRegistro');
  var consultaMovil = window.matchMedia ? window.matchMedia('(max-width:760px)') : null;

  function esMovil(){ return !!(consultaMovil && consultaMovil.matches); }

  function vistasDelGrupo(){
    if(!submenu) return [];
    return Array.prototype.map.call(submenu.querySelectorAll('.nav-item'), function(el){ return el.dataset.view; })
      .filter(function(v){ return views.indexOf(v) !== -1; });
  }

  function posicionarSubmenu(){
    if(!submenu || !toggle) return;
    if(esMovil()){
      var r = toggle.getBoundingClientRect();
      submenu.style.top = Math.round(r.bottom + 6) + 'px';
    } else {
      submenu.style.top = '';
    }
  }

  function abrirSubmenu(abrir){
    if(!submenu || !toggle) return;
    submenu.hidden = !abrir;
    toggle.setAttribute('aria-expanded', abrir ? 'true' : 'false');
    if(grupo){ grupo.classList.toggle('is-open', abrir); }
    if(abrir){ posicionarSubmenu(); }
  }

  if(grupo && vistasDelGrupo().length === 0){ grupo.hidden = true; }

  if(toggle){
    toggle.addEventListener('click', function(){
      abrirSubmenu(submenu.hidden);
      if(!submenu.hidden && esMovil()){
        var primero = submenu.querySelector('.nav-item:not([hidden])');
        if(primero){ primero.focus(); }
      }
    });
  }

  document.addEventListener('click', function(event){
    if(!esMovil() || !submenu || submenu.hidden || !grupo) return;
    if(!grupo.contains(event.target)){ abrirSubmenu(false); }
  });

  document.addEventListener('keydown', function(event){
    if(event.key !== 'Escape' || !submenu || submenu.hidden) return;
    if(esMovil() || (grupo && grupo.contains(document.activeElement))){
      abrirSubmenu(false);
      if(toggle){ toggle.focus(); }
    }
  });

  window.addEventListener('resize', function(){
    if(submenu && !submenu.hidden){ posicionarSubmenu(); }
  });
  var navScroll = document.getElementById('primaryNav');
  if(navScroll){
    navScroll.addEventListener('scroll', function(){
      if(esMovil() && submenu && !submenu.hidden){ abrirSubmenu(false); }
    }, { passive: true });
  }
  if(consultaMovil && consultaMovil.addEventListener){
    consultaMovil.addEventListener('change', function(){
      var activa = (window.location.hash || '').replace('#', '');
      abrirSubmenu(!esMovil() && vistasDelGrupo().indexOf(activa) !== -1);
    });
  }

  function showView(name){
    if(views.indexOf(name) === -1){ name = vistaInicial; }

    var enGrupo = vistasDelGrupo().indexOf(name) !== -1;
    if(grupo){ grupo.classList.toggle('has-active', enGrupo); }
    if(esMovil()){ abrirSubmenu(false); }
    else if(enGrupo){ abrirSubmenu(true); }

    document.querySelectorAll('.view').forEach(function(section){
      section.classList.toggle('is-active', section.dataset.view === name);
    });

    document.querySelectorAll('.nav-item').forEach(function(item){
      var isActive = item.dataset.view === name;
      item.classList.toggle('active', isActive);
      if(isActive){
        item.setAttribute('aria-current', 'page');
      } else {
        item.removeAttribute('aria-current');
      }
    });

    if(window.history && history.replaceState){
      history.replaceState(null, '', '#' + name);
    }

    // Aviso para que las vistas refresquen datos al mostrarse (p. ej. la
    // lista de varamientos pendientes en Necropsia) sin acoplarse a nav.js.
    try{
      window.dispatchEvent(new CustomEvent('tortutam:vista-cambio', { detail: { vista: name } }));
    }catch(e){
      /* CustomEvent no disponible: las vistas cargan sus datos al iniciar. */
    }
  }

  var nav = document.getElementById('primaryNav');
  if(nav){
    nav.addEventListener('click', function(event){
      var item = event.target.closest('.nav-item');
      if(!item) return;
      showView(item.dataset.view);
    });
  }

  // Enlaces internos que cambian el hash (p. ej. #necropsia) también cambian de vista.
  window.addEventListener('hashchange', function(){
    showView((window.location.hash || '').replace('#', ''));
  });

  var initial = (window.location.hash || '').replace('#', '');
  showView(views.indexOf(initial) !== -1 ? initial : vistaInicial);

  window.TortuTAM = window.TortuTAM || {};
  window.TortuTAM.showView = showView;
})();
