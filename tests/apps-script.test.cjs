const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function crearServidor() {
  class Hoja {
    constructor(name, rows = []) { this.name = name; this.rows = rows; this.metadata = []; this.backgrounds = {}; this.maxRows = 1000; }
    getLastRow() { return this.rows.length; }
    getName() { return this.name; }
    getDeveloperMetadata() { return this.metadata; }
    addDeveloperMetadata(key, value) { this.metadata.push({ getKey: () => key, getValue: () => value }); }
    setColumnWidth() {}
    setFrozenRows() {}
    getMaxRows() { return this.maxRows; }
    insertRowsAfter(after, count) { this.maxRows += count; }
    appendRow(row) { this.rows.push([...row]); }
    getRange(row, column, height = 1, width = 1) {
      const rango = {
        setNumberFormat: () => rango,
        setFontWeight: () => rango,
        setBackground: color => {
          for (let r = row; r < row + height; r++) {
            for (let c = column; c < column + width; c++) this.backgrounds[`${r},${c}`] = color;
          }
          return rango;
        },
        clearContent: () => rango.setValues(Array.from({ length: height }, () => Array(width).fill(''))),
        setValue: value => rango.setValues([[value]]),
        setValues: values => {
          values.forEach((line, r) => line.forEach((value, c) => {
            while (this.rows.length < row + r) this.rows.push([]);
            this.rows[row + r - 1][column + c - 1] = value;
          }));
          return rango;
        },
        getValues: () => Array.from({ length: height }, (_, r) =>
          Array.from({ length: width }, (_, c) => (this.rows[row + r - 1] || [])[column + c - 1] ?? ''))
      };
      return rango;
    }
    getDataRange() {
      return {
        getValues: () => this.rows.map(row => [...row]),
        getDisplayValues: () => this.rows.map(row => row.map(value => String(value)))
      };
    }
  }
  const hojas = {
    RACKS: new Hoja('RACKS', [['Fecha', 'Rack', 'Llenos', 'Vacíos', 'Sector', 'Lugar', 'Operador', 'Observaciones', 'Foto', 'ID reporte', 'Capacidad']]),
    SECTORES: new Hoja('SECTORES', [['Sector'], ['Montaje'], ['Logística']]),
    CATALOGO_RACKS: new Hoja('CATALOGO_RACKS', [['Número de rack', 'Sector', 'Ubicación', 'Capacidad']])
  };
  const ss = {
    getSheetByName: name => hojas[name] || null,
    getSheets: () => Object.values(hojas),
    getSpreadsheetTimeZone: () => 'UTC',
    insertSheet: name => { const hoja = new Hoja(name); hojas[name] = hoja; return hoja; }
  };
  const lock = { waitLock() {}, hasLock: () => true, releaseLock() {} };
  const context = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => text }) },
    LockService: { getScriptLock: () => lock },
    Logger: { log() {} },
    Utilities: { base64Decode: () => [], newBlob: () => ({}), formatDate: date => date.toISOString().slice(0, 10) },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 'link' }, Permission: { VIEW: 'view' },
      getFolderById: () => ({ createFile: () => ({ setSharing() {}, getUrl: () => 'foto' }) })
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('AppsScript.gs', 'utf8'), context);
  const enviar = payload => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(payload) } }));
  const base = {
    tipo: 'reposicion_rack', version: 2, idReporte: 'visita-1', nuevoRack: true,
    rack: '007', sector: 'Montaje', lugar: 'Entrada', capacidad: 12,
    llenos: '4', vacios: '3', operador: 'GEREZ', observaciones: 'Bien',
    fechaVisita: '2026-12-10T12:30:00.000Z', imagen: 'data:image/jpeg;base64,YQ=='
  };
  return { hojas, context, enviar, base };
}

test('registra el rack una vez y conserva visitas iguales con distinto ID', () => {
  const { hojas, enviar, base } = crearServidor();
  assert.equal(enviar(base).ok, true);
  assert.equal(enviar(base).ok, true);
  assert.equal(enviar({ ...base, idReporte: 'visita-2', nuevoRack: false }).ok, true);
  assert.equal(hojas.CATALOGO_RACKS.rows.length, 2);
  assert.equal(hojas.RACKS.rows.length, 3);
  assert.equal(hojas.RACKS.rows[1][1], '007');
  assert.equal(hojas.RACKS.rows[1][6], 'GEREZ');
  assert.equal(hojas.RACKS.rows[1][7], 'Bien');
  assert.equal(hojas.RACKS.rows[1][10], 12);
  assert.equal(hojas.RACKS.rows[1][0].toISOString(), base.fechaVisita);
});

