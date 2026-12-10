import {createDriverStore, USE_DRIVER_IDB} from '../lib/driverStore';
import { exportVaultBackup, inspectVaultFile, restoreVaultBackup } from '../lib/vaultBackup';
import type { VaultBackup } from '../lib/vaultBackupFormat';
import LegacyAttachmentManager from '../components/LegacyAttachmentManager';
import LargeFileLab from '../components/LargeFileLab';
import DriverMigrationLab from '../components/DriverMigrationLab';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const ROOT = 'BAKR_MANAGED_FILES_V1';
const SHARE_ROOT = 'BAKR_MANAGED_SHARE_V1';
const LIMIT = 25 * 1024 * 1024;
type Item = { key:string; name:string; size:number; date:number };
type Preview = { item:Item; url?:string; text?:string; pdf?:true };
const btn = { background:'#143550', color:'#fff', border:'1px solid #ad8b52', borderRadius:12, padding:'10px 14px', fontFamily:'inherit', fontWeight:700 as const, cursor:'pointer' };
const card = {background:'#0d253b',border:'1px solid #8d7952',borderRadius:16,padding:14,marginBottom:12};
const keyPattern = /^[a-f0-9-]{36}__[\p{L}\p{N}_. ()-]{1,120}$/u;
const imagePattern = /\.(png|jpe?g|webp|gif|bmp)$/i;
const textPattern = /\.(txt|csv|json|log)$/i;
const pdfPattern = /\.pdf$/i;
function safeName(name:string){return name.normalize('NFC').replace(/[^\p{L}\p{N}_. ()-]/gu,'_').replace(/^\.+/,'').slice(-120)||'file';}
function validate(key:string){if(!keyPattern.test(key)||key.includes('..')&&key.split('__')[1]==='..')throw new Error('اسم ملف غير صالح');return key;}
function dataPath(key:string){return ROOT+'/'+validate(key);}
function mime(name:string){
  if(pdfPattern.test(name))return 'application/pdf';
  if(/\.png$/i.test(name))return 'image/png';
  if(/\.jpe?g$/i.test(name))return 'image/jpeg';
  if(/\.webp$/i.test(name))return 'image/webp';
  if(/\.gif$/i.test(name))return 'image/gif';
  if(/\.bmp$/i.test(name))return 'image/bmp';
  if(textPattern.test(name))return 'text/plain';
  return 'application/octet-stream';
}
function sizeText(n:number){return n>=1048576?(n/1048576).toFixed(2)+' MB':(n/1024).toFixed(1)+' KB';}
function base64(blob:Blob):Promise<string>{return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>typeof r.result==='string'?resolve(r.result.slice(r.result.indexOf(',')+1)):reject(new Error('تعذر قراءة الملف'));r.onerror=()=>reject(r.error);r.readAsDataURL(blob);});}
async function ensureFolder(){try{await Filesystem.mkdir({path:ROOT,directory:Directory.Data,recursive:true});}catch(e){const stat=await Filesystem.stat({path:ROOT,directory:Directory.Data});if(stat.type!=='directory')throw e;}}
async function list():Promise<Item[]>{
  await ensureFolder();
  const r=await Filesystem.readdir({path:ROOT,directory:Directory.Data});
  return r.files.filter(f=>f.type==='file'&&keyPattern.test(f.name)).map(f=>({key:f.name,name:f.name.slice(38),size:f.size,date:f.mtime??0})).sort((a,b)=>b.size-a.size);
}
async function readBlob(item:Item){
  const stat=await Filesystem.stat({path:dataPath(item.key),directory:Directory.Data});
  if(stat.type!=='file'||stat.size>LIMIT)throw new Error('لا يمكن فتح ملف أكبر من 25 MB');
  const r=await Filesystem.readFile({path:dataPath(item.key),directory:Directory.Data});
  if(r.data instanceof Blob)return new Blob([r.data],{type:mime(item.name)});
  const raw=atob(r.data); const bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return new Blob([bytes],{type:mime(item.name)});
}
function StorageOverview(){
  const [rows,setRows]=useState<Awaited<ReturnType<ReturnType<typeof createDriverStore>['load']>>['rows']>([]);
  const [estimate,setEstimate]=useState<StorageEstimate>({});
  const [expanded,setExpanded]=useState(false);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const [preview,setPreview]=useState('');
  const fields=['driverImage','equipmentImage'] as const;
  async function refresh(){try{setEstimate(await navigator.storage?.estimate?.()??{});}catch{}try{if(!USE_DRIVER_IDB)throw new Error('تخزين السائقين الجديد غير مفعل');setRows((await createDriverStore().load()).rows);setStatus('');}catch(e){setStatus(String(e));}}
  useEffect(()=>{void refresh();},[]);
  const photos=rows.flatMap(row=>fields.flatMap(field=>typeof row[field]==='string'&&String(row[field]).startsWith('data:image/')?[{id:row.id,name:String(row.name??row.id),field,value:String(row[field]),bytes:new Blob([String(row[field])]).size}]:[])).sort((a,b)=>b.bytes-a.bytes);
  async function remove(p:typeof photos[number]){
    if(busy||!window.confirm('حذف الصورة فقط؟ لن يحذف حساب السائق. قد تبقى نسخة قديمة في النسخ الاحتياطية.'))return;
    setBusy(true);try{const store=createDriverStore(),state=await store.load();const row=state.rows.find(x=>String(x.id)===String(p.id));if(!row||row[p.field]!==p.value)throw new Error('تغيرت الصورة؛ حدث القائمة');const saved=await store.save(state.rows.map(x=>String(x.id)===String(p.id)?{...x,[p.field]:''}:x),state.revision);setRows(saved.rows);setPreview('');setStatus('تم حذف الصورة من السجل النشط');window.dispatchEvent(new Event('bakr-pro-drivers-updated'));}catch(e){setStatus('لم يتم الحذف: '+String(e));}finally{setBusy(false);}
  }
  return <section style={card}><h2 style={{color:'#f0cf87'}}>BAKR PRO STORAGE</h2><p>تخزين الويب المستخدم: {estimate.usage==null?'غير متاح':sizeText(estimate.usage)}</p><p>حصة الويب المتبقية: {estimate.quota==null||estimate.usage==null?'غير متاح':sizeText(Math.max(0,estimate.quota-estimate.usage))}</p>{estimate.quota&&estimate.usage!=null?<><progress style={{width:'100%',accentColor:'#e6bd64'}} max={estimate.quota} value={Math.min(estimate.usage,estimate.quota)}/>{estimate.usage/estimate.quota>=.8&&<p>تنبيه: اقتربت حصة الويب من الامتلاء</p>}</>:null}<p style={{fontSize:12}}>تقدير حصة الويب وليس مساحة الجوال الكلية.</p><h3>السائقون وصورهم</h3><p>{rows.length} سائق — {photos.length} صورة — {sizeText(photos.reduce((n,p)=>n+p.bytes,0))}</p><p style={{fontSize:12}}>حجم نص الصور النشطة تقديري، لا يشمل النسخ القديمة.</p><button style={btn} onClick={()=>setExpanded(!expanded)}>{expanded?'إغلاق التفاصيل':'إدارة الصور'}</button>{' '}<button style={btn} disabled={busy} onClick={()=>void refresh()}>تحديث</button>{expanded&&photos.map(p=><div key={String(p.id)+p.field} style={{borderTop:'1px solid #496078',padding:'12px 0'}}><strong>{p.name}</strong><p>{p.field==='driverImage'?'صورة السائق':'صورة المعدة'} — {sizeText(p.bytes)}</p><button style={btn} onClick={()=>setPreview(preview===String(p.id)+p.field?'':String(p.id)+p.field)}>معاينة</button>{' '}<button style={{...btn,background:'#642e36'}} disabled={busy} onClick={()=>void remove(p)}>حذف الصورة فقط</button>{preview===String(p.id)+p.field&&<img src={p.value} alt="معاينة" style={{width:'100%',maxHeight:260,objectFit:'contain'}}/>}</div>)}<p role="status">{status}</p></section>;
}

