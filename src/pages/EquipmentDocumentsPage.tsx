import { USE_EQUIPMENT_DOCUMENT_IDB, createEquipmentDocumentStore } from '@/lib/equipmentDocumentStore';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, BellRing, CalendarDays, ChevronDown, ChevronUp,
  FileDown, FilePlus2, FolderOpen, Plus, Save, Trash2,
  Upload, UserRound, Wrench
} from 'lucide-react';
import jsPDF from 'jspdf';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { AppLayout } from '@/components/layout/AppLayout';

const STORAGE_KEY = 'crane_accounting_equipment_documents_v1';

type StoredFile = { name: string; mime: string; dataUrl: string };

type DocumentInfo = {
  id: string; title: string; number: string; issueDate: string;
  expiryDate: string; notes: string; file?: StoredFile | null;
};

type DriverInfo = {
  name: string; phone: string; iqamaNumber: string; iqamaExpiry: string;
  licenseNumber: string; licenseExpiry: string; tuvNumber: string;
  tuvIssueDate: string; tuvExpiryDate: string;
  iqamaFile?: StoredFile | null; licenseFile?: StoredFile | null; tuvFile?: StoredFile | null;
};

type EquipmentFile = {
  id: string; name: string; brand: string; capacity: string; model: string; year: string;
  plateNumber: string; chassisNumber: string; serialNumber: string;
  image?: StoredFile | null;
  registration: DocumentInfo; craneTuv: DocumentInfo; insurance: DocumentInfo;
  driver: DriverInfo; extraDocuments: DocumentInfo[]; notes: string;
};

const id = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const emptyDoc = (title:string):DocumentInfo => ({id:id(),title,number:'',issueDate:'',expiryDate:'',notes:'',file:null});
const emptyDriver = ():DriverInfo => ({
  name:'',phone:'',iqamaNumber:'',iqamaExpiry:'',licenseNumber:'',licenseExpiry:'',
  tuvNumber:'',tuvIssueDate:'',tuvExpiryDate:'',iqamaFile:null,licenseFile:null,tuvFile:null
});
const createEquipment = ():EquipmentFile => ({
  id:id(),name:'',brand:'',capacity:'',model:'',year:'',plateNumber:'',chassisNumber:'',serialNumber:'',image:null,
  registration:emptyDoc('رخصة سير الكرين'),craneTuv:emptyDoc('TUV الكرين'),insurance:emptyDoc('التأمين'),
  driver:emptyDriver(),extraDocuments:[],notes:''
});
function normalize(x:any):EquipmentFile {
  const n=createEquipment();
  return {...n,...x,
    registration:{...n.registration,...(x?.registration||{})},
    craneTuv:{...n.craneTuv,...(x?.craneTuv||{})},
    insurance:{...n.insurance,...(x?.insurance||{})},
    driver:{...n.driver,...(x?.driver||{})},
    extraDocuments:Array.isArray(x?.extraDocuments)?x.extraDocuments.map((d:any)=>({...emptyDoc('مستند إضافي'),...d})):[]
  };
}
function daysUntil(v:string){
  if(!v)return null; const t=new Date();t.setHours(0,0,0,0);const d=new Date(`${v}T00:00:00`);
  if(Number.isNaN(d.getTime()))return null; return Math.ceil((d.getTime()-t.getTime())/86400000);
}
function status(v:string){
  const d=daysUntil(v);
  if(d===null)return {key:'missing',text:'بدون تاريخ',cls:'text-slate-400 bg-slate-500/10 border-slate-500/20'};
  if(d<0)return {key:'expired',text:'منتهي',cls:'text-red-400 bg-red-500/10 border-red-500/20'};
  if(d===0)return {key:'expired',text:'ينتهي اليوم',cls:'text-red-400 bg-red-500/10 border-red-500/20'};
  if(d<=30)return {key:'soon',text:`باقي ${d} يوم`,cls:'text-amber-400 bg-amber-500/10 border-amber-500/20'};
  return {key:'valid',text:`ساري • ${d} يوم`,cls:'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'};
}
function toStored(file:File):Promise<StoredFile>{
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve({name:file.name,mime:file.type||'application/octet-stream',dataUrl:String(r.result||'')});r.onerror=()=>reject(r.error);r.readAsDataURL(file);});
}
function blob64(blob:Blob):Promise<string>{
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onloadend=()=>{const s=String(r.result||'');resolve(s.includes(',')?s.split(',')[1]:s)};r.onerror=()=>reject(r.error);r.readAsDataURL(blob);});
}

