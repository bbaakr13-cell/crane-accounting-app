// Dedicated equipment-document database. Old localStorage remains untouched.
// This module is not made authoritative until all readers and restore paths are wired.
export const DOCUMENTS_KEY='crane_accounting_equipment_documents_v1';
const DB_NAME='bakr_equipment_documents_idb_v1';
type Row=Record<string,unknown>;
type State={revision:number;rows:Row[]};
export type EquipmentTrashEntry={
  id:string;entityType:string;title:string;subtitle:string;sourceStorageKey:string;
  payload:Row;originalIndex:number;deletedAt:string;
};
const TRASH_PREFIX='trash:';
export const DOCUMENT_TRASH_BACKUP_KEY='bakr_pro_equipment_trash_snapshot_v1';
function checkTrash(value:unknown,key:string):EquipmentTrashEntry{
  const v=value as EquipmentTrashEntry;
  if(!v||typeof v.id!=='string'||!v.id||typeof v.title!=='string'||typeof v.entityType!=='string'||typeof v.subtitle!=='string'||v.id!==key.slice(TRASH_PREFIX.length)||v.sourceStorageKey!==DOCUMENTS_KEY||
     !Number.isSafeInteger(v.originalIndex)||v.originalIndex<0||typeof v.deletedAt!=='string')
    throw new Error('سجل محذوفات المعدات غير صالح');
  validateDocumentRows([v.payload]);
  return v;
}
export function validateDocumentRows(value:unknown):Row[]{
  if(!Array.isArray(value))throw new Error('صيغة مستندات المعدات غير صالحة');
  const ids=new Set<string>();
  for(const row of value){
    if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.id!=='string'||!row.id.trim()||ids.has(row.id))throw new Error('معرّف معدة مفقود أو مكرر؛ لم يتم نقل البيانات');
    ids.add(row.id);
  }
  return value as Row[];
}
export function validateDocumentTrash(value:unknown):EquipmentTrashEntry[]{
  if(!Array.isArray(value))throw new Error('صيغة محذوفات المعدات غير صالحة');
  const ids=new Set<string>();
  for(const entry of value){
    if(!entry||typeof entry.id!=='string'||ids.has(entry.id))throw new Error('معرف محذوفات غير صالح أو مكرر');
    checkTrash(entry,TRASH_PREFIX+entry.id);ids.add(entry.id);
  }
  return value;
}
async function readTrash(tx:IDBTransaction):Promise<EquipmentTrashEntry[]>{
  const meta=tx.objectStore('meta');
  const keys=(await request(meta.getAllKeys())).filter((k):k is string=>typeof k==='string'&&k.startsWith(TRASH_PREFIX));
  const entries=await Promise.all(keys.map(async key=>checkTrash(await request(meta.get(key)),key)));
  return entries.sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt)||a.id.localeCompare(b.id));
}
function openDb(name=DB_NAME):Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const r=indexedDB.open(name,1);
    r.onupgradeneeded=()=>{
      r.result.createObjectStore('documents');
      r.result.createObjectStore('meta');
    };
    r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};
    r.onerror=()=>reject(r.error);
    r.onblocked=()=>reject(new Error('قاعدة المستندات مشغولة'));
  });
}
function request<T>(r:IDBRequest<T>):Promise<T>{
  return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
function finished(tx:IDBTransaction){
  const p=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||new Error('لم يكتمل حفظ المستندات'));tx.onerror=()=>reject(tx.error||new Error('تعذر حفظ المستندات'));});
  // Avoid unhandled rejection if a request fails before the caller awaits completion.
  void p.catch(()=>{});
  return p;
}
function validateMeta(meta:any){
  if(!meta||!Number.isSafeInteger(meta.revision)||meta.revision<1||!Array.isArray(meta.order)||meta.order.some((k:unknown)=>typeof k!=='string')||new Set(meta.order).size!==meta.order.length)throw new Error('فهرس المستندات غير صالح');
  return meta as {revision:number;order:string[]};
}
async function readState(tx:IDBTransaction):Promise<State|null>{
  const meta=await request(tx.objectStore('meta').get('state'));
  if(meta===undefined)return null;
  const m=validateMeta(meta);
  const store=tx.objectStore('documents');
  const values=await Promise.all(m.order.map(id=>request(store.get(id))));
  const rows=validateDocumentRows(values);
  if(rows.some((r,i)=>r.id!==m.order[i]))throw new Error('عدم تطابق فهرس المستندات');
  return {revision:m.revision,rows};
}
export function createEquipmentDocumentStore(name=DB_NAME,storage:Pick<Storage,'getItem'>=localStorage){
  async function load():Promise<State>{
    const db=await openDb(name);
    try{
      const tx=db.transaction(['documents','meta'],'readwrite');
      const done=finished(tx);
      try{
        const current=await readState(tx);
        if(current){await done;return current;}
        const original=storage.getItem(DOCUMENTS_KEY);
        const rows=validateDocumentRows(original===null?[]:JSON.parse(original));
        const store=tx.objectStore('documents');
        for(const row of rows)store.put(row,row.id as string);
        tx.objectStore('meta').put({revision:1,order:rows.map(r=>r.id)},'state');
        const checked=await readState(tx);
        if(!checked||JSON.stringify(checked.rows)!==JSON.stringify(rows))throw new Error('لم تتطابق نسخة المستندات');
        await done;return checked;
      }catch(e){try{tx.abort();}catch{}await done.catch(()=>{});throw e;}
    }finally{db.close();}
  }
  async function save(rows:Row[],expectedRevision:number,trash?:EquipmentTrashEntry[]):Promise<State>{
    // Capture caller-owned data before starting any async work.
    const next=validateDocumentRows(structuredClone(rows));
    const nextTrash=trash===undefined?undefined:validateDocumentTrash(structuredClone(trash));
    const db=await openDb(name);
    try{
      const tx=db.transaction(['documents','meta'],'readwrite');
      const done=finished(tx);
      try{
        const old=await readState(tx);
        if(!old||old.revision!==expectedRevision)throw new Error('تغيرت المستندات؛ أعد تحميل القائمة قبل الحفظ');
        if(old.revision>=Number.MAX_SAFE_INTEGER)throw new Error('تعذر تحديث إصدار المستندات');
        const store=tx.objectStore('documents');
        const before=new Map(old.rows.map(r=>[r.id,JSON.stringify(r)]));
        const ids=new Set(next.map(r=>r.id));
        for(const row of old.rows)if(!ids.has(row.id))store.delete(row.id as string);
        for(const row of next)if(before.get(row.id)!==JSON.stringify(row))store.put(row,row.id as string);
        tx.objectStore('meta').put({revision:old.revision+1,order:next.map(r=>r.id)},'state');
        if(nextTrash!==undefined){
          const meta=tx.objectStore('meta');
          const oldTrash=await readTrash(tx);
          for(const entry of oldTrash)meta.delete(TRASH_PREFIX+entry.id);
          for(const entry of nextTrash)meta.put(entry,TRASH_PREFIX+entry.id);
          const checkedTrash=await readTrash(tx);
          const sorted=[...nextTrash].sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt)||a.id.localeCompare(b.id));
          if(JSON.stringify(checkedTrash)!==JSON.stringify(sorted))throw new Error('تعذر التحقق من محذوفات النسخة');
        }
        const checked=await readState(tx);
        if(!checked||JSON.stringify(checked.rows)!==JSON.stringify(next))throw new Error('لم تتطابق المستندات بعد الحفظ');
        await done;return checked;
      }catch(e){try{tx.abort();}catch{}await done.catch(()=>{});throw e;}
    }finally{db.close();}
  }
  // Archive and remove in one transaction; there is no interval in which both
  // the original and its recovery copy are missing.
  async function removeToTrash(id:string,expectedRevision:number){
    const db=await openDb(name);
    try{
      const tx=db.transaction(['documents','meta'],'readwrite'),done=finished(tx);
      try{
        const old=await readState(tx);
        if(!old||old.revision!==expectedRevision||old.revision>=Number.MAX_SAFE_INTEGER)throw new Error('تغيرت المستندات؛ حدّث القائمة');
        const index=old.rows.findIndex(row=>row.id===id);
        if(index<0)throw new Error('المعدة غير موجودة');
        const payload=old.rows[index],meta=tx.objectStore('meta'),entry:EquipmentTrashEntry={
          id:crypto.randomUUID(),entityType:'المعدات',title:String(payload.name||'معدة محذوفة'),
          subtitle:String(payload.plateNumber||''),sourceStorageKey:DOCUMENTS_KEY,
          payload,originalIndex:index,deletedAt:new Date().toISOString()
        };
        const key=TRASH_PREFIX+entry.id;
        meta.add(entry,key);
        tx.objectStore('documents').delete(id);
        const rows=old.rows.filter(row=>row.id!==id);
        meta.put({revision:old.revision+1,order:rows.map(row=>row.id)},'state');
        const checked=await readState(tx), archived=checkTrash(await request(meta.get(key)),key);
        if(!checked||JSON.stringify(checked.rows)!==JSON.stringify(rows)||JSON.stringify(archived)!==JSON.stringify(entry))throw new Error('تعذر التحقق من الأرشفة');
        await done;return {state:checked,entry};
      }catch(e){try{tx.abort();}catch{}await done.catch(()=>{});throw e;}
    }finally{db.close();}
  }
  async function listTrash():Promise<EquipmentTrashEntry[]>{
    const db=await openDb(name);
    try{
      const tx=db.transaction('meta','readonly'),done=finished(tx),meta=tx.objectStore('meta');
      const keys=(await request(meta.getAllKeys())).filter((k):k is string=>typeof k==='string'&&k.startsWith(TRASH_PREFIX));
      const entries=await Promise.all(keys.map(async key=>checkTrash(await request(meta.get(key)),key)));
      await done;return entries.sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt));
    }finally{db.close();}
  }
  async function restoreTrash(trashId:string){
    const db=await openDb(name);
    try{
      const tx=db.transaction(['documents','meta'],'readwrite'),done=finished(tx);
      try{
        const meta=tx.objectStore('meta'),key=TRASH_PREFIX+trashId;
        const raw=await request(meta.get(key));
        if(raw===undefined)throw new Error('العنصر المحذوف غير موجود');
        const entry=checkTrash(raw,key),old=await readState(tx);
        if(!old||old.revision>=Number.MAX_SAFE_INTEGER)throw new Error('تعذر قراءة المستندات');
        if(old.rows.some(row=>row.id===entry.payload.id))throw new Error('توجد معدة بالمعرف نفسه؛ لم يتم استبدالها أو حذف النسخة المحذوفة');
        const rows=[...old.rows];rows.splice(Math.min(entry.originalIndex,rows.length),0,entry.payload);
        tx.objectStore('documents').add(entry.payload,entry.payload.id as string);
        meta.put({revision:old.revision+1,order:rows.map(row=>row.id)},'state');
        meta.delete(key);
        const checked=await readState(tx);
        if(!checked||JSON.stringify(checked.rows)!==JSON.stringify(rows)||await request(meta.get(key))!==undefined)throw new Error('تعذر التحقق من الاسترجاع');
        await done;return checked;
      }catch(e){try{tx.abort();}catch{}await done.catch(()=>{});throw e;}
    }finally{db.close();}
  }
  async function deleteTrash(trashId:string){
    const db=await openDb(name);
    try{
      const tx=db.transaction(['documents','meta'],'readwrite'),done=finished(tx),meta=tx.objectStore('meta');
      const key=TRASH_PREFIX+trashId;
      try{
        const raw=await request(meta.get(key));
        if(raw===undefined)throw new Error('العنصر المحذوف غير موجود');
        checkTrash(raw,key);
        const old=await readState(tx);
        if(!old||old.revision>=Number.MAX_SAFE_INTEGER)throw new Error('تعذر تحديث إصدار المستندات');
        meta.delete(key);
        meta.put({revision:old.revision+1,order:old.rows.map(row=>row.id)},'state');
        if(await request(meta.get(key))!==undefined)throw new Error('تعذر التحقق من الحذف');
        await done;
      }catch(e){try{tx.abort();}catch{}await done.catch(()=>{});throw e;}
    }finally{db.close();}
  }
  async function snapshot(){
    await load();
    const db=await openDb(name);
    try{
      const tx=db.transaction(['documents','meta'],'readonly'),done=finished(tx);
      const state=await readState(tx),trash=await readTrash(tx);
      if(!state)throw new Error('تعذر قراءة المستندات');
      await done;return {...state,trash};
    }finally{db.close();}
  }
  return {load,save,removeToTrash,listTrash,restoreTrash,deleteTrash,snapshot};
}

// Keep the legacy backend authoritative until every reader and restore path
// has been integrated. A single switch controls all consumers.
export const USE_EQUIPMENT_DOCUMENT_IDB: boolean = false;
export async function readEquipmentDocumentsForBackup():Promise<string|null>{
  if(!USE_EQUIPMENT_DOCUMENT_IDB)return localStorage.getItem(DOCUMENTS_KEY);
  return JSON.stringify((await createEquipmentDocumentStore().load()).rows);
}
export async function replaceEquipmentDocumentsFromBackup(raw:string|null){
  const rows=validateDocumentRows(raw===null?[]:JSON.parse(raw));
  if(!USE_EQUIPMENT_DOCUMENT_IDB)throw new Error('التخزين الجديد لم يعتمد بعد');
  const store=createEquipmentDocumentStore();
  const current=await store.load();
  return store.save(rows,current.revision);
}
