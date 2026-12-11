const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function crearAplicacion() {
  const elementos = {};
  function elemento(id) {
    if (!elementos[id]) {
      elementos[id] = {
        value: '', innerText: '', textContent: '', disabled: false, style: {}, options: [],
        classList: { add() {}, remove() {}, toggle() {} },
        add(option) { this.options.push(option); },
        replaceChildren() { this.options = []; },
        appendChild() {}
      };
    }
    return elementos[id];
  }
  const cache = new Map([['suragua-catalogo-v1', JSON.stringify({
    sectores: ['FRAME'], racks: [{ numero: '2', sector: 'FRAME', lugar: 'Col F22', capacidad: 68 }]
  })]]);
  const document = {
    getElementById: elemento,
    querySelectorAll: () => [],
    createElement: () => ({ querySelector: () => ({}), remove() {} })
  };
  const context = {
    document, navigator: { onLine: false },
    window: { addEventListener() {}, isSecureContext: false },
    localStorage: { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) },
    Option: function(text, value) { this.text = text; this.value = value; },
    setInterval() {}, setTimeout() {}, clearTimeout() {}, AbortController,
    console: { error() {} },
    alert: message => { throw new Error(message); }
  };
  vm.createContext(context);
  const html = fs.readFileSync('index.html', 'utf8');
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  await new Promise(resolve => setImmediate(resolve));
  const pendientes = [];
  let id = 0;
  context.guardarPendiente = async payload => { pendientes.push({ id: String(++id), payload }); };
  context.obtenerPendientes = async () => pendientes.slice();
  context.quitarPendiente = async id => { pendientes.splice(pendientes.findIndex(item => item.id === id), 1); };
  context.consultarCatalogo = async () => JSON.parse(cache.get('suragua-catalogo-v1'));
  return { context, elemento, pendientes, cache };
}

function cargarVisita(app, nuevo = false) {
  const { context, elemento } = app;
  elemento('sector').value = 'FRAME';
  context.cambiarSector();
  elemento('rack-select').value = nuevo ? '__nuevo__' : '2';
  context.seleccionarRack(true);
  if (nuevo) {
    elemento('rack-nuevo').value = '3';
    elemento('lugar').value = 'Entrada';
    elemento('capacidad').value = '10';
  }
  elemento('llenos').value = '4';
  elemento('vacios').value = '3';
  elemento('operador-select').value = 'GEREZ';
  vm.runInContext("base64Img = 'data:image/jpeg;base64,YQ=='", context);
}

test('permite cargar otra visita mientras se envía la primera y procesa ambas', async () => {
  const app = await crearAplicacion();
  const { context, elemento, pendientes } = app;
  context.navigator.onLine = true;
  let liberar;
  const espera = new Promise(resolve => { liberar = resolve; });
  const enviados = [];
  context.enviarAlServidor = async payload => {
    enviados.push(payload);
    if (enviados.length === 1) await espera;
  };
  cargarVisita(app);
  assert.equal(elemento('lugar').value, 'Col F22');
  assert.equal(elemento('capacidad').value, 68);
  await context.enviarDatos();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elemento('btn-final').disabled, false);
  cargarVisita(app);
  await context.enviarDatos();
  assert.equal(pendientes.length, 2);
  assert.equal(enviados.length, 1);
  liberar();
  await vm.runInContext('sincronizando', context);
  assert.equal(pendientes.length, 0);
  assert.deepEqual(enviados.map(item => item.rack), ['2', '2']);
  assert.notEqual(enviados[0].idReporte, enviados[1].idReporte);
});

test('conserva el rack recién creado si llega una consulta de catálogo anterior', async () => {
  const app = await crearAplicacion();
  const { context, pendientes, cache } = app;
  context.navigator.onLine = true;
  let liberar;
  let consultas = 0;
  context.consultarCatalogo = () => {
    consultas++;
    if (consultas === 1) return new Promise(resolve => { liberar = resolve; });
    return Promise.resolve({ sectores: ['FRAME'], racks: [] });
  };
  context.iniciarEnvioEnSegundoPlano = () => {};
  const actualizacion = context.actualizarCatalogo();
  cargarVisita(app, true);
  await context.enviarDatos();
  assert.equal(pendientes.length, 1);
  liberar({ sectores: ['FRAME'], racks: [] });
  await actualizacion;
  assert.ok(consultas >= 2);
  const rack = JSON.parse(cache.get('suragua-catalogo-v1')).racks.find(item => item.numero === '3');
  assert.equal(rack.lugar, 'Entrada');
  assert.equal(rack.capacidad, 10);
  context.seleccionarRack();
  assert.equal(app.elemento('lugar').value, 'Entrada');
});

test('no borra los datos de bidones si falla el guardado local', async () => {
  const { context, elemento } = await crearAplicacion();
  const cantidad = { value: '5' };
  const fila = { querySelector: selector => selector === '.ubic-lugar' ? { value: 'Depósito' } : cantidad };
  context.document.querySelectorAll = selector => {
    if (selector === '#ubicaciones .ubic-row') return [fila];
    if (selector === '#ubicaciones .ubic-cant') return [cantidad];
    return [];
  };
  elemento('venta-total').value = '5';
  elemento('pesada-dia').value = '5';
  vm.runInContext("fotosBidones.remito = 'remito'; fotosBidones.pesada = 'pesada';", context);
  context.guardarPendiente = async () => { throw new Error('Sin espacio'); };
  await context.enviarBidones();
  assert.equal(elemento('venta-total').value, '5');
  assert.equal(elemento('pesada-dia').value, '5');
  assert.equal(vm.runInContext('fotosBidones.remito', context), 'remito');
  assert.equal(elemento('btn-bidones').disabled, false);
  assert.match(elemento('toast').innerText, /No se pudo guardar/);
});

test('mantiene el reporte pendiente si el servidor no confirma su recepción', async () => {
  const { context, pendientes } = await crearAplicacion();
  pendientes.push({ id: '1', payload: { tipo: 'reporte_bidones' } });
  context.navigator.onLine = true;
  context.fetch = async () => ({ ok: true, text: async () => '<html>Acceso requerido</html>' });
  assert.equal(await context.sincronizarPendientes(), false);
  assert.equal(pendientes.length, 1);
  context.fetch = async () => ({ ok: true, text: async () => '{"ok":true}' });
  assert.equal(await context.sincronizarPendientes(), true);
  assert.equal(pendientes.length, 0);
});
