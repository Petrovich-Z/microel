const $=s=>document.querySelector(s)
const paths={
 camera:'M2 7h5l2-3h6l2 3h5v13H2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 qr:'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM14 14h2v2h-2zM21 14v3M14 21h3v-2m4 2h-1',
 chip:'M5 5h14v14H5z M9 9h6v6H9z M8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3M19 8h3m-3 4h3m-3 4h3',
 box:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
 history:'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2',
 pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 download:'M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5',
 plus:'M12 5v14M5 12h14',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 list:'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13',
 resistor:'M2 12h4l2-5 4 10 4-10 2 5h4',diode:'M2 12h5m0-6v12l10-6zM17 6v12m0-6h5',
 battery:'M2 6h17v12H2zM22 10v4M6 12h4m-2-2v4m5-2h3',
 sensor:'M9 9a4 4 0 0 0 0 6m6-6a4 4 0 0 1 0 6M6 5a9 9 0 0 0 0 14M18 5a9 9 0 0 1 0 14M12 12h.1',
 light:'M9 17h6c0-3 4-4 4-9a7 7 0 0 0-14 0c0 5 4 6 4 9m0 4h6',
 plug:'M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v4',
 folder:'M2 5h8l2 3h10v12H2z',help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 0-1 2m0 3h.1',
 x:'M5 5l14 14M19 5 5 19',arrow:'M9 5l7 7-7 7',minus:'M5 12h14'
}
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'
document.querySelectorAll('i').forEach(i=>i.outerHTML=icon(i.dataset.i))
const cats=new Map(Object.entries({'Пассивные элементы':'resistor','Полупроводники':'diode','Микросхемы':'chip','Платы и модули':'grid','Датчики':'sensor','Питание':'battery','Светодиоды':'light','Разъёмы и провода':'plug','Прочее':'folder'}))
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const dialog=$('dialog'),q=$('#q'),filter=$('#filter'),results=$('#results'),side=$('aside')
let parts=[],logs=[],queue=[],tab=0,group='',list=false,timer,sequence=0
function toast(t){
 const el=dialog.open?$('#error'):$('#toast')
 el.textContent=t;el.hidden=false
 clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,5000)
}
async function request(url,method='GET',body,key){
 const r=await fetch('/api/'+url,{method,headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body)})
 const data=await r.json()
 if(!r.ok)throw Error(data.error)
 return data
}
async function refresh(){
 const n=++sequence
 try{
   const [items,history,pending]=await Promise.all([request('parts'),tab===2?request('log'):[],request('queue')])
   if(n!==sequence)return
   parts=items;logs=history;queue=pending
   $('#pending').textContent=queue.length
   $('#online').textContent='Локальная база';$('#online').className='ok'
   render()
 }catch(e){$('#online').textContent='Нет связи';$('#online').className='';toast(e.message)}
}
function reset(){group='';q.value='';filter.value='';render()}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{tab=+b.dataset.tab;reset();refresh()})
function categories(){
 const set=new Set(cats.keys())
 for(const p of parts){
   const a=p.category.split(' / ')
   a.forEach((_,i)=>set.add(a.slice(0,i+1).join(' / ')))
 }
 return [...set]
}
const locationName=p=>p.location||'Без места'
const belongs=(p,g)=>!g||(tab===1?locationName(p)===g:g==='?'?p.uncertain:p.category===g||p.category.startsWith(g+' / '))
const treeKey='microel.openCategories'
let expanded=new Set()
try{expanded=new Set(JSON.parse(localStorage.getItem(treeKey)||'[]'))}catch{}
function menu(g,title,k,depth=0){
 const classes=[group===g?'chosen':'',depth?'sub':'',depth>1?'nested':''].join(' ')
 return '<button data-group="'+esc(g)+'" class="'+classes+'">'+icon(k)+'<span>'+esc(title)+'</span><small>'+parts.filter(p=>belongs(p,g)).length+'</small></button>'
}
function setBranch(button,open){
 const root=button.previousElementSibling.dataset.group
 if(open)expanded.add(root)
 else expanded.delete(root)
 button.setAttribute('aria-expanded',String(open))
 button.setAttribute('aria-label',(open?'Свернуть ':'Развернуть ')+root)
 button.parentElement.nextElementSibling.hidden=!open
}
function rememberTree(){
 try{localStorage.setItem(treeKey,JSON.stringify([...expanded]))}catch{}
}
function selectGroup(button){
 group=button.dataset.group
 if(button.nextElementSibling?.matches('.toggle')){
   setBranch(button.nextElementSibling,true)
   rememberTree()
 }
 side.querySelectorAll('[data-group]').forEach(b=>b.classList.toggle('chosen',b===button))
 show()
 const tools=$('#layout section .tools')
 if(tools.getBoundingClientRect().top<0)$('#layout').scrollIntoView({block:'start'})
}
function render(){
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',+b.dataset.tab===tab))
 $('h1').textContent=['Компоненты','Места хранения','Журнал операций','Фото на разбор'][tab]
 $('#layout').className=tab>=2?'history':''
 q.placeholder=tab===3?'Поиск по месту хранения, номеру или заметке…':tab===2?'Поиск по компоненту или проекту…':'Поиск по названию, маркировке, параметрам…'
 let html=menu('','Все компоненты','box')
 if(tab===1){
   html+=[...new Set(parts.map(locationName))].sort().map(g=>menu(g,g,'pin')).join('')
 }else{
   const all=categories()
   function branch(parent='',depth=0){
     return all.filter(g=>g.split(' / ').slice(0,-1).join(' / ')===parent).map(g=>{
       const label=menu(g,g.split(' / ').at(-1),cats.get(g)||(depth?'arrow':'folder'),depth)
       const children=branch(g,depth+1)
       if(depth||!children)return label+children
       const id='children-'+all.indexOf(g)
       return '<div class="root">'+label+'<button class="toggle" aria-controls="'+id+'">'+icon('arrow')+'</button></div><div class="children" id="'+id+'">'+children+'</div>'
     }).join('')
   }
   html+='<div class="treeHead"><h4>Категории</h4><button id="foldAll">Свернуть все</button></div>'+branch()+'<hr>'+menu('?','Нужно уточнить','help')
 }
 side.innerHTML=html
 side.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>selectGroup(b))
 const toggles=side.querySelectorAll('.toggle')
 for(const b of toggles){
   setBranch(b,expanded.has(b.previousElementSibling.dataset.group))
   b.onclick=()=>{
     setBranch(b,b.getAttribute('aria-expanded')!=='true')
     rememberTree()
   }
 }
 if($('#foldAll'))$('#foldAll').onclick=()=>{
   for(const b of toggles)setBranch(b,false)
   rememberTree()
   side.scrollTop=0
 }
 show()
}
function show(){
 const words=q.value.trim().toLowerCase().split(/\s+/)
 const match=p=>words.every(w=>Object.values(p).join(' ').toLowerCase().includes(w))
 if(tab===3)return showQueue(queue.filter(match))
 const rows=tab===2?logs.filter(match):parts.filter(p=>belongs(p,group)&&match(p)&&({'':true,yes:p.qty>0,low:p.qty<=p.minimum,zero:!p.qty})[filter.value])
 results.className=tab===2?'logs':list?'rows':'cards'
 if(!rows.length){
   const empty=!parts.length&&tab!==2&&!group&&!q.value&&!filter.value
   results.innerHTML='<div class="empty"><img src="/board.svg" alt=""><h2>'+(empty?'Каталог пока пуст':tab===2&&!logs.length?'Операций пока нет':'Ничего не найдено')+'</h2><p>'+(empty?'Добавьте первый компонент вручную или отправьте фото в чат Codex для распознавания.':tab===2&&!logs.length?'Здесь появится история изменений остатков.':'Попробуйте другой запрос или сбросьте фильтры.')+'</p>'+(empty?'<button class="soft">'+icon('plus')+'Добавить компонент</button>':parts.length?'<button class="soft">Сбросить фильтры</button>':'')+'</div>'
   if($('.empty button'))$('.empty button').onclick=empty?()=>edit():reset
   return
 }
 results.innerHTML=rows.map(p=>tab===2?
 '<button data-id="'+p.part+'"><small>'+new Date(p.time.replace(' ','T')+'Z').toLocaleString('ru')+'</small><b>'+esc(p.name)+'</b><span>'+esc(p.reason)+'</span><b>'+(p.delta>0?'+':'')+p.delta+' → '+p.balance+' шт.</b></button>':
 '<button data-id="'+p.id+'"><div class="pic">'+(p.photoUrl?'<img loading="lazy" src="'+p.photoUrl+'" alt="">':icon(cats.get(p.category.split(' / ')[0])||'chip'))+'</div><div class="info"><small>'+esc(p.category)+'</small><b>'+esc(p.name)+'</b><span>'+esc(p.marking)+'</span><span>'+icon('pin')+esc(locationName(p))+'</span></div><div class="badges">'+(p.uncertain?'<em>Уточнить</em>':'')+'<em class="'+(p.qty<=p.minimum?'':'good')+'">'+p.qty+' шт.</em></div></button>').join('')
 results.querySelectorAll('button').forEach(b=>b.onclick=()=>detail(parts.find(p=>p.id===+b.dataset.id)))
}
q.oninput=filter.onchange=show
document.onkeydown=e=>{if(!dialog.open&&e.key==='/'&&document.activeElement!==q){e.preventDefault();q.focus()}}
for(const b of [$('#grid'),$('#list')])b.onclick=()=>{
 list=b.id==='list';$('#grid').classList.toggle('chosen',!list);$('#list').classList.toggle('chosen',list);show()
}
function modal(title,html){
 dialog.innerHTML='<div class="heading"><h2>'+esc(title)+'</h2><button aria-label="Закрыть" id="close">'+icon('x')+'</button></div><div id="error" hidden></div>'+html
 $('#close').onclick=()=>dialog.close()
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}
const fields={description:'Для чего нужен',specs:'Параметры',circuit:'Схема и подключение',code:'Пример кода',notes:'Заметки'}
function detail(p){
 if(!p)return refresh()
 modal(p.name,'<small>#'+p.id+' · '+esc(p.category)+'</small> '+(p.uncertain?'<em>Нужно уточнить</em>':'')+(p.photoUrl?'<img class="large" src="'+p.photoUrl+'" alt="Фото компонента">':'')+
 '<p>'+esc(p.marking)+'</p><p>'+icon('pin')+' '+esc(locationName(p))+'</p><div class="stock"><b>'+p.qty+' шт.</b> · минимум '+p.minimum+'<div class="pair"><button id="out" '+(!p.qty?'disabled':'')+'>'+icon('minus')+'Списать</button><button id="in">'+icon('plus')+'Пополнить</button></div></div>'+
 Object.entries(fields).map(([k,v])=>p[k]?'<h3>'+v+'</h3><pre>'+esc(p[k])+'</pre>':'').join('')+
 (p.datasheet?'<a target="_blank" rel="noopener noreferrer" href="'+esc(p.datasheet)+'">Открыть даташит ↗</a>':'')+'<footer><button class="blue" id="edit">Редактировать</button></footer>')
 $('#edit').onclick=()=>edit(p)
 for(const sign of [-1,1])$(sign<0?'#out':'#in').onclick=()=>{
   modal((sign<0?'Списать · ':'Пополнить · ')+p.name,'<form><p>В наличии '+p.qty+' шт.</p><label>Количество<input type="number" min="1" max="'+(sign<0?p.qty:1e9)+'" required value="1" name="amount"></label><label>Проект или причина<input name="reason" maxlength="300" placeholder="Например, Макет"></label><footer><button class="blue">'+(sign<0?'Списать':'Пополнить')+'</button></footer></form>')
   const key=crypto.randomUUID()
   submit(async b=>request('stock','POST',{items:[{id:p.id,delta:sign*Number(b.amount)}],reason:b.reason},key))
 }
}
function submit(action){
 $('form').onsubmit=async e=>{
   e.preventDefault()
   const btn=$('form button.blue')
   btn.disabled=true
   try{
     await action(Object.fromEntries(new FormData(e.target)))
     dialog.close();await refresh();toast('Сохранено')
   }catch(err){toast(err.message)}finally{btn.disabled=false}
 }
}
function edit(p={},source=null){
 const input=(k,name,hint='',attrs='')=>'<label>'+name+'<input name="'+k+'" value="'+esc(p[k]??'')+'" placeholder="'+hint+'" '+attrs+'></label>'
 const options=arr=>arr.map(v=>'<option value="'+esc(v)+'"></option>').join('')
 const num='type="number" min="0" max="1000000000" required'
 p={qty:1,minimum:0,category:tab===0&&group!=='?'?group:'',location:tab===1&&group!=='Без места'?group:'',...p}
 modal(p.id?'Изменить компонент':'Новый компонент','<form>'+(source?gallery(source):'')+input('name','Название *','Например, модуль ESP32','required maxlength="250" autofocus')+
 '<div class="pair">'+input('category','Категория','Датчики / Температура','list="cats"')+input('marking','Маркировка','Текст на корпусе')+'</div><datalist id="cats">'+options(categories())+'</datalist>'+
 '<label>Где хранится<select id="storage" aria-label="Место хранения"></select></label><input name="location" maxlength="250" placeholder="Название нового места" aria-label="Новое место хранения" hidden><div class="pair">'+input('qty','Количество, шт.','',num)+input('minimum','Докупить при остатке ≤','',num)+'</div>'+
 '<label><input type="checkbox" name="uncertain" '+(p.uncertain?'checked':'')+'> Нужно уточнить модель или количество</label>'+(source?'': '<label>Фото до 6 МБ<input type="file" name="file" accept="image/png,image/jpeg,image/webp"></label>')+(p.photoUrl?'<label><input type="checkbox" name="remove"> Убрать фото</label>':'')+
 '<details><summary>Параметры, даташит, схема и код</summary>'+input('datasheet','Ссылка на даташит','https://…','type="url"')+Object.entries(fields).map(([k,v])=>'<label>'+v+'<textarea rows="3" name="'+k+'">'+esc(p[k])+'</textarea></label>').join('')+'</details><footer><button class="blue">Сохранить</button></footer></form>')
 const locations=[...new Set([...parts,...queue,p].map(x=>x.location).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}))
 const storage=$('#storage'),place=$('[name=location]')
 storage.replaceChildren(new Option('Без места',''),...locations.map((v,i)=>new Option(v,String(i))),new Option('＋ Новое место…','new'))
 storage.value=p.location?String(locations.indexOf(p.location)):''
 storage.onchange=()=>{
   place.required=storage.value==='new'
   place.hidden=!place.required
   if(place.required)place.focus()
 }
 submit(async b=>{
   const {file,remove,...data}=b
   data.location=storage.value==='new'?place.value.trim():storage.value===''?'':locations[Number(storage.value)]
   if(storage.value==='new'&&!data.location)throw Error('Укажите место хранения')
   if(file?.size>6*1024*1024)throw Error('Выберите фото до 6 МБ')
   if(file?.size)data.photo=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(file)})
   else if(remove)data.photo=null
   await request(source?'queue/'+source.id+'/resolve':p.id?'parts/'+p.id:'parts',p.id?'PATCH':'POST',{...data,qty:+b.qty,minimum:+b.minimum,uncertain:!!b.uncertain,version:p.version})
   if(!p.id){tab=0;reset()}
 })
}
$('#add').onclick=()=>edit()
window.addEventListener('focus',refresh)
refresh()

