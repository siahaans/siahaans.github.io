import {auth,signInWithEmailAndPassword,signOut,onAuthStateChanged,connect,doc,getDoc,setDoc,addDoc,collection,query,where,orderBy,limit,startAfter,getDocs,getCountFromServer,serverTimestamp,deleteField,deleteDoc,writeBatch,Timestamp} from "./firebase.js?v=20";   // ?v= : cegah browser memakai firebase.js lama (tanpa writeBatch) dari cache
import {ls,pk,clean} from "./util.js";
import {cacheGet,cacheSet,enc,dec,tsMs} from "./wocache.js?v=1";
import {startJob,sendToOneDrive} from "./ms.js?v=1";
import {loadPaddocks,searchPaddocks,getPaddock,fmtLuas,basisOf,luasFor,basisWarn,basisRank,basisLow,TS} from "./paddock.js?v=24";
import {loadOps,searchOps,getOpByCode,getOpByDesc,opsForDept,normDept,DEPTS as OP_DEPTS} from "./operation.js";
import {loadUnits,unitsOf,getUnit} from "./unit.js";

const $=id=>document.getElementById(id);
let db;
const mods={},MV={bkm:15,'nomor-wo':3,overhead:1,timesheet:2,sandbox:7,compile:4,'impor-wo':1,laporan:9,'export-excel':26,peta:6,timeline:2,costing:23,audit:25};const mod=n=>mods[n]||(mods[n]=import('./'+n+'.js'+(MV[n]?'?v='+MV[n]:'')));   // timeline / costing / export-excel / peta dimuat saat dipakai; MV = versi modul yang berubah (hindari salinan lama di cache browser)
let me=null,cur={id:null,status:'open',mode:'plan'},master=null,ops=null,padFail=false,opsFail=false,luasRO=true,sel=-1;
const MAXR=100;
const isR=(...r)=>r.includes(me.role)||me.role==='admin';
const show=v=>{['list','formv','rep','sbx'].forEach(x=>$(x).hidden=x!==v);$('nav').hidden=false;$('ld').hidden=true;document.body.dataset.v=v;$('bList').classList.toggle('on',v==='list');$('bRep').classList.toggle('on',v==='rep');
 if((v!=='rep'&&location.hash==='#laporan')||(v!=='sbx'&&location.hash==='#sandbox'))history.replaceState(null,'',location.pathname+location.search);if(v==='list')dBar()};
const msg=e=>alert('Gagal: '+(e.code||e.message)+(e.code==='permission-denied'?'\nDitolak server. Bila Anda baru memasang fitur Log Aktivitas, pastikan Rules koleksi auditLogs sudah di-Publish di Firebase.':''));

/* ---------- referensi DOM ---------- */
const paper=document.querySelector('#formv .paper');
const opEl=$('op'),opBody=opEl.querySelector('tbody'),ctlRow=opBody.querySelector('.ctl');
const ukBody=document.querySelector('#uk tbody');
const startEl=$('fStart'),endEl=$('fEnd');
const S=()=>[...paper.querySelectorAll('[data-s]')];            // input tetap (header, man power, footer)
const opRows=()=>[...opBody.querySelectorAll('tr.r')];          // baris Operation
const ntCol=$('ntcol');
const ukRows=()=>[...ukBody.children];                          // baris Unit Kerja (selalu sama banyak)

/* ---------- autocorrect PT & Department: ketikan disesuaikan ke pilihan baku ---------- */
paper.querySelectorAll('[data-fix]').forEach(el=>{
 const opts=[...$(el.dataset.fix).options].map(o=>o.value);
 const key=v=>v.toLowerCase().replace(/[^a-z0-9]/g,'');
 el.addEventListener('change',()=>{
  const k=key(el.value);if(!k)return;
  const hit=opts.find(o=>key(o)===k)||(()=>{const m=opts.filter(o=>key(o).includes(k));return m.length===1?m[0]:null})();
  if(hit)el.value=hit;
 });
});
const iStart=S().indexOf(startEl),iClose=S().indexOf($('dClose'));   // posisi Forecast Start & Tanggal Closing di array s

/* ---------- tanggal & shift ---------- */
const MONTH=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const MON=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
const dParts=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s||'');return m?{y:+m[1],m:+m[2]-1,d:+m[3]}:null};
const dLong=s=>{const p=dParts(s);return p?p.d+' '+MONTH[p.m]+' '+p.y:''};
const dShort=s=>{const p=dParts(s);return p?p.d+' '+MON[p.m]:''};
const shiftTxt=(sh,s,fn)=>sh?('Shift '+sh+(dParts(s)?' - '+fn(s):'')):'';

/* ---------- baris Operation + Unit Kerja (selalu berpasangan) ---------- */
const OPT='<option value="">None</option><option value="1">Shift 1</option><option value="2">Shift 2</option><option value="3">Shift 3</option>';
const T='<input type="text" ';
const OPROW='<tr class="r"><td class="n"></td>'+
 '<td>'+T+'data-k="code"></td><td>'+T+'data-k="desc"></td>'+
 '<td>'+T+'data-k="paddock" autocomplete="off" spellcheck="false"></td>'+
 '<td>'+T+'data-k="luas" class="luas" readonly></td>'+
 '<td>'+T+'data-k="hk" class="hk"></td><td>'+T+'data-k="uom"></td>'+
 '<td>'+T+'data-k="open" class="open"></td><td>'+T+'data-k="close" class="close"></td>'+
 '<td class="pct"></td>'+
 '<td class="kc"><select class="sh" title="Pilih shift">'+OPT+'</select>'+T+'class="ket" spellcheck="false" title="Bisa diedit. Format: Shift 1 - 17 November 2026"></td></tr>';
const UKROW='<tr><td class="n"><span class="nn"></span><button type="button" class="tsck" title="Cek timesheet: cari baris timesheet dengan tanggal, shift, dan unit yang sama">Cek</button></td><td class="uc ucn"></td><td class="uc ucj"></td><td class="uc ucr"></td><td class="uc uce"></td><td class="uc ucv"></td>'+
 '<td class="n"></td><td>'+T+'class="uk2" readonly tabindex="-1"></td><td class="mc md"></td><td class="mc mn"></td><td class="mc mk"></td><td class="mc mr"></td></tr>';


function mkRow(r){
 r=r||{};
 ctlRow.insertAdjacentHTML('beforebegin',OPROW);
 const o=ctlRow.previousElementSibling;
 ukBody.insertAdjacentHTML('beforeend',UKROW);
 const u=ukBody.lastElementChild;
 [o,u].forEach(t=>t.querySelectorAll('[data-k]').forEach(e=>{const x=r[e.dataset.k];e.value=x==null?'':x}));
 o.querySelector('.sh').value=r.shift||'';
 const di=o.querySelector('[data-k=desc]');di.title=di.value;
 o.dataset.note=r.note||'';   // catatan baris (ikut shift & tanggal baris ini)
 o.dataset.date=r.date||'';   // tanggal khusus baris (kosong = ikut Forecast Start)
 o.querySelector('.luas').readOnly=luasRO;
 setMats(u,matsFrom(r));
 setUnits(u,unitsFrom(r));
 return o;
}
function markSel(){
 opRows().forEach((tr,i)=>tr.firstElementChild.classList.toggle('sel',i===sel));
 ukRows().forEach((tr,i)=>{tr.children[0].classList.toggle('sel',i===sel);tr.children[6].classList.toggle('sel',i===sel)});
}
function renum(){
 ntSync();
 opRows().forEach((tr,i)=>{tr.firstElementChild.textContent=i+1});
 ukRows().forEach((tr,i)=>{tr.children[0].querySelector('.nn').textContent=i+1;tr.children[6].textContent=i+1});
 markSel();
}
// keterangan (Operation) dan kode unit (Unit Kerja kanan) mengikuti shift + Forecast Start
function sync(){
 const s=startEl.value,ur=ukRows();
 opRows().forEach((tr,i)=>{
  const sh=tr.querySelector('.sh').value,dt=tr.dataset.date||s;
  tr.querySelector('.ket').value=shiftTxt(sh,dt,dLong);
  if(ur[i])ur[i].querySelector('.uk2').value=shiftTxt(sh,dt,dShort);
 });
 srLater();
}

/* ---------- hitung total ---------- */
const v=e=>parseFloat(String(e.value).replace(',','.'))||0;
const f2=x=>Math.round(x*100)/100;
const fm=x=>x?String(f2(x)).replace('.',','):'';
const sum=c=>{let s=0;opEl.querySelectorAll('tbody .'+c).forEach(e=>{s+=v(e)});return s};
function calc(){
 opRows().forEach(r=>{
  const o=v(r.querySelector('.open')),c=v(r.querySelector('.close'));
  r.querySelector('.pct').textContent=o?String(f2(c/o*100)).replace('.',',')+'%':'';
 });
 const o=sum('open'),c=sum('close');
 $('tLuas').textContent=fm(sum('luas'));$('tHK').textContent=fm(sum('hk'));
 $('tOpen').textContent=fm(o);$('tClose').textContent=fm(c);
 $('tPct').textContent=o?String(f2(c/o*100)).replace('.',',')+'%':'';
 calcUK();
}
// Unit & Material berubah: hitung ulang kebutuhan material (dosis x Open) lalu Summary Rencana/Realisasi (yang memuat totalnya)
function calcUK(){recalcMats();srLater()}
document.getElementById('uk').addEventListener('input',calcUK);

/* ---------- Summary Rencana (di dalam kotak WO, ikut tercetak & Export Excel) + Summary Realisasi (di luar kotak, tidak dicetak) ----------
 * Menggantikan tabel Man Power Support. Terisi otomatis dari baris Operation + Unit & Material, urut tanggal lalu shift
 * (tanggal baris; kosong = Forecast Start). Hanya baris dengan Open > 0; baris tanpa Open = di luar rencana (tetap masuk Summary Realisasi).
 * Aktivitas = Desc tanpa awalan "PC -" dan kode di belakang. */
const srBody=document.querySelector('#sr tbody'),srFoot=document.querySelector('#sr tfoot'),rzEl=$('rz');
const hasV=x=>String(x==null?'':x).trim()!=='';
const actShort=d=>clean(d).replace(/^[A-Z]{1,4}\s*-\s*/,'');
const numT=x=>{const n=nf(x);return n==null?String(x==null?'':x).trim():nTxt(n)};
// total per unit (kode) & per material (nama + satuan), satu baris teks per kelompok
function uTot(M,code,jlh,vals){const n=String(code||'').trim();if(!n)return;const k=n.toLowerCase();const g=M.get(k)||{n,j:0,v:new Map()};M.set(k,g);g.j+=nf(jlh)||0;vals.forEach(([x,u])=>{const y=nf(x);if(y!=null)g.v.set(u,(g.v.get(u)||0)+y)})}
function mTot(M,nm,sat,x){const n=String(nm||'').trim(),y=nf(x);if(!n||y==null)return;const k=n.toLowerCase()+'|'+(sat||'');const g=M.get(k)||{n,sat:sat||'',v:0};M.set(k,g);g.v+=y}
const uTxt=M=>[...M.values()].map(g=>[g.n+(g.j>1?' \u00d7'+nTxt(g.j):''),...[...g.v].map(([u,x])=>nTxt(x)+' '+u)].join(' \u00b7 ')).join('\n');
const mTxt=M=>[...M.values()].map(g=>g.n+' \u00b7 '+nTxt(g.v)+(g.sat?' '+g.sat:'')).join('\n');
let srT=0;const srLater=()=>{if(!srT)srT=requestAnimationFrame(()=>{srT=0;srDraw()})};
function srRows(){
 const st=startEl.value,k=x=>x||'9';
 return collect().rows.map((r,i)=>({r,i,date:r.date||st||''})).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:k(a.r.shift)<k(b.r.shift)?-1:k(a.r.shift)>k(b.r.shift)?1:a.i-b.i);
}
const srTd=(tr,t,c,sp)=>{const x=document.createElement('td');if(c)x.className=c;x.textContent=t||'';if(sp)Object.assign(x,sp);tr.appendChild(x);return x};
// satu entri = beberapa baris tabel: tiap unit & tiap material satu baris (nama & angka selalu sejajar), kolom lain digabung (rowSpan).
// Isi sel: teks, atau {t,c,ti} (teks, kelas tambahan, tooltip). min = jumlah baris minimal (untuk menyamakan dengan tabel pasangannya).
function srBlock(head,U,M,min){
 const k=Math.max(U.length,M.length,1,min||0),out=[],put=(tr,x,c)=>{const o=x&&typeof x==='object'?x:{t:x},e=srTd(tr,o.t,c+(o.c?' '+o.c:''));if(o.ti)e.title=o.ti};
 for(let i=0;i<k;i++){
  const tr=document.createElement('tr'),c=i?' sr-s':'',u=U[i]||(i?['','']:['\u2013','']),m=M[i]||(i?['','']:['\u2013','']);
  if(!i)head(tr,{rowSpan:k});
  put(tr,u[0],'sr-l'+c);put(tr,u[1],'sr-c'+c);put(tr,m[0],'sr-l'+c);put(tr,m[1],'sr-c'+c);out.push(tr);
 }
 return out;
}
const srU=r=>(r.units||[]).filter(u=>!u.x&&(hasV(u.code)||hasV(u.impl)||hasV(u.est))),srM=r=>(r.mats||[]).filter(m=>!m.x&&(hasV(m.mat)||hasV(m.keb)));
const uName=(c,i,j)=>(c||'\u2013')+(i?' + '+i:'')+((nf(j)||0)>1?' \u00d7'+numT(j):'');
function srDraw(){
 const L=srRows(),td=srTd;
 let tl=0,th=0,n=0;const rows=[],SB=[],UT=new Map(),MT=new Map();
 L.forEach(({r,date})=>{
  if(!(nf(r.open)>0))return;                           // hanya baris yang punya Open (rencana luas); tanpa Open = pekerjaan di luar rencana
  const us=srU(r),ms=srM(r);
  n++;tl+=nf(r.open)||0;th+=nf(r.hk)||0;const no=n;
  const U=us.map(u=>[uName(u.code,u.impl,u.jlh),hasV(u.est)?numT(u.est)+' '+(u.estu||'HM'):'']);
  const M=ms.map(m=>[m.mat||'\u2013',hasV(m.keb)?numT(m.keb)+(m.sat?' '+m.sat:''):'']);
  const b=srBlock((tr,sp)=>{td(tr,String(no),'n',sp);td(tr,dShort(date),'sr-c',sp);td(tr,r.shift,'sr-c',sp);td(tr,actShort(r.desc),'sr-l',sp);td(tr,r.paddock,'sr-c',sp);td(tr,numT(r.open),'sr-c',sp);td(tr,numT(r.hk),'sr-c',sp)},U,M);
  rows.push(...b);SB.push({r,date,no,us,ms,rows:b});
  us.forEach(u=>uTot(UT,u.code,u.jlh,[[u.est,u.estu||'HM']]));ms.forEach(m=>mTot(MT,m.mat,m.sat,m.keb));
 });
 if(!rows.length){const tr=document.createElement('tr');td(tr,'Belum ada rencana di baris Operation.','sr-none').colSpan=11;rows.push(tr)}
 srBody.replaceChildren(...rows);
 const UP=[...UT.values()].map(g=>[g.n+(g.j>1?' \u00d7'+nTxt(g.j):''),[...g.v].map(([u,x])=>nTxt(x)+' '+u).join(' \u00b7 ')]),MP=[...MT.values()].map(g=>[g.n,nTxt(g.v)+(g.sat?' '+g.sat:'')]);
 const F=n?srBlock((tr,sp)=>{td(tr,'Total','sr-t',{rowSpan:sp.rowSpan,colSpan:5});td(tr,nTxt(tl),'sr-c',sp);td(tr,nTxt(th),'sr-c',sp)},UP,MP):[];
 srFoot.replaceChildren(...F);
 tkDraw(L);
 rzDraw(L,SB,F);
}

/* Summary Realisasi: di luar kotak WO (tidak dicetak), di kanan Summary Rencana; tiap entri sejajar dengan baris rencananya
 * (tanggal & shift sama, baris unit/material ke-i = realisasi unit/material rencana ke-i). Bila layar tidak cukup lebar, tabel pindah ke bawah form.
 * Baris tanpa Open yang punya realisasi dengan tanggal, shift & Op Code sama dengan entri rencana (hasil Cek Timesheet: Paddock Aktual berbeda)
 * ikut di entri itu; sisanya tampil di bagian "Di luar rencana". Sel bertanda = paddock lain, unit/material pengganti atau di luar rencana. */
const rzU=u=>hasV(u.rhm)||hasV(u.rjlh)||hasV(u.rout)||hasV(u.rcode)||hasV(u.rimpl);
const rzHas=r=>hasV(r.close)||hasV(r.uom)||(r.units||[]).some(rzU)||(r.mats||[]).some(m=>hasV(m.real));
const rzOut=u=>hasV(u.rout)&&(u.ruom||'Ha')!=='Ha';   // output Ha sudah tampak di Luas; output m / rit ditampilkan di HM/KM
const rzHm=u=>[hasV(u.rhm)?numT(u.rhm)+' '+(u.rhmu||'HM'):'',rzOut(u)?numT(u.rout)+' '+u.ruom:''].filter(Boolean).join(' \u00b7 ');
const rzQty=m=>numT(m.real)+((m.rsat||m.sat)?' '+(m.rsat||m.sat):'');
// jendela Edit/Simpan (lebar FWW px) di kiri kertas bila cukup ruang; tidak cukup: pindah ke kiri bawah
const FWW=148,fwTop=()=>{const vw=document.documentElement.clientWidth,pw=rzEl.parentNode.offsetWidth||820;return (vw-pw)/2-10>=FWW+16};
const RZW=440,RZMIN=320,RZG=26;let rzSide=false,rzPairs=[],rzOpen=false;   // RZG = kantong (tombol) + jarak; rzOpen: tabel sedang dibuka
function rzMode(){                 // lebar & geser kiri kertas supaya tabel muat di kanan; null = tidak muat (tampil di bawah form)
 const vw=document.documentElement.clientWidth,pw=rzEl.parentNode.offsetWidth||820,l=(vw-pw)/2,free=vw-10-l-pw-RZG;
 if(free>=RZW)return{w:RZW,s:0};
 const s=Math.max(0,Math.min(RZW-free,l-10-(fwTop()?FWW+16:0))),w=Math.floor(free+s);   // jendela Edit/Simpan di kiri tetap kelihatan
 return w>=RZMIN?{w,s}:null;
}
function rzDraw(L,SB,F){
 rzPairs=[];rzEl.textContent='';
 if(!L.some(({r})=>rzHas(r))&&cur.mode!=='real'){rzEl.hidden=true;rzFit();return}
 const side=rzSide=!!rzMode(),td=srTd,X=(t,ti)=>({t:t||'\u2013',c:'rz-x',ti}),mu=t=>({t,c:'rz-mu'});
 const el=(t,c,x,p)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;if(p)p.appendChild(e);return e};
 const kOf=(d,r)=>d+'|'+(r.shift||'')+'|'+nk(r.code),at=new Map(),pads=new Map(),loose=[];
 SB.forEach(b=>{const k=kOf(b.date,b.r);at.set(k,b);b.x=[];(pads.get(k)||pads.set(k,[]).get(k)).push(b.r.paddock)});
 L.forEach(({r,date})=>{if(nf(r.open)>0||!rzHas(r))return;const b=at.get(kOf(date,r));if(b)b.x.push(r);else loose.push({r,date})});
 // total seluruh realisasi (termasuk di luar rencana)
 let tl=0,th=0;const UT=new Map(),MT=new Map();
 L.forEach(({r})=>{if(!rzHas(r))return;tl+=nf(r.close)||0;th+=nf(r.uom)||0;
  (r.units||[]).filter(rzU).forEach(u=>uTot(UT,u.rcode||u.code,u.rjlh||u.jlh,[[u.rhm,u.rhmu||'HM'],...(rzOut(u)?[[u.rout,u.ruom]]:[])]));
  (r.mats||[]).filter(m=>hasV(m.real)).forEach(m=>mTot(MT,m.rmat||m.mat,m.rsat||m.sat,m.real))});
 // sel unit / material realisasi, dibandingkan dengan rencana entri b (b null = tidak ada rencana pembanding)
 const uCell=(u,b,pl)=>{const c=u.rcode||u.code,t=uName(c,u.rimpl||u.impl,u.rjlh||u.jlh);if(!b)return t;
  if(!b.us.some(p=>nk(p.code)===nk(c)))return X(t,pl?'Unit diganti. Rencana: '+uName(u.code,u.impl):'Unit di luar rencana');
  if(pl&&hasV(u.rimpl)&&nk(u.rimpl)!==nk(u.impl))return X(t,'Implement diganti. Rencana: '+(u.impl||'tanpa implement'));
  return t};
 const mCell=(m,b,pl)=>{const nm=m.rmat||m.mat;if(!b)return nm||'\u2013';
  return b.ms.some(p=>nk(p.mat)===nk(nm))?nm||'\u2013':X(nm,pl?'Material diganti. Rencana: '+(m.mat||'\u2013'):'Material di luar rencana')};
 const real=(r,b,pad,min)=>{       // baris realisasi dari satu baris Operation
  const ru=(r.units||[]).filter(rzU),rm=(r.mats||[]).filter(m=>hasV(m.real)),own=b&&b.r===r;
  const U=own?[...b.us.map(u=>rzU(u)?[uCell(u,b,1),rzHm(u)]:[mu('\u2013'),'']),...ru.filter(u=>!b.us.includes(u)).map(u=>[uCell(u,b,0),rzHm(u)])]:ru.map(u=>[uCell(u,b,0),rzHm(u)]);
  const M=own?[...b.ms.map(m=>hasV(m.real)?[mCell(m,b,1),rzQty(m)]:[mu('\u2013'),'']),...rm.filter(m=>!b.ms.includes(m)).map(m=>[mCell(m,b,0),rzQty(m)])]:rm.map(m=>[mCell(m,b,0),rzQty(m)]);
  const put=(tr,x,c,sp)=>{const o=typeof x==='object'?x:{t:x},e=td(tr,o.t,c+(o.c?' '+o.c:''),sp);if(o.ti)e.title=o.ti};
  return srBlock((tr,sp)=>{put(tr,pad,'sr-c',sp);td(tr,numT(r.close),'sr-c',sp);td(tr,numT(r.uom),'sr-c',sp)},U,M,min);
 };
 // kantong di tepi kanan kertas: klik = tabel realisasi meluncur keluar (kertas tetap di tengah selama tertutup)
 const pk=el('button','rz-pk',null,rzEl),box=el('div','rz-in',null,rzEl);pk.type='button';box.id='rzin';pk.setAttribute('aria-controls','rzin');
 pk.innerHTML='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg><span>Realisasi</span>';pk.onclick=()=>{rzOpen=!rzOpen;rzFit()};
 const NC=side?7:8,tb=el('table','rz-tb',null,box),cg=el('colgroup',null,null,tb);
 (side?[19,8,6,20,15,20,12]:[4,14,8,6,21,14,21,12]).forEach(w=>el('col',null,null,cg).style.width=w+'%');
 const hd=el('thead',null,null,tb),h1=el('tr',null,null,hd),t1=el('th',null,'Summary Realisasi',h1),h2=el('tr',null,null,hd);
 t1.colSpan=NC;el('span','rz-np','tidak ikut tercetak',t1);
 (side?[]:['No']).concat(['Paddock','Luas (Ha)','HK','Unit','HM/KM','Material','Qty']).forEach(x=>el('th',null,x,h2));
 rzPairs.push([[$('sr').tHead.rows[0]],[h1]],[[$('sr').tHead.rows[1]],[h2]]);
 const bd=el('tbody',null,null,tb),body=[];
 SB.forEach(b=>{
  const k=b.rows.length,rs=[];
  if(rzHas(b.r))rs.push(...real(b.r,b,mu(b.r.paddock),k));
  else for(let i=0;i<k;i++){const tr=document.createElement('tr');if(!i){td(tr,b.r.paddock,'sr-c rz-mu',{rowSpan:k});td(tr,'belum ada realisasi','rz-na',{rowSpan:k,colSpan:6})}rs.push(tr)}
  const P=pads.get(kOf(b.date,b.r));
  b.x.forEach(r=>rs.push(...real(r,b,P.some(p=>nk(p)===nk(r.paddock))?X(r.paddock,'Pekerjaan tambahan di luar rencana (Open kosong)'):X(r.paddock,'Paddock berbeda dari rencana ('+P.filter(Boolean).join(', ')+')'))));
  if(!side)rs[0].insertBefore(Object.assign(document.createElement('td'),{className:'n',textContent:b.no,rowSpan:rs.length}),rs[0].firstChild);
  body.push(...rs);rzPairs.push([b.rows,rs]);
 });
 if(!SB.length){const tr=document.createElement('tr');td(tr,'\u2013','sr-none').colSpan=NC;body.push(tr);rzPairs.push([[...srBody.rows],[tr]])}
 bd.replaceChildren(...body);
 if(F.length){
  const UP=[...UT.values()].map(g=>[g.n+(g.j>1?' \u00d7'+nTxt(g.j):''),[...g.v].map(([u,x])=>nTxt(x)+' '+u).join(' \u00b7 ')]),MP=[...MT.values()].map(g=>[g.n,nTxt(g.v)+(g.sat?' '+g.sat:'')]);
  const f=srBlock((tr,sp)=>{td(tr,'Total','sr-t',{rowSpan:sp.rowSpan,colSpan:side?1:2});td(tr,nTxt(tl),'sr-c',sp);td(tr,nTxt(th),'sr-c',sp)},UP,MP,F.length);
  el('tfoot',null,null,tb).append(...f);rzPairs.push([F,f]);
 }
 if(loose.length){                  // tanggal/shift/aktivitas tanpa entri rencana: tidak bisa disejajarkan
  const t2=el('table','rz-tb rz-lo',null,box),c2=el('colgroup',null,null,t2);[...cg.children].forEach(c=>c2.appendChild(c.cloneNode()));
  const th2=el('th',null,'Di luar rencana',el('tr',null,null,el('thead',null,null,t2)));th2.colSpan=NC;el('span','rz-np','tanggal, shift & aktivitas ini tidak ada di rencana (sudah termasuk di Total)',th2);
  const b2=el('tbody',null,null,t2);
  loose.forEach(({r,date})=>{const h=el('tr',null,null,b2);td(h,[dShort(date),r.shift?'Shift '+r.shift:'',actShort(r.desc)||'(tanpa aktivitas)'].filter(Boolean).join(' \u00b7 '),'rz-lh').colSpan=NC;
   const rs=real(r,null,X(r.paddock,'Pekerjaan di luar rencana'));if(!side)rs[0].insertBefore(Object.assign(document.createElement('td'),{className:'n',rowSpan:rs.length}),rs[0].firstChild);b2.append(...rs)});
 }
 const lg=el('p','rz-lg',null,box);el('i','rz-sw',null,lg);el('span',null,'Berbeda dari rencana: paddock lain, unit/material pengganti, atau di luar rencana. Arahkan kursor ke sel untuk melihat rencananya.',lg);
 const nx=box.querySelectorAll('td.rz-x').length;pk.dataset.n=nx;if(nx)el('b','rz-pkn',String(nx),pk);   // jumlah sel berbeda dari rencana
 rzEl.classList.toggle('rz-below',!side);rzEl.hidden=false;rzFit();
}
// tertutup: hanya kantong, kertas di tengah. Terbuka: samakan tinggi baris Summary Rencana & Realisasi (pasangan per entri),
// geser kertas ke kiri bila perlu, dan taruh tabel sejajar #sr
function rzFit(){
 const R=document.documentElement;
 document.querySelectorAll('#sr tr').forEach(t=>{t.style.removeProperty('--rzh');t.classList.remove('rz-st')});rzEl.querySelectorAll('tr').forEach(t=>t.style.height='');
 const on=!rzEl.hidden&&rzEl.offsetParent!==null,m=on?rzMode():null;      // offsetParent null = form/tab WO sedang tidak tampil
 if(on&&!!m!==rzSide){srLater();return}
 const open=!!(on&&m&&rzOpen),pk=rzEl.querySelector('.rz-pk');
 R.classList.toggle('rz-on',open);R.style.setProperty('--rzs',(open?m.s:0)+'px');rzEl.classList.toggle('rz-open',open);
 if(pk){const n=+pk.dataset.n;pk.setAttribute('aria-expanded',open);pk.title=(open?'Sembunyikan':'Lihat')+' Summary Realisasi'+(n?' ('+n+' sel berbeda dari rencana)':'')}
 if(!on||!m){rzEl.style.width=rzEl.style.top='';return}
 rzEl.style.width=open?(m.w+RZG)+'px':'';
 if(open){
  const H=t=>t.getBoundingClientRect().height,P=rzPairs.map(([a,b])=>[a,b,a.map(H),b.map(H)]);
  P.forEach(([a,b,ha,hb])=>{
   const k=a.length;
   for(let i=0;i<k-1;i++){const h=Math.max(ha[i],hb[i]);a[i].style.setProperty('--rzh',h+'px');b[i].style.height=h+'px'}
   const rest=hb.slice(k-1),B=rest.reduce((x,y)=>x+y,0),h=Math.max(ha[k-1],B);   // baris realisasi yang lebih banyak -> baris rencana terakhir dipertinggi
   a[k-1].style.setProperty('--rzh',h+'px');a[k-1].classList.toggle('rz-st',h>ha[k-1]+1);   // rz-st: unit/material di atas, sejajar pasangannya
   rest.forEach((x,j)=>{b[k-1+j].style.height=(j===rest.length-1?x+h-B:x)+'px'});
  });
 }
 rzEl.style.top='0px';
 const w=rzEl.getBoundingClientRect().top,r0=open?rzEl.querySelector('tr').getBoundingClientRect().top-w:0;
 rzEl.style.top=($('sr').tHead.rows[0].getBoundingClientRect().top-w-r0)+'px';
}
let rzT=0;const rzLater=()=>{if(!rzT)rzT=requestAnimationFrame(()=>{rzT=0;rzFit()})};
addEventListener('resize',rzLater);
new ResizeObserver(rzLater).observe(paper);

