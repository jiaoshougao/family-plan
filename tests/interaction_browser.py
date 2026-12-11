"""Browser -> synthetic Auth -> actual local PostgreSQL RPCs. No production URL/data/push."""
import json, os, subprocess, urllib.request, urllib.error
from pathlib import Path
from urllib.parse import urlparse
from threading import Thread
from functools import partial
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect
import browser_smoke as base_test

ROOT=Path(__file__).resolve().parents[1]
CORS={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'*'}
def main():
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(base_test.Handler,directory=str(ROOT/'docs')))
    Thread(target=server.serve_forever,daemon=True).start()
    base=f'http://127.0.0.1:{server.server_port}/'
    pg=subprocess.Popen(['node',str(ROOT/'tests/interaction-db-fixture.mjs')],stdout=subprocess.PIPE,text=True,cwd=ROOT)
    try:
        bridge='http://127.0.0.1:'+pg.stdout.readline().strip()
        def mock(route):
            req=route.request
            u=urlparse(req.url);p=u.path;name=p.rsplit('/',1)[-1]
            new_rpc=name.startswith(('happiness_mood_','happiness_box_','happiness_blindbox_','happiness_talk_','happiness_interaction_','happiness_notice_unread'))
            if req.method=='OPTIONS':return route.fulfill(status=204,headers=CORS)
            if new_rpc or (name in ('happiness_notices','happiness_entries') and req.method=='GET'):
                who=req.headers.get('authorization','').removeprefix('Bearer ')
                target=urllib.request.Request(bridge+p+('?' +u.query if u.query else ''),data=req.post_data_buffer,method=req.method,headers={'x-test-actor':who,'content-type':'application/json'})
                try:
                    with urllib.request.urlopen(target,timeout=8) as q:
                        return route.fulfill(status=q.status,headers=CORS,json=json.load(q))
                except urllib.error.HTTPError as exc:
                    error=json.load(exc)
                    if os.getenv('DEBUG_INTERACTIVE'):print(name,error)
                    return route.fulfill(status=exc.code,headers=CORS,json=error)
            return base_test.mock(route)
        with sync_playwright() as play:
            browser=play.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
            errors=[]
            def login(who,size):
                ctx=browser.new_context(viewport={'width':size,'height':920},device_scale_factor=1.5,service_workers='block',reduced_motion='reduce')
                ctx.route(base+'config.js',lambda r:r.fulfill(status=200,content_type='text/javascript',body="export const config={url:'https://fake.supabase.co',publishableKey:'sb_publishable_test'};"))
                ctx.route('https://fake.supabase.co/**',mock)
                page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
                page.goto(base);page.get_by_label('邮箱').fill(who+'@example.test')
                page.get_by_label('密码',exact=True).fill('synthetic-example')
                page.get_by_role('button',name='登录小家').click()
                expect(page.get_by_text('测试小家',exact=True)).to_be_visible()
                expect(page.locator('#status')).to_have_text('已同步。')
                return page
            def nav(page,t):
                page.locator('.interaction-home').get_by_role('button',name=t,exact=False).click()
                expect(page.locator('#interaction-panel')).to_be_visible()
            def close(page):page.locator('#close-feature').click()
            def fits(page):assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            shots=os.getenv('INTERACTION_SCREENSHOTS')
            if shots:Path(shots).mkdir(parents=True,exist_ok=True)
            def shot(page,who,name,locator):
                if shots:page.locator(locator).screenshot(path=str(Path(shots)/f'{who}-{name}.png'))
            a=login('a',390);b=login('b',1366);c=login('b',320)
            for page in (a,b,c):
                expect(page.get_by_text('幸福互动',exact=True)).to_be_visible()
                assert page.locator('.inter-mood-choices button').count()==5
                assert page.locator('#home-shortcuts button').count()==13
                fits(page)
            shot(a,'mobile','01-home','#home-overview');shot(b,'desktop','01-home','#home-overview')
            nav(a,'委屈');expect(a.locator('[data-md-action=pick][data-value=hurt]')).to_have_attribute('aria-pressed','true')
            note=a.locator('#mood-note');note.fill('合成私密心情，仅用于测试')
            a.get_by_role('button',name='只记给自己').click()
            expect(a.locator('[data-md-status]')).to_contain_text('只')
            nav(b,'今日心情');expect(b.locator('[data-md-partner]')).not_to_contain_text('合成私密心情')
            a.get_by_role('button',name='分享给对方',exact=True).click()
            expect(a.locator('[data-md-status]')).to_contain_text('分享')
            b.get_by_role('button',name='刷新心情').click()
            expect(b.locator('[data-md-partner]')).to_contain_text('合成私密心情')
            shot(a,'mobile','02-mood','#feature-area');shot(b,'desktop','02-mood','#feature-area')
            a.get_by_role('button',name='只记给自己').click()
            b.get_by_role('button',name='刷新心情').click()
            expect(b.locator('[data-md-partner]')).not_to_contain_text('合成私密心情')
            old_budget=a.locator('.fund-breakdown').text_content()
            for page in (a,b,c):
                close(page) if page in (a,b) else None
                nav(page,'幸福盲盒')
                pane=page.locator('.box-page')
                expect(pane).to_be_visible()
                pane.get_by_label('预算上限').select_option('0')
                pane.get_by_role('button',name='开启盲盒').click()
                expect(pane.locator('.box-result')).to_be_visible()
                first=pane.locator('.box-result h3').inner_text()
                pane.get_by_role('button',name='再抽一次').click()
                expect(pane.locator('.box-result h3')).not_to_have_text(first)
                pane.locator('[data-favorite]').click()
                expect(pane.locator('[data-favorite]')).to_have_attribute('aria-pressed','true')
                fits(page)
            shot(a,'mobile','03-box','#feature-area');shot(b,'desktop','03-box','#feature-area')
            a.locator('.box-page').get_by_role('button',name='加入计划').click()
            a.locator('[data-box-plan] select[name=visibility]').select_option('private')
            a.locator('[data-box-plan]').get_by_role('button',name='确认加入').click()
            expect(a.locator('.box-done')).to_contain_text('仅自己可见')
            expect(a.locator('.fund-breakdown')).to_have_text(old_budget)
            def api_entries(uid):
                url=urllib.request.Request(bridge+'/rest/v1/happiness_entries',headers={'x-test-actor':uid})
                with urllib.request.urlopen(url,timeout=8) as q:return json.load(q)
            assert len(api_entries(base_test.USER_A))==1 and api_entries(base_test.USER_A)[0]['private']
            assert not api_entries(base_test.USER_B)
            for page in (a,b,c):
                close(page);nav(page,'每周夫妻谈心')
                expect(page.locator('.talk-prompt')).to_be_visible()
                fits(page)
            assert a.locator('.talk-prompt').inner_text()==b.locator('.talk-prompt').inner_text()
            a.locator('textarea[name=body]').fill('合成甲的谈心正文')
            a.get_by_role('button',name='保存草稿').click()
            expect(a.locator('[data-role=notice]')).to_contain_text('草稿')
            expect(b.locator('[data-role=partner-text]')).to_have_count(0)
            a.get_by_role('button',name='同意分享').click()
            expect(a.locator('[data-role=notice]')).to_contain_text('分享')
            assert b.locator('[data-role=partner-text]').count()==0
            b.locator('textarea[name=body]').fill('合成乙的谈心正文')
            b.get_by_role('button',name='同意分享').click()
            expect(b.locator('[data-role=partner-text]')).to_contain_text('合成甲的谈心正文')
            close(a);nav(a,'每周夫妻谈心')
            expect(a.locator('[data-role=partner-text]')).to_contain_text('合成乙的谈心正文')
            a.get_by_text('写下决定或行动',exact=True).click()
            action=a.locator('[data-form=decision]')
            action.get_by_label('共同决定').fill('合成决定：一起散步')
            action.get_by_label('后续行动').fill('预约一段散步时间')
            action.get_by_label('约定日期').fill('2027-07-03')
            action.get_by_role('button',name='保存共同决定').click()
            expect(a.get_by_text('合成决定：一起散步',exact=True)).to_be_visible()
            shot(a,'mobile','04-talk','#feature-area');shot(b,'desktop','04-talk','#feature-area')
            a.get_by_role('button',name='转为待办计划').click()
            expect(a.get_by_role('button',name='查看已关联计划')).to_be_visible()
            assert len(api_entries(base_test.USER_B))==1 and api_entries(base_test.USER_B)[0]['kind']=='activity'
            expect(a.locator('.fund-breakdown')).to_have_text(old_budget)
            for page in (a,b,c):fits(page)
            assert not errors,errors
            print('Interaction browser: authentic local SQL RPCs; mood sharing/revoke, budget-filtered blindbox/private adoption, dual-consent talk, linked plan; 320/390/1366 fits.')
    finally:
        pg.terminate();pg.wait(timeout=10);server.shutdown()

if __name__=='__main__':main()
