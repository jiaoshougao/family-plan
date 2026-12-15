export const interactionTitles={period:'经期日历',mood:'今日心情',blindbox:'幸福盲盒',talk:'每周夫妻谈心'};
const moods=[['happy','幸福','#FFBBD1'],['joy','开心','#FFD08A'],['calm','平静','#FFE39D'],['hurt','委屈','#D8C5FF'],['angry','生气','#FFADB0']];
const icons={
 gift:'<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12m0-12C4 8 5 2 8 3c2 1 4 5 4 5Zm0 0c8 0 7-6 4-5-2 1-4 5-4 5Z"/>',
 chat:'<path d="M4 5h11v9H8l-4 3zm5 12h7l4 3V9h-2"/>',
 arrow:'<path d="m9 18 6-6-6-6"/>',bell:'<path d="M6 10a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6m4 9a2 2 0 0 0 4 0"/>'};
const icon=n=>'<svg class="inter-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+icons[n]+'</svg>';
export function moodMark(i){
 const f=moods[i][2], mouth=['M10 17q4 7 8 0z','M9 17q5 6 10 0','M11 18h6','M10 19q4-5 8 0','M9 19q5-5 10 0'][i];
 return '<svg aria-hidden="true" viewBox="0 0 28 28"><circle cx="14" cy="14" r="13" fill="'+f+'"/><path d="M5 10q2-4 6-4" stroke="white" opacity=".68" stroke-width="1.5" fill="none"/>'+(i===4?'<path d="m8 10 4 2m8-2-4 2" fill="none" stroke="#58334b" stroke-width="1.8"/>':'<circle cx="10" cy="12" r="1.4" fill="#58334b"/><circle cx="18" cy="12" r="1.4" fill="#58334b"/>')+'<path d="'+mouth+'" stroke="#58334b" stroke-width="1.45" stroke-linecap="round" fill="none"/>'+(i===3?'<path d="m20 14-2 3a2 2 0 0 0 4 0z" fill="#7660d4"/>':'')+'</svg>';
}
function art(type){
 const extra=type==='gift'?'<path d="M20 42h59v38H20z" fill="#ffbd4b" stroke="#b8661b" stroke-width="2"/><path d="M44 43h10v37H44z" fill="#f38567"/><g transform="rotate(-11 49 37)"><rect x="16" y="30" width="68" height="14" rx="6" fill="#ffd981" stroke="#b8661b" stroke-width="2"/><path d="M49 30c-15 0-24-13-14-12 6 1 12 9 14 12Zm0 0c15 0 24-13 14-12-6 1-12 9-14 12Z" fill="#f39071" stroke="#b8661b" stroke-width="2"/></g>':'<path d="M19 20h47a10 10 0 0 1 10 10v15a10 10 0 0 1-10 10H42L25 67V55h-6A10 10 0 0 1 9 45V30a10 10 0 0 1 10-10Z" fill="#ae91fc" stroke="#7959bb" stroke-width="2"/><path d="M55 42h31a9 9 0 0 1 9 9v13a9 9 0 0 1-9 9h-1v10L72 73H55a9 9 0 0 1-9-9V51a9 9 0 0 1 9-9Z" fill="#f5aedf" stroke="#aa5392" stroke-width="2"/><path d="M22 33h32m-32 9h17" stroke="white" stroke-width="3" stroke-linecap="round"/><path d="M78 56c0 5-7 9-7 9s-7-4-7-9a4 4 0 0 1 7-2 4 4 0 0 1 7 2Z" fill="#a64d8a"/>';
 return '<svg class="inter-art" aria-hidden="true" viewBox="0 0 109 89"><ellipse cx="55" cy="80" rx="37" ry="6" fill="currentColor" opacity=".11"/>'+extra+'<path d="M95 15v12m-6-6h12M10 35v8m-4-4h8" stroke="currentColor" opacity=".55" stroke-width="2" stroke-linecap="round"/></svg>';
}
export function interactiveHome(due,view,reminderLink=false){
 const el=(v,text,sub,shape)=>'<button type="button" class="inter-bento '+v+'" data-go="'+v+'" aria-expanded="'+(view===v)+'">'+icon(shape)+'<strong>'+text+'</strong><small>'+sub+'</small>'+art(shape)+'</button>';
 return '<section class="interaction-home" aria-labelledby="interaction-heading"><div class="heading-row"><div><p class="overline">LITTLE MOMENTS FOR TWO</p><h2 id="interaction-heading">幸福互动</h2></div><small>给彼此多一点关心</small></div>'
  +'<div class="inter-home-mood"><button class="inter-full" type="button" data-go="mood" aria-expanded="'+(view==='mood')+'"><span><b>今日心情</b><small>今天感觉怎么样？</small></span>'+icon('arrow')+'</button><div class="inter-mood-choices">'+moods.map(([key,name],i)=>'<button class="inter-quick-mood" type="button" data-mood-quick="'+key+'">'+moodMark(i)+'<span>'+name+'</span></button>').join('')+'</div><button class="inter-peer-link" type="button" data-mood-peer>看对方分享 '+icon('arrow')+'</button></div><div class="inter-bento-grid">'+el('blindbox','幸福盲盒','抽个小点子','gift')+el('talk','每周夫妻谈心','选个话题聊聊','chat')+'</div>'
  +'<button class="inter-due" type="button" data-go="'+(reminderLink?'reminders':'talk')+'">'+icon('bell')+'<span><strong>互动待办</strong><small>'+(due||'在每周谈心里查看安排和后续行动')+'</small></span>'+icon('arrow')+'</button></section>';
}
