const SIZE=15, EMPTY=0, X=1, O=2;
const $=id=>document.getElementById(id);
const screens={home:$("homeScreen"),online:$("onlineScreen"),game:$("gameScreen")};
let board=Array.from({length:SIZE},()=>Array(SIZE).fill(EMPTY));
let moves=[],turn=X,gameOver=false,mode="offline",roomCode="",myMark=null,starter=X;
let supabaseClient=null,channel=null,onlineBusy=false,roomStateVersion=0;
let zoom=1,panX=0,panY=0,pointers=new Map(),gesture=null;
const boardEl=$("board"),stage=$("boardStage"),viewport=$("boardViewport");

function showScreen(name){Object.entries(screens).forEach(([k,v])=>v.classList.toggle("hidden",k!==name));$("homeBtn").classList.toggle("hidden",name==="home");}
function toast(msg){const t=$("toast");t.textContent=msg;t.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove("show"),2300);}
function markHTML(m){return m===X?'<span class="red">X</span>':'<span class="blue">O</span>';}
function statusText(){if(gameOver)return $("gameMessage").textContent;return `${turn===X?"X":"O"} đang đi`;}
function render(){
  boardEl.innerHTML="";
  for(let r=0;r<SIZE;r++)for(let c=0;c<SIZE;c++){
    const v=board[r][c],b=document.createElement("button");
    b.className="cell"+(v===X?" x":v===O?" o":"");
    if(moves.length&&moves[moves.length-1].r===r&&moves[moves.length-1].c===c)b.classList.add("last");
    b.type="button";b.setAttribute("role","gridcell");b.setAttribute("aria-label",`Hàng ${r+1}, cột ${c+1}${v?" "+(v===X?"X":"O"):" trống"}`);
    b.textContent=v===X?"X":v===O?"O":"";b.disabled=!!v||gameOver||(mode==="online"&&turn!==myMark);
    b.addEventListener("click",()=>play(r,c));boardEl.appendChild(b);
  }
  $("turnText").innerHTML=gameOver?($("gameMessage").textContent):`${markHTML(turn)} đến lượt`;
  $("undoBtn").classList.toggle("hidden",mode==="online");
}
function resetBoard(nextStarter){
  board=Array.from({length:SIZE},()=>Array(SIZE).fill(EMPTY));moves=[];starter=nextStarter||starter;turn=starter;gameOver=false;$("gameMessage").textContent=`${starter===X?"X":"O"} đi trước`;render();resetZoom();
}
function hasWon(r,c,m){
  const dirs=[[1,0],[0,1],[1,1],[1,-1]];
  return dirs.some(([dr,dc])=>{
    let n=1;
    for(const sign of [-1,1]){let rr=r+dr*sign,cc=c+dc*sign;while(rr>=0&&rr<SIZE&&cc>=0&&cc<SIZE&&board[rr][cc]===m){n++;rr+=dr*sign;cc+=dc*sign;}}
    return n>=5;
  });
}
function applyMove(r,c,m,fromRemote=false){
  if(gameOver||board[r][c]!==EMPTY)return false;
  board[r][c]=m;moves.push({r,c,m});turn=m===X?O:X;
  if(hasWon(r,c,m)){gameOver=true;$("gameMessage").textContent=`${m===X?"X":"O"} thắng!`;toast(`${m===X?"X":"O"} thắng!`);}
  else if(moves.length===SIZE*SIZE){gameOver=true;$("gameMessage").textContent="Hòa!";}
  else $("gameMessage").textContent=gameOver?"":`${turn===X?"X":"O"} đến lượt`;
  render();
  if(mode==="online"&&!fromRemote)publishState();
  return true;
}
function play(r,c){
  if(mode==="online"){
    if(turn!==myMark){toast("Đang chờ đối thủ đi.");return;}
    if(onlineBusy)return;
    if(applyMove(r,c,myMark)){}
  }else{
    if(applyMove(r,c,turn)&&mode==="ai"&&!gameOver&&turn===O)setTimeout(aiMove,260);
  }
}
function undo(){
  if(!moves.length||gameOver)return;
  if(mode==="ai"&&moves[moves.length-1].m===O)moves.pop();
  const last=moves.pop();if(!last)return;
  board[last.r][last.c]=EMPTY;turn=last.m;$("gameMessage").textContent=`${turn===X?"X":"O"} đến lượt`;render();
}
function aiMove(){
  if(mode!=="ai"||gameOver||turn!==O)return;
  const candidates=[];
  for(let r=0;r<SIZE;r++)for(let c=0;c<SIZE;c++)if(board[r][c]===EMPTY){
    let near=false;for(let dr=-2;dr<=2;dr++)for(let dc=-2;dc<=2;dc++){const rr=r+dr,cc=c+dc;if(rr>=0&&rr<SIZE&&cc>=0&&cc<SIZE&&board[rr][cc])near=true;}
    if(near||moves.length===0)candidates.push([r,c]);
  }
  let best=null,bestScore=-Infinity;
  for(const [r,c] of candidates){
    board[r][c]=O;let score=scoreMove(r,c,O)*1.05;board[r][c]=EMPTY;
    board[r][c]=X;score+=scoreMove(r,c,X);board[r][c]=EMPTY;
    score+=Math.random()*0.15;
    if(score>bestScore){bestScore=score;best=[r,c];}
  }
  if(!best)best=[7,7];applyMove(best[0],best[1],O);
}
function scoreMove(r,c,m){
  let score=0;const dirs=[[1,0],[0,1],[1,1],[1,-1]];
  for(const [dr,dc] of dirs){let count=1,open=0;
    for(const s of [-1,1]){let rr=r+dr*s,cc=c+dc*s;while(rr>=0&&rr<SIZE&&cc>=0&&cc<SIZE&&board[rr][cc]===m){count++;rr+=dr*s;cc+=dc*s;}if(rr>=0&&rr<SIZE&&cc>=0&&cc<SIZE&&board[rr][cc]===EMPTY)open++;}
    const vals={5:100000,4:12000,3:1000,2:100,1:10};score+=(vals[count]||1)*(open===2?1:open===1?.45:.08);
  }return score;
}
function startGame(m){mode=m;roomCode="";myMark=null;$("modeLabel").textContent=m==="ai"?"ĐẤU VỚI MÁY":"OFFLINE";$("roomBadge").classList.add("hidden");$("leaveRoom").classList.add("hidden");$("restartBtn").textContent="Đánh lại";resetBoard(X);showScreen("game");}
function setZoom(){stage.style.transform=`translate(calc(-50% + ${panX}px),calc(-50% + ${panY}px)) scale(${zoom})`;}
function resetZoom(){zoom=1;panX=0;panY=0;setZoom();}
function changeZoom(z){zoom=Math.max(1,Math.min(3.2,z));if(zoom===1){panX=0;panY=0;}setZoom();}
$("zoomIn").onclick=()=>changeZoom(zoom*1.25);$("zoomOut").onclick=()=>changeZoom(zoom/1.25);$("zoomReset").onclick=resetZoom;
function distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
viewport.addEventListener("pointerdown",e=>{if(e.pointerType==="mouse"&&e.button!==0)return;viewport.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.size===1)gesture={type:"pan",x:e.clientX,y:e.clientY,px:panX,py:panY};else if(pointers.size===2){const pts=[...pointers.values()];gesture={type:"pinch",dist:distance(pts[0],pts[1]),zoom};}});
viewport.addEventListener("pointermove",e=>{if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.size===2&&gesture?.type==="pinch"){const pts=[...pointers.values()];changeZoom(gesture.zoom*distance(pts[0],pts[1])/Math.max(1,gesture.dist));}else if(pointers.size===1&&gesture?.type==="pan"&&zoom>1){panX=gesture.px+e.clientX-gesture.x;panY=gesture.py+e.clientY-gesture.y;setZoom();}});
function endPointer(e){pointers.delete(e.pointerId);if(pointers.size===0)gesture=null;else if(pointers.size===1){const p=[...pointers.values()][0];gesture={type:"pan",x:p.x,y:p.y,px:panX,py:panY};}}
viewport.addEventListener("pointerup",endPointer);viewport.addEventListener("pointercancel",endPointer);
viewport.addEventListener("wheel",e=>{e.preventDefault();changeZoom(zoom*(e.deltaY<0?1.1:.9));},{passive:false});