test('recupera un rack registrado en FRAME para una nueva visita', () => {
  const { hojas, context, enviar, base } = crearServidor();
  hojas.SECTORES.appendRow(['FRAME']);
  const visita = { ...base, rack: '2', sector: 'FRAME', lugar: 'Col F22', capacidad: 68 };
  assert.equal(enviar(visita).ok, true);
  const catalogo = JSON.parse(context.doGet({ parameter: { accion: 'catalogo' } }));
  const rack = catalogo.racks.find(item => item.numero === '2');
  assert.deepEqual(rack, { numero: '2', sector: 'FRAME', lugar: 'Col F22', capacidad: 68 });
  assert.equal(enviar({ ...visita, idReporte: 'visita-2', nuevoRack: false }).ok, true);
  assert.equal(hojas.CATALOGO_RACKS.rows.length, 2);
  assert.equal(hojas.RACKS.rows.length, 3);
});

test('mover un rack cambia su sector actual sin borrar visitas', () => {
  const { hojas, context, enviar, base } = crearServidor();
  assert.equal(enviar(base).ok, true);
  hojas.CATALOGO_RACKS.rows[1][1] = 'Logística';
  const obsoleto = enviar({ ...base, idReporte: 'visita-2', nuevoRack: false });
  assert.equal(obsoleto.ok, false);
  assert.match(obsoleto.error, /cambió/);
  assert.equal(enviar({ ...base, idReporte: 'visita-2', nuevoRack: false, sector: 'Logística' }).ok, true);
  const catalogo = JSON.parse(context.doGet({ parameter: { accion: 'catalogo' } }));
  assert.equal(catalogo.racks[0].sector, 'Logística');
  assert.equal(hojas.RACKS.rows[1][4], 'Montaje');
  assert.equal(hojas.RACKS.rows.length, 3);
});

test('rechaza datos inválidos y números de rack duplicados en el catálogo', () => {
  const { hojas, context, enviar, base } = crearServidor();
  assert.equal(enviar({ ...base, capacidad: 0 }).ok, false);
  assert.equal(hojas.CATALOGO_RACKS.rows.length, 1);
  assert.equal(enviar({ ...base, llenos: -1 }).ok, false);
  assert.equal(hojas.CATALOGO_RACKS.rows.length, 1);
  hojas.CATALOGO_RACKS.appendRow(['007', 'Montaje', 'Entrada', 12]);
  hojas.CATALOGO_RACKS.appendRow(['007', 'Logística', 'Puerta', 10]);
  assert.equal(JSON.parse(context.doGet({ parameter: { accion: 'catalogo' } })).ok, false);
});

test('crea sectores sin duplicarlos al reintentar o variar mayúsculas', () => {
  const { hojas, enviar, base } = crearServidor();
  const sector = { tipo: 'crear_sector', idReporte: 'sector-1', sector: ' Depósito ' };
  assert.equal(enviar(sector).ok, true);
  assert.equal(enviar(sector).ok, true);
  assert.equal(enviar({ ...sector, idReporte: 'sector-2', sector: 'DEPÓSITO' }).ok, true);
  assert.equal(hojas.SECTORES.rows.length, 4);
  assert.equal(hojas.SECTORES.rows[3][0], 'Depósito');
  assert.equal(enviar({ ...base, sector: 'depósito' }).ok, true);
  assert.equal(hojas.CATALOGO_RACKS.rows[1][1], 'Depósito');
});

