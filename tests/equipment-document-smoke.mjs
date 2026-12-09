import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import {createEquipmentDocumentStore,DOCUMENTS_KEY,validateDocumentRows} from './equipmentDocumentStore.ts';
const base=Array.from({length:1000},(_,i)=>({
 id:'equipment-'+i,name:'كرين '+i,plateNumber:'ABC-'+i,notes:'بيانات تجريبية',
 image:{name:'sample.png',mime:'image/png',dataUrl:'data:image/png;base64,'+Buffer.from('image-'+i).toString('base64')},
 registration:{number:'REG-'+i,file:{name:'registration.pdf',mime:'application/pdf',dataUrl:'data:application/pdf;base64,'+Buffer.from('doc-'+i).toString('base64')}},
 extraDocuments:[{id:'extra-'+i,title:'مرفق',file:null}],driver:{name:'مشغل '+i}
}));
const original=JSON.stringify(base);
let legacy=original;
const storage={getItem(key){assert.equal(key,DOCUMENTS_KEY);return legacy;}};
const name='equipment-smoke-'+crypto.randomUUID();
const store=createEquipmentDocumentStore(name,storage);
const migrated=await store.load();
assert.equal(migrated.revision,1);assert.deepEqual(migrated.rows,base);assert.equal(legacy,original);
const reopened=createEquipmentDocumentStore(name,storage);
assert.deepEqual(await reopened.load(),migrated);
const next=structuredClone(base);
next[0].name='كرين محدث';
next[1].registration.file=null;
next.splice(2,1);
next.push({id:'new',name:'معدة جديدة'});
const saved=await store.save(next,1);
assert.equal(saved.revision,2);assert.deepEqual(saved.rows,next);
assert.deepEqual(await reopened.load(),saved);assert.equal(legacy,original);
await assert.rejects(reopened.save(base,1),/تغيرت المستندات/);
assert.deepEqual(await reopened.load(),saved);
const invalid=[...next,{id:'new'}];
await assert.rejects(store.save(invalid,2));
assert.deepEqual(await reopened.load(),saved);
assert.throws(()=>validateDocumentRows([{name:'missing id'}]));
const results=await Promise.allSettled([store.save([...next,{id:'a'}],2),reopened.save([...next,{id:'b'}],2)]);
assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
assert.equal(results.filter(r=>r.status==='rejected').length,1);
assert.equal((await store.load()).revision,3);
legacy='{broken';
const broken=createEquipmentDocumentStore(name+'-broken',storage);
await assert.rejects(broken.load());
legacy=original;
assert.deepEqual((await broken.load()).rows,base);
assert.equal(legacy,original);
const blank=createEquipmentDocumentStore(name+'-empty',{getItem:()=>null});
assert.deepEqual(await blank.load(),{revision:1,rows:[]});
console.log('PASS: 1000 equipment document records migrated and reopened, exact attachments preserved, old localStorage intact, update/remove/readback, stale/concurrent writers rejected, invalid records and corrupt legacy rejected');
