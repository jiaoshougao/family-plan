"""Run with Python Playwright and Chromium. Browser is real; hosted API/Auth is mocked."""
import json
import base64
from uuid import uuid4
from datetime import datetime, timezone
import os
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect

DOCS=Path(__file__).resolve().parents[1]/'docs'
FAMILY='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
USER_A='11111111-1111-4111-8111-111111111111'
USER_B='22222222-2222-4222-8222-222222222222'
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
store={}
pictures={}
push_calls=[]
inbox={USER_A:[],USER_B:[]}
preferences={}
def mock(route):
 rq=route.request
 u=urlparse(rq.url)
 path=u.path
 q={k:v[0] for k,v in parse_qs(u.query).items()}
 who=rq.headers.get('authorization','').removeprefix('Bearer ')
 if who=='x.y.z':who=USER_A
 cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'*'}
 def reply(body,status=200):route.fulfill(status=status,headers=cors,json=body)
 def can(r):return r['family_id']==FAMILY and (not r['private'] or r['author_id']==who)
 if rq.method=='OPTIONS':return route.fulfill(status=204,headers=cors)
 if path=='/auth/v1/token':
  credentials=rq.post_data_json
  uid=USER_A if credentials.get('email')=='a@example.test' or credentials.get('refresh_token')==USER_A else USER_B
  return reply({'user':{'id':uid,'email':('a' if uid==USER_A else 'b')+'@example.test'},'expires_at':5000000000,'access_token':uid,'refresh_token':uid})
 if who not in (USER_A,USER_B):return reply([],401)
 if path=='/auth/v1/user':
  if rq.method=='PUT':assert len(rq.post_data_json['password'])>=12
  return reply({'id':who,'email':('a' if who==USER_A else 'b')+'@example.test'})
 if path=='/auth/v1/logout':return route.fulfill(status=204,headers=cors)
 if path=='/functions/v1/family-push':
  data=rq.post_data_json
  push_calls.append(data['action'])
  if data['action']=='config':return reply({'vapidPublicKey':base64.urlsafe_b64encode(bytes([4]+[1]*64)).decode().rstrip('=')})
  if data['action']=='test' and push_calls.count('test')>1:return reply({},429)
  return reply({'ok':True})
 if path.endswith('happiness_notice_unread'):return reply(sum(n['read_at'] is None for n in inbox[who]))
 if path.endswith('happiness_notice_preferences'):
  if rq.method=='POST':
   preferences[who]=rq.post_data_json
   return reply({},201)
  return reply([preferences[who]] if who in preferences else [])
 if path.endswith('happiness_notices'):
  if rq.method=='PATCH':
   for n in inbox[who]:
    if 'id' not in q or n['id']==q['id'][3:]:n['read_at']=rq.post_data_json['read_at']
   return reply({})
  return reply(list(reversed(inbox[who])))
 def note(row,verb):
  if row['private'] or row.get('origin')=='legacy_v1':return
  peer=USER_B if who==USER_A else USER_A
  category={'expense':'fund','activity':'plans','wish':'wishes','event':'care','photo':'album','month':'checkin','year':'plans','anniversary':'dates'}[row['kind']]
  inbox[peer].append(dict(id=str(uuid4()),actor_id=who,entry_id=row['id'],category=category,verb=verb,items=1,milestone=None,created_at=datetime.now(timezone.utc).isoformat(),read_at=None))
 if path.endswith('happiness_actor_labels'):return reply([{'user_id':USER_A,'nickname':'合成甲'},{'user_id':USER_B,'nickname':'合成乙'}])
 if path.endswith('happiness_members'):return reply([{'family_id':FAMILY,'user_id':who,'slot':1 if who==USER_A else 2}])
 if path.endswith('happiness_families'):return reply([{'id':FAMILY,'label':'测试小家'}])
 if path.endswith('happiness_entries'):
  if rq.method=='GET':
   after=q.get('id','gt.')[3:]
   return reply([v for k,v in sorted(store.items()) if k>after and can(v)])
  if rq.method=='POST':
   row=rq.post_data_json
   row=dict({'plan_month':None,'record_date':None,'private':False,'amount_cents':0,'author_id':who,'last_editor_id':who,'origin':'manual','rev':1,'updated_at':datetime.now(timezone.utc).isoformat()},**row)
   if row['id'] in store:return reply({'code':'23505'},409)
   store[row['id']]=row
   note(row,'created')
   return reply([row],201)
  row=store.get(q['id'][3:])
  if not row or not can(row) or row['rev']!=int(q['rev'][3:]):return reply([])
  if rq.method=='PATCH':row.update(rq.post_data_json);row['rev']+=1;row['last_editor_id']=who;row['updated_at']=datetime.now(timezone.utc).isoformat();note(row,'edited');return reply([row])
  if rq.method=='DELETE':return reply([store.pop(row['id'])])
 if path.startswith('/storage/v1/object'):
  prefix=path.split('happiness-family-photos',1)[1].lstrip('/')
  if rq.method=='POST':pictures[prefix]=rq.post_data_buffer;return reply({'Key':prefix})
  if rq.method=='GET' and prefix in pictures:return route.fulfill(status=200,headers=cors,content_type='image/png',body=pictures[prefix])
  if rq.method=='DELETE':
   for p in rq.post_data_json['prefixes']:pictures.pop(p,None)
   return reply([])
 return reply({'error':'unhandled route'},404)