/* ---------- material: banyak material per baris, diisi lewat pop-up ---------- */
// data per baris: [{mat,sat,dosis,keb,real, rmat,rsat, x}] disimpan di rows[i].mats; kolom lama vnik/vnama/vest/vhk tetap diisi (teks bertumpuk) untuk modul lain
//   mat/sat/dosis/keb = RENCANA;  real = jumlah terpakai
//   rmat/rsat         = material/satuan AKTUAL bila berbeda dari rencana (kosong = sama dengan rencana)
//   x=true            = material DI LUAR RENCANA (hanya punya realisasi: rmat, rsat, real)
const SATS=['','L','ml','Kg','gr','Unit'];
const ME=()=>({mat:'',sat:'',dosis:'',keb:'',real:'',rmat:'',rsat:'',x:false});
const mSame=(a,b)=>String(a||'').trim().toLowerCase()===String(b||'').trim().toLowerCase();
const nf=s=>{const x=parseFloat(String(s==null?'':s).replace(',','.'));return isFinite(x)?x:null};
const nTxt=x=>x==null||x===''?'':String(Math.round(x*1000)/1000).replace('.',',');
function matsFrom(r){
 if(Array.isArray(r.mats))return r.mats.map(m=>Object.assign({mat:'',sat:'',dosis:'',keb:'',real:''},m));
 const any=['vnik','vnama','vest','vhk'].some(k=>String(r[k]||'').trim());
 if(!any)return[];
 const sp=k=>String(r[k]||'').split('\n');const a=sp('vnik'),b=sp('vnama'),c=sp('vest'),d=sp('vhk');
 const n=Math.max(a.length,b.length,c.length,d.length),out=[];
 for(let i=0;i<n;i++)out.push({mat:(b[i]||'').trim(),sat:'',dosis:(a[i]||'').trim(),keb:(c[i]||'').trim(),real:(d[i]||'').trim()});
 return out;
}
const getMats=u=>{try{return JSON.parse((u&&u.dataset.mats)||'[]')}catch(e){return[]}};
const withSat=(x,s)=>x===''||x==null?'':x+(s?' '+s:'');
function matsOut(ms){
 const j=k=>ms.map(m=>m[k]==null?'':String(m[k])).join('\n');
 return{mats:ms,vnik:j('dosis'),vnama:j('mat'),vest:j('keb'),vhk:j('real')};
}
function setMats(u,ms){
 u.dataset.mats=JSON.stringify(ms);
 const c=u.querySelectorAll('td.mc'),col=[[],[],[],[]];let anyR=false;
 ms.forEach(m=>{
  // nama pengganti ditaruh di kolom Material (lebar) agar kolom Realisasi tetap angka & baris tetap sejajar:
  //   "↳ Urea" = pengganti material di atasnya, "+ Dolomit" = material tambahan di luar rencana
  const alt=!m.x&&m.rmat&&!mSame(m.rmat,m.mat),hasR=String(m.real||'').trim()!==''||!!m.rmat;if(hasR)anyR=true;
  const r=hasR?(withSat(m.real,m.rsat||m.sat)||'\u2013'):'',L=(a,b,c2,d)=>{col[0].push(a);col[1].push(b);col[2].push(c2);col[3].push(d)};
  if(m.x){L('','+ '+(m.rmat||'?'),'',r);return}
  L(m.dosis,m.mat,withSat(m.keb,m.sat),alt?'':r);
  if(alt)L('','\u21b3 '+m.rmat,'',r);
 });
 const tx=a=>a.map(x=>x===''||x==null?'\u00a0':x).join('\n');
 c[0].textContent=ms.length?tx(col[0]):'';
 c[1].textContent=ms.length?tx(col[1]):'';
 c[2].textContent=ms.length?tx(col[2]):'';
 c[3].textContent=anyR?tx(col[3]):'';
 c[3].classList.toggle('can',ms.some(m=>!m.x));
}
const openOf=i=>{const tr=opRows()[i];return tr?nf(tr.querySelector('.open').value):null};
// Total Kebutuhan = Dosis x Target Open (luas) baris itu
function recalcMats(){
 ukRows().forEach((u,i)=>{
  const ms=getMats(u);if(!ms.length)return;const o=openOf(i);let ch=false;
  ms.forEach(m=>{if(m.x)return;const d=nf(m.dosis),k=d!=null&&o!=null?nTxt(d*o):'';if(k!==m.keb){m.keb=k;ch=true}});
  if(ch)setMats(u,ms);
 });
}

let mCur=null;   // {i, kind:'plan'|'real', list:[...]}
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function mOpen(i,kind){
 const u=ukRows()[i],tr=opRows()[i];if(!u||!tr)return;
 const list=getMats(u).map(m=>Object.assign(ME(),m));
 if(kind==='plan'&&!list.some(m=>!m.x))list.unshift(ME());
 mCur={i:i,kind:kind,list:list};
 const q=s=>tr.querySelector(s).value.trim(),o=openOf(i);
 $('mKind').textContent=kind==='plan'?'Rencana Material':'Realisasi Material';
 $('mTitle').textContent='Baris '+(i+1)+(q('[data-k=desc]')?' \u00b7 '+q('[data-k=desc]'):'');
 $('mSub').textContent=[q('[data-k=code]'),q('[data-k=paddock]')&&'Paddock '+q('[data-k=paddock]'),'Target Open '+(o!=null?nTxt(o):'\u2013'),u.querySelector('.uk2').value].filter(Boolean).join(' \u00b7 ');
 document.querySelector('.mbox').classList.toggle('real',kind==='real');
 // daftar nama material yang sudah dipakai di WO ini (untuk saran ketik)
 const names=new Set();ukRows().forEach(x=>getMats(x).forEach(m=>{if(m.mat)names.add(m.mat);if(m.rmat)names.add(m.rmat)}));
 $('dlMat').innerHTML=[...names].sort().map(n=>'<option value="'+esc(n)+'">').join('');
 fillCopy('m',i,kind,u=>getMats(u).filter(m=>!m.x&&(m.mat||m.dosis)),'material');
 $('mAdd').textContent=kind==='plan'?'+ Tambah Material':'+ Tambah Material di Luar Rencana';
 mDraw();$('mdlg').hidden=false;
 const f=$('mTab').querySelector('input:not([readonly])');if(f)f.focus();
}
function mDraw(){
 const {kind,list}=mCur,o=openOf(mCur.i),th=$('mTab').tHead,tb=$('mTab').tBodies[0];
 const plan=kind==='plan';
 th.innerHTML=plan?'<tr><th>Material</th><th style="width:78px">Satuan</th><th style="width:90px">Dosis / ha</th><th style="width:110px">Total Kebutuhan</th><th style="width:30px"></th></tr>'
  :'<tr><th style="width:170px">Rencana</th><th>Material Aktual</th><th style="width:84px">Satuan</th><th style="width:110px">Realisasi</th><th style="width:30px"></th></tr>';
 tb.innerHTML='';
 let shown=0;
 const satSel=(f,val)=>'<td><select data-f="'+f+'">'+SATS.map(x=>'<option'+(x===(val||'')?' selected':'')+' value="'+x+'">'+(x||'–')+'</option>').join('')+'</select></td>';
 list.forEach((m,k)=>{
  if(plan&&m.x)return;
  shown++;
  const tr=document.createElement('tr');
  if(plan){
   tr.innerHTML='<td><input data-f="mat" list="dlMat" placeholder="Nama material" value="'+esc(m.mat)+'"></td>'+satSel('sat',m.sat)+
    '<td><input data-f="dosis" class="num" inputmode="decimal" placeholder="0" value="'+esc(m.dosis)+'"></td>'+
    '<td><input class="num keb" readonly tabindex="-1"></td>'+
    '<td><button type="button" class="del" title="Hapus material">&times;</button></td>';
   const upd=()=>{const d=nf(m.dosis);tr.querySelector('.keb').value=d!=null&&o!=null?withSat(nTxt(d*o),m.sat):''};
   tr.querySelectorAll('[data-f]').forEach(e=>e.addEventListener(e.tagName==='SELECT'?'change':'input',()=>{m[e.dataset.f]=e.value;upd()}));
   tr.querySelector('.del').onclick=()=>{
    if((String(m.real||'').trim()||m.rmat)&&!confirm('Material ini sudah punya realisasi. Hapus beserta realisasinya?'))return;
    list.splice(k,1);mDraw();
   };
   upd();
  }else{
   const lab=m.x?'<i>Di luar rencana</i>':'<b>'+esc(m.mat||'(tanpa nama)')+'</b><br><span class="msub">Kebutuhan '+esc(withSat(m.keb,m.sat)||'–')+'</span>';
   tr.innerHTML='<td class="ro">'+lab+'</td>'+
    '<td><input data-f="rmat" list="dlMat" autocomplete="off" placeholder="'+esc(m.x?'Nama material':(m.mat||'Nama material'))+'" value="'+esc(m.rmat)+'"></td>'+
    satSel('rsat',m.rsat||m.sat)+
    '<td><input data-f="real" class="num" inputmode="decimal" placeholder="0" value="'+esc(m.real)+'"></td>'+
    '<td>'+(m.x?'<button type="button" class="del" title="Hapus material">&times;</button>':'')+'</td>';
   const nm=tr.querySelector('[data-f=rmat]'),mark=()=>{const v=nm.value.trim(),alt=!m.x&&v&&!mSame(v,m.mat);nm.classList.toggle('alt',!!alt);nm.title=alt?'Material diganti dari rencana ('+(m.mat||'-')+')':''};
   tr.querySelectorAll('input[data-f]').forEach(e=>e.addEventListener('input',()=>{m[e.dataset.f]=e.value;if(e===nm)mark()}));
   tr.querySelector('select').addEventListener('change',e=>{m.rsat=e.target.value});
   const del=tr.querySelector('.del');if(del)del.onclick=()=>{list.splice(k,1);mDraw()};
   mark();
  }
  tb.appendChild(tr);
 });
 $('mTab').hidden=!shown;
 $('mEmpty').hidden=!!shown;
 $('mEmpty').textContent=plan?'Belum ada material. Klik "+ Tambah Material".':'Belum ada rencana material di baris ini. Jika ada material yang dipakai, klik "+ Tambah Material di Luar Rencana".';
 const n=$('mNote');n.classList.toggle('warn2',plan&&o==null);
 n.textContent=plan?(o==null?'Target Open baris ini belum diisi, jadi Total Kebutuhan belum bisa dihitung.':'Total Kebutuhan = Dosis/ha × Target Open ('+nTxt(o)+').')
  :'Isi jumlah material yang benar-benar terpakai. Kolom "Material Aktual" yang dikosongkan dianggap sama dengan rencana. Jika material diganti, ketik/pilih material pengganti beserta satuannya. Material yang tidak ada di rencana: klik "+ Tambah Material di Luar Rencana".';
 $('mOk').disabled=false;
}
function mClose(){$('mdlg').hidden=true;mCur=null}
$('mAdd').onclick=()=>{const x=mCur.kind==='real';mCur.list.push(Object.assign(ME(),{x:x}));mDraw();const rows=$('mTab').tBodies[0].rows,l=rows[rows.length-1],f=l&&l.querySelector('input:not([readonly])');if(f)f.focus()};
$('mCopyBtn').onclick=()=>{
 if(!mCur||mCur.kind!=='plan')return;
 const u=ukRows()[+$('mCopySel').value];if(!u)return;
 const list=mCur.list;
 for(let k=list.length-1;k>=0;k--)if(!list[k].x&&!String(list[k].mat||'').trim()&&!String(list[k].dosis||'').trim())list.splice(k,1);
 const key=m=>String(m.mat||'').trim().toLowerCase()+'|'+(m.sat||'');
 const have=new Set(list.filter(m=>!m.x).map(key));let add=0,skip=0;
 getMats(u).filter(m=>!m.x&&(m.mat||m.dosis)).forEach(m=>{
  const c=Object.assign(ME(),{mat:m.mat,sat:m.sat||'',dosis:m.dosis||''});
  if(have.has(key(c))){skip++;return}
  have.add(key(c));const xi=list.findIndex(z=>z.x);list.splice(xi<0?list.length:xi,0,c);add++;
 });
 mDraw();
 $('mCopyMsg').textContent=add+' material disalin'+(skip?', '+skip+' dilewati (sudah ada)':'')+'. Cek Dosis lalu Simpan.';
};
$('mX').onclick=$('mCancel').onclick=mClose;
$('mdlg').addEventListener('mousedown',e=>{if(e.target===$('mdlg'))mClose()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mCur)mClose()});
$('mOk').onclick=()=>{
 const u=ukRows()[mCur.i];if(!u)return mClose();
 const t=s=>String(s==null?'':s).trim();let out=[];
 if(mCur.kind==='plan'){
  out=mCur.list.filter(m=>!m.x).map(m=>Object.assign(ME(),m,{mat:t(m.mat),sat:m.sat||'',dosis:t(m.dosis),keb:m.keb||'',real:t(m.real),rmat:t(m.rmat),rsat:m.rsat||'',x:false}))
   .filter(m=>m.mat||m.dosis||m.real||m.rmat).concat(mCur.list.filter(m=>m.x));
 }else{
  for(const m of mCur.list){
   const n=Object.assign(ME(),m,{rmat:t(m.rmat),rsat:m.rsat||'',real:t(m.real)});
   if(!m.x){if(mSame(n.rmat,n.mat))n.rmat='';if(n.rsat===n.sat)n.rsat='';if(!n.rmat&&!n.real)n.rsat='';out.push(n);continue}
   if(!n.rmat&&!n.real)continue;                                        // baris luar rencana yang kosong dibuang
   if(!n.rmat){alert('Isi nama material untuk material di luar rencana.');const b=[...$('mTab').querySelectorAll('input[data-f=rmat]')].find(e=>!e.value.trim());if(b){b.classList.add('bad');b.focus()}return}
   out.push(Object.assign(n,{mat:'',sat:'',dosis:'',keb:'',x:true}));
  }
 }
 // field realisasi baru hanya disimpan bila terisi: material biasa tetap berformat lama (dokumen ringkas, tanpa perubahan palsu di log)
 out=out.map(m=>{const o=Object.assign({},m);if(!o.x)delete o.x;if(!o.rmat)delete o.rmat;if(!o.rsat)delete o.rsat;return o});
 setMats(u,out);mClose();calcUK();
};
// klik kolom material: Dosis/Material/Kebutuhan = Isi Rencana, Total Realisasi = Isi Realisasi (hanya mode Realisasi)
ukBody.addEventListener('click',e=>{
 const td=e.target.closest('td.mc');if(!td||!paper.classList.contains('on'))return;
 const i=ukRows().indexOf(td.parentElement);if(i<0)return;
 if(td.classList.contains('mr')){if(paper.classList.contains('real'))mOpen(i,'real');}
 else mOpen(i,'plan');
});

/* ---------- salin isi dari baris lain (pop-up Rencana Material & Rencana Unit) ---------- */
function fillCopy(p,i,kind,getter,word){
 const sel=$(p+'CopySel'),src=[];sel.innerHTML='';$(p+'CopyMsg').textContent='';
 ukRows().forEach((u,j)=>{
  if(j===i)return;const n=getter(u).length;if(!n)return;
  const sh=u.querySelector('.uk2').value;
  src.push(new Option('Baris '+(j+1)+(sh?' · '+sh:'')+' · '+n+' '+word,j));
 });
 src.forEach(o=>sel.add(o));
 $(p+'Copy').hidden=kind!=='plan'||!src.length;
}
/* ---------- unit kerja: banyak unit + implement per baris, diisi lewat pop-up ---------- */
// data per baris: [{code,impl,jlh,est, rcode,rimpl,rjlh,rhm, x}] disimpan di rows[i].units
//   code/impl/jlh/est   = RENCANA (unit, implement/gandengan, jumlah unit/opt, estimasi HM/KM/Rit)
//   rcode/rimpl/rjlh/rhm = REALISASI yang menempel pada baris rencana yang sama (boleh unit pengganti)
//   x=true              = unit DI LUAR RENCANA (hanya punya realisasi)
// kolom lama ukode/unik/unama/uest/uhk tetap diisi (ringkasan per baris) supaya Timeline/Summary/Costing/Export tetap jalan
const UE=()=>({code:'',impl:'',jlh:'',est:'',estu:'HM',rcode:'',rimpl:'',rjlh:'',rhm:'',rhmu:'HM',rout:'',ruom:'Ha',x:false});
const UT={unik:'jlh',unama:'rjlh',uest:'est',uhk:'rhm'};
const UTYPE={code:'unit',rcode:'unit',impl:'impl',rimpl:'impl'};
let umaster=null;
// Lokasi Overhead (overhead.json): ikut dianggap paddock sah; di Laporan HK/HM-nya dibagi ke paddock
let ohP=null;const ohLoad=()=>ohP||(ohP=mod('overhead').then(async m=>m.ohItems(await m.loadOverhead())).catch(()=>[]));
function loadUnitMaster(){loadUnits().then(l=>{umaster=l},()=>{umaster=null})}
function unitsFrom(r){
 if(Array.isArray(r.units))return r.units.map(e=>Object.assign(UE(),e));
 const any=['ukode','unik','unama','uest','uhk'].some(k=>String(r[k]||'').trim());
 if(!any)return[];
 const e=Object.assign(UE(),{code:String(r.ukode||'').trim(),jlh:String(r.unik||'').trim(),rjlh:String(r.unama||'').trim(),est:String(r.uest||'').trim(),rhm:String(r.uhk||'').trim()});
 if(e.code&&(e.rjlh||e.rhm))e.rcode=e.code;
 return[e];
}
const getUnits=u=>{try{return JSON.parse((u&&u.dataset.units)||'[]')}catch(e){return[]}};
function unitsOut(us){
 const sm=k=>{let t=0,any=false;us.forEach(e=>{const x=nf(e[k]);if(x!=null){t+=x;any=true}});return any?nTxt(t):''};
 return{units:us,ukode:us.map(e=>e.code||e.rcode).filter(Boolean).join(' + '),unik:sm('jlh'),unama:sm('rjlh'),uest:sm('est'),uhk:sm('rhm')};
}
function setUnits(u,us){
 u.dataset.units=JSON.stringify(us);
 const c=u.querySelectorAll('td.uc'),col=[[],[],[],[],[]];let anyR=false;
 us.forEach(e=>{
  const pl=e.x?['(luar rencana)']:[e.code||(e.impl?'–':'')].concat(e.impl?['↳ '+e.impl]:[]);
  const hasR=!!(e.rcode||e.rimpl||e.rjlh||e.rhm||e.rout);if(hasR)anyR=true;
  const rl=hasR?[(e.rcode||'–')+(e.rjlh!==''?' × '+e.rjlh:'')].concat(e.rimpl?['↳ '+e.rimpl]:[]):[];
  const n=Math.max(pl.length,rl.length,1),pad=a=>{while(a.length<n)a.push('');return a};
  col[0].push(...pad(pl));col[1].push(...pad([e.x?'':e.jlh]));col[2].push(...pad(rl));col[3].push(...pad([e.x||e.est===''?'':e.est+' '+(e.estu||'HM')]));col[4].push(...pad([[e.rhm!==''?e.rhm+' '+(e.rhmu||'HM'):'',e.rout!==''?e.rout+' '+(e.ruom||'Ha'):''].filter(Boolean).join(' \u00b7 ')]));
 });
 const tx=a=>a.map(x=>x===''||x==null?' ':x).join('\n');
 c[0].textContent=us.length?tx(col[0]):'';
 c[1].textContent=us.length?tx(col[1]):'';
 c[2].textContent=anyR?tx(col[2]):'';
 c[3].textContent=us.length?tx(col[3]):'';
 c[4].textContent=anyR?tx(col[4]):'';
}
let uCur=null;   // {i, kind:'plan'|'real', list:[...]}
function uOpen(i,kind){
 const u=ukRows()[i],tr=opRows()[i];if(!u||!tr)return;
 const plan=kind==='plan',list=getUnits(u).map(e=>Object.assign(UE(),e));
 if(plan&&!list.some(e=>!e.x))list.unshift(UE());
 uCur={i:i,kind:kind,list:list};
 const q=s=>tr.querySelector(s).value.trim(),o=openOf(i);
 $('uKind').textContent=plan?'Rencana Unit':'Realisasi Unit';
 $('uTitle').textContent='Baris '+(i+1)+(q('[data-k=desc]')?' · '+q('[data-k=desc]'):'');
 $('uSub').textContent=[q('[data-k=code]'),q('[data-k=paddock]')&&'Paddock '+q('[data-k=paddock]'),'Target Open '+(o!=null?nTxt(o):'–'),u.querySelector('.uk2').value].filter(Boolean).join(' · ');
 document.querySelector('.ubox').classList.toggle('real',!plan);
 const opt=t=>umaster?unitsOf(umaster,t,!plan).map(it=>'<option value="'+esc(it.code)+'"'+(it.active?'':' label="nonaktif"')+'>').join(''):'';
 $('dlUnit').innerHTML=opt('unit');$('dlImpl').innerHTML=opt('impl');
 $('uAdd').textContent=plan?'+ Tambah Unit':'+ Tambah Unit di Luar Rencana';
 $('uNote').textContent=plan
  ?'Jlh Unit/Opt = jumlah unit/operator. Est = perkiraan HM/KM/Rit. Implement boleh dikosongkan. Pilih dari saran agar sesuai Master Unit.'
  :'Kolom "Aktual" yang dikosongkan dianggap sama dengan rencana (cukup isi HM/Rit). Output + UOM (Ha / m / rit): total Output ber-UOM Ha mengisi kolom Close baris ini secara otomatis (Close masih bisa diubah manual). Isi Unit/Implement aktual jika diganti; ketik "-" pada Implement jika tidak memakai implement. Unit yang tidak ada di rencana: klik "+ Tambah Unit di Luar Rencana".';
 fillCopy('u',i,kind,u=>getUnits(u).filter(e=>!e.x&&(e.code||e.impl)),'unit');
 uDraw();$('udlg').hidden=false;
 const f=$('uTab').querySelector('input');if(f)f.focus();
}
function uDraw(){
 const {kind,list}=uCur,plan=kind==='plan',th=$('uTab').tHead,tb=$('uTab').tBodies[0];
 th.innerHTML=plan
  ?'<tr><th>Kode Unit</th><th>Implement / Gandengan</th><th style="width:76px">Jlh Unit/Opt</th><th style="width:84px">Est</th><th style="width:74px">UOM</th><th style="width:30px"></th></tr>'
  :'<tr><th style="width:150px">Rencana</th><th>Unit Aktual</th><th>Implement Aktual</th><th style="width:56px">Jlh</th><th style="width:78px">HM/Rit</th><th style="width:72px">UOM</th><th style="width:84px">Output</th><th style="width:74px">UOM</th><th style="width:30px"></th></tr>';
 tb.innerHTML='';
 let shown=0;
 const sel=(f,val,o,d)=>'<td><select data-f="'+f+'">'+o.map(s=>'<option'+(s===(val||d)?' selected':'')+'>'+s+'</option>').join('')+'</select></td>';
 const fld=(f,val,ph,dl,num)=>'<td><input data-f="'+f+'"'+(dl?' list="'+dl+'" autocomplete="off"':'')+(num?' class="num" inputmode="decimal"':'')+' placeholder="'+esc(ph)+'" value="'+esc(val)+'"></td>';
 list.forEach((m,k)=>{
  if(plan&&m.x)return;
  shown++;
  const tr=document.createElement('tr');
  if(plan){
   tr.innerHTML=fld('code',m.code,'Kode unit','dlUnit')+fld('impl',m.impl,'Implement','dlImpl')+fld('jlh',m.jlh,'1','',1)+fld('est',m.est,'0','',1)+sel('estu',m.estu,['HM','KM','Rit'],'HM')+'<td><button type="button" class="del" title="Hapus unit">&times;</button></td>';
  }else{
   const lab=m.x?'<i>Di luar rencana</i>':'<b>'+esc(m.code||'–')+'</b>'+(m.impl?'<br><span class="msub">↳ '+esc(m.impl)+'</span>':'')+((m.jlh||m.est)?'<br><span class="msub">'+esc([m.jlh&&m.jlh+' unit',m.est&&'Est '+m.est].filter(Boolean).join(' · '))+'</span>':'');
   tr.innerHTML='<td class="ro">'+lab+'</td>'+fld('rcode',m.rcode,m.x?'Kode unit':(m.code||'Kode unit'),'dlUnit')+fld('rimpl',m.rimpl,m.x?'Implement':(m.impl||'Implement'),'dlImpl')+fld('rjlh',m.rjlh,m.x?'1':(m.jlh||'1'),'',1)+fld('rhm',m.rhm,'0','',1)+sel('rhmu',m.rhmu,['HM','KM','Rit'],'HM')+fld('rout',m.rout,'0','',1)+'<td><select data-f="ruom">'+['Ha','m','rit'].map(s=>'<option'+(s===(m.ruom||'Ha')?' selected':'')+'>'+s+'</option>').join('')+'</select></td><td>'+(m.x?'<button type="button" class="del" title="Hapus unit">&times;</button>':'')+'</td>';
  }
  const chk=(e,fix)=>{
   const t=UTYPE[e.dataset.f];if(!t||!umaster)return;
   const v=e.value.trim(),hit=v&&v!=='-'?getUnit(umaster,v,t):null;
   if(hit&&fix&&hit.code!==e.value){e.value=hit.code;m[e.dataset.f]=hit.code}
   const bad=!!v&&v!=='-'&&!hit;e.classList.toggle('bad',bad);e.title=bad?'Tidak ada di Master Unit (tetap bisa disimpan)':'';
  };
  tr.querySelectorAll('input[data-f]').forEach(e=>{
   e.addEventListener('input',()=>{
    m[e.dataset.f]=e.value;
    if(plan&&e.dataset.f==='code'&&e.value.trim()&&!String(m.jlh).trim()){m.jlh='1';tr.querySelector('[data-f=jlh]').value='1'}
    chk(e,false);
   });
   e.addEventListener('change',()=>chk(e,true));
   chk(e,false);
  });
  tr.querySelectorAll('select[data-f]').forEach(s=>s.addEventListener('change',()=>{m[s.dataset.f]=s.value}));
  const del=tr.querySelector('.del');
  if(del)del.onclick=()=>{
   if(plan&&(m.rcode||m.rimpl||m.rjlh||m.rhm||m.rout)&&!confirm('Unit ini sudah punya realisasi. Hapus beserta realisasinya?'))return;
   list.splice(k,1);uDraw();
  };
  tb.appendChild(tr);
 });
 $('uTab').hidden=!shown;$('uEmpty').hidden=!!shown;
 $('uEmpty').textContent=plan?'Belum ada unit. Klik "+ Tambah Unit".':'Belum ada rencana unit di baris ini. Tambahkan unit yang dipakai di lapangan.';
}
function uClose(){$('udlg').hidden=true;uCur=null}
$('uAdd').onclick=()=>{
 const x=uCur.kind==='real';uCur.list.push(Object.assign(UE(),{x:x}));uDraw();
 const rows=$('uTab').tBodies[0].rows,l=rows[rows.length-1];const f=l&&l.querySelector('input');if(f)f.focus();
};
$('uCopyBtn').onclick=()=>{
 if(!uCur||uCur.kind!=='plan')return;
 const u=ukRows()[+$('uCopySel').value];if(!u)return;
 const list=uCur.list;
 for(let k=list.length-1;k>=0;k--){const e=list[k];if(!e.x&&!String(e.code||'').trim()&&!String(e.impl||'').trim()&&!String(e.jlh||'').trim()&&!String(e.est||'').trim())list.splice(k,1)}
 const key=e=>(String(e.code||'').trim()+'|'+String(e.impl||'').trim()).toLowerCase();
 const have=new Set(list.filter(e=>!e.x).map(key));let add=0,skip=0;
 getUnits(u).filter(e=>!e.x&&(e.code||e.impl)).forEach(e=>{
  const c=Object.assign(UE(),{code:e.code,impl:e.impl,jlh:e.jlh,est:e.est,estu:e.estu||'HM'});
  if(have.has(key(c))){skip++;return}
  have.add(key(c));list.splice(list.findIndex(x=>x.x)<0?list.length:list.findIndex(x=>x.x),0,c);add++;
 });
 uDraw();
 $('uCopyMsg').textContent=add+' unit disalin'+(skip?', '+skip+' dilewati (sudah ada)':'')+'. Cek Jlh/Est lalu Simpan.';
};
$('uX').onclick=$('uCancel').onclick=uClose;
$('udlg').addEventListener('mousedown',e=>{if(e.target===$('udlg'))uClose()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&uCur)uClose()});
$('uOk').onclick=()=>{
 const u=ukRows()[uCur.i];if(!u)return uClose();
 const t=s=>String(s==null?'':s).trim();
 let out=[];
 if(uCur.kind==='plan'){
  const pl=uCur.list.filter(e=>!e.x).map(e=>Object.assign({},e,{code:t(e.code),impl:t(e.impl),jlh:t(e.jlh),est:t(e.est),estu:e.estu||'HM'})).filter(e=>e.code||e.impl||e.jlh||e.est);
  out=pl.concat(uCur.list.filter(e=>e.x));
 }else{
  uCur.list.forEach(e=>{
   const n=Object.assign({},e,{rcode:t(e.rcode),rimpl:t(e.rimpl),rjlh:t(e.rjlh),rhm:t(e.rhm),rout:t(e.rout),ruom:e.ruom||'Ha',rhmu:e.rhmu||'HM'});
   const has=n.rcode||n.rimpl||n.rjlh||n.rhm||n.rout;
   if(e.x){if(has){if(n.rcode&&!n.rjlh)n.rjlh='1';out.push(n)}return}
   if(has){n.rcode=n.rcode||n.code;n.rimpl=n.rimpl==='-'?'':(n.rimpl||n.impl);n.rjlh=n.rjlh||n.jlh||'1'}
   else{n.rcode=n.rimpl=n.rjlh=n.rhm=n.rout='';delete n.tsk}
   out.push(n);
  });
 }
 setUnits(u,out);const ri=uCur.i,rk=uCur.kind;uClose();calcUK();
 if(rk==='real')autoClose(ri);
};
// Close (Operation) otomatis = jumlah Output unit ber-UOM Ha pada baris yang sama. Tetap bisa diketik/diubah manual.
function autoClose(i){
 const tr=opRows()[i],u=ukRows()[i];if(!tr||!u)return;
 let s=0,any=false;
 getUnits(u).forEach(e=>{if((e.ruom||'Ha')==='Ha'){const x=nf(e.rout);if(x!=null){s+=x;any=true}}});
 if(!any)return;
 const ci=tr.querySelector('.close');if(!ci||ci.disabled)return;
 const val=nTxt(s);
 if(ci.value!==val){ci.value=val;calc();toast('Close baris '+(i+1)+' terisi otomatis: '+val+' Ha (dari output unit)')}
}
// klik kolom Unit: Kode/Jlh Unit/Est = Isi Rencana; Realisasi Unit/HM = Isi Realisasi (hanya mode Realisasi)
ukBody.addEventListener('click',e=>{
 const td=e.target.closest('td.uc');if(!td||!paper.classList.contains('on'))return;
 const i=ukRows().indexOf(td.parentElement);if(i<0)return;
 if(td.classList.contains('ucr')||td.classList.contains('ucv')){if(paper.classList.contains('real'))uOpen(i,'real')}
 else uOpen(i,'plan');
});
// peringatan (tidak memblokir) jika ada unit / implement yang tidak ada di Master Unit
function unitWarn(){
 if(!umaster)return '';
 const bad=[];
 ukRows().forEach((u,i)=>{if(getUnits(u).some(e=>[[e.code,'unit'],[e.rcode,'unit'],[e.impl,'impl'],[e.rimpl,'impl']].some(p=>p[0]&&!getUnit(umaster,p[0],p[1]))))bad.push(i+1)});
 return bad.length?'Unit / Implement tidak ada di Master Unit pada baris: '+bad.join(', ')+'.':'';
}
function warnAll(){
 const a=[opWarn().replace(/\nTetap simpan\?$/,''),unitWarn()].filter(Boolean);
 return a.length?a.join('\n')+'\nTetap simpan?':'';
}

