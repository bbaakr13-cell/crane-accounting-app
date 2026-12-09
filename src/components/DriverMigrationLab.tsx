import { useRef, useState } from 'react';
import { testDriverCopy, copyLegacyDrivers, readDriverCopy } from '../lib/driverMigrationCopy';

export default function DriverMigrationLab(){
  const lock=useRef(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [result,setResult]=useState<{drivers:number;photos:number;imageBytes:number;elapsed:number;kind:string}|null>(null);
  async function run(kind:'synthetic'|'legacy'|'verify'){
    if(lock.current)return;
    lock.current=true;setBusy(true);setMessage('');setResult(null);
    const start=performance.now();
    try{
      if(kind==='verify'){
        const rows=await readDriverCopy('bakr_driver_migration_synthetic_v1');
        if(rows.length!==1000||rows.some((r,i)=>r.id!==i+1||r.salary!==3000+i||r.withdrawals!==i*5||typeof r.driverImage!=='string'||!r.driverImage.startsWith('data:image/')))throw new Error('لم تتطابق نتائج الاختبار المحفوظة؛ شغّل الاختبار أولاً');
        setMessage('نجحت إعادة قراءة 1000 سجل والتحقق من الرواتب والسلف والصور الأساسية.');
      }else{
        const r=kind==='synthetic'?await testDriverCopy(1000):await copyLegacyDrivers();
        setResult({...r,elapsed:Math.round(performance.now()-start),kind:kind==='synthetic'?'بيانات وهمية':'نسخة من بيانات هذه النسخة فقط'});
        setMessage('نجح التحقق الكامل من تطابق البيانات والصور. لم تُحذف بيانات المصدر.');
      }
    }catch(e){setMessage('لم يكتمل الاختبار: '+(e instanceof Error?e.message:String(e)));}
    finally{lock.current=false;setBusy(false);}
  }
  return <section dir="rtl" style={{border:'1px solid #b99a60',borderRadius:16,padding:14,margin:'14px 0',background:'#10283d',color:'#fff'}}>
    <h2 style={{fontSize:18,color:'#efd49a',margin:'0 0 8px'}}>مختبر نقل بيانات السائقين</h2>
    <p style={{fontSize:13,lineHeight:1.8}}>اختبار مستقل لنقل نسخة من بيانات السائقين والصور. لا يغيّر الحسابات الحالية ولا يحذف المصدر. الصور الوهمية صغيرة؛ هذا ليس اختباراً للصور الكبيرة.</p>
    <div style={{display:'grid',gap:8}}>
      <button type="button" disabled={busy} onClick={()=>void run('synthetic')} style={{padding:12,borderRadius:10,background:'#e7c77e',color:'#10283d',fontWeight:700}}>اختبار 1000 سائق و1500 صورة وهمية</button>
      <button type="button" disabled={busy} onClick={()=>void run('verify')} style={{padding:10,borderRadius:10,border:'1px solid #b99a60',color:'white',background:'#143550'}}>تحقق من الاختبار المحفوظ بعد إعادة الفتح</button>
      <button type="button" disabled={busy} onClick={()=>{if(window.confirm('نسخ سجلات السائقين من هذه النسخة التجريبية فقط دون حذف المصدر؟'))void run('legacy');}} style={{padding:10,borderRadius:10,border:'1px solid #b99a60',color:'white',background:'#143550'}}>اختبار نسخ السائقين الحاليين (إن وجدوا)</button>
    </div>
    {busy&&<p role="status">جاري الاختبار…</p>}
    {result&&<div style={{padding:10,marginTop:10,background:'#071727',borderRadius:10,lineHeight:1.8}}>{result.kind}<br/>السائقون: {result.drivers}<br/>الصور: {result.photos}<br/>زمن الاختبار: {result.elapsed} ms<br/>حجم نصوص الصور: {(result.imageBytes/1024).toFixed(1)} KB</div>}
    {message&&<p role="status" style={{lineHeight:1.8}}>{message}</p>}
  </section>;
}
