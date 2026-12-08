import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, ChevronLeft, ChevronRight, ImagePlus, RotateCcw, Check, Settings2, Sparkles } from 'lucide-react';

export type BakrMenuItem = { id: string; label: string; hint?: string; to: string; group: string; icon: React.ComponentType<{size?:number; strokeWidth?:number}>; defaultImage?: string };
type Props = { open: boolean; onClose: () => void; onNavigate: (path:string) => void; items: BakrMenuItem[] };
const DB_NAME = 'bakr_pro_ui_media_v1';
const STORE = 'images';
const PREFIX = 'tile:';
function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open(DB_NAME,1);
    request.onupgradeneeded=()=>{ if(!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE); };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error || new Error('تعذر فتح قاعدة الصور'));
  });
}
export async function getStoredImage(id:string):Promise<Blob|null> {
  const db=await openDB();
  try {return await new Promise<Blob|null>((resolve,reject)=>{
    const request=db.transaction(STORE,'readonly').objectStore(STORE).get(PREFIX+id);
    request.onsuccess=()=>resolve(request.result instanceof Blob?request.result:null);
    request.onerror=()=>reject(request.error||new Error('تعذر قراءة الصورة'));
  });}finally{db.close();}
}
async function getAllImages():Promise<Record<string,Blob>> {
  const db=await openDB();
  try { return await new Promise((resolve,reject)=>{
    const out:Record<string,Blob>={};const tx=db.transaction(STORE,'readonly');
    const cursor=tx.objectStore(STORE).openCursor();
    cursor.onsuccess=()=>{const c=cursor.result;if(c){if(typeof c.key==='string'&&c.key.startsWith(PREFIX)&&c.value instanceof Blob)out[c.key.slice(PREFIX.length)]=c.value;c.continue();}else resolve(out);};
    cursor.onerror=()=>reject(cursor.error);
  }); } finally {db.close();}
}
export async function saveStoredImage(id:string,blob:Blob|null):Promise<void> {
  const db=await openDB();
  try {await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite');
    if(blob)tx.objectStore(STORE).put(blob,PREFIX+id);else tx.objectStore(STORE).delete(PREFIX+id);
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
}
export async function shrinkImage(file:File):Promise<Blob> {
  if(!file.type.startsWith('image/'))throw new Error('اختر صورة صحيحة');
  if(file.size>25*1024*1024)throw new Error('حجم الصورة أكبر من 25 ميجابايت');
  const objectUrl=URL.createObjectURL(file);
  try {
    const image=new Image();
    await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error('تعذر قراءة الصورة'));image.src=objectUrl;});
    const scale=Math.min(1,720/image.width,720/image.height);
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('تعذر معالجة الصورة');
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('تعذر ضغط الصورة')),'image/jpeg',0.78));
  }finally{URL.revokeObjectURL(objectUrl);}
}
const ui:Record<string,React.CSSProperties>={
  goldButton:{background:'linear-gradient(135deg,#e4c17b,#99703b)',border:'1px solid #f5d899',borderRadius:13,color:'#081b2e',padding:'11px 14px',fontWeight:900,cursor:'pointer',fontFamily:'inherit'},
  darkButton:{background:'#173550',border:'1px solid #9b824f',borderRadius:12,color:'#f4d89b',padding:'9px 12px',cursor:'pointer',fontFamily:'inherit'},
};
export default function BakrUltraMenu({open,onClose,onNavigate,items}:Props){
  const [group,setGroup]=useState('الكل');
  const [query,setQuery]=useState('');
  const [active,setActive]=useState(0);
  const [edit,setEdit]=useState(false);
  const [images,setImages]=useState<Record<string,string>>({});
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const touchX=useRef<number|null>(null);
  const imageUrls=useRef<Record<string,string>>({});
  const inputRef=useRef<HTMLInputElement>(null);
  const [selectedForUpload,setSelectedForUpload]=useState('');
  const groups=useMemo(()=>['الكل',...Array.from(new Set(items.map(x=>x.group)))],[items]);
  const filtered=useMemo(()=>items.filter(x=>(group==='الكل'||x.group===group)&&[x.label,x.hint||'',x.group].some(s=>s.toLowerCase().includes(query.trim().toLowerCase()))),[items,group,query]);
  const selected=filtered.length?filtered[((active%filtered.length)+filtered.length)%filtered.length]:null;
  useEffect(()=>{setActive(0)},[group,query]);
  useEffect(()=>{
    let alive=true;
    getAllImages().then(blobs=>{
      if(!alive)return;
      const next:Record<string,string>={};
      Object.entries(blobs).forEach(([id,blob])=>{const url=URL.createObjectURL(blob);imageUrls.current[id]=url;next[id]=url;});
      setImages(next);
    }).catch(e=>{if(alive)setError('تعذر قراءة الصور المحفوظة: '+String(e));});
    return ()=>{alive=false;Object.values(imageUrls.current).forEach(url=>URL.revokeObjectURL(url));imageUrls.current={};};
  },[]);
  useEffect(()=>{if(!open)return;const handle=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();if(e.key==='ArrowLeft')setActive(n=>n+1);if(e.key==='ArrowRight')setActive(n=>n-1);};window.addEventListener('keydown',handle);return()=>window.removeEventListener('keydown',handle)},[open,onClose]);
  if(!open)return null;
  const go=(item:BakrMenuItem)=>{if(edit)return;onClose();onNavigate(item.to)};
  const updateImage=async(file?:File)=>{
    if(!file||!selectedForUpload)return;
    setBusy(true);setError('');
    try{const blob=await shrinkImage(file);await saveStoredImage(selectedForUpload,blob);const old=imageUrls.current[selectedForUpload];if(old)URL.revokeObjectURL(old);const url=URL.createObjectURL(blob);imageUrls.current[selectedForUpload]=url;setImages(prev=>({...prev,[selectedForUpload]:url}));}
    catch(e){setError(e instanceof Error?e.message:'تعذر حفظ الصورة');}
    finally{setBusy(false);if(inputRef.current)inputRef.current.value='';}
  };
  const resetImage=async(id:string)=>{setBusy(true);setError('');try{await saveStoredImage(id,null);if(imageUrls.current[id])URL.revokeObjectURL(imageUrls.current[id]);delete imageUrls.current[id];setImages(prev=>{const next={...prev};delete next[id];return next;});}catch{setError('تعذر استعادة الصورة الأصلية');}finally{setBusy(false);}};
  const choose=(id:string)=>{setSelectedForUpload(id);inputRef.current?.click();};
  return <div dir="rtl" role="dialog" aria-modal="true" aria-label="مركز التحكم الذكي BAKR PRO" style={{position:'fixed',inset:0,zIndex:25000,background:'radial-gradient(ellipse at 50% 20%,#244a69 0%,#07192d 50%,#020b16 100%)',color:'#fff',fontFamily:'Tahoma,Arial,sans-serif',overflowY:'auto',padding:'max(18px,env(safe-area-inset-top)) 14px 90px',boxSizing:'border-box'}}>
    <div style={{maxWidth:720,margin:'0 auto'}}>
      <header style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}>
        <button type="button" onClick={onClose} aria-label="إغلاق" style={ui.darkButton}><X size={22}/></button>
        <div style={{textAlign:'center'}}><div style={{fontSize:23,fontWeight:950,color:'#f0cb80',letterSpacing:2}}>BAKR PRO <span style={{fontSize:11,verticalAlign:'middle',border:'1px solid #e7c078',borderRadius:8,padding:'3px 6px'}}>ULTRA</span></div><div style={{fontSize:11,color:'#b5c9dc',marginTop:5}}>مركز التحكم الذكي 360°</div></div>
        <button type="button" onClick={()=>setEdit(v=>!v)} style={edit?ui.goldButton:ui.darkButton} aria-label="تخصيص الصور"><Settings2 size={19}/></button>
      </header>
      <div style={{display:'flex',alignItems:'center',gap:9,margin:'20px 0 14px',background:'#0d2943',border:'1px solid #b68f54',borderRadius:15,padding:'9px 12px'}}><Search size={19} color="#e6c07a"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="ابحث عن أي قسم..." style={{flex:1,minWidth:0,color:'#fff',background:'transparent',border:0,outline:0,fontSize:14,fontFamily:'inherit'}}/></div>
      <div style={{display:'flex',gap:7,overflowX:'auto',paddingBottom:9}}>{groups.map(g=><button key={g} type="button" onClick={()=>setGroup(g)} style={{...(group===g?ui.goldButton:ui.darkButton),whiteSpace:'nowrap',fontSize:12,padding:'9px 12px'}}>{g}</button>)}</div>
      <div style={{textAlign:'center',color:'#e6c582',fontSize:12,marginTop:8}}><Sparkles size={14} style={{verticalAlign:'middle'}}/> اسحب البطاقات يمين أو يسار</div>
      <div onTouchStart={e=>{touchX.current=e.touches[0]?.clientX??null}} onTouchEnd={e=>{if(touchX.current===null)return;const dx=(e.changedTouches[0]?.clientX??touchX.current)-touchX.current;if(Math.abs(dx)>35)setActive(n=>n+(dx<0?1:-1));touchX.current=null;}} style={{height:310,perspective:'900px',position:'relative',overflow:'hidden',touchAction:'pan-y',display:'flex',justifyContent:'center',alignItems:'center'}}>
        {filtered.length===0?<div style={{color:'#bacbdb'}}>لا توجد أقسام مطابقة</div>:filtered.map((item,i)=>{
          let delta=i-(((active%filtered.length)+filtered.length)%filtered.length);
          if(delta>filtered.length/2)delta-=filtered.length;
          if(delta< -filtered.length/2)delta+=filtered.length;
          if(Math.abs(delta)>2)return null;
          const Icon=item.icon;const image=images[item.id]||item.defaultImage;
          return <button type="button" key={item.id} onClick={()=>{if(delta===0)go(item);else setActive(n=>n+delta)}} style={{position:'absolute',width:'min(60vw,230px)',height:240,background:'linear-gradient(155deg,#214b6a,#081b30 85%)',border:`${delta===0?2:1}px solid ${delta===0?'#f2d38d':'#806d51'}`,borderRadius:23,boxShadow:delta===0?'0 0 35px #c49a574a,0 18px 30px #000a':'0 15px 25px #0009',transform:`translateX(${-delta*73}%) translateZ(${-Math.abs(delta)*130}px) rotateY(${delta*24}deg) scale(${delta===0?1:.86})`,opacity:Math.abs(delta)===2?.45:1,zIndex:10-Math.abs(delta),transition:'transform .45s cubic-bezier(.2,.8,.2,1),opacity .4s',color:'#fff',padding:12,fontFamily:'inherit',cursor:'pointer',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:9}}>
            {image?<img src={image} alt="" style={{height:143,width:'100%',objectFit:'cover',borderRadius:15,border:'1px solid #cda768'}} onError={e=>{e.currentTarget.style.display='none'}}/>:<div style={{height:143,width:'100%',display:'grid',placeItems:'center',background:'#173d5b',borderRadius:15}}><Icon size={66} strokeWidth={1.4}/></div>}
            <strong style={{fontSize:15}}>{item.label}</strong><span style={{fontSize:10,color:'#b6c9da'}}>{item.hint}</span>
          </button>;
        })}
      </div>
      <div style={{display:'flex',justifyContent:'center',alignItems:'center',gap:18}}><button type="button" style={ui.darkButton} onClick={()=>setActive(n=>n-1)} aria-label="السابق"><ChevronRight size={21}/></button><span style={{fontSize:12,color:'#e4c481'}}>{filtered.length?((active%filtered.length+filtered.length)%filtered.length)+1:0} / {filtered.length}</span><button type="button" style={ui.darkButton} onClick={()=>setActive(n=>n+1)} aria-label="التالي"><ChevronLeft size={21}/></button></div>
      {selected&&<div style={{textAlign:'center',marginTop:20}}><button type="button" onClick={()=>go(selected)} disabled={edit} style={{...ui.goldButton,minWidth:200,opacity:edit?.5:1}}>فتح {selected.label}</button></div>}
      {edit&&selected&&<div style={{border:'1px solid #c7a264',borderRadius:18,background:'#0e2942',padding:15,marginTop:20,display:'grid',gap:11}}><strong style={{color:'#f3d28e'}}>تخصيص صورة: {selected.label}</strong><p style={{fontSize:12,color:'#bcd0df',margin:0}}>اختر صورة من المعرض. تحفظ داخل IndexedDB، وليس في مساحة localStorage المحدودة.</p><div style={{display:'flex',gap:9,flexWrap:'wrap'}}><button type="button" disabled={busy} style={ui.goldButton} onClick={()=>choose(selected.id)}><ImagePlus size={16} style={{verticalAlign:'middle'}}/> {busy?'جارٍ الحفظ...':'تغيير الصورة'}</button><button type="button" disabled={busy||!images[selected.id]} style={ui.darkButton} onClick={()=>void resetImage(selected.id)}><RotateCcw size={16} style={{verticalAlign:'middle'}}/> الأصلية</button><button type="button" style={ui.darkButton} onClick={()=>setEdit(false)}><Check size={16} style={{verticalAlign:'middle'}}/> تم</button></div></div>}
      {error&&<p role="alert" style={{color:'#ffb4b4',fontSize:12,textAlign:'center'}}>{error}</p>}
      <input ref={inputRef} type="file" accept="image/*" style={{display:'none'}} onChange={e=>void updateImage(e.target.files?.[0])}/>
      <p style={{textAlign:'center',fontSize:11,color:'#8faabd',marginTop:23}}>جميع أقسام التطبيق محفوظة، وتغيير الصور لا يمس البيانات المالية.</p>
    </div>
  </div>;
}
