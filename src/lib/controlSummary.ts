// Read-only control summary. Keep overlapping ledgers separate.
export type WorkRow={date:string;work_amount:number;remaining_amount:number};
export type AmountRow={date:string;amount:number};
export type TripRow={date:string;mode:string;price:number;paid:number;expenseAmount:number};
export type FleetRow={status:string};
export function localDay(date=new Date()){
 return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
export function numberValue(value:unknown){
 if(value===null||value===undefined||value===''||(typeof value!=='number'&&typeof value!=='string'))throw Error('مبلغ مفقود أو غير صالح');
 const n=Number(value);if(!Number.isFinite(n))throw Error('مبلغ غير صالح');return n;
}
function sum<T>(rows:T[],get:(row:T)=>unknown){
 const n=rows.reduce((total,row)=>total+numberValue(get(row)),0);
 if(!Number.isFinite(n))throw Error('إجمالي غير صالح');return n;
}
export function summarizeWork(jobs:WorkRow[],expenses:AmountRow[],payments:AmountRow[],day:string){
 const daily=jobs.filter(r=>r.date===day);
 return {receivables:sum(jobs,r=>Math.max(0,numberValue(r.remaining_amount))),jobValue:sum(daily,r=>r.work_amount),expense:sum(expenses.filter(r=>r.date===day),r=>r.amount),payments:sum(payments.filter(r=>r.date===day),r=>r.amount),jobs:daily.length};
}
export function summarizeTrips(rows:TripRow[],day:string){
 const daily=rows.filter(r=>r.date===day);
 return {trips:daily.filter(r=>r.mode==='trip').length,days:daily.filter(r=>r.mode==='daily').length,value:sum(daily,r=>r.price),received:sum(daily,r=>r.paid),expense:sum(daily,r=>r.expenseAmount)};
}
export function summarizeFleet(rows:FleetRow[]){
 return {total:rows.length,active:rows.filter(r=>r.status==='active').length,idle:rows.filter(r=>r.status==='idle').length,maintenance:rows.filter(r=>r.status==='maintenance').length,unknown:rows.filter(r=>!['active','idle','maintenance'].includes(r.status)).length};
}