/* ---------- master paddock: autocomplete + luas otomatis ---------- */
const nk=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const numStr=n=>n==null?'':String(Math.round(n*10000)/10000).replace('.',',');
function nameMatch(q){const k=nk(q);if(!k)return[];const ex=master.filter(it=>nk(it.paddock)===k);return ex.length?ex:master.filter(it=>nk(it.paddock).includes(k))}
/* Master = semua PID (lahan) + data tanam. Department menentukan urutan saran & luas otomatis:
 * Upkeep -> luas tertanam (terkunci), LD/Planting -> sisa belum tanam, Road & Drainage -> Dirt Road Area / net.
 * Pilihan yang tidak lazim tetap boleh, hanya diberi tanda kuning. */
const basis=()=>basisOf(deptVal());
function cand(q){
 let r=searchPaddocks(master,q);if(!r.length)r=nameMatch(q);
 const b=basis(),t=nk(q),sc=it=>{const p=nk(it.paddock);return p===t?0:p.startsWith(t)?1:2};
 return r.map((it,i)=>({it,i,s:sc(it),k:it.ts?basisRank(it,b):0})).sort((a,c)=>a.s-c.s||a.k-c.k||a.i-c.i).map(x=>x.it);
}
function padLabel(it){
 if(it.oh)return [it.paddock,'Lokasi overhead'+(it.ket?' \u00b7 '+it.ket:'')];
 if(!it.ts)return [it.paddock,[it.varietas,it.luas!=null?fmtLuas(it.luas)+' Ha':''].filter(Boolean).join(' \u00b7 ')];
 const b=basis(),v=luasFor(it,b),f=n=>fmtLuas(n)+' Ha';
 const x=b==='tanam'?(it.tanam>0?f(it.tanam)+' tertanam':'belum ada tanaman'):b==='sisa'?(it.ts!=='full'&&it.sisa>0.005?'sisa '+f(it.sisa):'tanam ulang \u00b7 net '+f(v)):b==='road'?(it.road>0?'jalan '+f(it.road):'net '+f(v)):(v!=null?f(v):'');
 return [it.paddock,[TS[it.ts],x,it.varList.slice(0,2).join('/')].filter(Boolean).join(' \u00b7 ')];
}
// kunci Luas Area hanya bila nilainya = luas tertanam (Upkeep / tanpa department); selain itu bisa diubah
function padLock(tr,it,setVal){
 const inp=tr.querySelector('[data-k=paddock]'),lu=tr.querySelector('.luas'),b=basis();
 inp.classList.toggle('oh',!!it.oh);
 if(it.oh){if(setVal)lu.value='';delete lu.dataset.auto;lu.readOnly=true;inp.title='Lokasi overhead'+(it.ket?': '+it.ket:'')+'. HK & HM-nya dibagi ke paddock di Laporan.';return}
 if(!it.ts){if(setVal)lu.value=numStr(it.luas);lu.readOnly=true;return}
 const v=numStr(luasFor(it,b));
 if(setVal)lu.value=v;
 if(lu.value===v)lu.dataset.auto=v;else delete lu.dataset.auto;
 lu.readOnly=(b==='tanam'||b==='auto')&&it.tanam>0&&it.ts!=='chk'&&lu.value===v;
 const w=basisWarn(it,b);inp.classList.toggle('warn',!!w);inp.title=w;
}
function resolvePad(tr){
 const inp=tr.querySelector('[data-k=paddock]'),lu=tr.querySelector('.luas'),val=inp.value.trim();
 inp.classList.remove('bad','warn','oh');inp.title='';
 if(!master)return;
 if(!val){lu.value='';delete lu.dataset.auto;lu.readOnly=true;return}
 let it=getPaddock(master,val);
 if(!it){const m=nameMatch(val);if(m.length===1)it=m[0]}   // koreksi otomatis jika hanya 1 paddock yang cocok
 if(it){inp.value=it.paddock;padLock(tr,it,true)}
 else{inp.classList.add('bad');inp.title='Paddock tidak ditemukan di Master Paddock / Lokasi Overhead';lu.value='';delete lu.dataset.auto;lu.readOnly=false}
}
// Department berubah: Luas Area yang masih otomatis ikut dihitung ulang; yang sudah diubah manual dibiarkan
function padDept(){
 if(!master)return;
 opRows().forEach(tr=>{const p=tr.querySelector('[data-k=paddock]').value.trim(),lu=tr.querySelector('.luas');if(!p)return;const it=getPaddock(master,p);if(!it)return;
  padLock(tr,it,lu.value===''||lu.value===lu.dataset.auto)});
 calc();
}
/* ---------- master Op Code / Desc: saling mengisi ---------- */
function setOp(tr,it){
 const ci=tr.querySelector('[data-k=code]'),di=tr.querySelector('[data-k=desc]');
 ci.value=it.code;di.value=it.desc;di.title=it.desc;
 ci.classList.remove('bad');di.classList.remove('bad');ci.title='';
}
function resolveOp(tr,from){
 const ci=tr.querySelector('[data-k=code]'),di=tr.querySelector('[data-k=desc]');
 ci.classList.remove('bad');di.classList.remove('bad');ci.title='';di.title=di.value;
 if(!ops)return;
 const cv=ci.value.trim(),dv=di.value.trim();
 let it=null;
 if(from==='code'){
  if(!cv)return;
  it=getOpByCode(ops,cv);
  if(!it){const m=opsList().filter(o=>o.code.includes(cv));if(m.length===1)it=m[0]}   // koreksi otomatis jika hanya 1 yang cocok
  if(it){setOp(tr,it);deptCheck(tr);return}
  ci.classList.add('bad');ci.title='Op Code tidak ada di master';
 }else{
  if(!dv)return;
  const L=opsList();
  it=getOpByDesc(L,dv)||getOpByDesc(ops,dv);
  if(!it){const m=searchOps(L,dv);if(m.length===1)it=m[0]}
  if(it){setOp(tr,it);deptCheck(tr);return}
  di.classList.add('bad');di.title='Desc tidak ada di master';
 }
}
/* ---------- Op Code per Department ---------- */
const deptVal=()=>normDept(S()[2].value);
const deptOn=()=>OP_DEPTS.includes(deptVal());
const opsList=()=>ops?opsForDept(ops,deptVal()):[];      // aktif + sesuai Department di header
// tandai Op Code milik department lain / sudah nonaktif (tidak memblokir)
function deptMsg(tr){
 if(!ops)return '';
 const it=getOpByCode(ops,tr.querySelector('[data-k=code]').value.trim());
 if(!it)return '';
 if(deptOn()&&it.dept&&it.dept!==deptVal())return 'Op Code ini milik '+it.dept;
 if(!it.active)return 'Op Code ini sudah nonaktif di master';
 return '';
}
function deptCheck(tr){
 const ci=tr.querySelector('[data-k=code]'),m=deptMsg(tr);
 if(ci.classList.contains('bad')&&!ci.dataset.dw)return;
 ci.classList.toggle('bad',!!m);ci.title=m;if(m)ci.dataset.dw='1';else delete ci.dataset.dw;
}
S()[2].addEventListener('change',()=>{opRows().forEach(deptCheck);padDept()});
// tanda tangan "Diperiksa oleh": Manager (nama department tanpa awalan "Agri - ")
function sigSync(){const d=S()[2].value.trim().replace(/^Agri\s*-\s*/i,'');$('sgChk').textContent=d?'Manager ('+d+')':'Manager'}
['input','change','blur'].forEach(e=>S()[2].addEventListener(e,sigSync));
// peringatan (tidak memblokir) jika ada Op Code / Desc yang tidak ada di master, mis. WO lama
function opWarn(){
 if(!ops)return '';
 const bad=[],oth=[];
 opRows().forEach((tr,i)=>{
  const c=tr.querySelector('[data-k=code]').value.trim(),d=tr.querySelector('[data-k=desc]').value.trim();
  if((c&&!getOpByCode(ops,c))||(d&&!getOpByDesc(ops,d)))bad.push(i+1);
  else if(c&&deptMsg(tr))oth.push(i+1);
 });
 const m=[];
 if(bad.length)m.push('Op Code / Desc tidak ada di master pada baris: '+bad.join(', ')+'.');
 if(oth.length)m.push('Op Code bukan milik '+(deptOn()?deptVal():'department ini')+' atau sudah nonaktif pada baris: '+oth.join(', ')+'.');
 return m.length?m.join('\n')+'\nTetap simpan?':'';
}

/* ---------- dropdown saran (dipakai Paddock, Op Code, dan Desc) ---------- */
const ac=document.createElement('div');ac.id='ac';ac.hidden=true;document.body.appendChild(ac);
let acIn=null,acKind=null,acItems=[],acIdx=0;
const AC={
 paddock:{ready:()=>!!master,find:cand,onFocus:true,w:260,none:'Tidak ada paddock yang cocok',
  label:padLabel,cls:it=>it.ts?'ts-'+it.ts+(basisLow(it,basis())?' lo':''):'',
  pick:(tr,it)=>{tr.querySelector('[data-k=paddock]').value=it.paddock;resolvePad(tr)}},
 code:{ready:()=>!!ops,find:q=>searchOps(opsList(),q),w:440,none:()=>'Tidak ada Op Code yang cocok'+(deptOn()?' di '+deptVal():''),label:it=>[it.code,deptOn()?it.desc:it.desc+(it.dept?' \u00b7 '+it.dept.replace(/^Agri - /,''):'')],pick:(tr,it)=>{setOp(tr,it);deptCheck(tr)}},
 desc:{ready:()=>!!ops,find:q=>searchOps(opsList(),q),w:440,none:()=>'Tidak ada Desc yang cocok'+(deptOn()?' di '+deptVal():''),label:it=>[it.desc,it.code],pick:(tr,it)=>{setOp(tr,it);deptCheck(tr)}}
};
const acHide=()=>{ac.hidden=true;acIn=null;acKind=null};
const acPaint=()=>[...ac.querySelectorAll('.it')].forEach((el,i)=>el.classList.toggle('on',i===acIdx));
function acShow(inp){
 const kind=inp.dataset.k,cfg=AC[kind],q=inp.value.trim();
 if(!cfg||!cfg.ready()||!q){acHide();return}
 const all=cfg.find(q);acItems=all.slice(0,8);acIdx=0;acIn=inp;acKind=kind;
 ac.textContent='';
 if(!acItems.length){const n=document.createElement('div');n.className='more';n.textContent=typeof cfg.none==='function'?cfg.none():cfg.none;ac.appendChild(n)}
 acItems.forEach((it,i)=>{
  const d=document.createElement('div');d.className='it';d.dataset.i=i;
  if(cfg.cls){const c=cfg.cls(it);if(c)d.className+=' '+c}
  const lb=cfg.label(it),b=document.createElement('b');b.textContent=lb[0];
  const sp=document.createElement('span');sp.textContent=lb[1];
  d.append(b,sp);ac.appendChild(d);
 });
 if(all.length>8){const n=document.createElement('div');n.className='more';n.textContent='+'+(all.length-8)+' lainnya, ketik lebih spesifik';ac.appendChild(n)}
 const r=inp.getBoundingClientRect();
 ac.hidden=false;
 ac.style.minWidth=Math.min(Math.max(r.width,cfg.w),innerWidth-8)+'px';
 ac.style.left=Math.max(4,Math.min(r.left,innerWidth-ac.offsetWidth-4))+'px';
 ac.style.top=(r.bottom+2)+'px';
 acPaint();
}
function acPick(it){
 if(!acIn||!it)return;
 const tr=acIn.closest('tr'),cfg=AC[acKind];
 cfg.pick(tr,it);acHide();calc();
}
ac.addEventListener('mousedown',e=>{e.preventDefault();const el=e.target.closest('.it');if(el)acPick(acItems[+el.dataset.i])});
addEventListener('scroll',acHide,true);addEventListener('resize',acHide);

opEl.addEventListener('input',e=>{
 const k=e.target.dataset.k;
 if(AC[k]){
  const tr=e.target.closest('tr');
  // kolom pasangannya dikosongkan; akan terisi lagi otomatis saat pilihan sudah benar
  if(k==='paddock'&&master)tr.querySelector('.luas').value='';
  if(k==='code'&&ops)tr.querySelector('[data-k=desc]').value='';
  if(k==='desc'&&ops){tr.querySelector('[data-k=code]').value='';e.target.title=e.target.value}
  acShow(e.target);
 }
 calc();
});
opEl.addEventListener('focusin',e=>{
 const k=e.target.dataset.k;
 if(!AC[k])return;
 e.target._fv=e.target.value;
 if(AC[k].onFocus)acShow(e.target);
});
opEl.addEventListener('focusout',e=>{
 const k=e.target.dataset.k;
 if(!AC[k])return;
 const tr=e.target.closest('tr');
 acHide();
 if(k==='paddock')resolvePad(tr);
 else if(e.target.value!==e.target._fv)resolveOp(tr,k);   // hanya jika diubah, agar data lama tidak tersentuh
 calc();
});
opEl.addEventListener('keydown',e=>{
 if(!AC[e.target.dataset.k]||ac.hidden)return;
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  e.preventDefault();
  if(acItems.length){acIdx=(acIdx+(e.key==='ArrowDown'?1:-1)+acItems.length)%acItems.length;acPaint()}
 }else if(e.key==='Enter'){if(acItems[acIdx]){e.preventDefault();acPick(acItems[acIdx])}}
 else if(e.key==='Escape')acHide();
});
// Keterangan boleh diedit asalkan formatnya: Shift 1/2/3 - tanggal bulan [tahun]
const MKEY={agt:7,ags:7};
MONTH.forEach((m,i)=>{MKEY[m.toLowerCase()]=i});MON.forEach((m,i)=>{MKEY[m.toLowerCase()]=i});
function parseKet(t){
 t=t.trim();
 if(!t)return{shift:'',date:''};
 const m=/^shift\s*([123])\s*-\s*(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?$/i.exec(t);
 if(!m)return null;
 const mo=MKEY[m[3].toLowerCase()];if(mo==null)return null;
 const d=+m[2],y=m[4]?+m[4]:(dParts(startEl.value)||{y:new Date().getFullYear()}).y,dt=new Date(y,mo,d);
 if(dt.getFullYear()!==y||dt.getMonth()!==mo||dt.getDate()!==d)return null;
 const p=n=>String(n).padStart(2,'0');
 return{shift:m[1],date:y+'-'+p(mo+1)+'-'+p(d)};
}
opBody.addEventListener('change',e=>{
 const t=e.target;
 if(t.classList.contains('ket')){
  const tr=t.closest('tr'),r=parseKet(t.value);
  if(!r)alert('Format Keterangan tidak sesuai.\nContoh: Shift 1 - 17 November 2026\n(Shift 1/2/3, tanggal, nama bulan, tahun)');
  else{tr.querySelector('.sh').value=r.shift;tr.dataset.date=r.date&&r.date!==startEl.value?r.date:''}
  sync();
 }else if(t.classList.contains('sh'))sync();
});

function warnUpdate(){
 const m=[];
 if(padFail)m.push('Master paddock tidak bisa dimuat. Luas Area diisi manual dan paddock tidak divalidasi.');
 if(opsFail)m.push('Master Op Code (operation.csv) tidak bisa dimuat. Op Code dan Desc diisi manual.');
 $('mwarn').textContent=m.join(' ');$('mwarn').hidden=!m.length;
}
// mode edit: luas paddock dari master (kosong = diisi; ada = dikunci bila paddock dikenal, WO lama: nilai tidak diubah)
function padRefresh(){
 if(!master||!me||cur.mode==='view')return;
 opRows().forEach(tr=>{
  const p=tr.querySelector('[data-k=paddock]').value.trim();if(!p)return;
  if(!tr.querySelector('.luas').value)resolvePad(tr);
  else{const it=getPaddock(master,p);if(it)padLock(tr,it,false);else tr.querySelector('.luas').readOnly=false}
 });
}
function loadMaster(){
 Promise.all([loadPaddocks(),ohLoad()]).then(([l,oh])=>{
  l=l.concat(oh);master=l;luasRO=true;padFail=false;
  opEl.querySelectorAll('.luas').forEach(e=>{e.readOnly=true});
  warnUpdate();
  padRefresh();
  ohMark();calc();
 },()=>{
  master=null;luasRO=false;padFail=true;
  opEl.querySelectorAll('.luas').forEach(e=>{e.readOnly=false});
  warnUpdate();
 });
}
function loadOpsMaster(){
 loadOps().then(l=>{ops=l;opsFail=false;warnUpdate();opRows().forEach(deptCheck)},()=>{ops=null;opsFail=true;warnUpdate()});
}

/* ---------- tambah / hapus baris ---------- */
$('bAdd').onclick=()=>{
 if(opRows().length>=MAXR){alert('Maksimal '+MAXR+' baris.');return}
 const o=mkRow();renum();sync();calc();lock();
 o.scrollIntoView({block:'nearest'});o.querySelector('[data-k=code]').focus();
};
$('bDel').onclick=()=>{
 const n=opRows().length;
 if(n<=1){alert('Minimal 1 baris.');return}
 const i=sel>=0&&sel<n?sel:n-1,tr=opRows()[i],ur=ukRows()[i];
 const has=[tr,ur].some(t=>[...t.querySelectorAll('[data-k]')].some(e=>e.value))||tr.dataset.note||tr.querySelector('.sh').value||getUnits(ur).length||getMats(ur).length;
 if(has&&!confirm('Hapus baris '+(i+1)+' beserta isinya (Operation dan Unit Kerja)?'))return;
 tr.remove();ur.remove();sel=-1;renum();calc();
};
paper.addEventListener('click',e=>{
 const td=e.target.closest('td.n');
 if(!td||!paper.classList.contains('on'))return;
 const tr=td.parentNode;
 let i=opRows().indexOf(tr);if(i<0)i=ukRows().indexOf(tr);
 if(i<0)return;
 sel=sel===i?-1:i;markSel();
});


/* ---------- catatan per baris Operation (tombol di luar kotak WO, ikut baris; dicetak di lembar terakhir) ---------- */
const NT_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 10.5h7M8.5 14h4"/></svg>';
let ntI=-1;
const ntEd=()=>paper.classList.contains('on');
function ntSync(){
 const rows=opRows(),ed=ntEd(),base=ntCol.parentNode.getBoundingClientRect().top;
 while(ntCol.children.length>rows.length)ntCol.lastChild.remove();
 while(ntCol.children.length<rows.length){const b=document.createElement('button');b.type='button';b.className='nt';b.innerHTML=NT_ICON;ntCol.appendChild(b)}
 rows.forEach((tr,i)=>{
  const b=ntCol.children[i],n=tr.dataset.note||'',r=tr.getBoundingClientRect();
  b.hidden=!n&&!ed;b.classList.toggle('has',!!n);
  b.style.top=(r.top-base+(r.height-16)/2)+'px';
  b.title=n?'Catatan: '+n.slice(0,160)+(n.length>160?'\u2026':''):'Tambah catatan';
  b.setAttribute('aria-label',(n?'Lihat':'Tambah')+' catatan baris '+(i+1));
 });
 FORMS.forEach(f=>{f.side();f.lock()});
}
ntCol.addEventListener('click',e=>{const b=e.target.closest('button.nt');if(b)ntOpen([...ntCol.children].indexOf(b))});
ntCol.addEventListener('mouseover',e=>{const b=e.target.closest('button.nt');if(b){const tr=opRows()[[...ntCol.children].indexOf(b)];if(tr)tr.classList.add('hl')}});
ntCol.addEventListener('mouseout',e=>{const b=e.target.closest('button.nt');if(b&&ntI<0)opRows().forEach(tr=>tr.classList.remove('hl'))});
function ntOpen(i){
 const tr=opRows()[i];if(!tr)return;
 ntI=i;opRows().forEach(r=>r.classList.toggle('hl',r===tr));
 const ed=ntEd(),d=tr.querySelector('[data-k=desc]').value.trim(),pd=tr.querySelector('[data-k=paddock]').value.trim();
 $('nTitle').textContent='Baris '+(i+1)+(d?' \u00b7 '+d:'');
 $('nSub').textContent=[tr.querySelector('.ket').value.trim(),pd&&'Paddock '+pd].filter(Boolean).join(' \u00b7 ');
 const t=$('nTxt');t.value=tr.dataset.note||'';t.readOnly=!ed;
 $('nOk').hidden=!ed;$('nDel').hidden=!ed||!tr.dataset.note;$('nCancel').textContent=ed?'Batal':'Tutup';
 ntCnt();$('ndlg').hidden=false;t.focus();
}
function ntClose(){$('ndlg').hidden=true;ntI=-1;opRows().forEach(r=>r.classList.remove('hl'))}
function ntCnt(){const t=$('nTxt');$('nCnt').textContent=t.readOnly?'':t.value.length+' / '+t.maxLength+' karakter. Dicetak di lembar baru paling bawah PDF.'}
$('nTxt').addEventListener('input',ntCnt);
$('nOk').onclick=()=>{const tr=opRows()[ntI];if(tr)tr.dataset.note=$('nTxt').value.trim();ntClose();ntSync()};
$('nDel').onclick=()=>{const tr=opRows()[ntI];if(tr)delete tr.dataset.note;ntClose();ntSync()};
$('nCancel').onclick=$('nX').onclick=ntClose;
$('ndlg').addEventListener('mousedown',e=>{if(e.target===$('ndlg'))ntClose()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('ndlg').hidden)ntClose()});
// cetak: semua catatan dikumpulkan di lembar baru paling bawah
function ntPrint(){
 const box=$('ntprint'),list=curTab!=='wo'?[]:opRows().map((tr,i)=>({tr,i})).filter(x=>x.tr.dataset.note);
 box.textContent='';box.hidden=!list.length;if(!list.length)return;
 const mk=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
 box.append(mk('h2','',"Catatan Work Order"),mk('p','nts',tlTitle()));
 const tb=mk('table','nttab'),hr=mk('tr');['No','Shift / Tanggal','Pekerjaan / Paddock','Catatan'].forEach(h=>hr.appendChild(mk('th','',h)));
 tb.appendChild(mk('thead')).appendChild(hr);const bd=mk('tbody');
 list.forEach(({tr,i})=>{const r=mk('tr'),d=tr.querySelector('[data-k=desc]').value.trim(),pd=tr.querySelector('[data-k=paddock]').value.trim();
  r.append(mk('td','c',i+1),mk('td','',tr.querySelector('.ket').value.trim()),mk('td','',[d,pd].filter(Boolean).join(' \u00b7 ')),mk('td','nn',tr.dataset.note));bd.appendChild(r)});
 tb.appendChild(bd);box.appendChild(tb);
}
addEventListener('beforeprint',ntPrint);
// cetak: elemen di luar tampilan aktif (mis. sisipan ekstensi browser bergaya inline !important, yang tak bisa dikalahkan wo.css)
// disembunyikan sementara supaya tidak menambah halaman kosong di akhir PDF; dikembalikan setelah cetak
let prHid=[];const PRV=['list','rep','sbx','formv'];
addEventListener('beforeprint',()=>{if(prHid.length)return;
 [...document.documentElement.childNodes,...document.body.childNodes].forEach(n=>{
  if(n.nodeType===3){if(n.data.trim()){const w=document.createElement('span');w.style.display='none';n.replaceWith(w);w.append(n);prHid.push([w,null])}return}   // teks lepas
  if(n.nodeType!==1||/^(HEAD|BODY|SCRIPT|STYLE|LINK)$/.test(n.tagName)||PRV.includes(n.id))return;
  prHid.push([n,n.style.getPropertyValue('display'),n.style.getPropertyPriority('display')]);n.style.setProperty('display','none','important')})});
