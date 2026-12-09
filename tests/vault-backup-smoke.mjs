import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Use the production backup implementation with an in-memory native-file adapter.
// No real user files or Drive account are accessed by this test.
const data = new Map();
let shareUri = '';
let failPath = '';
let corruptedPath = '';
const root = 'BAKR_MANAGED_FILES_V1/';
const key = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0')+'__test.txt';
const mapKey=(o)=>o.directory+'/'+o.path;
globalThis.__vaultTestFs={
  async mkdir(){},
  async readdir(o){
    const prefix=mapKey(o)+'/';
    return {files:[...data.entries()].filter(([k])=>k.startsWith(prefix)&&!k.slice(prefix.length).includes('/')).map(([k,v])=>({name:k.slice(prefix.length),type:'file',size:Buffer.from(v,'base64').length,mtime:1}))};
  },
  async stat(o){const v=data.get(mapKey(o));if(v===undefined)throw new Error('missing');return {type:'file',size:Buffer.from(v,'base64').length};},
  async writeFile(o){
    if(o.path===failPath)throw new Error('simulated write failure');
    const v=o.encoding==='utf8'?Buffer.from(o.data).toString('base64'):o.data;
    data.set(mapKey(o),o.path===corruptedPath?'AAAA':v);
    return {uri:mapKey(o)};
  },
  async readFile(o){const v=data.get(mapKey(o));if(v===undefined)throw new Error('missing');return {data:o.encoding==='utf8'?Buffer.from(v,'base64').toString('utf8'):v};},
  async deleteFile(o){if(!data.delete(mapKey(o)))throw new Error('missing');}
};
globalThis.__vaultTestShare={async share(o){shareUri=o.files[0];return {};}};
const moduleSource={
  '@capacitor/filesystem':"export const Directory={Data:'DATA',Cache:'CACHE'};export const Encoding={UTF8:'utf8'};export const Filesystem=globalThis.__vaultTestFs;",
  '@capacitor/share':"export const Share=globalThis.__vaultTestShare;"
};
const hooks=registerHooks({resolve(specifier,context,next){
  if(Object.hasOwn(moduleSource,specifier))return {url:'data:text/javascript,'+encodeURIComponent(moduleSource[specifier]),shortCircuit:true};
  if(specifier==='./vaultBackupFormat')return next('./vaultBackupFormat.ts',context);
  return next(specifier,context);
}});
const {exportVaultBackup,inspectVaultFile,restoreVaultBackup}=await import('./vaultBackup.ts');
const {validateVaultBackup,hash,MAX_TOTAL,validKey}=await import('./vaultBackupFormat.ts');
const set=(k,text)=>data.set('DATA/'+root+k,Buffer.from(text).toString('base64'));
const get=k=>Buffer.from(data.get('DATA/'+root+k),'base64').toString();
set(key(1),'file one');
set(key(2),'file two');
data.set('DATA/other-finance','not part of vault');
const result=await exportVaultBackup();
assert.equal(result.count,2);
assert.equal(result.total,16);
assert.ok(shareUri.startsWith('CACHE/BAKR_VAULT_EXPORTS/'));
const raw=Buffer.from(data.get(shareUri),'base64').toString();
const verified=await inspectVaultFile(new File([raw],'backup.json'));
assert.equal(verified.files.length,2);
assert.deepEqual(await restoreVaultBackup(verified),{added:0,skipped:2,renamed:0});
data.delete('DATA/'+root+key(1));
set(key(2),'changed locally');
const restored=await restoreVaultBackup(verified);
assert.deepEqual(restored,{added:2,skipped:0,renamed:1});
assert.equal(get(key(1)),'file one');
assert.equal(get(key(2)),'changed locally');
assert.ok([...data.entries()].some(([k,v])=>k.startsWith('DATA/'+root)&&k!== 'DATA/'+root+key(2)&&Buffer.from(v,'base64').toString()==='file two'));
assert.equal(data.get('DATA/other-finance'),'not part of vault');
const altered=JSON.parse(raw);altered.files[0].base64=Buffer.from('bad data').toString('base64');
await assert.rejects(validateVaultBackup(JSON.stringify(altered)));
await assert.rejects(restoreVaultBackup(altered));
const dup=JSON.parse(raw);dup.files.push(dup.files[0]);await assert.rejects(validateVaultBackup(JSON.stringify(dup)));
const bad=JSON.parse(raw);bad.files[0].key='../outside';await assert.rejects(validateVaultBackup(JSON.stringify(bad)));
assert.equal(validKey('../outside'),false);
const wrong=JSON.parse(raw);wrong.files[0].size++;await assert.rejects(validateVaultBackup(JSON.stringify(wrong)));
const big=JSON.parse(raw);big.files[0].size=MAX_TOTAL+1;await assert.rejects(validateVaultBackup(JSON.stringify(big)));
const buildEntry=async(n,text)=>({key:key(n),size:Buffer.byteLength(text),base64:Buffer.from(text).toString('base64'),sha256:await hash(new TextEncoder().encode(text))});
const rollback={format:'bakr-vault-v1',createdAt:new Date().toISOString(),files:[await buildEntry(3,'three'),await buildEntry(4,'four')]};
failPath=root+key(4);
await assert.rejects(restoreVaultBackup(rollback));
assert.equal(data.has('DATA/'+root+key(3)),false);
assert.equal(data.has('DATA/'+root+key(4)),false);
failPath='';corruptedPath=root+key(4);
await assert.rejects(restoreVaultBackup(rollback));
assert.equal(data.has('DATA/'+root+key(3)),false);
assert.equal(data.has('DATA/'+root+key(4)),false);
assert.equal(get(key(1)),'file one');
assert.equal(get(key(2)),'changed locally');
hooks.deregister();
console.log('PASS: vault export/readback, SHA-256 validation, additive restore, duplicate skip, collision preservation, corrupt/path/size rejection, failed-write and readback rollback, unrelated data intact');
