/* Offline-first database backed by IndexedDB.
   Existing localStorage data is copied once, and kept untouched as a safety backup. */
type Row = Record<string, any>;
type DB = Record<string, Row[]>;
const KEY = 'crane_accounting_offline_db_v2';
const TABLES = ['equipment','customers','jobs','expenses','payments','invoices','monthly_equipment_days','settings','job_types'];
const IDB_NAME = 'crane_accounting_indexed_db_v1';
const STORE = 'database';
let queue: Promise<unknown> = Promise.resolve();

function initialDB(): DB {
  const db: DB = Object.fromEntries(TABLES.map(t => [t, []]));
  db.job_types = ['مشوار','ساعة','يومية','أسبوع','شهري'].map((name, i) => ({id:`jt-${i+1}`, name, created_at:new Date().toISOString()}));
  return db;
}
function uid() { return (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`); }
function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB غير متاح في هذا الجهاز')); return; }
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('تعذر فتح قاعدة البيانات'));
    request.onblocked = () => reject(new Error('قاعدة البيانات مستخدمة في نافذة أخرى'));
  });
}
// New layout: each table is a separate IndexedDB value. The original `main`
// and localStorage snapshot stay intact as migration-time recovery copies.
const MANIFEST = 'tables-v2-manifest';
const tableKey = (name: string) => `tables-v2:${name}`;
type Context = { store: IDBObjectStore; read: <R>(key: string, cb: (v: R | undefined) => void) => void; finish: (value: any) => void };

async function runTransaction<T>(mode: IDBTransactionMode, work: (ctx: Context) => void): Promise<T> {
  const db = await openDB();
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction;
    try { tx = db.transaction(STORE, mode); } catch (e) { db.close(); reject(e); return; }
    const store = tx.objectStore(STORE);
    let result: T;
    let failure: unknown;
    let finished = false;
    const guard = (fn: () => void) => { try { fn(); } catch (e) { failure = e; try { tx.abort(); } catch {} } };
    const ctx: Context = {
      store,
      read: <R>(key: string, cb: (v: R | undefined) => void) => {
        const request = store.get(key);
        request.onsuccess = () => guard(() => cb(request.result as R | undefined));
      },
      finish: (value: T) => { result = value; finished = true; },
    };
    tx.oncomplete = () => { db.close(); if (finished) resolve(result); else reject(new Error('لم تكتمل عملية قاعدة البيانات')); };
    tx.onabort = () => { db.close(); reject(failure ?? tx.error ?? new Error('أُلغي حفظ البيانات')); };
    guard(() => work(ctx));
  });
}

function manifestNames(value: unknown): string[] {
  if (!Array.isArray(value) || value.some(x => typeof x !== 'string') || new Set(value).size !== value.length || TABLES.some(t => !value.includes(t))) {
    throw new Error('فهرس قاعدة البيانات غير صالح؛ لم يتم استبدال البيانات');
  }
  return value;
}
function checkedRows(value: unknown, table: string): Row[] {
  if (!Array.isArray(value) || value.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new Error(`سجلات غير صالحة: ${table}`);
  return value;
}

// Both all table copies and the marker are committed in one transaction.
// A failed or interrupted copy cannot make a partially migrated DB authoritative.
async function ensureMigrated(): Promise<void> {
  await runTransaction<void>('readwrite', ({store, read, finish}) => {
    read<unknown>(MANIFEST, marker => {
      if (marker !== undefined) { manifestNames(marker); finish(undefined); return; }
      read<unknown>('main', existing => {
        let source = existing;
        if (source === undefined) {
          const raw = localStorage.getItem(KEY);
          source = raw === null ? initialDB() : JSON.parse(raw);
        }
        if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('تعذر قراءة قاعدة البيانات القديمة');
        const complete = Object.fromEntries(Object.entries(source));
        for (const t of TABLES) if (!Object.prototype.hasOwnProperty.call(complete, t)) complete[t] = [];
        const valid = validateOfflineDatabase(complete);
        for (const [t, rows] of Object.entries(valid)) store.put(rows, tableKey(t));
        store.put(Object.keys(valid), MANIFEST);
        finish(undefined);
      });
    });
  });
}

type TableResult<T> = { value: T; next?: Row[] };
async function withTable<T>(name: string, write: boolean, operation: (rows: Row[]) => TableResult<T>): Promise<T> {
  await ensureMigrated();
  return runTransaction<T>(write ? 'readwrite' : 'readonly', ({store, read, finish}) => {
    read<unknown>(MANIFEST, marker => {
      const names = manifestNames(marker);
      const run = (rows: Row[]) => {
        const {value, next} = operation(rows);
        if (next !== undefined) {
          if (!write) throw new Error('عملية كتابة غير صالحة');
          store.put(checkedRows(next, name), tableKey(name));
          if (!names.includes(name)) store.put([...names, name], MANIFEST);
        }
        finish(value);
      };
      if (!names.includes(name)) run([]);
      else read<unknown>(tableKey(name), rows => run(checkedRows(rows, name)));
    });
  });
}
async function load(): Promise<DB> {
  await ensureMigrated();
  return runTransaction<DB>('readonly', ({read, finish}) => {
    read<unknown>(MANIFEST, marker => {
      const names = manifestNames(marker);
      const entries: [string, Row[]][] = [];
      for (const name of names) read<unknown>(tableKey(name), rows => {
        entries.push([name, checkedRows(rows, name)]);
        if (entries.length === names.length) finish(Object.fromEntries(entries));
      });
    });
  });
}
async function save(db: DB): Promise<void> {
  await ensureMigrated();
  await runTransaction<void>('readwrite', ({store, read, finish}) => {
    read<unknown>(MANIFEST, marker => {
      const names = manifestNames(marker);
      for (const name of names) if (!Object.prototype.hasOwnProperty.call(db, name)) store.delete(tableKey(name));
      for (const [name, rows] of Object.entries(db)) store.put(rows, tableKey(name));
      store.put(Object.keys(db), MANIFEST);
      finish(undefined);
    });
  });
}
class Query {
  table: string; op='select'; payload:any=null; filters:Array<[string,string,any]>=[]; orderBy?:[string,boolean];
  constructor(table:string){this.table=table;}
  select(_cols='*'){ if(this.op==='select') this.op='select'; return this; }
  insert(v:any){this.op='insert'; this.payload=v; return this;}
  update(v:any){this.op='update'; this.payload=v; return this;}
  delete(){this.op='delete'; return this;}
  upsert(v:any,_opts?:any){this.op='upsert'; this.payload=v; return this;}
  eq(k:string,v:any){this.filters.push([k,'eq',v]); return this;}
  neq(k:string,v:any){this.filters.push([k,'neq',v]); return this;}
  gte(k:string,v:any){this.filters.push([k,'gte',v]); return this;}
  lte(k:string,v:any){this.filters.push([k,'lte',v]); return this;}
  order(k:string,o?:{ascending?:boolean}){this.orderBy=[k,o?.ascending!==false]; return this;}
  maybeSingle(){return this.exec(true,false);}
  single(){return this.exec(true,true);}
  then(resolve:any,reject:any){return this.exec(false,false).then(resolve,reject);}
  match(r:Row){return this.filters.every(([k,op,v])=> op==='eq'?r[k]===v:op==='neq'?r[k]!==v:op==='gte'?r[k]>=v:r[k]<=v);}
  async exec(single:boolean, required:boolean){
    // Serialize all operations, including reads, to prevent lost updates.
    const action = async () => {
      try {
        return await withTable<any>(this.table, this.op !== 'select', (rows) => {
        if(this.op==='select'){
          let out=rows.filter(r=>this.match(r));
          if(this.orderBy){const [k,asc]=this.orderBy; out=[...out].sort((a,b)=>String(a[k]??'').localeCompare(String(b[k]??''))*(asc?1:-1));}
          const data=single?(out[0]??null):out; return {value:{data,error:required&&!data?new Error('Not found'):null}};
        }
        if(this.op==='insert'){
          const list=Array.isArray(this.payload)?this.payload:[this.payload]; const now=new Date().toISOString();
          const made=list.map((x:any)=>({...x,id:x.id??uid(),created_at:x.created_at??now}));
          return {next:[...rows,...made],value:{data:single?made[0]:made,error:null}};
        }
        if(this.op==='update'){
          const changed:Row[]=[];
          const next=rows.map(r=>this.match(r)?(changed.push({...r,...this.payload}),{...r,...this.payload}):r);
          return {next,value:{data:single?(changed[0]??null):changed,error:required&&!changed[0]?new Error('Not found'):null}};
        }
        if(this.op==='delete'){
          const removed=rows.filter(r=>this.match(r)); const next=rows.filter(r=>!this.match(r));
          return {next,value:{data:removed,error:null}};
        }
        if(this.op==='upsert'){
          const list=Array.isArray(this.payload)?this.payload:[this.payload]; const made:Row[]=[];
          for(const x of list){
            let idx=-1;
            if(this.table==='settings') idx=rows.findIndex(r=>r.id===x.id);
            else if(this.table==='monthly_equipment_days') idx=rows.findIndex(r=>r.equipment_id===x.equipment_id&&r.date===x.date);
            else if(x.id) idx=rows.findIndex(r=>r.id===x.id);
            const val={...(idx>=0?rows[idx]:{}),...x,id:x.id??(idx>=0?rows[idx].id:uid()),created_at:x.created_at??(idx>=0?rows[idx].created_at:new Date().toISOString())};
            if(idx>=0) rows[idx]=val; else rows.push(val); made.push(val);
          }
          return {next:rows,value:{data:single?made[0]:made,error:null}};
        }
        return {value:{data:null,error:null}};
        });
      } catch(error){return {data:null,error};}
    };
    const result = queue.then(action, action);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }
}
export const supabase={from:(table:string)=>new Query(table)};
export const OFFLINE_DB_KEY=KEY;


// Backup access uses the same serialized queue as ordinary database writes.
function queuedBackupOperation<T>(action: () => Promise<T>): Promise<T> {
  const result = queue.then(action, action);
  queue = result.then(() => undefined, () => undefined);
  return result;
}

export function validateOfflineDatabase(value: unknown): DB {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('محتوى قاعدة البيانات غير صالح');
  }
  const db = value as DB;
  for (const table of TABLES) {
    if (!Object.prototype.hasOwnProperty.call(db, table) || !Array.isArray(db[table])) {
      throw new Error(`جدول غير صالح في النسخة: ${table}`);
    }
  }
  for (const [table, rows] of Object.entries(db)) {
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw new Error(`سجلات غير صالحة في الجدول: ${table}`);
    }
  }
  return db;
}

export function readOfflineDatabaseForBackup(): Promise<DB> {
  return queuedBackupOperation(async () => validateOfflineDatabase(await load()));
}

export function restoreOfflineDatabaseFromBackup(value: unknown): Promise<void> {
  return queuedBackupOperation(async () => {
    await save(validateOfflineDatabase(value));
  });
}
