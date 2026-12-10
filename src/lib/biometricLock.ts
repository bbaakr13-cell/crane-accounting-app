import { Capacitor } from '@capacitor/core';
import { BiometricAuth, AndroidBiometryStrength } from '@aparajita/capacitor-biometric-auth';
const ENTRY='baakr_pro_biometric_enabled', EXIT='baakr_pro_lock_biometric_exit';
let prompting=false;
export function isBiometricPromptActive(){return prompting;}
export function biometricEntryEnabled(){return localStorage.getItem(ENTRY)==='true';}
export function biometricExitEnabled(){return localStorage.getItem(EXIT)==='true';}
export function setBiometricEntry(enabled:boolean){localStorage.setItem(ENTRY,String(enabled));}
export function setBiometricExit(enabled:boolean){localStorage.setItem(EXIT,String(enabled));}
export async function authenticateBiometric(reason:string){
 if(!Capacitor.isNativePlatform())throw new Error('البصمة متاحة في تطبيق Android المثبت فقط');
 if(prompting)throw new Error('طلب تحقق آخر قيد التنفيذ');
 prompting=true;
 try{
  const info=await BiometricAuth.checkBiometry();
  if(!info.isAvailable)throw new Error('سجل بصمتك في إعدادات الجوال أولًا');
  await BiometricAuth.authenticate({reason,cancelTitle:'إلغاء',allowDeviceCredential:false,androidTitle:'BAKR PRO',androidSubtitle:reason,androidConfirmationRequired:true,androidBiometryStrength:AndroidBiometryStrength.strong});
 }finally{prompting=false;}
}
