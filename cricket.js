export const teams = ['Chennai','Bengaluru']
const squads = ['Surya Ravi Arjun Hari Ashwin Dinesh Vinay Anand Murali Prakash Deepak','Rahul Mayank Aditya Kabir Naveen Dev Kiran Harsh Vijay Ajay Mohit'].map(x=>x.split(' '))
export const bucket = runs => runs<6?'0-5':runs<11?'6-10':'11+'
export function award(a,b){
  return a===b?10:[a,b].includes('6-10')?3:0
}
export function target(b){
  if(!b || b.finished || b.over===20) return {innings:(b?.innings||0)+1,over:1}
  return {innings:b.innings,over:b.over+1}
}
export function deliver(prev, outcome){
  const fresh=!prev || prev.finished
  const innings=fresh?(prev?.innings||0)+1:prev.innings
  const side=(innings-1)%2
  const s=fresh?{legal:0,runs:0,wickets:0,pair:[0,1],bat:{},history:[],spells:{}}:structuredClone(prev.state)
  const over=1+Math.floor(s.legal/6)
  if(prev?.over!==over || fresh) s.history=[]
  const batter=squads[side][s.pair[0]], bowler=squads[1-side][6+(over-1)%5]
  const extra=['Wd','Nb'].includes(outcome), wicket=outcome==='W'
  const runs=extra?1:wicket?0:outcome
  const line=s.bat[batter]??={runs:0,balls:0}
  const spell=s.spells[bowler]??={runs:0,wickets:0}
  s.history.push(outcome)
  s.runs+=runs
  spell.runs+=runs
  if(!extra){s.legal++;line.runs+=runs;line.balls++}
  if(wicket){spell.wickets++;line.out=true;s.pair[0]=++s.wickets+1}
  if(!extra && runs%2)s.pair.reverse()
  const finished=s.wickets===10 || s.legal===120
  const closed=finished || (!extra && s.legal%6===0)
  if(closed)s.pair.reverse()
  const overs=Math.floor(s.legal/6)+'.'+s.legal%6
  const runRate=s.legal?Number((6*s.runs/s.legal).toFixed(2)):0
  const score={team:teams[side],runs:s.runs,wickets:s.wickets,overs,runRate}
  const overRuns=s.history.reduce((n,x)=>n+(typeof x==='number'?x:x==='W'?0:1),0)
  return {type:'ball',seq:(prev?.seq||0)+1,innings,over,overs,score,runRate,runs,wicket,extra,legal:!extra,batter,bowler,outcome,state:s,finished,closed,overRuns,at:Date.now()}
}
