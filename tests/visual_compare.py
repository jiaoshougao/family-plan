"""Capture marked synthetic UI comparisons without any live API access."""
import argparse, datetime as dt, os, sys
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
from browser_smoke import Handler,mock,store,FAMILY,USER_A,USER_B

def synthetic_rows():
 def row(id,kind,record_date=None,months=None,data=None,amount=0,private=False,who=USER_A,last=USER_B,edited='2026-12-10T09:34:00Z'):
  store[id]={'id':id,'family_id':FAMILY,'plan_year':2026,'plan_month':months,'record_date':record_date,'kind':kind,
    'author_id':who,'last_editor_id':last,'updated_at':edited,'rev':1,'origin':'manual','data':data or {},'amount_cents':amount,'private':private}
 row('y-2026','year',amount=2000000)
 row('m-2026-12','month',months=12,amount=170000,data={'text':'一起吃顿热乎的晚餐，给年末留一点慢时光','checks':[True,True,False,True,False,True,True,False],'done':False})
 row('demo-trip','activity','2026-12-13',data={'type':'周末出游','plan':'周末海边散步 · 示例计划'},amount=45000,edited='2026-12-11T02:30:00Z')
 row('demo-private','activity','2026-12-16',data={'type':'日常小惊喜','plan':'给周三留一束快乐 · 示例惊喜'},private=True,last=USER_A,edited='2026-12-10T13:28:00Z')
 row('demo-expense','expense','2026-12-08',data={'type':'旅行','note':'春日出游示例费用'},amount=586500,edited='2026-12-10T08:10:00Z')
 row('demo-follow','event','2026-12-10',data={'level':'明显委屈','issue':'安排每周一次慢聊天 · 示例','solution':'留十分钟听彼此说话','follow':'2026-12-12','done':False},who=USER_B,last=USER_B,edited='2026-12-11T01:01:00Z')
 row('demo-anniv','anniversary',data={'title':'我们的结婚纪念日 · 示例','type':'结婚纪念日','date':'2022-12-16'},who=USER_B,last=USER_A)
 row('demo-wish','wish',data={'title':'一起拍一组纪念照片 · 示例','done':False},who=USER_B,last=USER_A,edited='2026-12-09T09:34:00Z')

def visual_mock(route):
 if route.request.url.endswith('/rpc/happiness_actor_labels'):
  return route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,OPTIONS'},
   json=[{'user_id':USER_A,'nickname':'示例老公'},{'user_id':USER_B,'nickname':'示例老婆'}])
 return mock(route)

def run(docs,out,version):
 synthetic_rows()
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(docs)))
 Thread(target=server.serve_forever,daemon=True).start()
 base=f'http://127.0.0.1:{server.server_port}/'
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
  for name,w,h in [('desktop',1366,950),('mobile',390,844)]:
   ctx=browser.new_context(viewport={'width':w,'height':h},device_scale_factor=1,reduced_motion='reduce',timezone_id='Asia/Shanghai',service_workers='block')
   ctx.route(base+'config.js',lambda r:r.fulfill(status=200,content_type='text/javascript',body="export const config={url:'https://fake.supabase.co',publishableKey:'sb_publishable_mock'};"))
   ctx.route('https://fake.supabase.co/**',visual_mock)
   ctx.route('**/*',lambda r:r.fallback() if r.request.url.startswith((base,'https://fake.supabase.co/')) else r.abort())
   page=ctx.new_page()
   page.clock.set_fixed_time(dt.datetime(2026,12,11,15,0,tzinfo=dt.timezone(dt.timedelta(hours=8))))
   page.goto(base)
   page.get_by_label('邮箱').fill('a@example.test')
   page.get_by_label('密码',exact=True).fill('synthetic-test-only')
   page.get_by_role('button',name='登录小家').click()
   expect(page.locator('#status')).to_have_text('已同步。')
   expect(page.locator('#home-overview').get_by_text('¥14,135',exact=True)).to_be_visible()
   assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
   page.evaluate("""version => {
      const notice=document.createElement('div');
      notice.textContent='示例数据 · 无真实家庭信息 · '+version;
      Object.assign(notice.style,{position:'fixed',bottom:'6px',right:'8px',zIndex:9999,background:'#fff',color:'#302744',boxShadow:'0 0 0 1px #ddd',font:'12px sans-serif',padding:'4px 8px',borderRadius:'6px'});
      document.body.appendChild(notice);
    }""",'升级前' if version=='before' else '升级后')
   page.screenshot(path=str(out/f'{version}-{name}-viewport.png'),animations='disabled')
   if name=='mobile':
    page.evaluate('''() => { const bar=document.querySelector('.bottom-nav');bar.style.position='absolute';bar.style.top=(document.documentElement.scrollHeight-bar.offsetHeight)+'px';bar.style.bottom='auto';}''')
   page.screenshot(path=str(out/f'{version}-{name}.png'),full_page=True,animations='disabled')
   ctx.close()
  browser.close()
 server.shutdown()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--docs',type=Path,required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--version',choices=['before','after'],required=True)
 args=p.parse_args();args.out.mkdir(parents=True,exist_ok=True);run(args.docs,args.out,args.version)