def main():
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(DOCS)))
 Thread(target=server.serve_forever,daemon=True).start()
 base=f'http://127.0.0.1:{server.server_port}/'
 chromium=os.getenv('CHROMIUM_PATH','/usr/bin/chromium')
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=chromium,args=['--no-sandbox'])
  manifest=browser.new_page()
  manifest.route(base+'config.js',lambda r:r.fulfill(status=200,content_type='text/javascript',body="export const config={url:'',publishableKey:''};"))
  manifest.goto(base)
  expect(manifest.locator('#status')).to_contain_text('尚未接入')
  manifest.wait_for_function("navigator.serviceWorker.getRegistration().then(r=>r?.active?.state==='activated')")
  assert 'happiness-public-shell-v16notice2b' in manifest.evaluate('caches.keys()')
  manifest.close()
  pages=[]
  errors=[]
  for who,size in [('a',{'width':1366,'height':920}),('b',{'width':440,'height':956})]:
   ctx=browser.new_context(viewport=size,accept_downloads=True,service_workers='block',reduced_motion='reduce')
   ctx.add_init_script('''(() => {
     window.PushManager = function () {};
     window.Notification = { requestPermission: async () => 'granted' };
     let live = null;
     navigator.serviceWorker.getRegistration = async () => ({active: true,pushManager: {
       getSubscription: async () => live,
       subscribe: async (options) => {
         if (options.applicationServerKey.length !== 65) throw Error('invalid key size');
         live = {endpoint: 'https://test.invalid/abc',toJSON: () => ({endpoint: 'https://test.invalid/abc',keys:{}}),unsubscribe: async () => {live=null;return true;}};
         return live;
       }
     }});
   })();''')
   ctx.route(base+'config.js',lambda r:r.fulfill(status=200,content_type='text/javascript',body="export const config={url:'https://fake.supabase.co',publishableKey:'sb_publishable_test'};"))
   ctx.route('https://fake.supabase.co/**',mock)
   page=ctx.new_page();pages.append(page)
   page.on('pageerror',lambda er:errors.append(str(er)))
   page.on('dialog',lambda d:d.accept())
   page.goto(base)
   page.get_by_label('邮箱').fill(who+'@example.test')
   page.get_by_label('密码',exact=True).fill('synthetic-example')
   page.get_by_role('button',name='登录小家').click()
   expect(page.get_by_text('测试小家')).to_be_visible()
   expect(page.get_by_text('年度剩余预算',exact=True)).to_be_visible()
   expected='合成甲' if who=='a' else '合成乙'
   expect(page.locator('#profile')).to_have_text(expected)
   assert page.locator('.bottom-nav button').all_inner_texts()==['首页','待办','记录','我的']
   if who=='b':assert page.locator('.bottom-nav').evaluate('(n)=>getComputedStyle(n).position')=='fixed'
   expect(page.locator('#status')).to_have_text('已同步。')
   assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
   shortcuts=page.locator('#home-overview')
   assert page.locator('#home-shortcuts button').count()==9
   assert page.locator('#subnav').count()==0
   cases=[('管理预算','全年余额'),('计划与打卡','陪伴打卡'),('沟通与关怀','沟通与关怀'),
          ('出游与惊喜','约会、出游与惊喜'),('秘密惊喜','只属于自己的惊喜'),('幸福基金','支出明细'),
          ('心愿清单','心愿清单'),('生日与纪念日','生日与纪念日'),('幸福相册','幸福相册'),
          ('年度幸福报告',r'年幸福回顾'),('备份与迁移','历史备份与迁移'),('账号与设置',expected)]
   from re import compile
   for shortcut,heading in cases:
    button=shortcuts.get_by_role('button',name=shortcut,exact=False)
    expect(button).to_be_visible()
    button.click()
    expect(page.locator('#feature-area')).to_be_visible()
    body=page.locator('#profile-panel' if shortcut=='账号与设置' else '#content')
    expect(body.get_by_role('heading',name=compile(heading))).to_be_visible()
    expect(page.locator('#home-overview')).to_be_hidden()
    assert page.url==base
    page.locator('#close-feature').click()
    expect(page.locator('#feature-area')).to_be_hidden()

  a,b=pages
  def open_record(page,title):
   summary=page.locator('#content .log-card summary').filter(has_text=title)
   if summary.locator('..').get_attribute('open') is None:summary.click()
   return summary.locator('..')

  b.set_viewport_size({'width':320,'height':690})
  assert b.evaluate('document.documentElement.scrollWidth <= innerWidth')
  assert b.locator('#home-shortcuts').evaluate('(n)=>getComputedStyle(n).gridTemplateColumns.split(" ").length')==2
  assert b.locator('.bottom-nav').evaluate('(n)=>getComputedStyle(n).position')=='fixed'
  assert b.locator('#home-shortcuts button').first.evaluate('(n)=>getComputedStyle(n).transitionDuration')=='0s'
  b.locator('#profile').focus()
  b.keyboard.press('Shift+Tab')
  assert b.locator('#header-reminders').evaluate('(n)=>document.activeElement===n&&getComputedStyle(n).outlineStyle==="solid"')
  b.set_viewport_size({'width':440,'height':956})
  onboarding=browser.new_context(service_workers='block')
  onboarding.route(base+'config.js',lambda r:r.fulfill(status=200,content_type='text/javascript',body="export const config={url:'https://fake.supabase.co',publishableKey:'sb_publishable_test'};"))
  onboarding.route('https://fake.supabase.co/**',mock)
  page=onboarding.new_page()
  page.goto(base+'#access_token=x.y.z&refresh_token=pretend-token&type=invite&token_type=bearer')
  expect(page.get_by_text('正在为 a@example.test 设置密码',exact=False)).to_be_visible()
  assert '#' not in page.url
  page.locator('#initial-password [name=password]').fill('pretend-initial-password')
  page.locator('#initial-password [name=confirm]').fill('pretend-initial-password')
  page.get_by_role('button',name='设置密码',exact=True).click()
  expect(page.get_by_label('邮箱')).to_be_visible()
  onboarding.close()
  def nav(page,label):
   home_tiles={'幸福基金','沟通与关怀','幸福相册','管理预算','计划与打卡','出游与惊喜','秘密惊喜','备份与迁移'}
   if label in home_tiles:
    if page.locator('#home-overview').is_hidden():page.locator('nav [data-view=home]').click()
    page.locator('#home-overview').get_by_role('button',name=label,exact=False).click()
   else:page.get_by_role('button',name=label,exact=True).click()
  nav(a,'记一笔支出')
  a.get_by_label('实际金额（元）').fill('128.10')
  a.get_by_label('备注').fill('测试差旅支出')
  a.get_by_role('button',name='保存',exact=True).click()
  expect(a.locator('#status')).to_have_text('已保存到云端。')
  expect(a.locator('#content').get_by_text('¥19,871.9',exact=True)).to_be_visible()
  nav(b,'幸福基金')
  expect(b.locator('#content .log-card summary').filter(has_text='测试差旅支出')).to_be_visible(timeout=18000)
  open_record(b,'测试差旅支出')
  b.get_by_role('button',name='编辑',exact=True).click()
  b.get_by_label('实际金额（元）').fill('128.30')
  b.get_by_role('button',name='保存修改',exact=True).click()
  expect(b.locator('#content').get_by_text('¥19,871.7',exact=True)).to_be_visible()
  nav(a,'同步')
  expect(a.locator('#content').get_by_text('¥19,871.7',exact=True)).to_be_visible()
  open_record(a,'测试差旅支出')
  expect(a.get_by_text('创建：合成甲',exact=True)).to_be_visible()
  expect(a.get_by_text('最近编辑：合成乙',exact=True)).to_be_visible()
  nav(a,'首页')
  nav(a,'安排约会')
  expect(a.get_by_label('活动类型')).to_have_value('夫妻约会')
  a.get_by_label('具体安排').fill('仅本人可见的合成惊喜')
  a.get_by_label('仅自己可见',exact=True).check()
  nav(a,'保存')
  expect(a.locator('#content').get_by_text('仅本人可见的合成惊喜',exact=True).filter(visible=True)).to_be_visible()
  nav(b,'出游与惊喜');nav(b,'同步')
  expect(b.locator('#status')).to_have_text('已同步。')
  expect(b.get_by_text('仅本人可见的合成惊喜',exact=True)).to_have_count(0)
  expect(a.locator('#reminder-badge')).to_be_visible()
  nav(a,'秘密惊喜')
  a.locator('[data-entry-new=activity]').click()
  expect(a.get_by_label('活动类型')).to_have_value('日常小惊喜')
  expect(a.get_by_label('仅自己可见',exact=True)).to_have_count(0)
  a.get_by_label('具体安排').fill('独立秘密入口的合成惊喜')
  nav(a,'保存')
  expect(a.locator('#content .log-card summary').filter(has_text='独立秘密入口的合成惊喜')).to_be_visible()
  nav(a,'记录')
  a.locator('#content [data-go=journal]').click()
  expect(a.locator('#feature-title')).to_have_text('幸福记录')
  expect(a.locator('#content .log-month')).to_have_count(1)
  a.locator('[data-journal-filter=private]').click()
  expect(a.locator('#content .log-card')).to_have_count(2)
  assert a.locator('#content details[open]').count()==0
  open_record(a,'独立秘密入口的合成惊喜')
  expect(a.locator('#content .log-card details[open]')).to_have_count(1)
  a.get_by_role('button',name='去原模块查看或编辑').click()
  expect(a.locator('#content article:focus details')).to_have_attribute('open','')
  nav(b,'记录')
  b.locator('#content [data-go=journal]').click()
  b.locator('[data-journal-filter=private]').click()
  expect(b.locator('#content .log-card')).to_have_count(0)
  assert '独立秘密入口的合成惊喜' not in b.locator('#content').inner_text()
  a.locator('#header-reminders').click()
  expect(a.locator('#content').get_by_text('合成乙更新了幸福基金',exact=True)).to_be_visible()
  nav(a,'全部标为已读')
  expect(a.locator('#reminder-badge')).to_be_hidden()
  assert a.evaluate('Object.values(localStorage).every(v=>/^\\d+$/.test(v))')
  a.locator('nav [data-view=todo]').click()
  expect(a.locator('#content').get_by_text('自己的秘密惊喜',exact=True).first).to_be_visible()
  a.locator('#content').locator('li').filter(has_text='自己的秘密惊喜').first.get_by_role('button',name='查看',exact=True).click()
  expect(a.locator('article:focus')).to_be_visible()
  b.locator('#header-reminders').click()
  expect(b.get_by_text('仅本人可见的合成惊喜',exact=True)).to_have_count(0)
  expect(b.locator('#content').get_by_text('合成甲新增了幸福基金',exact=True)).to_be_visible()
  nav(b,'秘密惊喜')
  expect(b.get_by_text('独立秘密入口的合成惊喜',exact=True)).to_have_count(0)
  expect(b.get_by_text('更新了自己的秘密惊喜',exact=True)).to_have_count(0)
  nav(a,'幸福相册')
  a.locator('[data-entry-new=photo]').click()
  a.get_by_label('照片说明').fill('合成图标测试')
  a.locator('input[name=photo]').set_input_files(DOCS/'icon-192.png')
  a.locator('form[data-form=photo]').get_by_role('button',name='保存',exact=True).click()
  expect(a.locator('#content summary').filter(has_text='合成图标测试')).to_be_visible()
  open_record(a,'合成图标测试')
  nav(a,'查看照片')
  expect(a.get_by_role('img',name='合成图标测试')).to_be_visible()
  nav(a,'我的')
  expect(a.get_by_role('button',name='开启此设备推送',exact=True)).to_be_visible()
  a.get_by_role('checkbox',name='幸福相册',exact=True).check()
  nav(a,'保存推送偏好')
  expect(a.locator('#status')).to_have_text('已保存这个账号的手机推送偏好。')
  assert preferences[USER_A]['album'] and USER_B not in preferences
  nav(a,'开启此设备推送')
  expect(a.locator('#push-status')).to_contain_text('此设备已订阅')
  nav(a,'测试推送')
  expect(a.locator('#push-status')).to_contain_text('已请求发送测试提醒')
  nav(a,'测试推送')
  expect(a.locator('#push-status')).to_contain_text('两分钟后再试')
  nav(a,'关闭此设备推送')
  expect(a.locator('#push-status')).to_contain_text('此设备尚未开启')
  nav(a,'开启此设备推送')
  expect(a.locator('#push-status')).to_contain_text('此设备已订阅')
  nav(a,'备份与迁移')
  with a.expect_download() as dl:nav(a,'导出数据和照片')
  artifact=json.loads(Path(dl.value.path()).read_text())
  assert any(r.get('photo','').startswith('data:image/png;base64,') for r in artifact['entries'])
  assert any(r.get('private') for r in artifact['entries'])
  year=int(a.locator('#year').input_value())
  old={'version':1,'years':{str(year):{'budget':23456,'annual':[{'text':'原版第%s月计划'%m,'budget':1000,'done':m==1} for m in range(1,13)],'months':{'1':{'checks':[True],'reflection':'测试迁移回顾'}},'events':[],'money':[],'joy':[]}}}
  a.locator('input[name=backup]').set_input_files({'name':'synthetic-legacy.json','mimeType':'application/json','buffer':json.dumps(old).encode()})
  nav(a,'预检并导入')
  expect(a.locator('#status')).to_contain_text('新增 13 条')
  nav(a,'首页')
  expect(a.locator('#home-overview').get_by_text('¥23,456',exact=True)).to_be_visible()
  nav(a,'管理预算')
  expect(a.locator('#content').get_by_text('旧版导入',exact=True)).to_have_count(2)
  nav(a,'计划与打卡')
  expect(a.locator('#content').get_by_text('旧版导入',exact=True)).to_have_count(1)
  nav(a,'备份与迁移')
  a.locator('input[name=backup]').set_input_files({'name':'synthetic-legacy.json','mimeType':'application/json','buffer':json.dumps(old).encode()})
  nav(a,'预检并导入')
  expect(a.locator('#status')).to_contain_text('新增 0 条，跳过 13 条')
  nav(a,'幸福基金');open_record(a,'测试差旅支出');nav(a,'删除')
  expect(a.get_by_text('测试差旅支出')).to_have_count(0)
  nav(b,'幸福基金');nav(b,'同步')
  expect(b.get_by_text('测试差旅支出')).to_have_count(0)
  nav(b,'我的');nav(b,'改密码')
  b.get_by_label('当前密码').fill('old-password')
  b.locator('#change-password input[name=password]').fill('a-synthetic-password')
  b.locator('#change-password input[name=confirm]').fill('a-synthetic-password')
  nav(b,'保存新密码')
  expect(b.locator('#status')).to_have_text('已修改密码，请用新密码登录。')
  expect(b.get_by_label('邮箱')).to_be_visible()
  expect(b.get_by_text('测试小家')).to_have_count(0)
  nav(a,'我的')
  nav(a,'退出')
  expect(a.locator('#status')).to_have_text('已退出。')
  assert push_calls.count('unsubscribe')==2,push_calls
  assert not errors,errors
  print('Chromium smoke passed: all 13 homepage inline features, viewports 320/440/1366, focus/reduced motion, mobile fixed nav, quick actions, nickname, authored records, reminders, legacy marker/import retry, worker registration, account security, CRUD/sync, privacy fixture, photo and backup.')
  browser.close()
 server.shutdown()

if __name__=='__main__':main()
