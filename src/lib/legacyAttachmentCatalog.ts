// Explicit allow-list: only known attachments, never financial records.
export const DRIVER_KEY='crane_drivers_v1';
export const DOCUMENT_KEY='crane_accounting_equipment_documents_v1';
type Source=typeof DRIVER_KEY|typeof DOCUMENT_KEY;
type Part=string|number;
export type Attachment={source:Source;path:Part[];owner:string;label:string;name:string;mime:string;dataUrl:string;size:number;kind:'driver'|'document'};
type Snapshot={raw:string;rows:any[]};
export type Catalog={items:Attachment[];sources:Partial<Record<Source,Snapshot>>;errors:string[]};
function parse(raw:string):any[]{
  const rows=JSON.parse(raw);
  if(!Array.isArray(rows))throw new Error('صيغة السجلات غير صالحة');
  return rows;
}
function mediaInfo(value:unknown){
  if(typeof value!=='string')return null;
  const m=/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i.exec(value);
  if(!m)return null;
  const body=value.slice(m[0].length);
  if(!body.length||body.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(body))return null;
  return {mime:m[1].toLowerCase(),size:body.length/4*3-(body.endsWith('==')?2:body.endsWith('=')?1:0),dataUrl:value};
}
const get=(row:any,p:Part[])=>p.reduce((v,k)=>v?.[k],row);
function add(out:Attachment[],source:Source,rows:any[],path:Part[],owner:string,label:string,kind:Attachment['kind']){
  const v=get(rows,path);
  const info=mediaInfo(kind==='driver'?v:v?.dataUrl);
  if(!info)return;
  const ext=info.mime==='application/pdf'?'pdf':info.mime==='image/jpeg'?'jpg':info.mime==='image/png'?'png':info.mime==='image/webp'?'webp':info.mime==='image/gif'?'gif':'bin';
  out.push({source,path,owner,label,name:kind==='document'&&typeof v?.name==='string'&&v.name?v.name:label+'.'+ext,kind,...info});
}
export function catalog(storage:Pick<Storage,'getItem'>=localStorage):Catalog{
  const items:Attachment[]=[],sources:Catalog['sources']={},errors:string[]=[];
  for(const source of [DRIVER_KEY,DOCUMENT_KEY] as const){
    try{
      const raw=storage.getItem(source);
      if(raw===null)continue;
      const rows=parse(raw);sources[source]={raw,rows};
      rows.forEach((row,i)=>{
        if(!row||typeof row!=='object')return;
        const owner=String(row.name||'بدون اسم')+(row.equipment?' — '+String(row.equipment):'');
        if(source===DRIVER_KEY){
          add(items,source,rows,[i,'driverImage'],owner,'صورة السائق','driver');
          add(items,source,rows,[i,'equipmentImage'],owner,'صورة المعدة','driver');
        }else{
          for(const [p,label] of [
            [['image'],'صورة الكرين'],[['registration','file'],'رخصة سير الكرين'],[['craneTuv','file'],'شهادة فحص الكرين'],[['insurance','file'],'التأمين'],[['driver','iqamaFile'],'إقامة السائق'],[['driver','licenseFile'],'رخصة السائق'],[['driver','tuvFile'],'شهادة فحص السائق']
          ] as [Part[],string][])add(items,source,rows,[i,...p],owner,label,'document');
          if(Array.isArray(row.extraDocuments))row.extraDocuments.forEach((d:any,j:number)=>add(items,source,rows,[i,'extraDocuments',j,'file'],owner,String(d?.title||'مستند إضافي'),'document'));
        }
      });
    }catch(e){errors.push(source+': '+String(e));}
  }
  return {items:items.sort((a,b)=>b.size-a.size),sources,errors};
}
export function assertCurrent(item:Attachment,snapshot:Catalog,storage:Pick<Storage,'getItem'>=localStorage){
  const source=snapshot.sources[item.source];
  if(!source||storage.getItem(item.source)!==source.raw)throw new Error('تغيرت السجلات منذ الفحص؛ حدّث القائمة وأعد المحاولة');
  // Accept only an attachment produced by the allow-listed catalog, not an arbitrary path.
  const match=snapshot.items.find(a=>a.source===item.source&&JSON.stringify(a.path)===JSON.stringify(item.path)&&a.dataUrl===item.dataUrl&&a.kind===item.kind);
  if(!match)throw new Error('المرفق غير موجود في القائمة');
  return {source,match};
}
export function removeAttachment(item:Attachment,snapshot:Catalog,storage:Pick<Storage,'getItem'|'setItem'>=localStorage){
  const {source,match}=assertCurrent(item,snapshot,storage);
  const rows=parse(source.raw);
  const parent=get(rows,match.path.slice(0,-1));
  const key=match.path[match.path.length-1];
  if(!parent||typeof key!=='string')throw new Error('مسار المرفق غير صالح');
  const current=parent[key];
  if((match.kind==='driver'?current:current?.dataUrl)!==match.dataUrl)throw new Error('تغير المرفق');
  parent[key]=match.kind==='driver'?'':null;
  const next=JSON.stringify(rows);
  storage.setItem(match.source,next); // atomic per localStorage key; no record deletion.
  if(storage.getItem(match.source)!==next)throw new Error('تعذر التحقق من حفظ التغيير');
  return match.size;
}
export function attachmentBlob(item:Attachment){
  const info=mediaInfo(item.dataUrl);
  if(!info||info.size>25*1024*1024)throw new Error('المرفق غير صالح أو أكبر من 25 MiB');
  const raw=atob(item.dataUrl.slice(item.dataUrl.indexOf(',')+1));
  const b=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)b[i]=raw.charCodeAt(i);
  return new Blob([b],{type:info.mime});
}
