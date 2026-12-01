const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../nav.js'), 'utf8');
const common = fs.readFileSync(path.join(__dirname, '../ui_comun.js'), 'utf8');
const requestSource = common.slice(common.indexOf('async function dbRequest('), common.indexOf('const DEFAULT_SETTINGS'));
const formSource = common.slice(common.indexOf('function formModal('));
function form(onSave, onDelete) {
  const error = {hidden: true}, save = {textContent: 'Guardar'}, del = {textContent: 'Borrar'}, cancel = {};
  const draft = {nombre: 'Texto sin perder'};
  const modal = {querySelector: s => ({'#fmSave': save, '#fmDel': del, '#fmCancel': cancel, '#fmError': error}[s] || {focus(){}}), remove(){this.removed = true;}};
  const context = {modal: () => modal, esc: x => x, fieldHtml: () => '', readForm: () => ({...draft}), confirm: () => true};
  vm.createContext(context); vm.runInContext(formSource, context);
  context.formModal('Ficticio', [], {}, onSave, onDelete);
  return {modal, save, del, error, draft};
}

test('la base de datos rechaza HTTP fallido y red en vez de devolver un falso guardado', async () => {
  const context = {fetch: async () => ({ok:false, json:async()=>({detail:'Fallo ficticio de datos'})})};
  vm.createContext(context);vm.runInContext(requestSource,context);
  await assert.rejects(context.dbRequest('/ficticio'), /Fallo ficticio de datos/);
  context.fetch = async () => { throw new Error('Red ficticia'); };
  await assert.rejects(context.dbRequest('/ficticio'), /No hay conexión/);
  context.fetch = async () => ({ok:true,json:async()=>({ok:true})});
  assert.equal((await context.dbRequest('/ficticio')).ok,true);
});

test('un fallo al guardar conserva formulario y texto, muestra error y permite reintentar', async () => {
  let attempts = 0;
  const f = form(async () => { if (++attempts === 1) throw new Error('No disponible'); });
  await f.save.onclick();
  assert.equal(f.modal.removed, undefined); assert.equal(f.error.hidden,false);
  assert.match(f.error.textContent,/No disponible/); assert.equal(f.save.disabled,false);
  assert.equal(f.draft.nombre,'Texto sin perder');
  await f.save.onclick(); assert.equal(f.modal.removed,true); assert.equal(attempts,2);
});

test('dos pulsaciones mientras guarda hacen un solo envío', async () => {
  let release, count = 0; const pending = new Promise(r => release = r);
  const f = form(async () => { count++; await pending; });
  const first=f.save.onclick(); await f.save.onclick();
  assert.equal(count,1);assert.equal(f.save.disabled,true);
  release();await first;assert.equal(f.modal.removed,true);
});

test('la validación que devuelve false mantiene abierto el formulario', async () => {
  const f=form(async()=>false); await f.save.onclick();
  assert.equal(f.modal.removed,undefined);assert.equal(f.save.disabled,false);
});

test('el borrado fallido no cierra el formulario ni queda bloqueado', async () => {
  const f=form(async()=>{},async()=>{throw new Error('No se pudo borrar');});
  await f.del.onclick();assert.equal(f.modal.removed,undefined);
  assert.equal(f.error.hidden,false);assert.equal(f.del.disabled,false);
  assert.match(f.error.textContent,/No se pudo borrar/);
});

function connection({online=true, hidden=false, status=200}={}) {
  const events={}, timers=[], intervals=[], pill={setAttribute(){}};
  let calls=0;
  const context={
    $:()=>null, navigator:{onLine:online}, AbortController,
    document:{hidden,createElement:()=>pill,body:{appendChild(){}},addEventListener:(k,f)=>events[k]=f},
    addEventListener:(k,f)=>events[k]=f,
    setTimeout:(f)=>{timers.push(f);return timers.length;},clearTimeout(){},
    setInterval:f=>intervals.push(f),
    fetch:async()=>{calls++;return {status};}
  };
  vm.createContext(context);
  const start=source.indexOf('function vigilaConexion()');
  const end=source.indexOf('\n}',start)+2;
  vm.runInContext(source.slice(start,end),context);context.vigilaConexion();
  return {context,pill,events,intervals,timers,calls:()=>calls};
}
const settle=async()=>{await new Promise(r=>setImmediate(r));};
test('avisa si se abre ya sin conexión y se recupera sin recargar',async()=>{
  const c=connection({online:false});
  assert.equal(c.calls(),0);assert.equal(c.pill.hidden,false);assert.match(c.pill.textContent,/Sin conexión/);
  c.context.navigator.onLine=true;c.events.online();await settle();
  assert.equal(c.calls(),1);assert.equal(c.pill.textContent,'Conectado de nuevo');
  c.timers.at(-1)();assert.equal(c.pill.hidden,true);
});
test('un servidor 503 avisa y reintenta mientras esté caído',async()=>{
  const c=connection({status:503});await settle();
  assert.match(c.pill.textContent,/Makoy no responde/);assert.equal(c.pill.hidden,false);
  c.intervals[0]();await settle();assert.equal(c.calls(),2);
});
test('no sondea pestañas ocultas ni repite peticiones estando sano',async()=>{
  const hidden=connection({hidden:true});await settle();assert.equal(hidden.calls(),0);
  const healthy=connection();await settle();healthy.intervals[0]();await settle();
  assert.equal(healthy.calls(),1);assert.equal(healthy.pill.hidden,true);
});
