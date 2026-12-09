import {useEffect,useRef,useState} from 'react';
import {DRIVER_KEY,USE_DRIVER_IDB,createDriverStore} from './driverStore';
type DriverRow={id:number|string};
export function useDriverRecords<T extends DriverRow>(){
  const [rows,setRows]=useState<T[]>([]);
  const [ready,setReady]=useState(false);
  const [pending,setPending]=useState(0);
  const [error,setError]=useState('');
  const ref=useRef<T[]>([]);
  const loaded=useRef(false),failed=useRef(false),revision=useRef(0),count=useRef(0);
  const queue=useRef<Promise<void>>(Promise.resolve());
  const store=useRef<ReturnType<typeof createDriverStore>|null>(null);
  function database(){return store.current??(store.current=createDriverStore());}
  useEffect(()=>{
    let live=true;
    void(async()=>{
      try{
        let data:T[];
        if(USE_DRIVER_IDB){
          const state=await database().load();
          if(!live)return;
          revision.current=state.revision;data=state.rows as unknown as T[];
        }else{
          const value=JSON.parse(localStorage.getItem(DRIVER_KEY)??'[]');
          if(!Array.isArray(value))throw new Error('بيانات السائقين غير صالحة');
          data=value;
        }
        if(live){ref.current=data;loaded.current=true;setRows(data);setReady(true);}
      }catch(e){if(live){failed.current=true;setError('تعذر تحميل السائقين؛ لم تتغير البيانات: '+String(e));}}
    })();
    return()=>{live=false;loaded.current=false;};
  },[]);
  function update(action:T[]|((old:T[])=>T[])):boolean{
    if(!loaded.current||failed.current)return false;
    const next=typeof action==='function'?action(ref.current):action;
    if(!USE_DRIVER_IDB){
      try{localStorage.setItem(DRIVER_KEY,JSON.stringify(next));ref.current=next;setRows(next);setError('');return true;}
      catch(e){setError('لم يُحفظ التعديل: '+String(e));alert('تعذر حفظ السائق؛ تحقق من المساحة.');return false;}
    }
    const snapshot=structuredClone(next);
    ref.current=next;setRows(next);count.current++;setPending(count.current);
    queue.current=queue.current.then(async()=>{
      if(failed.current)return;
      try{
        const saved=await database().save(snapshot as unknown as Parameters<ReturnType<typeof createDriverStore>['save']>[0],revision.current);
        revision.current=saved.revision;
        window.dispatchEvent(new Event('bakr-pro-drivers-updated'));
        window.dispatchEvent(new Event('bakr-pro-recycle-bin-updated'));
      }catch(e){failed.current=true;setError('تعذر حفظ بعض التعديلات. لا تغلق الصفحة قبل مراجعة البيانات: '+String(e));}
    }).finally(()=>{count.current--;setPending(count.current);});
    return true;
  }
  return {rows,update,ready,pending,error};
}
