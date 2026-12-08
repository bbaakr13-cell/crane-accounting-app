import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, SlidersHorizontal, X, Star, LayoutGrid, ArrowLeft, Home, Users, Truck, Receipt, Wallet, CalendarDays, HardHat, Bot, Plus, FileText, Settings, Archive, EyeOff, Eye, ChevronDown, RotateCcw, Sparkles, ChevronLeft } from 'lucide-react';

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
const ARTWORK: Record<string,string> = {
  'drivers': 'tool-drivers',
  'equipment': 'tool-equipment',
  'customers': 'tool-customers',
  'invoices': 'tool-invoices',
  'expenses': 'tool-expenses',
  'trips': 'tool-trips',
  'ai': 'tool-ai',
  'quote': 'tool-quote',
  'reports': 'tool-reports',
  'transactions': 'tool-transactions',
  'monthly': 'tool-monthly',
  'workInvoice': 'tool-workInvoice',
  'rentalInvoice': 'tool-rentalInvoice',
  'qualify': 'tool-qualify',
  'equipmentDocs': 'tool-equipmentDocs',
  'receivables': 'tool-receivables',
  'reminders': 'tool-reminders',
  'withdrawals': 'tool-withdrawals',
  'opportunities': 'tool-opportunities',
  'radar': 'tool-radar',
  'partners': 'tool-partners',
  'marketing': 'tool-marketing',
  'whatsapp': 'tool-whatsapp',
  'calculator': 'tool-calculator',
  'dailyCalculator': 'tool-dailyCalculator',
  'expensesGeneral': 'tool-expensesGeneral',
  'backup': 'tool-backup',
  'recycle': 'tool-recycle',
  'settings': 'tool-settings',
  'old': 'tool-old',
  'command': 'tool-command',
  'about': 'tool-about',
};
const defaults = ['drivers','equipment','customers','invoices','expenses','trips'];
type Prefs = { favorites: string[]; hidden: string[]; order: string[]; large: string[] };
const toolIds = tools.map(t => t.id);
const normalizeIds = (value: unknown): string[] => Array.isArray(value) ? Array.from(new Set(value.filter((id): id is string => typeof id === 'string' && toolIds.includes(id)))) : [];
const orderTools = (items: Tool[], order: string[]) => items.slice().sort((a,b) => { const ai=order.indexOf(a.id); const bi=order.indexOf(b.id); return (ai<0?10000+toolIds.indexOf(a.id):ai)-(bi<0?10000+toolIds.indexOf(b.id):bi); });
const initialPrefs = (): Prefs => {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return {
      favorites: Array.isArray(parsed.favorites) ? normalizeIds(parsed.favorites) : defaults,
      hidden: normalizeIds(parsed.hidden),
      order: [...normalizeIds(parsed.order), ...toolIds.filter(x => !normalizeIds(parsed.order).includes(x))],
      large: normalizeIds(parsed.large)
    };
  } catch { return { favorites: defaults, hidden: [], order: toolIds, large: [] }; }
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
  const [showCustomize, setShowCustomize] = useState(false);
  const [activeDrag, setActiveDrag] = useState<string | null>(null);
  const touchDrag = React.useRef<{id:string; at:number}|null>(null);
  const [drivers, setDrivers] = useState<DriverLite[]>(readDrivers);

  useEffect(() => {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(prefs)); }
    catch (error) { console.warn('تعذر حفظ خيارات الرئيسية', error); }
  }, [prefs]);
  useEffect(() => {
    const refresh = () => setDrivers(readDrivers());
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('pageshow', refresh); };
  }, []);

  const needle = search.trim().toLocaleLowerCase();
  const filteredTools = useMemo(() => tools.filter(t => [t.label,t.hint,t.group].some(v => v.toLocaleLowerCase().includes(needle))), [needle]);
  const matchedDrivers = useMemo(() => needle ? drivers.filter(d => [d.name,d.phone,d.equipment].some(v => String(v || '').toLocaleLowerCase().includes(needle))).slice(0,20) : [], [drivers,needle]);
  const favorites = orderTools(tools.filter(t => prefs.favorites.includes(t.id) && !prefs.hidden.includes(t.id)), prefs.order);
  const visibleTools = orderTools(tools.filter(t => !prefs.hidden.includes(t.id)), prefs.order);
  const hiddenTools = orderTools(tools.filter(t => prefs.hidden.includes(t.id)), prefs.order);
  const moveTool = (id:string, delta:number, onlyFavorites=false) => setPrefs(p => {
    const ordered = orderTools(tools, p.order).map(t => t.id);
    const allowed = ordered.filter(k => !onlyFavorites || (p.favorites.includes(k) && !p.hidden.includes(k)));
    const index = allowed.indexOf(id), target = allowed[index+delta];
    if (index < 0 || !target) return p;
    const from = ordered.indexOf(id), to = ordered.indexOf(target);
    [ordered[from],ordered[to]]=[ordered[to],ordered[from]];
    return {...p,order:ordered};
  });
  const putBefore = (source:string,target:string) => setPrefs(p => {
    if (source===target || !toolIds.includes(source) || !toolIds.includes(target)) return p;
    const ordered=orderTools(tools,p.order).map(t=>t.id).filter(id=>id!==source);
    ordered.splice(ordered.indexOf(target),0,source);
    return {...p,order:ordered};
  });
  const setSize = (id:string) => setPrefs(p=>({...p,large:p.large.includes(id)?p.large.filter(x=>x!==id):[...p.large,id]}));
  const setFavorite = (id:string) => setPrefs(p => ({ ...p, favorites:p.favorites.includes(id) ? p.favorites.filter(x => x !== id) : [...p.favorites,id] }));
  const setHidden = (id:string, hide:boolean) => setPrefs(p => ({ ...p, hidden:hide ? [...new Set([...p.hidden,id])] : p.hidden.filter(x=>x!==id) }));
  const jumpToTools = () => { setSearch(''); setShowAll(true); window.setTimeout(()=>document.getElementById('bakr-all-tools')?.scrollIntoView({behavior:'smooth',block:'start'}),60); };

  const page:React.CSSProperties = {minHeight:'100vh',color:'#fff',background:'radial-gradient(ellipse at 30% -10%,#1c466c 0%,#081b31 32%,#030d1b 90%)',fontFamily:'Tahoma,Arial,sans-serif',padding:'14px 12px calc(env(safe-area-inset-bottom,0px) + 118px)',boxSizing:'border-box',direction:'rtl'};
  const button:React.CSSProperties={background:'linear-gradient(140deg,#173452,#0b2038)',color:'#edd49d',border:'1px solid rgba(227,177,80,.42)',borderRadius:13,padding:'10px 13px',fontWeight:900,cursor:'pointer',fontFamily:'inherit',minHeight:44};
  const smallAction:React.CSSProperties={...button,fontSize:11,padding:'6px 9px',minHeight:34};
  const card:React.CSSProperties={border:'1px solid rgba(227,183,93,.38)',background:'linear-gradient(151deg,#123b60,#07172a 90%)',boxShadow:'0 9px 18px rgba(0,0,0,.31),inset 0 1px rgba(255,255,255,.12)',borderRadius:21};
  const toolTile = (tool:Tool, favoriteList=false) => {
    const Icon = tool.icon;
    const artwork=ARTWORK[tool.id];
    return <div key={tool.id} data-bakr-tool={tool.id} draggable={editMode} onDragStart={e=>{if(!editMode)return; e.dataTransfer.setData('text/plain',tool.id);setActiveDrag(tool.id);}} onDragOver={e=>{if(editMode)e.preventDefault();}} onDrop={e=>{if(!editMode)return;e.preventDefault();const from=e.dataTransfer.getData('text/plain')||activeDrag;if(from)putBefore(from,tool.id);setActiveDrag(null);}} onDragEnd={()=>setActiveDrag(null)} style={{...card,minWidth:0,padding:'11px 8px 12px',overflow:'hidden',position:'relative',gridColumn:prefs.large.includes(tool.id)?'span 2':undefined,borderColor:activeDrag===tool.id?'#ffe6a8':'rgba(227,183,93,.38)'}}>
      {editMode && <div onTouchStart={e=>{touchDrag.current={id:tool.id,at:Date.now()};}} onTouchEnd={e=>{const first=e.changedTouches[0];const target=first?document.elementFromPoint(first.clientX,first.clientY)?.closest('[data-bakr-tool]')?.getAttribute('data-bakr-tool'):null;if(touchDrag.current?.id===tool.id && Date.now()-touchDrag.current.at>350 && target){putBefore(tool.id,target);}touchDrag.current=null;}} style={{touchAction:'none',background:'#192e49',color:'#f8d88e',borderRadius:10,padding:'8px',textAlign:'center',fontSize:12,marginBottom:8,cursor:'grab',userSelect:'none'}}>☰ اضغط مطولاً واسحب لترتيب الخانة</div>}
      <button type="button" onClick={()=>{if(!editMode)navigate(tool.to)}} style={{border:0,background:'transparent',width:'100%',cursor:'pointer',fontFamily:'inherit',color:'#fff',display:'flex',flexDirection:'column',alignItems:'center',gap:5,padding:0,minHeight:176}}>
        {artwork ? <img src={`/icons/bakr-v3/${artwork}.webp`} alt="" loading="lazy" style={{width:'100%',maxWidth:175,height:120,objectFit:'cover',borderRadius:13,boxShadow:'0 7px 16px #0008',border:'1px solid #d1a45869'}}/> :
          <span style={{display:'grid',placeItems:'center',width:'100%',maxWidth:175,height:108,borderRadius:14,background:'linear-gradient(145deg,#224d78,#0a2039)',color:'#ebc47b'}}><Icon size={48}/></span>}
        <strong style={{fontSize:14,lineHeight:1.45,textAlign:'center',padding:'0 3px'}}>{tool.label}</strong>
        <span style={{fontSize:10,lineHeight:1.45,color:'#b6c8d9',textAlign:'center'}}>{tool.hint}</span>
      </button>
      {editMode && <div style={{display:'flex',justifyContent:'center',flexWrap:'wrap',gap:5,marginTop:9}}>
        <button type="button" style={smallAction} onClick={()=>setFavorite(tool.id)}><Star size={12} style={{verticalAlign:'middle'}}/> {prefs.favorites.includes(tool.id)?'إزالة':'مفضلة'}</button>
        <button type="button" style={smallAction} onClick={()=>setHidden(tool.id,true)}><EyeOff size={12} style={{verticalAlign:'middle'}}/> إخفاء</button>
        <button type="button" style={smallAction} onClick={()=>setSize(tool.id)}>{prefs.large.includes(tool.id)?'تصغير':'تكبير'}</button>
        <button type="button" aria-label="تحريك للأمام" style={smallAction} onClick={()=>moveTool(tool.id,-1,favoriteList)}>→</button>
        <button type="button" aria-label="تحريك للخلف" style={smallAction} onClick={()=>moveTool(tool.id,1,favoriteList)}>←</button>
      </div>}
    </div>;
  };

  return <main style={page}><div style={{maxWidth:900,margin:'0 auto'}}>
    <header style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,marginBottom:12}}>
      <div>
        <div style={{color:'#ffda82',fontWeight:950,letterSpacing:'2px',fontSize:22}}>BAKR <span style={{color:'#fff'}}>PRO</span></div>
        <div style={{fontSize:11,color:'#b6ccdc',marginTop:3}}>إدارة الكرينات والمعدات</div>
      </div>
      <div style={{display:'flex',gap:7}}>
        <button type="button" aria-label="التخصيص" onClick={()=>{setEditMode(v=>!v);setShowCustomize(v=>!v)}} style={{...button,padding:9,minHeight:42,display:'flex',alignItems:'center',gap:5}}><SlidersHorizontal size={19}/><span style={{fontSize:11}}>{editMode?'تم':'تخصيص'}</span></button>
        <button type="button" aria-label="الإعدادات" onClick={()=>navigate('/settings')} style={{...button,padding:10,minHeight:42}}><Settings size={19}/></button>
      </div>
    </header>
    <div style={{...card,height:160,position:'relative',overflow:'hidden',borderColor:'#d5a452bb',marginBottom:16,background:'#081d35'}}>
      <img src="/icons/bakr-v3/crane-hero.jpg" alt="كرين ساني" style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'cover',objectPosition:'center'}}/>
      <div style={{position:'absolute',inset:0,background:'linear-gradient(90deg,rgba(3,14,29,.1),rgba(3,14,29,.5) 43%,rgba(3,14,29,.98) 100%)'}}/>
      <div style={{position:'relative',height:'100%',padding:'22px 17px',display:'flex',flexDirection:'column',justifyContent:'center',maxWidth:'60%',boxSizing:'border-box'}}>
        <span style={{fontSize:11,color:'#e8bc65',fontWeight:900}}>✦ مركز إدارة أعمالك</span>
        <strong style={{fontSize:21,lineHeight:1.45,marginTop:7,textShadow:'0 2px 10px #000c'}}>شغلك كله<br/>في مكان واحد</strong>
        <span style={{fontSize:10,color:'#c9d9e7',marginTop:8}}>وصول أسرع • تنظيم أفضل</span>
      </div>
    </div>
    <div style={{display:'flex',gap:9,alignItems:'center',background:'linear-gradient(150deg,#102d4a,#06182b)',border:'1.5px solid #dbac55',borderRadius:18,marginBottom:20,padding:'7px 12px',boxShadow:'0 5px 20px #0005'}}>
      <Search color="#f5ca76" size={23}/>
      <input value={search} onChange={e=>setSearch(e.target.value)} aria-label="بحث عن سائق أو أداة" placeholder="ابحث عن سائق، معدة، فاتورة..." style={{border:0,outline:'none',background:'transparent',color:'#fff',fontFamily:'inherit',fontSize:14,flex:1,minWidth:0,padding:'12px 0'}}/>
      {search && <button type="button" aria-label="مسح البحث" onClick={()=>setSearch('')} style={{border:0,background:'transparent',color:'#e0c58a'}}><X size={19}/></button>}
    </div>

    {showCustomize && <section style={{...card,padding:13,marginBottom:15,borderColor:'#f5c669'}}>
      <div style={{fontSize:15,fontWeight:900,color:'#f5d287'}}>✦ تخصيص وترتيب الواجهة</div>
      <p style={{fontSize:12,lineHeight:1.9,color:'#c7d8e9'}}>اسحب الخانة من المقبض، أو استخدم الأسهم لتغيير مكانها. اختر تكبير أو تصغير، وأضف للمفضلة أو أخفِ أي أداة. التغييرات محفوظة تلقائياً على هذا الجهاز.</p>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        <button type="button" style={smallAction} onClick={()=>{setShowAll(true);document.getElementById('bakr-all-tools')?.scrollIntoView({behavior:'smooth'});}}>ترتيب كل التطبيقات</button>
        <button type="button" style={smallAction} onClick={()=>{setShowAll(true);setShowHidden(true)}}>إدارة المخفية</button>
        <button type="button" style={smallAction} onClick={()=>{if(window.confirm('إعادة إعدادات ترتيب الواجهة إلى الافتراضي؟ لن تتأثر حساباتك.'))setPrefs({favorites:defaults,hidden:[],order:toolIds,large:[]})}}>استعادة الافتراضي</button>
      </div>
    </section>}
    {needle ? <section>
      {matchedDrivers.length>0 && <><h2 style={{fontSize:16,color:'#efce8b'}}>السائقون ({matchedDrivers.length})</h2><div style={{display:'grid',gap:8}}>{matchedDrivers.map(d=><button type="button" key={String(d.id)} style={{...card,color:'#fff',padding:13,fontFamily:'inherit',textAlign:'right',display:'flex',justifyContent:'space-between',alignItems:'center'}} onClick={()=>navigate('/drivers')}><span><b>{d.name}</b><small style={{display:'block',color:'#b8c8d8',marginTop:5}}>{d.equipment||'بدون معدة'} · {d.phone||'بدون رقم'}</small></span><ChevronLeft size={19}/></button>)}</div><p style={{color:'#b6c6d6',fontSize:11}}>الضغط يفتح حسابات السائقين؛ الانتقال إلى السائق المحدد غير متوفر بعد.</p></>}
      <h2 style={{fontSize:16,color:'#efce8b',marginTop:16}}>الأدوات المطابقة</h2>
      <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:11}}>{filteredTools.map(toolTile)}</div>
      {!filteredTools.length&&!matchedDrivers.length&&<div style={{...card,padding:16,color:'#b9cfe0'}}>لا توجد نتائج مطابقة.</div>}
    </section> : <>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:12}}><h2 style={{fontSize:18,margin:0,color:'#fff'}}>⭐ أدواتك الأساسية</h2><span style={{fontSize:11,color:'#e2bc75'}}>{favorites.length} أدوات {editMode?'· وضع الترتيب':''}</span></div>
      <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:11}}>{favorites.map(t=>toolTile(t,true))}</div>
      {!favorites.length&&<p style={{...card,padding:15}}>لا توجد مفضلة. افتح «كل الأدوات» وخصّص الصفحة من الأعلى.</p>}
      <div id="bakr-all-tools" style={{...card,marginTop:20,padding:14,scrollMarginTop:20}}>
        <button type="button" onClick={()=>setShowAll(v=>!v)} style={{display:'flex',justifyContent:'space-between',alignItems:'center',background:'transparent',border:0,color:'#f8d993',width:'100%',fontFamily:'inherit',fontSize:16,fontWeight:900,cursor:'pointer'}}><span><LayoutGrid size={19} style={{verticalAlign:'middle',marginLeft:8}}/>جميع التطبيقات والأدوات</span><ChevronDown size={20} style={{transform:showAll?'rotate(180deg)':'none'}}/></button>
        {showAll && <div style={{marginTop:17}}>
          {['العمل اليومي','أعمال إضافية','الإعدادات والحماية'].map(group=><section key={group} style={{marginBottom:22}}><h3 style={{fontSize:13,color:'#e9c777'}}>{group}</h3><div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:10}}>{visibleTools.filter(t=>t.group===group && !prefs.favorites.includes(t.id)).map(t=>toolTile(t,false))}</div></section>)}
          <button type="button" onClick={()=>setShowHidden(v=>!v)} style={{...button,width:'100%'}}><Eye size={15} style={{verticalAlign:'middle',marginLeft:6}}/> الأدوات المخفية ({hiddenTools.length})</button>
          {showHidden&&<div style={{marginTop:10,display:'grid',gap:8}}>{hiddenTools.map(t=><div key={t.id} style={{display:'flex',justifyContent:'space-between',gap:8,alignItems:'center',border:'1px solid #375273',borderRadius:12,padding:8}}><span style={{fontSize:12}}>{t.label}</span><button type="button" onClick={()=>setHidden(t.id,false)} style={smallAction}>إظهار</button></div>)}</div>}
          <button type="button" onClick={()=>{if(window.confirm('استعادة الأدوات الافتراضية؟ لن تتغير البيانات المالية.')) setPrefs({favorites:defaults,hidden:[],order:toolIds,large:[]});}} style={{...button,width:'100%',marginTop:10}}><RotateCcw size={15} style={{verticalAlign:'middle',marginLeft:6}}/> استعادة الترتيب</button>
        </div>}
      </div>
      <p style={{fontSize:11,color:'#91a8bb',lineHeight:1.9,textAlign:'center'}}>إخفاء الأداة لا يحذفها ولا يمس حساباتك، ويمكن استعادتها في أي وقت.</p>
    </>}
    <nav aria-label="التنقل الرئيسي" style={{position:'fixed',left:10,right:10,bottom:'calc(env(safe-area-inset-bottom,0px) + 8px)',maxWidth:670,margin:'0 auto',zIndex:1000,display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:4,border:'1px solid #c99c52',borderRadius:22,background:'linear-gradient(155deg,rgba(13,43,69,.98),rgba(3,16,30,.99))',boxShadow:'0 7px 25px #000b',padding:8}}>
      {([{label:'الرئيسية',icon:Home,to:'/'},{label:'السائقون',icon:HardHat,to:'/drivers'},{label:'إضافة',icon:Plus,to:'/add'},{label:'العملاء',icon:Users,to:'/customers'},{label:'المزيد',icon:LayoutGrid,to:'more'}] as const).map(item=>{const Icon=item.icon;return <button key={item.label} type="button" onClick={()=>item.to==='more'?jumpToTools():navigate(item.to)} style={{border:'none',borderRadius:12,padding:'8px 0',color:item.to==='/'?'#ffe4a5':'#c6d5e3',background:item.to==='/'?'linear-gradient(155deg,#7b521d,#3d2b16)':'transparent',display:'grid',placeItems:'center',gap:5,fontFamily:'inherit',fontSize:10,fontWeight:900,cursor:'pointer'}}><Icon size={22}/>{item.label}</button>})}
    </nav>
  </div></main>;
}
