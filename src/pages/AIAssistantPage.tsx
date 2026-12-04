import {
  Bot, Send, Sparkles, TrendingUp, Wallet, Receipt, BarChart3, Mic, MicOff,
  Volume2, VolumeX, Users, Wrench, FileText, AlertTriangle, ExternalLink,
  RefreshCw, CalendarDays, ShieldCheck, Check, X, Truck, Download,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SpeechRecognition } from '@capgo/capacitor-speech-recognition';
import { AppLayout } from '@/components/layout/AppLayout';
import { formatSAR } from '@/lib/format';
import { fetchDashboardTotals, fetchAllTransactions, type DashboardTotals } from '@/lib/transactions';

const DRIVER_KEY = 'crane_drivers_v1';
const EXPENSE_KEY = 'crane_accounting_driver_equipment_expenses_v1';
const DOCUMENTS_KEY = 'crane_accounting_equipment_documents_v1';
const WORK_INVOICE_KEY = 'baakr-work-invoice-v3';
const AI_CHAT_KEY = 'baakr_ai_chat_v2';
const AI_AUDIT_KEY = 'baakr_ai_audit_v1';

type Driver = { id:number; name:string; phone:string; equipment:string; salary:number; workDays:number; absentDays:number; extraAmount:number; withdrawals:number };
type ExpenseRecord = { id:number; date:string; driverId:string; driverName:string; equipmentId:string; equipmentName:string; category:string; amount:number; location:string; notes:string; affectsDriverBalance:boolean; createdAt:string; updatedAt:string };
type StoredFile = { name:string; mime:string; dataUrl:string };
type DocumentInfo = { id:string; title:string; number:string; issueDate:string; expiryDate:string; notes:string; file?:StoredFile|null };
type DriverInfo = {name:string;phone:string;iqamaNumber:string;iqamaExpiry:string;licenseNumber:string;licenseExpiry:string;tuvNumber:string;tuvIssueDate:string;tuvExpiryDate:string;iqamaFile?:StoredFile|null;licenseFile?:StoredFile|null;tuvFile?:StoredFile|null};
type EquipmentFile = { id:string;name:string;brand:string;capacity:string;model:string;year:string;plateNumber:string;chassisNumber:string;serialNumber:string;image?:StoredFile|null;registration:DocumentInfo;craneTuv:DocumentInfo;insurance:DocumentInfo;driver:DriverInfo;extraDocuments:DocumentInfo[];notes:string };
type WorkInvoiceDraft = { customer?:string;invoiceNo?:string;date?:string;description?:string;qty?:string;unitPrice?:string;receivedBy?:string;salesman?:string };
type AdvanceDraft = {driverId:number;driverName:string;equipmentName:string;amount:number;date:string;note:string;requestId:string};
type MessageAction = {label:string;route:string} | {label:string;kind:'invoice';draft:WorkInvoiceDraft} | {label:string;kind:'advance';draft:AdvanceDraft};
type Message = {id:number;type:'user'|'ai';text:string;action?:MessageAction};
type Range = {from:string;to:string};
type Report = {title:string;subtitle:string;lines:string[];total?:number};