addEventListener('afterprint',()=>{prHid.forEach(([e,v,p])=>v===null?e.replaceWith(...e.childNodes):v?e.style.setProperty('display',v,p):e.style.removeProperty('display'));prHid=[]});
new ResizeObserver(()=>ntSync()).observe(paper);
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(ntSync);


/* ---------- BPPB (material) & BPPS (solar): pop-up, dibuat dari baris Operation + Unit + Material di WO ---------- */
const FORMS=[];
const bpDate=(s,sh)=>{const p=dParts(s);return p?p.d+' '+MON[p.m]+' '+p.y+(sh?' (Shift '+sh+')':''):(sh?'(Shift '+sh+')':'')};
const bpFmtD=s=>{const p=dParts(s);return p?p.d+' '+MON[p.m]+' '+p.y:s};
const bpNumFmt=v=>String(Math.round(v*100)/100).replace('.',',');
const opInfo=(tr,i)=>{
 const u=ukRows()[i];if(!u)return null;
 return{u:u,when:bpDate(tr.dataset.date||startEl.value,tr.querySelector('.sh').value),lok:tr.querySelector('[data-k=paddock]').value.trim(),
  codes:[...new Set(getUnits(u).filter(e=>!e.x).map(e=>String(e.code||'').trim()).filter(Boolean))]};
};
function mkForm(c){
 const el=$(c.el),F={key:c.key};
 const has=()=>el.dataset.has==='1',isSet=()=>el.dataset.set==='1';
 // satu fungsi untuk dua tampilan: stat=false -> kolom isian (pop-up), stat=true -> teks biasa (lembar cetak)
 function sheet(d,stat){
  const f=(k,v,cl,ta)=>stat?'<div class="tx '+(cl||'')+'">'+esc(v)+'</div>':(ta?'<textarea rows="1" class="'+(cl||'')+'" data-b="'+k+'">'+esc(v)+'</textarea>':'<input class="'+(cl||'')+'" data-b="'+k+'" value="'+esc(v)+'">');
  const h=(k,v,cl,dt)=>stat?'<div class="tx '+(cl||'')+'">'+esc(dt&&v?bpFmtD(v):v)+'</div>':'<input'+(dt?' type="date"':'')+' class="'+(cl||'')+'" data-h="'+k+'" value="'+esc(v)+'">';
  const rows=d.rows&&d.rows.length?d.rows:[{}];
  const rw=(r,i)=>'<tr'+(r._g==null?'':' data-g="'+r._g+'"')+'><td class="bn">'+(i+1)+'</td><td>'+f('kode',r.kode)+'</td><td class="bl">'+f('nama',r.nama,'',1)+'</td><td>'+f('sat',r.sat,'c')+'</td><td>'+f('minta',r.minta,'c',1)+'</td><td>'+f('keluar',r.keluar,'c')+'</td><td>'+f('untuk',r.untuk,'c',1)+'</td><td>'+f('lokasi',r.lokasi,'c')+'</td><td>'+f('cat',r.cat,'',1)+'</td>'+(stat?'':'<td class="bx"><button type="button" class="bdel" title="Hapus baris" aria-label="Hapus baris">&times;</button></td>')+'</tr>';
  return '<table class="bph"><colgroup><col style="width:23%"><col style="width:41%"><col style="width:13%"><col style="width:23%"></colgroup>'+
  '<tr><td class="bco">Merauke Sugar Group</td><td class="bttl" rowspan="3">'+c.title+'</td><td class="bk">Nomor</td><td>'+h('nomor',d.nomor)+'</td></tr>'+
  '<tr><td class="bco" rowspan="2">'+h('pt',d.pt,'ptc')+'</td><td class="bk">Tanggal</td><td>'+h('tanggal',d.tanggal,'','d')+'</td></tr>'+
  '<tr><td class="bk">No WO</td><td>'+h('nowo',d.nowo)+'</td></tr></table>'+
  '<table class="bpt"><thead><tr><th rowspan="2" style="width:4%">No</th><th rowspan="2" style="width:10%">Kode Material</th><th rowspan="2" style="width:23%">'+c.head+'</th><th rowspan="2" style="width:6%">Satuan</th><th colspan="2">Jumlah</th><th rowspan="2" style="width:12%">Untuk Keperluan</th><th rowspan="2" style="width:9%">Lokasi</th><th rowspan="2" style="width:19%">Catatan</th>'+(stat?'':'<th rowspan="2" class="bx"></th>')+'</tr><tr><th style="width:7%">Diminta</th><th style="width:10%">Dikeluarkan</th></tr></thead><tbody>'+rows.map(rw).join('')+'</tbody></table>'+
  (stat?'':'<div class="bpadd"><button type="button" data-act="add">+ Tambah Baris</button></div>')+
  '<div class="bpk"><span>Barang untuk/Dikirim kepada</span>'+h('kirim',d.kirim)+'</div>'+
  '<table class="bps"><tr><th>Diminta oleh,</th><th>Disetujui oleh,</th><th>Diperiksa Oleh</th><th>Diketahui oleh,</th><th>Diterima oleh,</th></tr><tr><td></td><td></td><td></td><td></td><td></td></tr></table>';
 }
 const num=()=>el.querySelectorAll('.bpt tbody tr').forEach((tr,i)=>{tr.querySelector('.bn').textContent=i+1});
 F.fit=()=>el.querySelectorAll('textarea').forEach(a=>{a.style.height='auto';a.style.height=a.scrollHeight+'px'});
 F.out=()=>{
  if(!has())return null;
  const h=k=>{const e=el.querySelector('[data-h='+k+']');return e?e.value:''};
  const rows=[...el.querySelectorAll('.bpt tbody tr')].map(tr=>{const o={};tr.querySelectorAll('[data-b]').forEach(e=>{o[e.dataset.b]=e.value});const g=tr.dataset.g;if(g!=null)o._g=g;return o});
  return{pt:h('pt'),nomor:h('nomor'),tanggal:h('tanggal'),nowo:h('nowo'),kirim:h('kirim'),rows:rows,set:isSet()};
 };
 F.refresh=()=>{
  if(!ntEd())return;
  const cur=F.out();if(!cur)return;
  const old=cur.rows||[];
  const gen=c.gen().map(g=>Object.assign({_g:1},g));
  const manualRows=old.filter(r=>r._g==='0');             // baris yang ditambah manual: selalu dipertahankan
  const autoOld=old.filter(r=>r._g!=='0');                // baris otomatis (termasuk data lama tanpa tanda)
  const idx=new Map();
  autoOld.forEach(r=>{const k=c.sig(r);if(!idx.has(k))idx.set(k,[]);idx.get(k).push(r)});
  const used=new Set();let fresh=0;
  const mergedAuto=gen.map(g=>{
   const lst=idx.get(c.sig(g));
   if(lst)for(const o of lst){if(!used.has(o)){used.add(o);const row=Object.assign({},g);c.keep.forEach(f=>{if(o[f]!=null&&o[f]!=='')row[f]=o[f]});return row}}
   fresh++;return g;
  });
  const lost=autoOld.filter(o=>!used.has(o)&&c.keep.some(f=>o[f]!=null&&o[f]!==''));   // baris lama berisi manual yg sumbernya hilang
  if(lost.length&&!confirm(lost.length+' baris lama yang berisi isian manual sudah tidak cocok dengan baris WO dan akan dihapus. Lanjutkan refresh?'))return;
  const rows=mergedAuto.concat(manualRows);
  const one=r=>sheet({rows:[r]},false).match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
  el.querySelector('.bpt tbody').innerHTML=rows.length?rows.map(one).join(''):one({_g:0});
  num();F.lock();F.fit();
  toast(c.label+' diperbarui: '+mergedAuto.length+' baris'+(fresh?' ('+fresh+' baru)':'')+(manualRows.length?' + '+manualRows.length+' manual':''));
 };
 F.lock=()=>{
  const ed=ntEd();
  el.querySelectorAll('input,textarea').forEach(e=>{e.readOnly=!ed});
  el.querySelectorAll('.bdel,.bpadd,[data-act=set],[data-act=unset],[data-act=refresh]').forEach(e=>{e.hidden=!ed});
 };
 F.side=()=>{
  const b=$(c.side),ed=ntEd(),lbl=!has()?'Buat '+c.label:c.label+' · '+(isSet()?'Set':'Un-set');
  b.hidden=!(has()||ed);b.classList.toggle('set',has()&&isSet());b.lastElementChild.textContent=lbl;
  const tb=$(c.btn);tb.hidden=!(has()||ed);tb.title=lbl;
  const tf=document.querySelector('#uk tbody tr:last-child');
  if(tf){const base=b.parentNode.getBoundingClientRect().top,r=tf.getBoundingClientRect();b.style.top=Math.min(r.top-base+4,r.bottom-base-b.offsetHeight-3)+'px'}   // tidak turun menutupi Summary Realisasi
 };
 const stat=()=>{
  const s=isSet(),st=el.querySelector('.bpst');
  if(st){st.className='bpst '+(s?'on':'off');st.textContent=s?'SET · '+c.label+' ikut tercetak di lembar baru saat WO dicetak':'UN-SET · '+c.label+' tidak ikut tercetak'}
  const a=el.querySelector('[data-act=set]'),b=el.querySelector('[data-act=unset]');if(a)a.classList.toggle('on',s);if(b)b.classList.toggle('on',!s);
  F.side();
 };
 F.load=d=>{
  was=!!d;
  if(!d){el.dataset.has='0';el.dataset.set='0';el.innerHTML='';F.side();return}
  el.dataset.has='1';el.dataset.set=d.set?'1':'0';
  el.innerHTML='<div class="bptool"><div class="bpst"></div><span class="sp"></span><button type="button" class="brefresh" data-act="refresh" title="Perbarui baris sesuai baris WO terkini (isian manual yang cocok dipertahankan)">&#8635; Refresh</button><button type="button" class="bset" data-act="set" title="'+c.label+' ikut tercetak di lembar baru saat WO dicetak">&#10003; Set</button><button type="button" class="bunset" data-act="unset" title="'+c.label+' tidak ikut tercetak">Un-Set</button></div><div class="bpsheet">'+sheet(d,false)+'</div>';
  F.lock();stat();
 };
 let was=false;
 F.was=()=>was;F.saved=v=>{was=v};
 const open=()=>{
  if(!has()){create();return}
  $(c.sub).textContent=[S()[0].value.trim(),S()[1].value.trim()].filter(Boolean).join(' · ');
  $(c.dlg).hidden=false;F.lock();F.fit();
 };
 const close=()=>{$(c.dlg).hidden=true};
 function create(){
  if(!ntEd())return;
  if(!startEl.value){alert('Isi Forecast Start terlebih dahulu.');return}
  const rows=c.gen().map(r=>Object.assign({_g:1},r));
  F.load({pt:S()[1].value,nomor:'',tanggal:startEl.value,nowo:S()[0].value,kirim:'',rows:rows,set:false});
  open();
  if(!rows.length)toast(c.empty);
 }
 el.addEventListener('click',e=>{
  const t=e.target.closest('button');if(!t)return;
  const a=t.dataset.act;
  if(a==='add'){el.querySelector('.bpt tbody').insertAdjacentHTML('beforeend',sheet({rows:[{_g:0}]},false).match(/<tbody>([\s\S]*?)<\/tbody>/)[1]);num();F.lock();F.fit();const r=el.querySelector('.bpt tbody tr:last-child');r.scrollIntoView({block:'nearest'});r.querySelector('[data-b=kode]').focus()}
  else if(t.classList.contains('bdel')){const bd=el.querySelector('.bpt tbody');if(bd.children.length<=1){bd.querySelectorAll('[data-b]').forEach(x=>{x.value=''});return}t.closest('tr').remove();num()}
  else if(a==='refresh'){F.refresh()}
  else if(a==='set'){el.dataset.set='1';stat();toast(c.label+' di-Set: ikut tercetak di lembar baru')}
  else if(a==='unset'){el.dataset.set='0';stat();toast(c.label+' Un-Set: tidak ikut tercetak')}
 });
 el.addEventListener('input',e=>{if(e.target.tagName==='TEXTAREA'){e.target.style.height='auto';e.target.style.height=e.target.scrollHeight+'px'}});
 $(c.side).onclick=$(c.btn).onclick=open;
 $(c.x).onclick=$(c.close).onclick=close;
 $(c.dlg).addEventListener('mousedown',e=>{if(e.target===$(c.dlg))close()});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$(c.dlg).hidden)close()});
 // cetak WO: bila di-Set, lembar ini (landscape) muncul setelah halaman WO (dan catatan)
 addEventListener('beforeprint',()=>{
  const box=$(c.prt),d=F.out();
  if(!d||!d.set||curTab!=='wo'){box.hidden=true;box.textContent='';return}
  box.innerHTML='<div class="bpsheet">'+sheet(d,true)+'</div>';box.hidden=false;
 });
 FORMS.push(F);return F;
}
// BPPB: satu baris per (baris Operation x material)
const bp=mkForm({key:'bppb',label:'BPPB',title:'BUKTI PERMINTAAN DAN PENGELUARAN BARANG',head:'Nama Barang',el:'bpp',dlg:'bdlg',side:'bpside',btn:'bBp',x:'bpX',close:'bpClose',sub:'bSub',prt:'bpprint',
 empty:'Belum ada material di WO. Isi baris BPPB secara manual.',
 keep:['kode','keluar','cat'],sig:r=>[r.nama||'',r.untuk||'',r.lokasi||''].join('\u241f'),
 gen(){
  recalcMats();const rows=[];
  opRows().forEach((tr,i)=>{const o=opInfo(tr,i);if(!o)return;
   getMats(o.u).forEach(m=>{const n=String(m.mat||'').trim();if(!n)return;
    rows.push({kode:'',nama:(o.when?o.when+' - ':'')+n,sat:m.sat||'',minta:m.keb==null?'':String(m.keb),keluar:'',untuk:o.codes.join('\n'),lokasi:o.lok,cat:''})});
  });
  return rows;
 }});
// BPPS (solar): satu baris per baris Operation yang punya unit. Diminta = HM x 20 (unit HM), unit non-HM = 50
const bs=mkForm({key:'bpps',label:'BPPS',title:'BUKTI PERMINTAAN DAN PENGELUARAN SOLAR',head:'Material',el:'bsp',dlg:'bsdlg',side:'bsside',btn:'bBs',x:'bsX',close:'bsClose',sub:'bsSub',prt:'bsprint',
 empty:'Belum ada unit di WO. Isi baris BPPS secara manual.',
 keep:['keluar','cat'],sig:r=>[r.nama||'',r.untuk||'',r.lokasi||''].join('\u241f'),
 gen(){
  const rows=[];
  opRows().forEach((tr,i)=>{const o=opInfo(tr,i);if(!o||!o.codes.length)return;
   // satu baris per unit (urutan sama dengan kolom Untuk Keperluan): HM x 20, non-HM = 50
   const us=getUnits(o.u).filter(e=>!e.x&&String(e.code||'').trim());
   const jml=us.map(e=>{if((e.estu||'HM')==='HM'){const h=nf(e.est);return h==null?'':bpNumFmt(h*20)}return '50'});
   rows.push({kode:'Solar B50',nama:o.when,sat:'L',minta:jml.join('\n'),keluar:'',untuk:us.map(e=>String(e.code).trim()).join('\n'),lokasi:o.lok,cat:''});
  });
  return rows;
 }});

/* ---------- simpan / muat data ---------- */
function collect(){
 const ur=ukRows();
 return{
  s:S().map(e=>e.type==='checkbox'?e.checked:e.value),
  rows:opRows().map((tr,i)=>{
   const o={};
   [tr,ur[i]].forEach(t=>t.querySelectorAll('[data-k]').forEach(e=>{o[e.dataset.k]=e.value}));
   o.shift=tr.querySelector('.sh').value;
   Object.assign(o,matsOut(getMats(ur[i])));
   Object.assign(o,unitsOut(getUnits(ur[i])));
   o.date=tr.dataset.date||'';
   o.note=tr.dataset.note||'';
   return o;
  })
 };
}
// WO lama (format array "f") dikonversi agar tetap bisa dibuka
function fromLegacy(f){
 f=f||[];const g=i=>f[i]==null?'':f[i],full=f.length>=290;
 const s=f.slice(0,7);if(full)s.push(...f.slice(202,290));
 const ops=[];
 if(f.length>=52)for(let j=0;j<5;j++){const b=7+j*9;ops.push({code:g(b),desc:g(b+1),paddock:g(b+2),luas:g(b+3),hk:g(b+4),uom:g(b+5),open:g(b+6),close:g(b+7),shift:(/shift\s*([123])/i.exec(String(g(b+8)))||[])[1]||''})}
 const uk=[];
 if(full)for(let i=0;i<15;i++){const b=52+i*10;uk.push({ukode:g(b),unik:g(b+1),unama:g(b+2),uest:g(b+3),uhk:g(b+4),vnik:g(b+6),vnama:g(b+7),vest:g(b+8),vhk:g(b+9)})}
 let n=5;uk.forEach((u,i)=>{if(Object.values(u).some(Boolean))n=Math.max(n,i+1)});
 const rows=[];for(let i=0;i<n;i++)rows.push(Object.assign({},ops[i],uk[i]));
 return{s:s,rows:rows};
}
// Format v2 / lama: Man Power Support ada di array s (indeks 7-86). Format v3: Man Power ikut di setiap baris.
function upgrade(d){
 const s=(d&&d.s)||[],rows=((d&&d.rows)||[]).map(r=>Object.assign({},r));
 if(s.length<95)return{s:s,rows:rows};
 const mp=s.slice(7,87);let n=rows.length;
 for(let i=0;i<10;i++)if(mp.slice(i*8,i*8+8).some(Boolean))n=Math.max(n,i+1);
 while(rows.length<n)rows.push({});
 for(let i=0;i<10&&i<rows.length;i++){const b=i*8;
  Object.assign(rows[i],{mnik:mp[b],mnama:mp[b+1],mjab:mp[b+2],mhk:mp[b+3],pnik:mp[b+4],pnama:mp[b+5],pjab:mp[b+6],phk:mp[b+7]});
 }
 return{s:s.slice(0,7).concat(s.slice(87)),rows:rows};
}
const norm=x=>x.v===3?x:(x.v===2?upgrade(x):(x.f?upgrade(fromLegacy(x.f)):null));
function apply(d){
 const s=d&&d.s;
 S().forEach((e,i)=>{const x=s?s[i]:undefined;if(e.type==='checkbox')e.checked=!!x;else e.value=x==null?(e.defaultValue||''):x});
 petaSync();
 $('mandor2').value=(d&&d.mandor2)||'';
 opRows().forEach(tr=>tr.remove());ukBody.innerHTML='';sel=-1;
 const rows=d&&d.rows&&d.rows.length?d.rows:[{},{},{},{},{}];
 rows.forEach(r=>mkRow(r));
 renum();sync();calc();sigSync();
 bp.load(d&&d.bppb||null);bs.load(d&&d.bpps||null);petaForm.load(d&&d.peta||null);
 if(ops)opRows().forEach(deptCheck);
 ohMark();
}
/* Lampiran "Peta Rencana Kerja": dicentang -> pop-up peta paddock WO (peta.js, data peta-paddock.json, 0 read Firestore).
 * Tombol "Lihat peta" muncul selama tercentang (juga di mode lihat), tidak ikut dicetak.
 * Paddock yang ditandai disimpan bersama WO (ikut Simpan, tanpa write tambahan) sebagai peta = {m, p}:
 * m 'wo' = Dari WO (bawaan, tidak disimpan bila p kosong), 'pilih' = Pilih sendiri, 'gabung' = Gabungan;
 * p = petak pilihan sendiri ('t:x,y' area tanam / 'd:x,y' paddock desain, titik acuan petak; data lama: nama paddock). */
let petaSel=null,petaWas=false;
FORMS.push({key:'peta',side(){},lock(){},
 out:()=>petaSel&&(petaSel.m!=='wo'||petaSel.p.length)?{m:petaSel.m,p:petaSel.p.slice()}:null,
 was:()=>petaWas,saved:v=>{petaWas=v},
 load:d=>{petaSel=d?{m:d.m||'wo',p:Array.isArray(d.p)?d.p.slice():[]}:null;petaWas=!!d}});
const petaForm=FORMS[FORMS.length-1];
/* Lampiran tampil di bawah form (tanpa klik "Lihat peta") & jadi halaman terakhir Cetak / PDF (#ptprint, A4 mendatar). */
let petaMod=null;
const petaArgs=()=>({no:S()[0].value.trim(),dept:S()[2].value,start:startEl.value,end:endEl.value,rows:collect().rows,isOh:n=>{const it=master&&getPaddock(master,n);return!!(it&&it.oh)},
 sel:petaSel,edit:cur.mode!=='view',onSel:v=>{petaSel=v},onDone:petaSheet,onOpen:petaOpen});
function petaSync(){$('bPeta').hidden=!$('cPeta').checked;petaSheet()}
function petaSheet(){
 const b=$('ptprint');if(!$('cPeta').checked||curTab!=='wo'){b.hidden=true;return}
 mod('peta').then(async m=>{petaMod=m;await m.ready();if($('cPeta').checked&&curTab==='wo'&&m.sheet(b,petaArgs()))b.hidden=false}).catch(()=>{b.hidden=true});
}
function petaOpen(){mod('peta').then(m=>{petaMod=m;return m.openPeta(petaArgs())}).catch(e=>toast('Gagal membuka peta: '+(e.message||e)))}
addEventListener('beforeprint',()=>{const b=$('ptprint');b.hidden=!(petaMod&&$('cPeta').checked&&curTab==='wo'&&petaMod.sheet(b,petaArgs()))});   // isi terbaru (paddock bisa berubah)
/* Lampiran "Timeline Rencana Kerja": tanggal x shift, isi nama paddock saja (baris yang punya Open, sama dengan Summary Rencana).
 * Tampil di bawah form bila dicentang & jadi halaman terakhir Cetak / PDF (A4 mendatar, 7 hari per tabel). */
const HARI=['Min','Sen','Sel','Rab','Kam','Jum','Sab'];
const TKS={'1':['Shift 1','#1f6feb','rgba(31,111,235,.10)'],'2':['Shift 2','#e8590c','rgba(232,89,12,.10)'],'3':['Shift 3','#8250df','rgba(130,80,223,.10)'],'':['Tanpa shift','#6e7781','rgba(110,119,129,.10)']};   // warna sama dengan tab Timeline
/* tampilan kartu lampiran Timeline (tombol Area / HK / Unit / Material, disimpan di perangkat): isi kartu = kode paddock + nilai rencana.
 * Satu kartu bisa mewakili beberapa baris (paddock sama di sel sama): luas & HK dijumlah, unit & material digabung per nama. */
