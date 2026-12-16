"""Run directly with Playwright for synthetic two-account mood UI regression."""
import os
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright, expect
from browser_smoke import USER_A, USER_B, DOCS, Handler, mock

TODAY=datetime.now(ZoneInfo('Asia/Shanghai')).date().isoformat()
IDS={USER_A:'11111111-aaaa-4aaa-8aaa-111111111111',USER_B:'22222222-aaaa-4aaa-8aaa-222222222222'}
saved={}
writes=[]
photos={}

def moods(route):
 req=route.request
 rpc=req.url.rsplit('/',1)[1]
 user=req.headers.get('authorization','').removeprefix('Bearer ')
 def ok(value):
  route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*'},json=value)
 if req.method!='OPTIONS' and '/storage/v1/object/' in req.url and 'happiness-mood-photos' in req.url:
  suffix=req.url.split('happiness-mood-photos',1)[1].lstrip('/')
  if req.method=='POST':
   assert suffix.startswith(user+'/') and req.post_data_buffer.startswith(b'\xff\xd8\xff')
   photos[suffix]=req.post_data_buffer
   return ok({})
  if req.method=='DELETE':
   for suffix in req.post_data_json['prefixes']:
    if suffix.startswith(user+'/'):photos.pop(suffix,None)
   return ok([])
  linked=any(x['photo_path']==suffix and (x['author_id']==user or x['shared_at']) for x in saved.values())
  if suffix in photos and (suffix.startswith(user+'/') or linked):
   route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*','Content-Type':'image/jpeg'},body=photos[suffix]);return
  route.fulfill(status=403,headers={'Access-Control-Allow-Origin':'*'},json={});return
 if req.method!='OPTIONS' and '/rest/v1/happiness_moods?' in req.url:
  return ok([x for x in saved.values() if x['author_id']!=user and x['shared_at']])
 if not rpc.startswith('happiness_mood_') or req.method=='OPTIONS':
  return mock(route)
 other=USER_A if user==USER_B else USER_B
 args=req.post_data_json
 if rpc=='happiness_mood_get':
  mine=saved.get(user)
  peer=saved.get(other)
  focus=args.get('focus_mood')
  if peer and (not peer['shared_at'] or (focus and focus!=peer['id'])): peer=None
  return ok(dict(day=TODAY,recent=[mine] if mine else [],history=[mine] if mine and args.get('month_start')==TODAY[:7]+'-01' else [],partner=peer,focus_day=TODAY if mine and focus==mine['id'] else None))
 writes.append((user,rpc,args))
 if rpc=='happiness_mood_save_photo':
  old=saved.get(user,{}).get('photo_path')
  mine=saved[user]=dict(id=IDS[user],author_id=user,mood_day=TODAY,mood=args['mood_code'],description=args['mood_text'],shared_at='2026-12-11T11:00:00Z' if args['share_it'] else None,rev=args['expected_rev']+1,reaction=saved.get(user,{}).get('reaction'),photo_path=args['next_photo'])
  return ok({'id':mine['id'],'rev':mine['rev'],'detach_path':old if old!=args['next_photo'] else None})
 if rpc=='happiness_mood_reply':
  assert saved[other]['id']==args['mood_id'] and saved[other]['shared_at']
  saved[other]['reaction']=args['reaction_code']
  return ok(True)
 if rpc=='happiness_mood_revoke':
  assert args['mood_id']==IDS[user]
  saved[user]['shared_at']=None
  return ok(True)
 raise AssertionError(rpc)

