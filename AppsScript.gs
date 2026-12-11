var HOJA_REPORTE = 'Reporte diario';
var HOJA_RACKS = 'RACKS';
var HOJA_SECTORES = 'SECTORES';
var HOJA_CATALOGO = 'CATALOGO_RACKS';
var CLAVE_RESUMEN = 'SURAGUA_RESUMEN_SECTOR';
var FOLDER_ID = '1M4ml8p2DkkLl8gMp9eIVw8CAzGMHFqmb';
var ENCABEZADOS_REPORTE = ['Fecha', 'Operador', 'Venta total', 'Pesada del día', 'Ubicación', 'Cantidad', 'Foto remito', 'Foto pesada', 'ID reporte'];

function respuesta(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function prepararSistema() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sectores = ss.getSheetByName(HOJA_SECTORES) || ss.insertSheet(HOJA_SECTORES);
  var catalogo = ss.getSheetByName(HOJA_CATALOGO) || ss.insertSheet(HOJA_CATALOGO);
  if (sectores.getLastRow() === 0) {
    sectores.appendRow(['Sector']);
    sectores.setFrozenRows(1);
  }
  if (catalogo.getLastRow() === 0) {
    catalogo.appendRow(['Número de rack', 'Sector', 'Ubicación', 'Capacidad']);
    catalogo.setFrozenRows(1);
    catalogo.getRange('A:A').setNumberFormat('@');
  }
  var racks = obtenerHojaRacks();
  var encabezados = racks.getRange(1, 10, 1, 2).getValues()[0];
  if ((encabezados[0] && encabezados[0] !== 'ID reporte') ||
      (encabezados[1] && encabezados[1] !== 'Capacidad')) {
    throw new Error('Las columnas J o K de RACKS ya tienen otros encabezados');
  }
  if (racks.getLastRow() > 1 && (!encabezados[0] || !encabezados[1])) {
    var existentes = racks.getRange(2, 10, racks.getLastRow() - 1, 2).getValues();
    if (existentes.some(function(fila) { return (!encabezados[0] && fila[0] !== '') || (!encabezados[1] && fila[1] !== ''); })) {
      throw new Error('Las columnas J o K de RACKS contienen datos sin encabezado');
    }
  }
  racks.getRange(1, 10, 1, 2).setValues([['ID reporte', 'Capacidad']]);
  actualizarResumenes();
}

function obtenerHojaRacks() {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_RACKS);
  if (!hoja) throw new Error('No se encontró la hoja ' + HOJA_RACKS);
  return hoja;
}

function hojaObligatoria(nombre) {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!hoja) throw new Error('Falta la hoja ' + nombre + '. Ejecutá prepararSistema.');
  return hoja;
}

function normalizar(valor) {
  return String(valor == null ? '' : valor).trim().toUpperCase();
}

function leerCatalogo() {
  var sectores = hojaObligatoria(HOJA_SECTORES).getDataRange().getDisplayValues().slice(1)
    .map(function(fila) { return fila[0].trim(); }).filter(function(valor) { return valor !== ''; });
  var clavesSector = {};
  sectores.forEach(function(sector) {
    var clave = normalizar(sector);
    if (clavesSector[clave]) throw new Error('Hay sectores duplicados: ' + sector);
    clavesSector[clave] = sector;
  });
  var clavesRack = {};
  var racks = hojaObligatoria(HOJA_CATALOGO).getDataRange().getDisplayValues().slice(1)
    .filter(function(fila) { return fila.some(function(valor) { return valor.trim() !== ''; }); })
    .map(function(fila) {
      var numero = fila[0].trim();
      var sector = clavesSector[normalizar(fila[1])];
      var lugar = fila[2].trim();
      var capacidad = Number(fila[3]);
      if (!numero || !sector || !lugar || !Number.isSafeInteger(capacidad) || capacidad < 1) {
        throw new Error('Rack inválido en el catálogo: ' + (numero || '(sin número)'));
      }
      if (clavesRack[normalizar(numero)]) throw new Error('Número de rack duplicado: ' + numero);
      clavesRack[normalizar(numero)] = true;
      return { numero: numero, sector: sector, lugar: lugar, capacidad: capacidad };
    });
  return { sectores: sectores, racks: racks };
}

