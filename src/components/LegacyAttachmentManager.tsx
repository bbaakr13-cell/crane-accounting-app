import { useEffect,useRef,useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory,Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { attachmentBlob,type Attachment } from '../lib/legacyAttachmentCatalog';
import { readActiveAttachmentCatalog,assertActiveAttachment,removeActiveAttachment,type ActiveAttachmentCatalog } from '../lib/activeAttachmentCatalog';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const btn={padding:10,border:'1px solid #b99a60',borderRadius:10,color:'#fff',background:'#143550',fontFamily:'inherit',fontWeight:700 as const};
const ROOT='BAKR_ATTACHMENT_SHARE_V1';
const fmt=(n:number)=>n>=1048576?(n/1048576).toFixed(2)+' MiB':(n/1024).toFixed(1)+' KiB';
const image=/^image\/(png|jpeg|gif|webp|bmp)$/i;
function base64(blob:Blob):Promise<string>{return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>typeof r.result==='string'?resolve(r.result.split(',')[1]):reject(new Error('تعذر قراءة الملف'));r.onerror=()=>reject(r.error);r.readAsDataURL(blob);});}
function safeName(a:Attachment){
 const extension=a.mime==='application/pdf'?'pdf':a.mime==='image/jpeg'?'jpg':a.mime==='image/png'?'png':a.mime==='image/webp'?'webp':a.mime==='image/gif'?'gif':a.mime==='image/bmp'?'bmp':'bin';
 const stem=a.name.replace(/\.[^.]+$/,'').normalize('NFC').replace(/[^\p{L}\p{N}_ -]/gu,'_').slice(0,80)||'attachment';
 return stem+'.'+extension;
}
export default function LegacyAttachmentManager(){
 const [snap,setSnap]=useState<ActiveAttachmentCatalog>(()=>({items:[],sources:{},errors:[]}));
 const [expanded,setExpanded]=useState(false);
 const [busy,setBusy]=useState(false);
 const lock=useRef(false);
 const [query,setQuery]=useState('');
 const [filter,setFilter]=useState('all');
 const [message,setMessage]=useState('');
 const [preview,setPreview]=useState<{item:Attachment;url:string}|null>(null);
 const [page,setPage]=useState(1);
 const [pages,setPages]=useState(0);
 const [pdfError,setPdfError]=useState('');
 const canvas=useRef<HTMLCanvasElement>(null);
 async function refresh(){setSnap(await readActiveAttachmentCatalog());setPreview(null);}
 useEffect(()=>{if(expanded)void act(refresh);},[expanded]);
 useEffect(()=>()=>{if(preview?.url)URL.revokeObjectURL(preview.url);},[preview?.url]);
 useEffect(()=>{
   if(preview?.item.mime!=='application/pdf'||!preview.url)return;
   let stopped=false;let task:any;let render:any;
   setPdfError('');
   void(async()=>{try{
     const lib=await import('pdfjs-dist');if(stopped)return;
     lib.GlobalWorkerOptions.workerSrc=workerUrl;
     task=lib.getDocument({url:preview.url,isEvalSupported:false,enableXfa:false});
     const doc=await task.promise;if(stopped)return;setPages(doc.numPages);
     const p=await doc.getPage(page);if(stopped||!canvas.current)return;
     const base=p.getViewport({scale:1});const view=p.getViewport({scale:Math.min(1.6,1000/base.width)});
     const el=canvas.current;el.width=Math.ceil(view.width);el.height=Math.ceil(view.height);
     render=p.render({canvas:el,canvasContext:el.getContext('2d')!,viewport:view} as any);await render.promise;
   }catch(e){if(!stopped)setPdfError('تعذرت معاينة PDF: '+String(e));}})();
   return()=>{stopped=true;try{render?.cancel();}catch{}void task?.destroy()?.catch(()=>{});};
 },[preview?.url,page]);
 async function act(fn:()=>Promise<void>){
   if(lock.current)return;
   lock.current=true;setBusy(true);setMessage('');
   try{await fn();}catch(e){setMessage('تعذر إكمال العملية: '+(e instanceof Error?e.message:String(e)));}finally{lock.current=false;setBusy(false);}
 }
 function open(a:Attachment){void act(async()=>{
   await assertActiveAttachment(a,snap);setPage(1);setPages(0);setPdfError('');
   if(!image.test(a.mime)&&a.mime!=='application/pdf'){setPreview(null);setMessage('لا توجد معاينة داخلية لهذا النوع؛ يمكنك مشاركته.');return;}
   setPreview({item:a,url:URL.createObjectURL(attachmentBlob(a))});
 });}
 function share(a:Attachment){void act(async()=>{
   await assertActiveAttachment(a,snap);
   if(!Capacitor.isNativePlatform())throw new Error('المشاركة متاحة في تطبيق Android');
   const f=await Filesystem.writeFile({directory:Directory.Cache,path:ROOT+'/'+crypto.randomUUID()+'/'+safeName(a),data:await base64(attachmentBlob(a)),recursive:true});
   await Share.share({title:a.name,files:[f.uri],dialogTitle:'مشاركة المرفق'});
   setMessage('فُتحت المشاركة. تأكد من وصول الملف قبل حذفه.');
 });}
 function remove(a:Attachment){
   if(!window.confirm('حذف المرفق فقط: '+a.label+' — '+a.owner+'؟ سيبقى السجل المالي وبياناته. تأكد من حفظ نسخة خارجية إن احتجتها. الحذف نهائي.'))return;
   void act(async()=>{const bytes=await removeActiveAttachment(a,snap);await refresh();setMessage('تم حذف المرفق وحده ('+fmt(bytes)+' من محتوى الملف). لا يمثل هذا قياسًا للمساحة الحرة على الجهاز.');});
 }
 const shown=snap.items.filter(a=>(filter==='all'||a.kind===filter)&&[a.owner,a.label,a.name].join(' ').toLowerCase().includes(query.toLowerCase()));
 return <section dir="rtl" style={{background:'#0d253b',border:'1px solid #b99a60',borderRadius:16,padding:14,margin:'14px 0',color:'#fff'}}>
   <button type="button" disabled={busy} onClick={()=>setExpanded(x=>!x)} style={{...btn,width:'100%',textAlign:'right',fontSize:17,color:'#efd49a'}}>مرفقات السائقين والمعدات {expanded?'▴':'▾'}</button>
   <p style={{fontSize:13,lineHeight:1.8}}>تظهر الصور والمستندات الموجودة في سجلات هذه النسخة فقط. لا يصل هذا الاختبار إلى تطبيقك الأساسي، ويقرأ المرفقات من مصدر التخزين المعتمد. حذف المرفق لا يحذف السائق أو المعدة، لكنه يزيل الملف من سجله الحالي.</p>
   {expanded&&<>
     <p>{snap.items.length} مرفق — {fmt(snap.items.reduce((n,a)=>n+a.size,0))}</p>
     <button type="button" disabled={busy} onClick={()=>void act(refresh)} style={btn}>فحص وتحديث القائمة</button>
     <div style={{display:'grid',gap:8,marginTop:10}}>
       <input style={btn} placeholder="بحث بالاسم أو نوع المستند" value={query} onChange={e=>setQuery(e.target.value)}/>
       <select style={btn} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">جميع المرفقات</option><option value="driver">صور السائقين</option><option value="document">مستندات المعدات</option></select>
     </div>
     {snap.errors.length>0&&<p role="alert">تعذر فحص بعض السجلات. لم تُحذف البيانات. {snap.errors.join('؛ ')}</p>}
     {message&&<p role="status" style={{color:'#f0cf87',lineHeight:1.8}}>{message}</p>}
     {preview&&<div style={{border:'1px solid #ad8b52',padding:10,borderRadius:12,marginTop:10}}>
       <strong>{preview.item.label} — {preview.item.owner}</strong>
       {preview.item.mime==='application/pdf'?<><canvas ref={canvas} style={{width:'100%',height:'auto',background:'#fff'}}/><p>صفحة {page} / {pages||'…'}</p>{pdfError&&<p>{pdfError}</p>}<button style={btn} disabled={page<=1} onClick={()=>setPage(p=>p-1)}>السابق</button>{' '}<button style={btn} disabled={!pages||page>=pages} onClick={()=>setPage(p=>p+1)}>التالي</button></>:<img src={preview.url} alt={preview.item.label} style={{width:'100%',maxHeight:420,objectFit:'contain'}}/>}
       <div style={{display:'flex',gap:6,flexWrap:'wrap'}}><button style={btn} disabled={busy} onClick={()=>share(preview.item)}>مشاركة</button><button style={{...btn,background:'#642e36'}} disabled={busy} onClick={()=>remove(preview.item)}>حذف المرفق</button><button style={btn} onClick={()=>setPreview(null)}>إغلاق</button></div>
     </div>}
     {shown.map(a=><div key={a.source+JSON.stringify(a.path)} style={{border:'1px solid #52677a',borderRadius:12,padding:10,marginTop:10,overflowWrap:'anywhere'}}>
       <strong>{a.label}</strong><div>{a.owner}</div><small>{a.name} — {fmt(a.size)}</small>
       <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:8}}><button type="button" style={btn} disabled={busy} onClick={()=>open(a)}>معاينة</button><button type="button" style={btn} disabled={busy} onClick={()=>share(a)}>مشاركة</button><button type="button" style={{...btn,background:'#642e36'}} disabled={busy} onClick={()=>remove(a)}>حذف المرفق</button></div>
     </div>)}
     {!shown.length&&<p>لا توجد مرفقات مطابقة. أضف صورة لسائق تجريبي أو مستندًا لمعدة تجريبية من أقسام التطبيق، ثم حدّث القائمة.</p>}
   </>}
 </section>;
}