def main():
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(DOCS)))
 Thread(target=server.serve_forever,daemon=True).start()
 base=f'http://127.0.0.1:{server.server_port}/'
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
  errs=[]
  def page(who,width):
   c=browser.new_context(viewport={'width':width,'height':820},service_workers='block',reduced_motion='reduce')
   c.route(base+'config.js',lambda r:r.fulfill(status=200,content_type='text/javascript',body="export const config={url:'https://test.supabase.co',publishableKey:'sb_publishable_test'};"))
   c.route('https://test.supabase.co/**',moods)
   p=c.new_page()
   p.on('pageerror',lambda err:errs.append(str(err)))
   p.on('dialog',lambda d:d.accept())
   p.goto(base)
   p.get_by_label('邮箱').fill(who+'@example.test')
   p.get_by_label('密码',exact=True).fill('fake-pw')
   p.get_by_role('button',name='登录小家').click()
   expect(p.get_by_text('测试小家')).to_be_visible()
   return p
  a=page('a',int(os.getenv('MOOD_MOBILE_WIDTH','320')));b=page('b',1440)
  for p in (a,b):
   expect(p.locator('[data-mood-quick="hurt"]')).to_be_visible()
   p.locator('[data-mood-quick="hurt"]').click()
   expect(p.locator('[data-md-selected]')).to_contain_text('委屈')
   expect(p.locator('.mood-editor .mood-choice')).to_have_count(0)
   expect(p.get_by_role('button',name='分享给对方')).to_be_enabled()
   assert p.locator('.mood-screen').evaluate('x=>x.scrollWidth<=x.clientWidth')
  assert writes==[]
  b.get_by_role('button',name='返回心情').click()
  expect(b.locator('.mood-twin')).to_be_visible()
  a.get_by_role('textbox',name='留一句心情').fill('只用于测试的文字 <img src=x>')
  a.locator('#mood-photo-input').set_input_files(str(DOCS/'icon-192.png'))
  expect(a.get_by_alt_text('新选图片预览')).to_be_visible()
  assert not photos
  a.go_back()
  expect(a.locator('.mood-twin')).to_be_visible()
  a.locator('[data-md-action="edit"]').click()
  expect(a.get_by_role('textbox',name='留一句心情')).to_have_value('只用于测试的文字 <img src=x>')
  expect(a.get_by_alt_text('新选图片预览')).to_be_visible()
  shots=os.getenv('MOOD_SCREENSHOTS_DIR')
  if shots:
   dest=Path(shots);dest.mkdir(parents=True,exist_ok=True)
   note=a.get_by_role('textbox',name='留一句心情')
   note.fill('今天想留一点时间，好好听对方说说。')
   note.blur()
   a.locator('.mood-editor').screenshot(path=str(dest/'今日心情-图片预览-手机.png'))
   note.fill('只用于测试的文字 <img src=x>')
  a.get_by_role('button',name='只记给自己').click()
  expect(a.locator('[data-md-status]')).to_have_text('已保存，只有自己可以看到。')
  b.get_by_role('button',name='刷新心情').click()
  expect(b.get_by_text('今天暂无分享')).to_be_visible()
  expect(b.get_by_text('只用于测试的文字 <img src=x>')).to_have_count(0)
  a.locator('[data-md-action="edit"]').click()
  expect(a.locator('.mood-editor').get_by_alt_text('心情图片')).to_be_visible()
  a.get_by_role('button',name='分享给对方').click()
  expect(a.locator('[data-md-status]')).to_have_text('已分享给对方。')
  b.get_by_role('button',name='刷新心情').click()
  expect(b.get_by_text('今天暂无分享')).to_have_count(0)
  b.locator('[data-md-action="open-peer"]').click()
  expect(b.locator('[data-md-partner]').get_by_text('只用于测试的文字 <img src=x>')).to_be_visible()
  assert b.locator('.mood-partner img').count()==0
  expect(b.locator('[data-md-partner]').get_by_alt_text('心情图片')).to_be_visible()
  b.get_by_role('button',name='暖心回应').click()
  b.get_by_role('button',name='我在，愿意听你说').click()
  expect(b.locator('[data-md-status]')).to_have_text('已送出暖心回应。')
  a.get_by_role('button',name='刷新心情').click()
  expect(a.locator('[data-md-history]').get_by_text('收到回应：我在，愿意听你说')).to_be_visible()
  a.get_by_role('button',name='撤回分享').click()
  expect(a.locator('[data-md-status]')).to_have_text('已撤回分享。')
  b.get_by_role('button',name='刷新心情').click()
  expect(b.get_by_text('今天暂无分享')).to_be_visible()
  expect(b.get_by_alt_text('心情图片')).to_have_count(0)
  a.locator('.mood-choice[data-value=happy]').click()
  assert a.locator('.mood-bounce').evaluate('x=>getComputedStyle(x).animationName')=='none'
  assert not errs, errs
 server.shutdown()
 print('Mood browser: homepage, 320px/1440px, reduced motion, two synthetic users, save/share/reply/history/withdraw passed.')
if __name__=='__main__':main()