export default function StorageManagerPage(){
  const nav=useNavigate();
  const input=useRef<HTMLInputElement>(null);
  const backupInput=useRef<HTMLInputElement>(null);
  const [pendingBackup,setPendingBackup]=useState<VaultBackup|null>(null);
  const [backupStatus,setBackupStatus]=useState('');
  const canvas=useRef<HTMLCanvasElement>(null);
  const busyRef=useRef(false);
  const [busy,setBusy]=useState(false);
  const [items,setItems]=useState<Item[]>([]);
  const [query,setQuery]=useState('');
  const [sort,setSort]=useState<'size'|'date'>('size');
  const [msg,setMsg]=useState('');
  const [preview,setPreview]=useState<Preview|null>(null);
  const [page,setPage]=useState(1);
  const [pages,setPages]=useState(0);
  const [pdfError,setPdfError]=useState('');
  const [selected,setSelected]=useState<string[]>([]);
  async function refresh(){const next=await list();setItems(next);setSelected(s=>s.filter(k=>next.some(x=>x.key===k)));}
  async function act(fn:()=>Promise<void>){
    if(busyRef.current)return;busyRef.current=true;setBusy(true);setMsg('');
    try{if(!Capacitor.isNativePlatform())throw new Error('هذه النسخة من إدارة الملفات مخصصة لتطبيق أندرويد');await fn();}
    catch(e){setMsg('تعذر إكمال العملية: '+(e instanceof Error?e.message:String(e)));}finally{busyRef.current=false;setBusy(false);}
  }
  useEffect(()=>{void act(refresh);},[]);
  useEffect(()=>()=>{if(preview?.url)URL.revokeObjectURL(preview.url);},[preview?.url]);
  useEffect(()=>{
    if(!preview?.pdf||!preview.url)return;
    let cancelled=false;let task:any;let render:any;
    setPdfError('');
    void (async()=>{try{
      const lib=await import('pdfjs-dist');
      if(cancelled)return;
      lib.GlobalWorkerOptions.workerSrc=workerUrl;
      task=lib.getDocument({url:preview.url,isEvalSupported:false,enableXfa:false});
      const doc=await task.promise;if(cancelled)return;setPages(doc.numPages);
      const p=await doc.getPage(Math.min(page,doc.numPages));if(cancelled||!canvas.current)return;
      const base=p.getViewport({scale:1});const view=p.getViewport({scale:Math.min(1.6,1000/base.width)});
      const el=canvas.current;el.width=Math.ceil(view.width);el.height=Math.ceil(view.height);
      render=p.render({canvas:el,canvasContext:el.getContext('2d')!,viewport:view} as any);await render.promise;
    }catch(e){if(!cancelled)setPdfError('تعذرت المعاينة: '+String(e));}})();
    return()=>{cancelled=true;try{render?.cancel();}catch{}void task?.destroy()?.catch(()=>{});};
  },[preview?.url,preview?.pdf,page]);
  async function importFiles(files:File[]){
    await act(async()=>{await ensureFolder();let done=0;const errors:string[]=[];
      for(const f of files){try{
        if(f.size>LIMIT)throw new Error('الحد الحالي للملف الواحد 25 MB');
        const key=crypto.randomUUID()+'__'+safeName(f.name);
        await Filesystem.writeFile({path:dataPath(key),directory:Directory.Data,data:await base64(f)});
        const stat=await Filesystem.stat({path:dataPath(key),directory:Directory.Data});
        if(stat.size!==f.size)throw new Error('حجم النسخة لا يطابق الأصل');
        done++;
      }catch(e){errors.push(f.name+': '+String(e));}}
      await refresh();setMsg('تم حفظ '+done+' ملف داخل الخزانة. الأصل خارج التطبيق لم يتغير.'+(errors.length?' أخطاء: '+errors.join('؛ '):''));
    });
  }
  function open(item:Item){void act(async()=>{
    const blob=await readBlob(item);setPage(1);setPages(0);setPdfError('');
    if(imagePattern.test(item.name))setPreview({item,url:URL.createObjectURL(blob)});
    else if(pdfPattern.test(item.name))setPreview({item,url:URL.createObjectURL(blob),pdf:true});
    else if(textPattern.test(item.name))setPreview({item,text:await blob.slice(0,65536).text()});
    else setPreview({item,text:'لا توجد معاينة داخلية لهذا النوع. يمكنك مشاركته وفتحه بتطبيق مناسب.'});
  });}
  function share(item:Item){void act(async()=>{
    const blob=await readBlob(item);
    const result=await Filesystem.writeFile({path:SHARE_ROOT+'/'+validate(item.key)+'/'+safeName(item.name),directory:Directory.Cache,data:await base64(blob),recursive:true});
    await Share.share({title:item.name,files:[result.uri],dialogTitle:'اختر التطبيق أو الشخص للمشاركة'});
    setMsg('تم فتح المشاركة. تأكد من وصول الملف قبل حذفه.');
  });}
  function remove(keys:string[]){const chosen=items.filter(x=>keys.includes(x.key));if(!chosen.length)return;
    if(!window.confirm('حذف نهائي لـ '+chosen.length+' ملف ('+sizeText(chosen.reduce((s,x)=>s+x.size,0))+') من خزانة التطبيق فقط؟ لا يمكن التراجع.'))return;
    void act(async()=>{let done=0;const failures:string[]=[];
      for(const item of chosen){try{await Filesystem.deleteFile({path:dataPath(item.key),directory:Directory.Data});done++;try{await Filesystem.deleteFile({path:SHARE_ROOT+'/'+validate(item.key)+'/'+safeName(item.name),directory:Directory.Cache});}catch{}if(preview?.item.key===item.key)setPreview(null);}catch(e){failures.push(item.name+': '+String(e));}}
      await refresh();setMsg('تم حذف '+done+' ملف.'+(failures.length?' تعذر حذف: '+failures.join('؛ '):''));
    });
  }
  const shown=items.filter(x=>x.name.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>sort==='size'?b.size-a.size:b.date-a.date);
  const total=items.reduce((s,x)=>s+x.size,0);
  return <main dir="rtl" style={{padding:'24px 14px 100px',maxWidth:700,margin:'auto',color:'#fff',background:'#071727',minHeight:'100vh',fontFamily:'inherit'}}>
    <button type="button" style={btn} onClick={()=>nav('/settings')}>رجوع للإعدادات</button>{' '}<button type="button" style={btn} onClick={()=>nav('/')}>الرئيسية</button>
    <p style={{fontSize:12,color:'#e3c98f'}}>BAKR FILES TEST — Build {import.meta.env.VITE_BAKR_TEST_BUILD || 'dev'}</p>
    <h1 style={{color:'#f0cf87',fontSize:25,margin:'20px 0 8px'}}>إدارة مساحة التخزين</h1>
    <p style={{fontSize:13,lineHeight:1.8}}>خزانة الملفات الخاصة بالتطبيق التجريبي. أضف ملفات من جهازك، عاينها، شاركها أو احذفها بنفسك. لا تتضمن حساباتك أو ملفات تطبيقك الأساسي أو النسخ الاحتياطية القديمة. لا يوجد حذف تلقائي هنا.</p>
    <section style={card}>
      <h2 style={{color:'#f0cf87',fontSize:18}}>نسخ احتياطي لخزانة الملفات</h2>
      <p style={{fontSize:13,lineHeight:1.8}}>نسخة مستقلة للصور والملفات الموجودة في الخزانة فقط (حتى 30 MiB). لا تشمل الحسابات أو المختبرات. الملف غير مشفر؛ احفظه في حساب Google Drive الخاص بك ولا تشاركه مع الآخرين.</p>
      <div style={{display:'grid',gap:8}}>
        <button type="button" disabled={busy||!items.length} style={btn} onClick={()=>void act(async()=>{setBackupStatus('جارٍ تجهيز النسخة والتحقق...');try{const result=await exportVaultBackup();setBackupStatus('تم تجهيز '+result.count+' ملف ('+sizeText(result.total)+'). اختر Google Drive وتأكد من ظهور النسخة هناك.');}catch(e){setBackupStatus('فشل تصدير النسخة: '+String(e));}})}>حفظ نسخة الخزانة ومشاركتها</button>
        <input hidden ref={backupInput} type="file" accept=".json,application/json" onChange={e=>{const file=e.target.files?.[0];e.currentTarget.value='';if(!file)return;void act(async()=>{setPendingBackup(null);setBackupStatus('جارٍ فحص النسخة...');try{const verified=await inspectVaultFile(file);setPendingBackup(verified);setBackupStatus('نجح التحقق من جميع الملفات. لم تبدأ الاستعادة بعد.');}catch(e){setBackupStatus('تم رفض النسخة: '+String(e));}});}}/>
        <button type="button" disabled={busy} style={btn} onClick={()=>backupInput.current?.click()}>اختيار وفحص نسخة محفوظة</button>
        {pendingBackup&&<div style={{border:'1px solid #8d7952',borderRadius:10,padding:10}}>
          <p>{pendingBackup.files.length} ملف — {sizeText(pendingBackup.files.reduce((n,f)=>n+f.size,0))}</p>
          <p style={{fontSize:12}}>الاستعادة تضيف الملفات فقط، وتتجاوز الملفات المتطابقة بالمفتاح والمحتوى، ولا تستبدل الملفات الموجودة.</p>
          <button type="button" disabled={busy} style={{...btn,background:'#385f40'}} onClick={()=>{if(!window.confirm('استعادة ملفات هذه النسخة دون استبدال الملفات الحالية؟'))return;void act(async()=>{setBackupStatus('جارٍ الاستعادة والتحقق...');try{const result=await restoreVaultBackup(pendingBackup);setPendingBackup(null);setBackupStatus('تمت الاستعادة: '+result.added+' ملف مضاف، '+result.skipped+' متطابق تم تجاوزه، '+result.renamed+' تعارض محفوظ باسم مستقل.');}catch(e){setBackupStatus('تعذرت الاستعادة: '+String(e));}finally{await refresh();}});}}>استعادة الملفات بعد التحقق</button>{' '}
          <button type="button" disabled={busy} style={btn} onClick={()=>{setPendingBackup(null);setBackupStatus('تم إلغاء الاستعادة.');}}>إلغاء</button>
        </div>}
      </div>
      {backupStatus&&<p role="status" style={{fontSize:13,color:'#f0cf87',lineHeight:1.8,overflowWrap:'anywhere'}}>{backupStatus}</p>}
    </section>
    <StorageOverview />
    <LegacyAttachmentManager />
    <LargeFileLab />
    <DriverMigrationLab />
    <section style={card}><strong style={{fontSize:25,color:'#f0cf87'}}>{sizeText(total)}</strong><p>{items.length} ملف محفوظ في الخزانة</p>
      <input hidden ref={input} type="file" multiple onChange={e=>{const f=Array.from(e.target.files??[]);e.target.value='';if(f.length)void importFiles(f);}}/>
      <button type="button" style={btn} disabled={busy} onClick={()=>input.current?.click()}>إضافة صور أو ملفات</button>{' '}
      <button type="button" style={btn} disabled={busy} onClick={()=>void act(refresh)}>تحديث القائمة</button>
    </section>
    <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="ابحث باسم الملف" style={{...btn,width:'100%',marginBottom:10,boxSizing:'border-box'}}/>
    <select value={sort} onChange={e=>setSort(e.target.value as 'size'|'date')} style={{...btn,marginBottom:12}}><option value="size">الأكبر أولاً</option><option value="date">الأحدث أولاً</option></select>
    <p role="status" style={{lineHeight:1.8,color:'#f0cf87',overflowWrap:'anywhere'}}>{busy?'جارٍ تنفيذ العملية… ':''}{msg}</p>
    {selected.length>0&&<section style={card}>المحدد: {selected.length} ملف — {sizeText(items.filter(x=>selected.includes(x.key)).reduce((s,x)=>s+x.size,0))}<div><button type="button" disabled={busy} style={{...btn,background:'#642e36'}} onClick={()=>remove(selected)}>حذف المحدد</button>{' '}<button type="button" style={btn} onClick={()=>setSelected([])}>إلغاء التحديد</button></div></section>}
    {preview&&<section style={card}>
      <h2 style={{overflowWrap:'anywhere',fontSize:16}}>{preview.item.name}</h2><p>{sizeText(preview.item.size)}</p>
      {preview.pdf?<><div style={{background:'white',overflow:'hidden'}}><canvas ref={canvas} style={{width:'100%',height:'auto'}}/></div><p>صفحة {page} / {pages||'…'}</p>{pdfError&&<p>{pdfError}</p>}<button type="button" style={btn} disabled={page<=1} onClick={()=>setPage(p=>p-1)}>السابق</button>{' '}<button type="button" style={btn} disabled={!pages||page>=pages} onClick={()=>setPage(p=>p+1)}>التالي</button></>:preview.url?<img src={preview.url} alt={preview.item.name} style={{width:'100%',maxHeight:400,objectFit:'contain'}}/>:<pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:300,overflow:'auto'}}>{preview.text}</pre>}
      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:10}}><button type="button" style={btn} disabled={busy} onClick={()=>share(preview.item)}>مشاركة الملف</button><button type="button" style={{...btn,background:'#642e36'}} disabled={busy} onClick={()=>remove([preview.item.key])}>حذف نهائي</button><button type="button" style={btn} onClick={()=>setPreview(null)}>إغلاق المعاينة</button></div>
    </section>}
    {shown.map(item=><section style={card} key={item.key}><label style={{display:'flex',gap:10,alignItems:'center',overflowWrap:'anywhere'}}><input type="checkbox" checked={selected.includes(item.key)} onChange={e=>setSelected(s=>e.target.checked?[...s,item.key]:s.filter(k=>k!==item.key))}/><strong>{item.name}</strong></label><p style={{fontSize:13,color:'#b9d0e1'}}>{sizeText(item.size)} {item.date? ' — '+new Date(item.date).toLocaleDateString('ar-SA'):''}</p><div style={{display:'flex',gap:6,flexWrap:'wrap'}}><button type="button" disabled={busy} style={btn} onClick={()=>open(item)}>معاينة</button><button type="button" disabled={busy} style={btn} onClick={()=>share(item)}>مشاركة</button><button type="button" disabled={busy} style={{...btn,background:'#642e36'}} onClick={()=>remove([item.key])}>حذف</button></div></section>)}
    {!shown.length&&<p style={{textAlign:'center',padding:20,color:'#b9d0e1'}}>لا توجد ملفات في القائمة.</p>}
  </main>;
}
