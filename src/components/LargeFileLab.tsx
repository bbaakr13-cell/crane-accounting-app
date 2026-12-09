import { useState, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

// Dedicated synthetic-test directory. Never enumerate or delete user files.
const ROOT='BAKR_SYNTHETIC_FILE_LAB_V1';
const MiB=1024*1024;
const CHUNK=5*MiB;
const SIZES=[100,250,500] as const;
type Size=typeof SIZES[number];
type Manifest={version:1;size:Size;hashes:string[]};
type Progress={label:string;done:number;total:number};
let active=false;
const fileName=(i:number)=>'test-'+String(i).padStart(3,'0')+'.bin';
const path=(name:string)=>ROOT+'/'+name;
const directory=Directory.Data;
const style={padding:12,border:'1px solid #b99a60',borderRadius:10,background:'#143550',color:'#fff',fontWeight:700 as const,fontFamily:'inherit'};
async function ensureFolder(){
  try{await Filesystem.mkdir({path:ROOT,directory,recursive:true});}
  catch(e){const stat=await Filesystem.stat({path:ROOT,directory});if(stat.type!=='directory')throw e;}
}
async function files(){await ensureFolder();return (await Filesystem.readdir({path:ROOT,directory})).files;}
function isChunk(name:string){return /^test-0[0-9]{2}\.bin$/.test(name);}
async function inventory(){
  const entries=await files();
  const owned=entries.filter(f=>f.type==='file'&&(isChunk(f.name)||f.name==='manifest.json'));
  return {count:owned.filter(f=>isChunk(f.name)).length,bytes:owned.reduce((n,f)=>n+f.size,0),unexpected:entries.length-owned.length};
}
function toBase64(bytes:Uint8Array):Promise<string>{
  return new Promise((resolve,reject)=>{
    const r=new FileReader();
    r.onload=()=>typeof r.result==='string'?resolve(r.result.split(',')[1]):reject(new Error('تعذر ترميز الملف'));
    r.onerror=()=>reject(r.error);
    r.readAsDataURL(new Blob([bytes]));
  });
}
async function digest(bytes:Uint8Array){const hash=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');}
function makeBytes(){const bytes=new Uint8Array(CHUNK);for(let i=0;i<bytes.length;i+=65536)crypto.getRandomValues(bytes.subarray(i,i+65536));return bytes;}
async function readBytes(name:string){
  const p=path(name);
  const stat=await Filesystem.stat({path:p,directory});
  if(stat.type!=='file'||stat.size!==CHUNK)throw new Error('حجم الملف غير مطابق: '+name);
  const r=await Filesystem.readFile({path:p,directory});
  if(r.data instanceof Blob)return new Uint8Array(await r.data.arrayBuffer());
  const raw=atob(r.data);
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}
function validManifest(value:unknown):Manifest{
  const m=value as Manifest;
  if(!m||m.version!==1||!SIZES.includes(m.size)||!Array.isArray(m.hashes)||m.hashes.length!==m.size/5||m.hashes.some(h=>typeof h!=='string'||!/^[0-9a-f]{64}$/.test(h)))throw new Error('اختبار محفوظ غير مكتمل أو غير صالح');
  return m;
}
async function loadManifest(){
  const r=await Filesystem.readFile({path:path('manifest.json'),directory,encoding:Encoding.UTF8});
  const raw=typeof r.data==='string'?r.data:await r.data.text();
  return validManifest(JSON.parse(raw));
}
async function verify(m:Manifest,report:(p:Progress)=>void){
  const start=performance.now();
  const entries=await files();
  if(entries.length!==m.hashes.length+1||!entries.some(f=>f.name==='manifest.json'&&f.type==='file'))throw new Error('عدد الملفات غير مطابق');
  for(let i=0;i<m.hashes.length;i++){
    const bytes=await readBytes(fileName(i));
    if(bytes.byteLength!==CHUNK||await digest(bytes)!==m.hashes[i])throw new Error('فشل تطابق المحتوى: '+fileName(i));
    report({label:'قراءة والتحقق SHA-256',done:i+1,total:m.hashes.length});
  }
  return (performance.now()-start)/1000;
}
async function writeTest(size:Size,report:(p:Progress)=>void){
  const info=await inventory();
  if(info.count||info.bytes||info.unexpected)throw new Error('احذف ملفات الاختبار السابق يدويًا قبل إنشاء اختبار جديد');
  const total=size/5,hashes:string[]=[];
  const start=performance.now();
  for(let i=0;i<total;i++){
    report({label:'حفظ الملفات',done:i,total});
    const bytes=makeBytes();
    hashes.push(await digest(bytes));
    const name=fileName(i);
    await Filesystem.writeFile({path:path(name),directory,data:await toBase64(bytes)});
    const stat=await Filesystem.stat({path:path(name),directory});
    if(stat.size!==CHUNK)throw new Error('فشل حفظ الحجم الصحيح: '+name);
    report({label:'حفظ الملفات',done:i+1,total});
  }
  const m:Manifest={version:1,size,hashes};
  await Filesystem.writeFile({path:path('manifest.json'),directory,encoding:Encoding.UTF8,data:JSON.stringify(m)});
  const writeSeconds=(performance.now()-start)/1000;
  const readSeconds=await verify(await loadManifest(),report);
  return {size,total,writeSeconds,readSeconds};
}
async function clean(){
  const entries=await files();
  for(const f of entries){
    if(f.type==='file'&&(isChunk(f.name)||f.name==='manifest.json'))await Filesystem.deleteFile({path:path(f.name),directory});
  }
  const remaining=await inventory();
  if(remaining.count||remaining.bytes)throw new Error('بقيت بعض ملفات الاختبار');
  return remaining;
}
export default function LargeFileLab(){
  const [size,setSize]=useState<Size>(100);
  const [busy,setBusy]=useState(false);
  const [progress,setProgress]=useState<Progress|null>(null);
  const [message,setMessage]=useState('');
  const [stored,setStored]=useState<number|null>(null);
  useEffect(()=>{if(Capacitor.isNativePlatform())void inventory().then(v=>setStored(v.bytes)).catch(()=>{});},[]);
  async function act(kind:'write'|'verify'|'clean'){
    if(active)return;
    if(!Capacitor.isNativePlatform()){setMessage('الاختبار مخصص لنسخة Android التجريبية');return;}
    if(kind==='write'&&!window.confirm('سيتم إنشاء '+size+' MiB من ملفات وهمية في مساحة التطبيق الخاصة. تأكد من توفر مساحة كافية واترك التطبيق مفتوحًا. متابعة؟'))return;
    if(kind==='clean'&&!window.confirm('حذف ملفات هذا المختبر الوهمية فقط؟'))return;
    active=true;setBusy(true);setMessage('');setProgress(null);
    try{
      if(kind==='write'){
        const r=await writeTest(size,setProgress);
        setMessage('نجح حفظ '+r.total+' ملف بحجم '+r.size+' MiB والتحقق الكامل من المحتوى. زمن الإنشاء والحفظ: '+r.writeSeconds.toFixed(2)+' ثانية. زمن القراءة والتحقق: '+r.readSeconds.toFixed(2)+' ثانية.');
      }else if(kind==='verify'){
        const m=await loadManifest();
        const t=await verify(m,setProgress);
        setMessage('نجحت إعادة قراءة '+m.hashes.length+' ملف بحجم '+m.size+' MiB. تطابقت جميع بصمات SHA-256. الزمن: '+t.toFixed(2)+' ثانية.');
      }else{
        const r=await clean();
        setMessage('تم حذف ملفات الاختبار فقط. '+(r.unexpected?'بقيت ملفات غير معروفة لم يتم لمسها.':'لا توجد ملفات اختبار متبقية.'));
      }
    }catch(e){setMessage('لم يكتمل الاختبار: '+(e instanceof Error?e.message:String(e))+' — عند وجود ملفات اختبار جزئية استخدم زر مسح ملفات الاختبار فقط.');}
    finally{try{setStored((await inventory()).bytes);}catch{}active=false;setBusy(false);}
  }
  return <section dir="rtl" style={{background:'#0d253b',border:'1px solid #b99a60',borderRadius:16,padding:14,margin:'14px 0',color:'#fff'}}>
    <h2 style={{fontSize:18,color:'#efd49a',marginTop:0}}>مختبر الملفات كبيرة الحجم</h2>
    <p style={{fontSize:13,lineHeight:1.8}}>ملفات ثنائية وهمية عشوائية، 5 MiB لكل ملف. الاختبار يقيس الحفظ والقراءة وسلامة المحتوى، وليس عرض الصور أو PDF. لا يستخدم ملفاتك الحقيقية ولا يحذفها.</p>
    <p>المساحة المستخدمة في المختبر: {stored===null?'غير معروفة':(stored/MiB).toFixed(2)+' MiB'}</p>
    <div style={{display:'grid',gap:8}}>
      <select disabled={busy} value={size} onChange={e=>setSize(Number(e.target.value) as Size)} style={style}>{SIZES.map(n=><option key={n} value={n}>{n} MiB — {n/5} ملف</option>)}</select>
      <button type="button" disabled={busy} onClick={()=>void act('write')} style={{...style,background:'#e7c77e',color:'#10283d'}}>إنشاء واختبار {size} MiB</button>
      <button type="button" disabled={busy} onClick={()=>void act('verify')} style={style}>تحقق من الملفات بعد إعادة فتح التطبيق</button>
      <button type="button" disabled={busy} onClick={()=>void act('clean')} style={{...style,background:'#642e36'}}>مسح ملفات الاختبار فقط</button>
    </div>
    {busy&&<p>اترك التطبيق مفتوحًا أثناء الاختبار.</p>}
    {progress&&<div><p>{progress.label}: {progress.done} / {progress.total}</p><progress style={{width:'100%'}} value={progress.done} max={progress.total}/></div>}
    {message&&<p role="status" style={{lineHeight:1.8,color:'#f0cf87'}}>{message}</p>}
  </section>;
}
