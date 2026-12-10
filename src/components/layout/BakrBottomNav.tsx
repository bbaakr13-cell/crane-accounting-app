import {readHomeAppearance} from '@/lib/homeAppearance';
import {useLocation,useNavigate} from 'react-router-dom';
import {Home,Truck,LayoutDashboard,HardHat,LayoutGrid} from 'lucide-react';

const links=[
 {label:'الرئيسية',path:'/',Icon:Home},
 {label:'المعدات',path:'/equipment',Icon:Truck},
 {label:'التحكم',path:'/control',Icon:LayoutDashboard},
 {label:'السائقون',path:'/drivers',Icon:HardHat},
 {label:'الأقسام',path:'/?tools=1',Icon:LayoutGrid}
];
export function BakrBottomNav(){
 const navigate=useNavigate(),location=useLocation();
 const appearance=readHomeAppearance();
 const more=location.pathname==='/'&&new URLSearchParams(location.search).get('tools')==='1';
 return <>
 <nav dir="rtl" aria-label="التنقل الرئيسي" style={{position:'fixed',bottom:'calc(env(safe-area-inset-bottom,0px) + 8px)',left:8,right:8,maxWidth:620,margin:'0 auto',zIndex:1000,boxSizing:'border-box',border:`1px solid ${appearance.line}`,borderRadius:18,background:appearance.amoled?'#080808':'linear-gradient(150deg,#20374a,#081522 65%)',boxShadow:'0 6px 24px #0009,inset 0 1px 0 #f7dfa34d',display:'grid',gridTemplateColumns:'repeat(5,minmax(0,1fr))',gap:3,padding:6}}>
 {links.map(({label,path,Icon})=>{
 const active=path==='/'?location.pathname==='/'&&!more:path==='/?tools=1'?more:location.pathname===path||location.pathname.startsWith(path+'/');
 const add=path==='/control';
 return <button key={path} type="button" aria-current={active?'page':undefined} onClick={()=>navigate(path)} style={{display:'flex',flexDirection:'column',justifyContent:'center',alignItems:'center',minWidth:0,minHeight:54,gap:3,border:active?`1px solid ${appearance.line}`:'1px solid transparent',borderRadius:12,background:active?`linear-gradient(145deg,${appearance.selected},#101722)`:'transparent',color:active||add?appearance.light:'#e2e9f0',fontFamily:appearance.fontFamily,fontSize:10*appearance.fontScale,fontWeight:800,cursor:'pointer'}}>
 <span style={{width:36,height:34,display:'grid',placeItems:'center',borderRadius:add?18:10,background:add?`linear-gradient(145deg,${appearance.light},${appearance.strong})`:'transparent',color:add?'#142338':'inherit',boxShadow:add?'0 2px 10px #d5a24d44':undefined}}><Icon size={22} strokeWidth={active||add?2.3:1.7}/></span>{label}
 </button>;
 })}
 </nav>
 </>;
}
