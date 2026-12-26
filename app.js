import express from 'express'
import {WebSocketServer} from 'ws'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,scrypt,timingSafeEqual,createHash,randomInt} from 'node:crypto'
import {promisify} from 'node:util'
import {teams,deliver,target,bucket,award} from './cricket.js'
import {answer,blocked,callLine,colour} from './intelligence.js'

const db=new DatabaseSync(process.env.DB_PATH||'arena.sqlite')
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS fan(id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, salt TEXT, digest BLOB, role TEXT);
CREATE TABLE IF NOT EXISTS session(key TEXT PRIMARY KEY, fan INTEGER, expires INTEGER);
CREATE TABLE IF NOT EXISTS delivery(seq INTEGER PRIMARY KEY, payload TEXT);
CREATE TABLE IF NOT EXISTS pick(fan INTEGER, innings INTEGER, over INTEGER, bucket TEXT, points INTEGER, PRIMARY KEY(fan,innings,over));
CREATE TABLE IF NOT EXISTS message(id INTEGER PRIMARY KEY, name TEXT, text TEXT);
`)
const sql=q=>db.prepare(q)
const uid=()=>randomBytes(32).toString('hex')
const key=t=>createHash('sha256').update(t).digest('hex')
const derive=promisify(scrypt)
const app=express()
app.disable('x-powered-by')
app.use(express.json({limit:'8kb'}),express.static('web'))
const windows=new Map()
function exceeded(k,max){
  const times=(windows.get(k)||[]).filter(t=>Date.now()-t<10000)
  windows.set(k,times)
  if(times.length>=max)return true
  times.push(Date.now())
  return false
}
setInterval(()=>{for(const [k,a] of windows)if(Date.now()-a.at(-1)>10000)windows.delete(k)
  sql('DELETE FROM session WHERE expires<?').run(Date.now())
},60000)
const fail=(r,n,error)=>r.status(n).json({error})
async function register(email,name,password,role){
  const salt=uid(), digest=await derive(password,salt,64)
  return sql('INSERT OR IGNORE INTO fan(email,name,salt,digest,role) VALUES(?,?,?,?,?)').run(email,name,salt,digest,role).changes
}
if(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD)
  await register(process.env.ADMIN_EMAIL.trim().toLowerCase(),'Match director',process.env.ADMIN_PASSWORD,'admin')
app.post(['/api/auth/login','/api/auth/signup'],async(q,r)=>{
  if(exceeded('login:'+q.ip,30))return fail(r,429,'Try again in ten seconds')
  const {password,name}=q.body||{}
  const email=String(q.body?.email||'').trim().toLowerCase()
  const signup=q.path.endsWith('signup')
  if(typeof password!=='string'|| password.length<6 || password.length>256 || !/^[^@\s]+@[^@\s]+$/.test(email))return fail(r,400,'Check your email and use at least six password characters')
  if(signup){
    if(typeof name!=='string'||!name.trim()||name.length>32)return fail(r,400,'Enter a display name up to 32 characters')
    if(!await register(email,name.trim(),password,'fan'))return fail(r,409,'Account exists. Log in instead.')
  }
  const f=sql('SELECT * FROM fan WHERE email=?').get(email)
  if(!f||(!signup&&!timingSafeEqual(await derive(password,f.salt,64),f.digest)))return fail(r,401,'Invalid login')
  const token=uid()
  sql('INSERT INTO session VALUES(?,?,?)').run(key(token),f.id,Date.now()+604800000)
  r.status(signup?201:200).json({token,user:{id:f.id,name:f.name,email,role:f.role}})
})
function member(q,r,next){
  const t=q.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  q.fan=t&&sql('SELECT id,name,role FROM fan JOIN session ON fan.id=session.fan WHERE key=? AND expires>?').get(key(t),Date.now())
  if(!q.fan)return fail(r,401,'Sign in to join the game')
  next()
}
let live=JSON.parse(sql('SELECT payload FROM delivery ORDER BY seq DESC LIMIT 1').get()?.payload||'null')
const server=app.listen(process.env.PORT||3000)
const hub=new WebSocketServer({server,path:'/ws',maxPayload:1024})
const stream=(since)=>sql('SELECT payload FROM delivery WHERE seq>? ORDER BY seq').iterate(Math.max(0,Number(since)||0))
hub.on('connection',(ws,req)=>{
  ws.on('error',()=>ws.terminate())
  const params=new URL(req.url,'http://localhost').searchParams
  if(params.get('matchId')!=='demo')return ws.close(1008)
  for(const row of stream(params.get('since')??live?.seq))ws.send(row.payload)
})
function publish(data){
  const packet=JSON.stringify(data)
  for(const peer of hub.clients){
    if(peer.bufferedAmount>4e6)peer.terminate()
    else if(peer.readyState===1)peer.send(packet)
  }
}
const rank=()=>sql('SELECT name, SUM(COALESCE(points,0)) AS points FROM pick JOIN fan ON fan.id=pick.fan GROUP BY fan.id ORDER BY points DESC,fan.id LIMIT 25').all()
const outcomes=[0,0,0,0,0,1,1,1,1,1,1,2,2,3,4,4,6,'Wd','Nb','W']
function tick(){
  const b=deliver(live,outcomes[randomInt(outcomes.length)])
  b.commentary=callLine(b)
  db.exec('BEGIN')
  try{
    sql('INSERT INTO delivery VALUES(?,?)').run(b.seq,JSON.stringify(b))
    if(b.closed){
      const actual=bucket(b.overRuns)
      for(const guess of ['0-5','6-10','11+'])
        sql('UPDATE pick SET points=? WHERE innings=? AND over=? AND bucket=?').run(award(guess,actual),b.innings,b.over,guess)
      if(b.finished)sql('DELETE FROM pick WHERE innings=? AND points IS NULL').run(b.innings)
    }
    db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');throw e}
  live=b
  publish(b)
  if(b.closed)publish({type:'leaderboard',leaderboard:rank()})
  colour({outcome:b.outcome,batter:b.batter,bowler:b.bowler}).then(text=>{
    if(!text)return
    b.commentary+=' · '+text
    sql('UPDATE delivery SET payload=? WHERE seq=?').run(JSON.stringify(b),b.seq)
    publish({type:'commentary',ref:b.seq,text:b.commentary})
  }).catch(console.error)
  return b
}
app.get('/api/health',(q,r)=>r.json({status:'ok'}))
app.get('/api/matches',(q,r)=>r.json({matches:[{id:'demo',teams,status:'live',score:live.score,innings:live.innings,seq:live.seq,next:target(live)}]}))
const root='/api/matches/demo'
app.get(root+'/balls',(q,r)=>r.json({balls:Array.from(stream(q.query.since),x=>JSON.parse(x.payload))}))
app.get(root+'/leaderboard',(q,r)=>r.json({leaderboard:rank()}))
app.post(root+'/predictions',member,(q,r)=>{
  const {innings,over,bucket}=q.body||{}, next=target(live)
  if(!['0-5','6-10','11+'].includes(bucket)||!Number.isInteger(innings)||!Number.isInteger(over))return fail(r,400,'Invalid prediction')
  if(innings!==next.innings||over!==next.over)return fail(r,409,'Only the next over is open')
  if(!sql('INSERT OR IGNORE INTO pick VALUES(?,?,?,?,NULL)').run(q.fan.id,innings,over,bucket).changes)return fail(r,409,'Already entered for this over')
  r.status(201).json({innings,over,bucket})
})
app.get(root+'/chat',(q,r)=>r.json({messages:sql('SELECT * FROM message ORDER BY id DESC LIMIT 40').all().reverse()}))
app.post(root+'/chat',member,async(q,r)=>{
  const text=q.body?.text?.trim?.()
  if(!text||text.length>200)return fail(r,400,'Use 1–200 characters')
  if(exceeded('chat:'+q.fan.id,5))return fail(r,429,'Five messages per ten seconds')
  if(await blocked(text))return fail(r,422,'Please keep the chat respectful')
  const name=q.fan.name,id=sql('INSERT INTO message(name,text) VALUES(?,?)').run(name,text).lastInsertRowid
  const message={type:'chat',name,text,id}
  publish(message)
  r.status(201).json(message)
})
app.post(root+'/ask',async(q,r)=>{
  const question=q.body?.question?.trim?.()
  if(!question||question.length>240)return fail(r,400,'Enter a short match question')
  if(exceeded('ask:'+q.ip,30))return fail(r,429,'Please slow down')
  r.json({answer:await answer(question,live)})
})
app.post(root+'/simulate',member,(q,r)=>q.fan.role==='admin'?r.json(tick()):fail(r,403,'Admin only'))
app.use((err,q,r,next)=>fail(r,err.status||500,'Unable to process request'))
tick()
setInterval(tick,2400)
