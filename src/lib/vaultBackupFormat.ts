// Portable vault backup, separate from the existing financial JSON format.
// This version only handles files in the private managed vault, never lab data.
export const VAULT_ROOT='BAKR_MANAGED_FILES_V1';
export const MAX_FILE=25*1024*1024;
export const MAX_TOTAL=30*1024*1024;
export const MAX_JSON=45*1024*1024;
export const KEY_PATTERN=/^[a-f0-9-]{36}__[\p{L}\p{N}_. ()-]{1,120}$/u;
export type VaultEntry={key:string;size:number;sha256:string;base64:string};
export type VaultBackup={format:'bakr-vault-v1';createdAt:string;files:VaultEntry[]};
export function validKey(key:unknown):key is string{
  return typeof key==='string'&&KEY_PATTERN.test(key)&&key.slice(38)!=='.'&&key.slice(38)!=='..';
}
export function decode(data:string){
  if(typeof data!=='string'||data.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(data))throw new Error('ترميز ملف غير صالح');
  const raw=atob(data);const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}
export async function hash(bytes:Uint8Array){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
}
export async function validateVaultBackup(raw:string):Promise<VaultBackup>{
  if(raw.length>MAX_JSON)throw new Error('النسخة أكبر من الحد الحالي');
  const b=JSON.parse(raw) as VaultBackup;
  if(!b||b.format!=='bakr-vault-v1'||typeof b.createdAt!=='string'||!Array.isArray(b.files)||b.files.length>1000)throw new Error('هذه ليست نسخة خزانة ملفات BAKR');
  const keys=new Set<string>();let total=0;
  for(const f of b.files){
    if(!f||!validKey(f.key)||keys.has(f.key)||!Number.isSafeInteger(f.size)||f.size<0||f.size>MAX_FILE||typeof f.sha256!=='string'||!/^[a-f0-9]{64}$/.test(f.sha256)||typeof f.base64!=='string'||f.base64.length!==4*Math.ceil(f.size/3))throw new Error('بيانات المرفق غير صالحة');
    total+=f.size;if(total>MAX_TOTAL)throw new Error('إجمالي الملفات يتجاوز الحد الحالي');
    keys.add(f.key);
    const bytes=decode(f.base64);
    if(bytes.length!==f.size||await hash(bytes)!==f.sha256)throw new Error('فشل التحقق من سلامة ملف: '+f.key.slice(38));
  }
  return b;
}