const TKV={area:'Area',hk:'HK',unit:'Unit',material:'Material'};
let tkView=TKV[ls('tkView')]?ls('tkView'):'area';
function tkVal(rs){
 if(tkView==='area')return[['',nTxt(rs.reduce((a,r)=>a+(nf(r.open)||0),0))+' Ha']];
 if(tkView==='hk')return[['',nTxt(rs.reduce((a,r)=>a+(nf(r.hk)||0),0))+' HK']];
 const G=new Map();
 if(tkView==='unit')rs.forEach(r=>srU(r).forEach(u=>{const n=u.code||u.impl||'\u2013',g=G.get(n)||{n,j:0,v:new Map()};G.set(n,g);g.j+=nf(u.jlh)||0;if(nf(u.est)!=null){const e=u.estu||'HM';g.v.set(e,(g.v.get(e)||0)+nf(u.est))}}));
 else rs.forEach(r=>srM(r).forEach(m=>{const n=(m.mat||'\u2013')+'|'+(m.sat||''),g=G.get(n)||{n:m.mat||'\u2013',sat:m.sat||'',v:0};G.set(n,g);g.v+=nf(m.keb)||0}));
 const L=[...G.values()].map(g=>tkView==='unit'?[g.n+(g.j>1?' \u00d7'+nTxt(g.j):''),[...g.v].map(([u,x])=>nTxt(x)+' '+u).join(' \u00b7 ')]:[g.n,g.v?nTxt(g.v)+(g.sat?' '+g.sat:''):'']);
 return L.length?L:[['\u2013','']];   // [nama, nilai]
}
function tkDraw(L){
 const box=$('tkprint');if(!$('cTlrk').checked||curTab!=='wo'){box.hidden=true;return}
 L=(L||srRows()).filter(({r,date})=>nf(r.open)>0&&hasV(r.paddock)&&dParts(date));
 const h=(t,c,x,p)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;if(p)p.appendChild(e);return e};
 const ed=cur.mode==='plan';   // mode edit rencana: kartu bisa diseret ke tanggal / shift lain (tkMove)
 box.textContent='';const cap=h('div','tk-cap',null,box),vw=h('div','tk-vw',null,cap);h('span',null,'Tampilkan:',vw);
 Object.entries(TKV).forEach(([k,t])=>{const b=h('button',null,t,vw);b.type='button';b.dataset.v=k;b.setAttribute('aria-pressed',k===tkView)});
 h('span',null,'Lampiran ini ikut tercetak sebagai halaman terakhir Cetak / PDF (A4 mendatar), sesuai tampilan yang dipilih.'+(ed?' Seret kotak paddock ke tanggal atau shift lain untuk memindah rencananya; Keterangan di baris Operation ikut berubah.':''),cap);
 const sh=h('div','tk-sheet',null,box),hd=h('div','tk-hd',null,sh),ut=iso=>{const p=dParts(iso);return Date.UTC(p.y,p.m,p.d)};
 h('b',null,'Lampiran: Timeline Rencana Kerja',hd);h('i','tk-vn','\u00b7 '+TKV[tkView],hd);
 const C=new Map(),SH=new Set(['1','2']);   // per sel (tanggal|shift): kartu per paddock + nomor baris Operation-nya
 L.forEach(({r,i,date})=>{const k=date+'|'+(r.shift||''),a=C.get(k)||[],p=String(r.paddock).trim(),o=a.find(x=>x.p===p);if(o){o.ix.push(i);o.rs.push(r)}else a.push({p,ix:[i],rs:[r]});C.set(k,a);SH.add(r.shift||'')});
 const days=[];if(L.length){let t0=Math.min(...L.map(x=>ut(x.date))),t1=Math.max(...L.map(x=>ut(x.date)));
  if(ed&&dParts(startEl.value)&&dParts(endEl.value)){const a=ut(startEl.value),b=ut(endEl.value);if(b>=a&&b-a<=62*864e5){t0=Math.min(t0,a);t1=Math.max(t1,b)}}   // edit: seluruh Forecast bisa jadi tujuan
  for(let t=t0;t<=t1;t+=864e5)days.push(new Date(t).toISOString().slice(0,10))}
 h('span',null,[S()[0].value.trim(),S()[2].value,days.length?dLong(days[0])+(days.length>1?' \u2013 '+dLong(days[days.length-1]):''):''].filter(Boolean).join(' \u00b7 '),hd);
 if(!days.length){h('p','tk-none','Belum ada rencana (baris dengan Open, paddock, dan tanggal).',sh);box.hidden=false;return}
 const shifts=[...SH].sort((a,b)=>(a||'9')<(b||'9')?-1:1);
 // semua hari dalam SATU tabel (satu baris). <= 7 hari: lebar kolom tetap (tabel tidak melebar); lebih: kolom menyempit,
 // tk-d2 = huruf lebih kecil, tk-d3 (> 18 hari) = kartu tegak. Kartu = kode paddock pendek (2 bagian terakhir, mis. B-006), nama lengkap di tooltip.
 const n=days.length,DW=91/7,t=h('table','tk-t'+(n>18?' tk-d3':n>10?' tk-d2':''),null,sh),cg=h('colgroup',null,null,t);sh.classList.toggle('tk-ed',ed);sh.classList.add('tk-v-'+tkView);
 if(n<=7){t.style.width=(9+DW*n)/(9+DW*7)*100+'%';h('col',null,null,cg).style.width=9/(9+DW*n)*100+'%';days.forEach(()=>{h('col',null,null,cg).style.width=DW/(9+DW*n)*100+'%'})}
 else{h('col',null,null,cg).style.width=(n>18?6:8)+'%';days.forEach(()=>h('col',null,null,cg))}
 const hr=h('tr',null,null,h('thead',null,null,t));h('th','tk-cn','Shift / Hari',hr);
 days.forEach(d=>{const p=dParts(d),w=new Date(ut(d)).getUTCDay(),th=h('th',w===0||w===6?'tk-wk':'',null,hr);h('div','tk-dn',HARI[w],th);h('div','tk-dd',n>18?String(p.d):p.d+' '+MON[p.m],th);th.title=dLong(d)});
 const tb=h('tbody',null,null,t),pk=p=>{const a=p.split('-');return(a.length>2?a.slice(-2).join('-'):p).replace(/-/g,'\u2011')};
 shifts.forEach(s=>{const k=TKS[s]||[s?'Shift '+s:'Tanpa shift','#6e7781','rgba(110,119,129,.10)'],tr=h('tr',null,null,tb),lh=h('th','tk-lh',n>18?k[0].replace('Shift ','S'):k[0],tr);lh.style.background=k[1];lh.title=k[0];
  days.forEach(d=>{const td=h('td',null,null,tr);td.style.background=k[2];td.dataset.d=d;td.dataset.s=s;
   (C.get(d+'|'+s)||[]).forEach(o=>{const c=h('div','tk-c',null,td);h('b','tk-cp',pk(o.p),c);tkVal(o.rs).forEach(([nm,v])=>{if(!nm){h('span','tk-v',v,c);return}const l=h('span','tk-l',nm,c);if(v){l.append(' ');h('i',null,v,l)}});
    c.style.setProperty('--c',k[1]);c.title=o.p+(o.ix.length>1?' ('+o.ix.length+' baris Operation)':'');c.dataset.i=o.ix.join(',')})})});
 // baris Total di bawah lajur shift: jumlah per hari (semua shift) sesuai tampilan; bukan tujuan seret (tanpa data-d)
 const tf=h('tr',null,null,h('tfoot',null,null,t));h('th','tk-lh tk-tl','Total',tf);
 days.forEach(d=>{const td=h('td',null,null,tf),rs=L.filter(x=>x.date===d).map(x=>x.r);if(!rs.length)return;
  tkVal(rs).forEach(([nm,v])=>{const l=h('div','tk-tv',null,td);if(nm)l.append(nm+(v?' ':''));if(v)h('b',null,v,l)})});
 const now=new Date();h('div','tk-ft','Kode paddock (mis. B-006 = JAGF-1-B-006) dari baris Operation yang punya Open (rencana). Total = jumlah per hari (semua shift). Dicetak '+now.getDate()+' '+MON[now.getMonth()]+' '+now.getFullYear(),sh);
 box.hidden=false;
}
$('cTlrk').addEventListener('change',()=>tkDraw());
$('tkprint').addEventListener('click',e=>{const b=e.target.closest('.tk-vw button');if(!b)return;tkView=b.dataset.v;ls('tkView',tkView);tkDraw()});
/* seret kartu paddock di lampiran Timeline (mode edit rencana): pointer event (mouse & sentuh); lepas di sel lain =
 * tanggal & shift baris Operation-nya diganti (Keterangan ikut, lewat sync). Sel tujuan ditandai selama diseret. */
let tkDr=null;
const tkBox=$('tkprint');
tkBox.addEventListener('pointerdown',e=>{
 const c=e.target.closest('.tk-ed .tk-c');if(!c||e.button!==0||cur.mode!=='plan')return;
 tkDr={c,id:e.pointerId,x:e.clientX,y:e.clientY,on:false,td:null};c.setPointerCapture(e.pointerId);e.preventDefault();
});
tkBox.addEventListener('pointermove',e=>{
 const D=tkDr;if(!D||e.pointerId!==D.id)return;
 if(!D.on){if(Math.hypot(e.clientX-D.x,e.clientY-D.y)<5)return;
  const r=D.c.getBoundingClientRect();D.on=true;D.dx=D.x-r.left;D.dy=D.y-r.top;D.g=D.c.cloneNode(true);D.g.classList.add('tk-ghost');D.g.style.width=r.width+'px';document.body.appendChild(D.g);D.c.classList.add('tk-drag')}
 D.g.style.left=(e.clientX-D.dx)+'px';D.g.style.top=(e.clientY-D.dy)+'px';
 const el=document.elementFromPoint(e.clientX,e.clientY),td=el&&el.closest('#tkprint td[data-d]');
 if(td!==D.td){if(D.td)D.td.classList.remove('tk-over');D.td=td;if(td&&td!==D.c.closest('td'))td.classList.add('tk-over')}
});
const tkEnd=(e,drop)=>{
 const D=tkDr;if(!D||e.pointerId!==D.id)return;tkDr=null;
 if(D.g)D.g.remove();D.c.classList.remove('tk-drag');if(D.td)D.td.classList.remove('tk-over');
 if(drop&&D.on&&D.td&&D.td!==D.c.closest('td'))tkMove(D.c.dataset.i.split(',').map(Number),D.td.dataset.d,D.td.dataset.s,D.c.title.replace(/ \(.*$/,''));
};
tkBox.addEventListener('pointerup',e=>tkEnd(e,true));tkBox.addEventListener('pointercancel',e=>tkEnd(e,false));
function tkMove(ix,date,sh,name){
 const R=opRows(),st=startEl.value,p=dParts(date);
 ix.forEach(i=>{const tr=R[i];if(!tr)return;tr.querySelector('.sh').value=sh;tr.dataset.date=date!==st?date:'';tr.classList.add('tk-moved');setTimeout(()=>tr.classList.remove('tk-moved'),1800)});
 sync();if(!dTmr)dTmr=setTimeout(persist,3000);   // draft seperti perubahan biasa
 toast(name+' dipindah ke '+(sh?'Shift '+sh:'tanpa shift')+' \u00b7 '+HARI[new Date(Date.UTC(p.y,p.m,p.d)).getUTCDay()]+' '+p.d+' '+MON[p.m]);
}
$('cPeta').addEventListener('change',()=>{petaSync();if($('cPeta').checked)petaOpen()});
$('bPeta').onclick=petaOpen;
// tandai paddock yang merupakan Lokasi Overhead (juga di mode lihat)
function ohMark(){if(master)opRows().forEach(tr=>{const i=tr.querySelector('[data-k=paddock]'),it=i.value.trim()&&getPaddock(master,i.value.trim());i.classList.toggle('oh',!!(it&&it.oh));if(it&&it.oh&&!i.title)i.title='Lokasi overhead'+(it.ket?': '+it.ket:'')})}

/* ---------- kunci form: Forecast Start wajib diisi pertama ---------- */
// mode: plan = buat/ubah rencana (kolom Close terkunci), real = realisasi (semua bisa diubah, termasuk Close & tambah baris), view = hanya lihat
function lock(){
 setTimeout(ntSync,0);
 const edit=cur.mode!=='view',real=cur.mode==='real',ready=!!startEl.value;
 paper.classList.toggle('ro',!edit);
 paper.classList.toggle('on',edit&&ready);
 paper.classList.toggle('real',real);
 paper.querySelectorAll('input,select').forEach(e=>{
  e.disabled=!edit||(!ready&&e!==startEl)||(!real&&e.classList.contains('close'));
 });
 startEl.classList.toggle('need',edit&&!ready);
 $('hint').hidden=!(edit&&!ready);
 ctlRow.hidden=!(edit&&ready);
 endEl.min=startEl.value||'';
}
['input','change'].forEach(t=>startEl.addEventListener(t,()=>{lock();sync()}));

function validate(){
 if(!startEl.value)return 'Isi Forecast Start terlebih dahulu.';
 if(master){
  const bad=[];
  opRows().forEach((tr,i)=>{const p=tr.querySelector('[data-k=paddock]').value.trim();if(p&&!getPaddock(master,p))bad.push(i+1)});
  if(bad.length)return 'Paddock tidak ada di Master Paddock maupun Lokasi Overhead pada baris: '+bad.join(', ')+'.\nPilih dari daftar saran atau perbaiki penulisannya. Lokasi non-paddock (jalan, camp, dll.) bisa ditambahkan admin di menu Lokasi Overhead.';
 }
 return '';
}

onAuthStateChanged(auth,async u=>{
 if(!u){
  if(me&&isDirty()){                      // sedang mengisi: jangan buang pekerjaan; simpan draft, tampilkan banner
   persist();lost=true;let w=null;try{w=JSON.parse(ls('woWhy')||'null')}catch(e){}
   sBar('Sesi login berakhir'+(w&&w.w&&Date.now()-w.t<6e5?': '+w.w:' (penyebab tidak tercatat)')+'. Perubahan Anda aman sebagai draft di perangkat ini. Login ulang di tab baru, lalu kembali ke sini dan tekan Simpan.',{t:'Login ulang (tab baru)',f:()=>window.open('index.html','_blank')});
   return}
  location.replace('index.html');return}
 if(me){                                  // halaman sudah berjalan
  if(me.uid!==u.uid){persist();location.replace('index.html');return}   // akun lain login di tab lain
  if(lost){lost=false;sBar('');toast('Sesi kembali aktif. Silakan lanjutkan.')}
  return}                                 // akun sama: jangan muat ulang daftar/form
 try{
  const c=await connect(u.uid);db=c.db;const d=c.snap;
  if(!d.exists()){ls('woWhy',JSON.stringify({t:Date.now(),w:'Akun belum punya role. Buat dokumen users/'+u.uid+' di Firestore.'}));await signOut(auth);return}
  me={uid:u.uid,...d.data()};
  {const w=$('who'),mk=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;e.textContent=x;return e};w.textContent='';w.append(mk('i','av',(me.nama||u.email||'?').trim().charAt(0).toUpperCase()),mk('b','',me.nama||u.email),mk('em','',me.role||''))}
  $('bNew').hidden=!isR('mandor');$('bOd').hidden=me.role!=='admin';
  (location.hash==='#laporan'?loadRep():location.hash==='#sandbox'?loadSbx():loadList()).finally(()=>{loadMaster();loadOpsMaster();loadUnitMaster();auditMod()});   // daftar tampil dulu, master CSV menyusul
 }catch(e){$('ld').hidden=false;$('ld').textContent='Gagal terhubung: '+(e.code||e.message)+'. Kembali ke Beranda lalu login ulang.'}
});
$('bHist').onclick=()=>{if(cur.id)window.open('log.html?wo='+encodeURIComponent(cur.id),'_blank')};
$('bHome').onclick=()=>{if(okLeave())location.href='index.html'};
$('bOut').onclick=()=>{if(okLeave()){ls('woWhy',null);signOut(auth)}};
$('bList').onclick=()=>{if(okLeave())loadList()};
$('bRep').onclick=()=>{if(okLeave())loadRep()};

/* ---------- daftar WO ---------- */
const stOf=x=>x.status==='closed'?'closed':'open';            // status lama (draft/dibuat/dst) dianggap open
const rowsOfDoc=x=>x.v>=2?(x.rows||[]):(x.f?fromLegacy(x.f).rows:[]);
const startOfDoc=x=>x.v>=2?((x.s&&x.s[iStart])||''):((x.f&&x.f[5])||'');
const descsOf=x=>[...new Set(rowsOfDoc(x).map(r=>String(r.desc||'').trim().replace(/\s*-\s*\d{5,}$/,'')).filter(Boolean))];   // buang kode di belakang desc
const shortDesc=ds=>{const f=ds[0].length>30?ds[0].slice(0,30).trimEnd()+'\u2026':ds[0];return ds.length>1?f+' (+'+(ds.length-1)+')':f};
const dFull=s=>{const p=dParts(s);return p?p.d+' '+MON[p.m]+' '+p.y:''};
const todayStr=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())};
function toast(t){const e=$('toast');e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>{e.hidden=true},2200)}

/* ---------- daftar WO + filter Department & tanggal ---------- */
const DEPTS=['Agri - Land Development','Agri - Upkeep & Manuring','Agri - Planting','Agri - Road & Drainage Maintenance','Agri - Seed Planting'];
const FKEY='woListFilter';
let listDocs=[],flt={dept:'',from:'',to:'',q:'',k:''};
/* flt.k = pilihan cepat (week, month, …): tanggalnya dihitung ulang tiap buka, jadi "Minggu ini" tidak tertinggal di minggu lalu.
 * Simpanan format lama (tanpa k) tidak tahu asal tanggalnya → filter tanggal dikosongkan sekali. */
try{const o=JSON.parse(localStorage.getItem(FKEY)||'{}');if(!('k' in o)){o.from='';o.to=''}Object.assign(flt,o)}catch(e){}
const ymd=d=>{const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())};
const deptOf=x=>String(x.divisi||'').trim();
const hayC=new WeakMap();
function hay(x){let h=hayC.get(x);if(h!==undefined)return h;const o=[];
 (function w(v,k){if(v==null||k==='updatedAt'||k==='createdAt')return;if(typeof v==='object'){for(const i in v)w(v[i],i)}else o.push(String(v))})(x);
 o.push(stOf(x)==='closed'?'closed selesai':'open berjalan',dFull(startOfDoc(x)));
 h=o.join(' \u2022 ').toLowerCase();hayC.set(x,h);return h}
const passQ=x=>{const q=(flt.q||'').trim().toLowerCase();return!q||q.split(/\s+/).every(t=>hay(x).includes(t))};
function saveFlt(){try{localStorage.setItem(FKEY,JSON.stringify(flt))}catch(e){}}
function passDate(x){const s=startOfDoc(x)||'';if(!flt.from&&!flt.to)return true;if(!s)return false;return(!flt.from||s>=flt.from)&&(!flt.to||s<=flt.to)}
function renderChips(){
 const sel=$('fDept');sel.innerHTML='';
 const base=listDocs.filter(d=>passDate(d.x)&&passQ(d.x));
 const extra=[...new Set(listDocs.map(d=>deptOf(d.x)).filter(v=>v&&!DEPTS.includes(v)))].sort();
 const opts=[['','Semua department']].concat(DEPTS.map(v=>[v,v.replace(/^Agri - /,'')]),extra.map(v=>[v,v]));
 if(listDocs.some(d=>!deptOf(d.x)))opts.push(['-','Tanpa department']);
 opts.forEach(([v,lb])=>{
  const n=base.filter(d=>v===''||(v==='-'?!deptOf(d.x):deptOf(d.x)===v)).length;
  const o=document.createElement('option');o.value=v;o.textContent=lb+' ('+n+')';sel.appendChild(o);
 });
 sel.value=flt.dept;if(sel.value!==flt.dept){const o=document.createElement('option');o.value=flt.dept;o.textContent=flt.dept;sel.appendChild(o);sel.value=flt.dept}
 sel.classList.toggle('has',!!flt.dept);
}
const dChip=s=>{const p=dParts(s);return p?p.d+' '+MON[p.m]+' '+String(p.y).slice(-2):''};
function renderAct(){
 const box=$('fAct');box.innerHTML='';
 const add=(t,fn)=>{const b=document.createElement('button');b.type='button';b.className='ac';b.title='Hapus filter ini';b.append(t);const x=document.createElement('span');x.textContent='\u00d7';b.appendChild(x);b.onclick=fn;box.appendChild(b)};
 if((flt.q||'').trim())add('\u201c'+flt.q.trim()+'\u201d',()=>{flt.q='';$('fQ').value='';saveFlt();refilter()});
 if(flt.dept)add(flt.dept==='-'?'Tanpa department':flt.dept.replace(/^Agri - /,''),()=>{flt.dept='';saveFlt();refilter()});
 if(flt.from||flt.to){const q=quickNow(),nm=q&&QUICK.find(x=>x[0]===q)[1];
  add(nm||rngTx(flt.from,flt.to),()=>{flt.from='';flt.to='';saveFlt();refilter()})}
}
function renderList(){
 if($('fQ').value!==(flt.q||'')&&document.activeElement!==$('fQ'))$('fQ').value=flt.q||'';
 $('fFrom').value=flt.from;$('fTo').value=flt.to;
 renderQuick();
 $('fTo').min=flt.from||'';$('fFrom').max=flt.to||'';
 renderChips();
 const tb=document.querySelector('#lt tbody');tb.innerHTML='';
 const rows=listDocs.filter(passF);
 const active=!!(flt.dept||flt.from||flt.to||(flt.q||'').trim());
 $('fReset').hidden=!active;renderAct();$('flt').classList.toggle('active',active);
 $('fCount').textContent=(active?'Menampilkan '+rows.length+' dari '+listDocs.length:listDocs.length)+' WO';
 $('lMore').hidden=rows.length<=shown;$('lMore').textContent='Tampilkan '+Math.min(SHOW,rows.length-shown)+' lagi (sisa '+(rows.length-shown)+')';
 if(listDocs.length&&!rows.length){const tr=document.createElement('tr');tr.className='empty';tr.innerHTML='<td colspan="7">Tidak ada WO yang cocok dengan filter.</td>';tb.appendChild(tr)}
 rows.slice(0,shown).forEach(({id,x})=>{
   const st=stOf(x),tr=document.createElement('tr');
   const cell=t=>{const c=document.createElement('td');if(t!=null)c.textContent=t;tr.appendChild(c);return c};
   const c0=cell(),b=document.createElement('b');b.textContent=x.no||'(tanpa nomor)';c0.appendChild(b);
   const ds=descsOf(x);if(ds.length){c0.append(' - '+shortDesc(ds));c0.title=ds.join('\n')}
   cell(dFull(startOfDoc(x)));cell(x.divisi);cell(x.mandor);
   {const c=cell(st==='closed'?'Closed':'Open');if(st==='closed'&&x.approval==='pending'){const b=document.createElement('div');b.className='by';b.textContent='menunggu approval';c.append(b)}}
   {const c=cell(x.updatedAt?x.updatedAt.toDate().toLocaleString('id-ID'):'');if(x.updatedBy){const b=document.createElement('div');b.className='by';b.textContent='oleh '+x.updatedBy;c.append(b)}}
   const ca=cell();ca.className='act';
   const btn=(label,cls,fn)=>{const e=document.createElement('button');e.type='button';e.className='sm '+cls;e.textContent=label;e.onclick=ev=>{ev.stopPropagation();fn()};ca.appendChild(e)};
   if(st!=='closed'&&isR('mandor')){btn('Input Realisasi','',()=>openFresh(id,'real'));btn('Close WO','g',()=>closeWO(id,x))}
   if(me.role==='admin')btn('Hapus','dg',()=>delWO(id,x));
   if(st==='closed')tr.style.opacity='.7';
   tr.onclick=()=>openFresh(id);tb.appendChild(tr);
 });
}
const QUICK=[['today','Hari ini'],['week','Minggu ini'],['month','Bulan ini'],['last7','7 hari terakhir'],['lastmonth','Bulan lalu']];
function quickRange(k){
 const d=new Date(),add=(x,n)=>{const e=new Date(x);e.setDate(e.getDate()+n);return e};
 if(k==='today')return[ymd(d),ymd(d)];
 if(k==='last7')return[ymd(add(d,-6)),ymd(d)];
 if(k==='week'){const s=add(d,-((d.getDay()+6)%7));return[ymd(s),ymd(add(s,6))]}
 if(k==='lastmonth')return[ymd(new Date(d.getFullYear(),d.getMonth()-1,1)),ymd(new Date(d.getFullYear(),d.getMonth(),0))];
 return[ymd(new Date(d.getFullYear(),d.getMonth(),1)),ymd(new Date(d.getFullYear(),d.getMonth()+1,0))];
}
if(flt.k)[flt.from,flt.to]=quickRange(flt.k);
function quickNow(){return(QUICK.find(([k])=>{const[a,b]=quickRange(k);return flt.from===a&&flt.to===b})||[''])[0]}
const rngTx=(a,b)=>a===b?dChip(a):(a?dChip(a):'\u2026')+' \u2013 '+(b?dChip(b):'\u2026');
function renderQuick(){
 const box=$('fQuick');box.innerHTML='';const q=quickNow();
 const base=listDocs.filter(d=>passQ(d.x)&&(flt.dept===''||(flt.dept==='-'?!deptOf(d.x):deptOf(d.x)===flt.dept)));
 QUICK.forEach(([k,lb])=>{
  const[a,b]=quickRange(k),n=base.filter(d=>{const s=startOfDoc(d.x)||'';return s&&s>=a&&s<=b}).length;
  const e=document.createElement('button');e.type='button';e.dataset.q=k;e.className='pi'+(q===k?' on':'');
  e.innerHTML='<span><b></b><em></em></span><i class="ct"></i>';
  e.querySelector('b').textContent=lb;e.querySelector('em').textContent=(k==='month'||k==='lastmonth')?MONTH[+a.slice(5,7)-1]+' '+a.slice(0,4):rngTx(a,b);
  e.querySelector('.ct').textContent=n;
  e.onclick=()=>{if(q===k){flt.from='';flt.to='';flt.k=''}else{[flt.from,flt.to]=[a,b];flt.k=k}saveFlt();popShow(false);refilter()};
  box.appendChild(e);
 });
 const has=!!(flt.from||flt.to),nm=q&&QUICK.find(x=>x[0]===q)[1];
 $('fRangeTx').textContent=!has?'Semua tanggal':nm?(nm+' \u00b7 '+((q==='month'||q==='lastmonth')?MON[+flt.from.slice(5,7)-1]+' '+flt.from.slice(2,4):rngTx(flt.from,flt.to))):rngTx(flt.from,flt.to);
 $('fRange').classList.toggle('has',has);$('fClr').hidden=!has;
 $('fFrom').value=flt.from;$('fTo').value=flt.to;$('fFrom').classList.toggle('has',!!flt.from);$('fTo').classList.toggle('has',!!flt.to);
 $('fTo').min=flt.from||'';$('fFrom').max=flt.to||'';
}
/* popup tanggal: di bawah tombol, rata kanan; pindah ke atas bila ruang bawah kurang. HP (≤600px) tetap lembar bawah (CSS). */
function popAt(){const p=$('fPop');if(p.hidden)return;const S=p.style;
 if(matchMedia('(max-width:600px)').matches){S.top=S.left=S.maxHeight='';return}
 const r=$('fRange').getBoundingClientRect(),W=document.documentElement.clientWidth,H=innerHeight,dn=H-r.bottom-12,up=r.top-12;
 S.maxHeight='';const h=p.offsetHeight,top=h>dn&&up>dn;S.maxHeight=Math.max(150,top?up:dn)+'px';
 S.left=Math.max(8,Math.min(r.right-p.offsetWidth,W-8-p.offsetWidth))+'px';S.top=(top?r.top-4-p.offsetHeight:r.bottom+4)+'px'}
