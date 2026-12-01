/*
  Lector minimo de coordenadas EXIF GPS para fotografias JPEG (issue #83).
  Expone window.TortuTAM.exifGps.leer(archivo) -> Promise<{ lat, lng } | null>.

  Funciona sin red y sin librerias: lee solo los primeros 128 KB del archivo,
  localiza el segmento APP1 "Exif", recorre el IFD0 hasta el puntero al IFD GPS
  (0x8825) y convierte GPSLatitude/GPSLongitude (grados, minutos y segundos
  racionales) con sus referencias N/S y E/W a grados decimales. Cualquier
  archivo que no sea JPEG, no traiga EXIF o este corrupto devuelve null sin
  lanzar. Se descartan coordenadas fuera de rango y (0, 0).

  RIESGO A TENER PRESENTE: la ubicacion que se obtiene es la del lugar donde
  se tomo la fotografia, no necesariamente la del animal o del nido. Ademas,
  muchos navegadores moviles y apps de mensajeria (WhatsApp, Telegram, etc.)
  eliminan los metadatos al compartir o recomprimir la imagen, y las fotos
  tomadas desde el selector de camara del navegador suelen venir sin ubicacion.
  Por eso el resultado solo se usa como PROPUESTA editable que la persona debe
  verificar, nunca como dato definitivo.
*/
(function(){
  var BYTES_LECTURA = 128 * 1024;

  function leerBytes(archivo){
    return new Promise(function(resolve, reject){
      try{
        var lector = new FileReader();
        lector.onload = function(){ resolve(lector.result); };
        lector.onerror = function(){ reject(lector.error); };
        lector.readAsArrayBuffer(archivo.slice(0, BYTES_LECTURA));
      }catch(err){
        reject(err);
      }
    });
  }

  function leerAscii(vista, inicio, largo){
    var texto = '';
    for(var i = 0; i < largo; i++){ texto += String.fromCharCode(vista.getUint8(inicio + i)); }
    return texto;
  }

  // Busca el segmento APP1 con cabecera "Exif" y devuelve el desplazamiento
  // del inicio del encabezado TIFF, o -1.
  function buscarTiff(vista){
    if(vista.byteLength < 4 || vista.getUint16(0) !== 0xFFD8){ return -1; }
    var pos = 2;
    while(pos + 4 <= vista.byteLength){
      if(vista.getUint8(pos) !== 0xFF){ return -1; }
      var marcador = vista.getUint8(pos + 1);
      if(marcador === 0xFF){ pos += 1; continue; }
      if(marcador === 0xD8 || (marcador >= 0xD0 && marcador <= 0xD7) || marcador === 0x01){ pos += 2; continue; }
      if(marcador === 0xDA || marcador === 0xD9){ return -1; }
      var largo = vista.getUint16(pos + 2);
      if(largo < 2){ return -1; }
      if(marcador === 0xE1 && pos + 10 <= vista.byteLength && leerAscii(vista, pos + 4, 4) === 'Exif'){
        return pos + 10;
      }
      pos += 2 + largo;
    }
    return -1;
  }

  function leerRacional(vista, pos, little){
    var num = vista.getUint32(pos, little);
    var den = vista.getUint32(pos + 4, little);
    return den === 0 ? NaN : num / den;
  }

  // Convierte un valor GPS de 3 racionales (g, m, s) a grados decimales.
  function leerGrados(vista, tiff, entrada, little){
    var tipo = vista.getUint16(entrada + 2, little);
    var cuenta = vista.getUint32(entrada + 4, little);
    if(tipo !== 5 || cuenta < 3){ return NaN; }
    var inicio = tiff + vista.getUint32(entrada + 8, little);
    var g = leerRacional(vista, inicio, little);
    var m = leerRacional(vista, inicio + 8, little);
    var s = leerRacional(vista, inicio + 16, little);
    return g + m / 60 + s / 3600;
  }

  function leerReferencia(vista, entrada){
    return String.fromCharCode(vista.getUint8(entrada + 8)).toUpperCase();
  }

  function extraer(buffer){
    var vista = new DataView(buffer);
    var tiff = buscarTiff(vista);
    if(tiff < 0){ return null; }

    var orden = vista.getUint16(tiff);
    var little;
    if(orden === 0x4949){ little = true; }
    else if(orden === 0x4D4D){ little = false; }
    else { return null; }
    if(vista.getUint16(tiff + 2, little) !== 42){ return null; }

    var ifd0 = tiff + vista.getUint32(tiff + 4, little);
    var cuenta0 = vista.getUint16(ifd0, little);
    var ifdGps = -1;
    for(var i = 0; i < cuenta0; i++){
      var entrada0 = ifd0 + 2 + i * 12;
      if(vista.getUint16(entrada0, little) === 0x8825){
        ifdGps = tiff + vista.getUint32(entrada0 + 8, little);
        break;
      }
    }
    if(ifdGps < 0){ return null; }

    var cuentaGps = vista.getUint16(ifdGps, little);
    var latRef = null, lngRef = null, lat = NaN, lng = NaN;
    for(var j = 0; j < cuentaGps; j++){
      var entrada = ifdGps + 2 + j * 12;
      var etiqueta = vista.getUint16(entrada, little);
      if(etiqueta === 1){ latRef = leerReferencia(vista, entrada); }
      else if(etiqueta === 2){ lat = leerGrados(vista, tiff, entrada, little); }
      else if(etiqueta === 3){ lngRef = leerReferencia(vista, entrada); }
      else if(etiqueta === 4){ lng = leerGrados(vista, tiff, entrada, little); }
    }
    if(!isFinite(lat) || !isFinite(lng)){ return null; }
    if(latRef === 'S'){ lat = -lat; }
    if(lngRef === 'W'){ lng = -lng; }

    if(lat < -90 || lat > 90 || lng < -180 || lng > 180){ return null; }
    if(lat === 0 && lng === 0){ return null; }
    return { lat: lat, lng: lng };
  }

  function leer(archivo){
    if(!archivo || typeof archivo.slice !== 'function' || typeof FileReader === 'undefined'){
      return Promise.resolve(null);
    }
    return leerBytes(archivo).then(function(buffer){
      try{ return extraer(buffer); }catch(err){ return null; }
    }).catch(function(){ return null; });
  }

  window.TortuTAM = window.TortuTAM || {};
  window.TortuTAM.exifGps = { leer: leer };
})();
