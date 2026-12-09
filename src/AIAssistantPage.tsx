import { readActiveDrivers } from '@/lib/driverStore';
import { USE_EQUIPMENT_DOCUMENT_IDB, createEquipmentDocumentStore } from '@/lib/equipmentDocumentStore';
import {
  Bot, Send, Sparkles, TrendingUp, Wallet, Receipt, BarChart3, Mic, MicOff,
  Volume2, VolumeX, Users, Wrench, FileText, AlertTriangle, ExternalLink,
  RefreshCw, CalendarDays, ShieldCheck, Check, X, Truck, Download, Share2, Loader2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SpeechRecognition } from '@capgo/capacitor-speech-recognition';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import { AppLayout } from '@/components/layout/AppLayout';
import { formatSAR } from '@/lib/format';
import { fetchDashboardTotals, fetchAllTransactions, fetchJobs, fetchExpenses, type DashboardTotals, type Job, type Expense } from '@/lib/transactions';
import { fetchEquipment, type Equipment } from '@/lib/equipment';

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
type TripDraft={equipmentId:string;equipmentName:string;date:string;amount:number;description:string;customerName:string;requestId:string};
type MessageAction = {label:string;route:string} | {label:string;kind:'editAdvanceForm';draft:{id:number;driverId:string;driverName:string;oldAmount:number;oldDate:string}} | {label:string;kind:'editAdvance';draft:{id:number;driverId:string;driverName:string;oldAmount:number;newAmount:number;oldDate:string;newDate:string}} | {label:string;kind:'invoice';draft:WorkInvoiceDraft} | {label:string;kind:'advance';draft:AdvanceDraft} | {label:string;kind:'trip';draft:TripDraft};
type Message = {id:number;type:'user'|'ai';text:string;action?:MessageAction;report?:Report;advanceChoices?:{id:number;driverId:string;driverName:string;oldAmount:number;oldDate:string}[]};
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
 if(/(?:هذا الشهر|الشهر الحالي)/.test(t)){const n=new Date();return {from:`${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-01`,to:dateISO(n)}}
 if(/(?:الشهر الماضي|الشهر السابق)/.test(t)){const n=new Date();return {from:dateISO(new Date(n.getFullYear(),n.getMonth()-1,1)),to:dateISO(new Date(n.getFullYear(),n.getMonth(),0))}}
 const m=t.match(new RegExp(`(?:من\\s+(?:تاريخ\\s+)?|بين\\s+)(${DATE_WORD})\\s+(?:الى|إلى|حتى|لغاية|و)\\s*(?:تاريخ\\s+)?(${DATE_WORD})`,'i'));
 if(m){const from=parseDateToken(m[1],year),to=parseDateToken(m[2],year);return from&&to&&from<=to?{from,to}:null}
 const month=t.match(/(?:شهر|خلال)\s+(يناير|فبراير|مارس|ابريل|أبريل|مايو|يونيو|يوليو|اغسطس|أغسطس|سبتمبر|اكتوبر|أكتوبر|نوفمبر|ديسمبر|\d{1,2})(?:\s+(\d{4}))?/i);
 if(month){const n=monthNumber(month[1]),y=Number(month[2])||year;if(n>=1&&n<=12){const from=`${y}-${String(n).padStart(2,'0')}-01`;const to=dateISO(new Date(y,n,0));return {from,to}}}
 if(/\bاليوم\b/.test(t))return {from:dateISO(),to:dateISO()};
 if(/\bامس\b|\bأمس\b/.test(t)){const d=new Date();d.setDate(d.getDate()-1);return {from:dateISO(d),to:dateISO(d)}}
 return null;
}
function parseOperationDate(raw:string){const t=ascii(raw),year=new Date().getFullYear();if(/\bامس\b|\bأمس\b/.test(t)){const d=new Date();d.setDate(d.getDate()-1);return dateISO(d)}const m=t.match(new RegExp(`(?:بتاريخ|تاريخ|يوم)\\s+(${DATE_WORD})`,'i'));return m?parseDateToken(m[1],year):dateISO()}
function parseAmount(raw:string){
 const t=ascii(raw).replace(/,/g,'');
 // Ignore numbers that belong to dates unless they are explicitly a monetary amount.
 const patterns=[/(?:سلفه|سلفة|سحب)\s*(?:بمبلغ|بـ|ب|قدرها|مبلغ)?\s*(\d+(?:\.\d+)?)(?=\s|$)/i,/(?:بمبلغ|مبلغ|بقيمة|بـ|ب)\s*(\d+(?:\.\d+)?)(?=\s|$)/i,/(\d+(?:\.\d+)?)\s*(?:ريال|ريالات|ر\.س)/i];
 for(const p of patterns){const m=t.match(p);if(m)return Number(m[1])}
 // Common spoken amounts; restricted to expressions explicitly followed by currency.
 const words:Record<string,number>={'عشره':10,'عشرة':10,'عشرين':20,'ثلاثين':30,'اربعين':40,'أربعين':40,'خمسين':50,'ستين':60,'سبعين':70,'ثمانين':80,'تسعين':90,'ميه':100,'مئه':100,'مئة':100,'مئتين':200,'ثلاثميه':300,'خمسمية':500,'الف':1000,'ألف':1000};
 const normalized=norm(t);
 const w=normalized.match(/([\u0621-\u064a]+)\s*(?:ريال|ريالات)/);
 if(w&&words[w[1]]!==undefined)return words[w[1]];
 // Spoken Arabic amounts commonly used for invoices, e.g. خمسة آلاف ريال.
 const thousands:Record<string,number>={'الف':1,'الفين':2,'الفي':2,'ثلاثه':3,'ثلاث':3,'اربعه':4,'اربع':4,'خمسه':5,'خمس':5,'سته':6,'ست':6,'سبعه':7,'سبع':7,'ثمانيه':8,'ثمان':8,'تسعه':9,'تسع':9,'عشره':10,'عشر':10};
 const m=normalized.match(/(الفين|الف|[\u0621-\u064a]+)\s+(?:الاف|آلاف|الف|ألف)(?:\s+ريال)?/);
 if(m){const k=m[1];if(thousands[k]!==undefined)return thousands[k]*1000;}
 const single=normalized.match(/(?:الى|إلى|بمبلغ|المبلغ|السعر|قيمه|قيمة|سلفه|سلفة|سحب)\s+([\u0621-\u064a]+)/);
 if(single&&words[single[1]]!==undefined)return words[single[1]];
 const numericAfter=ascii(normalized).match(/(?:إلى|الى|يصير|يكون|خله|خلي|عدل|غير)\s*(\d+(?:\.\d+)?)/);
 return numericAfter?Number(numericAfter[1]):null;
}
function nearNumber(t:string,words:string[]){for(const w of words){const m=ascii(t).match(new RegExp(`${w}\\s*(?:هو|هي|بـ|ب|:)?\\s*([0-9.,]+)`,'i'));if(m)return m[1].replace(/,/g,'')}return ''}
function parseInvoice(raw:string):WorkInvoiceDraft|null{
 const n=norm(raw);if(!n.includes('فاتوره')||!/(اعمل|جهز|سوي|انشئ|طلع|ابغي|ابي|اريد|سو|فاتوره)/.test(n))return null;
 const d:WorkInvoiceDraft={date:parseOperationDate(raw),qty:nearNumber(n,['الكميه','كميه'])||'1',unitPrice:nearNumber(n,['السعر','سعر الوحده','المبلغ'])||(parseAmount(raw)!==null&&/(?:السعر|مبلغ|بقيمة)/.test(n)?String(parseAmount(raw)):''),invoiceNo:nearNumber(n,['رقم الفاتوره','فاتوره رقم'])};
 const c=n.match(/(?:للعميل|العميل|للسيد|السيد|للشركه|الشركه)\s+(.+?)(?=\s+(?:العمل|البيان|الكميه|السعر|المبلغ|رقم الفاتوره|بتاريخ|تاريخ|$))/);if(c?.[1])d.customer=c[1].trim();
 const w=n.match(/(?:العمل|البيان)\s+(.+?)(?=\s+(?:الكميه|السعر|المبلغ|رقم الفاتوره|بتاريخ|تاريخ|$))/);if(w?.[1])d.description=w[1].trim();return d;
}
function mergeInvoice(d:WorkInvoiceDraft){let current:any={};try{current=JSON.parse(localStorage.getItem(WORK_INVOICE_KEY)||'{}')||{}}catch{}const rows=Array.isArray(current.rows)?[...current.rows]:[];while(rows.length<4)rows.push({description:'',qty:'',unitPrice:''});rows[0]={...rows[0],description:d.description||'',qty:d.qty||'1',unitPrice:d.unitPrice||''};localStorage.setItem(WORK_INVOICE_KEY,JSON.stringify({...current,...d,rows}))}
type TripRow = {day:number;workType:string;tripType:string;tripPrice:number;expenseType:string;expenseAmount:number;notes:string};
function monthlyKey(equipmentId:string,date:string){return `monthly-ledger-v3-${equipmentId}-${Number(date.slice(0,4))}-${Number(date.slice(5,7))}`}
function tripsFor(equipmentId:string,year:number,month:number):TripRow[]{return readArray<TripRow>(`monthly-ledger-v3-${equipmentId}-${year}-${month}`)}
function relevantTripRows(eq:Equipment[],range:Range|null,chosen?:Equipment){
 const now=new Date();const start=range?new Date(`${range.from}T12:00:00`):new Date(now.getFullYear()-1,now.getMonth(),1);
 const end=range?new Date(`${range.to}T12:00:00`):now;
 const result:{date:string;equipment:string;trip:TripRow}[]=[];
 for(const e of (chosen?[chosen]:eq))for(let y=start.getFullYear();y<=end.getFullYear();y++)for(let m=1;m<=12;m++){
  const ym=`${y}-${String(m).padStart(2,'0')}`;
  if(ym<(range?range.from.slice(0,7):dateISO(start).slice(0,7))||ym>(range?range.to.slice(0,7):dateISO(end).slice(0,7)))continue;
  for(const trip of tripsFor(e.id,y,m)){
   const date=`${ym}-${String(trip.day).padStart(2,'0')}`;
   if(date>=dateISO(start)&&date<=dateISO(end)&&(trip.workType||trip.tripType||trip.tripPrice||trip.expenseAmount))result.push({date,equipment:e.name,trip});
  }
 }
 return result.sort((a,b)=>a.date.localeCompare(b.date));
}
function tripDescription(raw:string){const match=norm(raw).match(/(?:العمل|المشوار|الموقع|لتركيب|رفع)\s+([^،,]+?)(?=\s+(?:بمبلغ|بقيمة|بسعر|السعر|بـ|بتاريخ|يوم|للعميل|العميل)|$)/);return match?.[1]?.trim()||'مشوار كرين';}
function namedCustomer(raw:string){const match=norm(raw).match(/(?:للعميل|العميل|لشركه|لشركة|للمؤسسه)\s+([^،,]+?)(?=\s+(?:بمبلغ|بقيمة|بسعر|السعر|بـ|بتاريخ|يوم|العمل|مشوار|كرين)|$)/);return match?.[1]?.trim()||''}
function tripAmount(raw:string){const t=ascii(raw).replace(/,/g,'');for(const re of [/(?:بمبلغ|بقيمة|بسعر|السعر|مبلغ|بـ)\s*(\d+(?:\.\d+)?)/,/(\d+(?:\.\d+)?)\s*(?:ريال|ر\.س)/]){const m=t.match(re);if(m)return Number(m[1])}return null}
function reportResponse(title:string,subtitle:string,lines:string[],summary:string[],total?:number){const report:Report={title,subtitle,lines:lines.length?lines:['لا توجد عمليات مطابقة في الفترة المحددة.'],total};return {text:[`📊 ${title}`,`📅 ${subtitle}`,...summary,...report.lines.slice(0,15).map(x=>'• '+x),...(lines.length>15?[`و${lines.length-15} سجل إضافي في PDF`]:[])].join('\n'),report}}
function recordMatchesDriver(r:ExpenseRecord,d:Driver){return String(r.driverId||'')===String(d.id)||(!r.driverId&&norm(r.driverName)===norm(d.name))}
function isAdvance(r:ExpenseRecord){return r.affectsDriverBalance===true||r.category==='سلفة / سحب'}
function autoWithdrawals(d:Driver,records:ExpenseRecord[]){return records.filter(r=>recordMatchesDriver(r,d)&&isAdvance(r)).reduce((sum,r)=>sum+(Number(r.amount)||0),0)}
// PDF pages are rendered as HTML first so Arabic letters remain connected.
// The report is split into pages before rendering: no clipped footer or stretched image.
async function reportPdf(report:Report): Promise<{base64:string;filename:string}> {
 const filename=`BAKR-AI-${dateISO()}-${Date.now()}.pdf`;
 const pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true});
 const groups:string[][]=[];
 const lines=report.lines.length?report.lines:['لا توجد عمليات مسجلة.'];
 for(let i=0;i<lines.length;i+=10)groups.push(lines.slice(i,i+10));
 if(!groups.length)groups.push([]);
 const fontReady=(document as Document & {fonts?:FontFaceSet}).fonts?.ready;
 if(fontReady)await fontReady;
 for(let page=0;page<groups.length;page++){
  const host=document.createElement('div');
  host.setAttribute('dir','rtl');
  host.style.cssText='position:fixed;top:0;left:-10000px;width:760px;min-height:990px;box-sizing:border-box;padding:42px;background:#fbfaf7;color:#192a3b;font-family:Arial,Tahoma,sans-serif;line-height:1.9;overflow:visible;';
  const header=document.createElement('div');
  header.style.cssText='background:#10233a;color:white;padding:24px 28px;border-radius:16px;border-bottom:6px solid #c69d50;';
  const logo=document.createElement('div');logo.textContent='BAKR PRO  |  إدارة حسابات الكرينات';logo.style.cssText='font-size:22px;font-weight:900;color:#e7c17a;direction:ltr;text-align:left';
  const title=document.createElement('div');title.textContent=report.title;title.style.cssText='font-size:27px;font-weight:900;margin-top:20px;overflow-wrap:anywhere;';
  const subtitle=document.createElement('div');subtitle.textContent=report.subtitle;subtitle.style.cssText='font-size:17px;color:#cdd8e7;';
  header.append(logo,title,subtitle);host.appendChild(header);
  const body=document.createElement('div');body.style.cssText='padding:22px 8px;font-size:19px;overflow-wrap:anywhere;';
  for(const entry of groups[page]){
   const row=document.createElement('div');row.textContent=entry;
   row.style.cssText='padding:9px 12px;border-bottom:1px solid #e2dfd8;white-space:pre-wrap;';
   body.appendChild(row);
  }
  host.appendChild(body);
  if(page===groups.length-1&&report.total!==undefined){
   const total=document.createElement('div');total.textContent=`الإجمالي: ${sar(report.total)}`;
   total.style.cssText='margin-top:20px;background:#f2ead7;border:1px solid #d8bd7f;border-radius:12px;padding:18px;font-size:25px;font-weight:900;';
   host.appendChild(total);
  }
  const footer=document.createElement('div');
  footer.textContent=`BAKR AI PRO • تم إعداد التقرير ${new Date().toLocaleString('ar-SA')} • صفحة ${page+1} من ${groups.length}`;
  footer.style.cssText='margin-top:35px;padding-top:16px;border-top:1px solid #dbc99d;text-align:center;color:#697689;font-size:13px;';
  host.appendChild(footer);
  document.body.appendChild(host);
  try{
   const canvas=await html2canvas(host,{backgroundColor:'#fbfaf7',scale:1.5,useCORS:true,logging:false,scrollX:0,scrollY:0});
   if(page>0)pdf.addPage();
   const pageWidth=210,pageHeight=297,margin=9,usableWidth=pageWidth-2*margin,usableHeight=pageHeight-2*margin;
   const ratio=Math.min(usableWidth/canvas.width,usableHeight/canvas.height);
   const width=canvas.width*ratio,height=canvas.height*ratio;
   pdf.addImage(canvas.toDataURL('image/jpeg',0.91),'JPEG',(pageWidth-width)/2,margin,width,height,undefined,'FAST');
  }finally{host.remove()}
 }
 return {base64:pdf.output('datauristring').split(',')[1],filename};
}