function doGet(e) {
  try {
    if (!e || !e.parameter || e.parameter.accion !== 'catalogo') throw new Error('Acción no reconocida');
    var catalogo = leerCatalogo();
    return respuesta({ ok: true, version: 2, sectores: catalogo.sectores, racks: catalogo.racks });
  } catch (error) {
    Logger.log('ERROR doGet: ' + error.toString());
    return respuesta({ ok: false, error: error.message });
  }
}

function guardarImagen(dataUrl, nombreBase) {
  if (!dataUrl || typeof dataUrl !== 'string' || dataUrl.indexOf(',') === -1) {
    throw new Error('Falta imagen: ' + nombreBase);
  }
  var partes = dataUrl.split(',');
  var contentType = 'image/jpeg';
  if (partes[0].indexOf('image/') !== -1) contentType = partes[0].split(':')[1].split(';')[0];
  if (!partes[1]) throw new Error('Base64 vacío: ' + nombreBase);
  var bytes = Utilities.base64Decode(partes[1]);
  var blob = Utilities.newBlob(bytes, contentType, nombreBase + '_' + new Date().getTime() + '.jpg');
  var file = DriveApp.getFolderById(FOLDER_ID).createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return file.getUrl();
}

function existeId(hoja, columna, id) {
  if (!id || hoja.getLastRow() < 2) return false;
  return hoja.getRange(2, columna, hoja.getLastRow() - 1, 1).getValues()
    .some(function(fila) { return String(fila[0]) === String(id); });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var data = JSON.parse(e.postData.contents);
    lock.waitLock(30000);
    if (data.tipo === 'reporte_bidones') {
      guardarReporteBidones(data);
    } else if (data.tipo === 'crear_sector') {
      guardarSector(data);
      actualizarResumenes();
    } else {
      guardarReposicion(data);
      if (data.tipo === 'reposicion_rack') actualizarResumenes();
    }
    return respuesta({ ok: true });
  } catch (error) {
    Logger.log('ERROR doPost: ' + error.toString());
    return respuesta({ ok: false, error: error.message });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function guardarSector(data) {
  var nombre = String(data.sector || '').trim();
  if (!nombre || /^[=+\-@]/.test(nombre) || !data.idReporte) throw new Error('Datos del sector inválidos');
  var catalogo = leerCatalogo();
  if (catalogo.sectores.some(function(sector) { return normalizar(sector) === normalizar(nombre); })) return;
  hojaObligatoria(HOJA_SECTORES).appendRow([nombre]);
}

function sectorDeResumen(hoja) {
  var metadata = hoja.getDeveloperMetadata().find(function(item) { return item.getKey() === CLAVE_RESUMEN; });
  return metadata ? metadata.getValue() : null;
}

function crearHojaResumen(ss, sector) {
  var base = ('Sector - ' + sector).replace(/[\[\]:*?\/\\]/g, '-').slice(0, 90);
  var nombre = base;
  var indice = 2;
  var nombres = ss.getSheets().map(function(hoja) { return normalizar(hoja.getName()); });
  while (nombres.indexOf(normalizar(nombre)) !== -1) nombre = base + ' (' + indice++ + ')';
  var hoja = ss.insertSheet(nombre);
  hoja.addDeveloperMetadata(CLAVE_RESUMEN, sector);
  var hoy = new Date();
  var desde = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  hoja.getRange(1, 1, 7, 2).setValues([
    ['SECTOR', sector],
    ['TOTAL DE RACKS ACTUALES', 0],
    ['FECHA DESDE', desde],
    ['FECHA HASTA', hoy],
    ['BIDONES LLENOS ENTREGADOS', 0],
    ['BIDONES VACÍOS RETIRADOS', 0],
    ['ESTADO', '']
  ]);
  hoja.getRange(3, 2, 2, 1).setNumberFormat('dd/MM/yyyy');
  return hoja;
}

function limpiarDetalleResumen(hoja) {
  if (hoja.getLastRow() >= 10) hoja.getRange(10, 1, hoja.getLastRow() - 9, 11).clearContent();
}

function escribirResumen(hoja, sector, resumen) {
  hoja.getRange(1, 1, 1, 6).setValues([[
    'SECTOR', sector, 'BIDONES ENTREGADOS', resumen.fechasValidas ? resumen.entregados : '',
    'BIDONES RETIRADOS', resumen.fechasValidas ? resumen.retirados : ''
  ]]).setFontWeight('bold').setBackground('#e8f7ff');
  hoja.getRange(2, 1, 1, 2).setValues([['TOTAL DE RACKS ACTUALES', resumen.racks]]);
  hoja.getRange(5, 1, 2, 2).clearContent();
  hoja.getRange(7, 2).setValue(resumen.fechasValidas ? 'Actualizado' : 'Revisá las fechas desde y hasta');
  hoja.getRange(3, 1, 2, 2).setBackground('#c9ebfa');
  hoja.getRange(3, 2, 2, 1).setNumberFormat('dd/MM/yyyy');
  hoja.getRange(9, 1, 1, 11).setValues([[
    'Fecha y hora', 'Rack', 'Sector de la visita', 'Ubicación del rack', 'Capacidad total',
    'Llenos entregados', 'Vacíos retirados', 'Operador', 'Observaciones', 'Foto', 'ID reporte'
  ]]).setFontWeight('bold').setBackground('#e8f7ff');
  limpiarDetalleResumen(hoja);
  if (resumen.detalle.length) {
    var ultimaFila = 9 + resumen.detalle.length;
    if (ultimaFila > hoja.getMaxRows()) hoja.insertRowsAfter(hoja.getMaxRows(), ultimaFila - hoja.getMaxRows());
    hoja.getRange(10, 2, resumen.detalle.length, 1).setNumberFormat('@');
    hoja.getRange(10, 1, resumen.detalle.length, 11).setValues(resumen.detalle.map(function(fila) {
      return fila.map(function(valor) {
        return typeof valor === 'string' && valor.charAt(0) === '=' ? "'" + valor : valor;
      });
    }));
    hoja.getRange(10, 1, resumen.detalle.length, 1).setNumberFormat('dd/MM/yyyy HH:mm').setBackground('#c9ebfa');
  }
  hoja.setColumnWidth(1, 220);
  hoja.setColumnWidth(2, 160);
  hoja.setColumnWidth(3, 190);
  hoja.setColumnWidth(4, 240);
  hoja.setColumnWidth(5, 180);
  hoja.setColumnWidth(6, 160);
  hoja.setColumnWidth(7, 160);
  hoja.setColumnWidth(8, 150);
  hoja.setColumnWidth(9, 300);
  hoja.setColumnWidth(10, 220);
  hoja.setColumnWidth(11, 280);
  hoja.setFrozenRows(9);
}

function fechaResumen(valor, zonaHoraria) {
  if (Object.prototype.toString.call(valor) !== '[object Date]' || isNaN(valor.getTime())) return '';
  return Utilities.formatDate(valor, zonaHoraria, 'yyyy-MM-dd');
}

function calcularResumen(catalogo, filas, sector, desde, hasta, zonaHoraria) {
  var fechaDesde = fechaResumen(desde, zonaHoraria);
  var fechaHasta = fechaResumen(hasta, zonaHoraria);
  var racks = catalogo.racks.filter(function(rack) { return normalizar(rack.sector) === normalizar(sector); });
  var ids = {};
  racks.forEach(function(rack) { ids[normalizar(rack.numero)] = true; });
  var resultado = { racks: racks.length, entregados: 0, retirados: 0, detalle: [], fechasValidas: Boolean(fechaDesde && fechaHasta && fechaDesde <= fechaHasta) };
  if (!resultado.fechasValidas) return resultado;
  filas.slice(1).forEach(function(fila) {
    if (!fila[9] || !(Number(fila[10]) > 0) || !ids[normalizar(fila[1])]) return;
    var fecha = fechaResumen(fila[0], zonaHoraria);
    var entregados = Number(fila[2]);
    var retirados = Number(fila[3]);
    if (!fecha || fila[2] === '' || fila[3] === '' ||
        !Number.isSafeInteger(entregados) || entregados < 0 ||
        !Number.isSafeInteger(retirados) || retirados < 0) {
      throw new Error('Fecha o cantidades inválidas en el reporte ' + fila[9]);
    }
    if (fecha < fechaDesde || fecha > fechaHasta) return;
    resultado.entregados += entregados;
    resultado.retirados += retirados;
    resultado.detalle.push([
      fila[0], String(fila[1]), fila[4], fila[5], Number(fila[10]), entregados, retirados,
      fila[6], fila[7], fila[8], fila[9]
    ]);
  });
  resultado.detalle.sort(function(a, b) { return b[0].getTime() - a[0].getTime(); });
  return resultado;
}

function actualizarResumenes() {
  try {
    actualizarResumenesInternos();
  } catch (error) {
    SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(function(hoja) {
      if (sectorDeResumen(hoja)) {
        hoja.getRange(1, 4).clearContent();
        hoja.getRange(1, 6).clearContent();
        hoja.getRange(5, 1, 2, 2).clearContent();
        limpiarDetalleResumen(hoja);
        hoja.getRange(7, 2).setValue('Error al actualizar: ' + error.message);
      }
    });
    throw error;
  }
}

function actualizarResumenesInternos() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var catalogo = leerCatalogo();
  var filas = obtenerHojaRacks().getDataRange().getValues();
  var zonaHoraria = ss.getSpreadsheetTimeZone();
  var hojas = ss.getSheets();
  var resumenes = {};
  hojas.forEach(function(hoja) {
    var nombre = sectorDeResumen(hoja);
    if (nombre) resumenes[normalizar(nombre)] = hoja;
  });
  catalogo.sectores.forEach(function(sector) {
    var hoja = resumenes[normalizar(sector)];
    if (!hoja) {
      hoja = crearHojaResumen(ss, sector);
      hojas.push(hoja);
    }
    var fechas = hoja.getRange(3, 2, 2, 1).getValues();
    var resumen = calcularResumen(catalogo, filas, sector, fechas[0][0], fechas[1][0], zonaHoraria);
    escribirResumen(hoja, sector, resumen);
  });
  hojas.forEach(function(hoja) {
    var sector = sectorDeResumen(hoja);
    if (sector && !catalogo.sectores.some(function(item) { return normalizar(item) === normalizar(sector); })) {
      hoja.getRange(2, 2).setValue('');
      hoja.getRange(1, 4).clearContent();
      hoja.getRange(1, 6).clearContent();
      hoja.getRange(5, 1, 2, 2).clearContent();
      limpiarDetalleResumen(hoja);
      hoja.getRange(7, 2).setValue('Sector eliminado o renombrado');
    }
  });
}

