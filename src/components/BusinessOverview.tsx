import {useEffect,useState} from 'react';
import {Wallet,Receipt,TrendingUp,RefreshCw,ChevronLeft} from 'lucide-react';
import {supabase} from '@/lib/supabase';

type Totals={income:number;expenses:number;remaining:number};
const format=(n:number)=>new Intl.NumberFormat('ar-SA',{maximumFractionDigits:2}).format(n);
function amount(value:unknown){
  if(value===null||value===undefined||value==='')return 0;
  const n=Number(value);
  if(!Number.isFinite(n))throw new Error('قيمة مالية غير صالحة');
  return n;
}
export default function BusinessOverview({openReports}:{openReports:()=>void}){
  const [totals,setTotals]=useState<Totals|null>(null);
  const [error,setError]=useState(false);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true;
    setError(false);setTotals(null);
    void(async()=>{
      try{
        const [jobs,expenses]=await Promise.all([supabase.from('jobs').select('work_amount,remaining_amount'),supabase.from('expenses').select('amount')]);
        if(jobs.error||expenses.error||!Array.isArray(jobs.data)||!Array.isArray(expenses.data))throw new Error('تعذر قراءة الحسابات');
        const result:Totals={income:0,expenses:0,remaining:0};
        for(const row of jobs.data){result.income+=amount(row.work_amount);result.remaining+=amount(row.remaining_amount);}
        for(const row of expenses.data)result.expenses+=amount(row.amount);
        if(Object.values(result).some(v=>!Number.isFinite(v)))throw new Error('تعذر جمع الحسابات');
        if(active)setTotals(result);
      }catch(e){console.warn('Business overview',e);if(active)setError(true);}
    })();
    return()=>{active=false;};
  },[refresh]);
  const metrics=totals?[
    {label:'قيمة الأعمال',value:totals.income,Icon:Receipt,color:'#f0d49b'},
    {label:'المصروفات المسجلة',value:totals.expenses,Icon:Wallet,color:'#f3a5a5'},
    {label:'مستحقات الأعمال',value:totals.remaining,Icon:Wallet,color:'#9ecff7'},
    {label:'الفرق بعد المصروفات',value:totals.income-totals.expenses,Icon:TrendingUp,color:totals.income>=totals.expenses?'#91dec0':'#f3a5a5'}
  ]:[];
  return <section dir="rtl" style={{border:'1px solid #b7965860',borderRadius:22,padding:15,marginBottom:16,background:'linear-gradient(150deg,#122b43,#0a1929)',boxShadow:'0 8px 24px #0003'}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,marginBottom:13}}>
      <div><div style={{fontSize:10,color:'#d7bc82',letterSpacing:1}}>BAKR PRO · OVERVIEW</div><strong style={{display:'block',fontSize:19,marginTop:5,color:'#fff'}}>نظرة على حسابات الأعمال</strong></div>
      <button type="button" aria-label="تحديث الحسابات" onClick={()=>setRefresh(x=>x+1)} style={{background:'#172f45',border:'1px solid #c4a26955',borderRadius:12,color:'#e8ca8f',padding:10}}><RefreshCw size={19}/></button>
    </div>
    {error?<p role="alert" style={{fontSize:13,color:'#f5b3b3'}}>تعذرت قراءة الحسابات. اضغط تحديث لإعادة المحاولة.</p>:!totals?<p role="status" style={{fontSize:13,color:'#b9c8d9'}}>جاري قراءة الحسابات المحفوظة…</p>:<div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:9}}>
      {metrics.map(({label,value,Icon,color})=><div key={label} style={{border:'1px solid #a9c1d31c',borderRadius:15,background:'#0716259c',padding:12,minWidth:0}}>
        <div style={{display:'flex',alignItems:'center',gap:6,color:'#b7c8d7',fontSize:11}}><Icon size={16} color={color}/>{label}</div>
        <strong style={{display:'block',fontSize:20,marginTop:8,overflowWrap:'anywhere',fontVariantNumeric:'tabular-nums',color}}>{format(value)} <small style={{fontSize:10}}>ر.س</small></strong>
      </div>)}
    </div>}
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,marginTop:13}}>
      <small style={{color:'#a5b7c9',fontSize:10,lineHeight:1.6}}>جميع الفترات · سجلات الأعمال والمصاريف العامة فقط</small>
      <button type="button" onClick={openReports} style={{display:'flex',alignItems:'center',gap:4,color:'#edcd91',background:'transparent',border:0,fontSize:12,fontWeight:700,whiteSpace:'nowrap'}}>التقارير <ChevronLeft size={16}/></button>
    </div>
  </section>;
}
