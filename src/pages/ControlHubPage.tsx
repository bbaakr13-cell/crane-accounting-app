import {useEffect,useState,useRef} from 'react';
import {useNavigate} from 'react-router-dom';
import {AppLayout} from '@/components/layout/AppLayout';
import {supabase} from '@/lib/supabase';
import {readActiveDrivers} from '@/lib/driverStore';
import {localDay,summarizeWork,summarizeTrips,summarizeFleet} from '@/lib/controlSummary';
import {readReminders,nextOccurrence} from '@/lib/commandReminders';
import {LayoutDashboard,RefreshCw,Wallet,Truck,HardHat,Bell,FileText,ChevronLeft,Bot,Building2,ShieldCheck,CalendarDays,Receipt} from 'lucide-react';
import type {CSSProperties} from 'react';

const card:CSSProperties={background:'#10243a',border:'1px solid #344960',borderRadius:18,padding:15,marginBottom:12};
const money=(n:number)=>new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(n)+' ر.س';
const fmt=(n:number)=>new Intl.NumberFormat('ar-SA').format(n);
const button:CSSProperties={background:'#d9b66f',color:'#0b1c2e',border:0,borderRadius:12,padding:'12px 14px',fontWeight:800,cursor:'pointer',minHeight:44};
type Snapshot={work:ReturnType<typeof summarizeWork>|null;trips:ReturnType<typeof summarizeTrips>|null;fleet:ReturnType<typeof summarizeFleet>|null;drivers:number|null;tasks:{today:number;late:number;open:number}|null;errors:string[];stamp:string;day:string};
async function query(table:string,fields:string){
 const r=await supabase.from(table).select(fields);
 if(r.error||!Array.isArray(r.data))throw Error('تعذر قراءة '+table);
 return r.data;
}
function readTrips(){
 const raw=localStorage.getItem('bakr_pro_trips_daily_entries_v1');
 const rows=raw===null?[]:JSON.parse(raw);
 if(!Array.isArray(rows))throw Error('سجل المشاوير غير صالح');
 return rows;
}
async function load(day:string):Promise<Snapshot>{
 const results=await Promise.allSettled([
  Promise.all([query('jobs','date,work_amount,remaining_amount'),query('expenses','date,amount'),query('payments','date,amount')]).then(([jobs,expenses,payments])=>summarizeWork(jobs,expenses,payments,day)),
  Promise.resolve().then(()=>summarizeTrips(readTrips(),day)),
  query('equipment','status').then(summarizeFleet),
  readActiveDrivers<{id:string|number}>().then(rows=>rows.length),
  Promise.resolve().then(()=>{const now=new Date();const raw=localStorage.getItem('bakr_pro_command_reminders_v1');if(raw!==null&&!Array.isArray(JSON.parse(raw)))throw Error('مهام غير صالحة');const rows=readReminders().filter(r=>r.status==='open');return {open:rows.length,today:rows.filter(r=>localDay(nextOccurrence(r))===day).length,late:rows.filter(r=>r.repeat==='none'&&new Date(r.dueAt)<now).length};})
 ] as const);
 const names=['الحركات المالية','المشاوير واليوميات','حالة المعدات','السائقون','المهام'];
 const errors=results.flatMap((r,i)=>r.status==='rejected'?[names[i]]:[]);
 const [a,b,c,d,e]=results;
 return {work:a.status==='fulfilled'?a.value:null,trips:b.status==='fulfilled'?b.value:null,fleet:c.status==='fulfilled'?c.value:null,drivers:d.status==='fulfilled'?d.value:null,tasks:e.status==='fulfilled'?e.value:null,errors,stamp:new Date().toLocaleTimeString('ar-SA',{hour:'2-digit',minute:'2-digit'}),day};
}
export function ControlHubPage(){
 const navigate=useNavigate();
 const [data,setData]=useState<Snapshot|null>(null);
 const [loading,setLoading]=useState(true);
 const [day,setDay]=useState(localDay);
 const [showDetails,setShowDetails]=useState(false);
 const generation=useRef(0);
 async function refresh(date=day){
  const n=++generation.current;setLoading(true);setData(null);
  try{const snapshot=await load(date);if(n===generation.current)setData(snapshot);}
  finally{if(n===generation.current)setLoading(false);}
 }
 useEffect(()=>{void refresh(day);return()=>{generation.current++;};},[day]);
 const tile=(label:string,value:string,color='#e8cf98')=><div key={label} style={{background:'#08192c',border:'1px solid #34475b',borderRadius:13,padding:12,minWidth:0}}><div style={{fontSize:11,color:'#bdccdb',marginBottom:7}}>{label}</div><strong style={{fontSize:17,color,overflowWrap:'anywhere'}}>{value}</strong></div>;
 const links=[{title:'المستحقات والتحصيل',hint:'متابعة حسابات العملاء',Icon:Wallet,path:'/receivables'},{title:'حسابات السائقين',hint:data?.drivers==null?'الرواتب والسلف':fmt(data.drivers)+' سائق مسجل',Icon:HardHat,path:'/drivers'},{title:'المعدات والشهادات',hint:'الفحص والتأمين والمستندات',Icon:ShieldCheck,path:'/equipment-documents'},{title:'المشاريع والفرص',hint:'متابعة فرص التشغيل',Icon:Building2,path:'/opportunity-radar'},{title:'المهام والتنبيهات',hint:data?.tasks?fmt(data.tasks.open)+' مهمة مفتوحة':'الحجوزات والمتابعة',Icon:Bell,path:'/command-center'},{title:'المساعد الذكي',hint:'اسأل عن حساباتك وأعمالك',Icon:Bot,path:'/ai'}];
 return <AppLayout><div dir="rtl" style={{color:'#f4f6fb',fontFamily:'Tahoma,Arial,sans-serif'}}>
 <section style={{...card,background:'linear-gradient(135deg,#16314b,#08182b)',borderColor:'#b9955966',padding:20}}>
  <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10}}><div><small style={{color:'#eac98a',letterSpacing:2}}>BAKR CONTROL</small><h1 style={{fontSize:23,margin:'8px 0'}}>مركز القيادة والتحكم</h1><div style={{fontSize:12,color:'#afc3d5'}}>حساباتك وأعمالك في شاشة واحدة</div></div><LayoutDashboard size={35} color="#e5bf77"/></div>
  <div style={{display:'flex',gap:8,alignItems:'center',marginTop:16}}><input aria-label="تاريخ التقرير" type="date" value={day} max={localDay()} onChange={e=>{if(e.target.value)setDay(e.target.value);}} style={{minWidth:0,flex:1,background:'#08192c',border:'1px solid #435a72',borderRadius:11,padding:10,color:'#fff',colorScheme:'dark',fontFamily:'inherit'}}/><button style={button} onClick={()=>void refresh()} disabled={loading} aria-label="تحديث البيانات"><RefreshCw size={19}/></button></div>
  <div role="status" style={{fontSize:11,color:'#b9c8d9',marginTop:10}}>{loading?'جاري قراءة السجلات…':data?'آخر تحديث '+data.stamp:'تعذر تحميل البيانات'}</div>
 </section>
 {data?.errors.length? <p role="alert" style={{...card,color:'#f5b3a9',fontSize:12}}>تعذر قراءة: {data.errors.join('، ')}. الأرقام غير المتاحة تظهر بشرطة.</p>:null}
 <section style={card}><div style={{fontSize:12,color:'#b7cadb'}}>مستحقات الحركات المالية · جميع التواريخ</div><div style={{fontSize:29,fontWeight:900,color:'#f1d18c',margin:'9px 0 13px',overflowWrap:'anywhere'}}>{data?.work?money(data.work.receivables):'—'}</div><div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:9}}>{tile('قيمة أعمال اليوم المحدد',data?.work?money(data.work.jobValue):'—','#8ee1ba')}{tile('مصروفات الحركات',data?.work?money(data.work.expense):'—','#f5b1ac')}</div><p style={{fontSize:11,color:'#9fb3c7',lineHeight:1.7,marginBottom:0}}>قيمة الأعمال ليست الدخل النقدي، وهذه الأرقام تخص سجل الحركات فقط.</p></section>
 <section style={card}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12}}><strong style={{color:'#e9c98d'}}>حالة المعدات المسجلة</strong><button onClick={()=>navigate('/equipment')} style={{background:'transparent',border:0,color:'#dcbf89',fontSize:12}}>عرض الكل <ChevronLeft size={14} style={{verticalAlign:'middle'}}/></button></div><div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:7}}>{tile('نشطة',data?.fleet?fmt(data.fleet.active):'—','#8ee1ba')}{tile('متوقفة',data?.fleet?fmt(data.fleet.idle):'—')}{tile('صيانة',data?.fleet?fmt(data.fleet.maintenance):'—','#f5b1ac')}</div><small style={{display:'block',marginTop:9,color:'#9fb3c7'}}>حسب الحالة المحفوظة، وليس تتبعًا مباشرًا للمعدات.{data?.fleet?.unknown?' حالات غير محددة: '+data.fleet.unknown:''}</small></section>
 <section style={card}><div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}><strong style={{color:'#e9c98d'}}>ملخص اليوم المحدد</strong><CalendarDays size={21} color="#e9c98d"/></div><div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:9,marginTop:12}}>{tile('المشاوير المسجلة',data?.trips?fmt(data.trips.trips):'—')}{tile('المهام المتأخرة حاليًا',data?.tasks?fmt(data.tasks.late):'—','#f5b1ac')}</div><button type="button" onClick={()=>setShowDetails(x=>!x)} style={{...button,background:'#1d344b',color:'#e9cc98',width:'100%',marginTop:10}}>{showDetails?'إخفاء التفاصيل':'عرض تفاصيل اليوم'}</button>{showDetails&&<div style={{marginTop:12}}><p style={{fontSize:12,color:'#b7cadb'}}>سجل الحركات المالية</p><div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:8}}>{tile('عدد الأعمال',data?.work?fmt(data.work.jobs):'—')}{tile('دفعات مسجلة',data?.work?money(data.work.payments):'—')}</div><p style={{fontSize:12,color:'#b7cadb'}}>سجل المشاوير واليوميات (منفصل)</p><div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:8}}>{tile('قيمة المشاوير واليوميات',data?.trips?money(data.trips.value):'—')}{tile('المستلم في السجل',data?.trips?money(data.trips.received):'—')}{tile('مصروفات المشاوير',data?.trips?money(data.trips.expense):'—')}{tile('عدد اليوميات',data?.trips?fmt(data.trips.days):'—')}</div><p style={{fontSize:11,color:'#9fb3c7',lineHeight:1.8}}>لا تُجمع السجلات تلقائيًا لتجنب تكرار احتساب نفس العمل.</p></div>}</section>
 <h2 style={{fontSize:16,color:'#e9c98d',margin:'18px 3px 10px'}}>المتابعة والإدارة</h2><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,250px),1fr))',gap:8}}>{links.map(({title,hint,Icon,path})=><button key={path} onClick={()=>navigate(path)} style={{...card,margin:0,textAlign:'right',color:'#fff',display:'flex',gap:11,alignItems:'center',cursor:'pointer',fontFamily:'inherit'}}><span style={{background:'#d8b46d18',borderRadius:12,padding:10,color:'#e7c587',flexShrink:0}}><Icon size={23}/></span><span style={{flex:1,minWidth:0}}><strong style={{fontSize:14}}>{title}</strong><small style={{display:'block',color:'#aebfd0',marginTop:6,fontSize:11}}>{hint}</small></span><ChevronLeft size={17} color="#b2c1cf"/></button>)}</div>
 <button type="button" onClick={()=>navigate('/reports')} style={{...button,width:'100%',marginTop:15}}><FileText size={18} style={{verticalAlign:'middle',marginLeft:8}}/> فتح التقارير المالية</button>
 </div></AppLayout>;
}
