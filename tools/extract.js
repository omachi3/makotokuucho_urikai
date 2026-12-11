// Extract the workbook into seed.json for the app
const fs=require('fs'),path=require('path');
const base=process.argv[2], out=process.argv[3];
const rd=p=>fs.readFileSync(path.join(base,p),'utf8');
const dec=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
const ss=[...rd('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m=>dec([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x=>x[1]).join('')));
function sheet(n){
  const x=rd(`xl/worksheets/sheet${n}.xml`);const rows={};
  for(const r of x.matchAll(/<row [^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)){
    const o={};
    for(const c of r[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
      const t=(c[2].match(/t="(\w+)"/)||[])[1],inner=c[3]||'';
      const f=(inner.match(/<f[^>]*>([\s\S]*?)<\/f>/)||[])[1],v=(inner.match(/<v>([\s\S]*?)<\/v>/)||[])[1];
      let val=v;if(t==='s'&&v!=null)val=ss[+v];else if(t==='inlineStr')val=dec((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/)||[])[1]||'');
      else if(t==='str'&&v!=null)val=dec(v);
      if(val==null&&!f)continue;o[c[1]]={v:val,f:f?dec(f):null};
    }
    rows[+r[1]]=o;
  }
  return rows;
}
const s=v=>v==null?'':String(v).replace(/\r?\n/g,' ').trim();
const num=v=>{if(v==null||v==='')return null;const n=Number(String(v).replace(/[,\s]/g,''));return isFinite(n)&&String(v).trim()!==''?Math.round(n*100)/100:null;};
const isTot=o=>/^(合計|計)$/.test(s(o.K&&o.K.v))||['AM','AS','AY'].some(k=>o[k]&&o[k].f&&/:/.test(o[k].f));
function ledger(rows,kind,stopRow){
  const cos=[];let cur=null;
  const nums=Object.keys(rows).map(Number).sort((a,b)=>a-b).filter(r=>r>5&&r<stopRow);
  for(const r of nums){
    const o=rows[r],g=k=>o[k]?o[k].v:null;
    const A=s(g('A')),C=s(g('C'));
    if((A==='□'||A==='☑')&&C){cur={name:C,terms:'',bank:'',cat:'',adj:0,c1:false,c2:false,memo:'',lines:[],_n:0};cos.push(cur);}
    if(!cur)continue;
    if(C&&C!==cur.name&&C!=='％'){cur._n++;if(/銀行|みらい|信金|信用/.test(C))cur.bank=C;else if(!cur.terms)cur.terms=C;else cur.memo+=C;}
    if(isTot(o)){const k=kind==='ar'?'AS':'AM';if(o[k]&&!o[k].f&&num(o[k].v))cur.adj+=num(o[k].v);continue;}
    const site=s(g('K'));
    const L= kind==='ar'
      ?{site,contract:s(g('U')),unit:s(g('Y'))||s(g('AK')),prev:num(g('AA')),cur:num(g('AE')),unit2:s(g('AG')),ninku:num(g('AI')),amount:num(g('AM')),offset:num(g('AS')),order:s(g('BD')),memo:s(g('BH'))}
      :{site,contract:s(g('U')),unit:s(g('Y'))||s(g('AK')),prev:num(g('AA')),cur:num(g('AE')),unit2:s(g('AG')),ninku:num(g('AI')),offset:num(g('AM')),amount:num(g('AS')),memo:s(g('BD'))};
    if(L.unit2==='％'&&L.unit==='') ;
    const has=site||L.contract||L.amount!=null||L.offset!=null||L.ninku!=null||(L.prev!=null)||(L.cur!=null)||L.memo||(kind==='ar'&&L.order);
    if(has)cur.lines.push(L);
  }
  cos.forEach(c=>{delete c._n;if(c.lines.some(l=>l.contract==='相殺'))c.cat='相殺';if(kind==='ap'&&/テクノ菱和/.test(c.name))c.cat='相殺';if(kind==='ap'&&/タクム|丸井|インペリアル|ヒルティ/.test(c.name))c.cat='材料';});
  return cos;
}
const ar=ledger(sheet(2),'ar',410), ap=ledger(sheet(3),'ap',475);
function annual(n,startCol,label){
  const rows=sheet(n),cols=[];const hdr=rows[1];
  const letters=Object.keys(hdr).filter(k=>k!=='A');
  const months=[];for(const k of letters){const h=s(hdr[k].v);if(/合計|占有/.test(h))break;months.push([k,h]);}
  const out=[];
  for(const r of Object.keys(rows).map(Number).sort((a,b)=>a-b)){
    if(r<2)continue;const o=rows[r];const name=s(o.A&&o.A.v);
    if(/^合計/.test(name))break;
    const vals=months.map(([k])=>num(o[k]&&o[k].v));
    if(!name&&vals.every(v=>v==null))continue;
    out.push({name,v:vals});
  }
  return {label,months:months.map(m=>m[1]),rows:out};
}
const ord=sheet(7),orders=[];
for(const r of Object.keys(ord).map(Number).sort((a,b)=>a-b)){if(r<2)continue;const o=ord[r],g=k=>s(o[k]&&o[k].v);
  const x={gen:g('A'),sub:g('B'),prop:g('C'),work:g('D'),note:g('E'),term:g('F'),amount:num(o.G&&o.G.v)};if(Object.values(x).some(v=>v!==''&&v!=null))orders.push(x);}
const seed={ym:'2026-11',ar,ap,annual:{sales:annual(4,'B','売上管理'),purchase:annual(5,'B','仕入管理'),material:annual(6,'B','タクム部材材料代')},orders};
fs.writeFileSync(out,JSON.stringify(seed));
const sum=(a,f)=>a.reduce((t,x)=>t+(f(x)||0),0);
const net=(c,k)=>c.cat==='相殺'?0:sum(c.lines,l=>(l.amount||0)-(l.offset||0))-c.adj;console.log('入金',sum(ar,c=>net(c)),'振込',sum(ap,c=>net(c)));
const arAmt=sum(ar,c=>sum(c.lines,l=>l.amount)),arOff=sum(ar,c=>sum(c.lines,l=>l.offset));
const apAmt=sum(ap,c=>sum(c.lines,l=>l.amount)),apOff=sum(ap,c=>sum(c.lines,l=>l.offset));
console.log('ar cos',ar.length,'lines',sum(ar,c=>c.lines.length),'売上',arAmt,'入金',arAmt-arOff);
const byBank={};ar.forEach(c=>{const k=c.bank||'(none)';byBank[k]=(byBank[k]||0)+sum(c.lines,l=>(l.amount||0)-(l.offset||0));});console.log(byBank);
console.log('ap cos',ap.length,'lines',sum(ap,c=>c.lines.length),'支払',apAmt,'相殺',apOff,'振込',apAmt-apOff);
for(const k in seed.annual){const t=seed.annual[k];console.log(k,t.months.join(','),t.rows.length,t.months.map((m,i)=>sum(t.rows,r=>r.v[i])).join(','));}
console.log('orders',orders.length, JSON.stringify(orders).slice(0,300));
console.log(ar.map(c=>c.name+'['+c.terms+'/'+c.bank+']'+c.lines.length).join('\n'));
console.log('---');console.log(ap.map(c=>c.name+'['+c.terms+'/'+c.bank+']'+c.lines.length).join('\n'));
