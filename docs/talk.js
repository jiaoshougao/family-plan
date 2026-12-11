import { randomPrompt } from './talk-topics.js?v=20261211-interactions2';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const states={none:'还没开始',draft:'已保存草稿',agreed:'已同意分享',skipped:'本周跳过'};
const days=['周一','周二','周三','周四','周五','周六','周日'];
const dayText=s=>s?String(s).slice(5).replace('-',' 月 ')+' 日':'';
const lastDay=s=>{
 const d=new Date(s+'T00:00:00Z');
 if(!Number.isFinite(d.getTime()))return '';
 d.setUTCDate(d.getUTCDate()+6);return d.toISOString().slice(0,10);
};
function weekNo(s){
 const d=new Date(s+'T00:00:00Z');
 d.setUTCDate(d.getUTCDate()+3);
 const first=new Date(Date.UTC(d.getUTCFullYear(),0,1));
 return Math.ceil(((d-first)/86400000+1)/7);
}
const art='<svg viewBox="0 0 116 96" aria-hidden="true"><circle cx="60" cy="49" r="37" fill="#cdb6ff" opacity=".5"/><path d="M19 20h54a12 12 0 0 1 12 12v15a12 12 0 0 1-12 12H44L30 72V59H19A12 12 0 0 1 7 47V32a12 12 0 0 1 12-12z" fill="#b396ff" stroke="#7352b9" stroke-width="1.7"/><path d="M60 44h39a10 10 0 0 1 10 10v13a10 10 0 0 1-10 10h-2v11L84 77H60a10 10 0 0 1-10-10V54a10 10 0 0 1 10-10z" fill="#f5a4d8" stroke="#a64c8c" stroke-width="1.7"/><path d="M25 36h30m-30 8h18" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M88 60c0 4-7 9-7 9s-7-5-7-9a3.7 3.7 0 0 1 7-2 3.7 3.7 0 0 1 7 2z" fill="#a64c8c"/><path d="M99 16v12m-6-6h12" stroke="#9d69db" stroke-width="2.2" stroke-linecap="round"/></svg>';
const button=(command,label,css='',id='')=>`<button type="button" data-do="${command}" data-id="${esc(id)}" class="${css}">${label}</button>`;

