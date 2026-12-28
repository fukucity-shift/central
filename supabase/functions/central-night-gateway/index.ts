// Central night-shift staff API — pre-deployment source, no embedded secrets.
// Keep service-role credentials and PIN pepper on the server only.
type Config = { origin: string;  pepper: string };
type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;
class RpcError extends Error { dbCode: string; constructor(dbCode: string, message: string) { super(message); this.dbCode=dbCode; } }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hex64 = /^[0-9a-f]{64}$/;
const validUuid = (x: unknown): x is string => typeof x === 'string' && uuid.test(x);
const validHex = (x: unknown): x is string => typeof x === 'string' && hex64.test(x);
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const enc = new TextEncoder();
export async function pinDigest(pepper: string, id: string, pin: string) {
  const key=await crypto.subtle.importKey('raw',enc.encode(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=await crypto.subtle.sign('HMAC',key,enc.encode('central-staff-pin-v1:'+id.toLowerCase()+':'+pin));
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
export function createHandler(cfg: Config, rpc: Rpc) {
  const ready = validHex(cfg.pepper) && /^https:\/\/[^/]+$/.test(cfg.origin);
  return async (req: Request): Promise<Response> => {
    const origin=req.headers.get('origin');
    const allowed=origin!==null && (origin===cfg.origin || origin==='https://fukucity-shift.github.io');
    const headers: Record<string,string> = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
    if (ready && allowed && origin!==null) { headers['Access-Control-Allow-Origin']=origin; headers['Access-Control-Allow-Methods']='POST, OPTIONS'; headers['Access-Control-Allow-Headers']='content-type,x-central-entry,x-central-session,apikey,authorization'; }
    const out=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers});
    if (!ready) return out(503,{error:'現在は準備中です。'});
    if (origin && !allowed) return out(403,{error:'アクセスできません。'});
    if (req.method==='OPTIONS') return new Response(null,{status:204,headers});
    if (req.method!=='POST') return out(405,{error:'操作が無効です。'});
    const entry=req.headers.get('x-central-entry')||'';
    if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return out(415,{error:'形式が無効です。'});
    try {
      // Bound the request size before parsing. No secrets or request bodies are logged.
      const reader=req.body?.getReader(); if(!reader) return out(400,{error:'入力がありません。'});
      const parts: Uint8Array[]=[]; let size=0;
      while(true){const {value,done}=await reader.read(); if(done)break; size+=value.byteLength; if(size>100000){await reader.cancel();return out(413,{error:'入力内容が長すぎます。'});} parts.push(value);}
      const raw=new Uint8Array(size); let offset=0; for(const p of parts){raw.set(p,offset);offset+=p.byteLength;}
      let b:unknown; try {b=JSON.parse(new TextDecoder().decode(raw));} catch{return out(400,{error:'入力形式が無効です。'});}
      if(!obj(b))return out(400,{error:'入力形式が無効です。'});
      if(b.action==='admin_pin'){
        const auth=req.headers.get('authorization')||'';
        if(!/^Bearer [A-Za-z0-9_.-]+$/.test(auth)||!validUuid(b.id)||typeof b.pin!=='string'||!/^\d{4}$/.test(b.pin))return out(400,{error:'入力を確認してください。'});
        const digest=await pinDigest(cfg.pepper,b.id,b.pin);
        const r=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/central_night_admin',{method:'POST',headers:{apikey:Deno.env.get('SUPABASE_ANON_KEY')||'',Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({op:'pin',payload:{id:b.id,digest}}),signal:AbortSignal.timeout(15000)});
        if(!r.ok)return out(403,{error:'管理者権限と対象職員を確認してください。'});
        return out(200,await r.json());
      }
      if(!validHex(entry))return out(403,{error:'夜勤用の案内リンクを確認してください。'});
      const call=(op:string,payload:Record<string,unknown>={})=>rpc('central_night_staff_api',{op,entry,payload});
      if(b.action==='directory')return out(200,{staff:await call('directory')});
      if(b.action==='login'){
        if(!validUuid(b.staff_id)||typeof b.pin!=='string'||!/^\d{4}$/.test(b.pin))return out(400,{error:'氏名と4桁のPINを確認してください。'});
        const identity=await call('identity',{id:b.staff_id});
        if(!validUuid(identity))return out(401,{error:'職員を確認できません。'});
        const result=await call('login',{id:b.staff_id,identity,digest:await pinDigest(cfg.pepper,identity,b.pin)});
        if(obj(result)&&result.status==='ok'&&validHex(result.token))return out(200,{token:result.token});
        if(obj(result)&&result.status==='locked'&&typeof result.locked_until==='string'&&Number.isFinite(Date.parse(result.locked_until))){
          const until=new Date(result.locked_until).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',hour12:false});
          return out(423,{error:'5回の認証失敗によりロック中です。解除予定：'+until+'（日本時間）。',locked_until:result.locked_until});
        }
        if(obj(result)&&result.status==='invalid'&&typeof result.remaining==='number'&&Number.isInteger(result.remaining)&&result.remaining>=1&&result.remaining<=4)return out(401,{error:'PINが違います。残り'+result.remaining+'回で15分間ロックされます。'});
        return out(401,{error:'認証できません。氏名とPINを確認してください。'});
      }
      const token=req.headers.get('x-central-session')||'';
      if(!validHex(token))return out(401,{error:'ログインしてください。'});
      if(b.action==='periods')return out(200,{periods:await call('periods',{token})});
      if(b.action==='logout'){await call('logout',{token});return out(200,{ok:true});}
      if(!validUuid(b.period_id))return out(400,{error:'対象月を確認してください。'});
      if(b.action==='read')return out(200,{submission:await call('read',{token,period_id:b.period_id})});
      if(b.action==='save'){
        if(!obj(b.preferences)||!obj(b.day_notes)||typeof b.notes!=='string'||typeof b.submit!=='boolean'||!(b.expected_updated_at===null||typeof b.expected_updated_at==='string'))return out(400,{error:'入力内容を確認してください。'});
        // Staff identity is derived solely from the session token. No client staff_id or admin operation is accepted here.
        return out(200,{submission:await call('save',{token,period_id:b.period_id,preferences:b.preferences,day_notes:b.day_notes,notes:b.notes,submit:b.submit,expected_updated_at:b.expected_updated_at})});
      }
      return out(400,{error:'操作が無効です。'});
    } catch(e) {
      if(e instanceof RpcError){
        if(e.dbCode==='28000'&& !req.headers.get('x-central-session'))return out(403,{error:'夜勤の案内リンクを確認してください。'});
        if(e.dbCode==='28000')return out(401,{error:'ログインし直してください。'});
        if(e.message==='受付を締め切りました')return out(409,{error:e.message});
        if(e.message==='別の端末で更新されました。再読み込みしてください')return out(409,{error:e.message});
        if(['対象月がありません','日勤入力の対象外です','入力内容を確認してください','無効な日付','無効な希望区分','無効な備考日付','無効な日付別備考','ヤンキース勤務は施設長代理のみ入力可能です'].includes(e.message))return out(400,{error:e.message});
      }
      return out(503,{error:'通信またはサーバーのエラーです。再度お試しください。'});
    }
  };
}
export function makeRpc(url:string,key:string): Rpc {
  return async(name,args)=>{
    if(!url||!key)throw new Error('Server not configured');
    const headers:Record<string,string>={'Content-Type':'application/json',apikey:key};
    // A legacy service_role JWT uses Authorization. New server secret keys use apikey only.
    if(key.split('.').length===3)headers.Authorization='Bearer '+key;
    const r=await fetch(url.replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
    const data=await r.json();if(!r.ok)throw new RpcError(String(data?.code||''),String(data?.message||''));return data;
  };
}
declare const Deno: {env:{get(k:string):string|undefined};serve(h:(r:Request)=>Promise<Response>):unknown};
if(typeof Deno!=='undefined'){
  let key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
  try{const keys=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}'); if(typeof keys.default==='string')key=keys.default;}catch{}
  Deno.serve(createHandler({origin:Deno.env.get('CENTRAL_GATEWAY_ENABLED')==='true'?(Deno.env.get('CENTRAL_ALLOWED_ORIGIN')||''):'',pepper:Deno.env.get('CENTRAL_PIN_PEPPER')||''},makeRpc(Deno.env.get('SUPABASE_URL')||'',key)));
}