export function EquipmentDocumentsPage(){
  const navigate=useNavigate();
  const [items,setItems]=useState<EquipmentFile[]>([]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [screen,setScreen]=useState<'center'|'file'>('center');
  const [query,setQuery]=useState('');
  const [busy,setBusy]=useState(false);

  const itemsRef=useRef<EquipmentFile[]>([]);
  const revisionRef=useRef(0);
  const queueRef=useRef<Promise<void>>(Promise.resolve());
  const failedRef=useRef(false);
  const loadedRef=useRef(false);
  const pendingRef=useRef(0);
  const [loadReady,setLoadReady]=useState(false);
  const [pending,setPending]=useState(0);
  const [storageError,setStorageError]=useState('');
  const storeRef=useRef<ReturnType<typeof createEquipmentDocumentStore>|null>(null);
  function store(){return storeRef.current??(storeRef.current=createEquipmentDocumentStore());}
  useEffect(()=>{
    let alive=true;
    void (async()=>{
      try{
        let rows:EquipmentFile[];
        if(USE_EQUIPMENT_DOCUMENT_IDB){
          const state=await store().load();
          revisionRef.current=state.revision;
          rows=state.rows.map(normalize);
        }else{
          const raw=localStorage.getItem(STORAGE_KEY);
          const a=raw===null?[]:JSON.parse(raw);
          if(!Array.isArray(a))throw new Error('صيغة المستندات غير صالحة');
          rows=a.map(normalize);
        }
        if(alive){itemsRef.current=rows;setItems(rows);loadedRef.current=true;setLoadReady(true);}
      }catch(e){if(alive)setStorageError('تعذرت قراءة المستندات؛ لم يتم تعديل البيانات: '+String(e));}
    })();
    return()=>{alive=false;};
  },[]);
  const selected=useMemo(()=>items.find(x=>x.id===selectedId)||null,[items,selectedId]);
  const persist=(next:EquipmentFile[]):boolean=>{
    if(!loadedRef.current||failedRef.current||deletingRef.current)return false;
    if(!USE_EQUIPMENT_DOCUMENT_IDB){
      try{localStorage.setItem(STORAGE_KEY,JSON.stringify(next));itemsRef.current=next;setItems(next);return true;}
      catch(e){setStorageError('لم يُحفظ التعديل: '+String(e));return false;}
    }
    const snapshot=structuredClone(next);
    itemsRef.current=next;setItems(next);
    pendingRef.current++;setPending(pendingRef.current);
    queueRef.current=queueRef.current.then(async()=>{
      if(failedRef.current)return;
      try{
        const saved=await store().save(snapshot,revisionRef.current);
        revisionRef.current=saved.revision;
      }catch(e){
        failedRef.current=true;
        setStorageError('تعذر حفظ بعض التعديلات. لا تغلق الصفحة قبل مراجعة الحالة: '+String(e));
      }
    }).finally(()=>{pendingRef.current--;setPending(pendingRef.current);});
    return true;
  };
  const deletingRef=useRef(false);
  async function removeEquipment(id:string){
    if(deletingRef.current||failedRef.current||!loadedRef.current)return;
    if(!USE_EQUIPMENT_DOCUMENT_IDB){
      if(persist(itemsRef.current.filter(x=>x.id!==id))){setSelectedId(null);setScreen('center');}
      return;
    }
    deletingRef.current=true;
    setBusy(true);
    try{
      await queueRef.current;
      if(failedRef.current)throw new Error('توجد تعديلات غير محفوظة');
      const result=await store().removeToTrash(id,revisionRef.current);
      revisionRef.current=result.state.revision;
      const rows=result.state.rows.map(normalize);
      itemsRef.current=rows;setItems(rows);setSelectedId(null);setScreen('center');
      window.dispatchEvent(new Event('bakr-pro-recycle-bin-updated'));
    }catch(e){setStorageError('لم تُنقل المعدة إلى السلة: '+String(e));}
    finally{deletingRef.current=false;setBusy(false);}
  }
  async function confirmSaved(){
    await queueRef.current;
    if(failedRef.current||!loadedRef.current){alert('لم تكتمل عملية الحفظ؛ راجع التنبيه.');return;}
    if(!USE_EQUIPMENT_DOCUMENT_IDB&&!persist(itemsRef.current))return;
    alert('تم الحفظ');
  }
  function leave(action:()=>void){
    if(pendingRef.current){alert('جاري حفظ المستندات، حاول بعد اكتمال الحفظ.');return;}
    if(failedRef.current&&!window.confirm('توجد تعديلات غير محفوظة. هل تريد الخروج دون حفظها؟'))return;
    action();
  }
  const storageNotice=storageError?<p role="alert" className="p-3 mb-3 rounded-xl bg-red-500/10 text-red-300 text-sm">{storageError}</p>:pending>0?<p role="status" className="p-2 text-amber-300 text-xs">جاري حفظ المستندات…</p>:USE_EQUIPMENT_DOCUMENT_IDB?<p className="text-emerald-300 text-xs mb-3">التخزين الجديد · محفوظ</p>:null;
  const update=(fn:(x:EquipmentFile)=>EquipmentFile)=>{if(selected)persist(itemsRef.current.map(x=>x.id===selected.id?fn(x):x));};
  const field=(k:keyof EquipmentFile,v:any)=>update(x=>({...x,[k]:v}));
  const doc=(k:'registration'|'craneTuv'|'insurance',f:keyof DocumentInfo,v:any)=>update(x=>({...x,[k]:{...x[k],[f]:v}}));
  const driver=(f:keyof DriverInfo,v:any)=>update(x=>({...x,driver:{...x.driver,[f]:v}}));
  const add=()=>{const e=createEquipment();if(persist([e,...itemsRef.current])){setSelectedId(e.id);setScreen('file');}};

  const global=useMemo(()=>{
    const a:{key:string}[]=[];
    items.forEach(e=>[e.registration.expiryDate,e.craneTuv.expiryDate,e.insurance.expiryDate,e.driver.iqamaExpiry,e.driver.licenseExpiry,e.driver.tuvExpiryDate].forEach(d=>a.push({key:status(d).key})));
    return {valid:a.filter(x=>x.key==='valid').length,soon:a.filter(x=>x.key==='soon').length,expired:a.filter(x=>x.key==='expired').length};
  },[items]);

  if(!loadReady)return <AppLayout><div dir="rtl" className="p-4">{storageNotice||<p className="text-white">جاري قراءة المستندات…</p>}<button className="text-amber-300" onClick={()=>navigate(-1)}>رجوع</button></div></AppLayout>;
  if(screen==='center'){
    const list=items.filter(e=>`${e.name} ${e.brand} ${e.capacity} ${e.driver.name}`.toLowerCase().includes(query.toLowerCase()));
    return <AppLayout><div dir="rtl" className="pb-24">
      <Header title="مركز المستندات" sub="BAAKR PRO • إدارة ملفات الكرينات والمشغلين" back={()=>leave(()=>navigate(-1))} add={add}/>
      {storageNotice}
      <div className="grid grid-cols-3 gap-2 mb-4">
        <Summary n={global.valid} label="سارية" c="emerald"/><Summary n={global.soon} label="قريبة" c="amber"/><Summary n={global.expired} label="منتهية" c="red"/>
      </div>
      <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="بحث عن كرين أو سائق..." className="w-full h-13 mb-4 px-4 rounded-2xl bg-[#0b1524] border border-white/10 text-white outline-none"/>
      {!list.length?<div className="rounded-[26px] border border-dashed border-white/10 bg-[#0b1524] p-8 text-center"><Wrench className="w-12 h-12 text-slate-600 mx-auto mb-3"/><b className="text-white">لا توجد معدات</b><p className="text-slate-500 text-xs mt-2">أضف أول كرين وابدأ المحفظة الرقمية</p></div>:
      <div className="space-y-4">{list.map(e=><EquipmentCard key={e.id} e={e} open={()=>{setSelectedId(e.id);setScreen('file')}}/>)}</div>}
      <button onClick={add} className="w-full h-14 mt-5 rounded-2xl bg-gradient-to-l from-amber-500 to-orange-500 text-black font-black flex items-center justify-center gap-2"><Plus className="w-5 h-5"/>إضافة كرين جديد</button>
    </div></AppLayout>;
  }

  if(!selected)return <AppLayout><div/> </AppLayout>;

  const complete=[selected.registration.file,selected.craneTuv.file,selected.insurance.file,selected.driver.iqamaFile,selected.driver.licenseFile,selected.driver.tuvFile].filter(Boolean).length;
  const alerts=[
    ['رخصة سير الكرين',selected.registration.expiryDate],['TUV الكرين',selected.craneTuv.expiryDate],['التأمين',selected.insurance.expiryDate],
    ['إقامة السائق',selected.driver.iqamaExpiry],['رخصة السائق',selected.driver.licenseExpiry],['TUV السائق',selected.driver.tuvExpiryDate]
  ].filter(([,d])=>{const n=daysUntil(d);return n!==null&&n<=30}).sort((a,b)=>(daysUntil(a[1])??9999)-(daysUntil(b[1])??9999));

  async function pdf(){
    if(busy)return;
    try{
      setBusy(true);
      const p=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});
      const pageW=210,pageH=297,margin=14;

      const safeText=(v:string)=>v&&v.trim()?v:'-';
      const addHeader=(title:string,subtitle?:string)=>{
        p.setFillColor(7,17,29);p.rect(0,0,pageW,38,'F');
        p.setTextColor(255,255,255);p.setFont('helvetica','bold');p.setFontSize(19);p.text('BAAKR PRO',margin,15);
        p.setFontSize(12);p.text(title,margin,25);
        if(subtitle){p.setFont('helvetica','normal');p.setFontSize(8);p.setTextColor(180,190,205);p.text(subtitle,margin,32);}
        p.setTextColor(25,25,25);
      };
      const addInfo=(label:string,value:string,x:number,y:number)=>{
        p.setFont('helvetica','bold');p.setFontSize(8);p.setTextColor(105,115,130);p.text(label,x,y);
        p.setFontSize(11);p.setTextColor(25,25,25);p.text(safeText(value),x,y+6);
      };
      const addImagePage=(title:string,file?:StoredFile|null,number?:string,expiry?:string)=>{
        if(!file)return;
        p.addPage();addHeader(title,file.name);
        addInfo('Document No.',number||'',margin,48);addInfo('Expiry',expiry||'',110,48);
        if(file.mime.startsWith('image/') && file.dataUrl){
          try{
            const props=p.getImageProperties(file.dataUrl);
            const maxW=pageW-margin*2,maxH=pageH-76;
            const ratio=Math.min(maxW/props.width,maxH/props.height);
            const w=props.width*ratio,h=props.height*ratio;
            p.addImage(file.dataUrl,props.fileType||'JPEG',(pageW-w)/2,68,w,h,undefined,'FAST');
          }catch(err){console.error('PDF image error',err);p.setFontSize(12);p.text('Unable to render document image.',margin,75);}
        }else{
          p.setDrawColor(210,215,225);p.roundedRect(margin,70,pageW-margin*2,70,4,4,'S');
          p.setFont('helvetica','bold');p.setFontSize(16);p.text('PDF DOCUMENT',pageW/2,96,{align:'center'});
          p.setFont('helvetica','normal');p.setFontSize(10);p.text(file.name,pageW/2,108,{align:'center',maxWidth:150});
          p.setFontSize(8);p.setTextColor(100,110,125);p.text('The original PDF is stored in the BAAKR PRO document record.',pageW/2,122,{align:'center'});
        }
      };

      // Professional cover
      p.setFillColor(7,17,29);p.rect(0,0,pageW,pageH,'F');
      p.setFillColor(245,158,11);p.rect(0,0,7,pageH,'F');
      p.setTextColor(255,255,255);p.setFont('helvetica','bold');p.setFontSize(27);p.text('BAAKR PRO',18,35);
      p.setTextColor(245,158,11);p.setFontSize(14);p.text('CRANE DIGITAL DOCUMENT FILE',18,47);
      if(selected.image?.dataUrl){
        try{const pr=p.getImageProperties(selected.image.dataUrl);const mw=174,mh=82,r=Math.min(mw/pr.width,mh/pr.height);const w=pr.width*r,h=pr.height*r;p.addImage(selected.image.dataUrl,pr.fileType||'JPEG',18,62,w,h,undefined,'FAST');}catch{}
      }
      p.setTextColor(255,255,255);p.setFontSize(21);p.text(safeText(selected.name),18,162);
      p.setFont('helvetica','normal');p.setFontSize(11);p.setTextColor(185,195,210);
      p.text(`Brand: ${safeText(selected.brand)}`,18,174);p.text(`Capacity: ${safeText(selected.capacity)}`,18,183);p.text(`Model: ${safeText(selected.model)}`,18,192);p.text(`Plate: ${safeText(selected.plateNumber)}`,18,201);p.text(`Driver: ${safeText(selected.driver.name)}`,18,210);
      p.setDrawColor(245,158,11);p.line(18,225,192,225);p.setFontSize(9);p.text('Crane + operator documents in one professional file',18,238);

      // Summary page
      p.addPage();addHeader('DOCUMENT SUMMARY','Crane and operator document status');
      let y=52;
      const row=(name:string,num:string,exp:string)=>{p.setFillColor(247,249,252);p.roundedRect(margin,y,pageW-margin*2,19,3,3,'F');p.setFont('helvetica','bold');p.setFontSize(10);p.setTextColor(25,25,25);p.text(name,margin+4,y+7);p.setFont('helvetica','normal');p.setFontSize(8);p.setTextColor(90,100,115);p.text(`No: ${safeText(num)}   Expiry: ${safeText(exp)}`,margin+4,y+14);y+=23;};
      row('Crane Registration',selected.registration.number,selected.registration.expiryDate);row('Crane TUV',selected.craneTuv.number,selected.craneTuv.expiryDate);row('Insurance',selected.insurance.number,selected.insurance.expiryDate);row('Driver Iqama',selected.driver.iqamaNumber,selected.driver.iqamaExpiry);row('Driver License',selected.driver.licenseNumber,selected.driver.licenseExpiry);row('Driver TUV',selected.driver.tuvNumber,selected.driver.tuvExpiryDate);

      // Actual uploaded document images, each on its own page
      addImagePage('CRANE REGISTRATION',selected.registration.file,selected.registration.number,selected.registration.expiryDate);
      addImagePage('CRANE TUV',selected.craneTuv.file,selected.craneTuv.number,selected.craneTuv.expiryDate);
      addImagePage('CRANE INSURANCE',selected.insurance.file,selected.insurance.number,selected.insurance.expiryDate);
      addImagePage('DRIVER IQAMA',selected.driver.iqamaFile,selected.driver.iqamaNumber,selected.driver.iqamaExpiry);
      addImagePage('DRIVER LICENSE',selected.driver.licenseFile,selected.driver.licenseNumber,selected.driver.licenseExpiry);
      addImagePage('DRIVER TUV',selected.driver.tuvFile,selected.driver.tuvNumber,selected.driver.tuvExpiryDate);
      selected.extraDocuments.forEach((d,i)=>addImagePage(`ADDITIONAL DOCUMENT ${i+1}`,d.file,d.number,d.expiryDate));

      const b=p.output('blob'),data=await blob64(b),name=`BAAKR-PRO-${(selected.name||'equipment').replace(/[\\/:*?"<>|]/g,'-')}-${Date.now()}.pdf`;
      const out=await Filesystem.writeFile({path:name,data,directory:Directory.Cache});
      await Share.share({title:'ملف مستندات الكرين',text:selected.name||'ملف الكرين',url:out.uri,dialogTitle:'حفظ أو مشاركة ملف مستندات الكرين'});
    }catch(e){console.error(e);alert('تعذر إنشاء ملف PDF')}finally{setBusy(false)}
  }

  return <AppLayout><div dir="rtl" className="pb-24">
    <Header title="المحفظة الرقمية" sub="ملف الكرين والمشغل" back={()=>leave(()=>setScreen('center'))}/>
    {storageNotice}
    <section className="mb-4 overflow-hidden rounded-[28px] border border-white/10 bg-[#0b1524]">
      <div className="relative h-48 bg-gradient-to-br from-[#10213b] to-[#07111d]">
        {selected.image?.dataUrl?<img src={selected.image.dataUrl} className="w-full h-full object-cover" alt="crane"/>:<div className="h-full flex items-center justify-center"><Wrench className="w-16 h-16 text-slate-700"/></div>}
        <Uploader label="صورة الكرين" accept="image/*" onFile={f=>field('image',f)} floating/>
        <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black via-black/60 to-transparent">
          <div className="flex justify-between items-end"><div><h2 className="text-white text-xl font-black">{selected.name||'كرين جديد'}</h2><p className="text-slate-300 text-xs mt-1">{selected.brand||'—'} • {selected.capacity||'—'} • {selected.driver.name||'بدون مشغل'}</p></div><span className="px-3 py-2 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-black">{complete}/6</span></div>
        </div>
      </div>
    </section>

    {!!alerts.length&&<section className="mb-5"><h3 className="text-white font-black flex items-center gap-2 mb-2"><BellRing className="w-5 h-5 text-amber-400"/>التنبيهات المهمة</h3><div className="space-y-2">{alerts.slice(0,4).map(([t,d])=><div key={t} className="p-3 rounded-2xl border border-amber-500/20 bg-amber-500/5 flex justify-between items-center"><span className="text-white text-sm font-bold">{t}</span><Status date={d}/></div>)}</div></section>}

    <Card title="بيانات سريعة" icon={<Wrench className="w-5 h-5"/>} start={false}>
      <Field label="اسم الكرين" value={selected.name} set={v=>field('name',v)}/><div className="grid grid-cols-2 gap-3"><Field label="الشركة" value={selected.brand} set={v=>field('brand',v)}/><Field label="الحمولة" value={selected.capacity} set={v=>field('capacity',v)}/></div>
      <div className="grid grid-cols-2 gap-3"><Field label="الموديل" value={selected.model} set={v=>field('model',v)}/><Field label="سنة الصنع" value={selected.year} set={v=>field('year',v)}/></div><Field label="رقم اللوحة" value={selected.plateNumber} set={v=>field('plateNumber',v)}/>
    </Card>

    <Title icon={<FolderOpen className="w-5 h-5"/>} text="مستندات الكرين"/>
    <DocCard title="رخصة سير الكرين" d={selected.registration} change={(f,v)=>doc('registration',f,v)}/>
    <DocCard title="TUV الكرين" d={selected.craneTuv} change={(f,v)=>doc('craneTuv',f,v)}/>
    <DocCard title="التأمين" d={selected.insurance} change={(f,v)=>doc('insurance',f,v)}/>

    <Title icon={<UserRound className="w-5 h-5"/>} text="مستندات السائق / المشغل"/>
    <Card title={selected.driver.name||'بيانات السائق'} icon={<UserRound className="w-5 h-5"/>} start={false}><Field label="اسم السائق" value={selected.driver.name} set={v=>driver('name',v)}/><Field label="رقم الجوال" value={selected.driver.phone} set={v=>driver('phone',v)}/></Card>
    <DriverDoc title="الإقامة" number={selected.driver.iqamaNumber} expiry={selected.driver.iqamaExpiry} file={selected.driver.iqamaFile} numberSet={v=>driver('iqamaNumber',v)} expirySet={v=>driver('iqamaExpiry',v)} fileSet={v=>driver('iqamaFile',v)}/>
    <DriverDoc title="رخصة السائق" number={selected.driver.licenseNumber} expiry={selected.driver.licenseExpiry} file={selected.driver.licenseFile} numberSet={v=>driver('licenseNumber',v)} expirySet={v=>driver('licenseExpiry',v)} fileSet={v=>driver('licenseFile',v)}/>
    <DriverDoc title="TUV السائق" number={selected.driver.tuvNumber} expiry={selected.driver.tuvExpiryDate} file={selected.driver.tuvFile} numberSet={v=>driver('tuvNumber',v)} expirySet={v=>driver('tuvExpiryDate',v)} fileSet={v=>driver('tuvFile',v)}/>

    <Card title="مستندات إضافية" icon={<FilePlus2 className="w-5 h-5"/>} start={selected.extraDocuments.length>0}>
      {selected.extraDocuments.map((d,i)=><div key={d.id} className="p-3 rounded-2xl border border-white/10 bg-black/20"><div className="flex justify-between mb-3"><b className="text-white">مستند {i+1}</b><button onClick={()=>update(x=>({...x,extraDocuments:x.extraDocuments.filter(z=>z.id!==d.id)}))} className="text-red-400"><Trash2 className="w-5 h-5"/></button></div><Field label="اسم المستند" value={d.title} set={v=>update(x=>({...x,extraDocuments:x.extraDocuments.map(z=>z.id===d.id?{...z,title:v}:z)}))}/><div className="mt-3"><DocBody d={d} change={(f,v)=>update(x=>({...x,extraDocuments:x.extraDocuments.map(z=>z.id===d.id?{...z,[f]:v}:z)}))}/></div></div>)}
      <button onClick={()=>update(x=>({...x,extraDocuments:[...x.extraDocuments,emptyDoc('مستند إضافي')]}))} className="w-full h-12 rounded-2xl border border-dashed border-blue-500/30 bg-blue-500/5 text-blue-400 font-black flex items-center justify-center gap-2"><Plus className="w-5 h-5"/>إضافة مستند جديد</button>
    </Card>

    <div className="grid grid-cols-2 gap-3 mt-5"><button disabled={pending>0} onClick={()=>void confirmSaved()} className="h-14 rounded-2xl bg-slate-800 border border-white/10 text-white font-black flex items-center justify-center gap-2"><Save className="w-5 h-5"/>حفظ</button><button disabled={busy} onClick={pdf} className="h-14 rounded-2xl bg-gradient-to-l from-amber-500 to-orange-500 text-black font-black flex items-center justify-center gap-2"><FileDown className="w-5 h-5"/>{busy?'جاري التجهيز...':'تجهيز PDF'}</button></div>
    <button disabled={busy||pending>0} onClick={()=>{if(window.confirm(`نقل ${selected.name||'هذه المعدة'} إلى سلة المحذوفات؟`))void removeEquipment(selected.id);}} className="w-full h-12 mt-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 font-black flex items-center justify-center gap-2"><Trash2 className="w-5 h-5"/>حذف المعدة</button>
  </div></AppLayout>;
}

