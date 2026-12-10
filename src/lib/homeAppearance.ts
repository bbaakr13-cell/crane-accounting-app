const KEY='baakr_pro_ui_preferences_v1';
const colors={
 gold:{light:'#f7d98f',line:'#bda06a',strong:'#d5a24d',selected:'#8d6a36'},
 blue:{light:'#b5d6ff',line:'#6599e0',strong:'#3b82f6',selected:'#244b83'},
 green:{light:'#a7f3d0',line:'#55b997',strong:'#10b981',selected:'#235e50'},
 red:{light:'#ffc4c4',line:'#d87979',strong:'#ef4444',selected:'#7c3339'},
 purple:{light:'#e9caff',line:'#b38bdf',strong:'#a855f7',selected:'#623b8a'},
 silver:{light:'#e2e8f0',line:'#a6b1c2',strong:'#94a3b8',selected:'#536174'}
};
export function readHomeAppearance(){
 let raw:Record<string,unknown>={};
 try{const parsed=JSON.parse(localStorage.getItem(KEY)||'{}');if(parsed&&typeof parsed==='object')raw=parsed;}catch{}
 const accent=typeof raw.accent==='string'&&Object.prototype.hasOwnProperty.call(colors,raw.accent)?raw.accent as keyof typeof colors:'gold';
 const fontScale=typeof raw.fontScale==='number'&&Number.isFinite(raw.fontScale)?Math.min(1.15,Math.max(.9,raw.fontScale)):1;
 return {accent,...colors[accent],amoled:raw.themeMode==='amoled',fontScale};
}
