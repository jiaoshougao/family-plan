"""Chromium homepage drill, with synthetic local Auth and REST routes."""
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from uuid import uuid4
import os
from playwright.sync_api import sync_playwright, expect
from browser_smoke import Handler, DOCS, mock

server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(DOCS)))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/'
favorites=set()
adopts=[]
draws=[]

def api(route):
 rq=route.request
 fn=rq.url.rsplit('/',1)[-1]
 if not fn.startswith('happiness_box_'): return mock(route)
 cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Allow-Headers':'*'}
 if rq.method=='OPTIONS':return route.fulfill(status=204,headers=cors)
 def result(val):return route.fulfill(status=200,headers=cors,json=val)
 p=rq.post_data_json
 if fn=='happiness_box_state':
  return result({'history':list(reversed(draws)),'favorites':list(favorites)})
 if fn=='happiness_box_draw':
  assert p['estimate']==0
  draws.append(dict(id=p['draw_id'],idea_id=p['card_id'],title=p['card_title'],drawn_at='2026-12-11T11:00:00Z',adopted_plan_id=None))
  return result(p['draw_id'])
 if fn=='happiness_box_favorite':
  (favorites.add if p['keep'] else favorites.discard)(p['card_id'])
  return result(p['keep'])
 if fn=='happiness_box_adopt':
  assert p['secret'] and p['planned_date']=='2027-01-10'
  adopts.append(p)
  return result({'id':str(uuid4()),'private':p['secret'],'exists':True})
 raise AssertionError(fn)

with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':390,'height':844},service_workers='block',reduced_motion='reduce')
 page.route(base+'config.js',lambda r:r.fulfill(status=200,content_type='text/javascript',body="export const config={url:'https://fake.supabase.co',publishableKey:'sb_publishable_test'};"))
 page.route('https://fake.supabase.co/**',api)
 page.goto(base)
 page.get_by_label('邮箱').fill('a@example.test')
 page.get_by_label('密码',exact=True).fill('synthetic-example')
 page.get_by_role('button',name='登录小家').click()
 page.get_by_role('button',name='幸福盲盒').click()
 box=page.locator('.box-page')
 expect(box.get_by_role('heading',name='幸福盲盒')).to_be_visible()
 box.get_by_label('预算上限').select_option('0')
 box.get_by_label('可用时间').select_option('60')
 box.get_by_role('button',name='开启盲盒').click()
 title=box.locator('.box-result h3').inner_text()
 expect(box.locator('.box-result').get_by_text('零成本',exact=True)).to_be_visible()
 box.get_by_role('button',name='再抽一次').click()
 expect(box.locator('.box-result h3')).not_to_have_text(title)
 box.locator('[data-favorite]').click()
 expect(box.get_by_role('button',name='已收藏')).to_be_visible()
 box.get_by_role('button',name='加入计划').click()
 box.get_by_label('计划日期').fill('2027-01-10')
 box.get_by_label('谁可以看到').select_option('private')
 box.get_by_role('button',name='确认加入').click()
 expect(box.get_by_text('已加入仅自己可见的计划。')).to_be_visible()
 assert len(adopts)==1
 box.get_by_role('button',name='历史',exact=True).click()
 expect(box.get_by_text('最近 40 次抽取')).to_be_visible()
 expect(box.get_by_text('已采用',exact=False)).to_have_count(1)
 assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
 browser.close()
server.shutdown()
print('盲盒 Chromium：登录 → 首页打开 → 预算筛选 → 两次不重复 → 收藏 → 秘密计划 → 历史。')
