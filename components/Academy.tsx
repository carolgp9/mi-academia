"use client";
import {Desk,studyDue,gradeDue} from "./StudyDesk";
import {Camino,useDoubts} from "./Camino";

import {useEffect,useState,useRef,useMemo} from "react";
import {supabase} from "@/lib/supabase";

function tituloVisible(value:string){
  const title=(value||"").trim();
  return title.replace(/(?:^|[\s_.:–—-]+)[([]?soluci[oó]n(?:es)?[)\]]?(?:[\s_-]*(?:\[\d+\]|\(\d+\)))*(?:\.(?:pdf|docx?|txt))?\s*$/i,"").trim()||title;
}

type Q={question:string;options:string[];correctIndex:number;explanation:string};
type TestCategory="normal"|"repaso";
type T={id:string;user_id?:string;title:string;source_name:string;questions:Q[];created_at:string;category?:TestCategory};
type ErrorRow={question_key:string;question:string;options:string[];correct_index:number;explanation:string;source_title:string;times_failed:number;consecutive_correct:number};
type R={id:string;test_id?:string|null;test_title:string;score:number;correct:number;total:number;created_at:string};

function categoryOf(t:T):TestCategory{return t.category==="repaso"?"repaso":"normal";}
function keyOf(q:Q){return JSON.stringify([q.question.trim().toLowerCase().replace(/\s+/g," "),q.options.map(x=>x.trim().toLowerCase()).sort()]);}
function randomize<T,>(items:T[]):T[]{const a=[...items];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}

function parseTest(raw:string):Q[]{
 const text=raw.replace(/\\n/g,"\n").replace(/\r/g,"\n").replace(/\u00a0/g," ").replace(/\f/g,"\n").replace(/^[ \t]*\d{1,3}[ \t]*$/gm,"");
 const key:Record<number,string>={};
 let body=text;
 const section=text.match(/(?:^|\n)[ \t]*(?:plantilla de respuestas|soluciones|respuestas correctas|clave de respuestas)[ \t]*[:.]?[ \t]*(?:\n|$)/i);
 if(section&&section.index!==undefined){
  for(const m of text.slice(section.index+section[0].length).matchAll(/\b(\d{1,4})\s*[.)\-:–]?\s*([a-j])\b/gi))key[+m[1]]=m[2].toLowerCase();
  if(Object.keys(key).length)body=text.slice(0,section.index);
 }
 const candidates=[...body.matchAll(/(?:^|\n)[ \t]*(?:pregunta[ \t]+)?(\d{1,4})[ \t]*[.)º:\-–][ \t]*(?=\S)/gi)];
 const starts:RegExpMatchArray[]=[];
 for(const m of candidates){if(!starts.length||+m[1]===+starts[starts.length-1][1]+1)starts.push(m);}
 const out:Q[]=[];
 const clean=(s:string)=>s.replace(/\s+/g," ").trim();
 const marker=/\s+(?=(?:Constituci[oó]n\s+Espa[ñn]ola\s+de\s+1978\s*:|(?:La\s+)?Constituci[oó]n\s+Espa[ñn]ola\s+de\s+1978\s+(?:fue\s*:|est[aá]\s+compuesta)|Caracter[ií]sticas\s+generales\s+de\s+la\s+Constituci[oó]n|Explicaci[oó]n\s*:|Justificaci[oó]n\s*:|(?<=[.!?]\s)(?:Ley\s+Org[aá]nica\s+\d|Ley\s+\d+\/\d+|Real\s+Decreto(?:-ley)?\s+\d|Art[ií]culo\s+\d|Constituci[oó]n\s+Es\s*pa[ñn]ola\s+de\s+1978\s*:|Los\s+vocales\s+son\s+nombrados\s+por\s+un\s+per[ií]odo\s+de\s+mandato)))/i;
 for(let i=0;i<starts.length;i++){
  const m=starts[i];let block=body.slice(m.index!+m[0].length,starts[i+1]?.index??body.length).trim();
  const sol=block.match(/(?:^|\n|\s)(?:respuesta\s+correcta|soluci[oó]n|correcta)\s*[:=\-]\s*([a-j])\b/i);
  let explanation=sol?clean(block.slice(sol.index!+sol[0].length)).replace(/^\s*[.:–-]\s*/,""):"";
  if(sol)block=block.slice(0,sol.index).trim();
  const all=[...block.matchAll(/(?:^|\s)([a-j])[ \t]*[.)\-:][ \t]*(?=\S)/gi)];
  const first=all.findIndex(o=>o[1].toLowerCase()==="a");if(first<0)continue;
  const seq=[all[first]];
  for(const o of all.slice(first+1)){
   if(o[1].toLowerCase()!==String.fromCharCode(97+seq.length))continue;
   const prev=seq[seq.length-1];const before=block.slice(prev.index!+prev[0].length,o.index);
   if(marker.test(before)&&seq.length>=3&&!/^\n[ \t]*[a-j][.)]/i.test(o[0]))continue;
   if(marker.test(before)&&seq.length>=3&&/\bConstituci[oó]n\s+Espa[ñn]ola\s+de\s+1978/i.test(before))continue;
   seq.push(o);
  }
  if(seq.length<2)continue;
  const question=clean(block.slice(0,seq[0].index));const detected:number[]=[];
  const options=seq.map((o,j)=>{let value=clean(block.slice(o.index!+o[0].length,seq[j+1]?.index??block.length));const mark=value.match(marker);if(mark&&mark.index!==undefined){detected.push(j);explanation=value.slice(mark.index).trim();value=value.slice(0,mark.index).trim().replace(/\s+([.,;:])/g,"$1");}return value;});
  if(!question||options.some(o=>!o))continue;
  const letter=sol?.[1].toLowerCase()||key[+m[1]];
  const idx=letter?letter.charCodeAt(0)-97:detected.length===1?detected[0]:-1;
  const correctIndex=idx>=0&&idx<options.length&&!(letter&&detected.length===1&&detected[0]!==idx)?idx:-1;
  out.push({question,options,correctIndex,explanation:explanation||(correctIndex<0?"Solución no detectada: selecciónala manualmente.":"Respuesta detectada automáticamente; compruébala.")});
 }
 return out;
}

type PDFLine={text:string;cut:number};

async function readUnderlinedPage(page:any,content:any):Promise<PDFLine[]>{
 const scale=3,viewport=page.getViewport({scale});
 const canvas=document.createElement("canvas");
 canvas.width=Math.ceil(viewport.width);
 canvas.height=Math.ceil(viewport.height);
 const ctx=canvas.getContext("2d",{willReadFrequently:true});
 if(!ctx)throw Error("No se pudo analizar el formato del PDF.");
 try{
  await page.render({canvasContext:ctx,canvas,viewport}).promise;
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  const rows:{y:number;parts:{text:string;x:number;end:number;h:number;font:string}[]}[]=[];
  for(const item of content.items){
   if(typeof item.str!=="string"||!item.str.trim())continue;
   if(!item.transform||Math.abs(item.transform[1])>0.1)continue;
   const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
   const h=Math.abs(item.height*scale)||30;
   let row=rows.find(r=>Math.abs(r.y-y)<scale*1.1);
   if(!row){row={y,parts:[]};rows.push(row);}
   row.parts.push({text:item.str,x,end:x+Math.abs(item.width*scale),h,font:item.fontName});
  }
  return rows.sort((a,b)=>a.y-b.y).map(row=>{
   const parts=row.parts.sort((a,b)=>a.x-b.x);
   let text="",positions:number[]=[];
   for(const part of parts){
    const previous=positions[positions.length-1];
    if(text&&!/\s$/.test(text)&&!/^\s/.test(part.text)&&part.x-previous>part.h*0.14){
     text+=" ";positions.push(part.x);
    }
    ctx.font=`${part.h}px "${part.font}", Arial, sans-serif`;
    const width=ctx.measureText(part.text).width||1;
    for(let i=1;i<=part.text.length;i++){
     positions.push(part.x+(part.end-part.x)*ctx.measureText(part.text.slice(0,i)).width/width);
    }
    text+=part.text;
   }
   const first=parts[0],h=Math.max(...parts.map(p=>p.h));
   const left=Math.max(0,Math.floor(first.x));
   const right=Math.min(canvas.width-1,Math.ceil(Math.max(...parts.map(p=>p.end))));
   const label=text.match(/^\s*[a-j][.)\-:]\s*/i);
   const begin=label?label[0].length:0;
   const startX=begin?positions[begin-1]:first.x;
   let bestStart=0,bestEnd=0;
   for(let y=Math.max(0,Math.floor(row.y+scale*0.35));y<=Math.min(canvas.height-1,Math.ceil(row.y+scale*2.4));y++){
    let start=-1;
    for(let x=left;x<=right+1;x++){
     const idx=(y*canvas.width+x)*4;
     const dark=x<=right&&pixels[idx]<145&&pixels[idx+1]<145&&pixels[idx+2]<145;
     if(dark&&start<0)start=x;
     if(!dark&&start>=0){
      if(Math.abs(start-startX)<h*1.1&&x-start>Math.max(scale*8,bestEnd-bestStart)){
       bestStart=start;bestEnd=x;
      }
      start=-1;
     }
    }
   }
   let cut=0;
   if(bestEnd>bestStart){
    const boundaries:number[]=[];
    for(let i=begin+1;i<=text.length;i++){
     if(i===text.length||/\s/.test(text[i])||/[.!?;:]/.test(text[i-1]))boundaries.push(i);
    }
    const near=boundaries.filter(i=>Math.abs(positions[i-1]-bestEnd)<h*0.9);
    const punctuation=near.filter(i=>/[.!?]/.test(text[i-1]));
    const choices=punctuation.length?punctuation:near;
    choices.sort((a,b)=>Math.abs(positions[a-1]-bestEnd)-Math.abs(positions[b-1]-bestEnd));
    cut=choices[0]||0;
   }
   return {text,cut};
  });
 }finally{
  canvas.width=0;canvas.height=0;
 }
}

function questionsFromUnderlines(lines:PDFLine[]):Q[]|null{
 type Block={number:number;question:string[];options:PDFLine[][]};
 const blocks:Block[]=[];
 let current:Block|undefined;
 let invalid=false;
 for(const line of lines){
  const value=line.text.trim();
  if(!value||/^\d{1,3}$/.test(value))continue;
  const q=value.match(/^(\d{1,4})[.)º:\-–]\s+(.+)/);
  if(q){
   const n=Number(q[1]);
   if(n!==(current?current.number+1:1)){
    if(current)invalid=true;
    continue;
   }
   current={number:n,question:[q[2]],options:[]};
   blocks.push(current);
   continue;
  }
  if(!current)continue;
  const option=line.text.match(/^\s*([a-j])[.)\-:]\s*/i);
  if(option){
   const index=option[1].toLowerCase().charCodeAt(0)-97;
   if(index===current.options.length){
    const prefix=option[0].length;
    current.options.push([{text:line.text.slice(prefix),cut:Math.max(0,line.cut-prefix)}]);
    continue;
   }
   invalid=true;
  }
  if(current.options.length)current.options[current.options.length-1].push(line);
  else current.question.push(value);
 }
 if(invalid||!blocks.length)return null;
 const clean=(s:string)=>s.replace(/\s+/g," ").trim();
 const result:Q[]=[];
 for(const block of blocks){
  if(block.options.length<2)return null;
  const marked=block.options.map((o,i)=>o[0].cut>0?i:-1).filter(i=>i>=0);
  if(marked.length!==1)return null;
  const correctIndex=marked[0];
  let explanation="";
  const options=block.options.map((option,i)=>{
   if(i!==correctIndex){
    return clean(option.map(l=>l.text).join(" ")).replace(new RegExp(`^${String.fromCharCode(97+i)}[.)]\\s*`,"i"),"");
   }
   const answer:string[]=[],extra:string[]=[];
   let ended=false;
   for(const l of option){
    if(!ended&&l.cut>0){
     answer.push(l.text.slice(0,l.cut));
     const rest=l.text.slice(l.cut).trim();
     if(rest){extra.push(rest);ended=true;}
    }else{
     extra.push(l.text);ended=true;
    }
   }
   explanation=clean(extra.join(" "));
   return clean(answer.join(" "));
  });
  const question=clean(block.question.join(" "));
  if(!question||options.some(o=>!o))return null;
  result.push({question,options,correctIndex,explanation:explanation||"Respuesta subrayada en el PDF original."});
 }
 return result;
}

