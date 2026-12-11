// Live driver storage in IndexedDB (always enabled in production).
export const DRIVER_KEY='crane_drivers_v1';
export const DRIVER_TRASH_BACKUP_KEY='bakr_pro_driver_trash_snapshot_v1';
const DB='bakr_drivers_live_v1';
const PHOTO_FIELDS=['driverImage','equipmentImage'] as const;
type Field=typeof PHOTO_FIELDS[number];
type Row=Record<string,unknown>&{id:string|number};
type Photo={id:string;field:Field;value:string};
type Archive={id:string;payload:Row;originalIndex:number;deletedAt:string};
type State={revision:number;rows:Row[];trash:Archive[]};
export const USE_DRIVER_IDB=true;

export function validateDriverRows(value:unknown):Row[]{
  if(!Array.isArray(value))throw new Error('سجلات السائقين غير صالحة');
  const ids=new Set<string>();
  for(const row of value){
    if(!row||typeof row!=='object'||Array.isArray(row)||!['string','number'].includes(typeof row.id)||!String(row.id).trim()||(typeof row.id==='number'&&!Number.isFinite(row.id))||ids.has(String(row.id)))throw new Error('معرف سائق غير صالح أو مكرر');
    ids.add(String(row.id));
  }
  return value as Row[];
}
export function validateDriverTrash(value:unknown):Archive[]{
  if(!Array.isArray(value))throw new Error('محذوفات السائقين غير صالحة');
  const ids=new Set<string>();
  for(const entry of value){
    if(!entry||typeof entry.id!=='string'||!entry.id||ids.has(entry.id)||!Number.isSafeInteger(entry.originalIndex)||entry.originalIndex<0||typeof entry.deletedAt!=='string')throw new Error('سجل محذوف غير صالح');
    validateDriverRows([entry.payload]);ids.add(entry.id);
  }
  return value;
}
function canonical(v:unknown):string{
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v!==null&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Record<string,unknown>)[k])).join(',')+'}';
  return JSON.stringify(v)??'null';
}
function req<T>(r:IDBRequest<T>):Promise<T>{return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function done(tx:IDBTransaction){const p=new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||new Error('لم يكتمل حفظ السائقين'));tx.onerror=()=>reject(tx.error||new Error('تعذر حفظ السائقين'));});void p.catch(()=>{});return p;}
function open(name:string){return new Promise<IDBDatabase>((resolve,reject)=>{
  const r=indexedDB.open(name,1);
  r.onupgradeneeded=()=>{for(const key of ['drivers','photos','meta','trash'])r.result.createObjectStore(key);};
  r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};
  r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('قاعدة السائقين مشغولة'));
});}
function split(row:Row){
  const record={...row},photos:Photo[]=[];
  for(const field of PHOTO_FIELDS){
    const value=record[field];
    if(typeof value==='string'&&/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)){
      photos.push({id:String(row.id),field,value});delete record[field];
    }
  }
  return {record,photos};
}
async function read(tx:IDBTransaction):Promise<State|null>{
  const [meta,records,photos,trash]=await Promise.all([
    req(tx.objectStore('meta').get('state')),
    req(tx.objectStore('drivers').getAll()),
    req(tx.objectStore('photos').getAll()),
    req(tx.objectStore('trash').getAll())
  ]);
  if(meta===undefined){if(records.length||photos.length||trash.length)throw new Error('قاعدة السائقين غير مكتملة');return null;}
  if(!Number.isSafeInteger(meta.revision)||meta.revision<1||!Array.isArray(meta.order)||meta.order.some((id:unknown)=>typeof id!=='string')||new Set(meta.order).size!==meta.order.length)throw new Error('فهرس السائقين غير صالح');
  const rows=validateDriverRows(records),map=new Map(rows.map(row=>[String(row.id),{...row}]));
  if(map.size!==meta.order.length)throw new Error('عدد السجلات غير مطابق');
  for(const photo of photos as Photo[]){
    const row=map.get(photo.id);
    if(!row||!PHOTO_FIELDS.includes(photo.field)||typeof photo.value!=='string'||Object.prototype.hasOwnProperty.call(row,photo.field))throw new Error('مرفق سائق غير مطابق');
    row[photo.field]=photo.value;
  }
  const ordered=meta.order.map((id:string)=>{const row=map.get(id);if(!row)throw new Error('سجل سائق مفقود');return row;});
  return {revision:meta.revision,rows:ordered,trash:validateDriverTrash(trash).sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt)||a.id.localeCompare(b.id))};
}
function put(tx:IDBTransaction,row:Row){
  const {record,photos}=split(row),id=String(row.id),store=tx.objectStore('photos');
  tx.objectStore('drivers').put(record,id);
  for(const field of PHOTO_FIELDS)store.delete([id,field]);
  for(const photo of photos)store.put(photo,[id,photo.field]);
}
export function createDriverStore(name=DB,storage?:Partial<Pick<Storage,'getItem'|'removeItem'>>|null){
  const activeStorage=storage===undefined?(typeof localStorage!=='undefined'?localStorage:null):storage;
  function readLegacyRaw():string|null{
    try{
      if(activeStorage&&typeof activeStorage.getItem==='function'){
        return activeStorage.getItem(DRIVER_KEY);
      }
    }catch{}
    return null;
  }
  function clearLegacyKey(){
    try{
      if(activeStorage&&typeof activeStorage.removeItem==='function'){
        activeStorage.removeItem(DRIVER_KEY);
      }
    }catch{}
  }
  async function transaction<T>(fn:(tx:IDBTransaction)=>Promise<T>):Promise<T>{
    const db=await open(name);
    try{
      const tx=db.transaction(['drivers','photos','meta','trash'],'readwrite'),completion=done(tx);
      try{const result=await fn(tx);await completion;return result;}
      catch(e){try{tx.abort();}catch{}await completion.catch(()=>{});throw e;}
    }finally{db.close();}
  }
  async function load():Promise<State>{
    let shouldClearLegacy=false;
    const state=await transaction(async tx=>{
      const existing=await read(tx);
      if(existing){
        if(readLegacyRaw()!==null)shouldClearLegacy=true;
        return existing;
      }
      const raw=readLegacyRaw(),rows=validateDriverRows(raw===null?[]:JSON.parse(raw));
      for(const row of rows)put(tx,row);
      tx.objectStore('meta').put({revision:1,order:rows.map(row=>String(row.id))},'state');
      const verified=await read(tx);
      if(!verified||canonical(verified.rows)!==canonical(rows))throw new Error('فشل التحقق من نقل السائقين');
      if(raw!==null)shouldClearLegacy=true;
      return verified;
    });
    if(shouldClearLegacy)clearLegacyKey();
    return state;
  }
  async function save(rows:Row[],expectedRevision:number,options:{trash?:Archive[];archiveRemoved?:boolean}={}):Promise<State>{
    const next=validateDriverRows(structuredClone(rows)),incoming=options.trash===undefined?undefined:validateDriverTrash(structuredClone(options.trash));
    const state=await transaction(async tx=>{
      const old=await read(tx);
      if(!old||old.revision!==expectedRevision||old.revision>=Number.MAX_SAFE_INTEGER)throw new Error('تغيرت سجلات السائقين؛ حدّث الصفحة');
      const ids=new Set(next.map(r=>String(r.id))),before=new Map(old.rows.map(r=>[String(r.id),canonical(r)]));
      const trash=incoming??[...old.trash];
      for(const [index,row] of old.rows.entries()){
        const id=String(row.id);
        if(ids.has(id))continue;
        if(incoming===undefined&&options.archiveRemoved!==false)trash.push({id:crypto.randomUUID(),payload:row,originalIndex:index,deletedAt:new Date().toISOString()});
        tx.objectStore('drivers').delete(id);
        for(const field of PHOTO_FIELDS)tx.objectStore('photos').delete([id,field]);
      }
      for(const row of next)if(before.get(String(row.id))!==canonical(row))put(tx,row);
      const archive=tx.objectStore('trash');archive.clear();
      for(const entry of validateDriverTrash(trash))archive.put(entry,entry.id);
      tx.objectStore('meta').put({revision:old.revision+1,order:next.map(r=>String(r.id))},'state');
      const verified=await read(tx);
      const sorted=[...trash].sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt)||a.id.localeCompare(b.id));
      if(!verified||canonical(verified.rows)!==canonical(next)||canonical(verified.trash)!==canonical(sorted))throw new Error('فشل التحقق من حفظ السائقين');
      return verified;
    });
    clearLegacyKey();
    return state;
  }
  async function restoreTrash(id:string){
    const state=await load(),entry=state.trash.find(x=>x.id===id);
    if(!entry)throw new Error('العنصر غير موجود');
    if(state.rows.some(row=>String(row.id)===String(entry.payload.id)))throw new Error('يوجد سائق بنفس المعرف؛ لم يتم استبداله');
    const next=[...state.rows];next.splice(Math.min(entry.originalIndex,next.length),0,entry.payload);
    return save(next,state.revision,{trash:state.trash.filter(x=>x.id!==id)});
  }
  async function deleteTrash(id:string){
    const state=await load();
    if(!state.trash.some(x=>x.id===id))throw new Error('العنصر غير موجود');
    return save(state.rows,state.revision,{trash:state.trash.filter(x=>x.id!==id)});
  }
  return {load,save,restoreTrash,deleteTrash};
}
export async function readActiveDrivers<T>():Promise<T[]>{
  return (await createDriverStore().load()).rows as unknown as T[];
}
