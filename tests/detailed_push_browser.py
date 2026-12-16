"""Checks links and per-installation preview controls with independent synthetic accounts."""
import base64, os
from http.server import ThreadingHTTPServer
from threading import Thread
from functools import partial
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect
from browser_smoke import Handler, DOCS, mock, FAMILY, USER_A, USER_B
from datetime import datetime,timezone
from uuid import uuid4

server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(DOCS)))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/'
key=base64.urlsafe_b64encode(bytes([4]+[1]*64)).decode().rstrip('=')
now=datetime.now(timezone.utc)
nid=str(uuid4()); eid=str(uuid4())
record={'id':eid,'kind':'event','family_id':FAMILY,'plan_year':now.year,'plan_month':None,'record_date':now.date().isoformat(),
 'data':{'title':'模拟关怀记录','issue':'模拟内容','level':'日常不愉快','follow':now.date().isoformat()},'amount_cents':0,
 'rev':1,'private':False,'created_at':now.isoformat(),'updated_at':now.isoformat(),'author_id':USER_B}
notice={'id':nid,'category':'care','verb':'followed','entry_id':eid,'actor_id':USER_B,'created_at':now.isoformat(),'read_at':None}
state={}; calls=[]; allow_record=True
def dispatch(route):
 r=route.request; u=urlparse(r.url); q=parse_qs(u.query)
 actor=r.headers.get('authorization','').removeprefix('Bearer ')
 headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS','Access-Control-Allow-Headers':'*'}
 def ok(value):route.fulfill(headers=headers,json=value)
 if r.method=='OPTIONS':return mock(route)
 if u.path.endswith('happiness_notices') and r.method=='GET':
  if 'id' in q:
   calls.append(('notice',actor,q['id'][0]))
   return ok([notice] if actor==USER_A and q['id']==['eq.'+nid] else [])
  return ok([]) # target not in visible top 50
 if u.path.endswith('happiness_entries') and r.method=='GET' and 'kind' in q:
  calls.append(('entry',actor,q.get('id')))
  return ok([record] if allow_record and actor==USER_A and q.get('id')==['eq.'+eid] else [])
 if u.path.endswith('family-push'):
  data=r.post_data_json; action=data.get('action')
  endpoint=data.get('endpoint'); calls.append((action,actor,endpoint))
  if action=='config':return ok({'vapidPublicKey':key})
  if action=='preview_get':return ok({'enabled':state.get((actor,endpoint),False)})
  if action=='preview_set':state[(actor,endpoint)]=data['enabled'];return ok({'enabled':data['enabled']})
 return mock(route)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 def device(label):
  ctx=b.new_context(viewport={'width':440,'height':870},service_workers='block')
  ctx.route(base+'config.js',lambda r:r.fulfill(content_type='application/javascript',body="export const config={url:'https://fake.supabase.co',publishableKey:'sb_publishable_test'}"))
  ctx.route('https://fake.supabase.co/**',dispatch)
  ctx.add_init_script(f"""window.PushManager=function(){{}};window.Notification={{}};
    navigator.serviceWorker.getRegistration=async()=>({{active:true,pushManager:{{getSubscription:async()=>({{endpoint:'https://push.test/{label}'}})}}}});
   """)
  return ctx.new_page()
 def login(page,user='a'):
  page.get_by_label('邮箱').fill(user+'@example.test')
  page.get_by_label('密码',exact=True).fill('valid-example')
  page.get_by_role('button',name='登录小家').click()
 def warm(page):
  page.evaluate("(id)=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'family-reminders',notice:id}}))",nid.replace('-',''))
 first=device('one'); errors=[];first.on('pageerror',lambda e:errors.append(str(e)))
 first.goto(base+'?view=reminders&notice='+nid.replace('-',''))
 assert not any(c[0]=='notice' for c in calls)
 login(first)
 expect(first.locator('#care-dialog')).to_be_visible()
 expect(first.locator('#care-dialog-title')).to_contain_text('模拟关怀记录')
 assert first.url==base
 first.locator('#care-close').click()
 expect(first.locator('#care-dialog')).to_be_hidden()
 first.locator('#close-feature').click()
 expect(first.locator('#feature-title')).to_have_text('消息中心')
 first.get_by_role('button',name='我的',exact=True).click()
 expect(first.locator('#push-preview')).to_be_visible()
 assert not first.locator('#push-preview-enabled').is_checked()
 first.locator('#push-preview-enabled').check()
 first.get_by_role('button',name='保存本机预览').click()
 expect(first.locator('#push-preview-state')).to_have_text('已保存：本机显示详细摘要。')
 second=device('two'); second.goto(base);login(second)
 second.get_by_role('button',name='我的',exact=True).click()
 expect(second.locator('#push-preview')).to_be_visible()
 assert not second.locator('#push-preview-enabled').is_checked()
 warm(second)
 expect(second.locator('#care-dialog')).to_be_visible()
 allow_record=False
 second.locator('#care-close').click()
 expect(second.locator('#care-dialog')).to_be_hidden()
 warm(second)
 expect(second.locator('#feature-status')).to_have_text('这条记录已不可查看。')
 outsider=device('other');outsider.goto(base+'?view=reminders&notice='+nid);login(outsider,'b')
 expect(outsider.locator('#feature-status')).to_have_text('这条消息已不可查看。')
 assert not any(c[0]=='entry' and c[1]==USER_B for c in calls)
 assert not errors,errors
 print('PASS: per-device preview opt-in; cold and warm links beyond the 50-item inbox, recipient isolation, revoked record fallback, Back, URL scrub.')
 b.close()