function onEdit(e) {
  if (!e || !e.range) return;
  var hoja = e.range.getSheet();
  if ([HOJA_SECTORES, HOJA_CATALOGO, HOJA_RACKS].indexOf(hoja.getName()) === -1 && !sectorDeResumen(hoja)) return;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    actualizarResumenes();
  } catch (error) {
    Logger.log('ERROR al actualizar resúmenes: ' + error.toString());
    SpreadsheetApp.getActiveSpreadsheet().toast('No se pudieron actualizar los resúmenes: ' + error.message);
    throw error;
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function guardarReposicion(data) {
  var sheet = obtenerHojaRacks();
  if (existeId(sheet, 10, data.idReporte)) return;

  if (data.tipo === 'reposicion_rack') {
    if (!data.idReporte) throw new Error('Falta el identificador de la reposición');
    var llenos = Number(data.llenos);
    var vacios = Number(data.vacios);
    var fecha = new Date(data.fechaVisita);
    if (data.llenos === '' || data.vacios === '' || !Number.isSafeInteger(llenos) || llenos < 0 ||
        !Number.isSafeInteger(vacios) || vacios < 0 || isNaN(fecha.getTime()) || !data.operador || !data.imagen) {
      throw new Error('Datos de la reposición inválidos');
    }
    var catalogo = leerCatalogo();
    var numero = String(data.rack || '').trim();
    var rack = catalogo.racks.find(function(item) { return normalizar(item.numero) === normalizar(numero); });
    var registrarRack = false;
    if (!rack) {
      if (!data.nuevoRack) throw new Error('El rack no existe en el catálogo');
      var sector = catalogo.sectores.find(function(item) { return normalizar(item) === normalizar(data.sector); });
      var capacidad = Number(data.capacidad);
      if (!numero || !sector || !String(data.lugar || '').trim() || !Number.isSafeInteger(capacidad) || capacidad < 1) {
        throw new Error('Datos del rack nuevo inválidos');
      }
      rack = { numero: numero, sector: sector, lugar: String(data.lugar).trim(), capacidad: capacidad };
      registrarRack = true;
    } else if (normalizar(rack.sector) !== normalizar(data.sector) ||
               rack.lugar !== String(data.lugar || '').trim() || rack.capacidad !== Number(data.capacidad)) {
      throw new Error('El rack cambió en la planilla. Avisá al administrador para revisar el reporte pendiente');
    }
    var foto = guardarImagen(data.imagen, 'Suragua_' + rack.numero);
    if (registrarRack) {
      var hojaCatalogo = hojaObligatoria(HOJA_CATALOGO);
      hojaCatalogo.getRange(hojaCatalogo.getLastRow() + 1, 1).setNumberFormat('@');
      hojaCatalogo.appendRow([rack.numero, rack.sector, rack.lugar, rack.capacidad]);
    }
    sheet.getRange(sheet.getLastRow() + 1, 2).setNumberFormat('@');
    sheet.appendRow([fecha, rack.numero, llenos, vacios, rack.sector, rack.lugar,
      data.operador, data.observaciones || '', foto, data.idReporte, rack.capacidad]);
    return;
  }

  // Compatibilidad con reportes que ya estaban pendientes en versiones anteriores.
  var fotoAnterior = guardarImagen(data.imagen, 'Suragua_' + String(data.rack || 'rack'));
  sheet.appendRow([new Date(), data.rack, data.llenos, data.vacios, data.sector, data.lugar,
    data.observaciones || '', data.operador || '', fotoAnterior, data.idReporte || '', '']);
}

function guardarReporteBidones(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName(HOJA_REPORTE) || ss.insertSheet(HOJA_REPORTE);
  var columnas = ENCABEZADOS_REPORTE.length;
  if (hoja.getRange(1, columnas).getValue() === '') {
    hoja.getRange(1, 1, 1, columnas).setValues([ENCABEZADOS_REPORTE]).setFontWeight('bold');
    hoja.setFrozenRows(1);
  }
  if (existeId(hoja, 9, data.idReporte)) return;
  var ubicaciones = Array.isArray(data.ubicaciones) ? data.ubicaciones : [];
  if (!ubicaciones.length) throw new Error('Reporte sin ubicaciones');
  var urlRemito = guardarImagen(data.fotoRemito, 'Remito');
  var urlPesada = guardarImagen(data.fotoPesada, 'Pesada');
  var idReporte = data.idReporte || 'R-' + new Date().getTime();
  var totalDejado = 0;
  var filas = [[new Date(), data.operador || '', Number(data.ventaTotal) || 0,
    Number(data.pesadaDia) || 0, '', '', urlRemito, urlPesada, idReporte]];
  ubicaciones.forEach(function(u) {
    var cantidad = Number(u.cantidad) || 0;
    totalDejado += cantidad;
    filas.push(['', '', '', '', String(u.ubicacion || '').trim(), cantidad, '', '', idReporte]);
  });
  filas.push(['', '', '', '', 'TOTAL', totalDejado, '', '', idReporte]);
  var inicio = hoja.getLastRow() + 1;
  hoja.getRange(inicio, 1, filas.length, columnas).setValues(filas);
  hoja.getRange(inicio, 1, 1, columnas).setFontWeight('bold').setBackground('#e8f7ff');
  hoja.getRange(inicio + filas.length - 1, 1, 1, columnas).setFontWeight('bold').setBackground('#d9f2e3');
}

function autorizarPermisos() {
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_RACKS);
  DriveApp.getFolderById(FOLDER_ID);
  Logger.log('Permisos concedidos correctamente');
}

function limpiarDuplicadosEnHoja() {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    var hoja = obtenerHojaRacks();
    var filas = hoja.getDataRange().getValues();
    var ids = {};
    for (var i = filas.length - 1; i >= 1; i--) {
      var id = String(filas[i][9] || '');
      if (!id) continue;
      if (ids[id]) hoja.deleteRow(i + 1);
      else ids[id] = true;
    }
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
