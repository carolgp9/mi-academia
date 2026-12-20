"use client";
import {useEffect,useRef} from "react";
type Mark={date:string,total:number,correct:number,topic:string,grade?:number,mock?:boolean,seconds?:number};
const dailyDate=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
function localRead<T>(k:string,empty:T):T{try{return JSON.parse(localStorage.getItem(k)||"null")??empty}catch{return empty}}
function localWrite(k:string,v:unknown){try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}
function studyClock(id:string,active:()=>boolean){
 let last=Date.now(),touch=last;
 const wake=()=>{touch=Date.now()};
 const events=["pointerdown","keydown","scroll","focus","pageshow"];
 events.forEach(e=>window.addEventListener(e,wake,true));
 const tick=()=>{const t=Date.now(),dt=t-last;last=t;
 if(!id||document.hidden||!document.hasFocus()||!active()||t-touch>120000||dt<=0||dt>10000)return;
 const key="study-ms:"+id+":"+dailyDate();localWrite(key,Number(localRead(key,0))+dt)};
 const timer=setInterval(tick,4000);
 return ()=>{clearInterval(timer);tick();events.forEach(e=>window.removeEventListener(e,wake,true))}
}
type Due<T>={q:T,due:string,step:number};
function dueRows<T>(id:string){return localRead<Record<string,Due<T>>>("agenda:"+id,{})}
function studyDue<T>(id:string):T[]{return !id?[]:Object.values(dueRows<T>(id)).filter(a=>a.due<=dailyDate()).sort((a,b)=>a.due.localeCompare(b.due)).map(a=>a.q)}
function gradeDue<T>(id:string,items:T[],key:(q:T)=>string,correct:(q:T,i:number)=>boolean){
 if(!id)return;
 const data=dueRows<T>(id),days=[1,3,7,15,30];
 items.forEach((q,i)=>{const k="q:"+key(q),prev=data[k],ok=correct(q,i);
 if(ok&&(!prev||prev.due>dailyDate()))return;
 const step=ok?prev.step+1:0;
 if(step===days.length){delete data[k];return}
 const d=new Date();d.setDate(d.getDate()+days[step]);data[k]={step,q,due:dailyDate(d)}
 });
 if(!localWrite("agenda:"+id,data))alert("No hay espacio para actualizar los repasos de este dispositivo.")
}
function studyTheme(id:string){
 const enabled=!!id&&localRead("study-dark:"+id,false);
 document.documentElement.classList.toggle("studyNight",enabled);
 let tag=document.getElementById("study-css");
 if(!tag){tag=document.createElement("style");tag.id="study-css";document.head.append(tag)}
 tag.textContent=`
 .studyNight,.studyNight body,.studyNight main,.studyNight .shell{background:#101827!important;color:#e4edf8!important}
 .studyNight body :is(article,aside,section,details,header,nav,.panel,.module-card,.card,.stat,.stats>div,.question,.hero,.campusMenu,.tile,.answer,.test,.studyPlan,.luciaIntro,.studyDesk,.option,.streetGreeting,.heading){background:#19283b!important;color:#ebf3ff!important;border-color:#46566b!important;box-shadow:none!important}
 .studyNight body :is(h1,h2,h3,h4,label,p,b,strong,small,summary,.muted,.topic,.line,li,span,a){color:#e6effc!important}
 .studyNight body :is(input,textarea,select,button):not(.leaflet-control button){background:#253e56!important;color:#eff7ff!important;border-color:#6e879e!important}
 .studyNight body button:is(.active,.primary,[aria-pressed=true],.selected){background:#135e67!important;outline:2px solid #6fdfce}
 .studyNight body :is(.correct,.good,.ok){background:#145a47!important}
 .studyNight body :is(.wrong,.bad,.incorrect){background:#7b3246!important}
 .studyNight body :is(.leaflet-container,.leaflet-container *){color:revert!important}

.studyNight body :is(.right,.correct,.ok,.good,button[style*="220, 252, 231"],button[style*="209, 250, 229"]){background:#145a47!important;outline:2px solid #66dbb7}
.studyNight body :is(.wrong,.incorrect,.bad,button[style*="254, 226, 226"]){background:#7b3246!important;outline:2px solid #fb879a}
.studyNight body button.chosen{outline:2px solid #8bc6ff}
.studyNight body .campusMenu small{color:#e6effc!important}
.studyNight body .leaflet-container :is(span,a){color:#17334b!important}
 .studyDesk{font:13px/1.45 system-ui;color:#203a56;background:#f1f7fc;border:1px solid #d6e4ee;border-radius:12px;padding:8px 12px;margin:6px 0;min-width:0;overflow-wrap:anywhere}
 .studyDesk summary{cursor:pointer;font-weight:700}
 .studyDesk .deskgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,165px),1fr));gap:7px;margin:8px 0}
 .studyDesk .deskgrid>div{border:1px solid #9db4cc65;border-radius:9px;padding:8px}
 .studyDesk label{display:grid;gap:4px;font-size:13px;margin:0}
 .studyDesk :is(input,select,button){min-width:0;width:100%;margin:0;padding:8px;border:1px solid #8daabd;border-radius:8px;font:inherit;box-sizing:border-box}
 .studyDesk button{background:#11625f;color:white;cursor:pointer}
 .studyDesk p{font-size:13px;margin:6px 0}
 .studyDesk progress{display:block;width:100%;height:8px;accent-color:#147d73}
 `
}
function studyDesk(root:HTMLElement,id:string,rows:Mark[],night=true){
 if(!id)return;
 if(night)studyTheme(id);
 const k="study-plan:"+id,config=localRead(k,{date:"",goal:30,unit:"preguntas"});
 const wasOpen=root.querySelector("details")?.open;
 root.replaceChildren();
 function node<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,txt="",cls=""){const el=document.createElement(tag);el.textContent=txt;el.className=cls;parent.appendChild(el);return el}
 const box=node(root,"details","","studyDesk");box.open=!!wasOpen;
 const today=dailyDate(),dateAt=(n:number)=>{const d=new Date();d.setDate(d.getDate()-n);return dailyDate(d)};
 const data=rows.filter(r=>r.total>0&&r.date<=today).sort((a,b)=>a.date.localeCompare(b.date));
 const daily=new Map<string,number>(),topics=new Map<string,Mark[]>();let total=0;
 for(const r of data){daily.set(r.date,(daily.get(r.date)||0)+r.total);total+=r.total;const group=topics.get(r.topic)||[];group.push(r);topics.set(r.topic,group)}
 const week=(i:number)=>data.filter(r=>r.date>=dateAt(i+6)&&r.date<=dateAt(i));
 const rate=(rs:Mark[])=>rs.reduce((a,r)=>a+r.correct,0)/Math.max(1,rs.reduce((a,r)=>a+r.total,0));
 const pct=(n:number)=>Math.round(n*100)+"%";
 const minutes=(i:number)=>Number(localRead("study-ms:"+id+":"+dateAt(i),0))/60000;
 const current=config.unit==="minutos"?Math.floor(minutes(0)):daily.get(today)||0;
 const remaining=Math.max(0,config.goal-current);
 const countdown=config.date?Math.round((Date.parse(config.date)-Date.parse(today))/86400000):null;
 const caption=node(box,"summary","Modo oposición · "+(remaining?current+"/"+config.goal+" "+config.unit:"Meta cumplida")+(countdown===null?"":countdown>0?" · Faltan "+countdown+" días":countdown===0?" · Hoy es el examen":" · Examen pasado"));
 const weekKey="coach-days-v1:"+id;
 const offset=(new Date().getDay()+6)%7;
 const monday=dateAt(offset);
 const thisWeek=data.filter(r=>r.date>=monday);
 const trained=new Set(thisWeek.map(r=>r.date));
 const countWeek=thisWeek.reduce((sum,r)=>sum+Number(r.total),0);
 const lastWeek=data.filter(r=>r.date>=dateAt(offset+7)&&r.date<monday);
 const recent=data.slice(-5);
 const countRecent=recent.reduce((sum,r)=>sum+Number(r.total),0);
 const weekly=node(box,"div");
 weekly.style.cssText="margin:9px 0;padding:10px;border:1px solid #8eabb566;border-radius:10px";
 const topRow=node(weekly,"div");
 topRow.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap";
 const titleWeek=node(topRow,"b","Esta semana");
 const choose=node(topRow,"select");
 choose.style.cssText="width:auto;padding:5px 8px";
 choose.setAttribute("aria-label","Objetivo de días por semana");
 for(let n=1;n<=7;n++)node(choose,"option",n+(n===1?" día":" días")+" por semana").value=String(n);
 const saved=Number(localRead(weekKey,4));
 choose.value=String(Number.isInteger(saved)&&saved>=1&&saved<=7?saved:4);
 const strip=node(weekly,"div");
 strip.style.cssText="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;margin:9px 0";
 ["L","M","X","J","V","S","D"].forEach((label,j)=>{
   const keyDay=dateAt(offset-j),sum=daily.get(keyDay)||0;
   const cell=node(strip,"div");
   cell.style.cssText="text-align:center;padding:5px 0;border-radius:7px;"+(sum?"background:#10685f;color:#fff;":"background:#8297aa1c;")+(j===offset?"outline:2px solid #b58941;":"");
   cell.title=keyDay+" · "+sum+" preguntas";
   node(cell,"small",label);node(cell,"div",j>offset?"·":String(sum));
 });
 node(weekly,"p",countWeek+" preguntas"+(countWeek?" · "+pct(rate(thisWeek))+" de aciertos":"")+(lastWeek.length?" · Semana anterior "+pct(rate(lastWeek)):""));
 const advice=node(weekly,"p");
 const notice=node(weekly,"small");
 const heading=caption.textContent||"";
 function refreshWeek(){
   const target=Number(choose.value),done=trained.size>=target;
   const missing=Math.max(0,target-trained.size);
   const capacity=7-offset-(trained.has(today)?1:0);
   titleWeek.textContent="Esta semana · "+trained.size+"/"+target+" días";
   let duration=15,reason="Alterna repaso y preguntas nuevas.";
   if(!remaining){duration=0;reason="Objetivo diario cumplido. Puedes dejarlo aquí."}
   else if(done){duration=0;reason="Meta semanal cumplida. Hoy puedes descansar o repasar por tu cuenta."}
   else if(countRecent<10){duration=5;reason="Empieza con una sesión corta para conocer tu nivel."}
   else if(rate(recent)<0.65){duration=10;reason="Repasa errores antes de añadir preguntas nuevas."}
   else if(rate(recent)>=0.85){duration=30;reason="Buen porcentaje de aciertos. Prueba una sesión más larga."}
   const budget=config.unit==="minutos"?remaining:remaining/1;
   if(duration)duration=[30,15,10,5].find(n=>n<=duration&&n<=budget)??5;
   caption.textContent=heading+" · "+(duration?"Sugerencia: "+duration+" min":"Meta alcanzada");
   advice.textContent=(duration?"Hoy, "+duration+" min. ":"")+reason+(missing>capacity?" Retoma el lunes sin acumular sesiones.":"");
   notice.textContent="Se cuentan días con resultados guardados, de lunes a domingo. La sugerencia usa hasta cinco sesiones recientes. Meta local por cuenta.";
 }
 choose.onchange=()=>{refreshWeek();if(!localWrite(weekKey,Number(choose.value)))notice.textContent="Cambio temporal. No se pudo guardar la meta."};
 refreshWeek();

 const grid=node(box,"div","","deskgrid");
 const tile=(title:string,value:string)=>{const div=node(grid,"div");node(div,"b",title);node(div,"div",value);return div};
 let streak=daily.has(today)?0:1;const start=streak;while(daily.has(dateAt(streak)))streak++;
 let best=0,run=0,last=0;
 for(const d of daily.keys()){const now=Date.parse(d);run=now-last===86400000?run+1:1;last=now;best=Math.max(best,run)}
 const w=week(0),prev=week(7),days=new Set(w.map(r=>r.date)).size;
 const mocks=data.filter(r=>r.mock).slice(-5);
 const mark=(r:Mark)=>Number(r.grade??10*r.correct/r.total);
 const ready=data.slice(-20),enough=ready.reduce((a,r)=>a+r.total,0)>=30;
 const score=Math.round(100*(.6*rate(ready)+.15*days/7+.25*mocks.reduce((a,r)=>a+mark(r)/10,0)/Math.max(1,mocks.length))/(mocks.length?1:.75));
 const meter=node(tile("Preparación orientativa",enough?score+"/100"+(!mocks.length?" · Sin simulacros":""):"Faltan datos · mínimo 30 preguntas"),"progress");meter.max=100;meter.value=enough?score:0;
 tile("Últimos 7 días", (w.length?pct(rate(w)):"—")+" de aciertos · antes "+(prev.length?pct(rate(prev)):"—")+" · "+days+" días");
 tile("Racha",streak-start+" días · récord "+best);
 const time=node(tile("Tiempo activo local",""),"span");
 const update=()=>{time.textContent=minutes(0).toFixed(1)+" min hoy · "+Array.from({length:7},(_,i)=>minutes(i)).reduce((a,b)=>a+b,0).toFixed(1)+" min en 7 días"};update();box.ontoggle=update;
 const ranks=[...topics].sort((a,b)=>rate(a[1])-rate(b[1]));
 node(box,"p",remaining?"Hoy te quedan "+remaining+" "+config.unit+". "+(ranks.length?"Prioriza "+ranks[0][0]+" y los repasos vencidos.":"Empieza con una sesión corta."):"Has cubierto el objetivo de hoy.");
 const chart=node(box,"details");node(chart,"summary","Evolución y dominio por actividad · "+topics.size);
 for(const [name,list] of ranks){const marks=list.map(mark),p=rate(list);node(chart,"p",(p<.6?"🔴 ":p<.8?"🟠 ":"🟢 ")+name+" · "+pct(p)+" · "+list.length+" intentos · primera / última / mejor "+[marks[0],marks[marks.length-1],Math.max(...marks)].map(n=>n.toFixed(2)).join(" / "))}
 const badges=[total>=100?"100 preguntas":"",best>=7?"7 días seguidos":"",mocks.some(r=>mark(r)>=5)?"Simulacro aprobado":"",total>=1000?"1.000 preguntas":""].filter(Boolean);
 node(box,"p",badges.length?"🏅 "+badges.join(" · "):"Primer logro al completar 100 preguntas o 7 días seguidos.");
 const help=node(box,"details");node(help,"summary","Cómo se calcula");node(help,"p","Índice de práctica, sin valor predictivo. Aciertos de los últimos 20 registros (60%), días de estudio de los últimos 7 (15%) y media de hasta 5 simulacros (25%). Sin simulacros se reparten los puntos entre los otros dos factores. El tiempo mide la actividad en ejercicios con la ventana visible y se pausa tras dos minutos sin interacción. Los ajustes y el tiempo se guardan en este dispositivo.");
 const form=node(box,"form","","deskgrid");
 const goal=node(node(form,"label","Objetivo diario"),"input");goal.type="number";goal.min="1";goal.max="2000";goal.required=true;goal.value=String(config.goal);
 const unit=node(node(form,"label","Unidad"),"select");for(const u of ["preguntas","minutos"])node(unit,"option",u);unit.value=config.unit;
 const date=node(node(form,"label","Fecha del examen"),"input");date.type="date";date.value=config.date;
 node(form,"button","Guardar objetivo").type="submit";
 form.onsubmit=e=>{e.preventDefault();if(!localWrite(k,{goal:+goal.value,unit:unit.value,date:date.value}))return alert("No se pudo guardar.");studyDesk(root,id,rows,night)};
 if(night){const theme=node(box,"button","Modo oscuro / claro");theme.type="button";theme.onclick=()=>{localWrite("study-dark:"+id,!document.documentElement.classList.contains("studyNight"));studyTheme(id)}}
}

export {studyDue,gradeDue};
export function Desk({id,rows,active,show}:{id:string,rows:Mark[],active:boolean,show:boolean}){
 const ref=useRef<HTMLDivElement>(null);
 const source=JSON.stringify(rows);
 useEffect(()=>{if(!id)return;studyTheme(id);return ()=>{document.documentElement.classList.remove("studyNight")}},[id]);
 useEffect(()=>{if(!id||!active)return;return studyClock(id,()=>true)},[id,active]);
 useEffect(()=>{if(ref.current&&show){if(id)studyDesk(ref.current,id,JSON.parse(source));else ref.current.replaceChildren()}},[id,show,source]);
 return show?<div ref={ref}/>:null
}