$("homeBtn").onclick=()=>{if(mode==="online"&&channel)leaveOnline();showScreen("home");};
$("backHome1").onclick=()=>showScreen("home");
document.querySelectorAll("[data-mode]").forEach(b=>b.onclick=()=>{const m=b.dataset.mode;if(m==="online"){showScreen("online");return;}startGame(m);});
$("restartBtn").onclick=()=>{if(mode==="online"){const s=emptyState(turn===X?O:X);applyRemoteState(s);publishState();}else resetBoard(turn===X?O:X);};
$("undoBtn").onclick=undo;
$("leaveRoom").onclick=()=>{leaveOnline();showScreen("home");};
$("roomInput").addEventListener("input",e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,4));

function emptyState(next=X){return {board:Array.from({length:SIZE},()=>Array(SIZE).fill(0)),moves:[],turn:next,gameOver:false,message:`${next===X?"X":"O"} đi trước`,starter:next};}
function getState(){return {board,moves,turn,gameOver,message:$("gameMessage").textContent,starter};}
function applyRemoteState(s){if(!s||!Array.isArray(s.board))return;board=s.board;moves=s.moves||[];turn=s.turn;gameOver=!!s.gameOver;starter=s.starter||X;$("gameMessage").textContent=s.message||"";render();}
function supa(){const url=localStorage.getItem("caro_supabase_url"),key=localStorage.getItem("caro_supabase_key");if(!url||!key){const u=prompt("Dán Supabase Project URL (xem README):");if(!u)return null;const k=prompt("Dán Supabase anon/public key:");if(!k)return null;localStorage.setItem("caro_supabase_url",u.trim());localStorage.setItem("caro_supabase_key",k.trim());}try{supabaseClient=window.supabase.createClient(localStorage.getItem("caro_supabase_url"),localStorage.getItem("caro_supabase_key"));return supabaseClient;}catch(e){toast("Thông tin Supabase không hợp lệ.");return null;}}
function randomCode(){const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";let s="";for(let i=0;i<4;i++)s+=chars[Math.floor(Math.random()*chars.length)];return s;}
async function createOnline(){
  const db=supa();if(!db)return;
  $("onlineStatus").textContent="Đang tạo phòng...";
  const state=emptyState(X);let code;
  for(let i=0;i<8;i++){code=randomCode();const {error}=await db.from("caro_rooms").insert({code,state});if(!error)break;if(i===7){$("onlineStatus").textContent="Không tạo được phòng. Kiểm tra bảng và quyền Supabase.";return;}}
  enterRoom(code,X,state);
}
async function joinOnline(){
  const code=$("roomInput").value.trim();if(code.length!==4){toast("Nhập đủ mã phòng 4 ký tự.");return;}
  const db=supa();if(!db)return;$("onlineStatus").textContent="Đang tìm phòng...";
  const {data,error}=await db.from("caro_rooms").select("code,state").eq("code",code).maybeSingle();
  if(error||!data){$("onlineStatus").textContent="Không tìm thấy phòng. Kiểm tra mã và thử lại.";return;}
  enterRoom(code,O,data.state);
}
function enterRoom(code,mark,state){
  roomCode=code;myMark=mark;mode="online";applyRemoteState(state);
  $("modeLabel").textContent="ONLINE";$("roomCode").textContent=code;$("roomBadge").classList.remove("hidden");$("leaveRoom").classList.remove("hidden");
  $("gameMessage").textContent=state.message||"Đã kết nối phòng";showScreen("game");render();
  channel=supabaseClient.channel("caro-"+code).on("postgres_changes",{event:"UPDATE",schema:"public",table:"caro_rooms",filter:"code=eq."+code},payload=>{if(payload.new?.state)applyRemoteState(payload.new.state);}).subscribe(status=>{if(status==="SUBSCRIBED")toast(`Đã vào phòng ${code}`);});
}
async function publishState(){
  if(!supabaseClient||!roomCode)return;
  onlineBusy=true;const {error}=await supabaseClient.from("caro_rooms").update({state:getState(),updated_at:new Date().toISOString()}).eq("code",roomCode);
  onlineBusy=false;if(error)toast("Chưa đồng bộ được. Kiểm tra kết nối mạng.");
}
async function leaveOnline(){if(channel&&supabaseClient){await supabaseClient.removeChannel(channel);channel=null;}roomCode="";myMark=null;}
$("createRoom").onclick=createOnline;$("joinRoom").onclick=joinOnline;

if("serviceWorker" in navigator && location.protocol!=="file:"){window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));}
if(location.protocol==="file:")$("installHint").textContent="Để cài như ứng dụng, hãy đưa thư mục lên GitHub Pages theo README.";
render();
