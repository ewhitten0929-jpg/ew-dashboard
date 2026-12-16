// Each lift: name, muscle group, sets, rep target, rest (seconds), substitution.
export const archiveWorkouts = [
  {name:"Upper A", day:0, focus:"Chest, back & arms", duration:"45–60 min", lifts:[
    ["Barbell Bench Press","Chest",3,"6–8",150,"Dumbbell Bench Press"],
    ["Chest-Supported Row","Back",3,"8–10",120,"Seated Cable Row"],
    ["Incline Dumbbell Press","Chest",3,"8–12",120,"Incline Machine Press"],
    ["Lat Pulldown","Back",3,"8–12",90,"Assisted Pull-Up"],
    ["Dumbbell Lateral Raise","Shoulders",2,"12–15",60,"Cable Lateral Raise"],
    ["Cable Triceps Pressdown","Triceps",2,"10–15",60,"Dumbbell Triceps Extension"]
  ]},
  {name:"Lower A", day:1, focus:"Quads, hamstrings & core", duration:"45–60 min", lifts:[
    ["Back Squat","Quads",3,"6–8",180,"Goblet Squat"],
    ["Romanian Deadlift","Hamstrings",3,"8–10",150,"Dumbbell Romanian Deadlift"],
    ["Leg Press","Quads",3,"10–12",120,"Dumbbell Step-Up"],
    ["Seated Leg Curl","Hamstrings",2,"10–15",75,"Lying Leg Curl"],
    ["Standing Calf Raise","Calves",2,"12–15",60,"Dumbbell Calf Raise"],
    ["Cable Crunch","Core",2,"10–15",60,"Reverse Crunch"]
  ]},
  {name:"Upper B", day:3, focus:"Shoulders, back & arms", duration:"45–60 min", lifts:[
    ["Dumbbell Shoulder Press","Shoulders",3,"6–10",150,"Machine Shoulder Press"],
    ["Lat Pulldown","Back",3,"8–12",120,"Assisted Pull-Up"],
    ["Dumbbell Bench Press","Chest",3,"8–12",120,"Machine Chest Press"],
    ["Seated Cable Row","Back",3,"8–12",90,"One-Arm Dumbbell Row"],
    ["Reverse Pec Deck","Rear Delts",2,"12–15",60,"Dumbbell Rear Delt Fly"],
    ["Dumbbell Curl","Biceps",2,"10–15",60,"Cable Curl"]
  ]},
  {name:"Lower B", day:4, focus:"Glutes, hamstrings & quads", duration:"45–60 min", lifts:[
    ["Barbell Hip Thrust","Glutes",3,"8–10",150,"Dumbbell Glute Bridge"],
    ["Bulgarian Split Squat","Quads",3,"8–12 / side",120,"Reverse Lunge"],
    ["Lying Leg Curl","Hamstrings",3,"10–15",90,"Seated Leg Curl"],
    ["Leg Extension","Quads",2,"10–15",75,"Goblet Squat"],
    ["Seated Calf Raise","Calves",2,"12–15",60,"Standing Calf Raise"],
    ["Pallof Press","Core",2,"10–12 / side",60,"Dead Bug"]
  ]}
];
const archiveWeeks = [
  ["Foundation","Find your starting weights. Finish each set with about 3 good reps left."],
  ["Foundation","Keep the same weights and add a rep where your form stays solid."],
  ["Build","Aim to finish sets with 2–3 reps left. Add reps before adding weight."],
  ["Build","If every set reaches the top of its rep range with 2 reps left, increase by the smallest available increment next time."],
  ["Build","Start near the low end of the range after a weight increase, then build back up."],
  ["Build","Aim for about 2 reps left. Repeat weights if you’re not recovering well."],
  ["Consolidate","Aim for 1–2 good reps left without grinding or changing your form."],
  ["Deload","Do one fewer set per lift. Use lighter loads and finish with 3–4 reps left."]
];
const build = [
  ...archiveWeeks.slice(0,7),
  ["Reload","Ease off slightly this week. Leave about 3 reps in reserve before the final build."],
  ["Build","Resume your usual working weights if you feel recovered. Build reps before adding load."],
  ["Build","Keep 2 good reps in reserve. Add a small amount of weight only if you own the full rep range."],
  ["Consolidate","Match or improve your best clean sets without chasing maxes."],
  archiveWeeks[7]
];
const session=(name,day,focus,lifts)=>({name,day,focus,duration:"45–60 min",lifts});
const [upperA,lowerA,upperB,lowerB]=archiveWorkouts;
const push=session("Push",0,"Chest, shoulders & triceps",[
  upperA.lifts[0], upperB.lifts[0], upperA.lifts[2], upperA.lifts[4], upperA.lifts[5]
]);
const pull=session("Pull",1,"Back, rear delts & biceps",[
  upperA.lifts[1], upperA.lifts[3], ["One-Arm Dumbbell Row","Back",2,"10–12 / side",90,"Seated Cable Row"],
  upperB.lifts[4], upperB.lifts[5]
]);
const legs=session("Legs",2,"Quads, hamstrings & calves",[
  lowerA.lifts[0],lowerA.lifts[2],lowerA.lifts[3],lowerA.lifts[4],lowerA.lifts[5]
]);
const upper=session("Upper",4,"Chest, back, shoulders & arms",[
  ["Incline Barbell Press","Chest",3,"6–10",150,"Incline Dumbbell Press"],upperB.lifts[3],
  upperB.lifts[1],upperA.lifts[4],upperB.lifts[5],upperA.lifts[5]
]);
const lower=session("Lower",5,"Glutes, hamstrings & quads",[
  lowerA.lifts[1],lowerB.lifts[1],lowerB.lifts[0],lowerB.lifts[4],lowerB.lifts[5]
]);
const withFinishers=(workouts,absDays)=>workouts.map((workout,i)=>({
  ...workout,
  previousCore:workout.lifts.filter(l=>l[1]==="Core"),
  lifts:workout.lifts.filter(l=>l[1]!=="Core"),
  finisher:absDays.includes(i)?{kind:"abs",circuit:absDays.indexOf(i)}:{kind:"cardio"}
}));
export const rotation=[
  {name:"Push / Pull / Legs / Upper / Lower",workouts:withFinishers([push,pull,legs,upper,lower],[1,4])},
  {name:"Upper / Lower",workouts:withFinishers(archiveWorkouts,[1,3])},
  {name:"Full Body",workouts:withFinishers([
    session("Full Body A",0,"Squat, horizontal push & pull",[lowerA.lifts[0],upperA.lifts[0],upperA.lifts[1],lowerA.lifts[3],lowerA.lifts[5]]),
    session("Full Body B",2,"Hinge, vertical push & pull",[lowerA.lifts[1],upperB.lifts[0],upperB.lifts[1],lowerA.lifts[2],lowerA.lifts[4]]),
    session("Full Body C",4,"Single-leg, incline press & row",[lowerB.lifts[1],upperA.lifts[2],upperB.lifts[3],lowerB.lifts[2],lowerB.lifts[5]])
  ],[0,2])}
];
export const BLOCK_LENGTH=12;
export const blockFor=w=>Math.floor((w-1)/BLOCK_LENGTH)+1;
export const blockStart=b=>(b-1)*BLOCK_LENGTH+1;
export const blockWeek=w=>(w-1)%BLOCK_LENGTH+1;
export const splitFor=b=>rotation[(b-1)%rotation.length];
export const planFor=(w,archive=false)=>archive?{name:"Original 8-week plan",workouts:archiveWorkouts,weeks:archiveWeeks}:{...splitFor(blockFor(w)),weeks:build};
export const setCount=(base,week,archive=false)=>(archive?week===8:blockWeek(week)===BLOCK_LENGTH)?Math.max(1,base-1):base;
export function finisherFor(workout,week){
  if(!workout.finisher)return null;
  const light=blockWeek(week)===BLOCK_LENGTH;
  if(workout.finisher.kind==="cardio")return {
    kind:"cardio",label:"Cardio",dose:light?"5–10 min":"10–15 min",
    guidance:light?"Walk, bike, or use the elliptical at an easy pace.":"Walk briskly, bike, or use the elliptical at a pace you can talk through."
  };
  return {
    kind:"abs",label:"Abs",dose:light?"1 round":"2 rounds",
    guidance:workout.finisher.circuit===0?"Dead bug: 8 reps per side. Reverse crunch: 10 reps.":"Side plank: 20 seconds per side. Bird dog: 8 reps per side."
  };
}
