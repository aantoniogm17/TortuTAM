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

  function showView(name){
    if(views.indexOf(name) === -1){ name = vistaInicial; }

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

  var initial = (window.location.hash || '').replace('#', '');
  showView(views.indexOf(initial) !== -1 ? initial : vistaInicial);

  window.TortuTAM = window.TortuTAM || {};
  window.TortuTAM.showView = showView;
})();
