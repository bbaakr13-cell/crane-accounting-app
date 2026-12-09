import {useState,useEffect} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {Home,Truck,Plus,HardHat,LayoutGrid} from 'lucide-react';
import {QuickControlPanel} from './QuickControlPanel';

const links=[
 {label:'الرئيسية',path:'/',Icon:Home},
 {label:'المعدات',path:'/equipment',Icon:Truck},
 {label:'إضافة',path:'add',Icon:Plus},
 {label:'السائقون',path:'/drivers',Icon:HardHat},
 {label:'الأقسام',path:'/?tools=1',Icon:LayoutGrid}
];
export function BakrBottomNav(){
 const navigate=useNavigate(),location=useLocation();
 const [quick,setQuick]=useState(false);
 useEffect(()=>setQuick(false),[location.pathname,location.search]);
 const more=location.pathname==='/'&&new URLSearchParams(location.search).get('tools')==='1';
 return <>
 <nav dir="rtl" aria-label="التنقل الرئيسي" style={{position:'fixed',bottom:'calc(env(safe-area-inset-bottom,0px) + 8px)',left:8,right:8,maxWidth:620,margin:'0 auto',zIndex:1000,boxSizing:'border-box',border:'1px solid #35475c',borderRadius:20,background:'#0b192b',boxShadow:'0 6px 24px #0008',display:'grid',gridTemplateColumns:'repeat(5,minmax(0,1fr))',gap:3,padding:6}}>
 {links.map(({label,path,Icon})=>{
 const active=path==='/'?location.pathname==='/'&&!more:path==='/?tools=1'?more:location.pathname===path||location.pathname.startsWith(path+'/');
 const add=path==='add';
 return <button key={path} type="button" aria-current={active?'page':undefined} onClick={()=>add?setQuick(true):navigate(path)} style={{display:'flex',flexDirection:'column',justifyContent:'center',alignItems:'center',minWidth:0,minHeight:59,gap:4,border:0,borderRadius:13,background:active?'#d8b46d19':'transparent',color:active||add?'#efd08e':'#c2cfdd',fontFamily:'inherit',fontSize:10,fontWeight:800,cursor:'pointer'}}>
 <span style={{width:36,height:32,display:'grid',placeItems:'center',borderRadius:10,background:add?'#e5bf77':'transparent',color:add?'#142338':'inherit'}}><Icon size={22} strokeWidth={active||add?2.3:1.7}/></span>{label}
 </button>;
 })}
 </nav>
 {quick&&<QuickControlPanel onClose={()=>setQuick(false)} onNavigate={path=>{setQuick(false);navigate(path);}}/>}
 </>;
}