function popShow(on){$('fPop').hidden=!on;$('fRange').setAttribute('aria-expanded',String(on));popAt()}
$('fRange').onclick=e=>{e.stopPropagation();popShow($('fPop').hidden)};
$('fPop').onclick=e=>e.stopPropagation();
document.addEventListener('click',()=>popShow(false));
addEventListener('resize',popAt);addEventListener('scroll',popAt,{capture:true,passive:true});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('fPop').hidden){popShow(false);$('fRange').focus()}});
$('fClr').onclick=()=>{flt.from='';flt.to='';flt.k='';saveFlt();popShow(false);refilter()};
$('fDept').onchange=e=>{flt.dept=e.target.value;saveFlt();refilter()};
$('fFrom').onchange=e=>{flt.from=e.target.value;flt.k='';if(flt.to&&flt.from>flt.to)flt.to=flt.from;saveFlt();refilter()};
$('fTo').onchange=e=>{flt.to=e.target.value;flt.k='';if(flt.from&&flt.to<flt.from)flt.from=flt.to;saveFlt();refilter()};
let qT;$('fQ').oninput=e=>{flt.q=e.target.value;clearTimeout(qT);qT=setTimeout(()=>{saveFlt();renderList()},150)};
$('fQ').onkeydown=e=>{if(e.key==='Escape'){flt.q='';e.target.value='';saveFlt();renderList()}};
$('fReset').onclick=()=>{flt={dept:'',from:'',to:'',q:'',k:''};$('fQ').value='';saveFlt();refilter()};

/* Daftar WO: salinan SEMUA WO disimpan di browser (wocache.js, dihapus saat Keluar); dari server hanya PERUBAHAN yang diambil.
 *  - pertama kali di perangkat: semua WO dibaca sekali (per 500 dokumen);
 *  - berikutnya: WO dengan updatedAt > sinkron terakhir (min. 1 read) + jumlah WO di server (1 read).
 *    Jumlah server < salinan = ada WO dipindah ke Approval: dicari di koleksi trash (delAt > terakhir);
 *    bila masih selisih (sudah dihapus permanen / akun tak boleh baca trash) -> muat ulang penuh sekali.
 * Filter, pencarian, dan Excel Data berjalan di salinan ini (0 read). Tabel menampilkan SHOW baris per kali. */
const SHOW=50,SYNC_AGE=60e3;
let shown=SHOW,busyL=false,listOk=false,synAt=0,synLast=null,synDel=null,synP=null;
const passF=d=>passDate(d.x)&&passQ(d.x)&&(flt.dept===''||(flt.dept==='-'?!deptOf(d.x):deptOf(d.x)===flt.dept));
const woCol=()=>collection(db,'workOrders'),scope=()=>(ls('woDb')||'')+'|'+((me&&me.uid)||'');
const tsOf=t=>t?(t.seconds!=null?{s:t.seconds,ns:t.nanoseconds||0,ms:tsMs(t)}:{ms:tsMs(t)}):null;
const toTs=o=>o.s!=null?new Timestamp(o.s,o.ns||0):Timestamp.fromMillis(o.ms);
const later=(a,b)=>!b?a:!a||b.ms>a.ms?b:a;
const persistList=()=>cacheSet('wo',{scope:scope(),last:synLast,del:synDel,docs:enc(listDocs)});
async function fromCache(){
 if(listOk)return;
 const c=await cacheGet('wo');
 if(c&&c.scope===scope()&&c.last){listDocs=dec(c.docs);synLast=c.last;synDel=c.del||c.last;listOk=true}
}
async function pull(cs){const out=[];for(let cur=null;;){const q=await getDocs(query(woCol(),...cs,...(cur?[startAfter(cur)]:[]),limit(500)));q.forEach(d=>out.push({id:d.id,x:d.data()}));if(q.docs.length<500)return out;cur=q.docs[q.docs.length-1]}}
// sinkron; maxAge = lewati bila sinkron terakhir masih lebih baru dari itu. Mengembalikan jumlah WO yang berubah.
function syncList(maxAge){
 if(synP)return synP;
 if(maxAge&&listOk&&Date.now()-synAt<maxAge)return Promise.resolve(0);
 synP=(async()=>{
  await fromCache();
  let n=0;
  for(let pass=0;pass<2;pass++){
   if(!synLast){                                                   // muat penuh
    listDocs=await pull([orderBy('updatedAt','desc')]);n=listDocs.length;
    synLast=listDocs.reduce((m,d)=>later(m,tsOf(d.x.updatedAt)),null)||{s:0,ns:0,ms:0};synDel=synLast;break;   // selalu waktu server (bukan jam perangkat)
   }
   const ch=await pull([where('updatedAt','>',toTs(synLast)),orderBy('updatedAt','asc')]);
   ch.forEach(d=>{const i=listDocs.findIndex(r=>r.id===d.id);if(i>=0)listDocs[i]=d;else listDocs.push(d);synLast=later(synLast,tsOf(d.x.updatedAt))});
   n+=ch.length;
   const cnt=(await getCountFromServer(woCol())).data().count;
   if(cnt<listDocs.length){
    try{
     const del=await getDocs(query(collection(db,'trash'),where('delAt','>',toTs(synDel))));
     del.forEach(d=>{const i=listDocs.findIndex(r=>r.id===d.id);if(i>=0){listDocs.splice(i,1);n++}synDel=later(synDel,tsOf(d.data().delAt))});
    }catch(e){if(e.code!=='permission-denied')throw e}
    if(cnt<listDocs.length){synLast=null;continue}
   }
   break;
  }
  listDocs.sort((a,b)=>tsMs(b.x.updatedAt)-tsMs(a.x.updatedAt));
  listOk=true;synAt=Date.now();ls('woSyncAt',String(synAt));   // dibaca Beranda (beranda.js): "diperbarui pukul ..."
  if(n)await persistList();
  return n;
 })().finally(()=>{synP=null});
 return synP;
}
async function loadList(){
 show('list');shown=SHOW;$('lMore').hidden=true;
 try{await fromCache()}catch(e){}
 if(listOk){$('lmsg').textContent='';renderList()}
 else{document.querySelector('#lt tbody').innerHTML='';$('lmsg').textContent='Memuat semua WO (sekali di perangkat ini)...'}
 try{await syncList(SYNC_AGE);$('lmsg').textContent=listDocs.length?'':'Belum ada Work Order.';renderList()}
 catch(e){if(listDocs.length)toast('Gagal memperbarui daftar: '+(e.code||e.message));else $('lmsg').textContent='Gagal memuat: '+(e.code||e.message)}
}
// buka WO dari daftar: ambil perubahan dulu bila sinkron terakhir > 1 menit lalu (supaya tidak mengedit isi yang basi)
async function openFresh(id,want){
 try{await syncList(SYNC_AGE)}catch(e){}
 const d=listDocs.find(r=>r.id===id);
 if(!d){toast('WO ini sudah dihapus / dipindah ke Approval');renderList();return}
 openWO(id,d.x,want);
}
function refilter(){shown=SHOW;renderList()}
$('lMore').onclick=()=>{shown+=SHOW;renderList()};
$('bReload').onclick=async()=>{
 const b=$('bReload');b.disabled=true;
 try{const n=await syncList();renderList();toast(n?n+' WO diperbarui':'Daftar sudah terbaru')}catch(e){toast('Gagal memuat: '+(e.code||e.message))}
 finally{b.disabled=false}
};

/* Excel Data: WO yang tampil di daftar (sesuai filter) -> satu sheet datar, 1 baris = 1 aktivitas.
 * Memakai salinan semua WO di browser (hanya perubahan yang diambil dari server). */
const iEnd=S().indexOf(endEl);
const xlDoc=({id,x})=>{
 const d=norm(x)||{s:[],rows:[]},s=d.s;
 return{id:id,no:s[0]||x.no||'',pt:s[1],dept:s[2]||x.divisi||'',front:s[3],m1:s[4]||x.mandor||'',m2:x.mandor2,start:s[iStart],end:s[iEnd],close:s[iClose],
  closed:stOf(x)==='closed',by:x.updatedBy,at:x.updatedAt&&x.updatedAt.toDate?x.updatedAt.toDate():null,rows:d.rows.map(r=>({...r,units:unitsFrom(r)}))};
};
$('bXd').onclick=async()=>{
 if(busyL){toast('Daftar sedang dimuat, coba lagi sebentar');return}
 const b=$('bXd'),lb=b.querySelector('.lb'),t=lb.textContent;
 busyL=true;b.disabled=true;
 try{
  lb.textContent='Memeriksa…';await syncList(SYNC_AGE);renderList();
  const rows=listDocs.filter(passF);
  if(!rows.length){toast('Tidak ada WO untuk diexport');return}
  lb.textContent='Membuat…';
  const{exportData}=await mod('export-excel'),r=exportData({docs:rows.map(xlDoc),filename:'Data WO '+todayStr()});
  toast('Excel Data: '+r.wo+' WO, '+r.rows+' baris');
 }catch(e){alert('Gagal export Excel: '+(e.code||e.message||e))}
 finally{busyL=false;b.disabled=false;lb.textContent=t}
};

/* ---------- Laporan Rencana vs Realisasi (laporan.js) ----------
 * Semua WO dari salinan di browser (sinkron perubahan dulu bila > 1 menit); dihitung per baris aktivitas yang tanggalnya
 * di dalam rentang Dari-Sampai. Pilihan terakhir diingat (repF). */
async function loadRep(){
 show('rep');history.replaceState(null,'','#laporan');
 let f={};try{f=JSON.parse(ls('repF')||'{}')}catch(e){}
 if(!$('rFrom').value||!$('rTo').value){const t=todayStr();$('rFrom').value=f.from||t.slice(0,8)+'01';$('rTo').value=f.to||t}
 if(!('v' in $('rDept').dataset))$('rDept').dataset.v=f.dept||'';
 if(!listOk)$('rBody').textContent='Memuat data WO…';
 try{await syncList(SYNC_AGE)}catch(e){toast('Gagal memperbarui data WO: '+(e.code||e.message))}
 const sel=$('rDept'),v=sel.dataset.v||'',ds=[...new Set(listDocs.map(d=>deptOf(d.x)).filter(Boolean))].sort();
 sel.innerHTML='';[['','Semua department'],...ds.map(d=>[d,d])].forEach(([k,t])=>sel.add(new Option(t,k)));sel.value=ds.includes(v)?v:'';
 repDraw();
}
async function repDraw(){
 let f=$('rFrom').value,t=$('rTo').value;
 if(!f||!t){$('rBody').textContent='Pilih tanggal Dari dan Sampai.';return}
 if(f>t){[f,t]=[t,f];$('rFrom').value=f;$('rTo').value=t}
 $('rDept').dataset.v=$('rDept').value;ls('repF',JSON.stringify({from:f,to:t,dept:$('rDept').value}));
 const{buildReport,renderReport}=await mod('laporan');
 const nameOf=c=>{const o=ops&&c&&ops.find(o=>pk(o.code)===pk(c));return o?clean(o.desc):''};
 const oh=new Set((await ohLoad()).map(i=>pk(i.paddock)));
 renderReport($('rBody'),buildReport({docs:listDocs.map(xlDoc),from:f,to:t,dept:$('rDept').value,today:todayStr(),nameOf,oh}));
}
['rFrom','rTo','rDept'].forEach(i=>$(i).addEventListener('change',repDraw));
$('rPrint').onclick=()=>window.print();

/* ---------- Timesheet di form WO (mode Realisasi) ----------
 * Tombol "Timesheet" = upload timesheet unit (.xlsx, baris ber-CoA; dibaca timesheet.js, dipakai bersama Sandbox).
 * Tombol "Cek" di tiap baris Unit Kerja = cari baris timesheet dengan TANGGAL baris, SHIFT baris (kolom Shift timesheet,
 * atau ditebak dari Jam Awal) dan KODE UNIT yang sama. Baris shift lain ikut dicentang bila unit itu tidak direncanakan
 * di shift tersebut pada tanggal yang sama. Hasilnya bisa langsung "INPUT ke WO" atau "Edit dulu" di form Realisasi Unit.
 * Keduanya hanya mengubah form; tersimpan ke server setelah Simpan WO. */
const TSV='timesheet';
let tsCur=null;
const tsStore=async()=>(await mod(TSV)).store;
const rowDate=tr=>tr.dataset.date||startEl.value,rowShift=tr=>tr.querySelector('.sh').value;
/* Paddock: tiap baris timesheet punya "Paddock Aktual" (awalnya dari kolom Paddock timesheet, mis. "J-008" = JAGF-2-J-008 di master;
 * bila tidak ada di master = paddock rencana). Paddock Aktual = rencana -> masuk baris ini. Berbeda -> masuk baris lain dengan tanggal,
 * shift, Op Code, dan paddock yang sama; bila belum ada, dibuat baris baru paling bawah dengan Open kosong (= di luar rencana).
 * Baris timesheet yang sudah dimasukkan dicatat di unit (tsk) supaya tidak terpakai dua kali. */
const padOf=tr=>tr.querySelector('[data-k=paddock]').value.trim(),codeOf=tr=>tr.querySelector('[data-k=code]').value.trim();
const tsKey=t=>[t.date,t.uk,t.jam1,t.jam2,nk(t.pad)].join('|');
let padIdx=null;
function padRes(v){              // paddock timesheet -> nama di Master Paddock (nama persis, atau 2 bagian terakhir sama & hanya satu)
 v=String(v||'').trim();if(!v||!master)return'';
 const it=getPaddock(master,v);if(it)return it.paddock;
 if(!padIdx||padIdx.m!==master){const x=new Map();new Set(master.map(p=>p.paddock)).forEach(p=>{const k=nk(p.split('-').slice(-2).join(''));x.set(k,x.has(k)?null:p)});padIdx={m:master,x}}
 return padIdx.x.get(nk(v))||'';
}
function tsUsed(){const m=new Map();ukRows().forEach((u,k)=>getUnits(u).forEach(e=>(e.tsk||[]).forEach(x=>{if(!m.has(x))m.set(x,k)})));return m}
function tsSrc(i){const tr=opRows()[i];return{i,pad:padOf(tr),code:codeOf(tr),desc:tr.querySelector('[data-k=desc]').value.trim(),date:rowDate(tr),sh:rowShift(tr)}}
function tsDest(S,r){            // {k: indeks baris tujuan} atau {k:-1, key, pad, sh} = baris baru
 const a=r.act;
 if(!a||!S.pad||nk(a)===nk(S.pad))return{k:S.i};
 const sh=r.s||S.sh;
 const k=opRows().findIndex((t,j)=>j!==S.i&&rowDate(t)===S.date&&rowShift(t)===sh&&nk(padOf(t))===nk(a)&&nk(codeOf(t))===nk(S.code));
 return k>=0?{k}:{k:-1,key:S.date+'|'+sh+'|'+nk(a),pad:a,sh};
}
async function tsCands(i){
 const T=await mod(TSV),ts=T.store.ts,tr=opRows()[i],u=ukRows()[i];if(!ts||!tr||!u)return[];
 const S=tsSrc(i),planned=new Set(),used=tsUsed();
 opRows().forEach((t,k)=>getUnits(ukRows()[k]).forEach(e=>{if(!e.x&&e.code)planned.add(rowDate(t)+'|'+T.unitKey(e.code)+'|'+rowShift(t))}));
 return getUnits(u).map((e,k)=>({e,k})).filter(({e})=>!e.x&&(e.code||e.rcode)).map(({e,k})=>{
  const uk=T.unitKey(e.code||e.rcode);
  const rows=ts.rows.filter(t=>t.date===S.date&&t.uk===uk).map(t=>{
    const s=T.tsShift(t),r={t,s,key:tsKey(t),act:padRes(t.pad)||S.pad,mine:!s||s===S.sh||!planned.has(S.date+'|'+uk+'|'+s)};
    const at=used.get(r.key);r.used=at!=null&&at!==tsDest(S,r).k?at:-1;return r})
   .sort((a,b)=>(a.t.jam1||'99').localeCompare(b.t.jam1||'99')||a.t.r-b.t.r);
  return{e,k,rows};
 });
}
async function tsMark(){
 const ts=(await tsStore()).ts;
 $('bTs').classList.toggle('ok',!!ts);$('bTs').querySelector('.lb').textContent=ts?'Timesheet ✓':'Timesheet';
 $('bTs').title=ts?'Timesheet: '+ts.name+' ('+ts.rows.length+' baris ber-CoA). Klik untuk ganti file.':'Upload timesheet unit (.xlsx) untuk mengisi realisasi unit lewat tombol Cek di tiap baris Unit Kerja';
 for(let i=0;i<ukRows().length;i++){
  const b=ukRows()[i].querySelector('.tsck');if(!b)continue;
  if(!ts){b.textContent='Cek';b.className='tsck';continue}
  const n=(await tsCands(i)).reduce((a,c)=>a+c.rows.filter(r=>r.mine&&r.used<0).length,0);
  b.textContent='Cek\n'+n;b.className='tsck '+(n?'hit':'none');b.title=n?n+' baris timesheet cocok (tanggal, shift, unit). Klik untuk melihat & memasukkan.':'Tidak ada baris timesheet yang cocok. Klik untuk melihat detail.';
 }
}
$('bTs').onclick=()=>{tsCur=null;$('tsFile').value='';$('tsFile').click()};
$('tsFile').onchange=async()=>{
 const f=$('tsFile').files[0];if(!f)return;
 try{const T=await mod(TSV),ts=await T.loadTimesheet(f);toast(T.tsInfo(ts));await tsMark();if(tsCur!=null){const i=tsCur;tsCur=null;tsOpen(i)}}
 catch(e){toast('Gagal membaca timesheet: '+e.message)}
};
ukBody.addEventListener('click',async e=>{
 const b=e.target.closest('.tsck');if(!b)return;e.stopPropagation();
 const i=ukRows().indexOf(b.closest('tr'));if(i<0)return;
 if(!(await tsStore()).ts){tsCur=i;$('tsFile').value='';$('tsFile').click();return}
 tsOpen(i);
},true);
let tsDlg=null;   // {i, S, cands, T}
const n2=v=>String(Math.round(v*100)/100).replace('.',',');
// nilai realisasi satu unit dari baris timesheet yang dicentang (cur = isian unit tujuan, untuk Implement/Jlh yang sudah ada)
function tsVals(on,c,cur){
 if(!on.length)return null;
 const q=on.filter(r=>r.t.hasQty),hs=on.filter(r=>r.t.hasHasil);
 return{rcode:on[0].t.unit,rimpl:cur.rimpl||cur.impl||c.e.impl||'',rjlh:cur.rjlh||cur.jlh||c.e.jlh||'1',rhm:n2(q.reduce((a,r)=>a+r.t.qty,0)),rhmu:tsDlg.T.SATU((q[0]||on[0]).t.uom)||'HM',
  rout:hs.length?n2(hs.reduce((a,r)=>a+r.t.hasil,0)):'',ruom:(hs[0]&&hs[0].t.sat)||cur.ruom||'Ha',tsk:on.map(r=>r.key)};
}
const tsGk=d=>d.k>=0?'#'+d.k:d.key;
// baris yang dicentang dari satu unit, dikelompokkan per baris tujuan (baris ini lebih dulu)
function tsSplit(c){
 const S=tsDlg.S,m=new Map();
 c.rows.forEach(r=>{if(!r.on)return;const d=tsDest(S,r),k=tsGk(d);if(!m.has(k))m.set(k,{d,rows:[]});m.get(k).rows.push(r)});
 return[...m.values()].sort((a,b)=>(b.d.k===S.i)-(a.d.k===S.i));
}
const tsOut=k=>!opRows()[k].querySelector('.open').value.trim();
function tsUnitAt(k,c){            // isian unit yang akan diisi di baris k (rencana dengan unit sama, atau unit di luar rencana)
 const T=tsDlg.T,uk=T.unitKey(c.e.code||c.e.rcode),L=getUnits(ukRows()[k]);
 return L.find(x=>!x.x&&T.unitKey(x.code)===uk)||L.find(x=>x.x&&T.unitKey(x.rcode)===uk)||null;
}
async function tsOpen(i){
 const T=await mod(TSV),tr=opRows()[i];if(!tr)return;
 const cands=await tsCands(i);cands.forEach(c=>c.rows.forEach(r=>{r.on=r.mine&&r.used<0}));
 tsDlg={i,S:tsSrc(i),cands,T};
 const desc=tsDlg.S.desc,dt=tsDlg.S.date;
 $('tTitle').textContent='Baris '+(i+1)+(desc?' · '+desc:'');
 $('tSub').textContent=['Shift '+(rowShift(tr)||'-'),dt?dFull(dt):'','Paddock rencana '+(tsDlg.S.pad||'-'),T.store.ts.name].filter(Boolean).join(' · ');
 tsDraw();$('tdlg').hidden=false;$('tInput').focus();
}
function tsDraw(){
 const {cands,S}=tsDlg,B=$('tBody'),el=(t,c,x,p)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;if(p)p.appendChild(e);return e};
 B.textContent='';
 if(!cands.length)el('div','mempty','Baris ini tidak punya rencana unit. Timesheet untuk pekerjaan di luar rencana dimasukkan lewat tombol Cek di baris rencananya (isi Paddock Aktual yang berbeda).',B);
 if(master&&!$('dlTsPad')){const d=el('datalist',null,null,document.body);d.id='dlTsPad';[...new Set(master.map(p=>p.paddock))].forEach(p=>{el('option',null,null,d).value=p})}
 const nw=new Map();   // baris baru: kunci -> nomor baris yang akan dibuat
 cands.forEach(c=>tsSplit(c).forEach(({d})=>{if(d.k<0&&!nw.has(d.key))nw.set(d.key,opRows().length+nw.size+1)}));
 const where=d=>d.k===S.i?'baris '+(S.i+1)
  :d.k>=0?'baris '+(d.k+1)+(tsOut(d.k)?' (luar rencana)':'')
  :'baris baru'+(nw.has(d.key)?' '+nw.get(d.key):'')+' (luar rencana)';
 let any=false;
 cands.forEach(c=>{
  const box=el('div','tsu',null,B),hd=el('div','tsh',null,box);
  el('b',null,c.e.code||c.e.rcode,hd);if(c.e.impl)el('span','msub',' ↳ '+c.e.impl,hd);
  el('span','msub','  ·  rencana '+(c.e.est?c.e.est+' '+(c.e.estu||'HM'):'-')+((c.e.rhm||c.e.rout)?'  ·  realisasi sekarang: '+[c.e.rhm&&c.e.rhm+' '+(c.e.rhmu||'HM'),c.e.rout&&c.e.rout+' '+(c.e.ruom||'Ha')].filter(Boolean).join(' · '):''),hd);
  if(!c.rows.length){el('div','tsn','Tidak ada baris timesheet ber-CoA untuk unit ini di tanggal ini.',box);return}
  const t=el('table','mtab tst',null,box),h=el('tr',null,null,el('thead',null,null,t));
  ['','Baris','Shift','Jam','Paddock (M)','Paddock Rencana','Paddock Aktual','Keterangan (AD)','Kode Aktivitas (AF)','Operation (AI)','Jumlah (U)','UOM (V)','Hasil (W)','Satuan (X)'].forEach(x=>el('th',null,x,h));
  const tb=el('tbody',null,null,t);
  c.rows.forEach(r=>{
   const d=tsDest(S,r),x=el('tr',(r.mine?'':'oth')+(r.used>=0?' usd':''),null,tb),cb=el('input',null,null,el('td','c',null,x));cb.type='checkbox';cb.checked=r.on;cb.setAttribute('aria-label','Pakai baris '+r.t.r);
   cb.onchange=()=>{r.on=cb.checked;tsDraw()};
   el('td','c dim',String(r.t.r),x);el('td','c',r.s?r.s+(r.mine?'':' (lain)'):'-',x);el('td','c nw',(r.t.jam1||'?')+' - '+(r.t.jam2||'?'),x);el('td',null,r.t.pad||'-',x);
   el('td','pr',S.pad||'-',x);
   const pc=el('td','pa',null,x),pi=el('input',null,null,pc);pi.value=r.act;pi.setAttribute('list','dlTsPad');pi.autocomplete='off';pi.spellcheck=false;pi.setAttribute('aria-label','Paddock aktual baris '+r.t.r);
   pi.onchange=()=>{const v=pi.value.trim();r.act=padRes(v)||v;tsDraw()};
   el('div','tsd'+(d.k===S.i?'':' out'),r.used>=0?'sudah di baris '+(r.used+1):'→ '+where(d),pc);
   el('td','ket',r.t.ket||'-',x).title=[r.t.opr&&'Operator: '+r.t.opr,'CoA '+r.t.coa].filter(Boolean).join('\n');el('td','act',r.t.act||'-',x);el('td','act',r.t.op||'-',x);
   el('td','r',r.t.hasQty?nTxt(r.t.qty):'-',x);el('td','c',r.t.uom||'-',x);el('td','r',r.t.hasHasil?nTxt(r.t.hasil):'-',x);el('td','c',r.t.sat||'-',x);
  });
  const gs=tsSplit(c);
  if(!gs.length)el('div','tss','Tidak ada baris yang dicentang: realisasi unit ini tidak diubah.',box);
  gs.forEach(({d,rows})=>{
   any=true;const v=tsVals(rows,c,d.k===S.i?c.e:d.k>=0?tsUnitAt(d.k,c)||{}:{});
   const pl=d.k===S.i?'':' · '+(d.k>=0?padOf(opRows()[d.k])+' · Shift '+rowShift(opRows()[d.k]):d.pad+' · Shift '+d.sh);
   el('div','tss'+(d.k===S.i?'':' out'),'Akan diinput ke '+where(d)+pl+': '+v.rcode+' × '+v.rjlh+'  ·  '+v.rhm+' '+v.rhmu+(v.rout?'  ·  output '+v.rout+' '+v.ruom:''),box);
  });
 });
 $('tInput').disabled=$('tEdit').disabled=!any;
 $('tHint').textContent=any?'Belum tersimpan ke server sampai Anda klik Simpan WO.':'Centang baris timesheet yang mau dipakai.';
}
// isi WO: baris lain / baris baru diisi langsung (seperti Simpan di form Realisasi Unit); baris ini diisi langsung (INPUT) atau dibuka di form (Edit dulu)
function tsApply(edit){
 const {i,S,cands,T}=tsDlg,parts=new Map(),done=[],ks=[];let src=null;
 cands.forEach(c=>tsSplit(c).forEach(({d,rows})=>{const g=tsGk(d);if(!parts.has(g))parts.set(g,{d,list:[]});parts.get(g).list.push({c,rows})}));
 parts.forEach(p=>{
  if(p.d.k===i){src=p;return}
  let k=p.d.k;
  if(k<0){
   if(opRows().length>=MAXR){alert('Maksimal '+MAXR+' baris: baris di luar rencana untuk paddock '+p.d.pad+' tidak dibuat.');return}
   const o=mkRow({code:S.code,desc:S.desc,paddock:p.d.pad,shift:p.d.sh,date:S.date});renum();sync();resolvePad(o);calc();lock();
   k=opRows().indexOf(o);done.push('baris baru '+(k+1)+' (luar rencana)');
  }else done.push('baris '+(k+1)+(tsOut(k)?' (luar rencana)':''));
  uOpen(k,'real');const L=uCur.list;
  p.list.forEach(({c,rows})=>{
   const uk=T.unitKey(c.e.code||c.e.rcode);
   let e=L.find(x=>!x.x&&T.unitKey(x.code)===uk)||L.find(x=>x.x&&T.unitKey(x.rcode)===uk);
   if(!e){e=Object.assign(UE(),{x:true});L.push(e)}
   Object.assign(e,tsVals(rows,c,e));
  });
  $('uOk').click();ks.push(k);
 });
 if(src){
  uOpen(i,'real');src.list.forEach(({c,rows})=>{const e=uCur.list[c.k];if(e)Object.assign(e,tsVals(rows,c,e))});
  if(edit)uDraw();else $('uOk').click();
  done.unshift('baris '+(i+1));
 }else if(edit&&ks.length){uOpen(ks[0],'real')}
 return done;
}
const tsHide=()=>{$('tdlg').hidden=true};
$('tX').onclick=$('tCancel').onclick=()=>{tsHide();tsDlg=null};
$('tInput').onclick=()=>{
 tsHide();const done=tsApply(false);tsDlg=null;tsMark();
 toast('Realisasi dari timesheet diisi ke '+done.join(', ')+'. Klik Simpan untuk menyimpan WO.');
};
$('tEdit').onclick=()=>{tsHide();const done=tsApply(true);tsDlg=null;tsMark();if(done.length>1)toast('Juga diisi: '+done.slice(1).join(', ')+'. Klik Simpan untuk menyimpan WO.')};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('tdlg').hidden){tsHide();tsDlg=null}});

