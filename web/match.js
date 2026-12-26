const el=id=>document.getElementById(id)
const modal=document.querySelector('dialog')
const api='/api/matches/demo'
let user=JSON.parse(localStorage.fan||'null'),latest,seq=0,entries=[],timer
function notice(message){
  el('notice').textContent=message
  clearTimeout(timer)
  timer=setTimeout(()=>el('notice').textContent='',5200)
}
function account(){el('account').textContent=user?'Sign out':'Sign in'}
account()
el('account').onclick=()=>{
  if(!user)return modal.showModal()
  localStorage.removeItem('fan')
  user=null
  account()
  renderPick()
}
el('close').onclick=()=>modal.close()
async function request(path,data){
  const response=await fetch(path,data?{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+user?.token},body:JSON.stringify(data)}:{cache:'no-store'})
  const value=await response.json()
  if(!response.ok){
    if(response.status===401 && path.startsWith(api)){user=null;account();modal.showModal()}
    throw Error(value.error)
  }
  return value
}
function submit(id,action){
  el(id).onsubmit=async event=>{
    event.preventDefault()
    const button=event.submitter
    if(button)button.disabled=true
    try{await action(Object.fromEntries(new FormData(el(id))),button?.value)}
    catch(e){if(modal.open)el('error').textContent=e.message;else notice(e.message)}
    finally{if(button)button.disabled=false}
  }
}
submit('auth',async(data,mode)=>{
  user=await request('/api/auth/'+(mode||'login'),data)
  localStorage.fan=JSON.stringify(user)
  modal.close()
  el('auth').reset()
  el('error').textContent=''
  account()
  renderPick()
  notice('Welcome, '+user.user.name)
})
submit('say',async data=>{if(!user)return modal.showModal();await request(api+'/chat',data);el('say').reset()})
submit('ask',async data=>{
  el('answer').textContent='Checking the scorecard…'
  try{el('answer').textContent=(await request(api+'/ask',data)).answer}
  catch(e){el('answer').textContent='Could not reach the match desk. Try again.'}
})
const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
if(Speech){
  el('voice').hidden=false
  el('voice').onclick=()=>{
    const mic=new Speech()
    mic.lang='en-IN'
    mic.onresult=e=>{el('ask').elements.question.value=e.results[0][0].transcript;el('ask').requestSubmit()}
    mic.onerror=()=>notice('Voice unavailable. Type your question instead.')
    mic.start()
  }
}
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text})
function chip(value){
  const c=node('span',value)
  c.dataset.v=value
  return c
}
function next(){
  return latest.finished||latest.over===20?{innings:latest.innings+1,over:1}:{innings:latest.innings,over:latest.over+1}
}
const pickKey=({innings,over})=>['pick',user?.user.email,innings,over].join(':')
function renderPick(){
  if(!latest)return
  const p=next(),chosen=localStorage.getItem(pickKey(p))
  el('round').textContent='INNINGS '+p.innings+'  /  OVER '+p.over
  for(const button of el('choices').children)button.classList.toggle('selected',button.textContent===chosen)
  el('result').textContent=chosen?'Your pick · '+chosen+' runs':'10 points for a hit · 3 for the adjacent range'
}
for(const button of el('choices').children)button.onclick=async()=>{
  if(!user)return modal.showModal()
  if(!latest)return notice('Waiting for a score')
  const p=next(),k=pickKey(p)
  try{await request(api+'/predictions',{...p,bucket:button.textContent});localStorage.setItem(k,button.textContent);renderPick()}
  catch(e){notice(e.message)}
}
function display(b){
  latest=b
  const {team,runs,wickets,overs,runRate}=b.score
  el('teams').textContent=team+' v '+(team==='Chennai'?'Bengaluru':'Chennai')
  el('score').textContent=runs+'/'+wickets
  el('stats').textContent='Innings '+b.innings+'  ·  '+overs+' overs  ·  CRR '+runRate.toFixed(2)
  el('recent').replaceChildren(...b.state.history.map(chip),node('strong',b.overRuns+' runs'))
  const rows=Object.entries(b.state.bat).sort((a,c)=>Number(!!a[1].out)-Number(!!c[1].out))
  el('bat').replaceChildren(...rows.map(([name,s])=>{
    const row=document.createElement('tr')
    row.append(...[name+(s.out?' · out':''),s.runs,s.balls,s.balls?(100*s.runs/s.balls).toFixed(1):'—'].map(v=>node('td',v)))
    return row
  }))
  const spell=b.state.spells[b.bowler]
  el('bowl').textContent='Bowling · '+b.bowler+'   '+spell.wickets+'/'+spell.runs
  el('feed').replaceChildren(...entries.map(x=>{
    const row=document.createElement('div')
    row.append(node('b',x.overs),chip(x.outcome),node('div',x.commentary))
    return row
  }))
  renderPick()
}
function receive(b){
  if(b.seq<=seq)return
  seq=b.seq
  if(latest?.innings!==b.innings)entries=[]
  entries.unshift(b)
  entries.length=Math.min(entries.length,35)
  display(b)
  localStorage.card=JSON.stringify(entries)
}
function rank(list){el('rank').replaceChildren(...(list.length?list.map(x=>node('li',x.name+' · '+x.points+' pts')):[node('li','First place is open')]))}
function chat(m){
  const box=el('chat')
  if(el('m'+m.id))return
  const p=node('p',m.text)
  p.id='m'+m.id
  p.prepend(node('strong',m.name+'  ·  '))
  box.append(p)
  while(box.children.length>60)box.firstChild.remove()
  box.scrollTop=box.scrollHeight
}
function connect(){
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws?matchId=demo&since='+seq)
  ws.onopen=()=>{
    el('status').textContent='● Live'
    request(api+'/leaderboard').then(x=>rank(x.leaderboard)).catch(()=>notice('Rankings unavailable'))
    request(api+'/chat').then(x=>x.messages.forEach(chat)).catch(()=>notice('Chat unavailable'))
  }
  ws.onmessage=event=>{
    const m=JSON.parse(event.data)
    if(m.type==='ball')receive(m)
    if(m.type==='leaderboard')rank(m.leaderboard)
    if(m.type==='chat')chat(m)
    if(m.type==='commentary'){
      const row=entries.find(x=>x.seq===m.ref)
      if(row){row.commentary=m.text;display(latest)}
    }
  }
  ws.onclose=()=>{el('status').textContent='Reconnecting';setTimeout(start,1500)}
}
async function start(){
  try{
    const {matches:[m]}=await request('/api/matches')
    if(!seq||m.seq<seq){
      seq=0;entries=[]
      const data=await request(api+'/balls?since='+Math.max(0,m.seq-30))
      data.balls.forEach(receive)
    }
    connect()
  }catch{
    el('status').textContent='Offline'
    if(!latest && localStorage.card){entries=JSON.parse(localStorage.card);display(entries[0])}
    setTimeout(start,3000)
  }
}
start()
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js')