test('resume entregas y retiros por fechas y sector actual del rack', () => {
  const { hojas, context, enviar, base } = crearServidor();
  assert.equal(enviar(base).ok, true);
  assert.equal(enviar({ ...base, idReporte: 'visita-2', fechaVisita: '2026-12-11T12:30:00Z' }).ok, true);
  assert.equal(enviar({ ...base, idReporte: 'visita-3', fechaVisita: '2026-11-30T12:30:00Z' }).ok, true);
  const montaje = hojas['Sector - Montaje'];
  montaje.getRange(3, 2).setValue(new Date('2026-12-10T00:00:00Z'));
  montaje.getRange(4, 2).setValue(new Date('2026-12-11T00:00:00Z'));
  context.actualizarResumenes();
  assert.equal(montaje.rows[1][1], 1);
  assert.equal(montaje.rows[0][3], 8);
  assert.equal(montaje.rows[0][5], 6);
  assert.equal(montaje.rows[9][0].toISOString(), '2026-12-11T12:30:00.000Z');
  assert.equal(montaje.rows[9][1], '007');
  assert.equal(montaje.rows[9][3], 'Entrada');
  assert.equal(montaje.rows[9][4], 12);
  assert.equal(montaje.rows[9][5], 4);
  assert.equal(montaje.rows[9][6], 3);
  assert.equal(montaje.rows[9][7], 'GEREZ');
  assert.equal(montaje.rows[9][8], 'Bien');
  assert.equal(montaje.rows[9][9], 'foto');
  assert.equal(montaje.backgrounds['10,1'], '#c9ebfa');
  assert.equal(montaje.backgrounds['3,2'], '#c9ebfa');
  assert.equal(montaje.rows[2][1].toISOString(), '2026-12-10T00:00:00.000Z');
  hojas.CATALOGO_RACKS.rows[1][1] = 'Logística';
  const logistica = hojas['Sector - Logística'];
  logistica.getRange(3, 2).setValue(new Date('2026-12-10T00:00:00Z'));
  logistica.getRange(4, 2).setValue(new Date('2026-12-11T00:00:00Z'));
  context.actualizarResumenes();
  assert.equal(montaje.rows[1][1], 0);
  assert.equal(montaje.rows[0][3], 0);
  assert.equal(montaje.rows[9][3], '');
  assert.equal(logistica.rows[1][1], 1);
  assert.equal(logistica.rows[0][3], 8);
  assert.equal(logistica.rows[0][5], 6);
  assert.equal(logistica.rows[9][2], 'Montaje');
  assert.equal(logistica.rows[9][3], 'Entrada');
  logistica.getRange(3, 2).setValue(new Date('2026-12-12T00:00:00Z'));
  context.actualizarResumenes();
  assert.equal(logistica.rows[0][3], '');
  assert.equal(logistica.rows[9][3], '');
  assert.match(logistica.rows[6][1], /fechas/);
});

test('avisa si una visita tiene cantidades inválidas en lugar de omitirla', () => {
  const { hojas, context, enviar, base } = crearServidor();
  assert.equal(enviar(base).ok, true);
  hojas.RACKS.rows[1][2] = 'incorrecto';
  const resumen = hojas['Sector - Montaje'];
  resumen.getRange(3, 2).setValue(new Date('2026-12-01T00:00:00Z'));
  resumen.getRange(4, 2).setValue(new Date('2026-12-31T00:00:00Z'));
  assert.throws(() => context.actualizarResumenes(), /cantidades inválidas/);
  assert.equal(resumen.rows[0][3], '');
  assert.equal(resumen.rows[9][3], '');
  assert.match(resumen.rows[6][1], /Error al actualizar/);
});

test('actualiza el resumen anterior conservando fechas y quitando totales viejos', () => {
  const { hojas, context, enviar, base } = crearServidor();
  assert.equal(enviar(base).ok, true);
  const hoja = hojas['Sector - Montaje'];
  const desde = new Date('2026-12-10T00:00:00Z');
  const hasta = new Date('2026-12-10T00:00:00Z');
  hoja.getRange(3, 2).setValue(desde);
  hoja.getRange(4, 2).setValue(hasta);
  hoja.getRange(5, 1, 2, 2).setValues([['BIDONES LLENOS ENTREGADOS', 99], ['BIDONES VACÍOS RETIRADOS', 99]]);
  context.actualizarResumenes();
  assert.equal(hoja.rows[2][1], desde);
  assert.equal(hoja.rows[3][1], hasta);
  assert.equal(hoja.rows[0][3], 4);
  assert.equal(hoja.rows[0][5], 3);
  assert.equal(hoja.rows[4][1], '');
  assert.equal(hoja.rows[5][1], '');
  assert.equal(hoja.rows[9][10], 'visita-1');
});
