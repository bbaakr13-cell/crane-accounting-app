import {Directory,Encoding,Filesystem} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import {VAULT_ROOT,MAX_FILE,MAX_TOTAL,MAX_JSON,validKey,decode,hash,validateVaultBackup,type VaultBackup,type VaultEntry} from './vaultBackupFormat';
const directory=Directory.Data;
const path=(key:string)=>VAULT_ROOT+'/'+key;
async function ensure(){
  try{await Filesystem.mkdir({path:VAULT_ROOT,directory,recursive:true});}
  catch(e){if((await Filesystem.stat({path:VAULT_ROOT,directory})).type!=='directory')throw e;}
}
async function entries(){
  await ensure();
  const r=await Filesystem.readdir({path:VAULT_ROOT,directory});
  return r.files.filter(f=>f.type==='file'&&validKey(f.name));
}
async function asBase64(blob:Blob):Promise<string>{
  return new Promise((resolve,reject)=>{
    const r=new FileReader();
    r.onload=()=>typeof r.result==='string'?resolve(r.result.split(',')[1]):reject(new Error('تعذر قراءة الملف'));
    r.onerror=()=>reject(r.error);r.readAsDataURL(blob);
  });
}
async function read(key:string):Promise<VaultEntry>{
  if(!validKey(key))throw new Error('اسم غير صالح');
  const s=await Filesystem.stat({path:path(key),directory});
  if(s.type!=='file'||s.size>MAX_FILE)throw new Error('حجم ملف غير مدعوم');
  const r=await Filesystem.readFile({path:path(key),directory});
  const base64=typeof r.data==='string'?r.data:await asBase64(r.data);
  const bytes=decode(base64);
  if(bytes.length!==s.size)throw new Error('تغير حجم الملف أثناء القراءة');
  return {key,size:bytes.length,sha256:await hash(bytes),base64};
}
export async function exportVaultBackup(){
  const files=await entries();
  if(!files.length)throw new Error('الخزانة فارغة');
  const total=files.reduce((n,f)=>n+f.size,0);
  if(total>MAX_TOTAL||files.length>1000)throw new Error('الحد التجريبي 30 MiB و1000 ملف. لم يتم إنشاء نسخة ناقصة.');
  const backup:VaultBackup={format:'bakr-vault-v1',createdAt:new Date().toISOString(),files:[]};
  for(const f of files)backup.files.push(await read(f.name));
  const latest=await entries();
  if(latest.length!==files.length||files.some(f=>!latest.some(x=>x.name===f.name&&x.size===f.size&&x.mtime===f.mtime)))throw new Error('تغيرت الخزانة أثناء النسخ');
  const raw=JSON.stringify(backup);
  await validateVaultBackup(raw);
  const name='BAKR-VAULT-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
  const opts={path:'BAKR_VAULT_EXPORTS/'+name,directory:Directory.Cache,encoding:Encoding.UTF8};
  const r=await Filesystem.writeFile({...opts,data:raw,recursive:true});
  const check=await Filesystem.readFile(opts);
  if(check.data!==raw)throw new Error('تعذر التحقق من النسخة المكتوبة');
  await Share.share({title:name,files:[r.uri],dialogTitle:'حفظ نسخة الخزانة في Google Drive'});
  return {name,count:files.length,total};
}
export async function inspectVaultFile(file:File){
  if(file.size>MAX_JSON)throw new Error('ملف النسخة أكبر من الحد الحالي');
  return validateVaultBackup(await file.text());
}
export async function restoreVaultBackup(backup:VaultBackup){
  const verified=await validateVaultBackup(JSON.stringify(backup));
  const existing=await entries();
  const occupied=new Set(existing.map(f=>f.name));
  const created:string[]=[];
  let skipped=0,renamed=0;
  try{
    for(const f of verified.files){
      let key=f.key;
      if(occupied.has(key)){
        const old=existing.find(e=>e.name===key);
        if(old?.size===f.size&&(await read(key)).sha256===f.sha256){skipped++;continue;}
        do{key=crypto.randomUUID()+'__'+f.key.slice(38);}while(occupied.has(key));
        renamed++;
      }
      // Confirm no file at the chosen path immediately before writing.
      const all=await Filesystem.readdir({path:VAULT_ROOT,directory});
      if(all.files.some(e=>e.name===key))throw new Error('تغيرت الخزانة؛ أعد المحاولة');
      occupied.add(key);created.push(key);
      await Filesystem.writeFile({path:path(key),directory,data:f.base64});
      const check=await read(key);
      if(check.size!==f.size||check.sha256!==f.sha256)throw new Error('فشل التحقق بعد الاستعادة');
    }
  }catch(e){
    const failures:string[]=[];
    for(const key of created){try{await Filesystem.deleteFile({path:path(key),directory});}catch{failures.push(key);}}
    if(failures.length)throw new Error('فشلت الاستعادة وتعذر تنظيف بعض الملفات الجديدة. حدّث القائمة. السبب: '+String(e));
    throw e;
  }
  return {added:created.length,skipped,renamed};
}
