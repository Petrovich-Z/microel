const $=s=>document.querySelector(s)
const form=$('form'),lock=$('fieldset'),place=$('#place'),keep=$('#keep'),qty=$('#qty'),notes=$('#notes')
const token=location.hash.slice(1)||sessionStorage.getItem('token')
if(token)sessionStorage.setItem('token',token)
history.replaceState(null,'','/')
let photos=[],lastBody,key,sent=Number(sessionStorage.getItem('sent')||0)
const message=(t,bad=false)=>{
 $('#message').textContent=t
 $('#message').className=bad?'bad':''
}
function draw(){
 $('#preview').replaceChildren()
 photos.forEach((src,i)=>{
   const fig=document.createElement('figure'),img=new Image(),btn=document.createElement('button')
   img.src=src
   btn.type='button';btn.textContent='×';btn.ariaLabel='Убрать кадр '+(i+1)
   btn.onclick=()=>{photos.splice(i,1);draw()}
   fig.append(img,btn);$('#preview').append(fig)
 })
 $('#total').textContent=photos.length+' / 6'
 $('#count').textContent='Отправлено '+sent
 $('#send').disabled=!photos.length
 $('#shoot').disabled=$('#pick').disabled=photos.length>=6
}
const storage=$('#storage')
let places=[],bulk=sessionStorage.getItem('mode')==='bulk'
function options(selected){
 storage.replaceChildren(new Option('Выберите место',''),...places.map((v,i)=>new Option(v,String(i))),new Option('＋ Новое место…','new'))
 storage.value=selected?(places.includes(selected)?String(places.indexOf(selected)):'new'):''
 place.value=storage.value==='new'?selected:''
 suitcase()
}
function locationValue(){
 return storage.value==='new'?place.value.trim():storage.value===''?'':places[Number(storage.value)]
}
function suitcase(){
 place.hidden=storage.value!=='new'
 place.required=!place.hidden
 storage.required=keep.checked
 $('#tip').textContent=keep.checked?'Место сохранится для следующих отправок.':'Выберите из списка или добавьте новое место.'
 sessionStorage.setItem('keep',keep.checked?'1':'0')
 sessionStorage.setItem('place',keep.checked?locationValue():'')
}
keep.checked=sessionStorage.getItem('keep')==='1'
keep.onchange=place.oninput=suitcase
storage.onchange=()=>{suitcase();if(!place.hidden)place.focus()}
function setMode(isBulk){
 bulk=isBulk
 sessionStorage.setItem('mode',bulk?'bulk':'single')
 $('#single').setAttribute('aria-pressed',String(!bulk))
 $('#bulk').setAttribute('aria-pressed',String(bulk))
 $('#subject').textContent=bulk?'Общий снимок и детали':'Фото одной позиции'
 $('#guide').textContent=bulk?'Разложите детали в один слой на светлом фоне. Снимите сверху, затем крупнее, не меняя раскладку. Новую раскладку отправьте отдельно.':'Снимите общий вид, маркировку и оборот.'
 $('#amount').hidden=qty.disabled=bulk
 $('#autoCount').hidden=!bulk
 notes.placeholder=bulk?'Например, слева 10 кОм, справа 1 кОм':'Подсказка для распознавания или номер ячейки'
 $('#send').textContent=bulk?'Отправить россыпь →':'В очередь на разбор →'
}
$('#single').onclick=()=>setMode(false)
$('#bulk').onclick=()=>setMode(true)
setMode(bulk)
$('#less').onclick=()=>qty.stepDown()
$('#more').onclick=()=>qty.stepUp()
$('#shoot').onclick=()=>$('#camera').click()
$('#pick').onclick=()=>$('#gallery').click()
async function compress(file){
 const img=new Image(),url=URL.createObjectURL(file)
 try{
   img.src=url
   await img.decode()
   const canvas=document.createElement('canvas')
   const ratio=Math.min(1,(bulk?3200:2200)/Math.max(img.width,img.height))
   canvas.width=Math.max(1,Math.round(img.width*ratio))
   canvas.height=Math.max(1,Math.round(img.height*ratio))
   canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
   for(const quality of [.92,.81,.65,.5]){
     const data=canvas.toDataURL('image/jpeg',quality)
     if(data.startsWith('data:image/jpeg;')&&data.length<2796000)return data
   }
   throw Error()
 }finally{URL.revokeObjectURL(url)}
}
for(const input of [$('#gallery'),$('#camera')])input.onchange=async()=>{
 lock.disabled=true
 message('Подготовка снимков…')
 try{
   for(const file of input.files){
     if(photos.length===6){message('Поместилось 6 кадров. Остальные не добавлены.',true);return}
     photos.push(await compress(file))
   }
   message('')
 }catch{message('Не удалось прочитать снимок. Попробуйте JPEG или другой кадр.',true)}
 finally{input.value='';lock.disabled=false;draw()}
}
async function api(path,opts={}){
 const res=await fetch(path,{...opts,headers:{Authorization:'Bearer '+token,...opts.headers},signal:AbortSignal.timeout(90000)})
 const data=await res.json()
 if(!res.ok)throw Error(data.error)
 return data
}
form.onsubmit=async e=>{
 e.preventDefault()
 if(lock.disabled||!photos.length)return
 const location=locationValue()
 if((keep.checked||storage.value==='new')&&!location)return message('Укажите место хранения',true)
 lock.disabled=true
 message('Сохраняю на компьютере…')
 const body=JSON.stringify({photos,mode:bulk?'bulk':'single',qty:bulk?null:+qty.value,location,notes:notes.value})
 if(body!==lastBody){
   key=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
   lastBody=body
 }
 try{
   const {id}=await api('/upload',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body})
   photos=[];lastBody=null;qty.value=1;notes.value=''
   if(location&&!places.includes(location))places.push(location)
   options(keep.checked?location:'')
   sessionStorage.setItem('sent',String(++sent))
   draw()
   message('№'+id+' в очереди. '+(bulk?'Можно снимать следующую раскладку.':'Можно снимать следующую деталь.'))
   scrollTo(0,0)
 }catch(e){message(e instanceof TypeError||e.name==='TimeoutError'?'Нет ответа. Проверьте Wi-Fi и повторите отправку. Кадры сохранены на странице.':e.message,true)}
 finally{lock.disabled=false}
}
draw()
api('/session').then(({expires,locations})=>{
 places=locations
 options(sessionStorage.getItem('place')||'')
 lock.disabled=false
 $('#status').textContent='Приём до '+new Date(expires).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})
 $('#status').className='live'
}).catch(()=>{$('#status').textContent='Нет подключения';message('Проверьте Wi-Fi и отсканируйте свежий QR-код в Microel.',true)})