/* ---------- Sandbox (admin, sandbox.js): percobaan input realisasi dari BKM & timesheet ----------
 * Sekarang: pilih WO -> tampilkan rencana unit (tanggal, shift, unit, implement, rencana HM/KM/Rit). Belum menyimpan apa pun. */
let sbAt=-1,sbHits=[],sbLbl='';
async function loadSbx(){
 show('sbx');history.replaceState(null,'','#sandbox');
 const admin=me&&me.role==='admin';$('sbQ').closest('.sb-pick').hidden=$('sbTabs').hidden=!admin;
 if(!admin){$('sbBkm').hidden=true;$('sbTs').hidden=false;$('sbBody').textContent='Sandbox hanya untuk admin.';return}
 sbTab(ls('sbxTab')==='ts'?'ts':'bkm');
}
/* Incursion (Sandbox › Cek BKM › Olah): data BKM dimasukkan ke realisasi WO lewat form WO, lalu disimpan seperti Simpan biasa
 * (tercatat di Riwayat). P: [{row: indeks baris | -1 (baris baru: iso, sh, pad, code, desc), sig, uom, close, units}].
 * Bila baris WO berubah sejak preview (sig beda), pengiriman dibatalkan tanpa menulis apa pun. */
async function bkmSend(id,P,sigOf){
 if(!okLeave())return false;
 try{await syncList()}catch(e){}
 const d=listDocs.find(r=>r.id===id);
 if(!d){alert('WO tidak ditemukan (sudah dihapus / dipindah ke Approval).');return false}
 if(stOf(d.x)==='closed'){alert('WO sudah di-close: tidak bisa diisi.');return false}
 const X=xlDoc(d),bad=P.filter(p=>p.row>=0&&(!X.rows[p.row]||sigOf(X.rows[p.row])!==p.sig));
 if(bad.length){alert('WO '+(X.no||'')+' berubah sejak preview (baris '+bad.map(p=>p.row+1).join(', ')+'). Buka preview lagi supaya data terbaru yang dipakai. Tidak ada yang dikirim.');return false}
 openWO(id,d.x,'real',true);show('formv');
 if(cur.mode!=='real'){alert('Tidak bisa mengisi realisasi WO ini.');return false}
 let skip=0;
 P.forEach(p=>{
  let i=p.row;
  if(i<0){if(opRows().length>=MAXR){skip++;return}const o=mkRow({code:p.code,desc:p.desc,paddock:p.pad,shift:p.sh||'1',date:p.iso});renum();sync();resolvePad(o);lock();i=opRows().indexOf(o)}
  const tr=opRows()[i],u=ukRows()[i];if(!tr||!u){skip++;return}
  tr.querySelector('[data-k=uom]').value=p.uom||'';
  tr.querySelector('.close').value=p.close||'';
  setUnits(u,p.units.map(x=>Object.assign(UE(),x)));
 });
 calcUK();calc();
 const err=validate();if(err){alert(err+'\n\nData BKM sudah dimasukkan ke form tapi belum disimpan.');return false}
 const ok=await save('open');
 if(ok){listPut(lastSaved.id,{...(listDocs.find(z=>z.id===lastSaved.id)||{}).x,...lastSaved.x});toast('Data BKM terkirim ke WO '+(X.no||'')+(skip?' ('+skip+' baris dilewati: maks '+MAXR+' baris)':'')+'. Tercatat di Riwayat.')}
 return ok;
}
// tab Sandbox: Cek BKM (bkm.js, hanya baca file Excel) | Timesheet & Salinan WO (sandbox.js)
function sbTab(t){
 ls('sbxTab',t);$('sbTabs').querySelectorAll('button').forEach(b=>{const on=b.dataset.t===t;b.classList.toggle('on',on);b.setAttribute('aria-selected',String(on))});
 $('sbBkm').hidden=t!=='bkm';$('sbTs').hidden=t!=='ts';
 if(t==='bkm')mod('bkm').then(m=>m.renderBkm($('sbBkm'),toast,{list:async()=>{try{await syncList(listOk?SYNC_AGE:0)}catch(e){}return listDocs.map(xlDoc)},send:bkmSend,back:()=>loadSbx()}),e=>{$('sbBkm').textContent='Gagal memuat Cek BKM: '+e.message});
 else sbTsLoad();
}
$('sbTabs').addEventListener('click',e=>{const b=e.target.closest('button[data-t]');if(b)sbTab(b.dataset.t)});
async function sbTsLoad(){
 if(!listOk)$('sbBody').textContent='Memuat data WO…';
 try{await syncList(SYNC_AGE)}catch(e){toast('Gagal memperbarui data WO: '+(e.code||e.message))}
 const id=ls('sbxWO'),d=id&&listDocs.find(r=>r.id===id);
 if(d)sbPick(d);else{$('sbBody').textContent='';$('sbQ').value='';$('sbQ').focus()}
}
const sbLabel=x=>(x.no||'(tanpa nomor)')+(descsOf(x).length?' - '+shortDesc(descsOf(x)):'');
async function sbPick(d){
 sbClose();ls('sbxWO',d.id);$('sbQ').value=sbLbl=sbLabel(d.x);
 const{renderSandbox}=await mod('sandbox');renderSandbox($('sbBody'),xlDoc(d));
}
function sbClose(){if(!$('sbList').hidden)removeEventListener('scroll',sbPos,true);$('sbList').hidden=true;$('sbQ').setAttribute('aria-expanded','false');sbAt=-1}
function sbFind(){
 const v=$('sbQ').value,q=(v===sbLbl?'':v).trim().toLowerCase(),L=$('sbList');   // fokus ulang pada WO terpilih = tampilkan semua
 sbHits=listDocs.filter(d=>!q||q.split(/\s+/).every(t=>hay(d.x).includes(t))).sort((a,b)=>startOfDoc(b.x).localeCompare(startOfDoc(a.x))).slice(0,40);
 L.textContent='';sbAt=-1;
 if(!sbHits.length){const e=document.createElement('div');e.className='sb-none';e.textContent='Tidak ada WO yang cocok.';L.appendChild(e)}
 sbHits.forEach((d,i)=>{const e=document.createElement('div');e.className='sb-it';e.id='sbIt'+i;e.setAttribute('role','option');
  const b=document.createElement('b'),j=document.createElement('span'),t=document.createElement('span');
  b.textContent=d.x.no||'(tanpa nomor)';j.textContent=shortDesc(descsOf(d.x))||'-';t.textContent=dFull(startOfDoc(d.x))||'-';t.className='dim';
  e.append(b,j,t);e.onmousedown=ev=>{ev.preventDefault();sbPick(d)};L.appendChild(e)});
 if(L.hidden)addEventListener('scroll',sbPos,true);
 L.hidden=false;$('sbQ').setAttribute('aria-expanded','true');sbPos();
}
// daftar pilihan menempel ke layar (position:fixed) supaya tidak terpotong kotak halaman yang bisa digeser
function sbPos(){const L=$('sbList');if(L.hidden)return;const r=$('sbQ').getBoundingClientRect(),below=innerHeight-r.bottom-12,up=below<180&&r.top>below;
 L.style.left=Math.max(8,r.left)+'px';L.style.width=(innerWidth<600?r.width:Math.min(680,innerWidth-Math.max(8,r.left)-8))+'px';
 L.style.maxHeight=Math.min(330,(up?r.top-12:below))+'px';L.style.top=up?'':(r.bottom+4)+'px';L.style.bottom=up?(innerHeight-r.top+4)+'px':''}
addEventListener('resize',sbPos);
function sbMove(k){const it=[...$('sbList').querySelectorAll('.sb-it')];if(!it.length)return;sbAt=(sbAt+k+it.length)%it.length;
 it.forEach((e,i)=>{e.classList.toggle('on',i===sbAt);e.setAttribute('aria-selected',String(i===sbAt))});it[sbAt].scrollIntoView({block:'nearest'});$('sbQ').setAttribute('aria-activedescendant',it[sbAt].id)}
$('sbQ').addEventListener('input',sbFind);$('sbQ').addEventListener('focus',()=>{$('sbQ').select();sbFind()});$('sbQ').addEventListener('blur',()=>setTimeout(sbClose,120));$('sbQ').addEventListener('click',()=>{if($('sbList').hidden)sbFind()});
$('sbQ').addEventListener('keydown',e=>{
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if($('sbList').hidden)sbFind();sbMove(e.key==='ArrowDown'?1:-1)}
 else if(e.key==='Enter'){e.preventDefault();const d=sbHits[sbAt>=0?sbAt:0];if(d&&!$('sbList').hidden)sbPick(d)}
 else if(e.key==='Escape')sbClose();
});

/* ---------- Compile WO (compile.js): pilih beberapa WO -> tab baru berisi lembar rekap + lembar tiap WO, siap cetak / PDF ----------
 * Lembar WO = salinan statis form WO (diisi lewat apply() dalam mode lihat, lalu nilai input dibekukan). Tanpa BPPB/BPPS. 0 read
 * (memakai salinan daftar WO di browser). */
const cSel=new Set();
const cMatch=x=>{const q=$('cQ').value.trim().toLowerCase(),dp=$('cDept').value;return(!dp||deptOf(x)===dp)&&(!q||q.split(/\s+/).every(t=>hay(x).includes(t)))};
function cDraw(){
 const tb=$('cList'),rows=listDocs.filter(d=>cMatch(d.x)).sort((a,b)=>startOfDoc(b.x).localeCompare(startOfDoc(a.x))||String(a.x.no||'').localeCompare(String(b.x.no||''),undefined,{numeric:true}));
 tb.textContent='';
 if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.className='empty';td.textContent=listDocs.length?'Tidak ada WO yang cocok.':'Belum ada Work Order.';tr.appendChild(td);tb.appendChild(tr)}
 rows.forEach(({id,x})=>{
  const tr=document.createElement('tr'),cb=document.createElement('input'),td=t=>{const c=document.createElement('td');if(t!=null)c.textContent=t;tr.appendChild(c);return c};
  cb.type='checkbox';cb.checked=cSel.has(id);cb.setAttribute('aria-label','Pilih '+(x.no||''));td().appendChild(cb);
  const c=td(),b=document.createElement('b');b.textContent=x.no||'(tanpa nomor)';c.appendChild(b);const ds=descsOf(x);if(ds.length)c.append(' - '+shortDesc(ds));
  td(dFull(startOfDoc(x))||'-');td(x.mandor||'-');td(stOf(x)==='closed'?'Closed':'Open').className='dim';
  const set=v=>{if(v)cSel.add(id);else cSel.delete(id);cb.checked=v;tr.classList.toggle('on',v);cCount()};
  tr.classList.toggle('on',cb.checked);cb.onchange=()=>set(cb.checked);tr.onclick=e=>{if(e.target!==cb)set(!cb.checked)};
  tb.appendChild(tr);
 });
 cCount();
}
function cCount(){
 const vis=listDocs.filter(d=>cMatch(d.x)),n=cSel.size,on=vis.filter(d=>cSel.has(d.id)).length;
 $('cAll').checked=!!vis.length&&on===vis.length;$('cAll').indeterminate=on>0&&on<vis.length;
 $('cCount').textContent=n?n+' WO dipilih':'Belum ada WO dipilih';$('cGo').disabled=!n;$('cGo').textContent=CM[cMode].b+(n?' '+n+' WO':'');
}
const cHide=()=>{$('cdlg').hidden=true};
/* ---------- Impor Excel: baris Operation + unit + material dari template-wo.xlsx (mode rencana; 0 read/write Firestore) ----------
 * File dibaca impor-wo.js, dicek di sini terhadap master (Op Code per Department, paddock / lokasi overhead, Forecast), dipratinjau,
 * lalu ditambahkan di bawah baris yang sudah terisi. Desc dari master Op Code, Luas Area dari master paddock (padRefresh),
 * Total Kebutuhan material dihitung form (dosis x Open). Forecast kosong diisi dari tanggal paling awal / akhir. */
let imOps=null;
const imHide=()=>{$('imdlg').hidden=true};
const imLuas=pd=>pd.ts?luasFor(pd,basis()):pd.luas;   // luas yang akan tampil di form (sama dengan padLock)
const rowHas=r=>['code','desc','paddock','hk','open','close','uom'].some(k=>hasV(r[k]))||(r.units||[]).length||(r.mats||[]).length;
function imCheck(o){
 const p=[],w=[],st=startEl.value,en=endEl.value,it=ops&&o.code?getOpByCode(ops,o.code):null,pd=master&&o.pad?getPaddock(master,o.pad):null;
 if(!o.date)p.push(hasV(o.tglRaw)?'Tanggal "'+o.tglRaw+'" tidak terbaca':'Tanggal kosong');
 else if((st&&o.date<st)||(en&&o.date>en))w.push('tanggal di luar Forecast');
 if(!o.code)p.push('Op Code kosong');else if(ops&&!it)p.push('Op Code tidak ada di master');else if(it&&deptOn()&&it.dept&&it.dept!==deptVal())w.push('Op Code milik '+it.dept);
 if(!o.pad)p.push('Paddock kosong');else if(master&&!pd)p.push('Paddock tidak ada di master');
 if(!(nf(o.area)>0))p.push('Rencana Area kosong');else if(pd&&!pd.oh&&nf(imLuas(pd))>0&&nf(o.area)>nf(imLuas(pd)))w.push('Rencana Area lebih besar dari luas paddock ('+nTxt(nf(imLuas(pd)))+' Ha)');
 if(!o.shift)w.push('Shift kosong');
 return{p,w,it,pd};
}
function imShow(R,name){
 imOps=R.ops;$('imName').textContent=name;
 const esc=x=>String(x==null?'':x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 let bad=0,warn=0;
 const rows=R.ops.map((o,i)=>{
  const c=imCheck(o);if(c.p.length)bad++;else if(c.w.length)warn++;
  const u=o.units.map(x=>esc([x.code,x.impl&&'+ '+x.impl,x.jlh&&nf(x.jlh)>1?'\u00d7'+x.jlh:'',x.est&&x.est+' '+x.estu].filter(Boolean).join(' '))).join('<br>');
  const m=o.mats.map(x=>esc([x.mat,x.dosis&&x.dosis+(x.sat?' '+x.sat:'')+'/Ha'].filter(Boolean).join(' '))).join('<br>');
  return '<tr class="'+(c.p.length?'im-bad':c.w.length?'im-warn':'')+'"><td class="c">'+esc(o.row)+'</td><td class="c">'+esc(o.date?dShort(o.date):o.tglRaw)+'</td><td class="c">'+esc(o.shift)+'</td><td><b>'+esc(o.code)+'</b>'+(c.it?'<span>'+esc(clean(c.it.desc))+'</span>':'')+'</td><td>'+esc(o.pad)+(c.pd?'<span>'+(c.pd.oh?'lokasi overhead':esc(nTxt(nf(imLuas(c.pd))))+' Ha')+'</span>':'')+'</td><td class="c">'+esc(o.hk)+'</td><td class="c">'+esc(o.area)+'</td><td>'+(u||'\u2013')+'</td><td>'+(m||'\u2013')+'</td><td>'+(c.p.length||c.w.length?esc([...c.p,...c.w].join('; ')):'OK')+'</td></tr>';
 }).join('');
 const keep=collect().rows.filter(rowHas).length;
 $('imPrev').innerHTML=(R.notes.length?'<p class="im-note">'+R.notes.map(esc).join('<br>')+'</p>':'')+(R.ops.length?'<table class="im-tab"><thead><tr><th>Baris Excel</th><th>Tanggal</th><th>Shift</th><th>Op Code / Desc</th><th>Paddock</th><th>HK</th><th>Area (Ha)</th><th>Unit</th><th>Material (dosis)</th><th>Cek</th></tr></thead><tbody>'+rows+'</tbody></table>':'<p class="im-note">Tidak ada baris data di file.</p>');
 $('imCount').textContent=R.ops.length?R.ops.length+' baris Operation, '+R.ops.reduce((a,o)=>a+o.units.length,0)+' unit, '+R.ops.reduce((a,o)=>a+o.mats.length,0)+' material'+(bad?' \u00b7 '+bad+' bermasalah (merah)':'')+(warn?' \u00b7 '+warn+' perlu dicek (kuning)':'')+(keep?' \u00b7 ditambahkan di bawah '+keep+' baris yang sudah ada':''):'Tidak ada data';
 $('imGo').disabled=!R.ops.length;
}
$('bImp').onclick=()=>{imOps=null;$('imFile').value='';$('imName').textContent='';$('imPrev').textContent='';$('imCount').textContent='Belum ada file dipilih';$('imGo').disabled=true;$('imdlg').hidden=false};
$('imFile').onchange=async()=>{
 const f=$('imFile').files[0];if(!f)return;
 try{const {readWO}=await mod('impor-wo');imShow(await readWO(f),f.name)}
 catch(e){imOps=null;$('imGo').disabled=true;$('imPrev').innerHTML='';$('imCount').textContent='File tidak bisa dibaca: '+(e.message||e)}
};
$('imGo').onclick=()=>{
 if(!imOps||!imOps.length)return;
 const bad=imOps.filter(o=>imCheck(o).p.length).length;
 if(bad&&!confirm(bad+' baris bermasalah (ditandai merah). Tetap dimasukkan? Baris itu bisa diperbaiki di form sebelum disimpan.'))return;
 const d=snap(),ds=imOps.map(o=>o.date).filter(Boolean).sort();
 if(!d.s[5]&&ds.length)d.s[5]=ds[0];if(!d.s[6]&&ds.length)d.s[6]=ds[ds.length-1];
 d.rows=[...d.rows.filter(rowHas),...imOps.map(o=>{const it=ops&&o.code?getOpByCode(ops,o.code):null;
  return{code:it?it.code:o.code,desc:it?it.desc:'',paddock:o.pad,luas:'',hk:o.hk,uom:'',open:o.area,close:'',shift:o.shift,date:o.date,note:'',units:o.units,mats:o.mats.map(m=>({...m,keb:''}))}})];
 apply(d);padRefresh();calc();imHide();
 toast(imOps.length+' baris Operation dimasukkan dari Excel. Periksa lalu Simpan.');
};
$('imX').onclick=imHide;$('imCancel').onclick=imHide;$('imdlg').addEventListener('mousedown',e=>{if(e.target===$('imdlg'))imHide()});

/* tombol Compile WO: pilih dulu Compile WO (dokumen cetak) atau See Multiple Summary (laman multi-summary.html), lalu pilih WO-nya */
let cMode='cmp';
const CM={cmp:{k:'Compile WO',t:'Pilih Work Order yang digabung',s:'Hasilnya satu dokumen: lembar 1 rekap, lembar berikutnya tiap WO (tanpa BPPB/BPPS), urut menurut Forecast Start lalu No WO.',b:'Compile'},
 sum:{k:'See Multiple Summary',t:'Pilih Work Order untuk Multiple Summary',s:'Rencana WO terpilih ditampilkan dalam timeline ke samping (baris = WO, kolom = tanggal) di laman tersendiri.',b:'Lihat Summary'}};
$('bCmp').onclick=()=>{if(!okLeave())return;$('cpk').hidden=false;$('cpk').querySelector('.cpk-o').focus()};
const cpkHide=()=>{$('cpk').hidden=true};
$('cpk').querySelectorAll('.cpk-o').forEach(b=>{b.onclick=()=>{cpkHide();cOpen(b.dataset.m)}});
$('cpkX').onclick=cpkHide;$('cpk').addEventListener('mousedown',e=>{if(e.target===$('cpk'))cpkHide()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('cpk').hidden)cpkHide()});
async function cOpen(m){
 cMode=m;const c=CM[m];$('cKind').textContent=c.k;$('cTitle').textContent=c.t;$('cSub').textContent=c.s;
 try{await syncList(SYNC_AGE)}catch(e){if(!listDocs.length){toast('Gagal memuat daftar WO: '+(e.code||e.message));return}}
 const sel=$('cDept'),v=sel.value,ds=[...new Set(listDocs.map(d=>deptOf(d.x)).filter(Boolean))].sort();
 sel.textContent='';[['','Semua department'],...ds.map(d=>[d,d])].forEach(([k,t])=>sel.add(new Option(t,k)));sel.value=ds.includes(v)?v:'';
 [...cSel].forEach(id=>{if(!listDocs.some(d=>d.id===id))cSel.delete(id)});
 cDraw();$('cdlg').hidden=false;$('cQ').focus();
};
$('cQ').addEventListener('input',cDraw);$('cDept').addEventListener('change',cDraw);
$('cAll').onchange=()=>{const v=$('cAll').checked;listDocs.filter(d=>cMatch(d.x)).forEach(d=>v?cSel.add(d.id):cSel.delete(d.id));cDraw()};
$('cX').onclick=$('cCancel').onclick=cHide;
$('cdlg').addEventListener('mousedown',e=>{if(e.target===$('cdlg'))cHide()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('cdlg').hidden)cHide()});
// salinan statis lembar WO yang sedang terisi di form (nilai input dibekukan ke atribut, tombol & elemen tersembunyi dibuang)
function paperSnap(){
 const p=paper.cloneNode(true),src=paper.querySelectorAll('input,select,textarea'),dst=p.querySelectorAll('input,select,textarea');
 src.forEach((e,i)=>{const c=dst[i];
  if(e.tagName==='SELECT')[...c.options].forEach((o,j)=>j===e.selectedIndex?o.setAttribute('selected',''):o.removeAttribute('selected'));
  else if(e.tagName==='TEXTAREA'){const d=document.createElement('div');d.className=e.className;d.style.whiteSpace='pre-wrap';d.textContent=e.value;c.replaceWith(d);return}
  else if(e.type==='checkbox'||e.type==='radio')e.checked?c.setAttribute('checked',''):c.removeAttribute('checked');
  else{c.setAttribute('value',e.value);if(e.type==='date'&&!e.value)c.type='text'}   // tanggal kosong: tanpa tulisan mm/dd/yyyy
  c.removeAttribute('disabled');c.setAttribute('readonly','');
 });
 p.classList.remove('on','real');p.classList.add('ro');
 p.querySelectorAll('button,[hidden],datalist,script,.ctl').forEach(e=>e.remove());   // .ctl = baris Tambah/Hapus Baris
 return p.outerHTML;
}
// WO terpilih, urut Forecast Start lalu No WO (urutan cetak / baris timeline)
const cPicked=()=>listDocs.filter(d=>cSel.has(d.id)).map(d=>({d,X:xlDoc(d)}))
 .sort((a,b)=>String(a.X.start||'').localeCompare(String(b.X.start||''))||String(a.X.no).localeCompare(String(b.X.no),undefined,{numeric:true}));
// See Multiple Summary: data WO terpilih dikirim lewat sessionStorage (ikut tersalin ke tab baru), laman dibuka di tab baru; 0 read Firestore
function msumGo(){
 const sel=cPicked(),docs=sel.map(({X})=>({...X,rows:X.rows.map(r=>({...r,mats:matsFrom(r)}))}));
 try{sessionStorage.setItem('msumData',JSON.stringify({t:Date.now(),docs}))}catch(e){toast('Data WO terpilih terlalu besar untuk dibuka. Pilih lebih sedikit WO.');return}
 const w=window.open('multi-summary.html','_blank');
 if(!w){toast('Tab baru diblokir browser. Izinkan pop-up untuk situs ini lalu klik lagi.');return}
 cHide();toast(sel.length+' WO dibuka di Multiple Summary (tab baru)');
}
$('cGo').onclick=async()=>{
 if(cMode==='sum'){msumGo();return}
 const w=window.open('','_blank');                                // dibuka langsung saat klik supaya tidak diblokir browser
 if(!w){toast('Tab baru diblokir browser. Izinkan pop-up untuk situs ini lalu klik lagi.');return}
 w.document.write('<!doctype html><title>Menyusun Work Order...</title><p style="font:15px Arial;text-align:center;margin-top:60px">Menyusun Work Order...</p>');
 cHide();
 const sel=cPicked();
 const wasForm=!$('formv').hidden,prev=cur,pages=[];
 try{
  const{buildDoc}=await mod('compile');
  for(const {d} of sel){cur={id:d.id,status:stOf(d.x),mode:'view'};apply(norm(d.x));pages.push(paperSnap())}
  const base=new URL('.',location.href).href,css=new URL(document.querySelector('link[href^="wo.css"]').getAttribute('href'),location.href).href;
  let t='';try{t=localStorage.getItem('cmpT')||''}catch(e){}
  const html=buildDoc({docs:sel.map(o=>o.X),pages,base,css,title:t});
  w.document.open();w.document.write(html);w.document.close();
  toast(sel.length+' WO dikompilasi di tab baru');
 }catch(e){try{w.document.body.textContent='Gagal menyusun: '+e.message}catch(x){}toast('Gagal compile: '+e.message)}
 finally{cur=prev;setBase();if(wasForm)loadList()}
};

/* Kirim ke OneDrive (admin): SEMUA WO (bukan hanya yang terfilter) -> "GPA Work Order/Data WO.xlsx" di OneDrive akun Microsoft
 * yang login (ditimpa), lalu file itu terbuka di tab baru. Tab dibuka langsung saat klik supaya tidak diblokir browser. */
$('bOd').onclick=()=>{
 if(busyL){toast('Daftar sedang dimuat, coba lagi sebentar');return}
 let J;try{J=startJob()}catch(e){toast(e.message);return}
 const b=$('bOd'),lb=b.querySelector('.lb'),t=lb.textContent;busyL=true;b.disabled=true;lb.textContent='Mengirim…';
 (async()=>{
  try{
   await syncList(SYNC_AGE);renderList();
   if(!listDocs.length)throw new Error('Belum ada WO untuk dikirim.');
   const{exportData}=await mod('export-excel');let r;
   await sendToOneDrive(J,()=>(r=exportData({docs:listDocs.map(xlDoc),noSave:true})).blob);
   toast('Terkirim ke OneDrive: '+r.wo+' WO, '+r.rows+' baris');
  }catch(e){J.say({err:e.message});toast('Gagal kirim ke OneDrive: '+e.message)}
  finally{busyL=false;b.disabled=false;lb.textContent=t}
 })();
};