function dailyDate(){
 const d=new Date();
 return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

function seeded<T,>(items:T[],seed:string):T[]{
 let h=2166136261;
 for(const c of seed)h=Math.imul(h^c.charCodeAt(0),16777619);
 const a=[...items];
 for(let i=a.length-1;i>0;i--){
  h=(Math.imul(h,1664525)+1013904223)>>>0;
  const j=h%(i+1);
  [a[i],a[j]]=[a[j],a[i]];
 }
 return a;
}

function luciaPlan(library:{title:string;questions:Q[]}[],history:{test_title:string;total:number;correct:number}[],faults:Map<string,number>,seed:string,size:number){
 const scores=new Map<string,{n:number;ok:number}>();
 const norm=(x:string)=>tituloVisible(x).toLowerCase().replace(/\s+/g," ").trim();
 for(const h of history){
  if(!(h.total>0))continue;
  const name=norm(h.test_title),prev=scores.get(name)||{n:0,ok:0};
  prev.n+=Number(h.total);prev.ok+=Number(h.correct);scores.set(name,prev);
 }
 const rows=new Map<string,{q:Q;rate:number;name:string;fail:number}>();
 for(const t of library){
  const value=scores.get(norm(t.title)),rate=value?value.ok/value.n:2;
  for(const q of t.questions){
   if(!Number.isInteger(q.correctIndex)||q.correctIndex<0||q.correctIndex>=q.options.length)continue;
   const k=keyOf(q),old=rows.get(k);
   if(!old||rate<old.rate)rows.set(k,{q,rate,name:tituloVisible(t.title),fail:faults.get(k)||0});
  }
 }
 const all=seeded(Array.from(rows.values()),seed);
 const review=all.filter(x=>x.fail>0).sort((a,b)=>b.fail-a.fail);
 const fresh=all.filter(x=>!x.fail&&x.rate===2);
 const focus=all.filter(x=>!x.fail&&x.rate<2).sort((a,b)=>a.rate-b.rate);
 const counts=[0,0,0],questions:Q[]=[];
 let target="";
 function take(items:typeof all,n:number,index:number){
  for(const row of items.splice(0,Math.min(n,size-questions.length))){
   counts[index]++;questions.push(row.q);
   if(index===2&&!target)target=row.name;
  }
 }
 take(review,Math.round(size/3),0);
 take(fresh,Math.floor(size/2),1);
 take(focus,size,2);take(fresh,size,1);take(review,size,0);
 const detail=counts.map((n,i)=>n?n+" "+["de repaso","de test sin hacer","de refuerzo"][i]:"").filter(Boolean).join(" · ");
 return {questions:seeded(questions,seed+"mix"),detail,target,counts}
}

function correctionStyle(correct:boolean,selected:boolean):import("react").CSSProperties{
 return correct?{backgroundColor:"#dcfce7",color:"#14532d",border:"1px solid #16a34a",opacity:1}:selected?{backgroundColor:"#fee2e2",color:"#991b1b",border:"1px solid #dc2626",opacity:1}:{};
}

const frasesBase=[
 "Cada pequeño esfuerzo de hoy te acerca a lo que tanto deseas conseguir mañana.",
 "Confía en ti tanto como yo confío en ti.",
 "Un día más de estudio, un paso más hacia tu plaza.",
 "No tienes que saberlo todo hoy, solo seguir aprendiendo.",
 "Estoy orgullosa de cada paso que das.",
 "Tu constancia vale más que un día perfecto.",
 "Cada error es una oportunidad para aprender.",
 "También mereces descansar y disfrutar del camino.",
 "Recuerda por qué empezaste.",
 "Las grandes metas se construyen con pequeños pasos.",
 "Cree en todo lo que eres capaz de conseguir.",
 "Hoy también cuenta, aunque avances poquito.",
 "Tu esfuerzo tiene valor, incluso cuando nadie lo ve.",
 "Una pregunta más, una duda menos.",
 "No te compares: sigue tu propio ritmo.",
 "Celebra lo que ya has aprendido.",
 "Los días difíciles también forman parte del camino.",
 "Tienes mucho que ofrecer.",
 "La paciencia también es parte del éxito.",
 "Estoy contigo en cada paso de esta aventura.",
 "Tu futuro merece todo este cariño y esfuerzo.",
 "Equivocarse no borra lo que has avanzado.",
 "Haz espacio para descansar sin culpa.",
 "Cada repaso fortalece lo que sabes.",
 "Que las dudas no te hagan olvidar tus capacidades.",
 "Hoy es una nueva oportunidad para avanzar.",
 "No necesitas hacerlo perfecto para hacerlo bien.",
 "Tu dedicación es motivo de orgullo.",
 "Poco a poco, estás construyendo tu futuro.",
 "Ojalá nunca olvides lo mucho que vales.",
 "Pase lo que pase, estoy a tu lado.",
 "No hay prisa por demostrar nada a nadie.",
 "Una pausa también puede ser productiva.",
 "Tu plaza no se consigue en una sola tarde.",
 "Hoy toca sumar, no compararse.",
 "Me encanta verte perseguir tus sueños.",
 "Hasta los días de pocas ganas cuentan.",
 "El café no estudia por ti, pero acompaña.",
 "Que ningún test te quite la sonrisa.",
 "Tu bienestar importa más que cualquier nota."
];

const finales=[
 "Te mando un abrazo enorme.",
 "Estoy a tu lado.",
 "Disfruta también de las pequeñas victorias.",
 "Date el mérito que mereces.",
 "Te quiero en los días buenos y en los difíciles.",
 "Respira y sigue a tu ritmo.",
 "No olvides cuidarte.",
 "Aquí tienes un poquito de mi cariño.",
 "Mañana será otra oportunidad.",
 "Celebra cada avance.",
 "Cuenta conmigo.",
 "Ojalá hoy encuentres motivos para sonreír.",
 "No necesitas demostrarme nada.",
 "Reserva un ratito para ti.",
 "Me hace ilusión acompañarte.",
 "Que hoy no te falte la ilusión.",
 "Permítete aprender sin miedo.",
 "Un abrazo y a por el día.",
 "Recuerda que descansar también cuenta.",
 "Tienes todo mi apoyo.",
 "Que el esfuerzo no te robe la alegría.",
 "Estoy orgullosa de ti.",
 "Hazlo por ti y por tus sueños.",
 "Te mereces cosas bonitas.",
 "Vamos, futura funcionaria."
];

const frasesMotivadoras=finales.flatMap(fin=>frasesBase.map(inicio=>inicio+" "+fin));

function fraseDelDia(){
 const d=new Date();
 const day=Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000);
 return frasesMotivadoras[day%frasesMotivadoras.length];
}

