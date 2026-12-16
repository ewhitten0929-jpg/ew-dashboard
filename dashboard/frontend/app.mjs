import {BLOCK_LENGTH,blockFor,blockStart,blockWeek,finisherFor,planFor,setCount,splitFor} from "./program.mjs";
import {openScanner} from "./scanner.mjs";

const paths={
  dumbbell:'<path d="m6.5 6.5 11 11m3-3 1 1a2.8 2.8 0 0 1 0 4l-2 2a2.8 2.8 0 0 1-4 0l-1-1m6-6-6 6m-8-20 1 1m-6 6-1-1a2.8 2.8 0 0 1 0-4l2-2a2.8 2.8 0 0 1 4 0m1 1-6 6m2.5 3.5 8-8m1 18 8-8"/>',
  layout:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 10h18m-11 0v11"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  clipboard:'<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h3a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a2 2 0 0 1 2-2h3m0 7h8m-8 4h8"/>',
  chart:'<path d="M3 3v18h18M8 16v-3m5 3V8m5 8V5"/>',
  heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1 7.8 7.8 7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8Z"/>',
  pie:'<path d="M21.2 15.9A10 10 0 1 1 8.1 2.8M22 12A10 10 0 0 0 12 2v10z"/>',
  search:'<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>',
  left:'<path d="m15 18-6-6 6-6"/>',right:'<path d="m9 18 6-6-6-6"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>', check:'<path d="m4 12 5 5L20 6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  layers:'<path d="m12 2 10 6-10 6L2 8l10-6zm10 10-10 6-10-6m20 4-10 6-10-6"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  scan:'<path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3m5-8v8m4-8v8m4-8v8"/>'
};
const ico=k=>`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[k]||''}</svg>`;
document.querySelectorAll("[data-icon]").forEach(e=>e.innerHTML=ico(e.dataset.icon));
const esc=(v='')=>String(v??'').replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const fmt=new Intl.NumberFormat("en-US",{maximumFractionDigits:1});
const main=document.querySelector("main"), timer=document.querySelector("#timer");
let view="overview",week=1,day=0,workout=0,archived=false,logs=[],archive=[],startMonday="",calendarDay=today(),booting=true,error="",dayValue={checkin:today(),macros:today()}, checkins={},macroDays={},dailyError={},dailyBusy={};
let drafts=new Map(),dirty=new Set(),busy=false,restLength=0,restTime=0,until=0,interval,askText="";
const GOALS_KEY="ew-dashboard-macro-goals-v1";
let macroGoals={protein:"",carbs:"",fat:""};
try{const saved=JSON.parse(localStorage.getItem(GOALS_KEY)||"null");if(saved&&["protein","carbs","fat"].every(k=>Number.isFinite(saved[k])&&saved[k]>0))macroGoals={protein:String(saved.protein),carbs:String(saved.carbs),fat:String(saved.fat)};}catch{}
const raw=window.IRON_API;
const base=raw?.startsWith("__PORT_")?(["localhost","127.0.0.1"].includes(location.hostname)?"":null):raw;
const endpoint=path=>base===null?null:`${base}${path}`;
async function api(path,payload){
  const url=endpoint(path);if(url===null)throw new Error("Preview connection unavailable.");
  const response=await fetch(url,payload===undefined?{credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
  if(!response.ok)throw new Error("Could not reach the workout log.");
  return response.json();
}
const DAY_MS=86400000;
const civil=d=>Date.parse(d+"T00:00:00Z");
const monday=d=>new Date(civil(d)-((new Date(civil(d)).getUTCDay()+6)%7)*DAY_MS).toISOString().slice(0,10);
const currentWeek=()=>startMonday?Math.max(1,1+Math.floor((civil(calendarDay)-civil(startMonday))/(7*DAY_MS))):1;
const weekLabel=(w,old=false)=>old?`Original plan · Week ${w}`:`Block ${blockFor(w)} · Week ${blockWeek(w)}`;
const workoutName=(w,i,old=false)=>planFor(w,old).workouts[i].name;
const draftKey=(w=week,i=workout,old=archived)=>`${old?1:0}-${w}-${i}`;
const scheduleDate=(w,d=0)=>new Date(civil(startMonday)+((w-1)*7+d)*DAY_MS);
const shortDate=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
function selectWeek(w,old=false){
  archived=old;week=w;workout=0;
  day=old||w!==currentWeek()?0:(new Date(civil(calendarDay)).getUTCDay()+6)%7;
}
function session(w,i,old=false){return (old?archive:logs).find(l=>l.week===w&&l.workout===i)}
async function load(){
  try{
    const result=await api("/api/rotation",{start_date:today()});
    logs=result.sessions;archive=result.archive;error="";
    const firstLoad=!startMonday;startMonday=monday(result.start_date);calendarDay=today();
    if(firstLoad&&!drafts.size){selectWeek(currentWeek());workout=nextSession()??0;}
  }
  catch{error="Saved workouts are unavailable right now. You can still browse the plan."}
  finally{booting=false;render();}
}
function nextSession(){
  const w=currentWeek(),list=planFor(w).workouts;
  const scheduled=list.findIndex((_,i)=>!session(w,i));
  return scheduled<0?null:scheduled;
}
const btn=(text,action,kind="outline",extra="")=>`<button type="button" class="btn ${kind}" data-action="${action}" ${extra}>${text}</button>`;
const metric=(label,value,note,icon)=>`<div class="metric"><div class="metric-top"><span>${label}</span><span>${ico(icon)}</span></div><strong>${value}</strong><small>${note}</small></div>`;
const head=(tag,title,copy='',add='')=>`<div class="pagehead"><div><div class="overline">${tag}</div><h1>${title}</h1>${copy?`<p class="muted">${copy}</p>`:''}</div>${add}</div>`;
const phaseName=w=>planFor(w).weeks[blockWeek(w)-1][0];
const phase=()=>{const [name,note]=planFor(week).weeks[blockWeek(week)-1];return `<div class="week-note"><strong>${name}</strong><span>${note}</span></div>`;};
const weekNav=()=>`<div class="week-nav"><button class="icon-btn" data-action="prev" aria-label="Previous week" ${week===1?"disabled":""}>${ico("left")}</button><strong>Week ${blockWeek(week)}</strong><button class="icon-btn" data-action="next" aria-label="Next week">${ico("right")}</button></div>`;
const currentButton=()=>week===currentWeek()?"":btn("Current week","current-week","outline");
const restText=s=>s%60?`${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`:`${s/60}:00`;
function table(i){
  const {workouts}=planFor(week);
  return `<table class="lift-table" aria-label="${workouts[i].name} exercises"><thead><tr><th>EXERCISE</th><th>SETS</th><th>REPS</th><th>REST</th></tr></thead><tbody>${workouts[i].lifts.map(([name,muscle,sets,reps,rest,sub])=>`<tr><td><strong>${name}</strong><details><summary>${muscle} · swap</summary><p>${sub}</p></details></td><td>${setCount(sets,week)}</td><td>${reps}</td><td>${restText(rest)}</td></tr>`).join("")}</tbody></table>`;
}
function finisherCard(f,d){
  if(!f)return "";
  const input=!d?"":f.kind==="cardio"
    ?`<label class="field finisher-minutes">Cardio minutes completed <input type="number" min="1" max="300" step="1" inputmode="numeric" data-draft="cardioMinutes" value="${esc(d.cardioMinutes)}" placeholder="Optional"></label>`
    :`<label class="finisher-check"><input type="checkbox" data-draft="absCompleted" ${d.absCompleted?"checked":""}> Mark abs complete</label>`;
  return `<section class="${d?"panel ":""}finisher"><div class="finisher-title"><h${d?2:3}>${f.label} finisher</h${d?2:3}><span>${f.dose}</span></div><p class="muted">${f.guidance}</p>${input}</section>`;
}
function workoutPanel(i,dayName=""){
  const p=planFor(week).workouts[i];
  return `<section class="panel"><div class="section-head"><div>${dayName?`<div class="overline">${dayName}</div>`:""}<h2>${p.name}</h2><p class="muted">${p.focus} · ${p.duration} lifting</p></div>${btn(`${session(week,i)?"Edit log":"Log workout"} ${ico("arrow")}`,"open-log","outline",`data-workout="${i}" data-week="${week}"`)}</div>${table(i)}${finisherCard(finisherFor(p,week))}</section>`;
}
function overview(){
  const live=currentWeek(), next=nextSession(), plan=next===null?null:planFor(live).workouts[next];
  const finishing=plan&&finisherFor(plan,live);
  const block=blockFor(week), {workouts,name}=planFor(week), count=logs.filter(l=>l.week===week).length;
  const blockCount=logs.filter(l=>blockFor(l.week)===block).length;
  const i=workouts.findIndex(w=>w.day===day);
  const now=new Intl.DateTimeFormat("en-US",{weekday:"short",month:"short",day:"numeric"}).format(new Date());
  return head("STRENGTH & MUSCLE","Training dashboard","An ongoing strength and muscle program. Your split rotates every 12 weeks.",`<div class="date">${ico("calendar")} ${now}</div>`)+
  `<section class="hero" aria-labelledby="next-title"><img src="./barbell.webp" alt="" width="1350" height="759"><div class="hero-copy"><div class="eyebrow"><span class="dot"></span>${esc(weekLabel(live, false).toUpperCase())}${plan?" · NEXT TO LOG":""}</div><h2 id="next-title">${plan?`${plan.name} · ${plan.focus}`:"This week is logged"}</h2><p>${plan?`${plan.lifts.length} exercises · ${finishing.label} finisher · ${phaseName(live)} phase`:"Take your recovery days. The program continues next week."}</p>${plan?btn(`Start workout ${ico("arrow")}`,"open-log","primary",`data-week="${live}" data-workout="${next}"`):btn(`View progress ${ico("arrow")}`,"go-progress","primary")}</div></section>
   <div class="metrics">${metric("Block week",`${blockWeek(week)} / ${BLOCK_LENGTH}`,`Block ${block} · ${phaseName(week)}`,"calendar")}${metric("Workouts logged",error?"—":`${count} / ${workouts.length}`,"Selected week","target")}${metric("Block workouts",error?"—":`${blockCount} / ${workouts.length*BLOCK_LENGTH}`,"Selected block","chart")}</div>
   <section class="panel"><div class="section-head"><div><h2>Weekly schedule</h2><p class="muted">${name}${startMonday?` · Week of ${shortDate.format(scheduleDate(week))}`:""}</p></div>${weekNav()}</div>
   <div class="days">${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((name,j)=>{const idx=workouts.findIndex(w=>w.day===j);return `<button class="day ${idx<0?"rest":""}" aria-pressed="${j===day}" data-action="day" data-day="${j}"><span>${name}${idx>=0&&session(week,idx)?`<span aria-label="Logged" title="Logged">${ico("check")}</span>`:""}</span><b>${idx<0?"Recovery":workouts[idx].name}</b>${idx<0?"":`<small>${finisherFor(workouts[idx],week).label}</small>`}</button>`}).join("")}</div>${phase()}${week!==live?`<div class="block-controls">${currentButton()}</div>`:""}</section>
   <div class="overview-detail">${i>=0?workoutPanel(i):`<section class="panel"><h2>Recovery day</h2><p class="muted closeout">Take the day off lifting. An easy walk is optional if you feel up to it.</p></section>`}</div>`;
}
function program(){
  const block=blockFor(week), first=blockStart(block), next=splitFor(block+1), {weeks,workouts,name}=planFor(week);
  const days=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
  return head(`TRAINING BLOCK ${block}${block===blockFor(currentWeek())?" · CURRENT":""}`,"Ongoing program",`${name} · ${workouts.length} lifting days per week. Abs replace cardio twice a week.`)+
    `<div class="stack"><section class="panel"><div class="section-head"><div><h2>Block ${block} schedule</h2><p class="muted">${startMonday?`${shortDate.format(scheduleDate(first))} to ${shortDate.format(scheduleDate(first+BLOCK_LENGTH-1,6))}`:"12 weeks per block"}</p></div></div><div class="block-controls">${btn("Previous block","prev-block","outline",block===1?"disabled":"")}${btn("Next block","next-block")}${currentButton()}</div><p class="muted block-next">Next split: ${next.name}. Blocks rotate by calendar, even if you miss a workout.</p><div class="weeks">${weeks.map(([name],i)=>`<button class="week-chip" data-action="week" data-week="${first+i}" aria-pressed="${week===first+i}">Week ${i+1}<span>${name}</span></button>`).join("")}</div>${phase()}</section><div class="program-grid">${workouts.map((w,i)=>workoutPanel(i,days[w.day])).join("")}</div></div>`;
}
function draft(){
  const key=draftKey(),{workouts}=planFor(week,archived);
  if(!drafts.has(key)){
    const existing=session(week,workout,archived);
    const plan=workouts[workout];
    const previous=(plan.previousCore||[]).filter(([name,,,,,sub])=>existing?.lifts.some(l=>l.name===name||l.name===sub));
    const exercises=[...plan.lifts,...previous];
    drafts.set(key,{date:existing?.date||today(),unit:existing?.unit||"lb",notes:existing?.notes||"",exercises,
      cardioMinutes:existing?.finisher?.kind==="cardio"?existing.finisher.minutes:"",
      absCompleted:existing?.finisher?.kind==="abs",
      lifts:exercises.map(([name,,sets,,,sub])=>{
      const match=existing?.lifts.find(l=>l.name===name||l.name===sub);
      return {swap:match?.name===sub,sets:Array.from({length:Math.max(match?.sets.length||0,setCount(sets,week,archived))},(_,i)=>({weight:match?.sets[i]?.weight??"",reps:match?.sets[i]?.reps??""}))};
    })});
  }
  return drafts.get(key);
}
const weekSelect=()=>planFor(week,archived).weeks.map((_,i)=>{
  const w=archived?i+1:blockStart(blockFor(week))+i;
  return `<option value="${w}" ${week===w?"selected":""}>Week ${i+1}</option>`;
}).join("");
const unitSelect=u=>`<option ${u==="lb"?"selected":""}>lb</option><option ${u==="kg"?"selected":""}>kg</option>`;
function log(){
  if(booting)return head("TRAINING JOURNAL","Workout log")+`<p role="status">Loading saved workouts…</p>`;
  const d=draft(), saved=session(week,workout,archived),{workouts}=planFor(week,archived);
  return head(weekLabel(week,archived).toUpperCase(),"Workout log",archived?"Original eight-week plan archive. These entries are separate from the ongoing program.":"Log the sets and finisher you actually did. Leave unused fields blank.",archived?btn("Back to current plan","current-log"):currentButton())+
  `<section class="panel workout-nudge"><div><h2>${saved?"Post-workout check-in":"Before you leave the gym"}</h2><p class="muted">${saved?"Log an update if your sets changed, or check in for this workout’s date.":"Review and save your completed sets, then open your daily check-in."}</p></div><div class="nudge-actions">${btn("Review &amp; save","review-workout",saved?"outline":"primary")}${saved?btn(`Daily check-in ${ico("arrow")}`,"post-checkin","primary",`data-date="${esc(saved.date)}"`):""}</div></section>`+
  `<form id="log-form" class="stack">
    <section class="panel log-head"><label class="field">Training week<select id="log-week">${weekSelect()}</select></label>
      <label class="field">Workout<select id="log-workout">${workouts.map((w,i)=>`<option value="${i}" ${i===workout?"selected":""}>${w.name}</option>`).join("")}</select></label>
      <label class="field">Workout date<input type="date" data-draft="date" required value="${esc(d.date)}"></label>
      <label class="field">Weight unit<select data-draft="unit">${unitSelect(d.unit)}</select></label></section>
    ${d.exercises.map(([name,muscle,,reps,rest,sub],i)=>`<section class="panel"><div class="exercise-head"><div><h3>${d.lifts[i].swap?sub:name}</h3><p class="muted">${i>=workouts[workout].lifts.length?"Previously logged · ":""}${muscle} · ${reps} target reps</p></div><div class="tools">${btn("Swap exercise","swap","outline",`data-lift="${i}" aria-pressed="${d.lifts[i].swap}"`)}${btn(`${ico("clock")} ${restText(rest)}`,"timer","outline",`data-seconds="${rest}" aria-label="Start ${restText(rest)} rest timer for ${d.lifts[i].swap?sub:name}"`)}</div></div>
    <div class="sets">${d.lifts[i].sets.map((l,j)=>`<div class="set-row"><strong>Set ${j+1}</strong><label class="field">Weight (${d.unit})<input aria-label="${d.lifts[i].swap?sub:name} set ${j+1} weight (${d.unit})" type="number" inputmode="decimal" min="0" max="3000" step="any" data-lift="${i}" data-set="${j}" data-key="weight" placeholder="${j===0?'0 if bodyweight':''}" value="${esc(l.weight)}"></label><label class="field">Reps<input aria-label="${d.lifts[i].swap?sub:name} set ${j+1} reps" type="number" inputmode="numeric" min="1" max="200" data-lift="${i}" data-set="${j}" data-key="reps" value="${esc(l.reps)}"></label></div>`).join("")}</div></section>`).join("")}
    ${finisherCard(finisherFor(workouts[workout],week),d)}
    <section class="panel stack"><label class="field">Workout notes <textarea data-draft="notes" rows="3" maxlength="500" placeholder="Optional: form, energy, or what to change next time.">${esc(d.notes)}</textarea></label><div class="log-actions"><button class="btn primary" type="submit" ${busy?"disabled":""}>${saved?"Update workout":"Save workout"} ${ico("check")}</button><span class="feedback" role="status"></span></div></section>
  </form>`;
}
function historyEntry(l){
  const sets=l.lifts.map(x=>`<li><strong>${esc(x.name)}</strong>: ${x.sets.map(s=>`${fmt.format(s.weight)} ${l.unit} × ${s.reps}`).join(", ")}</li>`).join("");
  const f=l.finisher;
  const finishing=f?.kind==="cardio"?`<p><strong>Cardio:</strong> ${fmt.format(f.minutes)} min</p>`:f?.kind==="abs"?`<p><strong>Abs:</strong> Completed</p>`:"";
  return `<details class="history"><summary><span>${weekLabel(l.week,l.archived)} · ${workoutName(l.week,l.workout,l.archived)}</span><span class="muted">${l.date}</span></summary>${sets?`<ul>${sets}</ul>`:""}${finishing}${l.notes?`<p class="muted">${esc(l.notes)}</p>`:""}${btn("Edit entry","open-log","textbtn",`data-week="${l.week}" data-workout="${l.workout}" ${l.archived?"data-archive":""}`)}</details>`;
}
function progress(){
  const history=[...logs,...archive.map(l=>({...l,archived:true}))];
  const chartBlock=blockFor(week), first=blockStart(chartBlock), {name,workouts}=planFor(week);
  const recorded=history.flatMap(l=>l.lifts.flatMap(item=>item.sets.map(s=>({...s,name:item.name,unit:l.unit}))));
  const best={};
  recorded.forEach(s=>{const k=`${s.name}|${s.unit}`;if(!best[k]||s.weight>best[k].weight||(s.weight===best[k].weight&&s.reps>best[k].reps))best[k]=s;});
  const exportURL=endpoint("/api/export");
  return head("TRAINING RESULTS","Progress","Track sessions and your best logged sets.")+
    `<div class="metrics">${metric("Workouts",error?"—":history.length,"All saved workouts","clipboard")}${metric("Sets logged",error?"—":recorded.length,"All completed sets","layers")}${metric("Reps logged",error?"—":recorded.reduce((n,s)=>n+s.reps,0),"All completed reps","target")}</div>
    <div class="stack"><section class="panel"><h2>Workouts per week</h2><p class="muted">Block ${chartBlock} · ${name}</p><div class="block-controls">${btn("Previous block","prev-block","outline",chartBlock===1?"disabled":"")}${btn("Next block","next-block")}${currentButton()}</div><div class="bars" aria-label="Workouts per week">${Array.from({length:BLOCK_LENGTH},(_,i)=>{const n=logs.filter(s=>s.week===first+i).length;return `<div class="barcol"><div>${n} / ${workouts.length}</div><div class="bartrack"><span class="barfill" style="height:${n/workouts.length*100}%"></span></div>W${i+1}</div>`}).join("")}</div></section>
    <section class="panel"><h2>Best logged sets</h2><p class="muted">Highest load per exercise and unit, with reps as the tiebreaker.</p>${recorded.length?`<ul>${Object.values(best).sort((a,b)=>a.name.localeCompare(b.name)).map(x=>`<li><strong>${esc(x.name)}</strong>: ${fmt.format(x.weight)} ${x.unit} × ${x.reps} reps</li>`).join("")}</ul>`:`<p class="empty">Log your first set to see it here.</p>`}</section>
    <section class="panel"><div class="section-head"><h2>Workout history</h2>${history.length&&exportURL?`<a class="btn outline" href="${esc(exportURL)}" target="_blank" rel="noopener">Export CSV</a>`:""}</div>${history.length?history.sort((a,b)=>b.date.localeCompare(a.date)||b.week-a.week||b.workout-a.workout).map(historyEntry).join(""):`<p class="empty">No workouts logged yet.</p>`}</section></div>`;
}
const dateControl=type=>`<label class="field daily-date">Date<input type="date" id="daily-date" required value="${esc(dayValue[type])}"></label>`;
const dailyStatus=type=>`<span class="feedback ${dailyError[type]?"error":""}" role="status">${esc(dailyError[type]||"")}</span>`;
function checkin(){
  const d=checkins[dayValue.checkin]||{};
  const scale=(key,label,min,max)=>`<label class="field">${label}<select name="${key}"><option value="">Not logged</option>${[1,2,3,4,5].map(n=>`<option value="${n}" ${d[key]===n?"selected":""}>${n}${n===1?` · ${min}`:n===5?` · ${max}`:""}</option>`).join("")}</select></label>`;
  return head("DAILY ROUTINE","Daily check-in","Track how you feel and recover. All fields are optional.",dateControl("checkin"))+
  `<form id="checkin-form" class="panel stack"><h2>How are you feeling?</h2><div class="daily-fields">
    <label class="field">Body weight<input type="number" min="0.1" max="1500" step="any" name="weight" value="${esc(d.weight)}"></label><label class="field">Weight unit<select name="unit">${unitSelect(d.unit||"lb")}</select></label><label class="field">Sleep (hours)<input type="number" min="0" max="24" step="any" name="sleep" value="${esc(d.sleep)}"></label>${scale("energy","Energy","Low","High")}${scale("soreness","Soreness","None","High")}</div>
    <label class="field">Notes<textarea name="notes" maxlength="500" rows="4" placeholder="Anything that might affect today’s workout?">${esc(d.notes)}</textarea></label>
    <div class="log-actions"><button class="btn primary" type="submit" ${dailyBusy.checkin?"disabled":""}>Save check-in ${ico("check")}</button>${dailyStatus("checkin")}</div></form>
    <section class="panel closeout"><h2>What to look for</h2><p class="muted">Look at trends, not a single day. If fatigue or soreness is unusually high, consider a lighter session or an extra rest day.</p></section>`;
}
const kcal=f=>4*(f.protein+f.carbs)+9*f.fat;
function macros(){
  const foods=macroDays[dayValue.macros]||[];
  const sum=k=>foods.reduce((n,l)=>n+l[k],0);
  const totals={protein:sum("protein"),carbs:sum("carbs"),fat:sum("fat")};
  const goalsReady=["protein","carbs","fat"].every(k=>Number(macroGoals[k])>0);
  const calorieTotal=foods.reduce((n,f)=>n+kcal(f),0);
  const calorieGoal=goalsReady?4*(+macroGoals.protein + +macroGoals.carbs)+9*+macroGoals.fat:0;
  const progress=(label,key,unit="g")=>{
    const goal=+macroGoals[key],value=totals[key],pct=goal>0?Math.round(value/goal*100):0;
    return `<div class="goal-row"><div class="goal-label"><strong>${label}</strong><span>${fmt.format(value)} / ${goal>0?fmt.format(goal):"—"} ${unit}${goal>0?` · ${pct}%`:" · Set a goal below"}</span></div><div class="goal-track" role="progressbar" aria-label="${label} daily progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${goal>0?Math.min(100,pct):0}"><span style="width:${goal>0?Math.min(100,pct):0}%"></span></div></div>`;
  };
  const caloriePct=calorieGoal>0?Math.round(calorieTotal/calorieGoal*100):0;
  return head("DAILY NUTRITION","Macro counter","Add the grams for the portion you ate. Your daily progress updates with every entry.",dateControl("macros"))+
   `<section class="panel goal-panel"><div class="section-head"><div><h2>Daily progress</h2><p class="muted">Progress for the selected date</p></div><span class="muted">${goalsReady?"Goals active":"Set your goals below"}</span></div>
   ${progress("Protein","protein")}${progress("Carbs","carbs")}${progress("Fat","fat")}
   <div class="goal-row"><div class="goal-label"><strong>Estimated calories</strong><span>${fmt.format(calorieTotal)} / ${calorieGoal?fmt.format(calorieGoal):"—"} kcal${calorieGoal?` · ${caloriePct}%`:" · Based on macro goals"}</span></div><div class="goal-track" role="progressbar" aria-label="Estimated calorie progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${calorieGoal?Math.min(100,caloriePct):0}"><span style="width:${calorieGoal?Math.min(100,caloriePct):0}%"></span></div></div>
   <p class="muted goal-note">Bars cap at 100%; totals can go over a goal. Calorie goal is calculated from your protein, carb, and fat goals.</p></section>
   <div class="metrics macros-grid">${metric("Protein",`${fmt.format(sum("protein"))} g`,"Selected date","layers")}${metric("Carbs",`${fmt.format(sum("carbs"))} g`,"Selected date","layers")}${metric("Fat",`${fmt.format(sum("fat"))} g`,"Selected date","layers")}${metric("Estimated calories",`${fmt.format(calorieTotal)} kcal`,"Calculated from macros","chart")}</div>
   <div class="stack"><form class="panel stack" id="macro-goals-form"><div><h2>Daily goals</h2><p class="muted">Enter the gram targets you want the dashboard to track. These are your editable tracking settings, not a nutrition prescription.</p></div><div class="food-fields goal-fields">${[["protein","Protein"],["carbs","Carbs"],["fat","Fat"]].map(([key,label])=>`<label class="field">${label} goal (g)<input name="${key}" type="number" inputmode="decimal" min="1" max="2000" step="any" required value="${esc(macroGoals[key])}" placeholder="Enter daily goal"></label>`).join("")}</div><div class="log-actions"><button class="btn outline" type="submit">Save daily goals</button><span class="muted" id="goal-feedback" role="status">Saved on this device.</span></div></form>
   <form class="panel stack" id="food-form"><div class="section-head food-head"><h2>Add food</h2>${btn(`${ico("scan")} Scan barcode`,"scan-barcode","outline",dailyBusy.macros?"disabled":"")}</div><div class="food-fields"><label class="field">Food or meal<input name="name" maxlength="100" required placeholder="e.g. Greek yogurt"></label>${[["protein","Protein"],["carbs","Carbs"],["fat","Fat"]].map(([key,label])=>`<label class="field">${label} (g)<input name="${key}" type="number" inputmode="decimal" min="0" max="2000" step="any" required placeholder="0"></label>`).join("")}</div><div class="log-actions"><button class="btn primary" type="submit" ${dailyBusy.macros?"disabled":""}>Add food</button>${dailyStatus("macros")}</div></form>
   <section class="panel"><div class="section-head"><h2>Food entries</h2><span class="muted">${foods.length} logged</span></div>${foods.length?`<ul class="food-list">${foods.map((f,i)=>`<li><strong>${esc(f.name)}</strong><span class="muted">${fmt.format(f.protein)} P · ${fmt.format(f.carbs)} C · ${fmt.format(f.fat)} F (g)</span>${btn("Remove","remove-food","textbtn",`data-index="${i}" aria-label="Remove ${esc(f.name)}" ${dailyBusy.macros?"disabled":""}`)}</li>`).join("")}</ul>`:`<p class="empty">No foods for this date yet.</p>`}</section>
   <section class="panel"><h2>About the calorie estimate</h2><p class="muted">The counter uses <a href="https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-101/subpart-A/section-101.9" target="_blank" rel="noopener noreferrer">standard nutrition-label factors</a>: 4 kcal per gram of protein or carb and 9 per gram of fat. Labels can differ because of rounding, fiber, or other ingredients.</p></section></div>`;
}
const google=q=>`https://www.google.com/search?${new URLSearchParams({q,udm:"14"})}`;
const suggested=["What are reps in reserve?","When should I increase my lifting weight?","How do I read a nutrition label?","What is a deload week?"];
function ask(){
  return head("GOOGLE SEARCH","Ask","Look up questions about lifting, recovery, and nutrition.")+
  `<section class="panel stack ask-panel"><div><h2>What do you want to look up?</h2><p class="muted">Results open on Google in a new tab. Only the words you enter are sent, not your dashboard logs.</p></div>
  <form id="ask-form" action="https://www.google.com/search" method="get" target="_blank" rel="noopener noreferrer" class="ask-field">
  <label class="field">Your question<input type="search" name="q" placeholder="e.g. How do I warm up for squats?" maxlength="500" required value="${esc(askText)}"></label>
  <input type="hidden" name="udm" value="14"><button class="btn primary" type="submit">${ico("search")} Search Google</button></form>
  <a class="ask-fallback" id="ask-fallback" href="${esc(google(askText))}" target="_blank" rel="noopener noreferrer" ${askText.trim()?"":"hidden"}>Open Google results ${ico("arrow")}</a>
  <div class="ask-suggest"><h3>Try a search</h3><div>${suggested.map(q=>`<a class="btn outline" href="${esc(google(q))}" target="_blank" rel="noopener noreferrer">${esc(q)}</a>`).join("")}</div></div></section>`;
}
const templates={overview,program,log,progress,checkin,macros,ask};
function render(){
  document.querySelectorAll("[data-nav]").forEach(e=>e.dataset.nav===view?e.setAttribute("aria-current","page"):e.removeAttribute("aria-current"));
  const notice=error&&["overview","log","progress"].includes(view)?`<div class="notice" role="status">${error} ${btn("Retry","retry","textbtn")}</div>`:"";
  const unsaved=[...dirty].at(-1);
  const [old,w,i]=unsaved?unsaved.split("-").map(Number):[];
  const nudge=unsaved&&(view!=="log"||unsaved!==draftKey())?`<aside class="panel workout-nudge unsaved-nudge" aria-label="Unsaved workout"><div><strong>Workout not saved</strong><p class="muted">${weekLabel(w,old)} · ${workoutName(w,i,old)}. Resume and save your sets before closing the dashboard.</p></div>${btn(`Resume workout ${ico("arrow")}`,"open-log","outline",`data-workout="${i}" data-week="${w}" ${old?"data-archive":" "}`)}</aside>`:"";
  main.innerHTML=notice+nudge+templates[view]();
}
async function dailyLoad(kind,force=false){
  const date=dayValue[kind], store=kind==="checkin"?checkins:macroDays;
  if(date in store&&!force)return;
  if(dailyBusy[kind])return;
  dailyBusy[kind]=true;dailyError[kind]="Loading saved entries…";if(view===kind)render();
  try{const data=await api(`/api/${kind}/${date}`);store[date]=kind==="macros"?data.foods:data;dailyError[kind]="";}
  catch{dailyError[kind]="Couldn’t load saved entries. Change the date or reopen the tab to retry.";}
  finally{dailyBusy[kind]=false;if(view===kind){render();if(dayValue[kind]!==date)dailyLoad(kind);}}
}
function openView(v){
  refreshCalendar();
  if(archived&&v!=="log")selectWeek(currentWeek());
  view=v;render();
  window.scrollTo(0,0);main.focus({preventScroll:true});
  if(v==="checkin"||v==="macros")dailyLoad(v);
}
function focusAction(action){
  main.querySelector(`[data-action="${action}"]:not(:disabled)`)?.focus({preventScroll:true});
}
function paintTimer(){
  restTime=until?Math.max(0,Math.ceil((until-Date.now())/1000)):restTime;
  if(restTime===0){until=0;clearInterval(interval);}
  document.querySelector("#timer-value").textContent=`${String(Math.floor(restTime/60)).padStart(2,"0")}:${String(restTime%60).padStart(2,"0")}`;
  timer.querySelector('[data-action="timer-toggle"]').textContent=until?"Pause":restTime?"Resume":"Start again";
}
function startRest(){clearInterval(interval);until=Date.now()+restTime*1000;interval=setInterval(paintTimer,250);paintTimer();}
timer.addEventListener("close",()=>{clearInterval(interval);until=0;});
document.addEventListener("click",e=>{
  const el=e.target.closest("[data-action],[data-nav],.brand");
  if(!el||el.disabled)return;
  if(el.matches(".brand")){e.preventDefault();openView("overview");return;}
  if(el.dataset.nav){openView(el.dataset.nav);return;}
  const data=el.dataset;switch(data.action){
    case "retry":load();break;
    case "review-workout":{
      const submit=main.querySelector('#log-form button[type="submit"]');
      submit?.focus({preventScroll:true});submit?.scrollIntoView({block:"center"});
      break;
    }
    case "post-checkin":
      dayValue.checkin=data.date;dailyError.checkin="";openView("checkin");break;
    case "go-progress":openView("progress");break;
    case "prev":case "next":selectWeek(week+(data.action==="prev"?-1:1));render();focusAction(data.action);break;
    case "prev-block":case "next-block":selectWeek(blockStart(blockFor(week)+(data.action==="prev-block"?-1:1)));render();focusAction(data.action);break;
    case "current-log":case "current-week":selectWeek(currentWeek());if(view==="log")workout=nextSession()??0;render();main.focus({preventScroll:true});break;
    case "week":selectWeek(+data.week);render();main.querySelector(`[data-week="${week}"][data-action="week"]`)?.focus();break;
    case "day":day=+data.day;render();main.querySelector(`[data-day="${day}"]`)?.focus();break;
    case "open-log":selectWeek(+data.week,"archive" in data);workout=+data.workout;day=planFor(week,archived).workouts[workout].day;openView("log");break;
    case "swap":{
      const l=draft().lifts[+data.lift];
      if(l.sets.some(s=>s.weight!==""||s.reps!=="")){
        feedback("Clear this exercise’s sets before switching so they aren’t credited to the wrong lift.",true);
        el.closest("section").querySelector("input")?.focus();break;
      }
      l.swap=!l.swap;dirty.add(draftKey());render();main.querySelector(`[data-action="swap"][data-lift="${data.lift}"]`)?.focus();break;}
    case "timer":restTime=restLength=+data.seconds;timer.showModal();startRest();break;
    case "timer-close":timer.close();break;
    case "timer-toggle":if(until){paintTimer();until=0;clearInterval(interval);paintTimer();}else{if(!restTime)restTime=restLength;startRest();}break;
    case "timer-reset":restTime=restLength;startRest();break;
    case "scan-barcode":openScanner(endpoint,(name,items)=>{
      const f=main.querySelector("#food-form");
      if(!f)return false;
      f.elements.namedItem("name").value=name;
      for(const [key,value] of Object.entries(items))f.elements.namedItem(key).value=value??"";
      feedback("Review the values, then select Add food to log them.");
      return true;
    },el);break;
    case "remove-food":if(dailyBusy.macros)return;saveDaily("macros",{foods:(macroDays[dayValue.macros]||[]).filter((_,i)=>i!==+data.index)},"Food removed.");break;
  }
});
main.addEventListener("input",e=>{
  const el=e.target;
  if(el.closest("#ask-form")&&el.name==="q")askText=el.value;
  if(el.dataset.key||el.dataset.draft)dirty.add(draftKey());
  if(el.dataset.key)draft().lifts[+el.dataset.lift].sets[+el.dataset.set][el.dataset.key]=el.value;
  if(el.dataset.draft&&el.dataset.draft!=="unit")draft()[el.dataset.draft]=el.type==="checkbox"?el.checked:el.value;
});
main.addEventListener("change",e=>{
  const el=e.target;
  if(el.id==="log-week"){week=+el.value;render();main.querySelector("#log-week").focus();}
  if(el.id==="log-workout"){workout=+el.value;day=planFor(week,archived).workouts[workout].day;render();main.querySelector("#log-workout").focus();}
  if(el.dataset.draft==="unit"){
    const d=draft(), factor=el.value==="kg"?0.45359237:1/0.45359237;
    if(d.unit!==el.value)d.lifts.forEach(l=>l.sets.forEach(s=>{if(s.weight!=="")s.weight=Math.round(+s.weight*factor*100)/100;}));
    d.unit=el.value;render();main.querySelector('[data-draft="unit"]').focus();
  }
  if(el.id==="daily-date"&&el.value&&["checkin","macros"].includes(view)){
    dayValue[view]=el.value;dailyError[view]="";render();dailyLoad(view);main.querySelector("#daily-date")?.focus();
  }
});
function feedback(message,failed=false){
  const el=main.querySelector(".feedback");if(el){el.textContent=message;el.classList.toggle("error",failed);}
}
async function saveDaily(kind,payload,message){
  const day=dayValue[kind],store=kind==="macros"?macroDays:checkins, form=main.querySelector("form"), button=form?.querySelector('[type="submit"]');
  const mayReplace=day in store;
  if(!mayReplace){feedback("Load this date’s saved entries before adding new ones.",true);return;}
  dailyBusy[kind]=true;if(button)button.disabled=true;feedback("Saving…");
  try{const result=await api(`/api/${kind}/${day}`,payload);store[day]=kind==="macros"?result.foods:result;dailyError[kind]="";if(view===kind&&day===dayValue[kind]){dailyBusy[kind]=false;render();feedback(message);}}
  catch{if(view===kind&&day===dayValue[kind])feedback("Couldn’t save. Please try again.",true);}
  finally{dailyBusy[kind]=false;if(button)button.disabled=false;if(view===kind&&day!==dayValue[kind])dailyLoad(kind);}
}
main.addEventListener("submit",async e=>{
  if(e.target.id==="ask-form"){
    const input=e.target.elements.namedItem("q"), query=input.value.trim();
    if(!query){e.preventDefault();input.value="";input.reportValidity();return;}
    e.preventDefault();askText=query;
    const link=main.querySelector("#ask-fallback");link.href=google(query);link.hidden=false;link.click();
    return;
  }
  e.preventDefault();const form=e.target,fd=new FormData(form);
  if(form.id==="checkin-form"&&!dailyBusy.checkin){
    const num=k=>fd.get(k)===""?null:Number(fd.get(k));
    saveDaily("checkin",{weight:num("weight"),unit:fd.get("unit"),sleep:num("sleep"),energy:num("energy"),soreness:num("soreness"),notes:fd.get("notes").trim()},"Check-in saved.");return;
  }
  if(form.id==="macro-goals-form"){
    const next={protein:+fd.get("protein"),carbs:+fd.get("carbs"),fat:+fd.get("fat")};
    if(Object.values(next).some(v=>!Number.isFinite(v)||v<=0||v>2000)){feedback("Enter a daily goal from 1 to 2,000 grams for each macro.",true);return;}
    macroGoals={protein:String(next.protein),carbs:String(next.carbs),fat:String(next.fat)};
    try{localStorage.setItem(GOALS_KEY,JSON.stringify(next));}catch{}
    render();return;
  }
  if(form.id==="food-form"&&!dailyBusy.macros){
    const name=fd.get("name").trim();if(!name){feedback("Enter a food or meal name.",true);return;}
    const foods=macroDays[dayValue.macros]||[];
    if(foods.length>=150){feedback("This date already has 150 entries.",true);return;}
    const food={name,protein:+fd.get("protein"),carbs:+fd.get("carbs"),fat:+fd.get("fat")};
    saveDaily("macros",{foods:[...foods,food]},"Food added.");return;
  }
  if(form.id!=="log-form"||busy)return;
  if(error){feedback("Reconnect to the saved log before saving.",true);return;}
  const d=draft(),w=week,i=workout,old=archived,key=draftKey();
  const exerciseList=d.exercises;
  const lifts=d.lifts.map((l,n)=>({name:exerciseList[n][l.swap?5:0],sets:l.sets.filter(s=>s.weight!==""||s.reps!=="")}));
  if(lifts.some(l=>l.sets.some(s=>s.weight===""||s.reps===""))){feedback("Fill in both weight and reps for each entered set. Use 0 for bodyweight.",true);return;}
  const complete=lifts.filter(l=>l.sets.length).map(l=>({...l,sets:l.sets.map(s=>({weight:+s.weight,reps:+s.reps}))}));
  const planned=finisherFor(planFor(w,old).workouts[i],w);
  const finisher=planned?.kind==="cardio"&&d.cardioMinutes!==""?{kind:"cardio",minutes:Number(d.cardioMinutes)}
    :planned?.kind==="abs"&&d.absCompleted?{kind:"abs"}:null;
  if(!complete.length&&!finisher){feedback(old?"Enter at least one completed set before saving.":"Log a completed set or finisher before saving.",true);return;}
  busy=true;const submit=form.querySelector('[type="submit"]');submit.disabled=true;feedback("Saving…");
  try{
    const saved=await api(old?"/api/sessions":"/api/rotation/sessions",{week:w,workout:i,date:d.date,unit:d.unit,notes:d.notes.trim(),lifts:complete,...(old?{}:{finisher})});
    const updated=[...(old?archive:logs).filter(l=>!(l.week===w&&l.workout===i)),saved];
    if(old)archive=updated;else logs=updated;
    dirty.delete(key);
    if(view==="log"&&draftKey()===key){busy=false;render();feedback("Workout saved.");main.querySelector(".log-actions")?.insertAdjacentHTML("beforeend",btn(`Daily check-in ${ico("arrow")}`,"post-checkin","outline",`data-date="${esc(saved.date)}"`));}
    else if(view!=="log")render();
  }catch{if(view==="log"&&draftKey()===key)feedback("Couldn’t save. Your entries are still here. Try again.",true);}
  finally{busy=false;const active=main.querySelector('#log-form [type="submit"]');if(active)active.disabled=false;}
});
function refreshCalendar(){
  const date=today();if(date===calendarDay)return;
  const previous=currentWeek();
  calendarDay=date;
  if(view==="overview"||view==="program"){
    if(week===previous)selectWeek(currentWeek());
    render();
  }
}
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshCalendar();});
window.addEventListener("focus",refreshCalendar);
setInterval(()=>{if(!document.hidden)refreshCalendar();},60000);
render();load();