function gallery(entry){
 return '<div class="shots">'+entry.photos.map((src,i)=>'<a target="_blank" rel="noopener" href="'+src+'"><img src="'+src+'" alt="Ракурс '+(i+1)+'"></a>').join('')+'</div>'
}
function showQueue(rows){
 results.className='cards'
 if(!rows.length){
   results.innerHTML='<div class="empty"><img src="/board.svg" alt=""><h2>'+(queue.length?'Ничего не найдено':'Очередь пуста')+'</h2><p>'+(queue.length?'Измените запрос.':'Откройте QR-код, снимите детали телефоном и попросите Codex разобрать очередь.')+'</p><button class="soft">'+icon('qr')+'Подключить телефон</button></div>'
   $('.empty button').onclick=pair
   return
 }
 results.innerHTML=rows.map(e=>'<button data-batch="'+e.id+'"><div class="pic"><img loading="lazy" src="'+e.photos[0]+'" alt=""></div><div class="info"><small>№'+e.id+' · '+new Date(e.time.replace(' ','T')+'Z').toLocaleString('ru')+'</small><b>'+esc(locationName(e))+'</b><span>'+esc(e.notes)+'</span></div><div class="badges">'+(e.mode==='bulk'?'<em>Россыпью</em>':'<em class="good">'+e.qty+' шт.</em>')+'<small>Кадров '+e.total+'</small></div></button>').join('')
 results.querySelectorAll('button').forEach(btn=>btn.onclick=()=>{
   const e=rows.find(r=>r.id===+btn.dataset.batch)
   const bulk=e.mode==='bulk'
   modal((bulk?'Россыпью · №':'Позиция №')+e.id,gallery(e)+'<p>'+esc(locationName(e))+(bulk?'':' · '+e.qty+' шт.')+'</p><pre>'+esc(e.notes)+'</pre><small>Попросите Codex разобрать очередь или внесите детали вручную. Нажмите на кадр, чтобы увеличить.</small><footer><button id="dismiss">Убрать из очереди</button><button id="convert" class="blue">'+(bulk?'Разобрать вручную':'Создать карточку')+'</button></footer>')
   $('#convert').onclick=()=>bulk?splitBatch(e):edit({location:e.location,notes:e.notes,qty:e.qty},e)
   $('#dismiss').onclick=async()=>{
     if(!confirm('Убрать позицию из очереди без изменения остатков?'))return
     try{await request('queue/'+e.id+'/dismiss','POST',{});dialog.close();refresh()}catch(err){toast(err.message)}
   }
 })
}
async function pair(){
 modal('Съёмка с телефона','<p id="waiting">Проверяю домашнюю сеть…</p>')
 const marker=$('#waiting')
 try{
   const info=await request('mobile/start','POST',{})
   if(!marker.isConnected||!dialog.open)return
   modal('Съёмка с телефона','<p>Подключите телефон к домашнему Wi-Fi и наведите камеру на QR-код.</p><img class="qr" alt="Код для подключения телефона" src="'+info.qr+'"><div class="caption">'+esc(info.host)+' · до '+new Date(info.expires).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})+'</div><p>Выберите место хранения. Для разных деталей на одном снимке включите «Россыпью». Место сохранится для следующих отправок.</p><small>Приём по HTTP без шифрования. Используйте только доверенную сеть. Закрытие окна оставит приём включённым.</small><footer><button id="stop">Завершить приём</button><button class="blue" id="goQueue">В очередь</button></footer>')
   $('#goQueue').onclick=()=>{dialog.close();$('[data-tab="3"]').click()}
   $('#stop').onclick=async()=>{
     try{await request('mobile/stop','POST',{});dialog.close();toast('Приём завершён');refresh()}catch(e){toast(e.message)}
   }
 }catch(e){if(marker.isConnected)marker.textContent=e.message}
}
$('#pairPhone').onclick=pair
setInterval(async()=>{
 if(document.hidden)return
 try{
   const latest=await request('queue')
   $('#pending').textContent=latest.length
   if(!dialog.open&&tab===3&&queue.map(x=>x.id).join()!==latest.map(x=>x.id).join()){
     queue=latest;show()
   }
 }catch{}
},5000)


