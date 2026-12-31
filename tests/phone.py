# Run from the project directory with uv run --with playwright --with pillow --with zxing-cpp python tests/phone.py
from playwright.sync_api import sync_playwright
from subprocess import Popen, PIPE
from PIL import Image
import zxingcpp,base64,io
cmd="""import {service} from './server.mjs';const s=service(':memory:',{address:async()=>({address:'127.0.0.1',netmask:'255.0.0.0'}),port:0});s.listen(0,'127.0.0.1',()=>console.log(s.address().port))"""
node=Popen(['node','--input-type=module','-e',cmd],stdout=PIPE)
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(channel='msedge',headless=True)
  d=browser.new_page(viewport={'width':1280,'height':860})
  m=browser.new_page(viewport={'width':375,'height':812},is_mobile=True,has_touch=True)
  for p in [d,m]:
   p.set_default_timeout(5000)
   p.on('pageerror',lambda e:print('ERROR',e))
  d.goto('http://127.0.0.1:'+node.stdout.readline().decode().strip(),wait_until='networkidle')
  d.click('#pairPhone')
  qr=base64.b64decode(d.locator('img.qr').get_attribute('src').split(',')[1])
  link=zxingcpp.read_barcode(Image.open(io.BytesIO(qr)).convert('RGB')).text
  print('QR decoded')
  m.goto(link,wait_until='networkidle')
  m.wait_for_selector('.live')
  assert m.evaluate('document.documentElement.scrollWidth')==375
  assert m.locator('#storage:invalid').count()==1
  m.select_option('#storage','new')
  m.fill('#place','Ящик A')
  m.click('#more')
  m.fill('#notes','Ячейка 4')
  img={'name':'test.gif','mimeType':'image/gif','buffer':qr}
  m.set_input_files('#gallery',[img,img])
  m.wait_for_selector('#send:enabled')
  m.click('#send')
  m.wait_for_selector('text=№1 в очереди')
  assert m.locator('#storage option:checked').inner_text()=='Ящик A' and m.input_value('#qty')=='1'
  assert m.input_value('#notes')==''
  m.set_input_files('#camera',img)
  m.click('#send')
  m.wait_for_selector('text=№2 в очереди')
  assert m.input_value('#place')==''
  host=link.split('/#')[0]
  auth={'Authorization':'Bearer '+link.split('#')[1]}
  assert m.request.get(host+'/api/backup',headers=auth).status==404
  assert m.request.get(host+'/session').status==403
  assert m.request.post(host+'/api/stock',headers=auth,data={}).status==404
  d.click('#goQueue')
  d.click('[data-batch="1"]')
  assert d.locator('.shots img').count()==2
  d.click('#convert')
  d.fill('[name=name]','Тест')
  d.click('form button.blue')
  d.wait_for_selector('button[data-id] .info b')
  assert 'Тест' in d.locator('.cards').inner_text() and '2 шт.' in d.locator('.cards').inner_text()
  print(d.locator('.cards').inner_text())
  assert d.locator('.pic img').evaluate('(i)=>i.naturalWidth')>0
  m.reload(wait_until="networkidle")
  m.wait_for_selector('.live')
  assert m.locator('#storage option:checked').inner_text()=='Ящик A'
  m.click('#bulk')
  assert not m.is_visible('#qty')
  m.set_input_files('#gallery',[img,img])
  m.wait_for_selector('#send:enabled')
  m.click('#send')
  m.wait_for_selector('text=№3 в очереди')
  assert m.input_value('#storage')!=''
  base=d.url+'api/'
  batch=d.request.get(base+'queue').json()[0]
  assert batch['mode']=='bulk' and batch['qty']==None
  endpoint=base+'queue/3/resolve'
  assert d.request.post(endpoint,data={'items':[{'name':'rollback','qty':9},{'qty':0}]}).status==400
  assert len(d.request.get(base+'parts').json())==1
  d.click('[data-tab="3"]')
  d.click('[data-batch="3"]')
  d.click('#convert')
  d.fill('[name=name]','10 кОм')
  d.fill('[name=qty]','5')
  d.click('#another')
  d.locator('#lines select').last.select_option('1')
  d.locator('#lines [name=qty]').last.fill('4')
  d.click('form button.blue')
  d.wait_for_selector('dialog',state='hidden')
  a=d.request.get(base+'parts').json()
  print([(x['name'],x['qty'],x['location']) for x in a])
  assert [x['qty'] for x in a]==[5,6]
  assert d.request.get(d.url.rstrip('/')+a[0]['photoUrl']).status==200
  assert d.request.post(endpoint,data={'items':[{'name':'dup','qty':9}]}).status==409
  d.click('[data-tab="0"]')
  d.click('[data-id="2"]')
  d.click('#edit')
  assert d.locator('#storage option:checked').inner_text()=='Ящик A'
  d.select_option('#storage','new')
  d.fill('[name=location]','Новый ящик')
  d.click('form button.blue')
  d.wait_for_selector('text=Новый ящик')
  archive=d.request.get(base+'queue?state=resolved').json()
  assert [item['added'] for item in archive[0]['result']]==[5,4]
  d.click('#pairPhone')
  d.click('#stop')
  d.wait_for_selector('text=Приём завершён')
  browser.close()
  print('OK')
finally:
 node.terminate()
 node.wait()
