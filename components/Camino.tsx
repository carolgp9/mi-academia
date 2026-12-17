"use client";
import {useEffect,useState} from "react";
type Row={date:string,total:number,correct:number,topic:string,passed?:boolean};
export function useDoubts<T>(id:string|undefined,key:(item:T)=>string){
 const name=id?"dudas-v1-"+id:"";
 const [saved,set]=useState<{name:string,list:T[]}>({name:"",list:[]});
 useEffect(()=>{if(name)try{set({name,list:JSON.parse(localStorage.getItem(name)||"[]")})}catch{set({name,list:[]})}},[name]);
 const ready=!!name&&saved.name===name;
 const list=ready?saved.list:[];
 function mark(q:T){
  const on=list.some(x=>key(x)===key(q));
  return <><button type="button" disabled={!ready} aria-pressed={on} style={{padding:"9px 14px",borderRadius:12,border:"1px solid #977124",background:on?"#ffedbd":"white",color:"#684309",margin:"5px 0"}} onClick={()=>{
   const next=on?list.filter(x=>key(x)!==key(q)):[...list,q];
   try{localStorage.setItem(name,JSON.stringify(next));set({name,list:next})}catch{alert("No se pudo guardar en este navegador.")}
  }}>{on?"✓ Dudosa · quitar":"Marcar como dudosa"}</button>{ready&&<PersonalNote key={name+key(q)} storage={"apunte-"+name+key(q)}/>}</>
 }
 return {list,mark};
}
export function Camino({rows,count,review,psych=false,streets,disabled=false}:{rows:Row[],count:number,review:()=>void,psych?:boolean,streets?:number,disabled?:boolean}){
 const day=(date:Date)=>Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
 const today=day(new Date()),days=new Set<number>(),topics=new Map<string,number[]>();
 let total=0,best=0,passed=0,run=0;
 const weeks=[[0,0],[0,0]];
 for(const r of [...rows].sort((a,b)=>Date.parse(a.date)-Date.parse(b.date))){
  if(!r.total)continue;
  const d=day(new Date(r.date)),i=Math.floor((today-d)/7);
  days.add(d);total+=r.total;
  if(weeks[i]){weeks[i][0]+=r.correct;weeks[i][1]+=r.total}
  const pair=topics.get(r.topic)||[0,0];pair[0]+=r.correct;pair[1]+=r.total;topics.set(r.topic,pair);
  if(r.passed!==undefined){run=r.passed?run+1:0;passed=Math.max(run,passed)}
 }
 for(const d of days)if(!days.has(d-1)){let n=1;while(days.has(d+n))n++;best=Math.max(n,best)}
 const sorted=[...topics].sort((a,b)=>a[1][0]/a[1][1]-b[1][0]/b[1][1]);
 const medals:[string,number,number][]=[["preguntas",total,100],["días seguidos",best,7],["preguntas",total,1000],["días seguidos",best,30]];
 if(psych)medals.push(["ejercicios superados (≥ 50 %)",rows.filter(r=>r.total&&r.correct*2>=r.total).length,50]);
 if(streets!==undefined)medals.push(["calles dominadas (2 aciertos seguidos)",streets,100],["simulacros aprobados seguidos",passed,10]);
 return <details style={{borderRadius:14,background:"#f2f7fc",color:"#19394c",padding:15,margin:"12px 0",fontSize:15,lineHeight:1.55}}>
 <summary style={{cursor:"pointer",fontWeight:700}}>🏆 Camino a mi plaza · Dudosas ({count})</summary>
 <p>Dudosas guardadas en este navegador. Vuelve a pulsar la marca para quitarlas.</p>
 <button type="button" disabled={!count||disabled} onClick={review} style={{background:"#166863",color:"white",borderRadius:12,padding:12,opacity:!count||disabled?0.55:1}}>Repasar dudosas ({count})</button>
 <p><b>Informe semanal</b></p>
 {weeks.map(([c,n],i)=><div key={i}>{i?"7 días anteriores":"Últimos 7 días"} · {n?c+" aciertos, "+(n-c)+" sin acertar · "+Math.round(c*100/n)+" %":"Sin actividad"}</div>)}
 <p>{sorted.length?"Esta semana repasa "+sorted[0][0]+", tu apartado con menor porcentaje de aciertos.":"Completa una sesión para recibir recomendaciones."}</p>
 <details><summary>🚦 Semáforo de conocimientos</summary>
 <small>Verde desde el 80 %, amarillo desde el 60 %, rojo por debajo.</small>
 {sorted.map(([name,[c,n]])=><div key={name}>{c/n>=.8?"🟢":c/n>=.6?"🟡":"🔴"} {name} · {c}/{n}</div>)}</details>
 <p><b>Logros de esta web</b></p>
 {medals.map(([label,n,max])=><div key={label+max}>{n>=max?"🏅":"○"} {Math.min(n,max)}/{max} {label}</div>)}
 <p><a style={{color:"#135c77"}} href="https://mi-academia-app.vercel.app/#oposicion">Simulacro combinado en Mi Academia ↗</a></p>
 </details>
}
function PersonalNote({storage}:{storage:string}){
 const [value,setValue]=useState(""),[status,setStatus]=useState("");
 const [open,setOpen]=useState(false);
 function save(text:string){
  try{
   if(text.trim())localStorage.setItem(storage,text);else localStorage.removeItem(storage);
   setValue(text);setStatus(text.trim()?"Guardado en este navegador.":"Apunte eliminado.");
  }catch{setStatus("No se pudo guardar el apunte.")}
 }
 return <details onToggle={e=>{if(e.currentTarget.open&&!open){setOpen(true);try{setValue(localStorage.getItem(storage)||"")}catch{setStatus("No se pudo abrir.")}}}} style={{padding:10,borderRadius:12,background:"#f2f7fc",color:"#19394c",margin:"8px 0"}}>
 <summary style={{cursor:"pointer"}}>📝 Mi apunte</summary>
 <textarea aria-label="Mi apunte" maxLength={3000} rows={4} value={value} onChange={e=>{setValue(e.target.value);setStatus("Cambios sin guardar")}} style={{width:"100%",color:"#19394c",background:"white",margin:"6px 0",padding:8}}/>
 <button type="button" onClick={()=>save(value)}>Guardar apunte</button>{" "}
 <button type="button" onClick={()=>{if(confirm("¿Borrar este apunte?"))save("")}}>Borrar</button>
 <div role="status">{status}</div></details>
}
