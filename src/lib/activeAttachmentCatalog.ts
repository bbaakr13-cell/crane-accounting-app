import {catalog,assertCurrent,removeAttachment,DOCUMENT_KEY,type Catalog,type Attachment} from './legacyAttachmentCatalog';
import {USE_EQUIPMENT_DOCUMENT_IDB,createEquipmentDocumentStore,validateDocumentRows} from './equipmentDocumentStore';

export type ActiveAttachmentCatalog=Catalog & {documentRevision?:number};
type DocumentState=Awaited<ReturnType<ReturnType<typeof createEquipmentDocumentStore>['load']>>;
function reader(state:DocumentState){
  const raw=JSON.stringify(state.rows);
  return {getItem:(key:string)=>key===DOCUMENT_KEY?raw:localStorage.getItem(key)};
}
export async function readActiveAttachmentCatalog():Promise<ActiveAttachmentCatalog>{
  if(!USE_EQUIPMENT_DOCUMENT_IDB)return catalog();
  try{
    const state=await createEquipmentDocumentStore().load();
    return {...catalog(reader(state)),documentRevision:state.revision};
  }catch(e){
    const result=catalog({getItem:key=>key===DOCUMENT_KEY?null:localStorage.getItem(key)});
    result.errors.push('تعذر تحميل مستندات المعدات من التخزين الجديد: '+String(e));
    return result;
  }
}
async function currentDocument(snapshot:ActiveAttachmentCatalog){
  const store=createEquipmentDocumentStore();
  const state=await store.load();
  if(snapshot.documentRevision!==state.revision)throw new Error('تغيرت المستندات؛ حدّث القائمة');
  return {store,state};
}
export async function assertActiveAttachment(item:Attachment,snapshot:ActiveAttachmentCatalog){
  if(USE_EQUIPMENT_DOCUMENT_IDB&&item.source===DOCUMENT_KEY){
    const {state}=await currentDocument(snapshot);
    return assertCurrent(item,snapshot,reader(state));
  }
  return assertCurrent(item,snapshot);
}
export async function removeActiveAttachment(item:Attachment,snapshot:ActiveAttachmentCatalog){
  if(!USE_EQUIPMENT_DOCUMENT_IDB||item.source!==DOCUMENT_KEY)return removeAttachment(item,snapshot);
  const {store,state}=await currentDocument(snapshot);
  let raw=JSON.stringify(state.rows);
  // Reuse the allow-listed field-only removal against an isolated memory adapter.
  const bytes=removeAttachment(item,snapshot,{
    getItem:key=>key===DOCUMENT_KEY?raw:null,
    setItem:(key,value)=>{if(key!==DOCUMENT_KEY)throw new Error('مصدر غير صالح');raw=value;}
  });
  await store.save(validateDocumentRows(JSON.parse(raw)),state.revision);
  return bytes;
}
