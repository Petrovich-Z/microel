import {createServer} from 'node:http'
import {randomBytes,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {networkInterfaces} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {once} from 'node:events'
import qr from 'qrcode-generator'

async function homeAddress(){
 const script=`$ErrorActionPreference='Stop'
 Get-NetConnectionProfile -NetworkCategory Private | ForEach-Object {
   Get-NetIPAddress -InterfaceIndex $_.InterfaceIndex -AddressFamily IPv4 -AddressState Preferred | Select-Object -ExpandProperty IPAddress
 }`
 const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:12000})
 const allowed=stdout.trim().split(/\s+/)
 return Object.values(networkInterfaces()).flat().find(i=>allowed.includes(i.address)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address))
}
const ipNumber=ip=>ip.split('.').reduce((v,n)=>(v<<8)|Number(n),0)
export function receiver({check,enqueue,locations,address=homeAddress,port=47832}){
 let current,starting
 function stop(){
   if(!current)return
   clearTimeout(current.timer)
   current.server.close()
   current.server.closeAllConnections()
   current=null
 }
 async function open(){
   const nic=await address().catch(()=>null)
   check(nic,'Не удалось найти частную сеть Windows. Проверьте подключение к домашней сети.',503)
   const token=randomBytes(24).toString('base64url')
   let host,expires,used=0
   const files=new Map([['/',['phone.html','text/html']],['/phone.js',['phone.js','text/javascript']],['/phone.css',['phone.css','text/css']]])
   const server=createServer({requestTimeout:90000,maxHeaderSize:8192},async(req,res)=>{
     res.setHeader('Cache-Control','no-store')
     res.setHeader('X-Content-Type-Options','nosniff')
     res.setHeader('Referrer-Policy','no-referrer')
     res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
     res.setHeader('Content-Type','application/json; charset=utf-8')
     const send=obj=>res.end(JSON.stringify(obj))
     try{
       check(current?.server===server&&Date.now()<expires,'Приём закрыт',403)
       check(!((ipNumber(req.socket.remoteAddress)^ipNumber(nic.address))&ipNumber(nic.netmask)),'Доступ только из домашней сети',403)
       check(req.headers.host===host&&(!req.headers.origin||req.headers.origin==='http://'+host),'Неверный адрес',403)
       if(req.method==='GET'&&files.has(req.url)){
         const [name,type]=files.get(req.url)
         res.setHeader('Content-Type',type+'; charset=utf-8')
         return res.end(readFileSync(new URL('web/'+name,import.meta.url)))
       }
       check(req.headers.authorization==='Bearer '+token,'Отсканируйте актуальный QR-код на компьютере',403)
       if(req.method==='GET'&&req.url==='/session')return send({expires,locations:locations()})
       check(req.method==='POST'&&req.url==='/upload','Нет такого метода',404)
       check(req.headers['content-type']==='application/json','Нужен JSON',415)
       const key=req.headers['idempotency-key']
       check(/^[a-f0-9]{32}$/.test(key||''),'Неверный ключ')
       const chunks=[]
       let size=0
       for await(const chunk of req){
         size+=chunk.length
         check(size<=17*1024*1024,'Слишком много данных',413)
         chunks.push(chunk)
       }
       check(current?.server===server&&Date.now()<expires,'Приём закрыт',403)
       check(used+size<1024**3,'Лимит сеанса исчерпан. Откройте новый QR-код.',413)
       const body=Buffer.concat(chunks)
       let data
       try{data=JSON.parse(body.toString())}catch{check(false,'Некорректные данные')}
       const result=enqueue(data,key,createHash('sha256').update(body).digest('hex'))
       used+=size
       send(result)
     }catch(e){
       res.statusCode=e.status||500
       send({error:e.status?e.message:'Не удалось сохранить снимки'})
     }
   })
   server.maxConnections=8
   server.listen(port,nic.address)
   try{await once(server,'listening')}catch{check(false,'Не удалось открыть порт для телефона',503)}
   host=nic.address+':'+server.address().port
   expires=Date.now()+7200000
   const code=qr(0,'M')
   code.addData('http://'+host+'/#'+token)
   code.make()
   const info={host,expires,qr:code.createDataURL(8,32)}
   current={server,info,timer:setTimeout(stop,7200000)}
   return info
 }
 return {
   async start(){
     if(current)return current.info
     starting??=open().finally(()=>{starting=null})
     return starting
   },
   stop
 }
}