function readArray<T>(key:string):T[] {try{const v=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(v)?v:[]}catch{return []}}
function norm(s:string){return String(s||'').toLowerCase().replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[ًٌٍَُِّْـ]/g,'').replace(/\s+/g,' ').trim()}
function loose(h:string,n:string){const a=norm(h),b=norm(n);return !!b&&(a.includes(b)||b.includes(a))}
function ascii(s:string){return String(s||'').replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))}
function sar(n:number){return formatSAR(Number(n)||0)}
function dateISO(d=new Date()){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function validDate(s:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(`${s}T12:00:00`);return !Number.isNaN(d.getTime())&&dateISO(d)===s}
function daysUntil(value:string){if(!validDate(value))return null;const a=new Date(`${dateISO()}T12:00:00`),b=new Date(`${value}T12:00:00`);return Math.round((b.getTime()-a.getTime())/86400000)}
function expiry(value:string){const d=daysUntil(value);return d===null?'لا يوجد تاريخ انتهاء مسجل':d<0?`منتهي منذ ${-d} يوم`:d===0?'ينتهي اليوم':d<=30?`باقي ${d} يوم`:`ساري، باقي ${d} يوم`}
function displayDate(iso:string){return validDate(iso)?`${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}`:iso}
const MONTHS:Record<string,number>={يناير:1,فبراير:2,مارس:3,ابريل:4,أبريل:4,مايو:5,يونيو:6,يوليو:7,اغسطس:8,أغسطس:8,سبتمبر:9,اكتوبر:10,أكتوبر:10,نوفمبر:11,ديسمبر:12};
function monthNumber(x:string){const a=ascii(x);return /^\d{1,2}$/.test(a)?Number(a):MONTHS[x]||MONTHS[norm(x)]||0}
function parseDateToken(s:string,baseYear:number){const v=ascii(s.trim());let m=v.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);if(m){const d=`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;return validDate(d)?d:null}m=v.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{4}))?$/);if(m){const d=`${m[3]||baseYear}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;return validDate(d)?d:null}m=v.match(/^(\d{1,2})\s+(يناير|فبراير|مارس|ابريل|أبريل|مايو|يونيو|يوليو|اغسطس|أغسطس|سبتمبر|اكتوبر|أكتوبر|نوفمبر|ديسمبر)(?:\s+(\d{4}))?$/i);if(m){const d=`${m[3]||baseYear}-${String(monthNumber(m[2])).padStart(2,'0')}-${m[1].padStart(2,'0')}`;return validDate(d)?d:null}return null}
const DATE_WORD='(?:\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}[-/]\\d{1,2}(?:[-/]\\d{4})?|\\d{1,2}\\s+(?:يناير|فبراير|مارس|ابريل|أبريل|مايو|يونيو|يوليو|اغسطس|أغسطس|سبتمبر|اكتوبر|أكتوبر|نوفمبر|ديسمبر)(?:\\s+\\d{4})?)';
function parseRange(raw:string):Range|null{
 const t=ascii(raw),year=new Date().getFullYear();
 const m=t.match(new RegExp(`(?:من\\s+(?:تاريخ\\s+)?|بين\\s+)(${DATE_WORD})\\s+(?:الى|إلى|حتى|لغاية|و)\\s*(?:تاريخ\\s+)?(${DATE_WORD})`,'i'));
 if(m){const from=parseDateToken(m[1],year),to=parseDateToken(m[2],year);return from&&to&&from<=to?{from,to}:null}
 const month=t.match(/(?:شهر|خلال)\s+(يناير|فبراير|مارس|ابريل|أبريل|مايو|يونيو|يوليو|اغسطس|أغسطس|سبتمبر|اكتوبر|أكتوبر|نوفمبر|ديسمبر|\d{1,2})(?:\s+(\d{4}))?/i);
 if(month){const n=monthNumber(month[1]),y=Number(month[2])||year;if(n>=1&&n<=12){const from=`${y}-${String(n).padStart(2,'0')}-01`;const to=dateISO(new Date(y,n,0));return {from,to}}}
 if(/\bاليوم\b/.test(t))return {from:dateISO(),to:dateISO()};
 if(/\bامس\b|\bأمس\b/.test(t)){const d=new Date();d.setDate(d.getDate()-1);return {from:dateISO(d),to:dateISO(d)}}
 return null;
}
function parseOperationDate(raw:string){const t=ascii(raw),year=new Date().getFullYear();if(/\bامس\b|\bأمس\b/.test(t)){const d=new Date();d.setDate(d.getDate()-1);return dateISO(d)}const m=t.match(new RegExp(`(?:بتاريخ|تاريخ|يوم)\\s+(${DATE_WORD})`,'i'));return m?parseDateToken(m[1],year):dateISO()}
function parseAmount(raw:string){const t=ascii(raw).replace(/,/g,'');const patterns=[/(?:سلفه|سلفة|سحب)\s*(?:بمبلغ|بـ|ب|قدرها|مبلغ)?\s*(\d+(?:\.\d+)?)/i,/(?:بمبلغ|مبلغ|بقيمة|بقيمة|بـ|ب)\s*(\d+(?:\.\d+)?)/i,/(\d+(?:\.\d+)?)\s*(?:ريال|ر\.س)/i];for(const p of patterns){const m=t.match(p);if(m)return Number(m[1])}return null}
function nearNumber(t:string,words:string[]){for(const w of words){const m=ascii(t).match(new RegExp(`${w}\\s*(?:هو|هي|بـ|ب|:)?\\s*([0-9.,]+)`,'i'));if(m)return m[1].replace(/,/g,'')}return ''}
function parseInvoice(raw:string):WorkInvoiceDraft|null{
 const n=norm(raw);if(!n.includes('فاتوره')||!/(اعمل|جهز|سوي|انشئ|طلع)/.test(n))return null;
 const d:WorkInvoiceDraft={date:parseOperationDate(raw),qty:nearNumber(n,['الكميه','كميه'])||'1',unitPrice:nearNumber(n,['السعر','سعر الوحده','المبلغ']),invoiceNo:nearNumber(n,['رقم الفاتوره','فاتوره رقم'])};
 const c=n.match(/(?:للعميل|العميل|للسيد|السيد|للشركه|الشركه)\s+(.+?)(?=\s+(?:العمل|البيان|الكميه|السعر|المبلغ|رقم الفاتوره|بتاريخ|تاريخ|$))/);if(c?.[1])d.customer=c[1].trim();
 const w=n.match(/(?:العمل|البيان)\s+(.+?)(?=\s+(?:الكميه|السعر|المبلغ|رقم الفاتوره|بتاريخ|تاريخ|$))/);if(w?.[1])d.description=w[1].trim();return d;
}
function mergeInvoice(d:WorkInvoiceDraft){let current:any={};try{current=JSON.parse(localStorage.getItem(WORK_INVOICE_KEY)||'{}')||{}}catch{}const rows=Array.isArray(current.rows)?[...current.rows]:[];while(rows.length<4)rows.push({description:'',qty:'',unitPrice:''});rows[0]={...rows[0],description:d.description||'',qty:d.qty||'1',unitPrice:d.unitPrice||''};localStorage.setItem(WORK_INVOICE_KEY,JSON.stringify({...current,...d,rows}))}
function recordMatchesDriver(r:ExpenseRecord,d:Driver){return String(r.driverId||'')===String(d.id)||(!r.driverId&&norm(r.driverName)===norm(d.name))}
function isAdvance(r:ExpenseRecord){return r.affectsDriverBalance===true||r.category==='سلفة / سحب'}
function autoWithdrawals(d:Driver,records:ExpenseRecord[]){return records.filter(r=>recordMatchesDriver(r,d)&&isAdvance(r)).reduce((sum,r)=>sum+(Number(r.amount)||0),0)}
function downloadReport(report:Report){
 const content=[report.title,report.subtitle,'',...report.lines,report.total!==undefined?`الإجمالي: ${sar(report.total)}`:''].join('\r\n');
 const blob=new Blob(['\ufeff',content],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`BAKR-AI-Report-${dateISO()}.txt`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
}
export function AIAssistantPage(){
 const navigate=useNavigate();
 const [input,setInput]=useState(''),[listening,setListening]=useState(false),[voiceEnabled,setVoiceEnabled]=useState(false),[busy,setBusy]=useState(false);
 const [speechNotice,setSpeechNotice]=useState('');
 const [totals,setTotals]=useState<DashboardTotals>({totalIncome:0,totalExpenses:0,netProfit:0,receivables:0});
 const [transactionCount,setTransactionCount]=useState(0);
 const [drivers,setDrivers]=useState<Driver[]>([]),[expenses,setExpenses]=useState<ExpenseRecord[]>([]),[equipmentDocs,setEquipmentDocs]=useState<EquipmentFile[]>([]);
 const [report,setReport]=useState<Report|null>(null);
 const [messages,setMessages]=useState<Message[]>(()=>{try{const v=JSON.parse(localStorage.getItem(AI_CHAT_KEY)||'[]');if(Array.isArray(v)&&v.length)return v}catch{}return [{id:1,type:'ai',text:'أهلاً بك في BAKR AI PRO 🏗️\nاطلب كشف سلف سائق من تاريخ إلى تاريخ، أو سجّل سلفة بتاريخ تختاره، أو جهز فاتورة عمل.\nأي تسجيل مالي لا يحدث إلا بموافقتك.'}];});
 useEffect(()=>{void loadData()},[]);
 useEffect(()=>{try{localStorage.setItem(AI_CHAT_KEY,JSON.stringify(messages.slice(-65)))}catch{}},[messages]);
 async function loadData(){try{const [all,tx]=await Promise.all([fetchDashboardTotals(),fetchAllTransactions()]);setTotals(all);setTransactionCount(tx.length)}catch(e){console.error('BAKR AI financial read',e)}setDrivers(readArray<Driver>(DRIVER_KEY));setExpenses(readArray<ExpenseRecord>(EXPENSE_KEY));setEquipmentDocs(readArray<EquipmentFile>(DOCUMENTS_KEY))}
 const alerts=useMemo(()=>{const out:{equipment:string;title:string;days:number}[]=[];equipmentDocs.forEach(e=>{const items:[string,string|undefined][]=[['رخصة الكرين',e.registration?.expiryDate],['TUV الكرين',e.craneTuv?.expiryDate],['التأمين',e.insurance?.expiryDate],['إقامة السائق',e.driver?.iqamaExpiry],['رخصة السائق',e.driver?.licenseExpiry],['TUV السائق',e.driver?.tuvExpiryDate]];items.forEach(([title,date])=>{const days=daysUntil(date||'');if(days!==null&&days<=30)out.push({equipment:e.name||e.brand||'معدة',title,days})})});return out.sort((a,b)=>a.days-b.days)},[equipmentDocs]);
 function driverFor(q:string){const candidates=drivers.filter(d=>loose(q,d.name)).sort((a,b)=>b.name.length-a.name.length);return candidates[0]}
 function equipmentFor(q:string){return equipmentDocs.find(e=>[e.name,e.brand,e.capacity,e.model,e.plateNumber].some(v=>v&&loose(q,v)))}
 function driverStatement(d:Driver,range:Range|null):{text:string;report?:Report}{
  const items=expenses.filter(r=>recordMatchesDriver(r,d)&&isAdvance(r)&&(!range||(r.date>=range.from&&r.date<=range.to))).sort((a,b)=>a.date.localeCompare(b.date));
  const sum=items.reduce((v,r)=>v+(Number(r.amount)||0),0);
  const period=range?`من ${displayDate(range.from)} إلى ${displayDate(range.to)}`:'لكل التواريخ';
  const lines=items.map(r=>`${displayDate(r.date)} | ${r.category} | ${sar(r.amount)}${r.notes?' | '+r.notes:''}`);
  const title=`كشف السلف والسحوبات — ${d.name}`;
  const obj:Report={title,subtitle:period,lines:lines.length?lines:['لا توجد سلف أو سحوبات مسجلة في الفترة المحددة.'],total:sum};
  return{text:[`👷 ${title}`,`📅 ${period}`,`عدد العمليات: ${items.length}`,`إجمالي السلف: ${sar(sum)}`,...lines.slice(0,12).map(x=>'• '+x),...(items.length>12?[`و${items.length-12} عملية أخرى في الملف القابل للتنزيل.`]:[]),'','ملاحظة: هذا كشف السلف المسجلة في سجل مصروفات السائقين فقط، وليس كشف راتب تاريخي.'].join('\n'),report:obj};
 }
 function driverBalance(d:Driver){const auto=autoWithdrawals(d,expenses);const manual=Number(d.withdrawals)||0;return [`👷 حساب السائق: ${d.name}`,`المعدة: ${d.equipment||'-'}`,`الراتب: ${sar(d.salary)}`,`الإضافي: ${sar(d.extraAmount)}`,`سحوبات يدوية: ${sar(manual)}`,`سلف من سجل المصروفات: ${sar(auto)}`,`إجمالي السحب: ${sar(manual+auto)}`,`المتبقي حسب الحساب الحالي: ${sar((Number(d.salary)||0)+(Number(d.extraAmount)||0)-manual-auto)}`,'هذه أرصدة حالية، وليست مقيّدة بفترة تاريخية.'].join('\n')}
 function getAnswer(question:string):{text:string;action?:MessageAction;report?:Report}{
  const t=norm(question),d=driverFor(question),e=equipmentFor(question),range=parseRange(question),invoice=parseInvoice(question);
  if(invoice){const missing=[!invoice.customer?'اسم العميل':'',!invoice.description?'وصف العمل':'',!invoice.unitPrice?'السعر':''].filter(Boolean);if(missing.length)return{text:`🧾 لإنشاء فاتورة ناقص: ${missing.join('، ')}.\nأعد الطلب مع هذه البيانات.`};return{text:`🧾 مسودة فاتورة عمل\nالعميل: ${invoice.customer}\nالعمل: ${invoice.description}\nالكمية: ${invoice.qty}\nالسعر: ${invoice.unitPrice} ريال\nالتاريخ: ${displayDate(invoice.date||dateISO())}\nاضغط الزر للتعبئة والفتح، ولن تصدر الفاتورة تلقائياً.`,action:{label:'تأكيد وفتح فاتورة العمل',kind:'invoice',draft:invoice}}}
  const advance=/(سلفه|سلفه|سلفة|سحب)/.test(t)&&/(سجل|سجلي|ضيف|اضف|اعمل|قيد|قيدلي)/.test(t);
  if(advance){if(!d)return{text:'اذكر اسم سائق مسجّل، مثلاً: «سجل على السائق محمد سلفة 70 ريال بتاريخ 15 نوفمبر 2026».',action:{label:'فتح السائقين',route:'/drivers'}};const amount=parseAmount(question),date=parseOperationDate(question);if(!amount||!Number.isFinite(amount)||amount<=0||amount>1000000)return{text:'اذكر مبلغ السلفة واضحاً بالريال، مثل «سلفة 70 ريال».'};if(!date||!validDate(date))return{text:'التاريخ غير واضح. استخدم مثلاً «بتاريخ 15/11/2026».'};return{text:`📝 عملية جاهزة للمراجعة\nالنوع: سلفة / سحب\nالسائق: ${d.name}\nالكرين: ${d.equipment||'غير محدد'}\nالمبلغ: ${sar(amount)}\nتاريخ العملية: ${displayDate(date)}\nوقت الإدخال الفعلي: عند التأكيد\n\nلن تُسجل إلا بعد ضغط تأكيد.`,action:{label:'تأكيد تسجيل سلفة السائق',kind:'advance',draft:{driverId:d.id,driverName:d.name,equipmentName:d.equipment||'',amount,date,note:'أُدخلت بواسطة BAKR AI PRO بعد تأكيد المستخدم',requestId:`AI-${Date.now()}-${Math.random().toString(36).slice(2,9)}`}}}}
  if(d&&/(كشف|ملخص|تقرير|سلف|سحوبات|سحب)/.test(t)&&range){const r=driverStatement(d,range);return r}
  if(d&&/(كشف|ملخص|تقرير)/.test(t)){return {text:`حدد الفترة لكشف السائق ${d.name}، مثلاً: «كشف سلف ${d.name} من 01/11/2026 إلى 30/11/2026».`}}
  if(d&&/(حساب|راتب|متبقي|السائق|السواق)/.test(t))return{text:driverBalance(d),action:{label:'فتح السائقين',route:'/drivers'}};
  if(/(مشوار|يوميه|يومية|مشاوير)/.test(t)&&/(سجل|ضيف|اضف|جهز|اعمل)/.test(t))return{text:`🏗️ فهمت طلب المشوار. التاريخ المقترح: ${displayDate(parseOperationDate(question)||dateISO())}.\nلتجنب إنشاء مشوار في حساب غير صحيح، افتح نموذج العمل الأصلي وأكمل بياناته. الربط الآلي يحتاج ملف حفظ المشاوير من مشروعك.`,action:{label:'فتح إضافة عمل / مشوار',route:'/add'}};
  if(e&&/(tuv|تامين|تأمين|رخصه|رخصة|مستند|اوراق|أوراق|كرين|معده|معدة)/.test(t)){return{text:[`🏗️ ${e.name||e.brand||'المعدة'}`,`الحمولة: ${e.capacity||'-'}`,`الموديل: ${e.model||'-'}`,`اللوحة: ${e.plateNumber||'-'}`,`السائق: ${e.driver?.name||'-'}`,`رخصة الكرين: ${expiry(e.registration?.expiryDate||'')}`,`TUV: ${expiry(e.craneTuv?.expiryDate||'')}`,`التأمين: ${expiry(e.insurance?.expiryDate||'')}`].join('\n'),action:{label:'فتح مستندات الكرين',route:'/equipment-documents'}}}
  if(/(من تاريخ|من \d|بين \d|الى تاريخ|إلى تاريخ|شهر نوفمبر|شهر ديسمبر)/.test(ascii(question))&&/(تقرير|ملخص|كشف|حساب|مشاوير|عميل|كرين|ارباح|ارباح|مصروف)/.test(t)){return{text:`📅 ${range?`الفترة المطلوبة: ${displayDate(range.from)} إلى ${displayDate(range.to)}.\n`:'حدد فترة صحيحة من تاريخ إلى تاريخ.\n'}عرض تقرير تاريخي شامل للعملاء والكرينات والمشاوير يتطلب قراءة جداولها الأصلية وربطها قبل احتساب المبالغ. لم أخمّن الأرقام أو أستخدم إجمالي كل الوقت على أنه إجمالي الفترة.`,action:{label:'فتح التقارير الحالية',route:'/reports'}}}
  if(/(تنبيه|انتباهي|ينتهي|منتهي)/.test(t)){const lines=alerts.slice(0,10).map(a=>`${a.days<0?'🔴':'🟠'} ${a.equipment} — ${a.title}: ${a.days<0?`منتهي منذ ${-a.days} يوم`:a.days===0?'ينتهي اليوم':`باقي ${a.days} يوم`}`);return{text:lines.length?`⚠️ تنبيهات الوثائق:\n${lines.join('\n')}`:'✅ لا توجد وثائق مسجلة منتهية أو تنتهي خلال 30 يوماً.',action:{label:'فتح المستندات',route:'/equipment-documents'}}}
  if(/(السائقين|السواقين)/.test(t))return{text:drivers.length?`السائقون (${drivers.length}):\n${drivers.map(x=>`• ${x.name} — ${x.equipment||'بدون معدة'}`).slice(0,20).join('\n')}`:'لا يوجد سائقون مسجلون.',action:{label:'فتح السائقين',route:'/drivers'}};
  if(/(المستحق|ديون)/.test(t))return{text:`إجمالي المستحقات المسجلة: ${sar(totals.receivables)}.\nهذا إجمالي حالي، وليس خاصاً بفترة تاريخية.`,action:{label:'فتح العملاء',route:'/customers'}};
  if(/(الدخل|الايراد|ايراد)/.test(t))return{text:`إجمالي الدخل الحالي: ${sar(totals.totalIncome)}.`,action:{label:'فتح الحركات',route:'/transactions'}};
  if(/(مصروف|الصرف)/.test(t))return{text:`إجمالي المصروفات الحالية: ${sar(totals.totalExpenses)}.`,action:{label:'فتح المصروفات',route:'/expenses'}};
  if(/(ربح|صافي)/.test(t))return{text:`صافي الربح المسجل حالياً: ${sar(totals.netProfit)}.`,action:{label:'فتح التقارير',route:'/reports'}};
  if(/(ملخص|وضع الحساب|حساباتي|اليوم)/.test(t))return{text:`📊 ملخص الحساب الحالي (جميع الفترات):\nالدخل: ${sar(totals.totalIncome)}\nالمصروفات: ${sar(totals.totalExpenses)}\nالصافي: ${sar(totals.netProfit)}\nالمستحقات: ${sar(totals.receivables)}\nالحركات: ${transactionCount}\nالسائقون: ${drivers.length}\nملفات المعدات: ${equipmentDocs.length}\nتنبيهات الوثائق: ${alerts.length}`};
  return{text:'أنا BAKR AI PRO 🏗️\nجرّب:\n• «سجل على السائق محمد سلفة 70 ريال بتاريخ 15/11/2026»\n• «كشف سلف محمد من 01/11/2026 إلى 30/11/2026»\n• «سوّي فاتورة عمل للعميل أحمد، العمل رفع حديد، السعر 2500»\n• «وش يحتاج انتباهي؟»\n\nالتسجيل يتطلب تأكيدك، والتقارير لا تعرض أرقاماً تخمينية.'}
 }
 function speak(text:string){if(!voiceEnabled||!('speechSynthesis'in window))return;try{window.speechSynthesis.cancel();const a=new SpeechSynthesisUtterance(text);a.lang='ar-SA';a.rate=.95;window.speechSynthesis.speak(a)}catch{}}
 function sendMessage(v?:string){const text=(v??input).trim();if(!text)return;const r=getAnswer(text),now=Date.now();setMessages(old=>[...old,{id:now,type:'user',text},{id:now+1,type:'ai',text:r.text,action:r.action}]);if(r.report)setReport(r.report);else setReport(null);setInput('');speak(r.text)}
 // Speech recognition is deliberately offline-only: never fall back to Google's online popup.
 async function startVoice(){
  if(listening){
   try { await SpeechRecognition.stop(); } catch(e){ console.warn('Voice stop:',e); }
   setListening(false);
   return;
  }
  setSpeechNotice('');
  try {
   const service = await SpeechRecognition.available();
   if(!service.available){
    setSpeechNotice('خدمة التعرف على الكلام غير متاحة في هذا الجوال. تقدر تستخدم الكتابة.');
    return;
   }
   // This API is supplied in the supported v8 plugin releases. Check at runtime as well,
   // so older native installations don't accidentally fall back to an online recognizer.
   const recognizer = SpeechRecognition as typeof SpeechRecognition & {
    isOnDeviceRecognitionAvailable?: (options?: {language?:string})=>Promise<{available:boolean}>;
   };
   if(typeof recognizer.isOnDeviceRecognitionAvailable !== 'function'){
    setSpeechNotice('نسخة التعرف الصوتي المثبتة لا تدعم فحص العمل بدون إنترنت. حدّث APK إلى النسخة الجديدة.');
    return;
   }
   const local = await recognizer.isOnDeviceRecognitionAvailable({language:'ar-SA'});
   if(!local.available){
    setSpeechNotice('العربية غير متاحة للتعرف الصوتي المحلي حالياً. جرّب تنزيل حزمة العربية من إعدادات التعرف على الكلام في الجوال. الكتابة تعمل بدون نت.');
    return;
   }
   const permission = await SpeechRecognition.checkPermissions();
   if((permission as any).microphone!=='granted'&&(permission as any).speechRecognition!=='granted'){
    const requested = await SpeechRecognition.requestPermissions();
    if((requested as any).microphone!=='granted'&&(requested as any).speechRecognition!=='granted'){
     setSpeechNotice('اسمح للتطبيق باستخدام الميكروفون من إعدادات أندرويد أولاً.');
     return;
    }
   }
   setListening(true);
   const result = await SpeechRecognition.start({
    language:'ar-SA',
    maxResults:3,
    partialResults:false,
    popup:false,
    useOnDeviceRecognition:true,
   });
   const transcript = result.matches?.[0]?.trim() || '';
   if(transcript){
    setInput(transcript); // User can inspect and send the command manually.
    setSpeechNotice('تم تحويل الكلام إلى نص محلياً. راجع الأمر ثم اضغط إرسال.');
   }else{
    setSpeechNotice('لم يصل نص واضح من الميكروفون. حاول مرة ثانية، أو اكتب الأمر.');
   }
  }catch(e){
   console.error('BAKR AI offline voice error:',e);
   setSpeechNotice('تعذّر التعرف الصوتي المحلي. تأكد من توفر حزمة العربية على الجهاز وإذن الميكروفون، ثم جرّب مجدداً.');
  }finally{
   setListening(false);
  }
 }
 async function runAction(action?:MessageAction){if(!action||busy)return;if('route'in action){navigate(action.route);return}if(action.kind==='invoice'){if(!window.confirm(`تعبئة مسودة الفاتورة للعميل ${action.draft.customer} بتاريخ ${displayDate(action.draft.date||dateISO())}؟`))return;mergeInvoice(action.draft);navigate('/work-invoice');return}
 if(action.kind==='advance'){
  const d=action.draft;if(!window.confirm(`تأكيد تسجيل سلفة؟\nالسائق: ${d.driverName}\nالمبلغ: ${sar(d.amount)}\nتاريخ العملية: ${displayDate(d.date)}`))return;
  setBusy(true);
  try{
   const latestDrivers=readArray<Driver>(DRIVER_KEY);const actual=latestDrivers.find(x=>String(x.id)===String(d.driverId));if(!actual){alert('هذا السائق لم يعد موجوداً. لم تُحفظ العملية.');return}
   const list=readArray<ExpenseRecord>(EXPENSE_KEY);if(list.some(x=>String(x.notes||'').includes(d.requestId))){alert('هذه العملية سبق تسجيلها. لن نسجلها مرتين.');return}const stamp=new Date().toISOString();const id=Math.max(Date.now(),...list.map(x=>Number(x.id)||0))+1;
   const record:ExpenseRecord={id,date:d.date,driverId:String(actual.id),driverName:actual.name,equipmentId:'',equipmentName:d.equipmentName||actual.equipment||'',category:'سلفة / سحب',amount:d.amount,location:'',notes:`${d.note} | ${d.requestId}`,affectsDriverBalance:true,createdAt:stamp,updatedAt:stamp};
   localStorage.setItem(EXPENSE_KEY,JSON.stringify([...list,record]));
   try{const audit=readArray<any>(AI_AUDIT_KEY);localStorage.setItem(AI_AUDIT_KEY,JSON.stringify([...audit,{id,action:'driver_advance',date:d.date,createdAt:stamp,driverId:actual.id,amount:d.amount}].slice(-500)))}catch{}
   setExpenses([...list,record]);const now=Date.now();setMessages(old=>[...old,{id:now,type:'ai',text:`✅ تم تسجيل سلفة ${sar(d.amount)} على ${actual.name} بتاريخ ${displayDate(d.date)} في سجل سلف السائقين.\nرقم العملية: ${id}`}]);
  }catch(err){console.error('AI advance save',err);alert('تعذر تسجيل السلفة. لم يتم تأكيد نجاح الحفظ.')}finally{setBusy(false)}
 }}
 const quick=['سجل سلفة لسائق','كشف سلف سائق من تاريخ إلى تاريخ','اعطني ملخص الحساب','وش يحتاج انتباهي؟','جهز فاتورة عمل'];
 return <AppLayout><div dir="rtl" className="w-full pb-8">
  <section className="relative overflow-hidden rounded-[26px] p-5 mb-4 border border-amber-400/20" style={{background:'linear-gradient(135deg,#142c45,#0c1c30 65%,#081423)'}}>
   <div className="relative flex items-center gap-3"><div className="w-14 h-14 rounded-2xl bg-amber-400/10 border border-amber-400/25 flex items-center justify-center"><Bot className="w-8 h-8 text-amber-300"/></div><div className="flex-1"><div className="flex items-center gap-2"><h1 className="text-[21px] font-black text-white">BAKR AI <span className="text-amber-300">PRO</span></h1><Sparkles className="w-4 h-4 text-amber-300"/></div><p className="text-[11px] text-slate-300 mt-1">مساعد الإدارة والحسابات والمشاوير</p><div className="text-[10px] text-emerald-300 mt-2 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5"/> مراجعة قبل تسجيل أي عملية</div></div><button onClick={()=>void loadData()} className="w-10 h-10 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center" aria-label="تحديث البيانات"><RefreshCw className="w-4 h-4 text-white"/></button></div>
  </section>
  <section className="grid grid-cols-2 gap-2 mb-3"><MiniCard title="الدخل الحالي" value={sar(totals.totalIncome)} icon={TrendingUp}/><MiniCard title="المستحقات" value={sar(totals.receivables)} icon={Wallet}/><MiniCard title="صافي الربح" value={sar(totals.netProfit)} icon={BarChart3}/><MiniCard title="الحركات" value={String(transactionCount)} icon={Receipt}/></section>
  <section className="grid grid-cols-3 gap-2 mb-4"><SmallStatus icon={Users} label="السائقون" value={drivers.length}/><SmallStatus icon={Wrench} label="ملفات المعدات" value={equipmentDocs.length}/><SmallStatus icon={AlertTriangle} label="تنبيهات الوثائق" value={alerts.length} warning={alerts.length>0}/></section>
  <section className="overflow-hidden rounded-[24px] border border-white/10 bg-[#081827]">
   <div className="flex items-center gap-3 p-4 border-b border-white/10"><div className="w-10 h-10 rounded-xl bg-amber-400/10 flex items-center justify-center"><Bot className="w-6 h-6 text-amber-300"/></div><div className="flex-1"><p className="font-black text-sm text-white">المحادثة الذكية</p><p className="text-[10px] text-slate-400">تكلم أو اكتب بالعربي وحدد تاريخ العملية</p></div><button onClick={()=>setVoiceEnabled(v=>!v)} className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center" aria-label="تشغيل أو إيقاف الرد الصوتي">{voiceEnabled?<Volume2 className="w-4 h-4 text-amber-300"/>:<VolumeX className="w-4 h-4 text-slate-400"/>}</button></div>
   <div className="p-4 min-h-[320px] max-h-[470px] overflow-y-auto space-y-3">{messages.map(m=><div key={m.id} className={`flex ${m.type==='user'?'justify-start':'justify-end'}`}><div className={`max-w-[91%] rounded-2xl px-4 py-3 text-xs leading-6 whitespace-pre-line ${m.type==='user'?'bg-amber-500 text-[#122135] font-medium':'bg-white/5 border border-white/10 text-slate-100'}`}>{m.type==='ai'&&<div className="flex items-center gap-2 text-amber-300 text-[10px] font-black mb-1"><Bot className="w-4 h-4"/> BAKR AI PRO</div>}{m.text}{m.type==='ai'&&m.action&&<button disabled={busy} onClick={()=>void runAction(m.action)} className="w-full mt-3 rounded-xl min-h-11 px-3 bg-amber-400/15 border border-amber-400/30 text-amber-200 font-black text-xs flex items-center justify-center gap-2 disabled:opacity-40">{'route'in m.action?<ExternalLink className="w-4 h-4"/>:<Check className="w-4 h-4"/>}{m.action.label}</button>}</div></div>)}</div>
   {report&&<div className="mx-4 mb-3 p-3 rounded-xl border border-emerald-400/25 bg-emerald-400/5"><div className="flex justify-between items-center gap-2"><div><p className="text-sm font-bold text-white">{report.title}</p><p className="text-xs text-slate-400">{report.subtitle}</p></div><button onClick={()=>downloadReport(report)} className="flex items-center gap-1 text-xs text-emerald-200 rounded-lg border border-emerald-500/30 px-3 py-2"><Download className="w-4 h-4"/> حفظ التقرير</button></div><p className="text-[10px] text-slate-400 mt-2">يُحفظ كنص عربي قابل للمشاركة؛ إصدار PDF احترافي يحتاج ربط مولد PDF الخاص بالتطبيق.</p></div>}
   <div className="flex gap-2 overflow-x-auto px-3 pb-3">{quick.map(q=><button key={q} onClick={()=>{setInput(q);}} className="shrink-0 px-3 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-200">{q}</button>)}</div>
   <div className="p-3 border-t border-white/10">{listening&&<p className="mb-2 text-xs text-red-300 text-center">🎙️ أسمعك الآن — تعرّف محلي فقط</p>}{speechNotice&&<p role="status" className="mb-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200 text-center">{speechNotice}</p>}<div className="flex items-center gap-2"><input value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')sendMessage()}} placeholder="مثال: سجل سلفة محمد 70 ريال بتاريخ 15/11/2026" className="min-w-0 flex-1 h-12 rounded-xl bg-white/5 border border-white/10 text-slate-100 text-xs px-3 focus:outline-none focus:border-amber-400/40"/><button type="button" onClick={()=>void startVoice()} aria-label={listening?'إيقاف التعرف الصوتي':'بدء التعرف الصوتي بدون إنترنت'} className={`w-12 h-12 rounded-xl flex items-center justify-center border ${listening?'bg-red-500/15 border-red-400/30':'bg-white/5 border-white/10'}`}>{listening?<MicOff className="w-5 h-5 text-red-300"/>:<Mic className="w-5 h-5 text-amber-300"/>}</button><button disabled={!input.trim()} onClick={()=>sendMessage()} className="w-12 h-12 rounded-xl bg-amber-500 disabled:opacity-40 flex items-center justify-center"><Send className="w-5 h-5 text-[#0b1727]"/></button></div><div className="text-[10px] text-slate-500 text-center mt-3 flex items-center justify-center gap-1"><CalendarDays className="w-3.5 h-3.5"/> تاريخ العملية يختلف عن وقت حفظها • لا تعديل مالي دون تأكيد</div></div>
  </section>
 </div></AppLayout>
}
function MiniCard({title,value,icon:Icon}:{title:string;value:string;icon:any}){return <div className="rounded-2xl p-3 border border-amber-500/10 bg-[#0e2033]"><div className="flex items-center justify-between gap-2"><div className="min-w-0"><p className="text-[10px] text-slate-400">{title}</p><p className="font-black text-amber-200 mt-2 text-sm break-words">{value}</p></div><Icon className="w-5 h-5 text-amber-400 shrink-0"/></div></div>}
function SmallStatus({icon:Icon,label,value,warning=false}:{icon:any;label:string;value:number;warning?:boolean}){return <div className={`rounded-xl p-3 border ${warning?'bg-amber-500/10 border-amber-500/20':'bg-[#0b1828] border-white/10'}`}><Icon className={`w-4 h-4 ${warning?'text-amber-400':'text-amber-300'}`}/><div className="text-white text-lg font-black mt-1">{value}</div><div className="text-[9px] text-slate-400">{label}</div></div>}
