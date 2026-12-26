import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import {deliver,bucket,award,target} from './cricket.js'
import {randomUUID} from 'node:crypto'
test('extras, boundaries, strike, over and innings',()=>{
  let b=deliver(null,'Wd')
  b=deliver(b,'Nb')
  assert.equal(b.overs,'0.0')
  assert.equal(b.score.runs,2)
  for(let i=0;i<6;i++)b=deliver(b,1)
  assert.equal(b.runRate,8)
  assert.equal(b.closed,true)
  assert.equal(deliver(b,0).batter,'Ravi')
  for(let i=0;i<10;i++)b=deliver(b,'W')
  assert.equal(b.finished,true)
  assert.deepEqual(target(b),{innings:2,over:1})
  assert.equal(deliver(b,4).score.runs,4)
})
test('bucket boundaries and distance',()=>{
  assert.deepEqual([5,6,10,11].map(bucket),['0-5','6-10','6-10','11+'])
  assert.deepEqual([0,7,12].map(x=>award('0-5',bucket(x))),[10,3,0])
})
test('API, auth, moderation, 50 fans and ordered replay',{timeout:20000},async t=>{
  const password=randomUUID(),email='director@example.test'
  const server=spawn(process.execPath,['app.js'],{env:{...process.env,PORT:'18472',DB_PATH:':memory:',ADMIN_EMAIL:email,ADMIN_PASSWORD:password,GROQ_API_KEY:''},stdio:'inherit'})
  t.after(()=>server.kill())
  const url='http://127.0.0.1:18472/api/',m='matches/demo/'
  const call=async(path,data,token,status=200)=>{
    const r=await fetch(url+path,data?{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data)}:{})
    assert.equal(r.status,status,path)
    return r.json()
  }
  for(let n=0;n<80;n++){try{await fetch(url+'health');break}catch{await sleep(50)}}
  assert.deepEqual(await call('health'),{status:'ok'})
  const admin=(await call('auth/login',{email,password})).token
  const {user,token}=await call('auth/signup',{email:'fan@example.test',name:'Fan',password,role:'admin'},null,201)
  assert.equal(user.role,'fan')
  await call(m+'simulate',{},token,403)
  await call(m+'simulate',{},null,401)
  const pick={...(await call('matches')).matches[0].next,bucket:'6-10'}
  await call(m+'predictions',pick,token,201)
  await call(m+'predictions',pick,token,409)
  await call(m+'predictions',{...pick,over:1},token,409)
  await call(m+'chat',{text:'idiot'},token,422)
  for(let i=0;i<4;i++)await call(m+'chat',{text:'Come on'},token,201)
  await call(m+'chat',{text:'Six'},token,429)
  assert.match((await call(m+'ask',{question:'Who is top scorer?'})).answer,/runs/)
  assert.match((await call(m+'ask',{question:'Who will win?'})).answer,/don’t/)
  const since=(await call('matches')).matches[0].seq
  async function watch(){
    const ws=new WebSocket('ws://127.0.0.1:18472/ws?matchId=demo&since='+since)
    t.after(()=>ws.close())
    const log=new Map()
    ws.onmessage=e=>{const b=JSON.parse(e.data);if(b.type==='ball')log.set(b.seq,Date.now()-b.at)}
    await once(ws,'open')
    return log
  }
  const fans=await Promise.all(Array.from({length:50},watch))
  let b
  do{b=await call(m+'simulate',{},admin)}while(b.over<2||!b.closed)
  const replay=await watch()
  for(let i=0;i<100&&![...fans,replay].every(log=>log.has(b.seq));i++)await sleep(10)
  const expected=Array.from({length:b.seq-since},(_,i)=>since+i+1)
  for(const log of [...fans,replay])assert.deepEqual([...log.keys()].slice(0,expected.length),expected)
  const worst=Math.max(...fans.flatMap(log=>[...log.values()]))
  console.log('50 fans, deliveries',expected.length,'max ms',worst)
  assert.ok(worst<1000)
  assert.equal((await call(m+'leaderboard')).leaderboard[0].points,award('6-10',bucket(b.overRuns)))
  assert.deepEqual((await call(m+'balls?since='+since)).balls.slice(0,expected.length).map(x=>x.seq),expected)
})
