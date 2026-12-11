export const genericPayload = Object.freeze({
  title: '我们的幸福计划', body: '你有一条新提醒', tag: 'family-plan-reminder',
});
const providers = new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com']);
export function endpointUrl(input) {
  if (typeof input !== 'string' || input.length > 4096 || !/^[\x21-\x7e]+$/.test(input)) return;
  try {
    const u = new URL(input);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash || u.href !== input || u.pathname==='/') return;
    const h = u.hostname;
    if (providers.has(h) || h==='push.apple.com' || h.endsWith('.push.apple.com') || h.endsWith('.notify.windows.com')) return u.href;
  } catch {}
}
function b64Bytes(value,len) {
  if(typeof value!=='string'||!(/^[A-Za-z0-9_-]+$/).test(value))return;
  try {
    const raw=atob(value.replaceAll('-','+').replaceAll('_','/'));
    return raw.length===len&&btoa(raw).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')===value?raw:undefined;
  }catch{}
}
export function publicPoint(v){return b64Bytes(v,65)?.charCodeAt(0)===4;}
export function privateScalar(v){return Boolean(b64Bytes(v,32));}
export function subscription(input) {
  const endpoint = endpointUrl(input?.endpoint);
  const {p256dh,auth}=input?.keys??{};
  if (!endpoint || typeof p256dh!=='string' || typeof auth!=='string' || !publicPoint(p256dh) || !b64Bytes(auth,16)) return;
  return {endpoint,keys:{p256dh,auth}};
}
export function pushOutcome(status) {
  if (status>=200&&status<=299) return 'sent';
  if (status===404||status===410) return 'expire';
  if (status===408||status===425||status===429||status>=500||status===0) return 'retry';
  return 'failed';
}
export function sameSecret(a,b) {
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||b.length<32)return false;
  let diff=0;for(let i=0;i<b.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