// Invoice conversation: always preserve the draft across turns rather than reparsing
// a concatenated natural-language request (which lost fields and dates).
function invoiceFieldValue(input:string,field:'customer'|'description'|'unitPrice'|'date'){
 const n=norm(input);
 if(field==='unitPrice'){
  const amount=parseAmount(input);
  if(amount!==null&&amount>0)return String(amount);
  const only=ascii(input).replace(/[,،\s]/g,'');
  if(/^\d+(\.\d+)?$/.test(only)&&Number(only)>0)return only;
  return '';
 }
 if(field==='date')return parseOperationDate(input);
 return n.replace(/^(?:العميل|اسم العميل|اسم|العمل|نوع العمل|نوع الشغل|الشغل|البيان)\s*[:：]?\s*/,'').trim();
}
function enrichInvoiceDraft(base:WorkInvoiceDraft,raw:string):WorkInvoiceDraft {
 const n=norm(raw);
 const next={...base};
 const customer= n.match(/(?:اسم العميل|العميل|للعميل|اسم الزبون)\s+(.+?)(?=\s+(?:و?نوع الشغل|و?نوع العمل|الشغل|العمل|المبلغ|بمبلغ|السعر|بتاريخ|تاريخ|يوم|$)|[،,]|$)/);
 if(customer?.[1])next.customer=customer[1].trim();
 const job=n.match(/(?:نوع الشغل|نوع العمل|وصف العمل|الشغل|العمل|البيان)\s+(.+?)(?=\s+(?:و?المبلغ|بمبلغ|السعر|بتاريخ|تاريخ|يوم|العميل|$)|[،,]|$)/);
 if(job?.[1])next.description=job[1].trim();
 const amount=parseAmount(raw);
 if(amount!==null&&amount>0 && (/(?:المبلغ|بمبلغ|السعر|القيمه|القيمة|ريال|الف|ألف)/.test(n)))next.unitPrice=String(amount);
 if(/(?:بتاريخ|تاريخ|\bامس\b|\bأمس\b|\bاليوم\b)/.test(n))next.date=parseOperationDate(raw);
 return next;
}
function invoiceNextField(d:WorkInvoiceDraft):'customer'|'description'|'unitPrice'|null {
 if(!d.customer?.trim())return 'customer';
 if(!d.description?.trim())return 'description';
 if(!d.unitPrice||!(Number(d.unitPrice)>0))return 'unitPrice';
 return null;
}
function invoiceReply(d:WorkInvoiceDraft):{text:string;action?:MessageAction}{
 const field=invoiceNextField(d);
 if(field==='customer')return{text:'🧾 حاضر. ما اسم العميل؟'};
 if(field==='description')return{text:`🧾 العميل: ${d.customer}\nما نوع الشغل؟ مثل تركيب هنجر أو أبراج.`};
 if(field==='unitPrice')return{text:`🧾 العميل: ${d.customer}\nالعمل: ${d.description}\nكم المبلغ بالريال؟`};
 return{text:`🧾 مسودة الفاتورة جاهزة للمراجعة\nالعميل: ${d.customer}\nالعمل: ${d.description}\nالإجمالي: ${sar(Number(d.unitPrice))}\nالتاريخ: ${displayDate(d.date||dateISO())}\n\nتقدر تقول «غيّر المبلغ إلى 4500» أو «غيّر اسم العميل إلى أحمد» قبل التأكيد.`,action:{label:'تأكيد وفتح فاتورة العمل',kind:'invoice',draft:d}};
}
// For corrections, read the NEW amount after «إلى / إلى مبلغ / خله» first.
// Never confuse the old amount in «من 50 إلى 70» with the corrected amount.
function correctionAmount(raw:string):number|null{
 const t=ascii(raw).replace(/,/g,'');
 const after=t.match(/(?:الى|إلى|تصير|يصير|خله|خليها|خلي|بدلها|بدلا من|الجديد|الصحيح)\s*(?:مبلغ|بمبلغ|قدرها|هو|هي|بـ|ب)?\s*([^،,.\n]+)/i);
 if(after){
  const v=after[1].trim();
  const a=parseAmount(`سلفة ${v}`);
  if(a!==null&&Number.isFinite(a)&&a>0)return a;
  const n=v.match(/^(\d+(?:\.\d+)?)/);
  if(n)return Number(n[1]);
 }
 return parseAmount(raw);
}
function findEditableAdvance(records:ExpenseRecord[],driver:Driver){
 return records.filter(r=>recordMatchesDriver(r,driver)&&isAdvance(r))
 .sort((a,b)=>String(b.createdAt||b.date).localeCompare(String(a.createdAt||a.date)) || Number(b.id)-Number(a.id));
}