/* Setelah simpan / close / hapus: perbarui daftar di memori saja (0 read). Dulu memuat ulang 25 dokumen setiap kali. */
function listPut(id,x,stay){                          // stay: tetap di form (setelah Simpan)
 if(!listOk){if(!stay)loadList();return}             // daftar belum pernah dimuat di sesi ini
 const i=listDocs.findIndex(d=>d.id===id);if(i>=0)listDocs.splice(i,1);
 listDocs.unshift({id:id,x:{...x,updatedAt:Timestamp.now()}});persistList();   // sinkron berikutnya mengambil versi server (1 read)
 if(stay)return;
 $('lmsg').textContent='';show('list');renderList();
}
function openWO(id,x,want,skipDraft){   // want kosong (klik baris) = mode lihat; 'real' = Input Realisasi; draft: mode draft
 const st=stOf(x),can=st!=='closed'&&isR('mandor');
 cur={id:id,status:st,can:can,mode:can&&want?want:'view'};
 apply(norm(x));ui();setBase();
 if(skipDraft||cur.mode==='view')return;
 const it=dMine().find(z=>z.k===id);       // ada draft lama untuk WO ini (mis. sesi terputus)?
 if(it&&confirm('Ada draft yang belum tersimpan untuk WO ini ('+dTime(it.r)+').\nOK = lanjutkan draft.\nBatal = buka versi server (draft lama diganti bila Anda mulai mengubah).'))useDraft(it.r);
}
async function closeWO(id,x){
 const has=rowsOfDoc(x).some(r=>String(r.close||'').trim());
 if(!confirm((has?'':'Belum ada realisasi (kolom Close) yang diisi.\n')+'Close WO '+(x.no||'')+'?\nSetelah di-close, WO tidak bisa diubah.'))return;
 const u={status:'closed',approval:'pending',closedAt:serverTimestamp(),closedBy:me.nama||me.uid,updatedAt:serverTimestamp(),updatedBy:me.nama||me.uid};
 const d=norm(x);                                   // WO format lama sekaligus dimigrasi ke v3
 if(d){const s=d.s.slice();while(s.length<=iClose)s.push(null);if(!s[iClose])s[iClose]=todayStr();Object.assign(u,{v:3,s:s,rows:d.rows,f:deleteField()})}
 try{
  const A=await auditMod(),bt=writeBatch(db);
  bt.set(doc(db,'workOrders',id),u,{merge:true});
  bt.set(logRef(),logEntry('CLOSE',id,x.no,'Close dari Daftar WO \u00b7 '+(A?A.describe(d?{...x,s:d.s,rows:d.rows}:x,iStart):''),null));
  await bt.commit();
  ls('woStatsT',null);toast('WO di-close');const nx={...x,status:'closed',approval:'pending',closedBy:u.closedBy,updatedBy:u.updatedBy};if(d){nx.v=3;nx.s=u.s;nx.rows=u.rows;delete nx.f}listPut(id,nx)
 }catch(e){msg(e)}
}
async function delWO(id,x){
 if(!confirm('Hapus WO '+(x.no||'')+'?\nWO dipindahkan ke menu Approval: admin masih bisa memulihkannya, atau menghapus permanen di sana.'))return;
 try{
  const ref=doc(db,'workOrders',id),sn=await getDoc(ref);                       // ambil isi terbaru (1 read) supaya salinan di trash tidak basi
  if(!sn.exists()){toast('WO sudah tidak ada di server');listDocs=listDocs.filter(r=>r.id!==id);persistList();renderList();return}
  const cx=sn.data(),A=await auditMod(),d=norm(cx),bt=writeBatch(db);
  bt.set(doc(db,'trash',id),{...cx,delAt:serverTimestamp(),delBy:me.nama||me.uid,delUid:me.uid});
  bt.delete(ref);
  bt.set(logRef(),logEntry('HAPUS',id,cx.no,'Hapus WO (dipindah ke Approval) \u00b7 '+(A?A.describe(d?{...cx,s:d.s,rows:d.rows}:cx,iStart):'')+' \u00b7 status '+stOf(cx),null));
  await bt.commit();
  ls('woStatsT',null);toast('WO dipindah ke Approval');listDocs=listDocs.filter(r=>r.id!==id);persistList();$('lmsg').textContent=listDocs.length?'':'Belum ada Work Order.';renderList()
 }catch(e){msg(e)}
}
$('bNew').onclick=()=>{
 if(!okLeave())return;
 const nd=dMine().find(x=>x.k==='new');
 if(nd&&confirm('Ada draft WO baru yang belum tersimpan ('+dTime(nd.r)+').\nOK = lanjutkan draft itu.\nBatal = buat WO kosong (draft lama diganti bila Anda mulai mengisi).')){newBlank();useDraft(nd.r);return}
 newBlank();startEl.focus();
};
/* ---------- Timeline & Export Excel ---------- */
const tlModel=async()=>{const{buildTimeline}=await mod('timeline');return buildTimeline({start:startEl.value,end:endEl.value,rows:collect().rows,today:todayStr()})};
const tlTitle=()=>{const no=(S()[0].value||'').trim(),ds=[...new Set(opRows().map(tr=>tr.querySelector('[data-k=desc]').value.trim()).filter(Boolean))];return [no,ds.join(' + ')].filter(Boolean).join(' - ')};
let csSet=null;
async function csDraw(){
 const{renderCosting,buildCosting,mergeCosting}=await mod('costing');
 if(!csSet){try{const d=await getDoc(doc(db,'config','costing'));csSet=mergeCosting(d.exists()?d.data():null)}catch(e){csSet=mergeCosting(null)}}
 renderCosting($('csp'),buildCosting({rows:collect().rows,settings:csSet,today:todayStr(),start:startEl.value}),{title:tlTitle()},{
  settings:csSet,canEdit:!!me&&me.role==='admin',
  onSave:async ns=>{await setDoc(doc(db,'config','costing'),{...ns,updatedAt:Date.now(),updatedBy:(me&&(me.nama||me.uid))||''});csSet=ns;csDraw()}
 });
}
let curTab='wo';   // tab: Work Order (timeline & summary rencana/realisasi sudah ada di dalamnya) dan Costing
async function tab(t){
 curTab=t;petaSheet();tkDraw();
 $('csv').hidden=t!=='cs';paper.parentElement.hidden=t!=='wo';
 [['wo','tWo'],['cs','tCs']].forEach(([k,id])=>$(id).classList.toggle('on',k===t));
 try{
  if(t==='cs')await csDraw();
 }catch(e){toast('Gagal memuat tab: '+(e.message||e))}
}
$('tWo').onclick=()=>tab('wo');$('tCs').onclick=()=>tab('cs');
$('bXls').onclick=async()=>{
 try{const[{exportWorkbook},tl]=await Promise.all([mod('export-excel'),tlModel()]);exportWorkbook({root:paper,timeline:tl,tlInfo:{title:tlTitle()},filename:tlTitle()||'Work Order'})}
 catch(e){alert('Gagal export Excel: '+(e.message||e))}
};
function ui(){show('formv');tab('wo');uiMode();window.scrollTo(0,0)}
// tampilan yang bergantung mode (lihat / rencana / realisasi): kunci isian, label, tombol, jendela Edit/Simpan
function uiMode(){
 lock();
 const mn={plan:'Perencanaan',real:'Realisasi',view:'Lihat saja'}[cur.mode];
 {const sb=$('stat'),pill=(t,c)=>{const s=document.createElement('span');s.className='pill '+c;s.textContent=t;sb.appendChild(s)};sb.textContent='';pill(cur.id?cur.status.toUpperCase():'WO BARU',!cur.id?'new':cur.status==='closed'?'closed':'open');pill('Mode: '+mn,'mode')}
 $('bTs').hidden=cur.mode!=='real';if(cur.mode==='real')tsMark();
 $('bImp').hidden=cur.mode!=='plan';
 $('bHist').hidden=!(me.role==='admin'&&cur.id);
 $('bClose').hidden=!(cur.mode!=='view'&&cur.id);
 $('sepC').hidden=$('bClose').hidden;
 nwMode();fwDraw();
}
function setMode(m){cur.mode=m;uiMode();srLater()}
/* ---------- jendela mengambang (kiri atas; layar sempit: kiri bawah): mode + Edit/Batal + Simpan ----------
 * Klik WO di daftar = mode lihat. Edit = ubah rencana; Batal = buang perubahan, kembali ke mode lihat.
 * Input Realisasi & WO Baru langsung bisa diisi. Setelah Simpan tetap di WO ini dalam mode lihat. */
function fwDraw(){
 const v=cur.mode==='view',nw=!cur.id,ed=$('bEdit'),sv=$('bSave');
 $('fw').dataset.m=nw?'new':cur.mode;
 $('fwMode').textContent=nw?'WO baru':v?'Mode lihat':'Mode edit';
 $('fwSub').textContent=nw?'belum tersimpan':v?(cur.can?'Klik Edit untuk mengubah':cur.status==='closed'?'WO sudah di-close':'Tanpa hak mengubah'):cur.mode==='real'?'Realisasi':'Rencana';
 ed.hidden=nw||(v&&!cur.can);ed.classList.toggle('fw-cn',!v);ed.lastElementChild.textContent=v?'Edit':'Batal';
 ed.title=v?'Ubah isi WO ini':'Batalkan perubahan yang belum disimpan dan kembali ke mode lihat';
 sv.hidden=v&&!cur.can;sv.disabled=v;sv.title=v?'Klik Edit dulu untuk mengubah WO':'Simpan perubahan Work Order';
 fwPos();
}
function fwPos(){$('fw').classList.toggle('fw-low',!fwTop())}
addEventListener('resize',fwPos);
$('bEdit').onclick=()=>{
 if(cur.mode==='view'){
  if(!cur.can)return;
  const it=dMine().find(z=>z.k===cur.id),dr=!!it&&confirm('Ada draft yang belum tersimpan untuk WO ini ('+dTime(it.r)+').\nOK = lanjutkan draft.\nBatal = mulai dari versi tersimpan (draft lama diganti bila Anda mulai mengubah).');
  setMode(dr&&it.r.mode==='real'?'real':'plan');padRefresh();
  if(dr)useDraft(it.r);
  return;
 }
 if(isDirty()&&!confirm('Batalkan perubahan yang belum disimpan?\nOK = buang perubahan dan kembali ke mode lihat.\nBatal = lanjut mengedit.'))return;
 dDel(dKey());dSess=false;
 if(base)apply(JSON.parse(base));       // kembali ke isi terakhir yang tersimpan
 setMode('view');
};
/* ---------- draft otomatis: isian yang belum tersimpan diingat di perangkat ini saja (0 read/write Firestore) ----------
 * base  = isi form saat dibuka / terakhir tersimpan di server. Form dianggap "berubah" bila isinya beda dari base.
 * Draft ditulis ~3 dtk setelah ada aktivitas, saat tab disembunyikan/ditutup, saat sesi habis, dan sebelum Simpan.
 * Draft hanya dihapus setelah server mengonfirmasi simpan, atau saat pengguna sengaja membuangnya. */
const DP='woD.',DTTL=7*864e5,DMAX=5,DSIZE=6e5;
const snap=()=>{const c=collect(),d={v:3,s:c.s,rows:c.rows,mandor2:$('mandor2').value};FORMS.forEach(f=>{const o=f.out();if(o)d[f.key]=o});return d};
const hash=s=>{let h=5381;for(let i=0;i<s.length;i++)h=(h*33^s.charCodeAt(i))>>>0;return h.toString(36)+s.length};
let base=null,dTmr=0,dSess=false,dWarned=false,lost=false,saving=false;
const formOn=()=>!!me&&!$('formv').hidden&&cur.mode!=='view';
const dKey=()=>cur.id||'new';
const setBase=()=>{base=JSON.stringify(snap());dSess=false};
const isDirty=()=>formOn()&&base!==null&&JSON.stringify(snap())!==base;
const dTime=r=>new Date(r.t).toLocaleString('id-ID',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function dRead(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}
function dMine(){                                    // draft milik akun ini (yang kedaluwarsa dibersihkan sekalian)
 const out=[],pre=DP+me.uid+'.',now=Date.now();
 try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(!k||k.indexOf(DP)!==0)continue;
  const r=dRead(k);if(!r||!r.t||now-r.t>DTTL){localStorage.removeItem(k);continue}
  if(k.indexOf(pre)===0)out.push({k:k.slice(pre.length),r:r})}}catch(e){}
 return out.sort((a,b)=>b.r.t-a.r.t);
}
function dPut(k,rec){
 const fk=DP+me.uid+'.'+k;
 try{
  if(localStorage.getItem(fk)===null)dMine().slice(DMAX-1).forEach(x=>localStorage.removeItem(DP+me.uid+'.'+x.k));
  localStorage.setItem(fk,JSON.stringify(rec));
 }catch(e){if(!dWarned){dWarned=true;toast('Draft tidak bisa disimpan di perangkat ini (penyimpanan penuh/dibatasi)')}}
}
const dDel=k=>ls(DP+me.uid+'.'+k,null);
function persist(){
 clearTimeout(dTmr);dTmr=0;
 if(!formOn()||base===null)return;
 const d=snap(),j=JSON.stringify(d);
 if(j===base){if(dSess)dDel(dKey());return}           // dikembalikan seperti semula: draft tidak perlu
 if(j.length>DSIZE)return;
 dPut(dKey(),{t:Date.now(),bh:hash(base),no:d.s[0]||'',mode:cur.mode,d:d});dSess=true;
}
['input','change','click'].forEach(t=>document.addEventListener(t,e=>{if(e.isTrusted&&!dTmr&&formOn())dTmr=setTimeout(persist,3000)},true));
document.addEventListener('visibilitychange',()=>{if(document.hidden)persist()});
addEventListener('pagehide',persist);
addEventListener('beforeunload',e=>{persist();if(isDirty()){e.preventDefault();e.returnValue=''}});
/* keluar dari form lewat tombol (Daftar WO / Beranda / Keluar / WO Baru): tanya dulu bila ada yang belum tersimpan */
function okLeave(){
 if(!isDirty())return true;
 if(!confirm('Ada perubahan yang belum disimpan.\nOK = keluar dan buang perubahan.\nBatal = tetap di halaman ini.'))return false;
 dDel(dKey());base=null;return true;
}
/* banner: satu baris (tengah atas) untuk sesi berakhir / Simpan lambat; daftar draft di halaman Daftar WO */
function sBar(txt,act){
 const b=$('sBar');b.textContent='';b.hidden=!txt;if(!txt)return;
 const s=document.createElement('span');s.textContent=txt;b.append(s);
 if(act){const a=document.createElement('button');a.type='button';a.textContent=act.t;a.onclick=act.f;b.append(a)}
}
function dBar(){
 const b=$('dBar'),m=me?dMine():[];b.textContent='';b.hidden=!m.length;
 m.forEach(x=>{
  const row=document.createElement('div'),t=document.createElement('span'),a=document.createElement('button'),z=document.createElement('button');
  row.className='drow';t.textContent='Draft belum tersimpan: '+(x.r.no||'WO baru')+(x.k==='new'?' (WO baru)':'')+' · '+dTime(x.r);
  a.type=z.type='button';a.textContent='Lanjutkan';z.textContent='Buang';
  a.onclick=()=>resume(x.k);z.onclick=()=>{if(confirm('Buang draft '+(x.r.no||'WO baru')+'?')){dDel(x.k);dBar()}};
  row.append(t,a,z);b.append(row);
 });
}
/* versi server sudah terbuka di form; pakai draft di atasnya (true bila dipakai) */
function useDraft(r){
 if(hash(base)!==r.bh&&!confirm('WO ini sudah berubah di server sejak draft dibuat ('+dTime(r)+').\nOK = pakai draft (perubahan di server tertimpa saat Simpan).\nBatal = jangan pakai draft.'))return false;
 apply(r.d);ui();dSess=true;toast('Draft dilanjutkan');return true;
}
/* ---------- No WO otomatis (Setting Nomor WO): WO baru + Department yang sudah diatur -> cukup ketik kode pekerjaan.
 * No WO = pola department, mis. {PT}_{KODE}_{NO}: kode PT mengikuti isian PT, nomor = terbesar yang sudah ada untuk PT + kode itu + 1
 * (dihitung dari Daftar WO di perangkat, dicek ulang ke server saat Simpan). WO yang sudah tersimpan tidak diubah nomornya. */
const noEl=S()[0],ptEl=S()[1],deptEl=S()[2];let nwSet=null,nwAuto='',dlK=null;
const nwLoad=()=>nwSet||(nwSet=mod('nomor-wo').then(async m=>({m,d:await m.loadNomorWO()})).catch(e=>{nwSet=null;throw e}));
async function nwCtx(){
 if(!cur||cur.id||cur.mode==='view')return null;
 let N;try{N=await nwLoad()}catch(e){return null}
 const c=N.d.dept[deptVal()];
 return c&&c.format&&/\{KODE\}/i.test(c.format)&&c.kode.length&&!N.m.formatIssues(c).length?{...N,c}:null;
}
async function nwMode(){
 const X=await nwCtx();
 noEl.classList.remove('nwbad');
 if(!X){if(noEl.getAttribute('list')){noEl.removeAttribute('list');noEl.placeholder=noEl.title='';if(noEl.dataset.kode&&cur&&!cur.id){noEl.value=nwAuto;delete noEl.dataset.kode}}return}
 if(!dlK){dlK=document.createElement('datalist');dlK.id='dlKode';document.body.appendChild(dlK)}
 dlK.replaceChildren(...X.c.kode.map(k=>{const o=document.createElement('option');o.value=k.kode;o.label=k.ket;return o}));
 noEl.setAttribute('list','dlKode');noEl.placeholder='Ketik kode, mis. '+X.c.kode[0].kode;
 noEl.title='Ketik kode pekerjaan lalu Enter. No WO dibuat otomatis: kode PT + kode + nomor berikutnya (lihat Setting Nomor WO).';
 if(noEl.value===nwAuto)noEl.value='';
 if(!noEl.dataset.kode&&noEl.value){const k=X.m.kodeOf(X.c,noEl.value,startEl.value);if(k)noEl.dataset.kode=k}
 if(noEl.dataset.kode)await nwPut(X,noEl.dataset.kode,true);
}
async function nwPut(X,kode,quiet){
 noEl.dataset.kode=kode;noEl.classList.remove('nwbad');
 const pt=X.m.ptKode(X.d,ptEl.value);
 if(/\{PT\}/i.test(X.c.format)&&!pt){noEl.value=kode;if(!quiet)toast(ptEl.value.trim()?'PT "'+ptEl.value.trim()+'" belum punya kode PT di Setting Nomor WO.':'Isi PT dulu: No WO memakai kode PT (mis. GPA).');return null}
 if(!listOk)try{await syncList(SYNC_AGE)}catch(e){}
 const r=X.m.nextNomor(X.c,{pt,kode,iso:startEl.value||todayStr(),existing:listDocs.map(d=>d.x.no||(d.x.s||[])[0]||'')});
 noEl.value=r.no;
 if(!quiet)toast('No WO: '+r.no+(r.last?' (terakhir: '+r.last+')':' (nomor pertama untuk kode ini)'));
 return r;
}
async function nwType(){
 const X=await nwCtx();if(!X)return;
 const k=X.m.kodeOf(X.c,noEl.value,startEl.value);
 if(k){await nwPut(X,k);return}
 delete noEl.dataset.kode;
 if(noEl.value.trim()){noEl.classList.add('nwbad');toast('Kode "'+noEl.value.trim()+'" tidak ada di Setting Nomor WO ('+deptVal().replace(/^Agri - /,'')+'). Pilih dari daftar kode.')}
}
noEl.addEventListener('change',nwType);
noEl.addEventListener('input',e=>{if(noEl.getAttribute('list')&&(!e.inputType||e.inputType==='insertReplacementText'))nwType()});   // dipilih dari daftar kode
noEl.addEventListener('focus',()=>{if(noEl.dataset.kode&&noEl.getAttribute('list'))noEl.select()});
[ptEl,deptEl,startEl].forEach(el=>el.addEventListener('change',()=>{if(cur&&!cur.id)nwMode()}));
// Simpan WO baru: daftar WO diperbarui dulu lalu nomor dihitung ulang (nomor itu bisa saja baru dipakai pengguna lain)
async function nwFinal(){
 const X=await nwCtx();if(!X)return true;
 const k=noEl.dataset.kode||X.m.kodeOf(X.c,noEl.value,startEl.value);
 if(!k){alert('No WO belum diisi: ketik kode pekerjaan (mis. '+X.c.kode[0].kode+') di kolom No, lalu Enter.');noEl.focus();return false}
 if(/\{PT\}/i.test(X.c.format)&&!X.m.ptKode(X.d,ptEl.value)){alert('Isi PT dulu ('+Object.keys(X.d.pt).join(' / ')+'): No WO memakai kode PT.');ptEl.focus();return false}
 try{await syncList()}catch(e){}
 const was=noEl.value,r=await nwPut(X,k,true);
 if(r&&was!==r.no)toast('No WO disesuaikan menjadi '+r.no+(r.last?' (terakhir: '+r.last+')':''));
 return !!r;
}
function newBlank(){
 cur={id:null,status:'open',mode:'plan',can:true};apply(null);
 const d=new Date(),p=n=>String(n).padStart(2,'0');
 S()[0].value='WO-'+d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes());
 nwAuto=S()[0].value;delete S()[0].dataset.kode;
 if(!master)loadMaster();
 if(!ops)loadOpsMaster();
 if(!umaster)loadUnitMaster();
 ui();setBase();
}
async function resume(k){
 const it=dMine().find(x=>x.k===k);if(!it){dBar();return}
 if(k==='new'){newBlank();useDraft(it.r);return}
 let x=(listDocs.find(d=>d.id===k)||{}).x;
 if(!x){try{const s=await getDoc(doc(db,'workOrders',k));if(!s.exists()){alert('WO untuk draft ini sudah tidak ada di server, jadi draft tidak bisa dilanjutkan. Silakan Buang.');return}x=s.data()}catch(e){msg(e);return}}
 if(stOf(x)==='closed'){alert('WO ini sudah di-close, draft tidak bisa dilanjutkan. Silakan Buang.');return}
 openWO(k,x,it.r.mode,true);
 if(cur.mode==='view'){alert('Akun ini tidak punya hak mengubah WO tersebut.');show('list');base=null;return}
 if(!useDraft(it.r)){show('list');base=null}
}
/* ---------- Log Aktivitas: setiap tulis WO disertai satu catatan di koleksi auditLogs (satu batch = berhasil bersama / gagal bersama) ---------- */
const logRef=()=>doc(collection(db,'auditLogs'));
const logEntry=(aksi,woId,no,kt,mode)=>{const e={t:serverTimestamp(),uid:me.uid,nama:me.nama||me.uid,role:me.role||'',aksi:aksi,woId:woId,no:no||'',ket:kt||''};if(mode)e.mode=mode;return e};
const auditMod=()=>mod('audit').catch(()=>null);      // gagal memuat modul keterangan tidak boleh menggagalkan Simpan

let lastSaved=null;
async function save(status){
 if(lost){alert('Sesi login berakhir. Login ulang di tab baru (tombol di bagian atas halaman), lalu tekan Simpan lagi. Perubahan Anda aman sebagai draft.');return false}
 if(saving){toast('Sedang menyimpan...');return false}
 saving=true;let slow=0;
 try{
  persist();                                           // pastikan draft terbaru sudah di perangkat sebelum menulis ke server
  const k=dKey(),sj=JSON.stringify(snap());
  slow=setTimeout(()=>sBar('Belum ada konfirmasi dari server. Jangan tutup halaman; perubahan aman sebagai draft di perangkat ini.'),15000);
  const c=collect(),s=c.s;
  const plain={v:3,s:s,rows:c.rows,no:s[0],divisi:s[2],mandor:s[4],mandor2:$('mandor2').value,status:status,updatedBy:me.nama||me.uid};   // salinan bersih (tanpa sentinel Firestore) untuk daftar di memori
  const data={...plain,updatedAt:serverTimestamp()};
  if(status==='closed'){data.closedAt=serverTimestamp();data.closedBy=me.nama||me.uid;plain.closedBy=data.closedBy;data.approval='pending';plain.approval='pending'}   // Close menunggu finalisasi di menu Approval
  const fo=FORMS.map(f=>({f:f,d:f.out()}));fo.forEach(x=>{if(x.d){data[x.f.key]=x.d;plain[x.f.key]=x.d}else if(x.f.was()&&cur.id)data[x.f.key]=deleteField()});
  const A=await auditMod(),isNew=!cur.id,aksi=status==='closed'?'CLOSE':isNew?'BARU':'SIMPAN';
  let kt;
  if(!A)kt='(keterangan perubahan tidak tersedia)';
  else if(isNew)kt=(status==='closed'?'WO baru langsung di-close \u00b7 ':'WO baru \u00b7 ')+A.describe(plain,iStart);
  else{let dl=[];try{dl=base?A.diffWO(JSON.parse(base),JSON.parse(sj)):[]}catch(e){}
   kt=(status==='closed'?'Close WO'+(dl.length?' \u00b7 ':''):'')+(dl.length?A.ket(dl):(status==='closed'?'':'Simpan tanpa perubahan isian'))}
  const ref=isNew?doc(collection(db,'workOrders')):doc(db,'workOrders',cur.id),bt=writeBatch(db);
  if(isNew){data.createdBy=me.uid;data.createdAt=serverTimestamp();bt.set(ref,data)}
  else{data.f=deleteField();bt.set(ref,data,{merge:true})}
  bt.set(logRef(),logEntry(aksi,ref.id,s[0],kt,cur.mode));
  await bt.commit();cur.id=ref.id;
  ls('woStatsT',null);cur.status=status;fo.forEach(x=>x.f.saved(!!x.d));lastSaved={id:cur.id,x:plain};
  base=sj;dDel(k);dSess=false;if(JSON.stringify(snap())!==sj)persist();   // server sudah menerima: draft dihapus (yang diketik selama menunggu tetap jadi draft)
  return true;
 }catch(e){msg(e);return false}
 finally{clearTimeout(slow);saving=false;if(!lost)sBar('')}
}
$('bSave').onclick=async()=>{
 if(cur.mode!=='view'){const err=validate();if(err){alert(err);return}const w=warnAll();if(w&&!confirm(w))return}
 if(!cur.id&&!(await nwFinal()))return;
 if(!cur.id&&!$('dOpen').value)$('dOpen').value=todayStr();   // Tanggal Open WO = hari WO pertama disimpan
 if(await save('open')){toast('WO tersimpan');listPut(lastSaved.id,{...(listDocs.find(d=>d.id===lastSaved.id)||{}).x,...lastSaved.x},true);cur.can=true;setMode('view')}   // tetap di WO ini, mode lihat (No WO tetap, kolom No kembali biasa)
};
$('bClose').onclick=async()=>{
 if(cur.mode!=='view'){const err=validate();if(err){alert(err);return}const w=warnAll();if(w&&!confirm(w))return}
 const has=opRows().some(tr=>v(tr.querySelector('.close')));
 if(!confirm((has?'':'Belum ada realisasi (kolom Close) yang diisi.\n')+'Simpan dan Close WO ini?\nSetelah di-close, WO tidak bisa diubah.'))return;
 if(!$('dClose').value)$('dClose').value=todayStr();
 if(await save('closed')){toast('WO di-close');listPut(lastSaved.id,{...(listDocs.find(d=>d.id===lastSaved.id)||{}).x,...lastSaved.x})}
};