function Header({title,sub,back,add}:{title:string;sub:string;back:()=>void;add?:()=>void}){return <div className="flex justify-between items-center mb-5"><button onClick={back} className="w-11 h-11 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center"><ArrowRight className="w-5 h-5 text-white"/></button><div className="text-center"><h1 className="text-xl text-white font-black">{title}</h1><p className="text-[10px] text-slate-500 mt-1">{sub}</p></div>{add?<button onClick={add} className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-black flex items-center justify-center"><Plus className="w-5 h-5"/></button>:<div className="w-11"/>}</div>}
function Summary({n,label,c}:{n:number;label:string;c:'emerald'|'amber'|'red'}){const x={emerald:'text-emerald-400 border-emerald-500/20 bg-emerald-500/10',amber:'text-amber-400 border-amber-500/20 bg-amber-500/10',red:'text-red-400 border-red-500/20 bg-red-500/10'}[c];return <div className={`p-3 rounded-2xl border text-center ${x}`}><div className="text-2xl font-black">{n}</div><div className="text-[10px] font-bold">{label}</div></div>}
function EquipmentCard({e,open}:{e:EquipmentFile;open:()=>void}){const files=[e.registration.file,e.craneTuv.file,e.insurance.file,e.driver.iqamaFile,e.driver.licenseFile,e.driver.tuvFile].filter(Boolean).length;const s=[e.registration.expiryDate,e.craneTuv.expiryDate,e.insurance.expiryDate,e.driver.iqamaExpiry,e.driver.licenseExpiry,e.driver.tuvExpiryDate].map(status);return <button onClick={open} className="w-full rounded-[26px] overflow-hidden border border-white/10 bg-[#0b1524] text-right"><div className="relative h-40 bg-[#07111d]">{e.image?.dataUrl?<img src={e.image.dataUrl} className="w-full h-full object-cover" alt="crane"/>:<div className="h-full flex items-center justify-center"><Wrench className="w-14 h-14 text-slate-700"/></div>}<div className="absolute inset-0 bg-gradient-to-t from-black/90 to-transparent"/><div className="absolute bottom-3 right-4"><b className="text-white text-lg">{e.name||'معدة جديدة'}</b><p className="text-slate-300 text-xs">{e.driver.name||'بدون مشغل'}</p></div><span className="absolute bottom-3 left-4 w-14 h-14 rounded-full border-4 border-emerald-500 bg-black/70 text-white flex items-center justify-center font-black">{files}/6</span></div><div className="grid grid-cols-3 p-3 text-center text-[10px] font-black"><span className="text-emerald-400">● {s.filter(x=>x.key==='valid').length} سارية</span><span className="text-amber-400">● {s.filter(x=>x.key==='soon').length} قريبة</span><span className="text-red-400">● {s.filter(x=>x.key==='expired').length} منتهية</span></div></button>}
function Title({icon,text}:{icon:React.ReactNode;text:string}){return <h2 className="flex items-center gap-2 text-white font-black mt-6 mb-3"><span className="text-orange-400">{icon}</span>{text}</h2>}
function DocCard({title,d,change}:{title:string;d:DocumentInfo;change:(f:keyof DocumentInfo,v:any)=>void}){return <section className="mb-3 p-4 rounded-[22px] bg-[#0b1524] border border-white/10"><div className="flex justify-between items-center mb-3"><div><b className="text-white">{title}</b><p className="text-slate-500 text-[10px] mt-1">{d.file?.name||'صورة أو PDF'}</p></div><Status date={d.expiryDate}/></div>{d.file?.mime.startsWith('image/')&&<img src={d.file.dataUrl} className="w-full h-36 object-cover rounded-2xl mb-3" alt={title}/>}<div className="grid grid-cols-2 gap-2 mb-3"><Uploader label="إضافة صورة" accept="image/*" onFile={f=>change('file',f)}/><Uploader label="إضافة PDF" accept="application/pdf" onFile={f=>change('file',f)}/></div><DocBody d={d} change={change}/></section>}
function DocBody({d,change}:{d:DocumentInfo;change:(f:keyof DocumentInfo,v:any)=>void}){return <div className="space-y-3"><Field label="رقم المستند / الشهادة" value={d.number} set={v=>change('number',v)}/><div className="grid grid-cols-2 gap-3"><DateField label="تاريخ الإصدار" value={d.issueDate} set={v=>change('issueDate',v)}/><DateField label="تاريخ الانتهاء" value={d.expiryDate} set={v=>change('expiryDate',v)}/></div></div>}
function DriverDoc({title,number,expiry,file,numberSet,expirySet,fileSet}:{title:string;number:string;expiry:string;file?:StoredFile|null;numberSet:(v:string)=>void;expirySet:(v:string)=>void;fileSet:(v:StoredFile)=>void}){return <section className="mb-3 p-4 rounded-[22px] bg-[#0b1524] border border-white/10"><div className="flex justify-between items-center mb-3"><div><b className="text-white">{title}</b><p className="text-slate-500 text-[10px]">{file?.name||'صورة أو PDF'}</p></div><Status date={expiry}/></div>{file?.mime.startsWith('image/')&&<img src={file.dataUrl} className="w-full h-36 object-cover rounded-2xl mb-3" alt={title}/>}<div className="grid grid-cols-2 gap-2 mb-3"><Uploader label="إضافة صورة" accept="image/*" onFile={fileSet}/><Uploader label="إضافة PDF" accept="application/pdf" onFile={fileSet}/></div><Field label="رقم المستند" value={number} set={numberSet}/><div className="mt-3"><DateField label="تاريخ الانتهاء" value={expiry} set={expirySet}/></div></section>}
function Uploader({label,accept,onFile,floating=false}:{label:string;accept:string;onFile:(f:StoredFile)=>void;floating?:boolean}){const r=useRef<HTMLInputElement>(null);return <><input ref={r} className="hidden" type="file" accept={accept} onChange={async e=>{const f=e.target.files?.[0];if(f)onFile(await toStored(f));e.currentTarget.value=''}}/><button type="button" onClick={()=>r.current?.click()} className={`${floating?'absolute top-3 left-3':''} min-h-11 px-3 rounded-xl bg-blue-500/15 border border-blue-500/25 text-blue-300 font-black text-xs flex items-center justify-center gap-2`}><Upload className="w-4 h-4"/>{label}</button></>}
function Status({date}:{date:string}){const s=status(date);return <span className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-xl border text-[10px] font-black ${s.cls}`}><CalendarDays className="w-3.5 h-3.5"/>{s.text}</span>}
function Card({title,icon,children,start=true}:{title:string;icon:React.ReactNode;children:React.ReactNode;start?:boolean}){const[o,setO]=useState(start);return <section className="mb-4 rounded-[24px] bg-[#0b1524] border border-white/10 overflow-hidden"><button onClick={()=>setO(!o)} className="w-full p-4 flex justify-between items-center"><div className="flex items-center gap-3"><span className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center">{icon}</span><b className="text-white">{title}</b></div>{o?<ChevronUp className="text-slate-500"/>:<ChevronDown className="text-slate-500"/>}</button>{o&&<div className="px-4 pb-4 space-y-3">{children}</div>}</section>}
function Field({label,value,set}:{label:string;value:string;set:(v:string)=>void}){return <label className="block"><span className="block mb-2 text-[11px] font-bold text-slate-400">{label}</span><input value={value} onChange={e=>set(e.target.value)} className="w-full h-12 px-3 rounded-xl bg-[#07111d] border border-white/10 text-white text-sm font-bold outline-none focus:border-blue-500/60"/></label>}
function DateField({label,value,set}:{label:string;value:string;set:(v:string)=>void}){return <label className="block"><span className="block mb-2 text-[11px] font-bold text-slate-400">{label}</span><input type="date" value={value} onChange={e=>set(e.target.value)} className="w-full h-12 px-3 rounded-xl bg-[#07111d] border border-white/10 text-white text-sm font-bold outline-none focus:border-blue-500/60"/></label>}
