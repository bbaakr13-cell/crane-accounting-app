import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, SlidersHorizontal, X, Star, LayoutGrid, ArrowLeft, Home, Users, Truck, Receipt, Wallet, CalendarDays, HardHat, Bot, Plus, FileText, Settings, Archive, EyeOff, Eye, ChevronDown, RotateCcw } from 'lucide-react';

// A presentation-only home screen: existing pages, calculations and data keys stay intact.
const SETTINGS_KEY = 'bakr_pro_simple_home_prefs_v1';
const DRIVER_KEY = 'crane_drivers_v1';

type Tool = { id: string; label: string; hint: string; to: string; icon: React.ComponentType<{size?:number; strokeWidth?:number}>; group: string };
const tools: Tool[] = [
  { id:'drivers',label:'السائقون والمشغلون',hint:'رواتب · سلف · كشوف',to:'/drivers',icon:HardHat,group:'العمل اليومي' },
  { id:'equipment',label:'المعدات',hint:'الكرينات والبوم ترك',to:'/equipment',icon:Truck,group:'العمل اليومي' },
  { id:'customers',label:'العملاء',hint:'الحسابات وبيانات التواصل',to:'/customers',icon:Users,group:'العمل اليومي' },
  { id:'invoices',label:'الفواتير',hint:'فواتير العمل والإيجار',to:'/invoices',icon:Receipt,group:'العمل اليومي' },
  { id:'expenses',label:'مصاريف السائقين والمعدات',hint:'مصروفات وسلف',to:'/operating-expenses',icon:Wallet,group:'العمل اليومي' },
  { id:'trips',label:'المشاوير اليومية',hint:'تسجيل ومتابعة التشغيل',to:'/daily-trips',icon:CalendarDays,group:'العمل اليومي' },
  { id:'ai',label:'BAKR AI',hint:'مساعد بكر الذكي',to:'/ai',icon:Bot,group:'أعمال إضافية' },
  { id:'quote',label:'عرض سعر احترافي',hint:'عروض العملاء',to:'/quotation-pro',icon:FileText,group:'أعمال إضافية' },
  { id:'reports',label:'التقارير',hint:'ملخص الحسابات',to:'/reports',icon:FileText,group:'أعمال إضافية' },
  { id:'transactions',label:'الحركات',hint:'عمليات الحساب',to:'/transactions',icon:Wallet,group:'أعمال إضافية' },
  { id:'monthly',label:'الحساب الشهري',hint:'التفاصيل الشهرية',to:'/monthly',icon:CalendarDays,group:'أعمال إضافية' },
  { id:'workInvoice',label:'فاتورة عمل',hint:'فاتورة مباشرة',to:'/work-invoice',icon:Receipt,group:'أعمال إضافية' },
  { id:'rentalInvoice',label:'فاتورة إيجار',hint:'فاتورة تأجير',to:'/rental-invoice',icon:Receipt,group:'أعمال إضافية' },
  { id:'qualify',label:'تأهيل المشغل',hint:'شهادات السائق',to:'/operator-qualification',icon:HardHat,group:'أعمال إضافية' },
  { id:'equipmentDocs',label:'مستندات المعدات',hint:'أوراق وشهادات',to:'/equipment-documents',icon:FileText,group:'أعمال إضافية' },
  { id:'receivables',label:'مستحقات العملاء',hint:'المبالغ المتبقية',to:'/receivables',icon:Wallet,group:'أعمال إضافية' },
  { id:'reminders',label:'تذكير المستحقات',hint:'متابعة التحصيل',to:'/receivable-reminders',icon:CalendarDays,group:'أعمال إضافية' },
  { id:'withdrawals',label:'السحوبات المالية',hint:'سجل السحوبات',to:'/financial-withdrawals',icon:Wallet,group:'أعمال إضافية' },
  { id:'opportunities',label:'العملاء والفرص',hint:'مشاريع وفرص',to:'/customers-opportunities',icon:Users,group:'أعمال إضافية' },
  { id:'radar',label:'رادار الفرص',hint:'متابعة فرص المشاريع',to:'/opportunity-radar',icon:Search,group:'أعمال إضافية' },
  { id:'partners',label:'حساب الشركاء',hint:'الشركاء',to:'/partners',icon:Users,group:'أعمال إضافية' },
  { id:'marketing',label:'مركز التسويق',hint:'مواد التسويق',to:'/marketing-center',icon:FileText,group:'أعمال إضافية' },
  { id:'whatsapp',label:'مراقب واتساب',hint:'التواصل',to:'/whatsapp-monitor',icon:Users,group:'أعمال إضافية' },
  { id:'calculator',label:'الحاسبة',hint:'حسابات سريعة',to:'/calculator',icon:Wallet,group:'أعمال إضافية' },
  { id:'dailyCalculator',label:'حساب اليوم',hint:'الحاسبة اليومية',to:'/daily-calculator',icon:CalendarDays,group:'أعمال إضافية' },
  { id:'expensesGeneral',label:'المصاريف العامة',hint:'مصروفات التشغيل',to:'/expenses',icon:Wallet,group:'أعمال إضافية' },
  { id:'backup',label:'النسخ الاحتياطي',hint:'حماية بياناتك',to:'/backup',icon:Archive,group:'الإعدادات والحماية' },
  { id:'recycle',label:'سلة المحذوفات',hint:'استرجاع المحذوفات',to:'/recycle-bin',icon:Archive,group:'الإعدادات والحماية' },
  { id:'settings',label:'الإعدادات',hint:'إعدادات التطبيق',to:'/settings',icon:Settings,group:'الإعدادات والحماية' },
  { id:'old',label:'الواجهة القديمة',hint:'كل أدوات الرئيسية السابقة',to:'/legacy-dashboard',icon:LayoutGrid,group:'الإعدادات والحماية' },
  { id:'command',label:'مركز التشغيل',hint:'تنبيهات وإدارة اليوم',to:'/command-center',icon:CalendarDays,group:'الإعدادات والحماية' },
  { id:'about',label:'حول التطبيق',hint:'معلومات التطبيق',to:'/about',icon:FileText,group:'الإعدادات والحماية' },
];
const defaults = ['drivers','equipment','customers','invoices','expenses','trips'];
type Prefs = { favorites: string[]; hidden: string[] };
const initialPrefs = (): Prefs => {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((x:unknown):x is string=>typeof x==='string') : defaults,
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden.filter((x:unknown):x is string=>typeof x==='string') : []
    };
  } catch { return { favorites: defaults, hidden: [] }; }
};
type DriverLite = { id: string | number; name: string; phone?: string; equipment?: string };
function readDrivers(): DriverLite[] {
  try { const rows = JSON.parse(localStorage.getItem(DRIVER_KEY) || '[]'); return Array.isArray(rows) ? rows.filter((x:unknown):x is DriverLite => Boolean(x && typeof x==='object' && 'name' in x)) : []; }
  catch { return []; }
}
export function SimpleHomePage() {
  const navigate = useNavigate();
  const [prefs, setPrefs] = useState<Prefs>(initialPrefs);
  const [search, setSearch] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [drivers, setDrivers] = useState<DriverLite[]>(readDrivers);
  useEffect(() => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(prefs)); } catch (err) { console.warn('Unable to save home preferences',err); } }, [prefs]);
  useEffect(() => { const onFocus=()=>setDrivers(readDrivers()); window.addEventListener('focus',onFocus); return ()=>window.removeEventListener('focus',onFocus); }, []);
  const needle = search.trim().toLocaleLowerCase();
  const filteredTools = useMemo(()=>tools.filter(t=>[t.label,t.hint,t.group].some(x=>x.toLocaleLowerCase().includes(needle))),[needle]);
  const matchedDrivers = useMemo(()=>needle ? drivers.filter(d=>[d.name,d.phone,d.equipment].some(x=>String(x||'').toLocaleLowerCase().includes(needle))).slice(0,12) : [],[drivers,needle]);
  const favorites = tools.filter(t=>prefs.favorites.includes(t.id) && !prefs.hidden.includes(t.id));
  const otherTools = tools.filter(t=>!prefs.hidden.includes(t.id));
  const hiddenTools = tools.filter(t=>prefs.hidden.includes(t.id));
  const setFavorite=(id:string)=>setPrefs(p=>({ ...p, favorites:p.favorites.includes(id)?p.favorites.filter(x=>x!==id):[...p.favorites,id] }));
  const setHidden=(id:string,hide:boolean)=>setPrefs(p=>({ ...p, hidden:hide?[...new Set([...p.hidden,id])]:p.hidden.filter(x=>x!==id) }));
  const page:React.CSSProperties={ minHeight:'100vh',background:'radial-gradient(circle at 85% -5%,#183453 0,#071321 45%,#030914 100%)',color:'#f8fafc',fontFamily:'Tahoma,Arial,sans-serif',padding:'max(22px,env(safe-area-inset-top)) 15px 110px',direction:'rtl',boxSizing:'border-box' };
  const card:React.CSSProperties={background:'linear-gradient(145deg,#122a44,#0a1a2c)',border:'1px solid #2e4760',borderRadius:18,padding:15,boxShadow:'0 7px 22px #0002'};
  const button:React.CSSProperties={border:'1px solid #40546d',borderRadius:13,color:'#ecf2fa',background:'#142940',minHeight:40,padding:'8px 11px',fontWeight:800,cursor:'pointer',fontFamily:'inherit'};
  const toolTile=(tool:Tool)=>{ const Icon=tool.icon; return <div key={tool.id} style={{...card,padding:12,minWidth:0}}>
    <button type="button" onClick={()=>navigate(tool.to)} style={{width:'100%',border:0,background:'transparent',color:'inherit',textAlign:'right',display:'grid',gap:10,cursor:'pointer',fontFamily:'inherit',padding:0}}>
      <span style={{display:'inline-flex',alignItems:'center',justifyContent:'center',width:39,height:39,borderRadius:12,color:'#f3ca70',background:'#eabf631b'}}><Icon size={23}/></span>
      <span style={{fontSize:14,fontWeight:900,lineHeight:1.5}}>{tool.label}</span>
      <span style={{fontSize:11,color:'#9eafc2',lineHeight:1.4}}>{tool.hint}</span>
    </button>
    {editMode && <div style={{display:'flex',gap:5,marginTop:10,flexWrap:'wrap'}}>
      <button type="button" onClick={()=>setFavorite(tool.id)} style={{...button,fontSize:10,minHeight:32,padding:'5px 7px',color:'#eac879'}}><Star size={12} style={{verticalAlign:'middle'}}/> {prefs.favorites.includes(tool.id)?'إزالة المفضلة':'مفضلة'}</button>
      <button type="button" onClick={()=>setHidden(tool.id,true)} style={{...button,fontSize:10,minHeight:32,padding:'5px 7px'}}><EyeOff size={12} style={{verticalAlign:'middle'}}/> إخفاء</button>
    </div>}
  </div> };
  return <main style={page}><div style={{maxWidth:900,margin:'0 auto'}}>
    <header style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,marginBottom:23}}>
      <div><div style={{fontSize:12,fontWeight:900,color:'#f1c571',letterSpacing:1}}>BAKR PRO</div><h1 style={{margin:'6px 0 5px',fontSize:26}}>شغلك كله، بسهولة</h1><div style={{fontSize:12,color:'#a8b9cb'}}>الوصول السريع لحساباتك اليومية</div></div>
      <button type="button" onClick={()=>setEditMode(v=>!v)} style={{...button,color:editMode?'#071727':'#e8c16b',background:editMode?'#edc66e':'#142940'}}><SlidersHorizontal size={17} style={{verticalAlign:'middle',marginLeft:5}}/>{editMode?'إنهاء الترتيب':'تخصيص'}</button>
    </header>
    <div style={{...card,padding:12,borderColor:'#9e7a4166',marginBottom:19}}>
      <div style={{display:'flex',alignItems:'center',gap:9}}><Search size={22} color="#f1c774"/>
      <input aria-label="البحث عن سائق أو أداة" value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث عن سائق، معدة، فاتورة، أداة..." style={{flex:1,minWidth:0,background:'none',border:0,outline:'none',color:'#fff',fontSize:15,fontFamily:'inherit',padding:'10px 0'}}/>
      {search && <button aria-label="مسح البحث" onClick={()=>setSearch('')} type="button" style={{border:0,background:'none',color:'#bdd0e2'}}><X size={20}/></button>}
      </div>
    </div>
    {needle ? <section>
      {matchedDrivers.length>0 && <><h2 style={{fontSize:17,margin:'4px 0 12px'}}>👷 السائقون ({matchedDrivers.length})</h2><div style={{display:'grid',gap:8,marginBottom:18}}>{matchedDrivers.map(d=><button type="button" key={String(d.id)} onClick={()=>navigate('/drivers')} style={{...card,color:'inherit',textAlign:'right',display:'flex',justifyContent:'space-between',alignItems:'center',cursor:'pointer',fontFamily:'inherit'}}><span><strong>{d.name}</strong><small style={{display:'block',marginTop:6,color:'#aabdd1'}}>{d.equipment||'بدون معدة'}{d.phone?` · ${d.phone}`:''}</small></span><ArrowLeft size={18}/></button>)}</div><p style={{fontSize:11,color:'#a7bbcf'}}>يفتح حسابات السائقين. البحث هنا يعرض السائق المطابق لكنه لا يفتح بطاقته الفردية تلقائياً.</p></>}
      <h2 style={{fontSize:17,margin:'15px 0 12px'}}>الأدوات المطابقة</h2>
      <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:10}}>{filteredTools.map(toolTile)}</div>
      {filteredTools.length===0&&matchedDrivers.length===0&&<div style={{...card,color:'#b0c0d0'}}>لا توجد نتائج. جرّب كلمة أخرى.</div>}
    </section> : <>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,margin:'0 0 12px'}}><h2 style={{fontSize:18,margin:0}}>⭐ أدواتك المهمة</h2><span style={{fontSize:11,color:'#97a9ba'}}>{favorites.length} أدوات</span></div>
      <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:11}}>{favorites.map(toolTile)}</div>
      {favorites.length===0 && <div style={{...card,color:'#b0c0d0'}}>ما عندك أدوات مفضلة حالياً. اضغط «تخصيص» ثم «كل الأدوات» لاختيار أدواتك.</div>}
      <div style={{...card,marginTop:19,padding:13}}><button type="button" onClick={()=>setShowAll(v=>!v)} style={{display:'flex',justifyContent:'space-between',alignItems:'center',width:'100%',background:'none',border:0,color:'#f5f6fa',fontFamily:'inherit',fontWeight:900,fontSize:16,cursor:'pointer',padding:0}}><span><LayoutGrid size={19} style={{verticalAlign:'middle',marginLeft:7,color:'#ebc574'}}/> كل الأدوات</span><ChevronDown size={19} style={{transform:showAll?'rotate(180deg)':'none'}}/></button>
        {showAll && <div style={{marginTop:16}}>{['العمل اليومي','أعمال إضافية','الإعدادات والحماية'].map(group=><section key={group} style={{marginBottom:20}}><h3 style={{fontSize:13,color:'#e9c571',margin:'0 0 10px'}}>{group}</h3><div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:9}}>{otherTools.filter(t=>t.group===group).map(toolTile)}</div></section>)}
        <button type="button" onClick={()=>setShowHidden(v=>!v)} style={{...button,width:'100%',fontSize:12}}><Eye size={15} style={{verticalAlign:'middle',marginLeft:5}}/> الأدوات المخفية ({hiddenTools.length})</button>
        {showHidden && <div style={{display:'grid',gap:8,marginTop:10}}>{hiddenTools.map(t=><div key={t.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,padding:'9px 12px',border:'1px solid #344c64',borderRadius:10}}><span style={{fontSize:13}}>{t.label}</span><button type="button" onClick={()=>setHidden(t.id,false)} style={{...button,minHeight:30,fontSize:11}}>إظهار</button></div>)}</div>}
        <button type="button" onClick={()=>{if(window.confirm('استعادة ترتيب الرئيسية الافتراضي؟ لن تتغير حساباتك أو بياناتك.'))setPrefs({favorites:defaults,hidden:[]});}} style={{...button,marginTop:10,width:'100%',fontSize:12}}><RotateCcw size={14} style={{verticalAlign:'middle',marginLeft:5}}/> استعادة الترتيب الافتراضي</button>
        </div>}</div>
      <p style={{textAlign:'center',color:'#71859a',fontSize:11,lineHeight:1.8,margin:'17px 6px'}}>إخفاء الأدوات لا يحذفها ولا يحذف أي بيانات. الواجهة السابقة محفوظة داخل «كل الأدوات».</p>
    </>}
    <nav aria-label="التنقل السريع" style={{position:'fixed',bottom:'calc(env(safe-area-inset-bottom,0px) + 8px)',left:12,right:12,maxWidth:650,margin:'auto',zIndex:1000,display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:5,background:'rgba(10,26,44,.97)',border:'1px solid #36516c',borderRadius:21,padding:9,boxShadow:'0 9px 30px #0009'}}>
      {([{label:'الرئيسية',icon:Home,to:'/'},{label:'السائقون',icon:HardHat,to:'/drivers'},{label:'إضافة',icon:Plus,to:'/add'},{label:'المزيد',icon:LayoutGrid,to:'all'}] as const).map(item=>{const Icon=item.icon;return <button key={item.label} type="button" onClick={()=>item.to==='all'?(setShowAll(true),setSearch(''),window.scrollTo({top:0,behavior:'smooth'})):navigate(item.to)} style={{border:0,borderRadius:13,padding:'8px 0',background:item.to==='/'?'#243b51':'transparent',color:item.to==='/'?'#f4d07e':'#bbcee0',fontFamily:'inherit',fontWeight:800,fontSize:11,display:'grid',justifyItems:'center',gap:5,cursor:'pointer'}}><Icon size={21}/>{item.label}</button>})}
    </nav>
  </div></main>;
}
