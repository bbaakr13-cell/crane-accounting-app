import { useRef, useState } from 'react';
import { supabase, readOfflineDatabaseForBackup, restoreOfflineDatabaseFromBackup } from '../lib/supabase-device-test';

const counts = {customers:2000,jobs:10000,invoices:10000,payments:20000,expenses:1000};
const total = Object.values(counts).reduce((a,b)=>a+b,0);
const tables = ['equipment','customers','jobs','expenses','payments','invoices','monthly_equipment_days','settings','job_types'];
const marker = 'bakr-device-test-v1';
type Row = Record<string, any>;
function check(result: {data:any;error:any}) { if(result.error) throw result.error; return result.data; }
function empty() { return Object.fromEntries(tables.map(t=>[t,[] as Row[]])); }
function record(table:string,i:number) { return {id:'device-test-'+table+'-'+i,name:'Synthetic '+table+' '+i,amount:i+1,created_at:'2026-01-01T00:00:00Z'}; }
async function estimate() {
  try { const v = await navigator.storage?.estimate?.(); return v ? 'تقدير حصة تخزين WebView: '+Math.round((v.quota??0)/1048576)+' MB، الاستخدام المقدر: '+Math.round((v.usage??0)/1048576)+' MB' : 'تقدير الحصة غير متاح'; } catch { return 'تقدير الحصة غير متاح'; }
}
async function verify() {
  const db = await readOfflineDatabaseForBackup();
  if (!db.settings.some(r=>r.id===marker&&r.complete===true)) throw new Error('لا يوجد اختبار مكتمل؛ شغّل إنشاء السجلات أولاً');
  for(const [table,count] of Object.entries(counts)) {
    const rows = db[table];
    if(rows.length!==count) throw new Error('عدد غير مطابق: '+table+' '+rows.length);
    const byId = new Map(rows.map(r=>[r.id,r]));
    for(let i=0;i<count;i++){
      const expected=record(table,i), actual=byId.get(expected.id);
      if(!actual || actual.amount!==expected.amount || actual.name!==expected.name || actual.created_at!==expected.created_at) throw new Error('سجل غير مطابق: '+expected.id);
    }
  }
}
export default function StorageDeviceTest(){
  const busyRef=useRef(false);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('جاهز للاختبار');
  const [lines,setLines]=useState<string[]>([]);
  const [quota,setQuota]=useState('');
  function add(s:string){setLines(v=>[...v,s]);}
  async function run(mode:'write'|'verify'|'clear'){
    if(busyRef.current)return;
    if(mode==='write'&&!window.confirm('إنشاء 43 ألف سجل وهمي داخل قاعدة اختبار منفصلة؟'))return;
    if(mode==='clear'&&!window.confirm('مسح السجلات الوهمية فقط؟'))return;
    busyRef.current=true;setBusy(true);setLines([]);setStatus('جارٍ الاختبار...');
    try{
      if(mode==='write'){
        const start=performance.now();
        await restoreOfflineDatabaseFromBackup(empty());
        for(const [table,count] of Object.entries(counts)){
          const t=performance.now();
          check(await supabase.from(table).insert(Array.from({length:count},(_,i)=>record(table,i))));
          add(table+': '+count.toLocaleString('en-US')+' — '+Math.round(performance.now()-t)+' ms');
          await new Promise<void>(resolve=>setTimeout(resolve,0));
        }
        check(await supabase.from('settings').insert({id:marker,complete:true}));
        await verify();
        add('تم التحقق من محتوى '+total.toLocaleString('en-US')+' سجل — '+Math.round(performance.now()-start)+' ms');
        const id='device-test-invoices-9999';
        check(await supabase.from('invoices').update({amount:42}).eq('id',id));
        const changed=check(await supabase.from('invoices').eq('id',id).single());
        if(changed.amount!==42)throw new Error('فشل اختبار التعديل');
        check(await supabase.from('invoices').update({amount:10000}).eq('id',id));
        check(await supabase.from('expenses').insert({id:'device-test-probe',amount:1}));
        check(await supabase.from('expenses').delete().eq('id','device-test-probe'));
        await verify();
        add('نجح التعديل والحذف والتحقق النهائي');
        setStatus('نجح الحفظ. أغلق التطبيق وافتحه ثم اضغط تحقق من البيانات.');
      }else if(mode==='verify'){
        const start=performance.now();
        await verify();
        add('تمت قراءة والتحقق من '+total.toLocaleString('en-US')+' سجل — '+Math.round(performance.now()-start)+' ms');
        setStatus('نجحت قراءة السجلات الوهمية المحفوظة.');
      }else{
        await restoreOfflineDatabaseFromBackup(empty());
        const db=await readOfflineDatabaseForBackup();
        if(Object.values(db).some(rows=>rows.length!==0))throw new Error('لم يتم إفراغ قاعدة الاختبار');
        setStatus('تم مسح السجلات الوهمية فقط');
      }
      setQuota(await estimate());
    }catch(e){setStatus('فشل الاختبار: '+(e instanceof Error?e.message:String(e)));setQuota(await estimate());}
    finally{busyRef.current=false;setBusy(false);}
  }
  const button={width:'100%',padding:12,borderRadius:12,border:'1px solid #c99c52',background:'#12314b',color:'#fff',fontWeight:700 as const,fontFamily:'inherit'};
  return <section dir="rtl" style={{margin:'20px 0',padding:16,border:'1px solid #c99c52',borderRadius:18,background:'#0b2238',color:'#fff'}}>
    <h2 style={{fontSize:18,color:'#f8d993',margin:'0 0 8px'}}>مختبر التخزين — BAKR PRO TEST</h2>
    <p style={{fontSize:13,lineHeight:1.8}}>اختبار فعلي على الجهاز لقاعدة IndexedDB باستخدام نسخة من نفس كود التخزين وباسم قاعدة منفصل. لا يضيف سجلات إلى حسابات التطبيق. لا يقيس سعة الصور أو السائقين أو الأداء الكامل للواجهة.</p>
    <div style={{display:'grid',gap:8}}>
      <button type="button" disabled={busy} style={button} onClick={()=>void run('write')}>إنشاء واختبار 43,000 سجل وهمي</button>
      <button type="button" disabled={busy} style={button} onClick={()=>void run('verify')}>تحقق من البيانات المحفوظة</button>
      <button type="button" disabled={busy} style={button} onClick={()=>void run('clear')}>مسح بيانات الاختبار فقط</button>
    </div>
    <p role="status" style={{fontWeight:700,lineHeight:1.7}}>{status}</p>
    {lines.map((line,i)=><div key={i} style={{fontSize:12,padding:'4px 0',direction:'auto'}}>{line}</div>)}
    {quota&&<p style={{fontSize:11,lineHeight:1.8}}>{quota} — ليس قياساً لمساحة الجهاز الحرة.</p>}
  </section>;
}
