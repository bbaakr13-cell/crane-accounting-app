import {catalog,assertCurrent,removeAttachment,DOCUMENT_KEY,DRIVER_KEY,type Catalog,type Attachment} from './legacyAttachmentCatalog';
import {USE_EQUIPMENT_DOCUMENT_IDB,createEquipmentDocumentStore,validateDocumentRows} from './equipmentDocumentStore';
import {USE_DRIVER_IDB,createDriverStore,validateDriverRows} from './driverStore';
export type ActiveAttachmentCatalog=Catalog & {documentRevision?:number;driverRevision?:number};
function reader(key:string,rows:unknown[]){const raw=JSON.stringify(rows);return {getItem:(name:string)=>name===key?raw:localStorage.getItem(name)};}
export async function readActiveAttachmentCatalog():Promise<ActiveAttachmentCatalog>{
  const overrides=new Map<string,string|null>(),errors:string[]=[];
  let documentRevision:number|undefined,driverRevision:number|undefined;
  if(USE_EQUIPMENT_DOCUMENT_IDB){
    overrides.set(DOCUMENT_KEY,null);
    try{const state=await createEquipmentDocumentStore().load();overrides.set(DOCUMENT_KEY,JSON.stringify(state.rows));documentRevision=state.revision;}
    catch(e){errors.push('تعذر تحميل مستندات المعدات: '+String(e));}
  }
  if(USE_DRIVER_IDB){
    overrides.set(DRIVER_KEY,null);
    try{const state=await createDriverStore().load();overrides.set(DRIVER_KEY,JSON.stringify(state.rows));driverRevision=state.revision;}
    catch(e){errors.push('تعذر تحميل صور السائقين: '+String(e));}
  }
  const result=catalog({getItem:key=>overrides.has(key)?overrides.get(key)!:localStorage.getItem(key)});
  return {...result,errors:[...result.errors,...errors],documentRevision,driverRevision};
}
async function currentDocument(snapshot:ActiveAttachmentCatalog){
  const store=createEquipmentDocumentStore(),state=await store.load();
  if(snapshot.documentRevision!==state.revision)throw new Error('تغيرت المستندات؛ حدّث القائمة');
  return {store,state};
}
async function currentDriver(snapshot:ActiveAttachmentCatalog){
  const store=createDriverStore(),state=await store.load();
  if(snapshot.driverRevision!==state.revision)throw new Error('تغيرت بيانات السائقين؛ حدّث القائمة');
  return {store,state};
}
export async function assertActiveAttachment(item:Attachment,snapshot:ActiveAttachmentCatalog){
  if(USE_EQUIPMENT_DOCUMENT_IDB&&item.source===DOCUMENT_KEY){
    const {state}=await currentDocument(snapshot);
    return assertCurrent(item,snapshot,reader(DOCUMENT_KEY,state.rows));
  }
  if(USE_DRIVER_IDB&&item.source===DRIVER_KEY){
    const {state}=await currentDriver(snapshot);
    return assertCurrent(item,snapshot,reader(DRIVER_KEY,state.rows));
  }
  return assertCurrent(item,snapshot);
}
function removeFromSnapshot(item:Attachment,snapshot:ActiveAttachmentCatalog,rows:unknown[]){
  let raw=JSON.stringify(rows);
  const bytes=removeAttachment(item,snapshot,{
    getItem:key=>key===item.source?raw:null,
    setItem:(key,value)=>{if(key!==item.source)throw new Error('مصدر غير صالح');raw=value;}
  });
  return {bytes,rows:JSON.parse(raw)};
}
export async function removeActiveAttachment(item:Attachment,snapshot:ActiveAttachmentCatalog){
  if(USE_EQUIPMENT_DOCUMENT_IDB&&item.source===DOCUMENT_KEY){
    const {store,state}=await currentDocument(snapshot);
    const result=removeFromSnapshot(item,snapshot,state.rows);
    await store.save(validateDocumentRows(result.rows),state.revision);
    return result.bytes;
  }
  if(USE_DRIVER_IDB&&item.source===DRIVER_KEY){
    const {store,state}=await currentDriver(snapshot);
    const result=removeFromSnapshot(item,snapshot,state.rows);
    await store.save(validateDriverRows(result.rows),state.revision);
    window.dispatchEvent(new Event('bakr-pro-drivers-updated'));
    return result.bytes;
  }
  return removeAttachment(item,snapshot);
}
