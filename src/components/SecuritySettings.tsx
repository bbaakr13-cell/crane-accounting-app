import {useState} from 'react';
import {Fingerprint,LockKeyhole,KeyRound,Mail,LogOut,ShieldCheck} from 'lucide-react';
import {hasAppPin,isAppLockEnabled,setAppPin,verifyAppPin,enableAppLock,disableAppLock,getRecoveryEmail,setRecoveryEmail} from '@/lib/appLock';
import {authenticateBiometric,biometricEntryEnabled,biometricExitEnabled,setBiometricEntry,setBiometricExit} from '@/lib/biometricLock';
import {sendRecoveryCode,verifyRecoveryCode,signOutRecovery} from '@/lib/recoveryAuth';
const recoveryReady=import.meta.env.VITE_BAKR_FILES_TEST!=='1'&&!!import.meta.env.VITE_RECOVERY_SUPABASE_URL&&!!import.meta.env.VITE_RECOVERY_SUPABASE_KEY;
const button='w-full rounded-xl border border-amber-400/40 bg-amber-500/10 text-amber-200 p-3 text-sm font-bold disabled:opacity-50';
const input='w-full rounded-xl border border-slate-500 bg-slate-950 text-white p-3 text-sm';
export function SecuritySettings(){
 const [enabled,setEnabled]=useState(isAppLockEnabled);
 const [existing,setExisting]=useState(hasAppPin);
 const [entry,setEntry]=useState(biometricEntryEnabled),[exit,setExit]=useState(biometricExitEnabled);
 const [old,setOld]=useState(''),[pin,setPin]=useState(''),[confirm,setConfirm]=useState('');
 const [email,setEmail]=useState(getRecoveryEmail),[code,setCode]=useState(''),[sent,setSent]=useState('');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(false);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError(false);setMessage('');try{await fn();}catch(e){setError(true);setMessage(e instanceof Error?e.message:'تعذر تنفيذ العملية');}finally{setBusy(false);}};
 async function authorize(){if(existing&&!await verifyAppPin(old))throw new Error('أدخل الرقم السري الحالي الصحيح أولًا');}
 async function savePin(){await authorize();if(!/^\d{4}$/.test(pin)||pin!==confirm)throw new Error('أدخل أربعة أرقام متطابقة');await setAppPin(pin);setExisting(true);setEnabled(true);setOld('');setPin('');setConfirm('');setMessage('تم حفظ الرقم السري وتفعيل القفل');}
 async function toggleLock(){if(!existing)throw new Error('عيّن رقمًا سريًا أولًا');await authorize();if(enabled){setBiometricEntry(false);setBiometricExit(false);disableAppLock();setEntry(false);setExit(false);setEnabled(false);}else{enableAppLock();setEnabled(true);}setOld('');setMessage('تم حفظ إعداد القفل');}
 async function toggleBio(which:'entry'|'exit'){if(!existing||!enabled)throw new Error('فعّل الرقم السري أولًا ليبقى بديلًا للبصمة');await authorize();const active=which==='entry'?entry:exit;if(!active)await authenticateBiometric('تأكيد تفعيل البصمة');if(which==='entry'){setBiometricEntry(!active);setEntry(!active);}else{setBiometricExit(!active);setExit(!active);}setOld('');setMessage('تم حفظ إعداد البصمة');}
 async function requestCode(){if(!recoveryReady)throw new Error('خدمة البريد غير متصلة في هذه النسخة');if(!existing)throw new Error('عيّن الرقم السري أولًا');await authorize();const target=email.trim().toLowerCase();await sendRecoveryCode(target);setSent(target);setMessage('تم إرسال رمز التحقق');}
 async function verifyEmail(){await authorize();if(!sent||sent!==email.trim().toLowerCase())throw new Error('اطلب رمزًا للبريد الحالي');await verifyRecoveryCode(sent,code);setRecoveryEmail(sent);await signOutRecovery();setCode('');setSent('');setOld('');setMessage('تم التحقق من بريد الاسترجاع وحفظه');}
 const digits=(v:string)=>v.replace(/[^0-9]/g,'').slice(0,4);
 return <div className="space-y-3" dir="rtl">
 <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3 text-emerald-200 flex gap-2 items-center"><ShieldCheck size={20}/>{enabled?'قفل التطبيق مفعّل':'قفل التطبيق غير مفعّل'}</div>
 <div className="rounded-xl border border-white/15 p-3 space-y-3"><h3 className="font-bold flex gap-2 text-white"><KeyRound size={19}/> الرقم السري</h3>
 {existing&&<input className={input} aria-label="الرقم السري الحالي" type="password" inputMode="numeric" value={old} onChange={e=>setOld(digits(e.target.value))} placeholder="الرقم السري الحالي"/>}
 <input className={input} aria-label="الرقم السري الجديد" type="password" inputMode="numeric" value={pin} onChange={e=>setPin(digits(e.target.value))} placeholder="الرقم الجديد (4 أرقام)"/>
 <input className={input} aria-label="تأكيد الرقم الجديد" type="password" inputMode="numeric" value={confirm} onChange={e=>setConfirm(digits(e.target.value))} placeholder="تأكيد الرقم الجديد"/>
 <button type="button" className={button} disabled={busy} onClick={()=>void run(savePin)}>{existing?'تغيير الرقم السري':'تعيين الرقم السري'}</button>
 <button type="button" className={button} disabled={busy||!existing} onClick={()=>void run(toggleLock)}>{enabled?'إيقاف القفل':'تفعيل القفل'}</button></div>
 <button type="button" disabled={busy||!enabled} className={button} onClick={()=>void run(()=>toggleBio('entry'))}><Fingerprint size={20} className="inline-block ml-2"/> بصمة الدخول: {entry?'مفعّلة':'متوقفة'}</button>
 <button type="button" disabled={busy||!enabled} className={button} onClick={()=>void run(()=>toggleBio('exit'))}><LogOut size={20} className="inline-block ml-2"/> تأكيد الخروج بالبصمة: {exit?'مفعّل':'متوقف'}</button>
 <button type="button" disabled={busy||!enabled} className={button} onClick={()=>window.dispatchEvent(new Event('bakr-lock-now'))}><LockKeyhole size={19} className="inline-block ml-2"/> قفل التطبيق الآن</button>
 <p className="text-xs text-slate-300">للخيارات الأمنية أدخل الرمز الحالي. عند تفعيل القفل يُقفل التطبيق عند الرجوع من الخلفية. بصمة الخروج تخص زر الرجوع مرتين، ولا تمنع زر النظام أو إغلاق التطبيق بالقوة.</p>
 <div className="rounded-xl border border-white/15 p-3 space-y-3"><h3 className="font-bold text-white"><Mail size={19} className="inline-block ml-2"/> استرجاع الرقم السري</h3>
 <p className="text-xs text-slate-300">{recoveryReady?'يتطلب بريدًا مسجلًا في خدمة التحقق واتصالًا بالإنترنت.':'خدمة الاسترجاع بالبريد غير متصلة في النسخة التجريبية. احتفظ برقمك السري.'}</p>
 <input className={input} type="email" value={email} onChange={e=>{setEmail(e.target.value);setSent('');}} placeholder="البريد الإلكتروني" disabled={!recoveryReady||busy}/>
 <button type="button" disabled={!recoveryReady||busy} className={button} onClick={()=>void run(requestCode)}>إرسال رمز تحقق</button>
 {sent&&<><input className={input} value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,''))} placeholder="رمز البريد" inputMode="numeric"/><button type="button" disabled={busy} className={button} onClick={()=>void run(verifyEmail)}>تحقق واحفظ البريد</button></>}</div>
 {message&&<p role="status" className={error?'text-red-300 text-sm':'text-emerald-300 text-sm'}>{message}</p>}
 </div>;
}
