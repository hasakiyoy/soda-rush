// Soda Rush 2.6 – authoritative match process. Node.js 20+, no packages.
import http from 'node:http'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
const web=readFileSync(new URL('./index.html',import.meta.url),'utf8')
const index=web.replace('<meta charset=utf-8>','<meta charset=utf-8><meta name="match-server">')
if(index===web)throw Error('Expected matching Soda Rush index.html')
const rooms=new Map(), limit=Number(process.env.ROOM_LIMIT)||20
const hash=s=>createHash('sha256').update(s).digest('hex')
const key=()=>randomBytes(24).toString('hex')
const code=()=>randomBytes(3).toString('hex').toUpperCase()
// Only the bundled, trusted game code is compiled. Network packets are data.
const script=new vm.Script(web.split('<script>')[1].split('</script>')[0]+String.raw`
;({
init(config){
 host=true;me=-1;mode='room';size=config.size;mapId=config.mapId;demolition=config.demolition;quick=config.quick
 arena();verts=[]
},
update(dt){maintain();if(mode==='play')tick(dt)},
join(k,data,proof){let err,id=accept(k,o=>{err=o.err},{type:'join',n:data.n,g:data.g,side:data.side},proof);return {id,err}},
input(k,data){accept(k,()=>{},data)},
snap(k){let pair=[...links].find(([,l])=>l.key===k);return pair?snapshot(pair[0]):null},
list(){return {mode,count:links.size,size,mapId,demolition,quick}}
})
`)
function create(config){
 let room;do{room=code()}while(rooms.has(room))
 const nodes={},noop=()=>{}
 const engine=script.runInNewContext({SERVER22:true,performance,innerWidth:1000,innerHeight:700,devicePixelRatio:1,
 document:{getElementById:k=>nodes[k]??={value:'100',style:{},getContext:noop},exitPointerLock:noop},
 location:{hash:''},requestAnimationFrame:noop,onresize:null,onkeydown:null,onkeyup:null,onblur:null,onmousemove:null,onmouseup:null,onpagehide:null})
 engine.init(config)
 const instance={room,engine,used:Date.now()}
 rooms.set(room,instance);return instance
}
function sync(d){
 const config={mapId:[1,2,3,4].includes(d.mapId)?d.mapId:0,demolition:d.demolition!==false,size:d.size===3?3:5,quick:d.action==='quick'}
 let m=rooms.get(d.room)
 if(d.action){
 if(!['create','join','quick'].includes(d.action)||typeof d.secret!=='string'||d.secret.length<20||d.secret.length>150)return {err:'无效的连接信息'}
 if(config.quick)m=[...rooms.values()].find(r=>{let a=r.engine.list();return a.quick&&a.mode==='room'&&a.count<a.size*2&&a.size===config.size&&a.mapId===config.mapId&&a.demolition===config.demolition})
 if(d.action==='create'||config.quick&&!m){
 if(rooms.size>=limit)return {err:'服务器繁忙，请稍后重试'}
 m=create(config)}
 if(!m)return {err:'房间不存在或已结束'}
 let token=key(),join=m.engine.join(token,{n:typeof d.n==='string'?d.n:'玩家',g:d.g,side:d.side},hash(d.secret))
 if(join.err)return {err:join.err}
 m.used=Date.now()
 return {...m.engine.snap(token),room:m.room,token}
 }
 if(!m||typeof d.token!=='string'||!m.engine.snap(d.token))return {reset:true}
 if(!Array.isArray(d.messages))return {err:'请求无效'}
 m.used=Date.now()
 m.engine.input(d.token,{type:'ping'})
 for(let msg of d.messages.slice(0,10)){
 if(!msg||!['input','ready','lead','start','switch','leave'].includes(msg.type))continue
 if(Object.values(msg).some(v=>typeof v==='object'&&v!==null))continue
 m.engine.input(d.token,msg)
 }
 return m.engine.snap(d.token)||{reset:true}
}
let last=performance.now()
setInterval(()=>{let t=performance.now(),dt=Math.min(.1,(t-last)/1000);last=t
 for(let [id,m] of rooms){if(Date.now()-m.used>45000){rooms.delete(id);continue}
 if(!m.engine.list().count&&Date.now()-m.used>5000)continue
 m.engine.update(dt)}
},1000/30)
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 const reply=(obj,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
 try{
 let path=req.url.split('?')[0]
 if(req.method==='GET'&&['/squad-0.js','/squad-1.js'].includes(path)){res.writeHead(200,{'Content-Type':'application/javascript'});return res.end(readFileSync(new URL('.'+path,import.meta.url)))}
 if(req.method==='GET'&&path==='/health')return reply({version:'2.6',rooms:rooms.size})
 if(req.method==='GET'&&path==='/rooms')return reply([...rooms.values()].map(m=>({room:m.room,...m.engine.list()})).filter(o=>o.quick&&o.mode==='room'&&o.count))
 if(req.method==='GET'&&['/','/index.html','/classic.html'].includes(path)){
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
 return res.end(path==='/classic.html'?readFileSync(new URL('./classic.html',import.meta.url)):index)}
 if(path!=='/sync'||req.method!=='POST')return reply({},404)
 if(!req.headers['content-type']?.startsWith('application/json')||req.headers['sec-fetch-site']==='cross-site')return reply({},403)
 let raw='';req.setEncoding('utf8')
 for await(let chunk of req){raw+=chunk;if(raw.length>8192)return reply({},413)}
 reply(sync(JSON.parse(raw)))
 }catch(e){console.error(e.message);if(!res.headersSent)reply({},400);else res.end()}
})
server.listen(Number(process.env.PORT)||8787,process.env.HOST||'127.0.0.1',()=>console.log('Soda Rush 2.6 listening on',server.address()))