export function AIAssistantPage(){
 const navigate=useNavigate();
 const [input,setInput]=useState(''),[listening,setListening]=useState(false),[voiceEnabled,setVoiceEnabled]=useState(false),[busy,setBusy]=useState(false);
 const [speechNotice,setSpeechNotice]=useState('');
 const [voiceMode,setVoiceMode]=useState<'quick'|'long'>('quick');
 const inputRef=useRef('');
 const voiceBaseRef=useRef('');
 const voiceActiveRef=useRef(false);
 const voiceSessionRef=useRef(0);
 const voiceListenerRef=useRef<{remove:()=>Promise<void>}|null>(null);
 const [speechPartial,setSpeechPartial]=useState('');
 const [voiceStarting,setVoiceStarting]=useState(false);
 const [totals,setTotals]=useState<DashboardTotals>({totalIncome:0,totalExpenses:0,netProfit:0,receivables:0});
 const [transactionCount,setTransactionCount]=useState(0);
 const [drivers,setDrivers]=useState<Driver[]>([]),[expenses,setExpenses]=useState<ExpenseRecord[]>([]),[equipmentDocs,setEquipmentDocs]=useState<EquipmentFile[]>([]);
 const [jobs,setJobs]=useState<Job[]>([]),[workExpenses,setWorkExpenses]=useState<Expense[]>([]),[fleet,setFleet]=useState<Equipment[]>([]),[readError,setReadError]=useState(''),[cloudReady,setCloudReady]=useState(false);
 const [pdfBusy,setPdfBusy]=useState(false);
 const [pendingCommand,setPendingCommand]=useState<{original:string;kind:'invoice'|'advance';field:'customer'|'description'|'unitPrice'|'driver'|'amount'}|null>(null);
 const [invoiceDraft,setInvoiceDraft]=useState<WorkInvoiceDraft|null>(null);
 const chatScrollRef=useRef<HTMLDivElement|null>(null);
 const chatSectionRef=useRef<HTMLElement|null>(null);
 const scrollChatToEnd=()=>{
  const el=chatScrollRef.current;
  if(el)el.scrollTo({top:el.scrollHeight,behavior:'smooth'});
 };
 useEffect(()=>{scrollChatToEnd()},[messages]);

 const [messages,setMessages]=useState<Message[]>(()=>{try{const v=JSON.parse(localStorage.getItem(AI_CHAT_KEY)||'[]');if(Array.isArray(v)&&v.length)return v}catch{}return [{id:1,type:'ai',text:'أهلاً بك في BAKR AI PRO 🏗️\nاطلب كشف سلف سائق من تاريخ إلى تاريخ، أو سجّل سلفة بتاريخ تختاره، أو جهز فاتورة عمل.\nأي تسجيل مالي لا يحدث إلا بموافقتك.'}];});
 useEffect(()=>{void loadData()},[]);
 useEffect(()=>{inputRef.current=input},[input]);
 useEffect(()=>()=>{
  voiceActiveRef.current=false;
  const h=voiceListenerRef.current;
  voiceListenerRef.current=null;
  if(h)void h.remove().catch(()=>{});
  void SpeechRecognition.stop().catch(()=>{});
 },[]);
 useEffect(()=>{try{localStorage.setItem(AI_CHAT_KEY,JSON.stringify(messages.slice(-65)))}catch{}},[messages]);
 async function loadData(){
  const results=await Promise.allSettled([fetchDashboardTotals(),fetchAllTransactions(),fetchJobs(),fetchExpenses(),fetchEquipment()]);
  if(results[0].status==='fulfilled')setTotals(results[0].value);
  if(results[1].status==='fulfilled')setTransactionCount(results[1].value.length);
  if(results[2].status==='fulfilled')setJobs(results[2].value);
  if(results[3].status==='fulfilled')setWorkExpenses(results[3].value);
  if(results[4].status==='fulfilled')setFleet(results[4].value);
  setCloudReady(results[2].status==='fulfilled'&&results[3].status==='fulfilled');
  setReadError(results.some(r=>r.status==='rejected')?'تعذّر جلب بعض سجلات الأعمال من قاعدة البيانات. تأكد من الاتصال عند طلب التقارير السحابية.':'');
  try{setDrivers(await readActiveDrivers<Driver>());}catch(e){setDrivers([]);setReadError('تعذر قراءة بيانات السائقين: '+String(e));}setExpenses(readArray<ExpenseRecord>(EXPENSE_KEY));if(USE_EQUIPMENT_DOCUMENT_IDB){
    try{setEquipmentDocs((await createEquipmentDocumentStore().load()).rows as unknown as EquipmentFile[]);}
    catch(e){console.error('تعذر قراءة مستندات المعدات',e);}
  }else{setEquipmentDocs(readArray<EquipmentFile>(DOCUMENTS_KEY));}
 }
 const alerts=useMemo(()=>{const out:{equipment:string;title:string;days:number}[]=[];equipmentDocs.forEach(e=>{const items:[string,string|undefined][]=[['رخصة الكرين',e.registration?.expiryDate],['TUV الكرين',e.craneTuv?.expiryDate],['التأمين',e.insurance?.expiryDate],['إقامة السائق',e.driver?.iqamaExpiry],['رخصة السائق',e.driver?.licenseExpiry],['TUV السائق',e.driver?.tuvExpiryDate]];items.forEach(([title,date])=>{const days=daysUntil(date||'');if(days!==null&&days<=30)out.push({equipment:e.name||e.brand||'معدة',title,days})})});return out.sort((a,b)=>a.days-b.days)},[equipmentDocs]);
 function driverFor(q:string){
  const candidates=drivers.filter(d=>loose(q,d.name)).sort((a,b)=>b.name.length-a.name.length);
  if(candidates.length)return candidates[0];
  // Voice transcription can omit a family name: accept a unique first name only.
  const tokens=norm(q).split(/\s+/);
  const partial=drivers.filter(d=>norm(d.name).split(/\s+/).some(part=>part.length>=3&&tokens.includes(part)));
  return partial.length===1?partial[0]:undefined;
 }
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
 function getAnswer(question:string):{text:string;action?:MessageAction;report?:Report;followUp?:'customer'|'description'|'unitPrice'|'driver'|'amount';kind?:'invoice'|'advance'}{
  const t=norm(question),d=driverFor(question),e=equipmentFor(question),range=parseRange(question),invoice=parseInvoice(question);
  const equipmentCandidates=fleet.filter(x=>loose(question,x.name)||(x.plateNumber&&loose(question,x.plateNumber))||(x.capacity&&/\d/.test(ascii(x.capacity))&&new RegExp(`(?:كرين|رافعة|بوم|طن)\\s*${ascii(x.capacity).replace(/[^0-9]/g,'')}(?:\\s*طن)?`).test(ascii(question)))).sort((a,b)=>b.name.length-a.name.length);
  const eq=equipmentCandidates[0];
  const targetCustomer=namedCustomer(question);
  if(invoice){
   if(!invoice.customer)return{text:'🧾 تمام. ما اسم العميل الذي تريد إصدار الفاتورة له؟',followUp:'customer',kind:'invoice'};
   if(!invoice.description)return{text:`🧾 العميل: ${invoice.customer}\nما وصف العمل الذي تريد كتابته في الفاتورة؟`,followUp:'description',kind:'invoice'};
   if(!invoice.unitPrice)return{text:`🧾 العميل: ${invoice.customer}\nالعمل: ${invoice.description}\nكم سعر العمل بالريال؟`,followUp:'unitPrice',kind:'invoice'};
   return{text:`🧾 مسودة فاتورة عمل\nالعميل: ${invoice.customer}\nالعمل: ${invoice.description}\nالكمية: ${invoice.qty}\nالسعر: ${invoice.unitPrice} ريال\nالتاريخ: ${displayDate(invoice.date||dateISO())}\nاضغط الزر للتعبئة والفتح، ولن تصدر الفاتورة تلقائياً.`,action:{label:'تأكيد وفتح فاتورة العمل',kind:'invoice',draft:invoice}}}
  // "سلفة للسواق مراد خمسين ريال" is a write request even without the verb "سجل".
  const mentionsAdvance=/(سلفه|سلفة|سحب)/.test(t);
  const isInquiry=/(كم|كشف|حساب|تقرير|ملخص|عرض|اعرض|باقي|متبقي|اجمالي|مجموع|كم سلف)/.test(t);
  const advance=mentionsAdvance&&!isInquiry;
  if(advance){
   if(!d)return{text:`ما قدرت أحدد السائق من كلامك. السائقون المسجلون: ${drivers.map(x=>x.name).slice(0,12).join('، ')||'لا يوجد'}.\nقل اسم السائق كما هو محفوظ في التطبيق.`,followUp:'driver',kind:'advance'};
   const amount=parseAmount(question),date=parseOperationDate(question);
   if(!amount||!Number.isFinite(amount)||amount<=0||amount>1000000)return{text:`تمام، السائق ${d.name}. كم مبلغ السلفة بالريال؟`,followUp:'amount',kind:'advance'};if(!date||!validDate(date))return{text:'التاريخ غير واضح. استخدم مثلاً «بتاريخ 15/11/2026».'};return{text:`📝 عملية جاهزة للمراجعة\nالنوع: سلفة / سحب\nالسائق: ${d.name}\nالكرين: ${d.equipment||'غير محدد'}\nالمبلغ: ${sar(amount)}\nتاريخ العملية: ${displayDate(date)}\nوقت الإدخال الفعلي: عند التأكيد\n\nلن تُسجل إلا بعد ضغط تأكيد.`,action:{label:'تأكيد تسجيل سلفة السائق',kind:'advance',draft:{driverId:d.id,driverName:d.name,equipmentName:d.equipment||'',amount,date,note:'أُدخلت بواسطة BAKR AI PRO بعد تأكيد المستخدم',requestId:`AI-${Date.now()}-${Math.random().toString(36).slice(2,9)}`}}}}
  if(d&&/(كشف|ملخص|تقرير|سلف|سحوبات|سحب)/.test(t)&&range){const r=driverStatement(d,range);return r}
  if(d&&/(كشف|ملخص|تقرير)/.test(t)){const result=driverBalance(d);return {text:result,report:{title:`كشف حساب السائق — ${d.name}`,subtitle:`الرصيد الحالي حتى ${displayDate(dateISO())} (جميع التواريخ)`,lines:result.split('\n')}};}
  if(d&&/(حساب|راتب|متبقي|السائق|السواق)/.test(t)){const result=driverBalance(d);return{text:result,report:{title:`كشف حساب السائق — ${d.name}`,subtitle:`الرصيد الحالي حتى ${displayDate(dateISO())} (جميع التواريخ)`,lines:result.split('\n')}};}
  // A trip is only saved in the existing daily/monthly ledger after explicit confirmation.
  if(/(مشوار|مشاوير|يوميه|يومية)/.test(t)&&/(سجل|ضيف|اضف|جهز|اعمل|قيد|اكتب)/.test(t)){
   if(!eq)return{text:'للتسجيل اختر اسم كرين موجود في قسم المعدات واذكره في الأمر، مثال: «سجّل مشوار كرين ساني للعميل أحمد بمبلغ 1200 اليوم».',action:{label:'فتح الكرينات',route:'/equipment'}};
   if(equipmentCandidates.length>1&&!loose(question,eq.name))return{text:'يوجد أكثر من كرين مطابق. اذكر اسم الكرين أو رقم لوحته بشكل أوضح.'};
   const amount=tripAmount(question),date=parseOperationDate(question);
   if(!amount||amount<=0)return{text:'ما ظهر مبلغ المشوار. قل مثلاً: «سجّل مشوار كرين ساني بمبلغ 1200 ريال اليوم».'};
   if(!date||!validDate(date))return{text:'التاريخ غير صحيح؛ قل مثلاً «بتاريخ 15/11/2026».'};
   const draft:TripDraft={equipmentId:eq.id,equipmentName:eq.name,date,amount,description:tripDescription(question),customerName:targetCustomer,requestId:`AI-TRIP-${Date.now()}`};
   return{text:`📝 مشوار جاهز للتأكيد\nالكرين: ${eq.name}\nالتاريخ: ${displayDate(date)}\nالمبلغ: ${sar(amount)}\nالعمل: ${draft.description}\nالعميل: ${targetCustomer||'لم يُذكر'}\n\nسيُحفظ في يوميات المشاوير والحساب الشهري للكرين بعد موافقتك. لا يُنشئ فاتورة أو مستحقات عميل تلقائياً.`,action:{label:'تأكيد حفظ المشوار',kind:'trip',draft}};
  }
  // Detailed operational reports from the project's actual saved datasets.
  if(/(كشف|ملخص|تقرير|حساب|مشاوير|يوميات|المشاوير|الاعمال|الأعمال)/.test(t)){
   const period=range?`من ${displayDate(range.from)} إلى ${displayDate(range.to)}`:'جميع التواريخ المسجلة';
   if(d&&/(كشف|ملخص|تقرير)/.test(t)){const r=driverStatement(d,range);return r;}
   if(/(مشاوير|مشوار|يوميات|يومية)/.test(t)){
    const trips=relevantTripRows(fleet,range,eq);
    const total=trips.reduce((v,r)=>v+(Number(r.trip.tripPrice)||0),0);
    const spent=trips.reduce((v,r)=>v+(Number(r.trip.expenseAmount)||0),0);
    const lines=trips.map(r=>`${displayDate(r.date)} | ${r.equipment} | ${r.trip.tripType||r.trip.workType||'مشوار'} | الإيراد ${sar(r.trip.tripPrice)} | المصروف ${sar(r.trip.expenseAmount)}${r.trip.notes?' | '+r.trip.notes:''}`);
    return reportResponse(`كشف المشاوير${eq?' — '+eq.name:''}`,range?period:'آخر 12 شهراً حتى اليوم',[...lines],[`عدد الأيام المسجلة: ${trips.length}`,`إجمالي المشاوير: ${sar(total)}`,`المصاريف في سجل اليوميات: ${sar(spent)}`,`صافي اليوميات: ${sar(total-spent)}`],total);
   }
   if(targetCustomer||(/(عميل|للعميل)/.test(t)&&!d)){
    if(!cloudReady)return{text:'لا أقدر أطلع كشف العميل الآن لأن سجلات الأعمال السحابية غير متاحة. اتصل بالإنترنت وحدّث البيانات، ثم أعد الطلب.'};
    if(!targetCustomer)return{text:'اذكر اسم العميل، مثال: «كشف حساب العميل أحمد من 01/11/2026 إلى 30/11/2026».'};
    const filtered=jobs.filter(j=>loose(j.customerName,targetCustomer)&&(!range||(j.date>=range.from&&j.date<=range.to))).sort((a,b)=>a.date.localeCompare(b.date));
    const total=filtered.reduce((n,j)=>n+(Number(j.workAmount)||0),0),paid=filtered.reduce((n,j)=>n+(Number(j.paidAmount)||0),0);
    const lines=filtered.map(j=>`${displayDate(j.date)} | ${j.equipmentName||'-'} | ${j.jobType||j.description||'عمل'} | عمل ${sar(j.workAmount)} | مدفوع مرتبط بالعمل ${sar(j.paidAmount)} | متبقي ${sar(j.remainingAmount)}`);
    return reportResponse(`كشف أعمال العميل — ${targetCustomer}`,period,lines,[`عدد الأعمال: ${filtered.length}`,`قيمة الأعمال: ${sar(total)}`,`المدفوع المسجل في الأعمال: ${sar(paid)}`,`المتبقي المسجل في الأعمال: ${sar(filtered.reduce((n,j)=>n+(Number(j.remainingAmount)||0),0))}`],total);
   }
   if(eq){
    if(!cloudReady)return{text:'سجلات أعمال ومصاريف الكرين السحابية غير متاحة حالياً؛ لا يمكن حساب كشف دقيق حتى تتصل وتحدّث البيانات.'};
    const filtered=jobs.filter(j=>(j.equipmentId===eq.id||loose(j.equipmentName,eq.name))&&(!range||(j.date>=range.from&&j.date<=range.to)));
    const exp=workExpenses.filter(x=>(x.equipmentId===eq.id||loose(x.equipmentName,eq.name))&&(!range||(x.date>=range.from&&x.date<=range.to)));
    const revenue=filtered.reduce((n,j)=>n+(Number(j.workAmount)||0),0),spent=exp.reduce((n,x)=>n+(Number(x.amount)||0),0);
    const lines=[...filtered.map(j=>`${displayDate(j.date)} | عمل | ${j.customerName} | ${sar(j.workAmount)}`),...exp.map(x=>`${displayDate(x.date)} | ${x.expenseType} | مصروف ${sar(x.amount)}`)].sort();
    return reportResponse(`كشف حساب الكرين — ${eq.name}`,period,lines,[`عدد الأعمال: ${filtered.length}`,`قيمة الأعمال: ${sar(revenue)}`,`المصروفات: ${sar(spent)}`,`صافي التشغيل: ${sar(revenue-spent)}`],revenue-spent);
   }
   if(range){
    if(!cloudReady)return{text:'لا أستطيع حساب التقرير المالي للفترة الآن؛ بيانات الأعمال السحابية غير متاحة. أعد المحاولة بعد الاتصال وتحديث البيانات.'};
    const filtered=jobs.filter(j=>j.date>=range.from&&j.date<=range.to),exp=workExpenses.filter(x=>x.date>=range.from&&x.date<=range.to);
    const revenue=filtered.reduce((n,j)=>n+(Number(j.workAmount)||0),0),spent=exp.reduce((n,x)=>n+(Number(x.amount)||0),0);
    const lines=[...filtered.map(j=>`${displayDate(j.date)} | عمل ${j.customerName} | ${j.equipmentName} | ${sar(j.workAmount)}`),...exp.map(x=>`${displayDate(x.date)} | مصروف ${x.expenseType} | ${x.equipmentName} | ${sar(x.amount)}`)].sort();
    return reportResponse('تقرير الأعمال والمصروفات',period,lines,[`الأعمال: ${sar(revenue)}`,`المصروفات: ${sar(spent)}`,`صافي التشغيل: ${sar(revenue-spent)}`],revenue-spent);
   }
  }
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
 function sendMessage(v?:string){
  const text=(v??input).trim();if(!text)return;
  chatSectionRef.current?.scrollIntoView({behavior:'smooth',block:'start'});

  const n=norm(text),now=Date.now();
  const addConversation=(answer:{text:string;action?:MessageAction;report?:Report;advanceChoices?:Message['advanceChoices']})=>{
   setMessages(old=>[...old,{id:now,type:'user',text},{id:now+1,type:'ai',text:answer.text,action:answer.action,report:answer.report,advanceChoices:answer.advanceChoices}]);
   setSpeechNotice('');setInput('');speak(answer.text);
  };
  const newInvoice=/(?:فاتور|فاتره)/.test(n) && /(اعمل|سوي|سو|طلع|جهز|ابغ|انشئ|فاتور)/.test(n) && !/(?:كشف|عرض فاتوره قديمه)/.test(n);
  const amendInvoice=invoiceDraft && /(?:غير|غيّر|عدل|عدّل|تصحيح|صحح|خلي|خلها|خله)/.test(n) && /(مبلغ|سعر|قيمه|قيمة|العميل|اسم|عمل|شغل|تاريخ)/.test(n);
  if(invoiceDraft && /(الغ|إلغ|اترك الفاتوره|كنسل)/.test(n)){
    setInvoiceDraft(null);setPendingCommand(null);addConversation({text:'تم إلغاء مسودة الفاتورة فقط. لم تتغير أي فاتورة محفوظة.'});return;
  }
  if(newInvoice || invoiceDraft){
    let draft:WorkInvoiceDraft=newInvoice && !amendInvoice?{date:dateISO(),qty:'1'}:{...invoiceDraft};
    const explicit=enrichInvoiceDraft(draft,text);
    draft={...explicit};
    const field=invoiceNextField(draft);
    if(invoiceDraft && !newInvoice && !amendInvoice && field){
      const value=invoiceFieldValue(text,field);
      if(value)draft={...draft,[field]:value};
    }
    if(amendInvoice){
      if(/(?:مبلغ|سعر|قيمه|قيمة)/.test(n)){
       const value=invoiceFieldValue(text,'unitPrice');if(value)draft.unitPrice=value;
      }else if(/(?:اسم العميل|العميل|الاسم)/.test(n)){
       const v=text.replace(/^.*?(?:إلى|الى|يصير|يكون|العميل)\s*/,'').trim();if(v)draft.customer=invoiceFieldValue(v,'customer');
      }else if(/(?:الشغل|العمل|البيان)/.test(n)){
       const v=text.replace(/^.*?(?:إلى|الى|يصير|يكون|الشغل|العمل)\s*/,'').trim();if(v)draft.description=invoiceFieldValue(v,'description');
      }
    }
    if(!draft.date)draft.date=dateISO();
    setInvoiceDraft(draft);setPendingCommand(null);
    addConversation(invoiceReply(draft));return;
  }
  // Historical advances: search actual records, filter by date and select the exact entry.
  // Do not silently choose the latest record when the request refers to an old entry.
  const advanceEditIntent=/(?:عدل|عدّل|صحح|تصحيح|غير|غيّر|تعديل|ابحث|بحث|دور|اعرض|وريني|طلع)/.test(n)
    && /(?:سلفه|سلفة|سلف|سحب|سحوبات)/.test(n);
  if(advanceEditIntent){
   const driver=driverFor(text);
   if(!driver){addConversation({text:'اذكر اسم السائق المحفوظ، مثلاً «اعرض سلف يوسف القديمة» أو «عدّل سلفة يوسف بتاريخ 10/10/2026».'});return;}
   const all=findEditableAdvance(readArray<ExpenseRecord>(EXPENSE_KEY),driver);
   if(!all.length){addConversation({text:`لا توجد سلف فردية محفوظة للسائق ${driver.name} في سجل المصروفات. السحوبات اليدوية الإجمالية لا تظهر هنا.`});return;}
   const range=parseRange(text);
   const explicitDate=/(?:بتاريخ|تاريخ|يوم)\s/.test(n) ? parseOperationDate(text) : null;
   const specific=ascii(text).match(/(?:رقم العمليه|رقم العملية|رقم الحركه|رقم الحركة)\s*[:#]?\s*(\d+)/);
   let found=all.filter(r=>!range||(r.date>=range.from&&r.date<=range.to));
   if(explicitDate)found=found.filter(r=>r.date===explicitDate);
   if(specific)found=found.filter(r=>String(r.id)===specific[1]);
   if(!found.length){addConversation({text:`لم أجد سلفة للسائق ${driver.name} تطابق التاريخ أو رقم العملية المطلوب. جرب «اعرض سلف ${driver.name} القديمة» أو حدد فترة أخرى.`});return;}
   // "آخر" is the only case where selecting the most recent advance automatically is appropriate.
   const isLatest=/(?:اخر|آخر)\s+(?:سلفه|سلفة|سحب)/.test(n);
   const correction=/(?:الى|إلى|تصير|يصير|خله|خليها)\s*(?:مبلغ)?\s*(?:\d|[\u0621-\u064a]+)/.test(n) ? correctionAmount(text) : null;
   if(!specific&&!isLatest&&found.length>1){
    const choices=found.slice(0,25).map(r=>({id:r.id,driverId:String(driver.id),driverName:driver.name,oldAmount:Number(r.amount),oldDate:r.date}));
    addConversation({text:`🔎 وجدت ${found.length} سلفة للسائق ${driver.name}${range?` من ${displayDate(range.from)} إلى ${displayDate(range.to)}`:explicitDate?` بتاريخ ${displayDate(explicitDate)}`:''}.\nاختر العملية الصحيحة من القائمة أدناه ثم غيّر المبلغ أو التاريخ.\n${found.length>25?'أعرض أول 25 عملية فقط؛ حدد فترة أقصر لرؤية البقية.\n':''}لن يتم تغيير أي حركة حتى تؤكد التعديل.`,advanceChoices:choices});return;
   }
   const record=found[0];
   const draft={id:record.id,driverId:String(driver.id),driverName:driver.name,oldAmount:Number(record.amount),oldDate:record.date};
   const hasNewDate=/(?:غير التاريخ|غيّر التاريخ|عدل التاريخ|عدّل التاريخ|التاريخ الجديد)\s/.test(n);
   const nextDate=hasNewDate?parseOperationDate(text):record.date;
   if(correction===null&&!hasNewDate){
    addConversation({text:`✏️ السلفة المحددة للسائق ${driver.name}\nرقم الحركة: ${record.id}\nالتاريخ: ${displayDate(record.date)}\nالمبلغ: ${sar(record.amount)}\nاضغط «تعديل هذه السلفة» لتغيير المبلغ أو التاريخ.`,action:{label:'تعديل هذه السلفة',kind:'editAdvanceForm',draft}});return;
   }
   const newAmount=correction===null?Number(record.amount):correction;
   if(!Number.isFinite(newAmount)||newAmount<=0||newAmount>1000000||!validDate(nextDate)){
    addConversation({text:'المبلغ أو التاريخ الجديد غير صالح؛ لم أعدل أي بيانات.'});return;
   }
   addConversation({text:`✏️ مراجعة تعديل سلفة قديمة\nالسائق: ${driver.name}\nرقم العملية: ${record.id}\nمن ${sar(record.amount)} إلى ${sar(newAmount)}\nالتاريخ: ${displayDate(record.date)} ← ${displayDate(nextDate)}\nسيتم تحديث نفس الحركة بعد تأكيدك.`,action:{label:'تأكيد تعديل السلفة',kind:'editAdvance',draft:{...draft,newAmount,newDate:nextDate}}});return;
  }
  const newIntent=/(فاتور|سلف|سحب|مشوار|كشف|حساب|تقرير|ملخص|تنبيه|ربح|مصروف)/.test(n);
  let question=text;
  if(pendingCommand&&!newIntent){
   const fieldLabel:Record<string,string>={customer:'العميل',description:'العمل',unitPrice:'السعر',driver:'للسائق',amount:'بمبلغ'};
   question=`${pendingCommand.original} ${fieldLabel[pendingCommand.field]} ${text}`;
  }
  const r=getAnswer(question);
  setPendingCommand(r.followUp&&r.kind?{original:question,kind:r.kind,field:r.followUp}:null);
  addConversation(r);
 }
 async function handlePdf(r:Report,mode:'save'|'share'){
  if(pdfBusy)return;setPdfBusy(true);setSpeechNotice('جاري إعداد ملف PDF...');
  try{
   const data=await reportPdf(r);
   if(Capacitor.isNativePlatform()){
    const dir=mode==='share'?Directory.Cache:Directory.Documents;
    const saved=await Filesystem.writeFile({path:data.filename,data:data.base64,directory:dir,recursive:true});
    if(mode==='share'){await Share.share({title:r.title,text:`${r.title} — ${r.subtitle}`,url:saved.uri,dialogTitle:'مشاركة كشف الحساب PDF'});setSpeechNotice('تم فتح قائمة المشاركة. اختر واتساب أو التطبيق المناسب.')}
    else{setSpeechNotice('✅ تم حفظ PDF في مجلد مستندات تطبيق BAKR PRO. للمشاركة استخدم زر مشاركة PDF.')}
   }else{
    const binary=atob(data.base64);const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    const a=document.createElement('a');a.href=url;a.download=data.filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    setSpeechNotice('✅ تم تنزيل PDF. يمكنك مشاركته من ملفات الجهاز.');
   }
  }catch(e){console.error('BAKR AI PDF ERROR',e);setSpeechNotice('تعذّر إنشاء أو حفظ ملف PDF. تأكد من صلاحيات الملفات وحاول مرة أخرى.')}
  finally{setPdfBusy(false)}
 }
 // Remove the streaming listener when a long dictation session ends.
 async function clearVoiceListener(){
  const old=voiceListenerRef.current;
  voiceListenerRef.current=null;
  if(old){try{await old.remove()}catch(e){console.warn('BAKR voice listener cleanup',e)}}
 }
 function preserveVoiceText(base:string,spoken:string){
  const combined=[base.trim(),spoken.trim()].filter(Boolean).join(' ').trim();
  inputRef.current=combined;
  setInput(combined);
 }
 async function stopLongVoice(sendAfter:boolean){
  voiceActiveRef.current=false;
  voiceSessionRef.current+=1;
  try{await SpeechRecognition.stop()}catch(e){console.warn('BAKR stop voice',e)}
  await clearVoiceListener();
  setListening(false);
  setVoiceStarting(false);
  setSpeechPartial('');
  const finalText=inputRef.current.trim();
  if(sendAfter){
   if(finalText){sendMessage(finalText)}
   else setSpeechNotice('ما تم تسجيل كلام بعد. تقدر تملي من جديد أو تكتب طلبك.');
  }else if(finalText){
   setSpeechNotice('تم الاحتفاظ بالكلام. تقدر تكمله بالميكروفون أو تعدّله قبل الإرسال.');
  }
 }
 async function startVoice(){
  if(voiceMode==='long'&&listening){await stopLongVoice(false);return}
  if(listening||voiceStarting)return;
  setSpeechNotice('');
  setVoiceStarting(true);
  try{
   const service=await SpeechRecognition.available();
   if(!service.available){setSpeechNotice('خدمة التعرف الصوتي غير متاحة على هذا الجهاز.');return}
   const permission=await SpeechRecognition.checkPermissions();
   if((permission as any).microphone!=='granted'&&(permission as any).speechRecognition!=='granted'){
    const granted=await SpeechRecognition.requestPermissions();
    if((granted as any).microphone!=='granted'&&(granted as any).speechRecognition!=='granted'){
     setSpeechNotice('اسمح باستخدام الميكروفون من إعدادات الجوال.');return;
    }
   }
   if(voiceMode==='quick'){
    setListening(true);
    // Preserve the same Android dialog that worked on the user's device.
    const result=await SpeechRecognition.start({language:'ar-SA',maxResults:3,partialResults:false,popup:true,prompt:'قل أمرك السريع لبكر AI'});
    const transcript=result.matches?.[0]?.trim()||'';
    if(transcript)sendMessage(transcript);
    else setSpeechNotice('لم يصل كلام واضح. حاول مجدداً.');
    return;
   }
   // Long dictation is inline and never auto-sends a financial request.
   // The native recognizer may stop after a pause; we retain all text.
   const session=++voiceSessionRef.current;
   const base=inputRef.current.trim();
   voiceBaseRef.current=base;
   voiceActiveRef.current=true;
   setSpeechPartial('');
   await clearVoiceListener();
   const listener=await SpeechRecognition.addListener('partialResults',(event)=>{
    if(!voiceActiveRef.current||voiceSessionRef.current!==session)return;
    const data=event as typeof event & {accumulated?:string;accumulatedText?:string};
    const phrase=(data.accumulatedText||[data.accumulated||'',data.matches?.[0]||''].filter(Boolean).join(' ')).trim();
    if(!phrase)return;
    setSpeechPartial(phrase);
    preserveVoiceText(base,phrase);
   });
   voiceListenerRef.current=listener;
   setListening(true);
   try{
    const result=await SpeechRecognition.start({
     language:'ar-SA',maxResults:3,partialResults:true,popup:false,
     allowForSilence:8000,
    });
    // Depending on the installed plugin version this may return a final
    // transcript or immediately return while partial-result events stream.
    if(result.matches?.[0]&&voiceActiveRef.current&&voiceSessionRef.current===session){
     preserveVoiceText(base,result.matches[0]);
    }
   }catch(error){
    // Some recognition providers ignore or reject silence configuration.
    // Do not discard the words already captured; user may resume recording.
    console.warn('BAKR long dictation recognition ended:',error);
    if(voiceSessionRef.current===session){
     setSpeechNotice('توقف الاستماع من خدمة الصوت. كلامك محفوظ؛ اضغط الميكروفون لتكمل أو «إنهاء وإرسال».');
    }
   }
   if(voiceSessionRef.current===session){
    // The recognizer may finish on its own. Keep the draft without sending.
    voiceActiveRef.current=false;
    setListening(false);
    setSpeechPartial('');
    await clearVoiceListener();
    if(inputRef.current.trim())setSpeechNotice('الكلام محفوظ. تقدر تكمل الإملاء أو تضغط «إنهاء وإرسال».');
   }
  }catch(error){
   console.error('BAKR AI speech error',error);
   setSpeechNotice('تعذر تشغيل الميكروفون. جرّب مرة أخرى أو استخدم وضع الأمر السريع.');
  }finally{setVoiceStarting(false);if(voiceMode==='quick')setListening(false)}
 }
 async function runAction(action?:MessageAction){if(!action||busy)return;if('route'in action){navigate(action.route);return}if(action.kind==='invoice'){
  if(!action.draft.customer?.trim()||!action.draft.description?.trim()||!(Number(action.draft.unitPrice)>0)){
   setMessages(old=>[...old,{id:Date.now(),type:'ai',text:'تعذر فتح الفاتورة: بيانات العميل أو العمل أو المبلغ غير مكتملة. راجع المسودة أولاً.'}]);
   return;
  }
  try{
   // Pressing the explicit confirmation button is the user's approval.
   // Prepare the existing work-invoice editor; do not claim a final invoice was issued.
   mergeInvoice(action.draft);
   setInvoiceDraft(null);
   navigate('/work-invoice');
  }catch(error){
   console.error('BAKR invoice draft error',error);
   setMessages(old=>[...old,{id:Date.now(),type:'ai',text:'تعذر تجهيز الفاتورة. لم يتم تأكيد إنشائها. تأكد من توفر مساحة تخزين ثم أعد المحاولة.'}]);
  }
  return;
 }
 if(action.kind==='editAdvanceForm'){
  const d=action.draft;
  const latest=readArray<ExpenseRecord>(EXPENSE_KEY).find(r=>Number(r.id)===d.id&&recordMatchesDriver(r,{id:Number(d.driverId),name:d.driverName} as Driver));
  if(!latest||!isAdvance(latest)||Number(latest.amount)!==d.oldAmount||latest.date!==d.oldDate){alert('تغيرت السلفة أو لم تعد موجودة. أعد طلب التعديل أولاً.');return;}
  const amountText=window.prompt(`تعديل سلفة ${d.driverName}\nالمبلغ السابق: ${d.oldAmount} ريال\nاكتب المبلغ الصحيح:`,String(d.oldAmount));
  if(amountText===null)return;
  const newAmount=Number(ascii(amountText).replace(/,/g,'').trim());
  if(!Number.isFinite(newAmount)||newAmount<=0||newAmount>1000000){alert('المبلغ غير صحيح، لم يتم تعديل السلفة.');return;}
  const newDateInput=window.prompt('تاريخ السلفة بصيغة YYYY-MM-DD:',d.oldDate);
  if(newDateInput===null)return;
  const newDate=ascii(newDateInput).trim();
  if(!validDate(newDate)){alert('التاريخ غير صحيح؛ لم يتم تعديل السلفة.');return;}
  const now=Date.now();
  setMessages(old=>[...old,{id:now,type:'ai',text:`✏️ راجع تصحيح سلفة ${d.driverName}\nرقم الحركة: ${d.id}\nالمبلغ قبل: ${sar(d.oldAmount)}\nالمبلغ بعد: ${sar(newAmount)}\nالتاريخ قبل: ${displayDate(d.oldDate)}\nالتاريخ بعد: ${displayDate(newDate)}\nاضغط تأكيد لتحديث نفس الحركة.`,action:{label:'تأكيد تعديل السلفة',kind:'editAdvance',draft:{id:d.id,driverId:d.driverId,driverName:d.driverName,oldAmount:d.oldAmount,newAmount,oldDate:d.oldDate,newDate}}}]);
  return;
 }
 if(action.kind==='editAdvance'){
  const d=action.draft;
  if(!window.confirm(`تعديل السلفة الموجودة رقم ${d.id} للسائق ${d.driverName}؟\nمن ${sar(d.oldAmount)} إلى ${sar(d.newAmount)}\nالتاريخ: ${displayDate(d.newDate)}\nلا يُنشأ سجل جديد.`))return;
  setBusy(true);
  try{
   const list=readArray<ExpenseRecord>(EXPENSE_KEY),idx=list.findIndex(r=>Number(r.id)===d.id && (String(r.driverId)===d.driverId || (!r.driverId && norm(r.driverName)===norm(d.driverName))));
   if(idx<0){alert('لم أجد الحركة الأصلية؛ لم يتم التعديل.');return;}
   const original=list[idx];
   if(!isAdvance(original)||Number(original.amount)!==d.oldAmount||original.date!==d.oldDate){alert('تغيرت الحركة منذ إعداد التصحيح؛ أعد الطلب لتجنب الكتابة فوق تعديل آخر.');return;}
   const stamp=new Date().toISOString();
   const updated={...original,amount:d.newAmount,date:d.newDate,updatedAt:stamp};
   const next=[...list];next[idx]=updated;
   const audit=readArray<any>(AI_AUDIT_KEY);
   localStorage.setItem(AI_AUDIT_KEY,JSON.stringify([...audit,{action:'driver_advance_edit',recordId:original.id,driverId:original.driverId,oldAmount:original.amount,newAmount:d.newAmount,oldDate:original.date,newDate:d.newDate,changedAt:stamp}].slice(-700)));
   localStorage.setItem(EXPENSE_KEY,JSON.stringify(next));setExpenses(next);
   const now=Date.now();setMessages(old=>[...old,{id:now,type:'ai',text:`✅ تم تعديل نفس السلفة رقم ${d.id} للسائق ${d.driverName}.\nالمبلغ الجديد: ${sar(d.newAmount)}\nالتاريخ: ${displayDate(d.newDate)}\nتم حفظ سجل مراجعة بالتعديل.`}]);
  }catch(err){console.error('BAKR AI advance edit error',err);alert('تعذر تعديل السلفة؛ راجع الحركة قبل إعادة المحاولة.');}
  finally{setBusy(false);}
  return;
 }
 if(action.kind==='trip'){
  const d=action.draft;
  if(!window.confirm(`تأكيد حفظ المشوار في يوميات الكرين؟\n${d.equipmentName}\n${displayDate(d.date)}\n${sar(d.amount)}`))return;
  setBusy(true);
  try{
   const latest=await fetchEquipment();
   if(!latest.some(x=>x.id===d.equipmentId)){alert('لم يتم العثور على الكرين في المعدات.');return;}
   const key=monthlyKey(d.equipmentId,d.date),all=readArray<TripRow>(key),day=Number(d.date.slice(8,10));
   const exists=all.find(r=>Number(r.day)===day);
   if(exists&&(exists.tripPrice||exists.tripType||exists.workType||exists.expenseAmount||exists.notes)){
    alert('هذا اليوم مسجل مسبقاً لهذا الكرين. لن نستبدل بياناته من المساعد حتى لا نفقد مشواراً سابقاً. افتح اليوميات للمراجعة.');return;
   }
   const newRow:TripRow={day,workType:'مشوار',tripType:d.description,tripPrice:d.amount,expenseType:'',expenseAmount:0,notes:`${d.customerName?'العميل: '+d.customerName+' | ':''}BAKR AI ${d.requestId}`};
   localStorage.setItem(key,JSON.stringify([...all.filter(r=>Number(r.day)!==day),newRow].sort((a,b)=>a.day-b.day)));
   const now=Date.now();setMessages(old=>[...old,{id:now,type:'ai',text:`✅ تم تسجيل مشوار ${d.equipmentName} بتاريخ ${displayDate(d.date)} بمبلغ ${sar(d.amount)} في اليوميات والحساب الشهري.\nلم تُنشأ فاتورة أو مطالبة عميل تلقائياً.`,action:{label:'فتح اليوميات',route:'/daily-trips'}}]);
  }catch(err){console.error('AI trip save error',err);alert('تعذّر حفظ المشوار. تأكد من البيانات وحاول ثانية.')}finally{setBusy(false)}
  return;
 }
 if(action.kind==='advance'){
  const d=action.draft;if(!window.confirm(`تأكيد تسجيل سلفة؟\nالسائق: ${d.driverName}\nالمبلغ: ${sar(d.amount)}\nتاريخ العملية: ${displayDate(d.date)}`))return;
  setBusy(true);
  try{
   const latestDrivers=await readActiveDrivers<Driver>();const actual=latestDrivers.find(x=>String(x.id)===String(d.driverId));if(!actual){alert('هذا السائق لم يعد موجوداً. لم تُحفظ العملية.');return}
   const list=readArray<ExpenseRecord>(EXPENSE_KEY);if(list.some(x=>String(x.notes||'').includes(d.requestId))){alert('هذه العملية سبق تسجيلها. لن نسجلها مرتين.');return}const stamp=new Date().toISOString();const id=Math.max(Date.now(),...list.map(x=>Number(x.id)||0))+1;
   const record:ExpenseRecord={id,date:d.date,driverId:String(actual.id),driverName:actual.name,equipmentId:'',equipmentName:d.equipmentName||actual.equipment||'',category:'سلفة / سحب',amount:d.amount,location:'',notes:`${d.note} | ${d.requestId}`,affectsDriverBalance:true,createdAt:stamp,updatedAt:stamp};
   localStorage.setItem(EXPENSE_KEY,JSON.stringify([...list,record]));
   try{const audit=readArray<any>(AI_AUDIT_KEY);localStorage.setItem(AI_AUDIT_KEY,JSON.stringify([...audit,{id,action:'driver_advance',date:d.date,createdAt:stamp,driverId:actual.id,amount:d.amount}].slice(-500)))}catch{}
   setExpenses([...list,record]);const now=Date.now();setMessages(old=>[...old,{id:now,type:'ai',text:`✅ تم تسجيل سلفة ${sar(d.amount)} على ${actual.name} بتاريخ ${displayDate(d.date)} في سجل سلف السائقين.\nرقم العملية: ${id}`}]);
  }catch(err){console.error('AI advance save',err);alert('تعذر تسجيل السلفة. لم يتم تأكيد نجاح الحفظ.')}finally{setBusy(false)}
 }}
 const quick=['اعرض سلف يوسف القديمة','حساب يوسف','كشف حساب العميل أحمد من 01/11/2026 إلى 30/11/2026','كشف مشاوير هذا الشهر','تعديل سلفة سائق','سجل سلفة لسائق','سجل مشوار كرين بمبلغ','وش يحتاج انتباهي؟'];
 return <AppLayout><div dir="rtl" className="w-full pb-8">
  <section className="relative overflow-hidden rounded-[26px] p-5 mb-4 border border-amber-400/20" style={{background:'linear-gradient(135deg,#142c45,#0c1c30 65%,#081423)'}}>
   <div className="relative flex items-center gap-3"><div className="w-14 h-14 rounded-2xl bg-amber-400/10 border border-amber-400/25 flex items-center justify-center"><Bot className="w-8 h-8 text-amber-300"/></div><div className="flex-1"><div className="flex items-center gap-2"><h1 className="text-[21px] font-black text-white">BAKR AI <span className="text-amber-300">PRO</span></h1><Sparkles className="w-4 h-4 text-amber-300"/></div><p className="text-[11px] text-slate-300 mt-1">مساعد الإدارة والحسابات والمشاوير</p><div className="text-[10px] text-emerald-300 mt-2 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5"/> مراجعة قبل تسجيل أي عملية</div></div><button onClick={()=>void loadData()} className="w-10 h-10 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center" aria-label="تحديث البيانات"><RefreshCw className="w-4 h-4 text-white"/></button></div>
  </section>
  <section className="grid grid-cols-2 gap-2 mb-3"><MiniCard title="الدخل الحالي" value={sar(totals.totalIncome)} icon={TrendingUp}/><MiniCard title="المستحقات" value={sar(totals.receivables)} icon={Wallet}/><MiniCard title="صافي الربح" value={sar(totals.netProfit)} icon={BarChart3}/><MiniCard title="الحركات" value={String(transactionCount)} icon={Receipt}/></section>
  <section className="grid grid-cols-3 gap-2 mb-4"><SmallStatus icon={Users} label="السائقون" value={drivers.length}/><SmallStatus icon={Wrench} label="ملفات المعدات" value={equipmentDocs.length}/><SmallStatus icon={AlertTriangle} label="تنبيهات الوثائق" value={alerts.length} warning={alerts.length>0}/></section>
  <section ref={chatSectionRef} className="overflow-hidden rounded-[24px] border border-white/10 bg-[#081827] scroll-mt-4">
   <div className="flex items-center gap-3 p-4 border-b border-white/10"><div className="w-10 h-10 rounded-xl bg-amber-400/10 flex items-center justify-center"><Bot className="w-6 h-6 text-amber-300"/></div><div className="flex-1"><p className="font-black text-sm text-white">المحادثة الذكية</p><p className="text-[10px] text-slate-400">تكلم أو اكتب بالعربي وحدد تاريخ العملية</p></div><button onClick={()=>setVoiceEnabled(v=>!v)} className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center" aria-label="تشغيل أو إيقاف الرد الصوتي">{voiceEnabled?<Volume2 className="w-4 h-4 text-amber-300"/>:<VolumeX className="w-4 h-4 text-slate-400"/>}</button></div>
   <div ref={chatScrollRef} className="p-4 h-[380px] overflow-y-auto overscroll-contain space-y-3">{messages.map(m=><div key={m.id} className={`flex ${m.type==='user'?'justify-start':'justify-end'}`}><div className={`max-w-[91%] rounded-2xl px-4 py-3 text-xs leading-6 whitespace-pre-line ${m.type==='user'?'bg-amber-500 text-[#122135] font-medium':'bg-white/5 border border-white/10 text-slate-100'}`}>{m.type==='ai'&&<div className="flex items-center gap-2 text-amber-300 text-[10px] font-black mb-1"><Bot className="w-4 h-4"/> BAKR AI PRO</div>}{m.text}{m.type==='ai'&&m.report&&<div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-white/10"><button type="button" disabled={pdfBusy} onClick={()=>void handlePdf(m.report!,'save')} className="flex-1 min-w-[105px] min-h-10 rounded-xl bg-blue-500/20 border border-blue-400/30 text-blue-100 text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50"><Download className="w-4 h-4"/> حفظ PDF</button><button type="button" disabled={pdfBusy} onClick={()=>void handlePdf(m.report!,'share')} className="flex-1 min-w-[105px] min-h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-100 text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50"><Share2 className="w-4 h-4"/> مشاركة PDF</button></div>}{m.type==='ai'&&m.advanceChoices&&m.advanceChoices.length>0&&<div className="mt-3 space-y-2 max-h-64 overflow-y-auto rounded-xl border border-amber-500/20 p-2">{m.advanceChoices.map((c,i)=><button key={`${c.id}-${c.oldDate}-${i}`} type="button" disabled={busy} onClick={()=>void runAction({label:'تعديل هذه السلفة',kind:'editAdvanceForm',draft:c})} className="w-full rounded-lg bg-white/5 border border-white/10 hover:border-amber-400/40 p-2.5 text-right flex items-center justify-between gap-2 disabled:opacity-50"><span className="min-w-0"><span className="block text-amber-100 font-bold">{displayDate(c.oldDate)} — {sar(c.oldAmount)}</span><span className="block text-[10px] text-slate-400">رقم الحركة: {c.id}</span></span><span className="shrink-0 text-amber-300 font-black text-[11px]">تعديل ✎</span></button>)}</div>}{m.type==='ai'&&m.action&&<button disabled={busy} onClick={()=>void runAction(m.action)} className="w-full mt-3 rounded-xl min-h-11 px-3 bg-amber-400/15 border border-amber-400/30 text-amber-200 font-black text-xs flex items-center justify-center gap-2 disabled:opacity-40">{'route'in m.action?<ExternalLink className="w-4 h-4"/>:<Check className="w-4 h-4"/>}{m.action.label}</button>}</div></div>)}</div>
   {readError&&<div className="px-4 pb-2 text-xs text-amber-300">{readError}</div>}
   <div className="flex flex-wrap gap-2 px-3 pb-3">{quick.map(q=><button key={q} onClick={()=>{setInput(q);}} className="px-3 min-h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-200">{q}</button>)}</div>
   <div className="p-3 border-t border-white/10">
    <div className="flex items-center gap-2 mb-3" role="group" aria-label="وضع الميكروفون">
     <button type="button" onClick={()=>{if(listening||voiceStarting)return;setVoiceMode('quick');setSpeechNotice('')}} className={`flex-1 rounded-xl py-2 text-xs font-bold border ${voiceMode==='quick'?'bg-amber-400/20 text-amber-200 border-amber-400/40':'bg-white/5 text-slate-400 border-white/10'}`}>⚡ أمر سريع</button>
     <button type="button" onClick={()=>{if(listening||voiceStarting)return;setVoiceMode('long');setSpeechNotice('')}} className={`flex-1 rounded-xl py-2 text-xs font-bold border ${voiceMode==='long'?'bg-amber-400/20 text-amber-200 border-amber-400/40':'bg-white/5 text-slate-400 border-white/10'}`}>🎙️ إملاء طويل</button>
    </div>
    {listening&&<p className="mb-2 text-xs text-red-300 text-center">🎙️ جاري الاستماع... {voiceMode==='long'?'توقف وقت ما تحب واضغط إنهاء وإرسال':''}</p>}
    {speechNotice&&<p role="status" className="mb-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200 text-center">{speechNotice}</p>}
    {voiceMode==='long'?<textarea rows={4} value={input} onChange={e=>{inputRef.current=e.target.value;setInput(e.target.value)}} placeholder="امْلِ فاتورتك على مراحل... الكلام يظل محفوظاً حتى لو توقف الميكروفون." className="w-full mb-2 rounded-xl bg-white/5 border border-white/10 text-white text-sm p-3 outline-none focus:border-amber-400/50 resize-y"/>:null}
    <div className="flex items-center gap-2">
     {voiceMode==='quick'?<input value={input} onChange={e=>{inputRef.current=e.target.value;setInput(e.target.value)}} onKeyDown={e=>{if(e.key==='Enter')sendMessage()}} placeholder="مثال: حساب يوسف" className="min-w-0 flex-1 h-12 rounded-xl bg-white/5 border border-white/10 text-slate-100 text-xs px-3 focus:outline-none focus:border-amber-400/40"/>:<div className="flex-1 text-[11px] text-slate-400 leading-5">{speechPartial?'الكلام يظهر فوق أثناء الإملاء':listening?'تكلم الآن...':'اضغط الميكروفون وتكلم، أو أكمل الكتابة'}</div>}
     <button type="button" disabled={voiceStarting} onClick={()=>void startVoice()} aria-label={listening?'إيقاف الاستماع مع الاحتفاظ بالكلام':'بدء التعرف الصوتي'} className={`w-12 h-12 shrink-0 rounded-xl flex items-center justify-center border disabled:opacity-50 ${listening?'bg-red-500/15 border-red-400/30':'bg-white/5 border-white/10'}`}>{listening?<MicOff className="w-5 h-5 text-red-300"/>:<Mic className="w-5 h-5 text-amber-300"/>}</button>
     {voiceMode==='quick'?<button type="button" disabled={!input.trim()} onClick={()=>sendMessage()} className="w-12 h-12 shrink-0 rounded-xl bg-amber-500 disabled:opacity-40 flex items-center justify-center" aria-label="إرسال"><Send className="w-5 h-5 text-[#0b1727]"/></button>:null}
    </div>
    {voiceMode==='long'&&<div className="flex gap-2 mt-3"><button type="button" onClick={()=>{if(listening)void stopLongVoice(true);else sendMessage(inputRef.current)}} disabled={!input.trim()||voiceStarting} className="flex-1 min-h-11 rounded-xl bg-amber-500 text-[#112137] font-bold text-xs disabled:opacity-40 flex items-center justify-center gap-2"><Send className="w-4 h-4"/> إنهاء وإرسال</button><button type="button" disabled={listening||voiceStarting||!input.trim()} onClick={()=>{inputRef.current='';setInput('');setSpeechNotice('تم مسح مسودة الإملاء فقط.')}} className="px-4 min-h-11 rounded-xl border border-white/10 text-slate-300 text-xs disabled:opacity-40">مسح النص</button></div>}
    <div className="text-[10px] text-slate-500 text-center mt-3 flex items-center justify-center gap-1"><CalendarDays className="w-3.5 h-3.5"/> أي سلفة أو فاتورة تحتاج تأكيدك قبل الحفظ</div>
   </div>
  </section>
 </div></AppLayout>
}
function MiniCard({title,value,icon:Icon}:{title:string;value:string;icon:any}){return <div className="rounded-2xl p-3 border border-amber-500/10 bg-[#0e2033]"><div className="flex items-center justify-between gap-2"><div className="min-w-0"><p className="text-[10px] text-slate-400">{title}</p><p className="font-black text-amber-200 mt-2 text-sm break-words">{value}</p></div><Icon className="w-5 h-5 text-amber-400 shrink-0"/></div></div>}
function SmallStatus({icon:Icon,label,value,warning=false}:{icon:any;label:string;value:number;warning?:boolean}){return <div className={`rounded-xl p-3 border ${warning?'bg-amber-500/10 border-amber-500/20':'bg-[#0b1828] border-white/10'}`}><Icon className={`w-4 h-4 ${warning?'text-amber-400':'text-amber-300'}`}/><div className="text-white text-lg font-black mt-1">{value}</div><div className="text-[9px] text-slate-400">{label}</div></div>}