function splitBatch(entry){
 modal('Россыпью · №'+entry.id,gallery(entry)+'<p>'+esc(locationName(entry))+'</p><pre>'+esc(entry.notes)+'</pre><form><small>По одной строке на каждый номинал. Пополнять можно карточки из того же места.</small><div id="lines"></div><button type="button" id="another" class="soft">＋ Ещё позиция</button><footer><button class="blue">Сохранить всё</button></footer></form>')
 const lines=$('#lines')
 const available=parts.filter(p=>p.location===entry.location)
 const add=()=>{
   const row=document.createElement('fieldset')
   row.className='batchLine'
   row.innerHTML='<div class="pair"><select aria-label="Карточка"><option value="">Новая карточка</option>'+
     available.map(p=>'<option value="'+p.id+'">Пополнить №'+p.id+' · '+esc(p.name)+' ('+p.qty+')</option>').join('')+
     '</select><button type="button" aria-label="Удалить строку">'+icon('x')+'</button></div>'+
     '<input name="name" placeholder="Название или номинал" aria-label="Название" required maxlength="250"><input name="category" placeholder="Категория" aria-label="Категория" maxlength="250">'+
     '<div class="pair"><label>Штук<input name="qty" type="number" min="1" max="1000000000" required></label><label><input name="uncertain" type="checkbox"> Уточнить</label></div>'
   const select=row.querySelector('select')
   select.onchange=()=>{
     for(const el of row.querySelectorAll('[name=name],[name=category],[name=uncertain]')){
       el.disabled=!!select.value
       const target=el.closest('label')||el
       target.hidden=el.disabled
     }
   }
   row.querySelector('button').onclick=()=>{if(lines.children.length>1)row.remove();else toast('Нужна хотя бы одна позиция')}
   lines.append(row)
   row.querySelector('[name=name]').focus()
 }
 $('#another').onclick=add
 add()
 submit(async()=>{
   const items=[...lines.children].map(({elements:f})=>{
     const qty=Number(f.qty.value)
     const old=available.find(p=>p.id===Number(f[0].value))
     if(old)return {existingId:old.id,version:old.version,restock:true,qty}
     return {name:f.namedItem('name').value,category:f.category.value,qty,uncertain:f.uncertain.checked}
   })
   await request('queue/'+entry.id+'/resolve','POST',{items})
 })
}
