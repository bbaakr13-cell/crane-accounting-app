// Stage 1: copy and verify legacy driver records. Never writes to localStorage.
// All financial fields (including unknown future fields) survive the round trip.
// Photos are separate IndexedDB records; the original data URLs are preserved exactly.
export const LEGACY_DRIVER_KEY = 'crane_drivers_v1';
export const DRIVER_COPY_DB = 'bakr_driver_migration_copy_v1';
const FIELDS = ['driverImage', 'equipmentImage'] as const;
type Field = typeof FIELDS[number];
type Row = Record<string, unknown> & {id: string | number};
type Photo = {id:string; field:Field; value:string};
type Metadata = {order:string[]};
function validate(raw:string):Row[]{
  const value:unknown=JSON.parse(raw);
  if(!Array.isArray(value))throw new Error('بيانات السائقين ليست قائمة صالحة');
  const ids=new Set<string>();
  for(const row of value){
    if(!row||typeof row!=='object'||Array.isArray(row)||!['number','string'].includes(typeof row.id)||!String(row.id).trim())throw new Error('يوجد سجل سائق بدون معرّف صالح');
    const id=String(row.id);
    if(ids.has(id))throw new Error('يوجد معرّف سائق مكرر: '+id);
    ids.add(id);
  }
  return value as Row[];
}
function canonical(value:unknown):string{
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value!==null&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical((value as Record<string,unknown>)[k])).join(',')+'}';
  return JSON.stringify(value)??'null';
}
function request<T>(r:IDBRequest<T>):Promise<T>{
  return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??new Error('IndexedDB request failed'));});
}
function done(tx:IDBTransaction):Promise<void>{
  return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??new Error('IndexedDB transaction aborted'));tx.onerror=()=>reject(tx.error??new Error('IndexedDB transaction failed'));});
}
async function open(name:string):Promise<IDBDatabase>{
  const r=indexedDB.open(name,1);
  r.onupgradeneeded=()=>{for(const store of ['drivers','photos','meta'])if(!r.result.objectStoreNames.contains(store))r.result.createObjectStore(store);};
  return request(r);
}
function separate(rows:Row[]){
  const photos:Photo[]=[];
  const records=rows.map(row=>{
    const copy={...row};
    for(const field of FIELDS){
      const value=copy[field];
      if(typeof value==='string'&&/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)){
        photos.push({id:String(row.id),field,value});
        delete copy[field];
      }
    }
    return copy;
  });
  return {records,photos};
}
export async function readDriverCopy(name=DRIVER_COPY_DB):Promise<Row[]>{
  const db=await open(name);
  try{
    const tx=db.transaction(['drivers','photos','meta'],'readonly');
    const completion=done(tx);
    const [rows,photos,meta]=await Promise.all([
      request(tx.objectStore('drivers').getAll()) as Promise<Row[]>,
      request(tx.objectStore('photos').getAll()) as Promise<Photo[]>,
      request(tx.objectStore('meta').get('snapshot')) as Promise<Metadata|undefined>,
      completion
    ]);
    if(!meta){if(rows.length||photos.length)throw new Error('نسخة نقل غير مكتملة');return [];}
    const map=new Map(rows.map(r=>[String(r.id),{...r}]));
    if(map.size!==meta.order.length||new Set(meta.order).size!==meta.order.length)throw new Error('عدد سجلات النسخة لا يطابق الفهرس');
    for(const photo of photos){
      const row=map.get(photo.id);
      if(!row||!FIELDS.includes(photo.field)||Object.prototype.hasOwnProperty.call(row,photo.field))throw new Error('صورة غير متطابقة مع سجل السائق');
      row[photo.field]=photo.value;
    }
    return meta.order.map(id=>{const row=map.get(id);if(!row)throw new Error('سجل مفقود');return row;});
  }finally{db.close();}
}
export async function copyDriverSnapshot(raw:string,name=DRIVER_COPY_DB){
  const rows=validate(raw);
  const {records,photos}=separate(rows);
  const db=await open(name);
  try{
    const tx=db.transaction(['drivers','photos','meta'],'readwrite');
    const completion=done(tx);
    const a=tx.objectStore('drivers'),b=tx.objectStore('photos'),c=tx.objectStore('meta');
    try{
      a.clear();b.clear();c.clear();
      for(const row of records)a.put(row,String(row.id));
      for(const photo of photos)b.put(photo,[photo.id,photo.field]);
      c.put({order:rows.map(row=>String(row.id))},'snapshot');
    }catch(e){tx.abort();await completion.catch(()=>{});throw e;}
    await completion;
  }finally{db.close();}
  const restored=await readDriverCopy(name);
  if(canonical(rows)!==canonical(restored))throw new Error('فشل التحقق من تطابق السجلات والصور');
  return {drivers:rows.length,photos:photos.length,imageBytes:photos.reduce((n,p)=>n+new TextEncoder().encode(p.value).byteLength,0),verified:true as const};
}
export async function copyLegacyDrivers(){
  const raw=localStorage.getItem(LEGACY_DRIVER_KEY);
  if(raw===null)throw new Error('لا توجد بيانات سائقين قديمة في هذه النسخة');
  const result=await copyDriverSnapshot(raw);
  if(localStorage.getItem(LEGACY_DRIVER_KEY)!==raw)throw new Error('تغيرت بيانات المصدر أثناء النسخ؛ أعد الاختبار');
  return result;
}
export async function testDriverCopy(count=1000){
  const img='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=';
  const rows=Array.from({length:count},(_,i)=>({id:i+1,name:'سائق وهمي '+(i+1),phone:'',equipment:'كرين',salary:3000+i,workDays:26,absentDays:i%4,extraAmount:20,withdrawals:i*5,driverImage:img,equipmentImage:i%2?img:'',extraField:{preserve:true}}));
  return copyDriverSnapshot(JSON.stringify(rows),'bakr_driver_migration_synthetic_v1');
}
