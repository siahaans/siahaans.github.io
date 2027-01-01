/* audit.js - menerjemahkan perubahan WO menjadi keterangan yang bisa dibaca di Log Aktivitas.
 * Dimuat hanya saat dipakai (Simpan / Close / Hapus). Tidak menyentuh Firestore. */
const HL=['No WO','PT','Department','Front','Mandor Shift 1','Forecast Start','Forecast End','Tanggal Open','Tanggal Closing','Lampiran: Peta Rencana Kerja','Lampiran lain (centang)','Lampiran lain (teks)','Lampiran: Timeline Rencana Kerja'];
const RL={code:'Op Code',desc:'Desc',paddock:'Paddock',luas:'Luas',hk:'Jumlah HK',uom:'Jlh Realisasi',open:'Open',close:'Close',shift:'Shift',date:'Tanggal',note:'Catatan',
 mnik:'MP kiri NIK',mnama:'MP kiri Nama',mjab:'MP kiri Jabatan',mhk:'MP kiri Est HK',pnik:'MP kanan NIK',pnama:'MP kanan Nama',pjab:'MP kanan Jabatan',phk:'MP kanan Est HK'};
const ML={mat:'Material',dosis:'Dosis',keb:'Kebutuhan',real:'Real',sat:'Satuan',rmat:'Material Aktual',rsat:'Satuan Aktual',x:'Luar Rencana'};
const UL={code:'Unit',impl:'Implement',jlh:'Jumlah',est:'Est',estu:'Satuan Est',rcode:'Real Unit',rimpl:'Real Implement',rjlh:'Real Jumlah',rhm:'Real HM',rhmu:'Satuan Real',rout:'Output',ruom:'Satuan Output',x:'Luar rencana'};
const FL={pt:'PT',nomor:'Nomor',tanggal:'Tanggal',nowo:'No WO',kirim:'Kirim'};

const v=x=>x==null?'':typeof x==='boolean'?(x?'Ya':'Tidak'):String(x);
const q=x=>{x=v(x).replace(/\s+/g,' ').trim();return x===''?'(kosong)':x.length>40?x.slice(0,38)+'…':x};
const ch=(a,b)=>v(a)!==v(b);

/* A, B = isi form sebelum & sesudah ({s, rows, mandor2, bppb, bpps, peta}). Hasil: daftar kalimat pendek. */
export function diffWO(A,B){
 A=A||{};B=B||{};
 const out=[],add=(l,a,b)=>out.push(l+': '+q(a)+' → '+q(b));
 const sa=A.s||[],sb=B.s||[];
 for(let i=0;i<Math.max(sa.length,sb.length);i++)if(ch(sa[i],sb[i]))add(HL[i]||'Header '+(i+1),sa[i],sb[i]);
 if(ch(A.mandor2,B.mandor2))add('Mandor Shift 2',A.mandor2,B.mandor2);
 const arr=(n,nm,a,b,L,key)=>{
  a=Array.isArray(a)?a:[];b=Array.isArray(b)?b:[];
  for(let j=0;j<Math.max(a.length,b.length);j++){
   const p=a[j],r=b[j],t=n+' '+nm+' '+(j+1);
   const nmOf=o=>o&&(o[key]||o['r'+key]);   // nama rencana, atau nama aktual (rmat/rcode) untuk item di luar rencana
   if(!p){out.push(t+' ditambah'+(nmOf(r)?' ('+q(nmOf(r))+')':''));continue}
   if(!r){out.push(t+' dihapus'+(nmOf(p)?' ('+q(nmOf(p))+')':''));continue}
   for(const k in L)if(ch(p[k],r[k]))add(t+' '+L[k],p[k],r[k]);
  }
 };
 const ra=A.rows||[],rb=B.rows||[];
 if(ra.length!==rb.length)out.push('Jumlah baris Operation: '+ra.length+' → '+rb.length);
 for(let i=0;i<Math.max(ra.length,rb.length);i++){
  const a=ra[i],b=rb[i],n='Baris '+(i+1);
  if(!a){out.push(n+' ditambah'+(b.desc?' ('+q(b.desc)+')':''));continue}
  if(!b){out.push(n+' dihapus'+(a.desc?' ('+q(a.desc)+')':''));continue}
  for(const k in RL)if(ch(a[k],b[k]))add(n+' '+RL[k],a[k],b[k]);
  arr(n,'Material',a.mats,b.mats,ML,'mat');
  arr(n,'Unit',a.units,b.units,UL,'code');
 }
 const form=(nm,a,b)=>{
  if(!a&&!b)return;
  if(!a){out.push(nm+' dibuat'+(b.set?' (Set)':''));return}
  if(!b){out.push(nm+' dihapus');return}
  if(!!a.set!==!!b.set)out.push(nm+(b.set?' di-Set':' di-Un-Set'));
  for(const k in FL)if(ch(a[k],b[k]))add(nm+' '+FL[k],a[k],b[k]);
  const x=a.rows||[],y=b.rows||[];
  if(x.length!==y.length)out.push(nm+': jumlah baris '+x.length+' → '+y.length);
  let c=0;for(let i=0;i<Math.min(x.length,y.length);i++)for(const k of new Set([...Object.keys(x[i]||{}),...Object.keys(y[i]||{})]))if(ch((x[i]||{})[k],(y[i]||{})[k]))c++;
  if(c)out.push(nm+': '+c+' isian baris berubah');
 };
 form('BPPB',A.bppb,B.bppb);form('BPPS',A.bpps,B.bpps);
 // Peta Rencana Kerja: sumber paddock yang ditandai & paddock pilihan sendiri
 const PM={wo:'Dari WO',pilih:'Pilih sendiri',gabung:'Gabungan'},pa=A.peta||{},pb=B.peta||{};
 if((pa.m||'wo')!==(pb.m||'wo'))add('Peta: paddock ditandai',PM[pa.m||'wo'],PM[pb.m||'wo']);
 const xa=pa.p||[],xb=pb.p||[],plus=xb.filter(x=>!xa.includes(x)),min=xa.filter(x=>!xb.includes(x));
 if(plus.length)out.push('Peta: tandai '+plus.length+' petak');        // p = titik acuan petak, tidak bermakna bila ditulis
 if(min.length)out.push('Peta: batal tandai '+min.length+' petak');
 return out;
}

/* daftar kalimat -> satu teks (dibatasi supaya catatan tetap kecil) */
export function ket(list,max=40,limit=3000){
 let s=list.slice(0,max).join(' · ');
 if(list.length>max)s+=' · +'+(list.length-max)+' perubahan lain';
 return s.length>limit?s.slice(0,limit-1)+'…':s;
}

/* ringkasan satu WO: "GPA_930 · Top Dressing + Irrigation · mulai 2026-11-23 · mandor Jumri" */
export function describe(x,iStart=5){
 x=x||{};const s=x.s||[],rows=x.rows||[];
 const ds=[...new Set(rows.map(r=>String(r&&r.desc||'').trim()).filter(Boolean))].slice(0,3).join(' + ');
 const mdr=x.mandor||s[4]||'',st=s[iStart]||'';
 return [x.no||s[0]||'(tanpa nomor)',ds,st?'mulai '+st:'',mdr?'mandor '+mdr:''].filter(Boolean).join(' · ');
}

/* satu catatan log (dipakai halaman Approval; wo.js punya versi sendiri agar Simpan tetap jalan walau modul ini gagal dimuat) */
export const entry=(me,ts,aksi,woId,no,kt)=>({t:ts,uid:me.uid,nama:me.nama||me.uid,role:me.role||'',aksi:aksi,woId:woId,no:no||'',ket:kt||''});