function AudioReader(){
 const [parts,Parts]=useState<string[]>([]),[name,Name]=useState(""),[index,Index]=useState(0),[rate,Rate]=useState(1),[voices,Voices]=useState<SpeechSynthesisVoice[]>([]),[voice,Voice]=useState(""),[status,Status]=useState(""),[busy,Busy]=useState(false),[playing,Playing]=useState(false),[paused,Paused]=useState(false);
 const token=useRef(0),utterance=useRef<SpeechSynthesisUtterance|null>(null),alive=useRef(true);
 const supported=typeof window!=="undefined"&&"speechSynthesis" in window;

 useEffect(()=>{
  alive.current=true;
  if(!supported)return;
  const synth=window.speechSynthesis;
  const update=()=>Voices(synth.getVoices().filter(v=>v.lang.toLowerCase().startsWith("es")));
  update();
  synth.addEventListener("voiceschanged",update);
  return()=>{alive.current=false;token.current++;synth.cancel();synth.removeEventListener("voiceschanged",update);};
 },[supported]);

 function stop(){
  token.current++;
  if(supported)window.speechSynthesis.cancel();
  utterance.current=null;Playing(false);Paused(false);
 }

 async function load(file?:File){
  if(!file)return;
  stop();Parts([]);Index(0);Name(file.name);Busy(true);Status("Leyendo PDF…");
  try{
   const pdfjs=await import("pdfjs-dist");
   pdfjs.GlobalWorkerOptions.workerSrc=`https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;
   const pdf=await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;
   const chunks:string[]=[];
   try{
    for(let i=1;i<=pdf.numPages;i++){
     const page=await pdf.getPage(i);
     const content=await page.getTextContent();
     const text=content.items.map((x:any)=>(x.str||"")+(x.hasEOL?"\n":" ")).join("").replace(/\s+/g," ").trim();
     let rest=text;
     while(rest.length){
      let end=rest.length<=220?rest.length:rest.lastIndexOf(" ",220);
      if(end<=0)end=Math.min(220,rest.length);
      chunks.push(rest.slice(0,end).trim());
      rest=rest.slice(end).trim();
     }
    }
   }finally{await pdf.destroy();}
   if(!chunks.length)throw Error("Este PDF no contiene texto legible. Si es un escaneo, necesita OCR.");
   if(alive.current){Parts(chunks);Status("PDF listo para escuchar.");}
  }catch(e:unknown){
   if(alive.current)Status(e instanceof Error?e.message:"No se pudo leer el PDF.");
  }finally{if(alive.current)Busy(false);}
 }

 function play(start:number){
  if(!supported||!parts[start])return;
  stop();const run=token.current;const synth=window.speechSynthesis;Playing(true);Status("");
  function speak(i:number){
   if(run!==token.current)return;
   if(i>=parts.length){Playing(false);Paused(false);Status("¡Temario completado! 💜");return;}
   Index(i);
   const u=new SpeechSynthesisUtterance(parts[i]);
   utterance.current=u;u.lang="es-ES";u.rate=rate;
   const selected=voices.find(v=>v.voiceURI===voice);
   if(selected)u.voice=selected;
   u.onend=()=>speak(i+1);
   u.onerror=()=>{if(run===token.current){Playing(false);Paused(false);Status("La voz se ha interrumpido. Pulsa reproducir para continuar.");}};
   synth.speak(u);
  }
  speak(start);
 }

 return <section className="panel">
  <h2>🎧 Mi rincón de audio</h2>
  <p>Sube el PDF que quieras escuchar y estudia a tu ritmo.</p>
  <label className="drop"><input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e=>{void load(e.target.files?.[0]);e.target.value="";}}/><b>↑ Selecciona tu PDF</b></label>
  {!supported&&<p>Este navegador no admite lectura en voz alta. Prueba Chrome o Edge.</p>}
  {status&&<p role="status">{status}</p>}
  {parts.length>0&&<>
   <h3>{name}</h3>
   <progress value={index+1} max={parts.length} style={{width:"100%",accentColor:"#9464D8"}}/>
   <p className="muted">Fragmento {index+1} de {parts.length}</p>
   <input aria-label="Posición de lectura" type="range" min={0} max={parts.length-1} value={index} onChange={e=>{stop();Index(Number(e.target.value));}} style={{width:"100%"}}/>
   <p style={{whiteSpace:"pre-wrap",lineHeight:1.7}}>{parts[index]}</p>
   <div className="actions">
    <button disabled={!supported} onClick={()=>{stop();Index(Math.max(0,index-1));}}>⏮ Anterior</button>
    <button className="primary" disabled={!supported} onClick={()=>{if(playing&&!paused){window.speechSynthesis.pause();Paused(true);}else if(playing&&paused){window.speechSynthesis.resume();Paused(false);}else play(index);}}>{playing&&!paused?"⏸ Pausar":paused?"▶ Continuar":"▶ Reproducir"}</button>
    <button onClick={stop}>■ Detener</button>
    <button onClick={()=>{stop();Index(Math.min(parts.length-1,index+1));}}>Siguiente ⏭</button>
   </div>
   <label>Velocidad<select value={rate} onChange={e=>{stop();Rate(Number(e.target.value));}}>{[0.75,1,1.25,1.5,2].map(r=><option key={r} value={r}>{r}x</option>)}</select></label>
   <label>Voz<select value={voice} onChange={e=>{stop();Voice(e.target.value);}}><option value="">Predeterminada en español</option>{voices.map(v=><option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}</select></label>
   <p className="muted">El PDF no se guarda. Si sales de este apartado, tendrás que volver a subirlo. Cambiar la voz o velocidad detiene la lectura; pulsa reproducir para continuar.</p>
  </>}
 </section>;
}

const goals:Record<string,string>={q100:"100 preguntas",d7:"7 días seguidos",q1000:"1.000 preguntas",street100:"100 calles dominadas",psych50:"50 psicotécnicos",d30:"30 días seguidos",mock10:"10 simulacros aprobados seguidos"};
function Surprises({id}:{id:string}){
 const [admin,allow]=useState(false),[recipient,to]=useState(""),[message,write]=useState(""),[milestone,goal]=useState("q100"),[status,say]=useState(""),[busy,lock]=useState(false);
 const [items,setItems]=useState<{id:string,recipient:string,milestone:string,message:string}[]>([]);
 useEffect(()=>{let active=true;async function init(){
  const {data}=await supabase.rpc("es_administrador");
  if(!active||data!==true)return;
  allow(true);
  const r=await supabase.from("study_surprises").select("id,recipient,milestone,message").eq("sender",id).order("created_at",{ascending:false});
  if(active){if(r.error)say("No se pudo cargar la lista.");else setItems(r.data||[])}
 }init().catch(()=>{});return ()=>{active=false}},[id]);
 if(!admin)return null;
 return <details style={{background:"#fff1eb",color:"#623b35",padding:14,borderRadius:14,marginBottom:12}}>
 <summary style={{cursor:"pointer",fontWeight:650}}>🧡 Mensajes sorpresa</summary>
 <p>La app mostrará el mensaje cuando la cuenta indicada sincronice y haya alcanzado el logro. Si ya lo consiguió, aparecerá al sincronizar.</p>
 <form onSubmit={async e=>{
  e.preventDefault();const email=recipient.toLowerCase().trim();
  if(busy||!message.trim()||!confirm("¿Preparar la sorpresa para "+email+" al conseguir "+goals[milestone]+"?"))return;
  lock(true);
  try{
   const r=await supabase.from("study_surprises").insert({recipient:email,milestone,message:message.trim()}).select("id,recipient,milestone,message").single();
   if(r.error||!r.data)throw Error();
   setItems([r.data,...items]);write("");say("Sorpresa guardada. Comprueba el correo de destino.");
  }catch{say("No se pudo guardar la sorpresa.")}finally{lock(false)}
 }}>
 <label>Correo de destino<input required type="email" autoComplete="off" maxLength={254} value={recipient} onChange={e=>to(e.target.value)}/></label>
 <label>Logro<select value={milestone} onChange={e=>goal(e.target.value)}>{Object.entries(goals).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <textarea required maxLength={600} rows={4} placeholder="Escribe tu mensaje…" value={message} onChange={e=>write(e.target.value)}/>
 <button disabled={busy||!message.trim()}>Guardar sorpresa</button></form>
 <p role="status">{status}</p>
 {items.map(x=><div key={x.id}><strong>{x.recipient} · {goals[x.milestone]}</strong><p>{x.message}</p>
 <button type="button" disabled={busy} onClick={async()=>{
  if(!confirm("¿Retirar este mensaje? Las copias descargadas se actualizarán al sincronizar."))return;
  lock(true);try{const r=await supabase.from("study_surprises").delete().eq("id",x.id);if(r.error)throw Error();setItems(items.filter(y=>y.id!==x.id));say("Mensaje retirado.")}catch{say("No se pudo retirar.")}finally{lock(false)}
 }}>Retirar</button></div>)}</details>
}
function foldSearch(s:string){return s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()}

export default function Academy(){
 const [session,S]=useState<any>(null),[ready,Ready]=useState(false),[email,E]=useState(""),[password,P]=useState(""),[signup,Signup]=useState(false);
 const [tests,Tests]=useState<T[]>([]),[results,Results]=useState<R[]>([]),[view,V]=useState("library"),[msg,M]=useState("");
 const [title,Title]=useState(""),[source,Source]=useState(""),[material,Material]=useState(""),[count,Count]=useState(30),[difficulty,Difficulty]=useState("mixta"),[busy,Busy]=useState(false);
 const [active,Active]=useState<T|null>(null),[qs,Qs]=useState<Q[]>([]),[answers,A]=useState<Record<number,number>>({}),[mode,Mode]=useState("exam"),[shuffle,Shuffle]=useState(true),[limit,Limit]=useState(0),[seconds,Seconds]=useState(0),[done,Done]=useState(false),[score,Score]=useState<any>(null);
 const [importing,Importing]=useState(true),[draft,Draft]=useState<Q[]>([]);
 const [errors,Errors]=useState<ErrorRow[]>([]),[simCount,SimCount]=useState(100),[simTime,SimTime]=useState(90),[penalty,Penalty]=useState(1/3),[mix,Mix]=useState(true),[kind,Kind]=useState("normal");
 const [libraryOrder,LibraryOrder]=useState("desc");
 const [libraryCategory,LibraryCategory]=useState<TestCategory>("normal"),[importCategory,ImportCategory]=useState<TestCategory>("normal"),[changingCategory,ChangingCategory]=useState<string|null>(null);
 const [dailyCount,DailyCount]=useState(50),[dailyMode,DailyMode]=useState("exam"),[dailyHistory,DailyHistory]=useState<R[]>([]);
 const [saving,Saving]=useState(false);
 const [adminOwner,AdminOwner]=useState<string|null>(null),[deletingTest,DeletingTest]=useState<string|null>(null);
 const deletingTestRef=useRef(false);
 const finishing=useRef(false);
 const latestFinish=useRef<()=>void>(()=>{});
 const pdfQuestions=useRef<Q[]|null>(null);
 const timed=useRef(false);
 const uid=session?.user?.id;
  const [questionQuery,setQuestionQuery]=useState("");
 const words=foldSearch(questionQuery).trim().split(/\s+/);
 const foundQuestions=questionQuery.trim()?Array.from(new Map(tests.flatMap(t=>t.questions.filter(q=>{
  const hay=foldSearch([t.title,q.question,...q.options,q.explanation].join(" "));
  return q.correctIndex>=0&&q.correctIndex<q.options.length&&words.every(w=>hay.includes(w));
 }).map(q=>[keyOf(q),q] as const))).values()):[];
 function practiceFound(arr:Q[]){
  Mode("study");start({id:"",title:"Búsqueda · "+questionQuery.slice(0,60),source_name:"",questions:arr,created_at:new Date().toISOString()},arr,"daily",0);
 }

 const [outcome,setOutcome]=useState("all");
 const due=studyDue<Q>(uid||"");
 const repeated=useMemo(()=>{
 const seen=new Map<string,string[]>();for(const t of tests)for(const [i,q] of t.questions.entries()){const k=q.question.trim().toLowerCase().replace(/\s+/g," ");const names=seen.get(k)||[];names.push(t.title+" · "+(i+1));seen.set(k,names)}
 return [...seen].filter(([,v])=>v.length>1)
 },[tests]);
 const doubts=useDoubts<Q>(uid,keyOf);
 const token=session?.access_token;
 useEffect(()=>{
  let alive=true;
  AdminOwner(null);
  if(uid&&token)void (async()=>{
   try{const r=await supabase.rpc("es_administrador");if(alive&&!r.error&&r.data===true)AdminOwner(uid);}catch{}
  })();
  return()=>{alive=false};
 },[uid,token]);

 type Saved={active:T;qs:Q[];answers:Record<number,number>;mode:string;kind:string;seconds:number;timed:boolean;penalty:number};
 type Activity={id:string;result_id?:string|null;study_date:string;test_title:string;test_type:string;score:number;correct:number;incorrect:number;unanswered:number;total:number};

 const [pending,Pending]=useState<Saved|null>(null),[loaded,Loaded]=useState(false);
 const queue=useRef<Promise<void>>(Promise.resolve());
 const [studyDays,StudyDays]=useState<string[]>([]),[plans,Plans]=useState<Record<string,string>>({}),[month,Month]=useState(()=>new Date(new Date().getFullYear(),new Date().getMonth(),1)),[selected,Selected]=useState(dailyDate()),[planText,PlanText]=useState("");
 const [activities,Activities]=useState<Activity[]>([]),[calendarReady,CalendarReady]=useState(false),[calendarBusy,CalendarBusy]=useState(false);
 const [deleteTarget,DeleteTarget]=useState<string|null>(null),[deleteMessage,DeleteMessage]=useState("");
 const [backupBusy,BackupBusy]=useState(false);
 const [celebrate,Celebrate]=useState(false);
 const previousMedals=useRef<{user:string;count:number}|null>(null);

 const pool=Array.from(new Map(tests.flatMap(t=>t.questions.filter(q=>q.correctIndex>=0&&q.correctIndex<q.options.length).map(q=>[keyOf(q),q] as const))).values());

 const sortedTests=[...tests].sort((a,b)=>{
  if(libraryOrder==="recent")return b.created_at.localeCompare(a.created_at);
  const number=(t:T)=>{const m=t.title.match(/\bTEST[\s_-]*(\d+)/i);return m?Number(m[1]):null;};
  const x=number(a),y=number(b);
  if(x===null&&y!==null)return 1;
  if(y===null&&x!==null)return -1;
  if(x!==null&&y!==null&&x!==y)return libraryOrder==="asc"?x-y:y-x;
  return b.created_at.localeCompare(a.created_at);
 });

 const normalCount=tests.filter(t=>categoryOf(t)==="normal").length;
 const reviewCount=tests.length-normalCount;
 const forTest=(t:T)=>results.filter(r=>r.test_id?r.test_id===t.id:tituloVisible(r.test_title)===t.title&&tests.filter(v=>v.title===t.title).length===1).sort((a,b)=>b.created_at.localeCompare(a.created_at));
 const errorKeys=new Set(errors.map(e=>e.question_key));const visibleTests=sortedTests.filter(t=>{if(categoryOf(t)!==libraryCategory)return false;
 const latest=forTest(t)[0];return outcome==="all"||(!latest?outcome==="pending":outcome===(Number(latest.score)>=5?"pass":"fail"))});

 function newTest(category:TestCategory=libraryCategory){
  ImportCategory(category);V("create");
 }

 useEffect(()=>{
  if(!session?.user?.id){DailyHistory([]);return;}
  try{DailyHistory(JSON.parse(localStorage.getItem("daily-history-"+session.user.id)||"[]"));}
  catch{DailyHistory([]);}
 },[session?.user?.id]);

 useEffect(()=>{
  supabase.auth.getSession().then(({data})=>{S(data.session);Ready(true)});
  const {data}=supabase.auth.onAuthStateChange((_e,s)=>S(s));
  return()=>data.subscription.unsubscribe();
 },[]);

 useEffect(()=>{
  if(token)refresh();
  else{Tests([]);Results([]);Errors([]);LibraryCategory("normal");ImportCategory("normal");V("library");}
 },[token]);

 useEffect(()=>{
  if(view!=="exam"||done||saving||seconds<=0)return;
  const id=setInterval(()=>Seconds(s=>Math.max(0,s-1)),1000);
  return()=>clearInterval(id);
 },[view,done,saving,seconds>0]);

 useEffect(()=>{
  if(view==="exam"&&!done&&seconds===0&&timed.current)latestFinish.current();
 },[view,done,seconds]);

 async function allRows(table:string,user:string){
  const data:any[]=[];
  for(let offset=0;;offset+=200){
   const r=await supabase.from(table).select("*").eq("user_id",user).order("created_at",{ascending:false}).order("id").range(offset,offset+199);
   if(r.error)return {data:null,error:r.error};
   data.push(...(r.data||[]));
   if((r.data||[]).length<200)return {data,error:null};
  }
 }

 async function loadCalendar(user:string){
  const [c,a]=await Promise.all([supabase.from("study_calendar").select("*").eq("user_id",user),allRows("study_activity",user)]);
  if(c.error||a.error)throw Error(c.error?.message||a.error?.message);
  return {
   days:(c.data||[]).filter(x=>x.studied).map(x=>x.study_date as string),
   items:Object.fromEntries((c.data||[]).filter(x=>x.objective).map(x=>[x.study_date,x.objective])) as Record<string,string>,
   activities:(a.data||[]) as Activity[]
  };
 }

 useEffect(()=>{
  let alive=true;
  CalendarReady(false);StudyDays([]);Plans({});Activities([]);PlanText("");
  if(uid){
   const user=uid;
   loadCalendar(user).then(async data=>{
    const key="study-calendar-"+user;
    let old:{days?:string[];plans?:Record<string,string>}={};
    try{old=JSON.parse(localStorage.getItem(key)||"{}");}catch{}
    const dates=Array.from(new Set([...(old.days||[]),...Object.keys(old.plans||{})]));
    for(const d of dates){
     const row={user_id:user,study_date:d,objective:data.items[d]||old.plans?.[d]||"",studied:data.days.includes(d)||(old.days||[]).includes(d)};
     const r=await supabase.from("study_calendar").upsert(row,{onConflict:"user_id,study_date"});
     if(r.error)throw r.error;
    }
    if(dates.length){localStorage.removeItem(key);data=await loadCalendar(user);}
    if(alive){StudyDays(data.days);Plans(data.items);Activities(data.activities);CalendarReady(true);}
   }).catch(e=>{if(alive)M("No se pudo cargar el calendario: "+e.message);});
  }
  return()=>{alive=false;};
 },[uid]);

 useEffect(()=>{PlanText(plans[selected]||"");},[selected,plans]);

 async function saveCalendarDay(objective?:string,marked?:boolean){
  if(!uid||!calendarReady||calendarBusy)return;
  CalendarBusy(true);
  try{
   const row={user_id:uid,study_date:selected,...(objective!==undefined?{objective}:{}),...(marked!==undefined?{studied:marked}:{})};
   const r=await supabase.from("study_calendar").upsert(row,{onConflict:"user_id,study_date"});
   if(r.error)throw r.error;
   const data=await loadCalendar(uid);
   StudyDays(data.days);Plans(data.items);Activities(data.activities);M("Calendario actualizado.");
  }catch(e:any){M("No se pudo guardar el calendario: "+e.message);}
  finally{CalendarBusy(false);}
 }

 async function reloadProgress(){
  if(!uid)return;
  const data=await loadCalendar(uid);
  StudyDays(data.days);Plans(data.items);Activities(data.activities);
  await refresh();
 }

 async function deleteActivity(r:Activity){
  if(!uid||calendarBusy)return;
  CalendarBusy(true);DeleteMessage("Eliminando registro…");
  try{
   const response=await supabase.rpc("delete_study_attempt",{p_id:r.id});
   if(response.error)throw response.error;
   const data=await loadCalendar(uid);
   if(data.activities.some(x=>x.id===r.id))throw Error("Supabase no ha eliminado el registro. Revisa los permisos.");
   if(r.test_type==="daily"){
    const index=dailyHistory.findIndex(x=>x.test_title===r.test_title&&localDay(new Date(x.created_at))===r.study_date&&Number(x.score)===Number(r.score));
    const next=dailyHistory.filter((_,i)=>i!==index);
    localStorage.setItem("daily-history-"+uid,JSON.stringify(next));DailyHistory(next);
   }
   await reloadProgress();DeleteTarget(null);
   DeleteMessage("Registro eliminado correctamente. Los errores acumulados se conservan.");
   M("Registro eliminado correctamente.");
  }catch(e:any){
   DeleteMessage("No se pudo eliminar: "+(e?.message||String(e)));M("No se pudo eliminar: "+e.message);
  }finally{CalendarBusy(false);}
 }

 async function deleteResult(r:R){
  if(!uid||calendarBusy||!calendarReady||!confirm("¿Eliminar este resultado? El test original y los errores acumulados se conservarán."))return;
  const linked=activities.find(a=>a.result_id===r.id);
  if(linked){await deleteActivity(linked);return;}
  CalendarBusy(true);
  try{
   const response=await supabase.from("results").delete().eq("user_id",uid).eq("id",r.id).select("id");
   if(response.error)throw response.error;
   if(!response.data?.length)throw Error("No se pudo borrar el resultado. Revisa los permisos de Supabase.");
   await reloadProgress();M("Resultado eliminado.");
  }catch(e:any){M(e.message);}
  finally{CalendarBusy(false);}
 }

 async function resetProgress(){
  if(!uid||calendarBusy||!calendarReady||saving||!confirm("¿Reiniciar TODO el progreso? Se borrarán resultados, errores, actividad, objetivos y examen pendiente. Los tests originales se conservarán. Esta acción no se puede deshacer."))return;
  CalendarBusy(true);
  try{
   for(const table of ["study_activity","results","question_errors","study_calendar"]){
    const response=await supabase.from(table).delete().eq("user_id",uid);
    if(response.error)throw response.error;
    const check=await supabase.from(table).select("user_id",{count:"exact",head:true}).eq("user_id",uid);
    if(check.error)throw check.error;
    if(check.count!==0)throw Error("Quedan registros en "+table+". Revisa los permisos.");
   }
   await persist(null);
   localStorage.removeItem("daily-history-"+uid);
   localStorage.removeItem("study-calendar-"+uid);
   DailyHistory([]);DeleteTarget(null);DeleteMessage("");
   M("Progreso reiniciado. Tus tests se conservan.");
  }catch(e:any){M("Reinicio incompleto: "+e.message);}
  finally{
   try{await reloadProgress();}catch(e:any){M("No se pudo actualizar: "+e.message);}
   CalendarBusy(false);
  }
 }

 const backupTables=["tests","results","question_errors","study_calendar","study_activity","saved_exams"] as const;
 const backupKeys:Record<string,string>={tests:"id",results:"id",question_errors:"user_id,question_key",study_calendar:"user_id,study_date",study_activity:"id",saved_exams:"user_id"};

 async function downloadBackup(){
  if(!uid||backupBusy)return;
  BackupBusy(true);
  try{
   await queue.current;
   const tables:Record<string,any[]>={};
   for(const table of backupTables){
    const rows:any[]=[];
    for(let offset=0;;offset+=200){
     let query=supabase.from(table).select("*").eq("user_id",uid);
     for(const key of backupKeys[table].split(","))query=query.order(key);
     const r=await query.range(offset,offset+199);
     if(r.error)throw r.error;
     rows.push(...(r.data||[]));
     if((r.data||[]).length<200)break;
    }
    tables[table]=rows;
   }
   const data={format:"rincon-lucia",version:1,user_id:uid,created_at:new Date().toISOString(),tables,dailyHistory};
   const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));
   const a=document.createElement("a");
   a.href=url;a.download="El_Rincon_de_Lucia_"+dailyDate()+".json";
   document.body.appendChild(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
   M("Copia de seguridad descargada.");
  }catch(e:any){M("No se pudo descargar la copia: "+e.message);}
  finally{BackupBusy(false);}
 }

 async function restoreBackup(file?:File){
  if(!file||!uid||backupBusy)return;
  BackupBusy(true);let started=false;
  try{
   const data=JSON.parse(await file.text());
   if(data.format!=="rincon-lucia"||data.version!==1||data.user_id!==uid||!data.tables||!Array.isArray(data.dailyHistory))throw Error("Archivo incompatible o perteneciente a otra cuenta.");
   for(const table of backupTables){
    const rows=data.tables[table];
    if(!Array.isArray(rows)||rows.some((r:any)=>!r||typeof r!=="object"||r.user_id!==uid||backupKeys[table].split(",").some(k=>typeof r[k]!=="string"||!r[k])))throw Error("Datos no válidos en "+table);
   }
   if(data.dailyHistory.some((r:any)=>!r||typeof r.id!=="string"||typeof r.test_title!=="string"||typeof r.created_at!=="string"||typeof r.score!=="number"))throw Error("Historial diario no válido.");
   if(!confirm("¿Recuperar los registros que faltan de esta copia? Se conservarán los registros actuales y no se sustituirán los existentes. Guarda antes una copia actual."))return;
   started=true;
   await queue.current;
   for(const table of backupTables){
    const rows=table==="tests"?data.tables[table].map((r:any)=>({...r,category:r.category==="repaso"?"repaso":"normal"})):data.tables[table];
    for(let i=0;i<rows.length;i+=100){
     const r=await supabase.from(table).upsert(rows.slice(i,i+100),{onConflict:backupKeys[table],ignoreDuplicates:true});
     if(r.error)throw Error(table+": "+r.error.message);
    }
   }
   const next=Array.from(new Map<string,R>([...data.dailyHistory,...dailyHistory].map((r:R)=>[r.id,r])).values()).sort((a,b)=>b.created_at.localeCompare(a.created_at));
   localStorage.setItem("daily-history-"+uid,JSON.stringify(next));
   DailyHistory(next);
   await reloadProgress();
   const saved=await supabase.from("saved_exams").select("exam_data").eq("user_id",uid).maybeSingle();
   if(saved.error)throw saved.error;
   Pending(saved.data?.exam_data as Saved||null);
   M("Restauración finalizada. Se conservaron los registros existentes.");
  }catch(e:any){
   M((started?"Restauración posiblemente parcial: ":"No se pudo restaurar: ")+e.message);
   if(started)try{await reloadProgress();}catch{}
  }finally{BackupBusy(false);}
 }

 function localDay(d:Date){
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
 }

 const studied=new Set([...studyDays,...activities.map(r=>r.study_date),...results.map(r=>localDay(new Date(r.created_at))),...dailyHistory.map(r=>localDay(new Date(r.created_at)))]);
 const dayActivities=activities.filter(r=>r.study_date===selected);
 const today=localDay(new Date());
 let streak=0;
 const cursor=new Date();
 if(!studied.has(today))cursor.setDate(cursor.getDate()-1);
 while(studied.has(localDay(cursor))){streak++;cursor.setDate(cursor.getDate()-1);}

 useEffect(()=>{
  let alive=true;Pending(null);Loaded(false);
  if(uid){
   supabase.from("saved_exams").select("exam_data").eq("user_id",uid).maybeSingle().then(({data,error})=>{
    if(!alive)return;
    if(error){M("No se pudo consultar el examen pendiente: "+error.message);return;}
    Pending(data?.exam_data as Saved||null);Loaded(true);
   });
  }
  return()=>{alive=false;};
 },[uid]);

 function snapshot():Saved|null{
  return active?{active,qs,answers,mode,kind,seconds,timed:timed.current,penalty}:null;
 }

 function persist(data:Saved|null){
  const user=uid;
  const task=queue.current.catch(()=>{}).then(async()=>{
   if(!user)throw Error("Sesión no disponible");
   const r=data?await supabase.from("saved_exams").upsert({user_id:user,exam_data:data,updated_at:new Date().toISOString()}):await supabase.from("saved_exams").delete().eq("user_id",user);
   if(r.error)throw r.error;
   Pending(data);
  });
  queue.current=task;return task;
 }

 useEffect(()=>{
  if(!loaded||view!=="exam"||done||saving||!active||finishing.current)return;
  const data=snapshot();if(!data)return;
  const id=setTimeout(()=>{if(!finishing.current)persist(data).catch(e=>M("No se pudo guardar automáticamente: "+e.message));},400);
  return()=>clearTimeout(id);
 },[loaded,view,done,saving,active,qs,answers,mode,kind,penalty]);

 const currentSnapshot=useRef<Saved|null>(null);
 currentSnapshot.current=snapshot();

 useEffect(()=>{
  if(!loaded||view!=="exam"||done||saving||!active)return;
  const id=setInterval(()=>{
   const data=currentSnapshot.current;
   if(data&&!finishing.current)persist(data).catch(e=>M("No se pudo guardar: "+e.message));
  },15000);
  return()=>clearInterval(id);
 },[loaded,view,done,saving,active]);

 async function saveExit(){
  const data=snapshot();if(!data||saving)return;
  Saving(true);
  try{await persist(data);V("library");M("Examen guardado correctamente.");}
  catch(e:any){M("No se pudo guardar: "+e.message);}
  finally{Saving(false);}
 }

 function resume(){
  if(!pending||saving)return;
  finishing.current=false;timed.current=pending.timed;
  Active(pending.active);Qs(pending.qs);A(pending.answers);Mode(pending.mode);
  Kind(pending.kind);Penalty(pending.penalty);Seconds(pending.seconds);
  Done(false);Score(null);M("");V("exam");
 }

 async function discard(){
  if(!confirm("¿Descartar el examen pendiente?"))return;
  Saving(true);
  try{await persist(null);}
  catch(e:any){M(e.message);}
  finally{Saving(false);}
 }

 async function refresh(){
  const [t,r,e]=await Promise.all([
   supabase.from("tests").select("*").order("created_at",{ascending:false}),
   allRows("results",uid),
   supabase.from("question_errors").select("*")
  ]);
  Tests((t.data||[]).map((test:T)=>({...test,title:tituloVisible(test.title)})));Results(r.data||[]);
  if(e.error)M(e.error.message);else Errors(e.data||[]);
 }

 async function auth(e:React.FormEvent){
  e.preventDefault();
  const x=signup?await supabase.auth.signUp({email,password}):await supabase.auth.signInWithPassword({email,password});
  M(x.error?.message||(signup?"Cuenta creada. Revisa tu correo si se solicita confirmación.":""));
 }

 async function readFile(file?:File){
  if(!file||busy)return;
  pdfQuestions.current=null;
  Material("");Draft([]);Source(file.name);
  Title(tituloVisible(file.name.replace(/\.[^.]+$/,"")));
  M("Leyendo documento…");Busy(true);
  try{
   let text="";
   if(file.name.toLowerCase().endsWith(".pdf")){
    const pdfjs=await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc=`https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;
    const pdf=await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;
    const pages:string[]=[],lines:PDFLine[]=[];
    let visualOK=true;
    try{
     for(let i=1;i<=pdf.numPages;i++){
      const p=await pdf.getPage(i),c=await p.getTextContent();
      pages.push(c.items.map((x:any)=>(x.str||"")+(x.hasEOL?"\n":" ")).join(""));
      if(visualOK){
       try{lines.push(...await readUnderlinedPage(p,c));}
       catch{visualOK=false;}
      }
     }
    }finally{await pdf.destroy();}
    text=pages.join("\n");
    if(visualOK)pdfQuestions.current=questionsFromUnderlines(lines);
    if(pdfQuestions.current){
     const old=parseTest(text);
     if(old.length>0&&old.length!==pdfQuestions.current.length)pdfQuestions.current=null;
    }
   }else if(file.name.toLowerCase().endsWith(".docx")){
    const mammoth=await import("mammoth/mammoth.browser");
    text=(await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()})).value;
   }else if(file.name.toLowerCase().endsWith(".txt")){
    text=await file.text();
   }else throw Error("Formato no válido. Usa PDF, DOCX o TXT.");
   if(text.trim().length<20)throw Error("No se ha extraído texto suficiente. Si el PDF es un escaneo, necesita OCR.");
   if(text.length>90000)throw Error("Documento demasiado largo. Divídelo en partes.");
   Material(text);
   M(pdfQuestions.current?`PDF leído: ${pdfQuestions.current.length} respuestas subrayadas detectadas.`:`Documento leído: ${text.length.toLocaleString("es-ES")} caracteres.`);
  }catch(e:any){pdfQuestions.current=null;M(e.message);}
  finally{Busy(false);}
 }

 async function generate(){
  if(!token)return;
  Busy(true);
  try{
   const questions=pdfQuestions.current||parseTest(material);
   if(!questions.length)throw Error("No se detectaron preguntas numeradas con opciones A), B), C)… Prueba un TXT o Word con ese formato, o añade preguntas manualmente.");
   Draft(questions);
   M(`Detectadas ${questions.length} preguntas. Respuestas identificadas: ${questions.filter(q=>q.correctIndex>=0).length}. Revisa las soluciones.`);
  }catch(e:any){M(e.message);}
  finally{Busy(false);}
 }

 async function saveImport(){
  if(busy||!draft.length||draft.some(q=>q.correctIndex<0||q.correctIndex>=q.options.length||!q.question.trim()||q.options.some(o=>!o.trim())))return;
  Busy(true);
  try{
   const saved=await supabase.from("tests").insert({title:tituloVisible(title)||"Test importado",source_name:source,questions:draft,category:importCategory});
   if(saved.error)throw saved.error;
   Draft([]);await refresh();LibraryCategory(importCategory);V("library");
   M(importCategory==="repaso"?"Test de repaso importado correctamente.":"Test normal importado correctamente.");
  }catch(e:any){M(e.message);}
  finally{Busy(false);}
 }

 function start(t:T,questions:Q[],type:string,minutes:number){
  if(!loaded||saving){M("Espera a que se cargue el guardado.");return;}
  if(pending&&!confirm("Hay un examen pendiente. ¿Quieres sustituirlo?"))return;
  finishing.current=false;timed.current=minutes>0;Kind(type);Active(t);Qs(questions);A({});
  Done(false);Score(null);Seconds(minutes*60);V("exam");
 }

 function open(t:T){
  start(t,shuffle?randomize(t.questions):[...t.questions],"normal",limit);
 }

 const coachRuns=activities.filter(r=>r.study_date===today&&r.test_title?.startsWith("Sesión personalizada")).length;
 const coach=useMemo(()=>{
  const failed=new Map(errors.map(e=>[e.question_key,e.times_failed]));
  const seed=today+uid+"plan"+coachRuns;
  return [30,5,10,15].map(size=>luciaPlan(tests,results,failed,seed,size))
 },[tests,results,errors,uid,today,coachRuns]);
 function personalizedTest(index:number){
  const arr=coach[index].questions;
  if(!arr.length||pending||!loaded||saving)return;
  Mode("study");M("");
  start({id:"",title:"Sesión personalizada · Mi entrenador · "+dailyDate(),source_name:"",questions:arr,created_at:new Date().toISOString()},arr,"daily",0);
 }

 function startDaily(){
  if(pool.length<dailyCount){M(`Solo hay ${pool.length} preguntas distintas. Elige una cantidad menor.`);return;}
  const date=dailyDate(),seed=date+session.user.id;
  const ordered=[...pool].sort((a,b)=>keyOf(a).localeCompare(keyOf(b)));
  const arr=seeded(ordered,seed).slice(0,dailyCount).map(q=>{
   const order=seeded(q.options.map((_,i)=>i),seed+keyOf(q));
   return {...q,options:order.map(i=>q.options[i]),correctIndex:order.indexOf(q.correctIndex)};
  });
  Mode(dailyMode);M("");
  start({id:"",title:`Reto diario · ${date}`,source_name:"",questions:arr,created_at:new Date().toISOString()},arr,"daily",dailyCount);
 }

 function official(){
 const stems=new Set<string>();
 const arr=randomize(pool).filter(q=>{const k=q.question.trim().toLowerCase();if(q.options.length!==3||stems.has(k))return false;stems.add(k);return true}).slice(0,85);
 if(arr.length<85){M("Solo hay "+arr.length+" enunciados diferentes de tres opciones. El simulacro de bases necesita 85. Utiliza el personalizado.");return}
 Mode("exam");Penalty(.5);start({id:"",title:"PL Melilla · 80 + 5 reservas",source_name:"",questions:arr,created_at:new Date().toISOString()},arr,"sim",90)
 }
 function startSpecial(type:string){
  let arr=type==="errors"?errors.map(e=>({question:e.question,options:e.options,correctIndex:e.correct_index,explanation:e.explanation||""})):pool;
  if(!arr.length){M("No hay preguntas disponibles.");return;}
  if(type==="sim"&&arr.length<simCount){M(`Solo hay ${arr.length} preguntas distintas. Elige una cantidad menor.`);return;}
  arr=randomize(arr);
  if(type==="sim"){
   arr=arr.slice(0,simCount);
   if(mix)arr=arr.map(q=>{
    const order=randomize(q.options.map((_,i)=>i));
    return {...q,options:order.map(i=>q.options[i]),correctIndex:order.indexOf(q.correctIndex)};
   });
   Mode("exam");
  }
  start({id:"",title:type==="sim"?"Simulacro de examen":"Test de errores",source_name:"",questions:arr,created_at:new Date().toISOString()},arr,type,type==="sim"?simTime:0);
 }

 async function finish(){
  if(done||!active||finishing.current||saving)return;
  finishing.current=true;Done(true);
  const bases=kind==="sim"&&active.title==="PL Melilla · 80 + 5 reservas";
 const scored=bases?qs.slice(0,80):qs;
 const valid=scored.filter(q=>q.correctIndex>=0);
 gradeDue<Q>(uid||"",scored,keyOf,(q,i)=>answers[i]===q.correctIndex||q.correctIndex<0);
  const correct=scored.reduce((n,q,i)=>n+(q.correctIndex>=0&&answers[i]===q.correctIndex?1:0),0);
  const wrong=scored.filter((q,i)=>q.correctIndex>=0&&answers[i]!==undefined&&answers[i]!==q.correctIndex).length;
  const blank=valid.length-correct-wrong;
  const grade=valid.length?Math.round(Math.max(0,correct-wrong*(kind==="sim"?penalty:0))/valid.length*1000)/100:0;
  Score({correct,total:valid.length||qs.length,grade,wrong,blank});
  try{
   const current=await supabase.from("question_errors").select("*");
   if(current.error)throw current.error;
   const known=new Map<string,ErrorRow>((current.data||[]).map((e:ErrorRow)=>[e.question_key,e]));
   const seen=new Set<string>();
   for(let i=0;i<scored.length;i++){
    const q=qs[i],key=keyOf(q);
    if(seen.has(key)||q.correctIndex<0||answers[i]===undefined)continue;
    seen.add(key);
    const old=known.get(key);
    if(answers[i]!==q.correctIndex){
     const r=await supabase.from("question_errors").upsert({user_id:session.user.id,question_key:key,question:q.question,options:q.options,correct_index:q.correctIndex,explanation:q.explanation,source_title:active.title,times_failed:(old?.times_failed||0)+1,consecutive_correct:0,updated_at:new Date().toISOString()},{onConflict:"user_id,question_key"});
     if(r.error)throw r.error;
    }else if(old&&(kind==="errors"||(kind==="daily"&&active.title.startsWith("Sesión personalizada")))){
     const streak=old.consecutive_correct+1;
     const r=streak>=2?await supabase.from("question_errors").delete().eq("question_key",key):await supabase.from("question_errors").update({consecutive_correct:streak}).eq("question_key",key);
     if(r.error)throw r.error;
    }
   }
  }catch(e:any){M("No se pudieron guardar todos los errores: "+e.message);}
  if(kind==="daily"){
   const entry:R={id:String(Date.now()),test_title:active.title,score:grade,correct,total:valid.length||qs.length,created_at:new Date().toISOString()};
   const next=[entry,...dailyHistory].slice(0,365);DailyHistory(next);
   try{localStorage.setItem("daily-history-"+session.user.id,JSON.stringify(next));}
   catch{M("No se pudo guardar el historial diario en este navegador.");}
  }
  let resultId:string|null=null;
  if(kind==="normal"){
   const r=await supabase.from("results").insert({test_id:active.id,test_title:active.title,score:grade,correct,total:valid.length||qs.length}).select("id").single();
   if(r.error)M("No se pudo guardar el resultado: "+r.error.message);else resultId=r.data.id;
  }
  if(uid&&(kind!=="normal"||resultId)){
   try{
    const r=await supabase.from("study_activity").insert({user_id:uid,result_id:resultId,study_date:localDay(new Date()),test_title:active.title,test_type:kind,score:grade,correct,incorrect:wrong,unanswered:blank,total:valid.length||qs.length}).select().single();
    if(r.error)throw r.error;
    Activities(prev=>[r.data as Activity,...prev]);
   }catch(e:any){M("No se pudo registrar el test en el calendario: "+e.message);}
  }
  try{await persist(null);}catch(e:any){M("No se pudo eliminar el examen pendiente: "+e.message);}
  await refresh();
 }

 latestFinish.current=finish;

 async function changeCategory(t:T){
  if(!uid||changingCategory)return;
  const next:TestCategory=categoryOf(t)==="normal"?"repaso":"normal";
  if(!confirm(`¿Mover «${t.title}» a ${next==="repaso"?"Test de repaso":"Test normales"}? Se conservarán sus preguntas y resultados.`))return;
  ChangingCategory(t.id);
  try{
   const r=await supabase.from("tests").update({category:next}).eq("id",t.id).eq("user_id",uid).select("id,category").maybeSingle();
   if(r.error)throw r.error;
   if(!r.data||r.data.category!==next)throw Error("No se pudo cambiar la categoría. Revisa los permisos de Supabase.");
   Tests(prev=>prev.map(x=>x.id===t.id?{...x,category:next}:x));
   M(next==="repaso"?"Test movido a Test de repaso.":"Test movido a Test normales.");
  }catch(e:any){M("No se pudo cambiar la categoría: "+e.message);}
  finally{ChangingCategory(null);}
 }

 async function del(t:T){
  if(!uid||adminOwner!==uid||t.user_id!==uid||deletingTestRef.current||saving)return;
  if(pending?.active?.id===t.id){M("Termina o descarta el examen pendiente antes de eliminar este test.");return;}
  const when=new Date(t.created_at).toLocaleString("es-ES");
  if(!confirm(`¿Eliminar «${t.title}»?\n${t.questions.length} preguntas · Subido: ${when}\nSe eliminará solo este test de la biblioteca compartida. Los resultados guardados se conservan. No se puede deshacer.`))return;
  deletingTestRef.current=true;DeletingTest(t.id);
  try{
   const u=await supabase.auth.getUser();
   if(u.error||u.data.user?.id!==uid)throw Error("Vuelve a iniciar sesión.");
   const admin=await supabase.rpc("es_administrador");
   if(admin.error||admin.data!==true)throw Error("Solo la administradora puede eliminar test.");
   const r=await supabase.from("tests").delete().eq("id",t.id).eq("user_id",uid).select("id");
   if(r.error)throw r.error;
   if(r.data?.length!==1||r.data[0].id!==t.id)throw Error("No se pudo confirmar la eliminación. Revisa tus permisos.");
   Tests(prev=>prev.filter(x=>x.id!==t.id));
   M(`Test eliminado: ${t.title}. Actualiza los test descargados en la app para reflejar el cambio.`);
   try{await refresh();}catch{}
  }catch(e:any){M("No se pudo eliminar: "+(e?.message||String(e)));}
  finally{deletingTestRef.current=false;DeletingTest(null);}
 }

 const attempts=[...activities,...results.filter(r=>!activities.some(a=>a.result_id===r.id)).map(r=>({...r,study_date:localDay(new Date(r.created_at)),test_type:"normal"}))];
 const days=Array.from(new Set([...studyDays,...attempts.map(a=>a.study_date)])).sort();
 let longest=0,run=0,last=0;
 for(const day of days){const n=Date.parse(day)/86400000;run=n===last+1?run+1:1;longest=Math.max(longest,run);last=n;}
 const n=attempts.length,high=attempts.filter(a=>Number(a.score)>=9).length,perfect=attempts.filter(a=>Number(a.score)===10).length,reviewed=activities.filter(a=>a.test_type==="errors").reduce((sum,a)=>sum+Number(a.correct||0),0);
 const medals=[
  {icon:"🌱",name:"El primer paso",value:n,target:1,desc:"Completar el primer test"},
  {icon:"🥉",name:"En marcha",value:n,target:10,desc:"Completar 10 tests"},
  {icon:"🥈",name:"Imparable",value:n,target:25,desc:"Completar 25 tests"},
  {icon:"🥇",name:"Esfuerzo de oro",value:n,target:50,desc:"Completar 50 tests"},
  {icon:"🏆",name:"Camino a la plaza",value:n,target:100,desc:"Completar 100 tests"},
  {icon:"🎯",name:"Puntería perfecta",value:perfect,target:1,desc:"Conseguir un 10"},
  {icon:"🔥",name:"Constancia",value:longest,target:7,desc:"Estudiar 7 días seguidos"},
  {icon:"💎",name:"Brillante",value:high,target:5,desc:"Conseguir 5 notas de 9 o más"},
  {icon:"🧠",name:"De los errores se aprende",value:reviewed,target:50,desc:"Sumar 50 aciertos en repasos de errores"},
  {icon:"👑",name:"Nada te detiene",value:n,target:200,desc:"Completar 200 tests"},
  {icon:"📚",name:"Disciplina",value:days.length,target:30,desc:"Estudiar 30 días diferentes"}
 ];
 medals.push({icon:"💜",name:"Orgullosa de ti",value:medals.filter(m=>m.value>=m.target).length,target:11,desc:"Desbloquear los demás logros"});
 const unlocked=medals.filter(m=>m.value>=m.target).length,xp=n*25;
 const levels=[0,100,250,500,1000,2500,5000],names=["Comienza tu sueño","Pequeños grandes pasos","Construyendo tu futuro","Más fuerte cada día","Imparable","Tu plaza te espera","A por tu sueño"];
 const level=levels.filter(x=>xp>=x).length,next=levels[level];

 useEffect(()=>{
  if(!uid||!calendarReady){previousMedals.current=null;return;}
  const prev=previousMedals.current;
  previousMedals.current={user:uid,count:unlocked};
  if(prev!==null&&prev.user===uid&&unlocked>prev.count){
   Celebrate(true);
   const timer=setTimeout(()=>Celebrate(false),4500);
   return()=>{clearTimeout(timer);Celebrate(false);};
  }
 },[uid,calendarReady,unlocked]);

 if(!ready)return <main className="center">Cargando El rincón de Lucía…</main>;

 if(!session)return <main className="auth">
  <div className="logo">MA</div>
  <p className="eyebrow">TU ESPACIO DE ESTUDIO</p>
  <h1>Mi Academia</h1>
  <p className="muted">Tus temarios, tus exámenes, tu progreso.</p>
  <form className="authbox" onSubmit={auth}>
   <h2>{signup?"Crear cuenta":"Bienvenida de nuevo"}</h2>
   <label>Correo<input type="email" required value={email} onChange={e=>E(e.target.value)}/></label>
   <label>Contraseña<input type="password" minLength={8} required value={password} onChange={e=>P(e.target.value)}/></label>
   <button className="primary full">{signup?"Registrarme":"Entrar"}</button>
   <button type="button" className="link" onClick={()=>Signup(!signup)}>{signup?"Ya tengo cuenta":"Crear una cuenta"}</button>
   {msg&&<p className="notice">{msg}</p>}
  </form>
 </main>;

 return <div className="shell"><style>{`
section.studyPlan{padding:10px 13px!important;margin:6px 0!important;border-radius:12px!important;min-width:0}
section.studyPlan h2{font-size:15px!important;margin:0}
section.studyPlan p{margin:3px 0!important;font-size:13px!important;line-height:1.35!important}
section.studyPlan p:last-child{font-size:12px!important}
section.studyPlan button{padding:8px 6px!important;min-height:37px!important;font-size:13px!important;flex:1 1 112px!important}
@media(min-width:840px){section.studyPlan{display:grid;grid-template-columns:minmax(0,1fr) minmax(270px,37%);align-items:center;column-gap:15px}section.studyPlan>div:last-of-type{grid-column:2;grid-row:1/5}section.studyPlan>p,section.studyPlan>div:first-child{grid-column:1}}
@media(pointer:coarse){section.studyPlan button{min-height:42px!important}}

.compactNav{display:none}
.shell .main:has(.luciaIntro)>header{display:none}
.shell .main:has(.luciaIntro){padding-top:10px}
.shell .luciaIntro{display:grid;grid-template-columns:1.3fr 1fr;gap:8px;align-items:stretch}
.shell .luciaIntro .hero{margin:0;padding:9px 14px;box-shadow:none;border-radius:12px}
.shell .luciaIntro .hero h2{font-size:16px;margin:0;max-width:100%}
.shell .luciaIntro .hero p{font-size:13px!important;display:inline;margin:0!important;line-height:1.4}
.shell .luciaIntro .hero p:last-child{font-size:12px!important;margin-left:5px!important}
.shell .luciaIntro .hero .eyebrow{display:none}
.shell .luciaIntro .stats{margin:0;gap:5px;grid-template-columns:repeat(3,minmax(0,1fr))}
.shell .luciaIntro .stats div{padding:6px;display:flex;flex-direction:column-reverse;justify-content:center;text-align:center;border-radius:11px;box-shadow:none;gap:3px}
.shell .luciaIntro .stats div:before{display:none}
.shell .luciaIntro .stats small{font-size:11px;line-height:1.25}
.shell .luciaIntro .stats b{font-size:18px;margin:0}
.toolGroup{margin:6px 0}
.toolGroup>summary{cursor:pointer;color:#4e398d;background:#f1edfc;font-weight:600;font-size:13px;border-radius:8px;padding:8px 10px}
.libraryTools{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px}
.libraryTools>details{padding:7px 10px!important;margin:0!important;font-size:13px!important;flex:1 1 auto;min-width:0}
.libraryTools>details[open]{flex-basis:100%}
.libraryTools summary{cursor:pointer}
.shell .main>.actions[aria-label]{margin:7px 0!important;gap:6px!important}
.shell .main>.actions[aria-label] button{font-size:13px;padding:8px;border-radius:9px}
.shell .heading{margin:5px 0 8px;gap:6px}
.shell .heading>div{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.shell .heading h2,.shell .heading p{display:none}
.shell .heading label{display:flex;align-items:center;gap:7px;font-size:12px;margin:0}
.shell .heading select{margin:0;padding:6px;width:auto;font-size:12px}
.shell .heading .primary{padding:7px 11px;font-size:12px}
@media(min-width:801px){.shell aside{top:48px!important;height:calc(100dvh - 48px)!important;overflow-y:auto}.campusBar{position:sticky;top:0;z-index:1400}}
@media(max-width:980px){.shell .luciaIntro{grid-template-columns:1fr}.shell .luciaIntro .stats div{flex-direction:row;align-items:center;flex-wrap:wrap;gap:5px}}
@media(max-width:800px){.shell aside{width:100%;display:flex;flex-direction:row;flex-wrap:wrap;gap:4px;padding:5px 12px}.shell aside .brand,.shell aside:not(.showNav) .nav{display:none}.shell aside .compactNav{display:block;color:#442693;background:#f1eeff;font:600 13px system-ui;padding:9px 12px;border-radius:8px}.shell aside .nav{width:auto;padding:8px;font-size:13px}.shell .main:has(.luciaIntro){padding-top:4px}}
@media(max-width:550px){.shell .heading label{font-size:0;gap:0}.shell .heading select{font-size:12px;max-width:165px}.libraryTools>details{flex-basis:100%}}
.shell .cards{gap:5px}
.shell .cards .test{grid-template-columns:auto minmax(0,1fr) auto auto;gap:2px 10px;padding:6px 10px;overflow:visible;min-height:0}
.shell .cards .test>.stamp{grid-area:1/3/3/4;font-size:12px;line-height:1.35}
.shell .cards .test>.actions{grid-area:1/4/3/5;gap:4px}
.shell .cards .test>.stamp summary{color:#563fab;cursor:pointer}
.shell .cards .test>.stamp p{padding:5px 0}
.shell .cards .test>.actions summary{cursor:pointer;list-style:none;padding:0 10px;line-height:32px;font-size:19px;border-radius:8px;background:#f2effc}
.shell .cards .test>.actions details{position:relative}
.shell .cards .test>.actions details div{position:absolute;right:0;top:100%;display:grid;background:white;padding:6px;gap:5px;border:1px solid #e6dff3;border-radius:10px;box-shadow:0 6px 16px #21174322;z-index:5}
.shell .cards .test:has(.actions details[open]){position:relative;z-index:6}
.shell .cards .test:last-child:not(:first-child) .actions details div{top:auto;bottom:100%}
.shell .cards .test .actions button{min-height:31px;font-size:12px}
.shell .cards .test .actions .delete{color:#93223e}
.shell .cards .test .actions .delete-test{background:#fff0f2;border:1px solid #e8bbc5;font-weight:650;white-space:nowrap;min-height:40px}

.shell .hero{padding:12px 16px;margin-bottom:9px}
.shell .hero h2{font-size:21px;margin:2px 0}
.shell .stats{margin:8px 0;gap:7px}.shell .stats div{padding:8px 12px}.shell .stats b{font-size:19px}
@media(min-width:801px){.shell aside{width:174px;padding:12px 9px;gap:5px}.shell .main{margin-left:174px;padding:15px 18px}.shell aside .nav{font-size:12px;padding:8px}.shell aside .brand{margin-bottom:10px}}

/* Compact test list: title and details above a single action row on phones. */
@media(max-width:720px){
.shell .cards .test{grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto auto;gap:3px 6px;padding:8px 10px}
.shell .cards .test .pdf{display:none}
.shell .cards .test>h3{grid-area:1/1/2/3;font-size:13px}
.shell .cards .test>p{grid-area:2/1/3/3;font-size:11px}
.shell .cards .test>.stamp{grid-area:3/1/4/2;min-width:0;font-size:11px;overflow-wrap:anywhere}
.shell .cards .test>.stamp details{display:block;margin:3px 0 0}
.shell .cards .test>.stamp button{font-size:11px;white-space:normal;max-width:100%;padding:5px}
.shell .cards .test>.actions{grid-area:3/2/4/3;display:flex;flex-direction:row;align-items:center;justify-content:flex-end;flex-wrap:nowrap;gap:4px}
.shell .cards .test>.actions>details>summary{display:grid;place-items:center;min-width:40px;padding:0}
.shell .cards .test .actions button{padding:6px 9px;font-size:11px}
.shell .cards .test:has(.stamp details[open])>.stamp{grid-area:3/1/4/3}
.shell .cards .test:has(.stamp details[open])>.actions{grid-area:4/1/5/3}
}
@media(max-width:359px){
.shell .cards .test>.stamp{grid-area:3/1/4/3}
.shell .cards .test>.actions{grid-area:4/1/5/3;justify-content:flex-start;flex-wrap:wrap}
}

@media(pointer:coarse){.shell .cards .test .actions button,.shell .cards .test>.actions summary{min-height:44px;line-height:normal}.shell .cards .test>.actions>details>summary{min-width:44px}}`}</style>
  <aside onClick={e=>{if((e.target as Element).closest(".nav"))e.currentTarget.classList.remove("showNav")}}><button type="button" className="compactNav" onClick={e=>e.currentTarget.parentElement?.classList.toggle("showNav")}>☰ Secciones</button>
   <div className="brand"><span className="logo sm">MA</span> Estudio</div>
   <button onClick={()=>V("library")} className={view==="library"?"nav active":"nav"}>▦ Mi biblioteca</button>
   <button onClick={()=>newTest()} className={view==="create"?"nav active":"nav"}>＋ Crear examen</button>
   <button onClick={()=>V("results")} className={view==="results"?"nav active":"nav"}>▤ Mi progreso</button>
   <button className="nav" onClick={()=>V("errors")}>↻ Test de errores</button>
   <button className="nav" onClick={()=>V("sim")}>⤨ Simulacro de examen</button>
   <button className={view==="daily"?"nav active":"nav"} onClick={()=>V("daily")}>🎯 Reto diario</button>
   <button className={view==="calendar"?"nav active":"nav"} onClick={()=>V("calendar")}>📅 Mi calendario</button>
   <button className={view==="backup"?"nav active":"nav"} onClick={()=>V("backup")}>🛡 Copia de seguridad</button>
   <button className={view==="achievements"?"nav active":"nav"} onClick={()=>V("achievements")}>🏆 Mis logros</button>
   <button className={view==="audio"?"nav active":"nav"} onClick={()=>V("audio")}>🎧 Mi rincón de audio</button>
   
  </aside>

  <main className="main">
 <Desk id={uid||""} active={view==="exam"&&!done} show={view==="library"||view==="results"} rows={attempts.map(r=>({date:r.study_date,total:r.total,correct:r.correct,grade:Number(r.score),topic:r.test_title,mock:r.test_type==="sim"}))}/>
 {view==="library"&&due.length>0&&<button disabled={!!pending||saving} className="primary" onClick={()=>start({id:"",title:"Repaso programado",questions:due,source_name:"",created_at:new Date().toISOString()},due,"errors",0)}>Repaso de hoy · {due.length}</button>}
   <header>
    <div>
     <p className="eyebrow">TU ESPACIO PERSONAL</p>
     <h1>{view==="library"?"Mi biblioteca":view==="create"?"Crear un examen":view==="exam"?"Examen":view==="errors"?"Test de errores":view==="sim"?"Simulacro de examen":view==="daily"?"Reto diario":view==="calendar"?"Mi calendario":view==="backup"?"Copia de seguridad":view==="achievements"?"Mis logros":view==="audio"?"Mi rincón de audio":"Mi progreso"}</h1>
    </div>
    <span className="avatar">M</span>
   </header>

   {msg&&<p className="notice">{msg} <button onClick={()=>M("")}>×</button></p>}

   {celebrate&&<div role="status" className="hero" style={{marginBottom:16}}>
    <style>{`@keyframes luciaConfetti{from{transform:translateY(-15px);opacity:1}to{transform:translateY(25px) rotate(35deg);opacity:0}} @media(prefers-reduced-motion:reduce){.lucia-confetti{animation:none!important}}`}</style>
    <div aria-hidden="true" className="lucia-confetti" style={{animation:"luciaConfetti 2s infinite"}}>🎉 ✨ 💜 🎊 ✨</div>
    <h2>¡Nuevo logro desbloqueado!</h2>
    <p>Estoy orgullosa de cada paso que das. — Carol Glez</p>
    <button onClick={()=>{V("achievements");Celebrate(false);}}>Ver mis logros</button>
   </div>}

   {view==="audio"&&<AudioReader/>}

   {view==="achievements"&&<>
    <div className="hero">
     <p className="eyebrow">CADA PASO CUENTA</p>
     <h2>Nivel {level} · {names[level-1]}</h2>
     <p>{xp} XP · 25 XP por examen completado</p>
     <progress value={next?xp-levels[level-1]:1} max={next?next-levels[level-1]:1} style={{width:"100%",accentColor:"#c4b5fd"}}/>
     <p>{next?`${next-xp} XP para el siguiente nivel`:"¡Nivel máximo alcanzado!"}</p>
    </div>
    <section className="panel" style={{marginTop:16}}>
     <h2>🏆 {unlocked} de {medals.length} logros desbloqueados</h2>
     <progress value={unlocked} max={medals.length} style={{width:"100%",accentColor:"#6940D9"}}/>
     <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:12,marginTop:16}}>
      {medals.map(m=><article key={m.name} style={{border:"1px solid #ddd6fe",borderRadius:16,padding:16,opacity:m.value>=m.target?1:.75}}>
       <div style={{fontSize:32}}>{m.value>=m.target?m.icon:"🔒"}</div>
       <h3>{m.name}</h3><p>{m.desc}</p>
       <progress value={Math.min(m.value,m.target)} max={m.target} style={{width:"100%",accentColor:"#6940D9"}}/>
       <small>{Math.min(m.value,m.target)} / {m.target}</small>
       {m.value>=m.target&&<details><summary>💌 Tu recompensa</summary>
        <p>{m.name==="Esfuerzo de oro"?"Ojalá pudieras verte con los mismos ojos con los que yo te veo. Estoy muy orgullosa de ti.":`Cada paso cuenta, Lucía. ${m.name}: un motivo más para celebrar tu esfuerzo. Estoy a tu lado.`}</p>
        <i>Con todo mi cariño, Carol Glez.</i>
       </details>}
      </article>)}
     </div>
     <p className="muted">Tus logros se calculan con tu historial guardado. Si eliminas resultados o reinicias el progreso, se recalculan. Descansar no resta puntos.</p>
    </section>
   </>}

   {view==="backup"&&<section className="panel">
    <h2>🛡 Protege tu esfuerzo</h2>
    <p>Guarda tus tests, resultados, errores, calendario, retos diarios de este navegador y examen pendiente en un archivo JSON.</p>
    <div className="actions">
     <button className="primary" disabled={backupBusy||saving||calendarBusy||!calendarReady||!loaded} onClick={downloadBackup}>{backupBusy?"Procesando…":"↓ Descargar copia de seguridad"}</button>
    </div>
    <hr/>
    <h3>Restaurar copia de seguridad</h3>
    <p>Recupera registros que faltan de esta misma cuenta, sin borrar ni sustituir los actuales. Descarga primero una copia actual.</p>
    <label>Selecciona tu archivo JSON<input type="file" accept=".json,application/json" disabled={backupBusy||saving||calendarBusy||!calendarReady||!loaded} onChange={e=>{const file=e.target.files?.[0];e.target.value="";void restoreBackup(file);}}/></label>
    <p className="muted">La copia contiene datos personales de estudio. Guárdala en un lugar privado. No incluye los PDF originales ni las contraseñas.</p>
   </section>}

   {view==="library"&&<>
<div className="luciaIntro"><div className="hero">
     <p className="eyebrow">TU PEQUEÑO RINCÓN, TU GRAN META</p>
     <h2>¡A por tu plaza, Lucía! 💜</h2>
     <p>{fraseDelDia()}</p>
     <p style={{marginTop:12,fontStyle:"italic",fontSize:"0.85rem"}}>Con todo mi cariño, Carol Glez.</p>
    </div>
    <div className="stats">
     <div><small>Tests guardados</small><b>{tests.length}</b></div>
     <div><small>Exámenes realizados</small><b>{results.length}</b></div>
     <div><small>Nota media</small><b>{results.length?(results.reduce((n,r)=>n+Number(r.score),0)/results.length).toFixed(1):"—"}</b></div>
    </div>
    </div><details className="toolGroup"><summary>Buscar, mensajes y preguntas dudosas</summary><div className="libraryTools"><details><summary>Enunciados repetidos · {repeated.length}</summary>{repeated.map(([k,v])=><p key={k}>{k} — {v.join(" / ")}</p>)}</details>
    <details style={{padding:14,borderRadius:12,background:"#f0f7fa",color:"#19394c",marginBottom:12}}>
 <summary style={{cursor:"pointer",fontWeight:650}}>🔍 Buscar preguntas en todos los test</summary>
 <input type="search" value={questionQuery} onChange={e=>setQuestionQuery(e.target.value)} placeholder="Ej. Constitución o artículo 14"/>
 {questionQuery.trim()&&<><p>{foundQuestions.length} preguntas distintas · Busca en títulos, enunciados, opciones y explicaciones.</p>
 <button type="button" disabled={!foundQuestions.length||saving||!!pending} onClick={()=>practiceFound(foundQuestions)}>Practicar coincidencias</button>
 {foundQuestions.slice(0,50).map(q=><div key={keyOf(q)} style={{margin:"12px 0"}}>{q.question} <button type="button" disabled={saving||!!pending} onClick={()=>practiceFound([q])}>Practicar</button></div>)}
 {foundQuestions.length>50&&<p>Se muestran las 50 primeras. Afina la búsqueda para ver otras.</p>}</>}
 </details>
 {uid&&<Surprises id={uid} key={uid}/>}

<Camino rows={results.map(r=>({...r,date:r.created_at,topic:tituloVisible(r.test_title)}))} count={doubts.list.length} disabled={!!pending||!loaded||saving} review={()=>{
 const arr=doubts.list;Mode("study");
 start({id:"",title:"Preguntas dudosas",source_name:"",questions:arr,created_at:new Date().toISOString()},arr,"daily",0);
 }}/>
 </div></details><section className="studyPlan" aria-label="Mi entrenador" style={{background:"#eef5ff",border:"1px solid #d5e4fa",borderRadius:16,padding:15,margin:"14px 0",color:"#203a58"}}>
   <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:6,flexWrap:"wrap"}}>
    <h2 style={{fontSize:17,margin:0,color:"#203a58"}}>Mi entrenador</h2>
    <small style={{fontSize:12,color:"#514082"}}>{streak} {streak===1?"día":"días"} de racha</small>
   </div>
   <p style={{fontSize:14,margin:"9px 0",lineHeight:1.45,color:"#264661"}}>{pending?"Continúa el examen pendiente antes de empezar otra sesión.":coach[0].detail||"Añade test con soluciones para preparar tu sesión."}</p>
   {!pending&&coach[0].target&&<p style={{fontSize:13,overflowWrap:"anywhere",margin:"5px 0 10px"}}>Para reforzar · {coach[0].target}</p>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    {[1,2,3,0].map(i=>{const plan=coach[i];return (
     <button type="button" key={i} disabled={!!pending||!loaded||saving||!plan.questions.length} onClick={()=>personalizedTest(i)}
      style={{flex:"1 1 124px",padding:"10px 6px",minHeight:42,fontSize:13,borderRadius:11,background:i?"white":"#305d94",color:i?"#305d94":"white",border:"1px solid #305d94",opacity:pending||!loaded||saving||!plan.questions.length ? 0.55 : 1}}>
      {[30,5,10,15][i]} min · {plan.questions.length} preg.
     </button>);})}
   </div>
   <p style={{fontSize:12,margin:"10px 0 0",color:"#36536c"}}>Tiempos orientativos según las preguntas disponibles · Corrección al responder. <a style={{color:"#305d94",textDecoration:"underline"}} href="https://mi-academia-app.vercel.app/">Combinar las tres materias</a></p>
 </section>
    {pending&&<section className="panel">
     <h2>💾 Tu examen pendiente</h2>
     <p>{tituloVisible(pending.active.title)}</p>
     <p>{Object.keys(pending.answers).length} de {pending.qs.length} preguntas respondidas · {pending.timed?Math.ceil(pending.seconds/60)+" min restantes":"Sin límite"}</p>
     <div className="actions">
      <button className="primary" disabled={saving} onClick={resume}>Continuar examen</button>
      <button disabled={saving} onClick={discard}>Descartar examen pendiente</button>
     </div>
    </section>}
    <div className="actions" role="group" aria-label="Categorías de tests" style={{display:"flex",flexWrap:"wrap",gap:10,margin:"16px 0"}}>
     <button type="button" className={libraryCategory==="normal"?"primary":""} aria-pressed={libraryCategory==="normal"} onClick={()=>LibraryCategory("normal")}>📘 Test normales ({normalCount})</button>
     <button type="button" className={libraryCategory==="repaso"?"primary":""} aria-pressed={libraryCategory==="repaso"} onClick={()=>LibraryCategory("repaso")}>🔄 Test de repaso ({reviewCount})</button>
    </div>
    <div className="heading">
     <div>
      <h2>{libraryCategory==="normal"?"Test normales":"Test de repaso"}</h2>
      <p className="muted">{libraryCategory==="normal"?"Practica los tests de tu temario.":"Refuerza lo estudiado con tus tests de repaso."}</p>
      <label>Resultado<select aria-label="Última nota" value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="all">Todos</option><option value="pass">Aprobados</option><option value="fail">Suspensos</option><option value="pending">Pendientes</option></select></label><label>Ordenar exámenes<select value={libraryOrder} onChange={e=>LibraryOrder(e.target.value)}>
       <option value="desc">Número descendente</option><option value="asc">Número ascendente</option><option value="recent">Más recientes</option>
      </select></label>
     </div>
     <button className="primary" onClick={()=>newTest()}>＋ Nuevo test</button>
    </div>
    {!visibleTests.length&&outcome!=="all"?<p>Sin coincidencias. <button onClick={()=>setOutcome("all")}>Quitar filtro</button></p>:visibleTests.length===0?<div className="empty">
     <h2>{libraryCategory==="normal"?"Todavía no hay test normales":"Todavía no hay test de repaso"}</h2>
     <p>Importa un examen para añadirlo a esta categoría.</p>
     <button className="primary" onClick={()=>newTest()}>{libraryCategory==="normal"?"Añadir test normal":"Añadir test de repaso"}</button>
    </div>:<div className="cards">
     {visibleTests.map(t=><article className="test" key={t.id}>
      <span className="pdf">{categoryOf(t)==="repaso"?"REPASO":"NORMAL"}</span>
      <h3>{t.title.replace(/_+/g," ").replace(/\s*-\s*/g," · ").replace(/\s+/g," ").trim()}</h3>
{(()=>{
 const rows=forTest(t);
 const failed=t.questions.filter(q=>errorKeys.has(keyOf(q)));
  return <div className="stamp">{failed.length>0&&<button type="button" disabled={saving||!!pending} onClick={()=>start({...t,title:"Fallos · "+t.title},failed,"errors",0)}>Solo fallos · {failed.length}</button>} 
 <strong style={{color:rows.length?"#08735b":"#536681"}}>{rows.length?"✓ Realizado · "+rows.length+(rows.length===1?" vez":" veces"):"Pendiente"}{pending?.active?.id===t.id?" · En curso":""}</strong>
 {!!rows.length&&<details><summary style={{cursor:"pointer"}}>Mis intentos</summary><p>Primera · {rows[rows.length-1].score} · Última · {rows[0].score} · Mejor · {Math.max(...rows.map(r=>Number(r.score)))}</p>{rows.map(r=><p key={r.id}>{new Date(r.created_at).toLocaleString("es-ES")} · {Number(r.score).toFixed(2)}/10 <button disabled={calendarBusy||!calendarReady} onClick={()=>deleteResult(r)}>Borrar intento</button></p>)}</details>}
 </div>
})()}
      <p>{t.questions?.length||0} preguntas · {adminOwner===uid&&t.user_id===uid?new Date(t.created_at).toLocaleString("es-ES"):new Date(t.created_at).toLocaleDateString("es-ES")}</p>
      <div className="actions">
       <button className="primary" onClick={()=>open(t)}>Abrir</button>
       <details name="test-tools" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false}} onKeyDown={e=>{if(e.key==="Escape")e.currentTarget.open=false}}><summary aria-label={"Opciones de "+t.title}>⋮</summary><div onClick={e=>e.currentTarget.closest("details")?.removeAttribute("open")}>
       <button disabled={changingCategory!==null} onClick={()=>changeCategory(t)}>{changingCategory===t.id?"Moviendo…":categoryOf(t)==="normal"?"Mover a repaso":"Mover a normales"}</button>
       </div></details>
       {uid&&adminOwner===uid&&t.user_id===uid&&<button type="button" className="delete delete-test" title={"Eliminar "+t.title} disabled={deletingTest!==null||changingCategory!==null||saving} onClick={()=>del(t)}>{deletingTest===t.id?"Eliminando…":"Eliminar test"}</button>}
      </div>
     </article>)}
    </div>}
   </>}

   {view==="daily"&&<>
    <section className="panel">
     <h2>🎯 El reto diario de Lucía</h2>
     <p>Cada pregunta te acerca un poquito más a tu plaza.</p>
     <p>{pool.length} preguntas distintas disponibles.</p>
     <label>Número de preguntas<select value={dailyCount} onChange={e=>DailyCount(+e.target.value)}>
      {[20,50,100].map(n=><option key={n} value={n}>{n} preguntas · {n} minutos{n===50?" (recomendado)":""}</option>)}
     </select></label>
     <label>Modo de corrección<select value={dailyMode} onChange={e=>DailyMode(e.target.value)}>
      <option value="exam">Corregir al finalizar</option><option value="study">Corregir al responder</option>
     </select></label>
     <p className="muted">Preguntas y respuestas mezcladas. {dailyMode==="study"?"Corrección al responder":"Corrección al finalizar"}, sin penalización.</p>
     <button className="primary" disabled={pool.length<dailyCount} onClick={startDaily}>Comenzar reto diario</button>
     {pool.length<dailyCount&&<p>Elige una cantidad menor o importa más preguntas.</p>}
    </section>
    <section className="panel" style={{marginTop:16}}>
     <h2>Historial de retos diarios</h2>
     <p className="muted tiny">Guardado en este navegador.</p>
     {dailyHistory.length===0?<p>Todavía no has completado ningún reto.</p>:dailyHistory.map(r=><div className="history" key={r.id}>
      <b>{tituloVisible(r.test_title)} · {r.total} preguntas</b><span>{new Date(r.created_at).toLocaleDateString("es-ES")}</span><strong>{r.score.toFixed(1)}/10</strong>
     </div>)}
    </section>
   </>}

   {view==="errors"&&<section className="panel">
    <h2>Repasar mis errores</h2>
    <p>{errors.length} preguntas pendientes. Acertar dos veces en el repaso elimina la pregunta.</p>
    <label>Modo de corrección<select value={mode} onChange={e=>Mode(e.target.value)}>
     <option value="exam">Corregir al finalizar</option><option value="study">Corregir al responder</option>
    </select></label>
    <button className="primary" disabled={!errors.length} onClick={()=>startSpecial("errors")}>Iniciar test de errores</button>
   </section>}

   {view==="sim"&&<section className="panel">
    <h2>Configurar simulacro</h2><p>Policía Local de Melilla · Bases 2026 · máximos de 80 preguntas y 90 min, 5 reservas aparte, 3 alternativas y −0,5 aciertos por fallo.</p><button className="primary" disabled={!!pending||saving} onClick={official}>Practicar formato de bases</button>
    <p>{pool.length} preguntas distintas disponibles.</p>
    <label>Número de preguntas<select value={simCount} onChange={e=>SimCount(+e.target.value)}>{[25,50,75,80,100].map(n=><option key={n}>{n}</option>)}</select></label>
    <label>Tiempo<select value={simTime} onChange={e=>SimTime(+e.target.value)}>{[0,30,60,90,120].map(n=><option key={n} value={n}>{n?n+" minutos":"Sin límite"}</option>)}</select></label>
    <label>Penalización por fallo<select value={penalty} onChange={e=>Penalty(+e.target.value)}>{[0,.25,1/3,.5].map(n=><option key={n} value={n}>{n===1/3?"1/3":n}</option>)}</select></label>
    <label><input type="checkbox" checked={mix} onChange={e=>Mix(e.target.checked)}/> Mezclar respuestas</label>
    <button className="primary" onClick={()=>startSpecial("sim")}>Comenzar simulacro</button>
   </section>}

   {view==="create"&&<>
    <div className="creategrid">
     <section className="panel">
      <h2>01 · {importing?"Sube tu test":"Sube tu temario"}</h2>
      <p className="muted">PDF, Word (.docx) o texto (.txt).</p>
      <label>Tipo de test<select value={importCategory} disabled={busy} onChange={e=>ImportCategory(e.target.value==="repaso"?"repaso":"normal")}>
       <option value="normal">📘 Test normal</option>
       <option value="repaso">🔄 Test de repaso</option>
      </select></label>
      <label className="drop">
       <input type="file" accept=".pdf,.docx,.txt" disabled={busy} onChange={e=>readFile(e.target.files?.[0])}/>
       <b>↑ Selecciona un documento</b><small>o arrástralo aquí</small>
      </label>
      {source&&<p className="file">{source}</p>}
      <label>Nombre del examen<input value={title} onChange={e=>Title(e.target.value)} placeholder="Ej. Tema 1"/></label>
      <p className="muted tiny">{material.length.toLocaleString("es-ES")} caracteres extraídos</p>
     </section>
     <section className="panel">
      <h2>02 · Configura tu examen</h2>
      {!importing&&<>
       <label>Número de preguntas<select value={count} onChange={e=>Count(+e.target.value)}>{[10,20,30,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
       <label>Dificultad<select value={difficulty} onChange={e=>Difficulty(e.target.value)}>
        <option value="mixta">Variada</option><option value="facil">Fácil</option><option value="media">Media</option><option value="alta">Difícil</option>
       </select></label>
      </>}
      {importing?<div className="tip">Se extraerán las preguntas y opciones originales. Se intentarán reconocer las respuestas subrayadas del PDF. Revisa las soluciones antes de guardar.</div>:<div className="tip">✦ La IA generará cuatro opciones, una respuesta correcta y una explicación por pregunta.</div>}
      <button className="primary full" disabled={busy||material.length<(importing?20:100)} onClick={generate}>{busy?"Procesando…":importing?"Importar y revisar":"✦ Generar mi examen"}</button>
     </section>
    </div>
    {importing&&<section className="panel">
     <h2>Revisar test · {draft.length} preguntas</h2>
     {draft.length>0&&<p style={{color:draft.every(q=>q.correctIndex>=0)?"#15803d":"#a16207",fontWeight:600}}>Respuestas identificadas: {draft.filter(q=>q.correctIndex>=0).length} de {draft.length}</p>}
     <p>Comprueba el texto y selecciona la respuesta correcta de cada pregunta. No se guardará hasta completar la revisión.</p>
     {draft.map((q,i)=><article className="question" key={i}>{active?.title==="PL Melilla · 80 + 5 reservas"&&i>=80&&<strong>Reserva {i-79} · fuera de nota</strong>}
      <label>Pregunta {i+1}<textarea value={q.question} onChange={e=>Draft(d=>d.map((x,k)=>k===i?{...x,question:e.target.value}:x))}/></label>
      {q.options.map((o,j)=><label key={j}>Opción {String.fromCharCode(65+j)}<input value={o} onChange={e=>Draft(d=>d.map((x,k)=>k===i?{...x,options:x.options.map((v,l)=>l===j?e.target.value:v)}:x))}/></label>)}
      <label>Respuesta correcta<select value={q.correctIndex} onChange={e=>Draft(d=>d.map((x,k)=>k===i?{...x,correctIndex:Number(e.target.value)}:x))}>
       <option value={-1}>Pendiente de confirmar</option>
       {q.options.map((o,j)=><option key={j} value={j}>{String.fromCharCode(65+j)} · {o}</option>)}
      </select></label>
      <small>{q.explanation}</small>
      <button onClick={()=>Draft(d=>d.filter((_,k)=>k!==i))}>Eliminar pregunta</button>
     </article>)}
     <button onClick={()=>Draft(d=>[...d,{question:"",options:["","","",""],correctIndex:-1,explanation:"Respuesta revisada manualmente."}])}>+ Añadir pregunta manualmente</button>
     <button className="primary full" disabled={busy||!draft.length||draft.some(q=>q.correctIndex<0||q.correctIndex>=q.options.length||!q.question.trim()||q.options.some(o=>!o.trim()))} onClick={saveImport}>{importCategory==="repaso"?"Guardar test de repaso":"Guardar test normal"}</button>
    </section>}
   </>}

   {view==="exam"&&active&&(!done?<>
    <div className="examtop">
     <div><span className="eyebrow">EXAMEN EN CURSO</span><h2>{tituloVisible(active.title)}</h2></div>
     <div className="timer">{seconds?`${Math.floor(seconds/60).toString().padStart(2,"0")}:${(seconds%60).toString().padStart(2,"0")}`:"Sin límite"}</div>
    </div>
    <div className="actions" style={{margin:"12px 0"}}>
     <button className="primary" disabled={saving||!loaded} onClick={saveExit}>{saving?"Guardando…":"💾 Guardar y salir"}</button>
    </div>
    {kind==="errors"&&<div className="examconfig">
     <label>Modo<select value={mode} onChange={e=>Mode(e.target.value)}><option value="exam">Corregir al final</option><option value="study">Corregir al responder</option></select></label>
    </div>}
    {kind==="normal"&&<div className="examconfig">
     <label>Modo<select value={mode} onChange={e=>Mode(e.target.value)}><option value="exam">Corregir al final</option><option value="study">Corregir al responder</option></select></label>
     <label>Orden<select value={shuffle?"yes":"no"} onChange={e=>Shuffle(e.target.value==="yes")}><option value="yes">Aleatorio (siguiente intento)</option><option value="no">Orden actual</option></select></label>
     <label>Tiempo<select value={limit} onChange={e=>Limit(+e.target.value)}><option value={0}>Sin límite (siguiente intento)</option><option value={15}>15 min (siguiente intento)</option><option value={30}>30 min (siguiente intento)</option><option value={45}>45 min (siguiente intento)</option></select></label>
    </div>}
    <div className="progress">
     <span>{Object.keys(answers).length} / {qs.length} respondidas</span>
     <div><i style={{width:`${Object.keys(answers).length/qs.length*100}%`}}/></div>
    </div>
    {qs.map((q,i)=><article className="question" key={i}>
     <small>PREGUNTA {i+1}</small><h3>{q.question}</h3>{doubts.mark(q)}
     {q.options.map((o,j)=><button disabled={saving||(mode==="study"&&answers[i]!==undefined)} className={`option ${answers[i]===j?"chosen":""} ${mode==="study"&&answers[i]!==undefined&&q.correctIndex===j?"right":""}`} style={mode==="study"&&answers[i]!==undefined?correctionStyle(j===q.correctIndex,answers[i]===j):undefined} onClick={()=>A(a=>({...a,[i]:j}))} key={j}><b>{String.fromCharCode(65+j)}</b>{o}</button>)}
     {mode==="study"&&answers[i]!==undefined&&<p className="tip">{answers[i]===q.correctIndex?"¡Correcto! ":"No es correcto. "}{q.explanation}</p>}
    </article>)}
    <div className="actions">
     <button className="primary" disabled={saving||!loaded} onClick={saveExit}>{saving?"Guardando…":"💾 Guardar y salir"}</button>
     <button className="primary finish" disabled={saving} onClick={finish}>Terminar y corregir</button>
    </div>
   </>:<section className="panel score">
    <p className="eyebrow">EXAMEN FINALIZADO</p>
    <h2>Tu resultado</h2>{active?.title==="PL Melilla · 80 + 5 reservas"&&<p>{score?.grade>=5?"Apto":"No apto"} · {qs.slice(80).filter((q,i)=>answers[i+80]===q.correctIndex).length}/5 reservas fuera de nota</p>}
    <div className="grade">{score?.grade.toFixed(1)}/10</div>
    <p>{score?.correct} aciertos de {score?.total} preguntas corregibles. {score?.wrong} fallos · {score?.blank} sin responder.</p>
    {qs.map((q,i)=><div className="review" key={i}>
     <b>{active?.title==="PL Melilla · 80 + 5 reservas"&&i>=80?"Reserva · ":""}{i+1}. {q.question}</b>
     <p>{answers[i]===undefined?"Sin responder":answers[i]===q.correctIndex?"¡Correcto!":"Respuesta incorrecta"}</p>
     {q.options.map((o,j)=><div key={j} className="option" style={{...correctionStyle(j===q.correctIndex,answers[i]===j),marginBottom:8,padding:12,borderRadius:8}}>
      <b>{String.fromCharCode(65+j)}. </b>{o}{j===q.correctIndex?" ✓ Correcta":answers[i]===j?" ✗ Tu respuesta":""}
     </div>)}
     <small>{q.explanation}</small>
    </div>)}
    <button className="primary" onClick={()=>V("library")}>Volver a mi biblioteca</button>
   </section>)}

   {view==="results"&&<section className="panel">
    <h2>Mi progreso</h2>
    <DominioTemas tests={tests} results={results}/>
    <button disabled={calendarBusy||!calendarReady||saving} onClick={resetProgress} style={{background:"#fee2e2",color:"#991b1b",padding:10,borderRadius:10}}>↻ Reiniciar progreso</button>
    <p className="muted">Conserva todos tus tests guardados.</p>
    {results.length===0?<p className="muted">Todavía no has realizado exámenes.</p>:results.map(r=><div className="history" key={r.id}>
     <b>{tituloVisible(r.test_title)}</b><span>{new Date(r.created_at).toLocaleDateString("es-ES")}</span><strong>{Number(r.score).toFixed(1)}/10</strong>
     <button disabled={calendarBusy||!calendarReady} onClick={()=>deleteResult(r)} style={{background:"#fee2e2",color:"#991b1b",padding:8,borderRadius:8}}>🗑 Eliminar resultado</button>
    </div>)}
   </section>}

   {view==="calendar"&&<section className="panel">
    <h2>📅 Mi calendario de estudio</h2>
    <p>Días estudiados este mes: {[...studied].filter(d=>d.startsWith(localDay(month).slice(0,7))).length} · 🔥 Racha: {streak} días</p>
    <div className="actions">
     <button onClick={()=>Month(new Date(month.getFullYear(),month.getMonth()-1,1))}>←</button>
     <b>{month.toLocaleDateString("es-ES",{month:"long",year:"numeric"})}</b>
     <button onClick={()=>Month(new Date(month.getFullYear(),month.getMonth()+1,1))}>→</button>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(7,minmax(0,1fr))",gap:4,margin:"16px 0"}}>
     {["L","M","X","J","V","S","D"].map(d=><b key={d} style={{textAlign:"center"}}>{d}</b>)}
     {Array.from({length:(month.getDay()+6)%7},(_,i)=><span key={"empty"+i}/>)}
     {Array.from({length:new Date(month.getFullYear(),month.getMonth()+1,0).getDate()},(_,i)=>{
      const d=localDay(new Date(month.getFullYear(),month.getMonth(),i+1));
      return <button key={d} onClick={()=>{Selected(d);PlanText(plans[d]||"");}} style={{padding:"10px 0",borderRadius:10,background:studied.has(d)?"#dcfce7":plans[d]?"#ffedd5":"#f3efff",color:"#30234d",border:selected===d?"2px solid #6942e8":"1px solid #ddd",fontWeight:d===today?800:400}}>{i+1}{studied.has(d)?" ✓":plans[d]?" •":""}</button>;
     })}
    </div>
    <p>Verde: estudiado · Naranja: planificado · Borde morado: seleccionado</p>
    <h3>{selected}</h3>
    <label>Objetivo de estudio<input value={planText} onChange={e=>PlanText(e.target.value)} placeholder="Tema o tarea pendiente"/></label>
    <div className="actions">
     <button className="primary" disabled={!calendarReady||calendarBusy} onClick={()=>saveCalendarDay(planText.trim())}>Guardar objetivo</button>
     <button disabled={!calendarReady||calendarBusy||!plans[selected]} onClick={()=>saveCalendarDay("")} style={{padding:10,borderRadius:10,background:"#fee2e2",color:"#991b1b"}}>Eliminar objetivo</button>
     <button disabled={!calendarReady||calendarBusy} onClick={()=>saveCalendarDay(undefined,!studyDays.includes(selected))}>{studyDays.includes(selected)?"Desmarcar día":"Marcar como estudiado"}</button>
    </div>
    <h3>Actividad del día</h3>
    <p>{dayActivities.length} test realizados · Nota media: {dayActivities.length?(dayActivities.reduce((n,r)=>n+Number(r.score),0)/dayActivities.length).toFixed(2):"—"}</p>
    {dayActivities.map(r=><div key={r.id} style={{padding:12,borderBottom:"1px solid #ddd"}}>
     <b>{tituloVisible(r.test_title)}</b>
     <p>{r.test_type==="daily"?(r.test_title?.includes("Mi entrenador")?"Mi entrenador":"Reto diario"):r.test_type==="sim"?"Simulacro":r.test_type==="errors"?"Test de errores":"Test"} · Nota: {Number(r.score).toFixed(2)} / 10 · {r.correct} aciertos · {r.incorrect} errores · {r.unanswered} sin responder</p>
     <button disabled={calendarBusy} onClick={()=>{DeleteTarget(r.id);DeleteMessage("");}} style={{padding:10,borderRadius:10,background:"#fee2e2",color:"#991b1b"}}>🗑 Eliminar registro</button>
     {deleteTarget===r.id&&<div style={{marginTop:10,padding:12,background:"#fff1f2",borderRadius:10}}>
      <p>¿Eliminar este resultado del calendario y de Mi progreso? El test original se conservará.</p>
      <button disabled={calendarBusy} onClick={()=>deleteActivity(r)} style={{padding:10,background:"#991b1b",color:"white",borderRadius:8}}>Sí, eliminar</button>
      <button disabled={calendarBusy} onClick={()=>{DeleteTarget(null);DeleteMessage("");}}>Cancelar</button>
     </div>}
    </div>)}
    {deleteMessage&&<p role="status" style={{padding:12,background:"#f3efff",borderRadius:8}}>{deleteMessage}</p>}
    {!dayActivities.length&&<p className="muted">No hay nuevos exámenes registrados para este día.</p>}
    <p className="muted">Los nuevos exámenes y objetivos se guardan en la nube. {calendarReady?"Calendario sincronizado.":"Calendario pendiente de cargar."}</p>
   </section>}

   <footer>MI ACADEMIA · Tu esfuerzo, tu progreso.</footer>
  </main>
 </div>;
}

function DominioTemas({tests,results}:{tests:T[];results:R[]}){
 const normalizar=(s:string)=>s.replace(/_/g," ").replace(/\.pdf$/i,"").replace(/\[\d+\]/g,"").replace(/\bSOLUCIONES\b/gi,"").replace(/^\s*TEST\s*\d*\s*[-–.]?\s*/i,"").replace(/^\s*CE\s*[-–]?\s*/i,"").replace(/^[\s-]+|[\s-]+$/g,"").replace(/\s+/g," ").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toUpperCase();
 const grupos=new Map<string,{nombre:string;correctas:number;total:number;intentos:number}>();
 for(const t of tests){
  const nombre=normalizar(t.title)||t.title;
  if(!grupos.has(nombre))grupos.set(nombre,{nombre,correctas:0,total:0,intentos:0});
 }
 for(const r of results){
  const nombre=normalizar(r.test_title)||r.test_title;
  const g=grupos.get(nombre);
  const total=Number(r.total),correctas=Number(r.correct);
  if(!g||!Number.isFinite(total)||!Number.isFinite(correctas)||total<=0||correctas<0||correctas>total)continue;
  g.total+=total;g.correctas+=correctas;g.intentos++;
 }
 const temas=Array.from(grupos.values()).map(t=>({...t,p:t.total?Math.round(100*t.correctas/t.total):0})).sort((a,b)=>Number(b.total>0)-Number(a.total>0)||b.p-a.p||a.nombre.localeCompare(b.nombre));
 const practicados=temas.filter(t=>t.total>0);
 const total=practicados.reduce((n,t)=>n+t.total,0);
 const aciertos=practicados.reduce((n,t)=>n+t.correctas,0);
 const reforzar=practicados.filter(t=>t.p<80).sort((a,b)=>a.p-b.p).slice(0,3);
 return <div style={{background:"#f5f0ff",color:"#30234d",padding:20,borderRadius:20,margin:"20px 0"}}>
  <h2>🧠 Mi dominio por temas</h2>
  <p>Descubre tus fortalezas y qué temas necesitas reforzar.</p>
  <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:12,margin:"20px 0"}}>
   <div style={{background:"white",padding:16,borderRadius:15,textAlign:"center"}}>
    <small>Dominio general</small><h2 style={{color:"#7c3aed"}}>{total?Math.round(100*aciertos/total)+"%":"—"}</h2>
   </div>
   <div style={{background:"white",padding:16,borderRadius:15,textAlign:"center"}}>
    <small>Temas practicados</small><h2 style={{color:"#7c3aed"}}>{practicados.length}/{temas.length}</h2>
   </div>
  </div>
  <p style={{fontSize:12}}>🟢 80–100% · 🟡 60–79% · 🔴 0–59% · ⚪ Sin practicar</p>
  {temas.map(t=>{
   const color=!t.total?"#94a3b8":t.p>=80?"#16a34a":t.p>=60?"#a16207":"#dc2626";
   return <div key={t.nombre} style={{background:"white",borderRadius:14,padding:15,marginBottom:12}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:12}}><b>{t.nombre}</b><strong style={{color}}>{t.total?t.p+"%":"—"}</strong></div>
    <div style={{height:12,background:"#e5e7eb",borderRadius:20,overflow:"hidden",margin:"12px 0"}}><div style={{height:"100%",width:t.p+"%",background:color}}/></div>
    <small style={{color}}>{!t.total?"Sin practicar":t.p>=90?"Excelente dominio":t.p>=80?"Buen dominio":t.p>=60?"Necesita repasar":"Prioridad de estudio"}</small>
    <p style={{fontSize:12,color:"#64748b"}}>{t.intentos} intentos · {t.correctas}/{t.total} aciertos</p>
   </div>;
  })}
  <div style={{background:"#fff7ed",color:"#92400e",padding:18,borderRadius:15}}>
   <h3>💡 Tu recomendación de estudio</h3>
   {!practicados.length?<p>Realiza tus primeros test para descubrir tu nivel.</p>:reforzar.length?<>{reforzar.map(t=><p key={t.nombre}>📚 {t.nombre} — {t.p}%</p>)}</>:<p>¡Enhorabuena, Lucía! Sigue repasando para mantener tu nivel.</p>}
   {temas.length>practicados.length&&<p>Temas pendientes de practicar: {temas.length-practicados.length}</p>}
   <p>❤️ Cada pequeño esfuerzo te acerca a tu plaza.</p>
  </div>
  <p style={{fontSize:11,color:"#64748b"}}>Porcentaje de aciertos acumulados en los resultados disponibles, agrupados por título del test.</p>
 </div>;
}
