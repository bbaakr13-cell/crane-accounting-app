import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { performance } from 'node:perf_hooks';

const KEY = 'crane_accounting_offline_db_v2';
const NAME = 'crane_accounting_indexed_db_v1';
const tables = ['equipment','customers','jobs','expenses','payments','invoices','monthly_equipment_days','settings','job_types'];
const seed = Object.fromEntries(tables.map(t => [t, []]));
seed.customers.push({id:'legacy-customer',name:'Legacy test customer'});
const legacyText = JSON.stringify(seed);
const values = new Map([[KEY, legacyText]]);
Object.defineProperty(globalThis, 'localStorage', {configurable:true, value:{
  getItem: key => values.get(key) ?? null,
  setItem: (key, val) => values.set(key, String(val)),
  removeItem: key => values.delete(key),
}});
function newFactory() { Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:new IDBFactory()}); }
newFactory();

function legacyIndexedDB(value) {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open(NAME,1);
    req.onupgradeneeded = () => req.result.createObjectStore('database');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, tx = db.transaction('database','readwrite');
      tx.objectStore('database').put(value,'main');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
function readLegacy() {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open(NAME,1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, tx = db.transaction('database','readonly');
      const read = tx.objectStore('database').get('main');
      tx.oncomplete = () => { db.close(); resolve(read.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
function check(result) {
  if (result.error) throw result.error;
  return result.data;
}
const local = await import('./supabase.ts?local');
assert.deepEqual(await local.readOfflineDatabaseForBackup(),seed);
assert.equal(localStorage.getItem(KEY),legacyText);
console.log('PASS localStorage migration, source preserved');

newFactory();
const legacy = structuredClone(seed);
legacy.customers[0].name = 'IndexedDB source';
await legacyIndexedDB(legacy);
const api = await import('./supabase.ts?indexed');
assert.deepEqual(await api.readOfflineDatabaseForBackup(),legacy);
assert.deepEqual(await readLegacy(),legacy);
console.log('PASS legacy IndexedDB migration and precedence');

const counts = {customers:2000,jobs:10000,invoices:10000,payments:20000,expenses:1000};
let start = performance.now();
for (const [table,count] of Object.entries(counts)) {
  const records = Array.from({length:count}, (_,i)=>({
    id:'test-'+table+'-'+i, customer_id:'legacy-customer', amount:i+1,
    name:'Synthetic '+table+' '+i, created_at:'2026-01-01T00:00:00Z'
  }));
  check(await api.supabase.from(table).insert(records));
  console.log('PASS insert '+table+' '+count);
}
console.log('43,000 synthetic records inserted in '+Math.round(performance.now()-start)+' ms (simulation only)');
const saved = await api.readOfflineDatabaseForBackup();
for (const [table,count] of Object.entries(counts)) assert.equal(saved[table].length,count+(table==='customers'?1:0));
assert.equal(check(await api.supabase.from('invoices').eq('id','test-invoices-9999').single()).amount,10000);

await Promise.all(Array.from({length:20},(_,i)=>api.supabase.from('customers').insert({id:'parallel-'+i,name:'Parallel '+i}))).then(results=>results.forEach(check));
const reopened = await import('./supabase.ts?reopened');
assert.equal(check(await reopened.supabase.from('customers').select()).length,2021);
check(await reopened.supabase.from('invoices').update({amount:42}).eq('id','test-invoices-9999'));
assert.equal(check(await api.supabase.from('invoices').eq('id','test-invoices-9999').single()).amount,42);
check(await reopened.supabase.from('expenses').delete().eq('id','test-expenses-0'));
assert.equal(check(await api.supabase.from('expenses').select()).length,999);
console.log('PASS concurrent inserts, fresh module read, update and delete');

const backup = await reopened.readOfflineDatabaseForBackup();
await assert.rejects(reopened.restoreOfflineDatabaseFromBackup({customers:[]}));
assert.deepEqual(await reopened.readOfflineDatabaseForBackup(),backup);
await reopened.restoreOfflineDatabaseFromBackup(saved);
assert.deepEqual(await reopened.readOfflineDatabaseForBackup(),saved);
assert.deepEqual(await readLegacy(),legacy);
assert.equal(localStorage.getItem(KEY),legacyText);
console.log('PASS backup/restore and rejection of incomplete backup; originals intact');
console.log('ALL STORAGE SMOKE TESTS PASSED (fake IndexedDB, not Android capacity or performance).');
