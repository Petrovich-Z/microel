import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

import {receiver} from './mobile.mjs'
export function service(file,options={}) {
 const db=new DatabaseSync(file)
 db.exec(`PRAGMA busy_timeout=4000;
 CREATE TABLE IF NOT EXISTS parts(id INTEGER PRIMARY KEY, info TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty>=0), photo TEXT, version INTEGER DEFAULT 1);
 CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY, part INTEGER, name TEXT, delta INTEGER, balance INTEGER, reason TEXT, time TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS requests(key TEXT PRIMARY KEY, body TEXT, result TEXT);`)
 db.exec(`CREATE TABLE IF NOT EXISTS inbox(
   id INTEGER PRIMARY KEY, key TEXT UNIQUE, signature TEXT, location TEXT, qty INTEGER, notes TEXT,
   time TEXT DEFAULT CURRENT_TIMESTAMP, state TEXT DEFAULT 'pending', part INTEGER, total INTEGER);
   CREATE TABLE IF NOT EXISTS shots(batch INTEGER, idx INTEGER, jpeg BLOB, PRIMARY KEY(batch,idx));
   CREATE TABLE IF NOT EXISTS bulk(batch INTEGER PRIMARY KEY, result TEXT);`)
 const sql=q=>db.prepare(q)
 const check=(valid,message,status=400)=>{if(!valid)throw Object.assign(Error(message),{status})}
 function unpack({id,info,qty,photo,version}) {
   return {...JSON.parse(info),id,qty,version,photoUrl:photo?'/api/parts/'+id+'/photo?v='+version:''}
 }
 function get(id){
   const row=sql('SELECT id,info,qty,version,photo IS NOT NULL AS photo FROM parts WHERE id=?').get(id)
   check(row,'Компонент не найден',404)
   return unpack(row)
 }
 function log(p,delta,reason){
   sql('INSERT INTO log(part,name,delta,balance,reason) VALUES(?,?,?,?,?)').run(p.id,p.name,delta,p.qty,reason)
 }
 function str(s,max=20000){
   check(typeof s==='string'&&s.length<=max,'Ожидается текст до '+max+' символов')
   return s.trim()
 }
 const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e9
 function save(b,id){
   const old=id?get(id):{qty:0}
   if(id)check(b.version===old.version,'Карточка изменилась. Откройте заново.',409)
   const info={}
   for(const key of ['name','category','location','marking','description','specs','datasheet','circuit','code','notes']){
     info[key]=str(b[key]??old[key]??'', ['name','category','location','marking'].includes(key)?250:20000)
   }
   check(info.name,'Укажите название')
   info.category=info.category.split('/').map(x=>x.trim()).filter(Boolean).join(' / ')||'Прочее'
   check(info.category.split('/').length<=8 && info.category.length<=250,'Слишком длинная категория')
   info.uncertain=b.uncertain??old.uncertain??false
   info.minimum=b.minimum??old.minimum??0
   const qty=b.qty??old.qty
   check(typeof info.uncertain==='boolean'&&count(qty)&&count(info.minimum),'Проверьте количество, минимум и статус')
   if(info.datasheet) check(/^https?:\/\//i.test(info.datasheet)&&URL.canParse(info.datasheet),'Нужна ссылка http или https')
   if(id) sql('UPDATE parts SET info=?,qty=?,version=version+1 WHERE id=?').run(JSON.stringify(info),qty,id)
   else id=sql('INSERT INTO parts(info,qty) VALUES(?,?)').run(JSON.stringify(info),qty).lastInsertRowid
   if(b.photo!==undefined){
     check(b.photo===null||typeof b.photo==='string'&&/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$/.test(b.photo),'Фото должно быть JPEG, PNG или WebP')
     sql('UPDATE parts SET photo=? WHERE id=?').run(b.photo,id)
   }
   const p=get(id)
   log(p,qty-old.qty,str(b.reason??'',300)||(old.id?'Правка карточки':'Добавление'))
   return p
 }
 function enqueue(b,key,signature){
   const prev=sql('SELECT id,signature FROM inbox WHERE key=?').get(key)
   if(prev){
     check(prev.signature===signature,'Проверьте очередь перед повторной отправкой',409)
     return {id:prev.id}
   }
   check(Array.isArray(b?.photos)&&b.photos.length>=1&&b.photos.length<=6,'Нужно от 1 до 6 кадров')
   check(typeof b.location==='string'&&b.location.trim(),'Укажите место хранения')
   const mode=b.mode??'single'
   check(mode==='single'||mode==='bulk','Неизвестный режим')
   if(mode==='single')check(count(b.qty)&&b.qty>0,'Проверьте количество')
   const photos=b.photos.map(s=>{
     check(typeof s==='string'&&s.startsWith('data:image/jpeg;base64,/9j/'),'Нужен JPEG')
     const bytes=Buffer.from(s.slice(23),'base64')
     check(bytes.length<=2097152&&bytes.length>100&&bytes.readUInt16BE(bytes.length-2)===0xffd9,'Проверьте формат и размер фото')
     return bytes
   })
   db.exec('BEGIN IMMEDIATE')
   try{
     const id=sql('INSERT INTO inbox(key,signature,location,qty,notes,total) VALUES(?,?,?,?,?,?)').run(key,signature,str(b.location??'',250),mode==='bulk'?null:b.qty,str(b.notes??'',1000),photos.length).lastInsertRowid
     if(mode==='bulk')sql('INSERT INTO bulk(batch) VALUES(?)').run(id)
     photos.forEach((p,i)=>sql('INSERT INTO shots VALUES(?,?,?)').run(id,i,p))
     db.exec('COMMIT')
     return {id}
   }catch(e){db.exec('ROLLBACK');throw e}
 }
 function locations(){
   return sql(`SELECT json_extract(info,'$.location') AS place FROM parts
     UNION SELECT location FROM inbox WHERE state='pending'`).all()
     .map(r=>r.place).filter(Boolean).sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}))
 }
 const mobile=receiver({...options,check,enqueue,locations})
 function shot(id,i){
   const row=sql('SELECT jpeg FROM shots WHERE batch=? AND idx=?').get(id,i)
   check(row,'Снимок не найден',404)
   return Buffer.from(row.jpeg)
 }
 // Called inside the same transaction as the queue state change.
 function resolveBulk(entry,items,reason){
   check(Array.isArray(items)&&items.length>0&&items.length<=200,'Укажите от 1 до 200 позиций')
   const seen=new Set()
   const result=items.map(item=>{
     check(item && count(item.qty) && item.qty>0,'Для каждой позиции нужно количество от 1')
     if(item.existingId!==undefined){
       check(Number.isSafeInteger(item.existingId)&&!seen.has(item.existingId),'Проверьте повторные пополнения')
       seen.add(item.existingId)
       const p=get(item.existingId)
       check(item.version===p.version&&item.restock===true&&p.location===entry.location,'Проверьте версию, место и подтверждение пополнения',409)
       const [updated]=mutate('/api/stock','POST',{reason,items:[{id:p.id,delta:item.qty}]})
       return {id:p.id,added:item.qty,balance:updated.qty,restock:true}
     }
     const cover=item.cover??0
     check(count(cover)&&cover<entry.total,'Кадр не найден')
     check(item.photo===undefined&&item.restock===undefined,'Для новой карточки укажите номер кадра')
     const p=save({...item,location:entry.location,notes:[entry.notes,item.notes].filter(Boolean).join('\n'),reason})
     // Reuse the original JPEG instead of copying a whole group photo per resistor value.
     sql('UPDATE parts SET photo=? WHERE id=?').run('shot:'+entry.id+':'+cover,p.id)
     return {id:p.id,added:p.qty,balance:p.qty,restock:false}
   })
   sql('UPDATE bulk SET result=? WHERE batch=?').run(JSON.stringify(result),entry.id)
   sql("UPDATE inbox SET state='resolved' WHERE id=?").run(entry.id)
   return result
 }
 function mutate(path,method,b){
   check(b&&typeof b==='object'&&!Array.isArray(b),'Нужен объект JSON')
   const batch=path.match(/^\/api\/queue\/(\d+)\/(resolve|dismiss)$/)
   if(batch&&method==='POST'){
     const entry=sql('SELECT * FROM inbox WHERE id=?').get(+batch[1])
     check(entry?.state==='pending','Запись уже обработана или не найдена',409)
     if(batch[2]==='dismiss'){
       sql("UPDATE inbox SET state='dismissed' WHERE id=?").run(entry.id)
       return {id:entry.id,state:'dismissed'}
     }
     const reason='Фото №'+entry.id
     if(sql('SELECT 1 FROM bulk WHERE batch=?').get(entry.id))return resolveBulk(entry,b.items,reason+' · россыпью')
     check(b.items===undefined,'Для одной позиции заполните одну карточку')
     let p
     if(b.existingId){
       p=get(b.existingId)
       check(b.version===p.version&&typeof b.restock==='boolean','Укажите актуальную версию и признак пополнения',409)
       if(b.restock)p=mutate('/api/stock','POST',{reason,items:[{id:p.id,delta:entry.qty}]})[0]
     }else{
       const photo='data:image/jpeg;base64,'+shot(entry.id,b.cover??0).toString('base64')
       p=save({qty:entry.qty,location:entry.location,notes:entry.notes,...b,photo,reason})
     }
     sql("UPDATE inbox SET state='resolved',part=? WHERE id=?").run(p.id,entry.id)
     return p
   }
   if(path==='/api/parts'&&method==='POST')return save(b)
   const m=path.match(/^\/api\/parts\/(\d+)$/)
   if(m&&method==='PATCH')return save(b,+m[1])
   if(path==='/api/stock'&&method==='POST'){
     const reason=str(b.reason??'',300)||'Изменение остатка'
     check(Array.isArray(b.items)&&b.items.length>0,'Пустой список')
     const seen=new Set()
     return b.items.map(({id,delta})=>{
       check(Number.isSafeInteger(id)&&Number.isSafeInteger(delta)&&delta&&!seen.has(id),'Проверьте id, повторы и изменение количества')
       seen.add(id)
       const p=get(id)
       check(count(p.qty+delta),p.name+' — в наличии '+p.qty+' шт. Операция отменена.',409)
       sql('UPDATE parts SET qty=qty+?,version=version+1 WHERE id=?').run(delta,id)
       const result=get(id)
       log(result,delta,reason)
       return result
     })
   }
   check(false,'Нет такого метода',404)
 }
 const server=createServer(async(req,res)=>{
   res.setHeader('Cache-Control','no-store')
   res.setHeader('X-Content-Type-Options','nosniff')
   res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
   function send(data,type='application/json; charset=utf-8'){
     res.setHeader('Content-Type',type)
     res.end(Buffer.isBuffer(data)?data:JSON.stringify(data))
   }
   try{
     const host='127.0.0.1:'+server.address().port
     check(req.headers.host===host&&(!req.headers.origin||req.headers.origin==='http://'+host),'Только локальный доступ',403)
     const {pathname:path,searchParams:q}=new URL(req.url,'http://'+host)
     if(req.method==='GET'){
       const type=new Map([['/','text/html'],['/app.js','text/javascript'],['/style.css','text/css'],['/board.svg','image/svg+xml']]).get(path)
       if(type)return send(readFileSync(new URL('./web'+(path==='/'?'/index.html':path),import.meta.url)),type+'; charset=utf-8')
       if(path==='/api/health')return send({service:'microel',api:1,mobile:true})
       if(path==='/api/queue'){
         const state=q.get('state')||'pending'
         return send(sql(`SELECT id,location,qty,notes,time,state,part,total,
           CASE WHEN batch IS NULL THEN 'single' ELSE 'bulk' END AS mode,result
           FROM inbox LEFT JOIN bulk ON batch=id WHERE state=? ORDER BY id DESC`).all(state)
           .map(e=>({...e,result:JSON.parse(e.result),photos:Array.from({length:e.total},(_,i)=>'/api/queue/'+e.id+'/photos/'+i)})))
       }
       const pic=path.match(/^\/api\/queue\/(\d+)\/photos\/(\d+)$/)
       if(pic)return send(shot(+pic[1],+pic[2]),'image/jpeg')
       if(path==='/api/log')return send(sql('SELECT * FROM log ORDER BY id DESC').all())
       if(path==='/api/backup'){
         res.setHeader('Content-Disposition','attachment; filename="microel-'+new Date().toISOString().slice(0,10)+'.sqlite"')
         return send(readFileSync(file),'application/octet-stream')
       }
       const m=path.match(/^\/api\/parts\/(\d+)(\/photo)?$/)
       if(m){
         if(!m[2])return send(get(+m[1]))
         const photo=sql('SELECT photo FROM parts WHERE id=?').get(+m[1])?.photo
         check(photo,'Нет фото',404)
         if(photo.startsWith('shot:')){
           const [,batch,index]=photo.split(':')
           return send(shot(+batch,+index),'image/jpeg')
         }
         return send(Buffer.from(photo.split(',')[1],'base64'),photo.slice(5,photo.indexOf(';')))
       }
       if(path==='/api/parts'){
         const words=(q.get('q')||'').toLowerCase().trim().split(/\s+/)
         const cat=q.get('category')
         return send(sql('SELECT id,info,qty,version,photo IS NOT NULL AS photo FROM parts ORDER BY id DESC').all().map(unpack).filter(p=>{
           const text=Object.values(p).join(' ').toLowerCase()
           return words.every(w=>text.includes(w))&&(!cat||p.category===cat||p.category.startsWith(cat+' / '))&&(!q.has('available')||p.qty>0)
         }))
       }
       check(false,'Не найдено',404)
     }
     check(req.headers['content-type']?.split(';')[0]==='application/json','Требуется JSON',415)
     let size=0
     const chunks=[]
     for await(const chunk of req){size+=chunk.length;check(size<=9*1024*1024,'Фото слишком большое',413);chunks.push(chunk)}
     const body=Buffer.concat(chunks).toString()
     let b
     try{b=JSON.parse(body)}catch{check(false,'Некорректный JSON')}
     if(req.method==='POST'&&path==='/api/mobile/start')return send(await mobile.start())
     if(req.method==='POST'&&path==='/api/mobile/stop'){mobile.stop();return send({closed:true})}
     db.exec('BEGIN IMMEDIATE')
     let result
     try{
       const key=req.headers['idempotency-key']
       const signature=createHash('sha256').update(req.method+path+body).digest('hex')
       const prev=key&&sql('SELECT * FROM requests WHERE key=?').get(key)
       if(prev){check(prev.body===signature,'Ключ операции уже использован',409);result=JSON.parse(prev.result)}
       else{
         result=mutate(path,req.method,b)
         if(key)sql('INSERT INTO requests VALUES(?,?,?)').run(key,signature,JSON.stringify(result))
       }
       db.exec('COMMIT')
     }catch(e){db.exec('ROLLBACK');throw e}
     send(result)
   }catch(e){
     res.statusCode=e.status||500
     if(!e.status)console.error(e)
     send({error:e.status?e.message:'Ошибка сервиса'})
   }
 })
 server.on('close',()=>{mobile.stop();db.close()})
 return server
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const dir=new URL('./data/',import.meta.url)
 mkdirSync(dir,{recursive:true})
 service(fileURLToPath(new URL('inventory.sqlite',dir))).listen(47831,'127.0.0.1',()=>console.log('Microel http://127.0.0.1:47831'))
}