export function mount(root,ctx){
 const uid=ctx.user?.id||ctx.user;
 let view='session', data, selected=null, selectedVersion=null, historyPage=null, editAction=null, manualTopic=false, message='', bad=false, busy=false, stopped=false, ownDirty=false, seq=0;
 const initial = typeof ctx.initial==='string'?ctx.initial.replace(/^talk:/,''):'';
 if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(initial))selected=initial;
 const closed=()=>stopped||ctx.signal?.aborted;
 const setDirty=value=>{ownDirty=value;ctx.setDirty?.(value);};
 const rpc=(cmd,payload)=>ctx.rpc('happiness_talk_change',{cmd,payload});
 const actor=id=>id===uid?'我':ctx.actors?.get?.(id)||'另一半';
 const session=()=>data?.session;
 const canEdit=()=>session()?.week_of===data?.week_start&&session()?.version===session()?.current_version;
 const payload=extra=>({session_id:session()?.id,version:session()?.version,...extra});
 async function load({autoOpen=true,silent=false,ensure=true}={}){
   const request=++seq;const wasDirty=ownDirty;
   const query={sid:selected,topic_version:selectedVersion,before_week:historyPage};
   let response=await ctx.rpc('happiness_talk_read',query);
   if(closed()||seq!==request)return;
   if(autoOpen&&!selected&&!response.session&&ensure){
     await rpc('ensure',{title:randomPrompt(response.history?.[0]?.title)});
     response=await ctx.rpc('happiness_talk_read',query);
   }
   if(closed()||seq!==request)return;
   if(silent&&wasDirty){updatePartnerVisibility(response);return;}
   if(silent&&JSON.stringify(data)===JSON.stringify(response))return;
   data=response;draw();
 }
 function updatePartnerVisibility(response){
   // A quiet refresh may hide a partner answer that was withdrawn, but never
   // replaces an unsaved local form. A new approval requires a fresh view.
   const had=response.session?.id===session()?.id&&response.session?.version===session()?.version&&response.mutual;
   if(!had)root.querySelector('[data-role=partner-text]')?.remove();
 }
 function say(s,error=false){
   message=s;bad=error;
   const item=root.querySelector('[data-role=notice]');
   if(item){item.textContent=s;item.dataset.error=String(error);}
 }
 function settingsHtml(){
   const p=data.settings;
   return `<details class="talk-card"><summary>每周谈心提醒 · ${p.enabled?esc(days[p.weekday-1]+' '+p.reminder_time.slice(0,5)):'已关闭'}</summary><form data-form="settings" class="talk-form">
    <label class="talk-tick"><input name="enabled" type="checkbox" ${p.enabled?'checked':''}> 提醒这台账号的使用者</label>
    <div class="talk-grid"><label>星期<select name="weekday">${days.map((n,i)=>`<option value="${i+1}" ${p.weekday===i+1?'selected':''}>${n}</option>`).join('')}</select></label><label>时间（北京时间）<input name="reminder_time" type="time" value="${esc(p.reminder_time.slice(0,5))}" required></label></div>
    <button class="talk-main" type="submit">保存提醒设置</button><small>站内提醒照常按这个时间安排，手机送达遵循设备和免打扰设置。跳过或已同意分享就不再催答。</small>
   </form></details>`;
 }
 function historyHtml(){
   return `<section class="talk-card talk-stack" aria-label="往期谈心"><h3>往期谈心</h3>
   ${data.history?.length?data.history.map(h=>button('open-history',`${esc(h.week_of.slice(0,4)+' 年 '+dayText(h.week_of))} · ${esc(h.title)}`,'talk-soft',h.id)).join(''):'<p>开始后，往期话题会在这里保留。</p>'}
   ${data.history?.length===24?button('older','更早记录','talk-text',data.history.at(-1).week_of):''}
   ${historyPage?button('history','回到较新的记录','talk-text'):''}</section>`;
 }
 function decisionForm(a){
   return `<form data-form="${a?'edit-decision':'decision'}" class="talk-form"><input type="hidden" name="action_id" value="${esc(a?.id||'')}"><input type="hidden" name="rev" value="${a?.rev||''}">
   <label>共同决定<textarea name="decision" maxlength="1500" placeholder="这次聊完，我们同意……">${esc(a?.decision)}</textarea></label>
   <label>后续行动<textarea name="next_step" maxlength="1400" placeholder="如：周日一起散步">${esc(a?.next_step)}</textarea></label>
   <div class="talk-grid"><label>跟进人<select name="owner_id"><option value="">两人一起</option>${data.members.map(m=>`<option value="${esc(m.user_id)}" ${a?.owner_id===m.user_id?'selected':''}>${esc(actor(m.user_id))}</option>`).join('')}</select></label>
   <label>约定日期<input name="due_date" type="date" value="${esc(a?.due_date)}"></label></div>
   <div class="talk-cta"><button class="talk-main" type="submit">保存${a?'修改':'共同决定'}</button>${a?button('cancel-edit','取消','talk-text'):''}</div></form>`;
 }
 function actionsHtml(){
   return `<section class="talk-card talk-stack"><h3>我们共同决定</h3><small>这里单独保存你们愿意共同看到的内容，不会带入私人回答。</small>
   ${data.actions?.length?data.actions.map(a=>`<article class="talk-action talk-stack"><p class="talk-answer-text">${esc(a.decision||a.next_step)}</p>${a.decision&&a.next_step?`<p class="talk-answer-text"><b>后续</b> · ${esc(a.next_step)}</p>`:''}
     <small>${esc(a.owner_id?actor(a.owner_id):'两人一起')}${a.due_date?' · '+esc(dayText(a.due_date)):''}${a.done||a.plan_done?' · 已完成':''}</small>
     ${a.plan_id?(a.plan_visible?button('plans','查看已关联计划','talk-soft',a.plan_id):'<small>关联计划已不可见。</small>'):`<div class="talk-cta">${a.next_step&&a.due_date&&!a.done?button('convert','转为待办计划','talk-main',a.id):''}
     ${!a.done?button('complete','标记完成','talk-soft',a.id):''}${button('action-edit','修改','talk-text',a.id)}</div>`}
     ${editAction===a.id?decisionForm(a):''}</article>`).join(''):'<p>聊完后，可留一条共同决定或行动。</p>'}
   ${canEdit()?`<details><summary>写下决定或行动</summary>${decisionForm(null)}</details>`:''}
   </section>`;
 }
 function draw(){
   if(closed())return;
   const s=session();
   const week=s?.week_of||data?.week_start;
   const active=canEdit();
   const my=data?.members?.find(x=>x.user_id===uid), other=data?.members?.find(x=>x.user_id!==uid);
   root.innerHTML=`<section class="talk-panel" aria-label="每周夫妻谈心">
   <div class="talk-toolbar"><h2>每周夫妻谈心</h2><div class="talk-tools">${view==='history'||selected||selectedVersion?button('current','回到本周','talk-text'):''}${view!=='history'?button('history','查看往期','talk-text'):''}</div></div>
   <p class="talk-message" data-role="notice" role="status" aria-live="polite" data-error="${bad}">${esc(message)}</p>
   ${!data?'<p>正在打开谈心…</p>':view==='history'?historyHtml():s?`
   <div class="talk-hero"><div><span class="talk-label">第 ${esc(weekNo(week))} 周 · ${esc(dayText(week))}—${esc(dayText(lastDay(week)))}</span><h3>留点时间，聊聊</h3><small>建议 20–30 分钟，可以只聊你们愿意聊的话题。</small></div>${art}</div>
   <div class="talk-statuses">${[my,other].filter(Boolean).map(m=>`<div class="talk-status"><strong>${esc(actor(m.user_id))}</strong><span class="talk-chip">${esc(states[m.state]||states.none)}</span></div>`).join('')}</div>
   <section class="talk-card talk-topic"><div class="talk-row"><h3>${active?'本周话题':'谈心话题'}</h3>${active?'<span class="talk-label">我们看到的是同一题</span>':''}</div>
   <p class="talk-prompt">${esc(s.title)}</p>
   ${active?`<div class="talk-cta">${button('random','随机换一题')}${button('custom','自定义话题','talk-soft')}</div>`:'<small>这是保存下来的历史话题。</small>'}
   ${s.versions.length>1?`<details><summary>查看本周的话题版本</summary><div class="talk-cta">${s.versions.map(v=>button('topic-version',`第 ${v} 题${v===s.current_version?'（当前）':''}`,'talk-soft',v)).join('')}</div></details>`:''}
   ${manualTopic&&active?'<form data-form="topic" class="talk-form"><label>自己的话题<input name="title" maxlength="240" required placeholder="下周想一起做什么？"></label><button type="submit" class="talk-main">设置共同话题</button></form>':''}
   </section>
   <section class="talk-card talk-stack"><h3>我的想法</h3>
   ${active?`<form class="talk-form talk-stack" data-form="answer"><label><span class="talk-label">先给自己留一段话（可空着）</span><textarea name="body" maxlength="3500" placeholder="你准备好再写也可以。">${esc(data.own?.body)}</textarea></label>
   <small>双方都同意分享后才互相显示正文。修改后保存草稿，会先收回自己的分享。</small>
   <div class="talk-cta"><button type="submit" name="state" value="draft" class="talk-soft">保存草稿</button><button type="submit" name="state" value="agreed" class="talk-main">同意分享</button>
   <button type="submit" name="state" value="skipped" class="talk-text">跳过这周</button></div></form>`:
   `<p class="talk-answer-text">${esc(data.own?.body||'没有留下记录。')}</p>`}
   ${data.mutual&&other?`<div class="talk-parallel talk-stack talk-stateful" data-role="partner-text"><h4>${esc(actor(other.user_id))}的想法</h4><p class="talk-answer-text">${esc(other.body)}</p></div>`:'<small>另一半的正文未开放。</small>'}
   </section>
   ${actionsHtml()}
   ${settingsHtml()}
   `:'<p>未找到谈心记录。</p>'}</section>`;
 }
 async function run(fn){
   if(busy||closed())return;
   busy=true; say('正在处理…');
   root.querySelectorAll('button').forEach(b=>b.disabled=true);
   try{await fn();}
   catch(e){if(!closed())say(e?.code==='40001'?'内容已在另一台设备更新。请复制未保存的文字并刷新，再试一次。':e?.message||'暂时不能处理，请稍后重试。',true);}
   finally{busy=false;if(!closed())root.querySelectorAll('button').forEach(b=>b.disabled=false);}
 }
 function canLeave(){
   return !ownDirty||confirm('这个页面有未保存的输入。要离开吗？');
 }
 const click=e=>{
   const el=e.target.closest('button[data-do]');if(!el||!root.contains(el))return;
   const id=el.dataset.id, cmd=el.dataset.do;
   void run(async()=>{
     if(cmd==='custom'){if(!canLeave()){say('');return;}setDirty(false);manualTopic=!manualTopic;draw();say('');return;}
     if(cmd==='action-edit'||cmd==='cancel-edit'){if(!canLeave()){say('');return;}setDirty(false);editAction=cmd==='action-edit'?id:null;draw();say('');return;}
     if(cmd==='plans'){ctx.go?.('activity',{initial:{entryId:id}});say('');return;}
     if(!canLeave()){say('');return;}
     if(cmd==='current'||cmd==='history'||cmd==='older'||cmd==='open-history'||cmd==='topic-version'){
       view=cmd==='history'||cmd==='older'?'history':'session';
       if(cmd==='open-history'){selected=id;selectedVersion=null;}
       if(cmd==='current'){selected=null;selectedVersion=null;}
       if(cmd==='topic-version'){selected=session().id;selectedVersion=Number(id);}
       historyPage=cmd==='older'?id:null;
       editAction=null;manualTopic=false;setDirty(false);say('');await load();return;
     }
     if(cmd==='random'){
       if(!confirm('两人会一起换到新话题。旧话题和文字会保留，但新话题要重新确认分享。继续吗？')){say('');return;}
       await rpc('topic',payload({title:randomPrompt(session().title)}));
       selectedVersion=null;setDirty(false);say('已换到新话题。');await load();return;
     }
     if(cmd==='convert'||cmd==='complete'){
       if(cmd==='convert'&&!confirm('这条后续行动及约定日期将加入共享计划，不会复制谈心回答或计入消费。继续吗？')){say('');return;}
       await rpc(cmd,payload({action_id:id}));setDirty(false);
       say(cmd==='convert'?'已加入现有计划。':'已标记完成。');await load();if(cmd==='convert')void ctx.refresh?.();
     }
   });
 };
 const draftIds=new WeakMap();
 const submit=e=>{
   const form=e.target.closest('form[data-form]');if(!form||!root.contains(form))return;
   e.preventDefault();const f=Object.fromEntries(new FormData(form));
   void run(async()=>{
      const command=form.dataset.form;
      if(command==='answer'){
        const state=e.submitter?.value||'draft';
        if(state==='agreed'&&!String(f.body).trim()){say('写几句话再同意分享，或直接保存草稿。',true);return;}
        await rpc('answer',payload({body:f.body,state}));
        setDirty(false);say(state==='agreed'?'已同意分享，双方同意后才会互相显示。':state==='skipped'?'这周不会再催你回答。':'仅自己可见的草稿已保存。');
      }else if(command==='topic'){
        if(!confirm('此话题会分享给另一半；旧话题和已写的内容会保留。继续吗？')){say('');return;}
        await rpc('topic',payload({title:f.title}));selectedVersion=null;setDirty(false);manualTopic=false;say('已设置共同话题。');
      }else if(command==='settings'){
        await rpc('settings',{enabled:f.enabled==='on',weekday:Number(f.weekday),reminder_time:f.reminder_time});setDirty(false);say('提醒设置已保存。');
      }else{
        if(!String(f.decision).trim()&&!String(f.next_step).trim()){say('请填写共同决定或后续行动。',true);return;}
        if(!draftIds.has(form))draftIds.set(form,crypto.randomUUID());
        await rpc(command==='edit-decision'?'edit_decision':'decision',payload({...f,action_id:f.action_id||draftIds.get(form)}));
        editAction=null;setDirty(false);say('共同决定已保存。');
      }
      await load();
   });
 };
 const input=e=>{if(e.target.closest('form[data-form]'))setDirty(true);};
 const recheck=()=>{if(!closed()&&!busy&&data&&document.visibilityState==='visible')void load({autoOpen:false,silent:true,ensure:false}).catch(()=>{});};
 root.addEventListener('click',click);root.addEventListener('submit',submit);root.addEventListener('input',input);
 document.addEventListener('visibilitychange',recheck);
 const timer=setInterval(recheck,8000);
 draw();
 void load().catch(async e=>{
   if(closed())return;
   if(selected){selected=null;try{await load();return;}catch{}}
   say(e?.message||'无法打开谈心。点「回到本周」重试。',true);
   const toolbar=root.querySelector('.talk-tools');
   if(toolbar&&!toolbar.querySelector('[data-do=current]'))toolbar.insertAdjacentHTML('afterbegin',button('current','重试','talk-text'));
 });
 const cleanup=()=>{if(stopped)return;stopped=true;clearInterval(timer);root.removeEventListener('click',click);root.removeEventListener('submit',submit);root.removeEventListener('input',input);document.removeEventListener('visibilitychange',recheck);};
 if(ctx.signal)ctx.signal.addEventListener('abort',cleanup,{once:true});
 return cleanup;
}
