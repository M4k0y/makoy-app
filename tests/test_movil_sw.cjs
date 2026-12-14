const handlers=[], assert=require('node:assert/strict');
global.location={origin:'https://test.local'};
global.self={location,addEventListener:(e,h)=>{if(e==='fetch')handlers.push(h)}};
require('../sw.js');
async function test(path,method='GET',mode='navigate'){
  let out;
  const request={mode,url:location.origin+path,method,cache:mode==='navigate'?'default':'no-store'};
  handlers.forEach(h=>h({request,respondWith:p=>{assert.equal(out,undefined);out=p}}));
  return out;
}
(async()=>{
  global.fetch=async()=>{throw Error()};
  assert.match(await (await test('/app/caja')).text(),/Reintentar ahora/);
  assert.equal(await test('/?u=ejemplo'),undefined);
  assert.equal(await test('/sede','POST'),undefined);
  assert.equal(await test('/api/me','GET','cors'),undefined);
  global.fetch=async()=>new Response('',{status:403});
  assert.equal((await test('/')).status,403);
  console.log('OK');
})();
