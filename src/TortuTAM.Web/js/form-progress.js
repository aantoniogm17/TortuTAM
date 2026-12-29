/*
  Avance por secciones para formularios largos (issue #78, primero en
  Anidación). Convierte cada .form-section en un paso numerado con etiqueta
  de estado y arma un índice de avance:
  - Escritorio (>= 981px): índice fijo a la derecha del formulario.
  - Tablet y teléfono: franja fija arriba con "Paso X de N", barra de
    segmentos y botón "Secciones" que despliega el mismo índice.

  No colapsa nada: todas las secciones siguen visibles, así la validación
  que enfoca el primer campo con error funciona igual que antes.

  Estados de una sección:
  - "Revisar"     contiene un .field.has-error (gana sobre los demás).
  - "Obligatoria" es obligatoria y le faltan datos.
  - "Completa"    tiene todos sus datos (obligatoria u opcional).
  - "Con datos"   es opcional, tiene algo capturado pero no todo.
  - "Opcional"    es opcional y no se ha tocado.
  "Con datos" se marca por interacción real del usuario (no por valores por
  defecto) y se reinicia con reiniciar().

  Uso:
    TortuTAM.formProgress.crear({
      form: elementoForm,
      nav: elementoNav,
      secciones: [
        { el: seccion, obligatoria: true | false | function, completa: function (opcional) }
      ]
    })
  Sin completa(): una sección obligatoria está completa cuando todos sus
  campos [required] tienen valor; una opcional, cuando todos sus campos
  capturables (texto, número, fecha, hora, select, textarea) tienen valor.
*/
(function(){
  var ESTADOS = {
    error:      { texto: 'Revisar',     icono: '!' },
    pendiente:  { texto: 'Obligatoria', icono: '' },
    completa:   { texto: 'Completa',    icono: '✓' },
    datos:      { texto: 'Con datos',   icono: '◐' },
    opcional:   { texto: 'Opcional',    icono: '' }
  };

  var mqEscritorio = window.matchMedia('(min-width: 981px)');
  var mqSinMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)');

  function valorPresente(el){
    if(el.type === 'checkbox' || el.type === 'radio'){ return el.checked; }
    return String(el.value || '').trim() !== '';
  }

  var SELECTOR_CAPTURABLES = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="button"]):not([type="submit"]), select, textarea';

  function camposCapturables(seccion){
    return Array.prototype.filter.call(seccion.querySelectorAll(SELECTOR_CAPTURABLES), function(el){
      return !el.disabled && !el.closest('[hidden]');
    });
  }

  function resolver(valor){
    return typeof valor === 'function' ? !!valor() : !!valor;
  }

  /* Altura de la barra superior en teléfono, para que la franja de avance
     quede justo debajo y el scroll a una sección no la deje tapada. */
  function sincronizarAlturaBarra(){
    var barra = document.querySelector('.sidebar');
    if(!barra || !window.ResizeObserver) return;
    var ro = new ResizeObserver(function(){
      var fija = getComputedStyle(barra).position === 'sticky' && barra.offsetWidth >= window.innerWidth - 1;
      document.documentElement.style.setProperty('--topbar-h', (fija ? barra.offsetHeight : 0) + 'px');
    });
    ro.observe(barra);
  }
  sincronizarAlturaBarra();

  function crear(opciones){
    var form = opciones.form;
    var nav = opciones.nav;
    if(!form || !nav) return null;

    var pasos = opciones.secciones.map(function(cfg, i){
      var el = cfg.el;
      var h3 = el.querySelector('h3');
      var titulo = h3 ? h3.textContent.replace('*', '').trim() : 'Sección ' + (i + 1);
      if(!el.id){ el.id = (form.id || 'form') + '-paso-' + (i + 1); }
      el.classList.add('form-paso');

      var numero = document.createElement('span');
      numero.className = 'paso-num';
      numero.setAttribute('aria-hidden', 'true');
      var estado = document.createElement('span');
      estado.className = 'paso-estado';
      if(h3){
        var tituloSpan = document.createElement('span');
        tituloSpan.className = 'paso-titulo';
        while(h3.firstChild){ tituloSpan.appendChild(h3.firstChild); }
        h3.appendChild(numero);
        h3.appendChild(tituloSpan);
        h3.appendChild(estado);
      }
      return { cfg: cfg, el: el, titulo: titulo, numero: numero, estado: estado, tocada: false, item: null, segmento: null };
    });

    /* ---------- Índice ---------- */
    nav.classList.add('form-progress');
    nav.innerHTML =
      '<div class="fp-resumen">' +
        '<div class="fp-textos">' +
          '<span class="fp-actual" aria-live="polite"></span>' +
          '<span class="fp-oblig"></span>' +
        '</div>' +
        '<button type="button" class="fp-toggle" aria-expanded="false">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>' +
          '<span>Secciones</span>' +
        '</button>' +
      '</div>' +
      '<div class="fp-barra" aria-hidden="true"></div>' +
      '<ol class="fp-lista"></ol>';

    var actualEl = nav.querySelector('.fp-actual');
    var obligEl = nav.querySelector('.fp-oblig');
    var toggle = nav.querySelector('.fp-toggle');
    var barra = nav.querySelector('.fp-barra');
    var lista = nav.querySelector('.fp-lista');
    lista.id = nav.id ? nav.id + '-lista' : '';
    if(lista.id){ toggle.setAttribute('aria-controls', lista.id); }

    pasos.forEach(function(p){
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fp-item';
      btn.innerHTML = '<span class="fp-num"></span><span class="fp-txt"></span><span class="fp-icono" aria-hidden="true"></span><span class="fp-sr"></span>';
      btn.querySelector('.fp-txt').textContent = p.titulo;
      btn.addEventListener('click', function(){ irA(p); });
      li.appendChild(btn);
      lista.appendChild(li);
      p.item = btn;
      p.li = li;
      var seg = document.createElement('span');
      barra.appendChild(seg);
      p.segmento = seg;
    });

    function abrirLista(abrir){
      nav.classList.toggle('is-open', abrir);
      toggle.setAttribute('aria-expanded', abrir ? 'true' : 'false');
    }
    toggle.addEventListener('click', function(){ abrirLista(!nav.classList.contains('is-open')); });
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape' && nav.classList.contains('is-open')){ abrirLista(false); toggle.focus(); }
    });
    document.addEventListener('click', function(e){
      if(nav.classList.contains('is-open') && !nav.contains(e.target)){ abrirLista(false); }
    });

    function irA(p){
      abrirLista(false);
      p.el.scrollIntoView({ behavior: mqSinMovimiento.matches ? 'auto' : 'smooth', block: 'start' });
      var h3 = p.el.querySelector('h3');
      if(h3){
        h3.setAttribute('tabindex', '-1');
        h3.focus({ preventScroll: true });
      }
    }

    /* ---------- Estado ---------- */
    function visibles(){
      return pasos.filter(function(p){ return !p.el.hidden; });
    }

    function calcularEstado(p){
      if(p.el.querySelector('.field.has-error')){ return 'error'; }
      var obligatoria = resolver(p.cfg.obligatoria);
      var completa;
      if(typeof p.cfg.completa === 'function'){
        completa = !!p.cfg.completa();
      }else if(obligatoria){
        completa = Array.prototype.every.call(p.el.querySelectorAll('[required]'), valorPresente);
      }else{
        var campos = camposCapturables(p.el);
        completa = campos.length > 0 && campos.every(valorPresente);
      }
      if(obligatoria){ return completa ? 'completa' : 'pendiente'; }
      /* Opcional: "Completa" solo si el usuario la trabajó, para que una
         sección llena únicamente con valores por defecto no se marque. */
      if(p.tocada){ return completa ? 'completa' : 'datos'; }
      return 'opcional';
    }

    var indiceActual = 0;

    function actualizar(){
      var lista = visibles();
      var total = lista.length;
      var oblig = 0, obligListas = 0;

      pasos.forEach(function(p){ if(p.li){ p.li.hidden = p.el.hidden; } p.segmento.hidden = p.el.hidden; });

      lista.forEach(function(p, i){
        var est = calcularEstado(p);
        if(resolver(p.cfg.obligatoria)){
          oblig++;
          if(est === 'completa'){ obligListas++; }
        }
        p.numero.textContent = String(i + 1);
        p.el.setAttribute('data-estado', est);
        p.estado.className = 'paso-estado is-' + est;
        p.estado.textContent = (ESTADOS[est].icono ? ESTADOS[est].icono + ' ' : '') + ESTADOS[est].texto;

        p.item.setAttribute('data-estado', est);
        p.item.querySelector('.fp-num').textContent = String(i + 1);
        p.item.querySelector('.fp-icono').textContent = ESTADOS[est].icono;
        p.item.querySelector('.fp-sr').textContent = ', ' + ESTADOS[est].texto;
        p.segmento.className = 'is-' + est;
      });

      obligEl.textContent = 'Obligatorias ' + obligListas + '/' + oblig;
      marcarActual(Math.min(indiceActual, total - 1));
    }

    function marcarActual(i){
      var lista = visibles();
      if(!lista.length) return;
      indiceActual = Math.max(0, i);
      lista.forEach(function(p, j){
        var es = j === indiceActual;
        p.item.classList.toggle('is-actual', es);
        if(es){ p.item.setAttribute('aria-current', 'step'); }
        else{ p.item.removeAttribute('aria-current'); }
        p.segmento.classList.toggle('is-actual', es);
      });
      actualEl.textContent = 'Paso ' + (indiceActual + 1) + ' de ' + lista.length + ' · ' + lista[indiceActual].titulo;
    }

    /* ---------- Scroll-spy ---------- */
    var pendienteScroll = false;
    function detectarActual(){
      pendienteScroll = false;
      if(!form.isConnected || !nav.offsetParent) return;
      var lista = visibles();
      var linea = mqEscritorio.matches ? 140 : (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 0) + nav.offsetHeight + 40;
      var nuevo = 0;
      lista.forEach(function(p, i){
        if(p.el.getBoundingClientRect().top <= linea){ nuevo = i; }
      });
      /* Al llegar al final de la página se marca la última sección aunque
         su encabezado no alcance la línea. */
      if(window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4){ nuevo = lista.length - 1; }
      if(nuevo !== indiceActual){ marcarActual(nuevo); }
    }
    window.addEventListener('scroll', function(){
      if(!pendienteScroll){ pendienteScroll = true; window.requestAnimationFrame(detectarActual); }
    }, { passive: true });
    window.addEventListener('resize', function(){ window.requestAnimationFrame(detectarActual); });

    /* ---------- Cambios en el formulario ---------- */
    var pendienteActualizar = false;
    function programarActualizar(){
      if(pendienteActualizar) return;
      pendienteActualizar = true;
      window.requestAnimationFrame(function(){ pendienteActualizar = false; actualizar(); });
    }

    function marcarTocada(e){
      /* Eventos generados por código (p. ej. "Usar mi ubicación" llena
         latitud/longitud y dispara input) no marcan la sección como
         trabajada, pero sí recalculan el estado. */
      if(!e.isTrusted){ programarActualizar(); return; }
      var objetivo = e.target;
      if(e.type === 'click' && !objetivo.closest('button, .pos-card')) return;
      var paso = pasos.filter(function(p){ return p.el.contains(objetivo); })[0];
      if(paso){ paso.tocada = true; }
      programarActualizar();
    }
    /* En captura: algunos eventos se disparan sin bubbles (new Event('input')). */
    form.addEventListener('input', marcarTocada, true);
    form.addEventListener('change', marcarTocada, true);
    form.addEventListener('click', marcarTocada, true);

    /* Errores marcados por la validación, previsualizaciones de fotos y
       secciones que se ocultan (p. ej. al editar) cambian el DOM sin
       disparar input; se observan para mantener el índice al día. */
    if(window.MutationObserver){
      new MutationObserver(programarActualizar).observe(form, {
        subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden']
      });
    }

    function reiniciar(){
      pasos.forEach(function(p){ p.tocada = false; });
      indiceActual = 0;
      programarActualizar();
    }

    actualizar();

    return { actualizar: programarActualizar, reiniciar: reiniciar };
  }

  window.TortuTAM = window.TortuTAM || {};
  window.TortuTAM.formProgress = { crear: crear };
})();
