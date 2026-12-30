import {test} from 'node:test'
import assert from 'node:assert/strict'
import {service} from './server.mjs'
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'

test('Каталог, поиск, списание, повтор и восстановление',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'microel-'))
 const db=join(dir,'test.sqlite'),backup=join(dir,'copy.sqlite')
 let server,base
 async function start(file){
   server=service(file).listen(0,'127.0.0.1')
   await once(server,'listening')
   base='http://127.0.0.1:'+server.address().port+'/api/'
 }
 async function stop(){
   const done=once(server,'close')
   server.close()
   await done
 }
 t.after(async()=>{
   if(server?.listening)await stop()
   for(const f of [db,backup])try{unlinkSync(f)}catch{}
   rmdirSync(dir)
 })
 await start(db)
 async function api(path,data,status=200,key){
   const r=await fetch(base+path,{method:!data?'GET':path.startsWith('parts/')?'PATCH':'POST',
     headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(data)})
   const result=await r.json()
   assert.equal(r.status,status,JSON.stringify(result))
   return result
 }
 assert.equal((await fetch(base+'parts',{headers:{Origin:'https://example.com'}})).status,403)
 await api('parts',{name:'X',qty:-1},400)
 await api('parts',{name:'X',datasheet:'javascript:alert(1)'},400)
 const a=await api('parts',{name:'Датчик',qty:4,category:'Модули/Датчики',marking:'AB-12'})
 await api('parts',{name:'Плата',qty:1})
 assert.equal((await api('parts?q=ДАТЧИК%20ab&category=Модули')).length,1)
 const order={items:[{id:a.id,delta:-2},{id:2,delta:-2}],reason:'Demo'}
 await api('stock',order,409)
 assert.equal((await api('parts/1')).qty,4)
 order.items[1].delta=-1
 const saved=await api('stock',order,200,'key')
 assert.deepEqual(await api('stock',order,200,'key'),saved)
 await api('stock',{...order,reason:'другое'},409,'key')
 await api('parts/1',{version:a.version,qty:12},409)
 await api('parts/1',{version:saved[0].version,location:'Коробка №3'})
 assert.equal((await api('parts?available')).length,1)
 assert.equal((await api('log')).length,5)
 writeFileSync(backup,new Uint8Array(await (await fetch(base+'backup')).arrayBuffer()))
 await stop()
 await start(backup)
 assert.equal((await api('parts/1')).qty,2)
 assert.equal((await api('parts/1')).location,'Коробка №3')
 assert.equal((await api('parts/2')).qty,0)
})

test('Мобильный приём, изоляция и остановка',async t=>{
 const server=service(':memory:',{address:async()=>({address:'127.0.0.1',netmask:'255.0.0.0'}),port:0})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 const base='http://127.0.0.1:'+server.address().port+'/api/'
 const post=(path,b)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})
 const pair=await (await post('mobile/start',{})).json()
 assert.match(pair.qr,/^data:image\/gif/)
 const host='http://'+pair.host
 assert.equal((await fetch(host+'/session')).status,403)
 assert.equal((await fetch(host+'/api/backup')).status,403)
 assert.equal((await fetch(host+'/')).status,200)
 await post('mobile/stop',{})
 await assert.rejects(fetch(host+'/session'))
})
