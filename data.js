const NUMBER_COLUMNS = /(?:세션|전환|클릭|노출|조회|매출|방문|팔로워|반응|수익|판매|비용|게시물|sessions?|conversions?|clicks?|impressions?|views?|revenue|visits?|followers?|engagement|sales|spend|cost|count|posts?)/i;
const DIM_COLUMNS = /채널|지역|상품|세그먼트|국가|기기|캠페인|플랫폼|channel|region|product|segment|country|device|campaign|platform/i;
export const DAY = 86400000;
const dayFormatter = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"});
export const koreaDay = (date = new Date()) => dayFormatter.format(date);
export const shift = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0,10);
export const distance = (from,to) => Math.round((Date.parse(to)-Date.parse(from))/DAY);

export function parseDate(value, excel = false) {
  const raw = String(value ?? "").trim();
  const match = raw.match(/^(\d{4})[-/.년]\s*(\d{1,2})[-/.월]\s*(\d{1,2})(?:일)?(?=$|[T\s])/);
  if (match) {
    const date = [match[1],match[2].padStart(2,"0"),match[3].padStart(2,"0")].join("-");
    if (!Number.isFinite(Date.parse(date)) || shift(date,0)!==date) return null;
    if (/T.*(?:Z|[+-]\d\d:?\d\d)$/i.test(raw)) {
      const instant = new Date(raw);
      return Number.isFinite(+instant) ? koreaDay(instant) : null;
    }
    return date;
  }
  if (excel && /^\d{5}(?:\.\d+)?$/.test(raw) && Number(raw) >= 20000 && Number(raw) <= 90000) {
    return shift("1899-12-30", Math.floor(Number(raw)) + (excel === 1904 ? 1462 : 0));
  }
  return null;
}

export function num(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const clean = raw.replace(/[,₩$€\s]/g,"");
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(clean)) return null;
  const result = Number(clean);
  return Number.isFinite(result) ? result : null;
}

export function parseCsv(text) {
  const source = text.replace(/^\uFEFF/,"");
  const header = source.match(/^(?:"(?:[^"]|"")*"|[^"\r\n])*/)?.[0].replace(/"(?:[^"]|"")*"/g,"") || "";
  const separator = [",",";","\t"].map(c=>[c,header.split(c).length]).sort((a,b)=>b[1]-a[1])[0][0];
  const data = [];
  let row = [], value = "", quoted = false;
  for (let i=0;i<source.length;i++) {
    const c=source[i];
    if (c==='"') {
      if (quoted && source[i+1]==='"') { value+='"'; i++; }
      else if (quoted || !value) quoted=!quoted;
      else value+=c;
    } else if (!quoted && c===separator) {
      row.push(value); value="";
    } else if (!quoted && (c==="\n" || c==="\r")) {
      if (c==="\r" && source[i+1]==="\n") i++;
      row.push(value); data.push(row); row=[]; value="";
    } else value+=c;
  }
  if (quoted) throw new Error("CSV의 따옴표가 닫히지 않았어요.");
  if (value || row.length) { row.push(value); data.push(row); }
  return data;
}

function xml(bytes) {
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes),"application/xml");
  if (doc.querySelector("parsererror")) throw new Error("XLSX 내부 문서를 읽을 수 없어요.");
  return doc;
}
function tags(parent,name) { return [...parent.getElementsByTagNameNS("*",name)]; }

async function unzip(buffer) {
  const data=new DataView(buffer);
  const bytes=new Uint8Array(buffer);
  let end=data.byteLength-22;
  while (end>=Math.max(0,data.byteLength-65557) && data.getUint32(end,true)!==0x06054b50) end--;
  if (end<Math.max(0,data.byteLength-65557)) throw new Error("올바른 XLSX 파일을 선택하세요.");
  const count=data.getUint16(end+10,true);
  let offset=data.getUint32(end+16,true);
  const entries=new Map();
  for(let index=0;index<count;index++){
    if(data.getUint32(offset,true)!==0x02014b50) throw new Error("XLSX 압축 목록을 읽을 수 없어요.");
    const size=data.getUint32(offset+20,true);
    const plain=data.getUint32(offset+24,true);
    const nameLength=data.getUint16(offset+28,true);
    const local=data.getUint32(offset+42,true);
    const method=data.getUint16(offset+10,true);
    const name=new TextDecoder().decode(bytes.subarray(offset+46,offset+46+nameLength));
    entries.set(name,{size,plain,local,method});
    offset+=46+nameLength+data.getUint16(offset+30,true)+data.getUint16(offset+32,true);
  }
  return async name=>{
    const item=entries.get(name);
    if(!item) return null;
    const {size,plain,local,method}=item;
    if(plain>40*1024*1024) throw new Error("시트 압축을 푼 크기가 40MB를 초과해요.");
    if(data.getUint32(local,true)!==0x04034b50) throw new Error("시트의 압축을 풀 수 없어요.");
    const start=local+30+data.getUint16(local+26,true)+data.getUint16(local+28,true);
    const content=bytes.subarray(start,start+size);
    if(method===0) return content;
    if(method!==8) throw new Error("지원하는 XLSX 압축 방식으로 다시 저장하세요.");
    const stream=new Blob([content]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader=stream.getReader(); let total=0; const chunks=[];
    while(true){
      const {value,done}=await reader.read();
      if(done) break;
      total+=value.byteLength;
      if(total>40*1024*1024){await reader.cancel();throw new Error("시트 압축을 푼 크기가 40MB를 초과해요.");}
      chunks.push(value);
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  };
}

async function xlsx(buffer) {
  const read = await unzip(buffer);
  const workbook = xml(await read("xl/workbook.xml"));
  const relationships = xml(await read("xl/_rels/workbook.xml.rels"));
  const paths = new Map(tags(relationships,"Relationship").map(rel=>[rel.getAttribute("Id"),rel.getAttribute("Target")]));
  const date1904 = /^(1|true)$/i.test(tags(workbook,"workbookPr")[0]?.getAttribute("date1904") || "");
  const sharedBytes=await read("xl/sharedStrings.xml");
  const shared=sharedBytes ? tags(xml(sharedBytes),"si").map(item=>tags(item,"t").map(t=>t.textContent).join("")) : [];
  return tags(workbook,"sheet").map(sheet=>{
    const declared=paths.get(sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id") || sheet.getAttribute("r:id"));
    return {
      name:sheet.getAttribute("name"),
      excel:date1904 ? 1904 : true,
      async load(){
        const path=new URL(declared,"https://xlsx.invalid/xl/workbook.xml").pathname.slice(1);
        const raw=await read(path);
        if(!raw) throw new Error("선택한 XLSX 시트를 찾을 수 없어요.");
        const doc=xml(raw);
        return tags(doc,"row").map(row=>{
          const values=[];
          for(const cell of tags(row,"c")){
            const letters=(cell.getAttribute("r") || "").match(/^[A-Z]+/)?.[0];
            const index=letters ? [...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1 : values.length;
            const type=cell.getAttribute("t");
            const value=tags(cell,"v")[0]?.textContent ?? "";
            values[index]=type==="s" ? shared[Number(value)] ?? "" : type==="inlineStr" ? tags(cell,"t").map(t=>t.textContent).join("") : type==="e" ? "" : value;
          }
          return values;
        });
      }
    };
  });
}

export async function readFile(file) {
  if(file.size>15*1024*1024) throw new Error("파일당 15MB까지 분석할 수 있어요.");
  const bytes=await file.arrayBuffer();
  if(/\.xlsx$/i.test(file.name)) return {name:file.name,kind:"file",sheets:await xlsx(bytes)};
  if(!/\.csv$/i.test(file.name)) throw new Error("CSV 또는 XLSX 파일을 선택하세요.");
  let content=new TextDecoder().decode(bytes);
  if(content.includes("\uFFFD")) content=new TextDecoder("euc-kr").decode(bytes);
  return {name:file.name,kind:"file",sheets:[{name:"CSV",load:async()=>parseCsv(content)}]};
}

export function profile(raw,excel=false){
  const rows=raw.filter(row=>row.some(value=>String(value??"").trim()));
  if(rows.length<2) throw new Error("헤더와 데이터 행이 있는 파일을 선택하세요.");
  if(rows.length>100001) throw new Error("시트당 데이터 10만 행까지 분석할 수 있어요.");
  const head=rows.shift();
  if(head.length>200) throw new Error("시트당 열 200개까지 분석할 수 있어요.");
  const names=new Set();
  const columns=Array.from({length:head.length},(_,i)=>{
    const base=String(head[i]??"").trim()||"열 "+(i+1);
    let name=base, copy=2;
    while(names.has(name)) {
      name=base+" ("+copy+")";
      copy++;
    }
    names.add(name);
    return name;
  });
  const numeric=[], dateColumns=[], dimensions=[];
  columns.forEach((name,i)=>{
    const values=rows.map(row=>row[i]).filter(value=>String(value??"").trim());
    if(!values.length) return;
    const probe=values.slice(0,200);
    const namedDate=/날짜|일자|연월일|기준일|일시|(?:^|\W)(?:date|datetime|timestamp|day)(?:$|\W)/i.test(name);
    if(probe.filter(value=>parseDate(value,namedDate && excel)).length>=probe.length*.75){dateColumns.push(i);return;}
    if(DIM_COLUMNS.test(name)) {dimensions.push(i);return;}
    if(!/(?:\bid\b|식별자|코드|분모|분자)/i.test(name)&&probe.filter(value=>num(value)!==null).length>=probe.length*.75) numeric.push(i);
    else if(new Set(values).size<=Math.min(100,Math.max(2,Math.ceil(rows.length*.8)))) dimensions.push(i);
  });
  dateColumns.sort((a,b)=>Number(/날짜|일자|date/i.test(columns[b]))-Number(/날짜|일자|date/i.test(columns[a])));
  let duplicates=0, extra=0;
  const seen=new Set();
  for(const row of rows){
    const key=JSON.stringify(columns.map((_,i)=>String(row[i]??"").trim()));
    if(seen.has(key)) duplicates++;
    seen.add(key);
    if(row.slice(columns.length).some(value=>String(value??"").trim())) extra++;
  }
  return {columns,rows,dateColumns,numeric,dimensions,duplicates,extra,excel};
}

export function candidates(profile,dateColumn,dimensions){
  const {columns,numeric}=profile;
  const base=numeric.filter(index=>index!==dateColumn && !dimensions.includes(index));
  const metrics=base.map(index=>({
    id:"c"+index,name:columns[index],index,kind:/율|rate|ratio|%|평균|average/i.test(columns[index]) ? "mean" : "sum",
    unit:/세션|전환|클릭|노출|조회|방문|팔로워|반응|게시물|sessions?|conversions?|clicks?|impressions?|views?|visits?|followers?|engagement|posts?| 수$/i.test(columns[index])&&!/율|rate|ratio|%|평균|average/i.test(columns[index]) ? "건" : "",
    recommended:NUMBER_COLUMNS.test(columns[index]) && !/율|rate|ratio|%|평균|average/i.test(columns[index])
  }));
  const match=regex=>base.find(i=>regex.test(columns[i].trim()));
  const add=(id,name,n,d)=>{
    if(n!==undefined&&d!==undefined) metrics.push({id,name,kind:"ratio",n,d,unit:"%",recommended:true});
  };
  add("conversion-rate","전환율 (계산)",match(/^(?:전환\s*수?|conversions?)$/i),match(/^(?:세션\s*수?|sessions?)$/i));
  add("click-rate","클릭률 (계산)",match(/^(?:클릭\s*수?|clicks?)$/i),match(/^(?:노출\s*수?|impressions?)$/i));
  return metrics;
}

function publicNumber(value){
  const raw=String(value??"").trim();
  if(!/^\d[\d,]*$/.test(raw)) return null;
  const number=num(raw);
  return Number.isSafeInteger(number) && number>=0 ? number : null;
}

export async function readLink(input){
  let url;
  try{url=new URL(input);}catch{throw new Error("https://로 시작하는 웹사이트 또는 SNS 링크를 입력하세요.");}
  if(!["https:","http:"].includes(url.protocol)||url.username||url.password) throw new Error("사용자 정보가 없는 HTTP 또는 HTTPS 링크를 입력하세요.");
  url.hash="";
  const github=url.hostname==="github.com" && /^\/[\w.-]+\/[\w.-]+\/?$/.test(url.pathname);
  const bluesky=url.hostname==="bsky.app" && url.pathname.match(/^\/profile\/([a-z\d.:-]+)\/?$/i);
  let endpoint=url.href;
  if(github) endpoint="https://api.github.com/repos"+url.pathname.replace(/\/$/,"");
  if(bluesky) endpoint="https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?"+new URLSearchParams({actor:bluesky[1]});
  let response;
  try{response=await fetch(endpoint,{credentials:"omit",signal:AbortSignal.timeout(10000)});}
  catch{throw new Error(url.hostname+" · 연결 필요. 공개 조회가 제한되었어요. 플랫폼 분석에서 CSV 또는 XLSX를 내려받아 업로드하세요.");}
  if(!response.ok) throw new Error(url.hostname+" · 연결 필요. 공개 응답을 읽을 수 없어요 (HTTP "+response.status+").");
  let entries=[];
  const contentType=response.headers.get("content-type") || "";
  if(github){
    const repo=await response.json();
    entries=[["스타 수",repo.stargazers_count],["포크 수",repo.forks_count],["구독자 수",repo.subscribers_count]];
  } else if(bluesky){
    const account=await response.json();
    entries=[["팔로워 수",account.followersCount],["팔로잉 수",account.followsCount],["게시물 수",account.postsCount]];
  } else if(contentType.includes("text/csv") || /\.csv$/i.test(url.pathname)){
    const content=await response.text();
    return {name:url.hostname,kind:"link",url:url.href,sheets:[{name:"공개 CSV",load:async()=>parseCsv(content)}]};
  } else if(contentType.includes("text/html")){
    const doc=new DOMParser().parseFromString(await response.text(),"text/html");
    for(const script of doc.querySelectorAll('script[type="application/ld+json"]')){
      try{
        const walk=(node)=>{
          if(Array.isArray(node)){node.forEach(walk);return;}
          if(!node || typeof node!=="object") return;
          const type=String(node.interactionType?.["@type"]??node.interactionType??"");
          const name=Object.entries({FollowAction:"팔로워 수",LikeAction:"좋아요 수",WatchAction:"조회수",CommentAction:"댓글 수",ShareAction:"공유 수"}).find(([key])=>type.endsWith(key))?.[1];
          if(name&&node.userInteractionCount!==undefined) entries.push([name,node.userInteractionCount]);
          Object.values(node).forEach(walk);
        };
        walk(JSON.parse(script.textContent));
      }catch{continue;}
    }
    const values=new Map();
    for(const [label,value] of entries){
      const count=publicNumber(value);
      if(count===null) continue;
      if(!values.has(label)) values.set(label,new Set());
      values.get(label).add(count);
    }
    entries=[...values].filter(([,counts])=>counts.size===1).map(([label,counts])=>[label,[...counts][0]]);
    entries.push(["페이지 내 링크 수",doc.querySelectorAll("a[href]").length],["페이지 내 이미지 요소 수",doc.querySelectorAll("img").length]);
  }
  entries=entries.filter(([,value])=>publicNumber(value)!==null);
  if(!entries.length) throw new Error(url.hostname+" · 확인 가능한 공개 수치가 없어요. 분석 도구에서 내려받은 파일을 업로드하세요.");
  const name=bluesky ? "@"+bluesky[1] : github ? url.pathname.replace(/^\/|\/$/g,"") : url.hostname;
  return {name,kind:"link",url:url.href,endpoint,observed:new Date().toISOString(),sheets:[{name:"공개 스냅샷",load:async()=>[entries.map(([name])=>name),entries.map(([,value])=>publicNumber(value))]}]};
}

export function defaults(dates){
  const today=koreaDay();
  const last=dates.filter(day=>day<today).at(-1) || null;
  const end=last || dates.at(-1) || today;
  const start=shift(end,-27);
  return {start,end,from:shift(start,-28),to:shift(start,-1),filters:{},dimension:null,goal:""};
}

export function buildData(profile,dateColumn,dimensions){
  const result=[];
  let invalidDates=0;
  for(const row of profile.rows){
    const day=dateColumn===null ? null : parseDate(row[dateColumn],profile.excel);
    if(dateColumn!==null&&!day){invalidDates++;continue;}
    result.push({day,values:profile.columns.map((_,i)=>row[i]??"")});
  }
  return {rows:result,columns:profile.columns,dimensions,invalidDates,duplicates:profile.duplicates,extra:profile.extra,snapshot:dateColumn===null,dates:[...new Set(result.map(row=>row.day).filter(Boolean))].sort()};
}

export const segmentValue=(row,col)=>String(row.values[col]??"").trim()||"(미분류)";
export function aggregates(rows,metric){
  let n=0,d=0,count=0,missing=0;
  for(const row of rows){
    if(metric.kind==="ratio"){
      const numerator=num(row.values[metric.n]), denominator=num(row.values[metric.d]);
      if(numerator===null||denominator===null||denominator<0||(denominator===0&&numerator!==0)){missing++;continue;}
      n+=numerator;d+=denominator;count++;
    }else{
      const value=num(row.values[metric.index]);
      if(value===null){missing++;continue;}
      n+=value;count++;
    }
  }
  const value=metric.kind==="ratio" ? (d>0 ? 100*n/d : null) : !count ? null : metric.kind==="mean" ? n/count : n;
  return {value,n,d,count,missing};
}
export function analyze(data,metric,settings){
  const match=(day,from,to)=>day && day>=from&&day<=to;
  const rows=data.rows.filter(row=>Object.entries(settings.filters).every(([key,value])=>segmentValue(row,key)===value));
  const current=data.snapshot ? rows : rows.filter(row=>match(row.day,settings.start,settings.end));
  const previous=data.snapshot ? [] : rows.filter(row=>match(row.day,settings.from,settings.to));
  return {current,previous,a:aggregates(current,metric),b:aggregates(previous,metric)};
}
export function series(rows,metric,start,end,step){
  const count=distance(start,end)+1;
  const bins=Array.from({length:Math.ceil(count/step)},()=>[]);
  for(const row of rows){
    const index=Math.floor(distance(start,row.day)/step);
    if(bins[index]) bins[index].push(row);
  }
  return bins.map((items,i)=>({day:shift(start,i*step),end:shift(start,Math.min((i+1)*step,count)-1),value:aggregates(items,metric).value,items}));
}
export function contributions(answer,metric,dim){
  const groups=new Map();
  for(const [key,rows] of [["a",answer.current],["b",answer.previous]]){
    for(const row of rows){
      const name=segmentValue(row,dim);
      if(!groups.has(name)) groups.set(name,{name,a:[],b:[]});
      groups.get(name)[key].push(row);
    }
  }
  return [...groups.values()].map(group=>{
    const a=aggregates(group.a,metric),b=aggregates(group.b,metric);
    let change=null,contribution=null,weightEffect=null,rateEffect=null;
    if(metric.kind==="sum"&&answer.a.value!==null&&answer.b.value!==null&&(!group.a.length||a.value!==null)&&(!group.b.length||b.value!==null)){
      change=(a.value??0)-(b.value??0);
      contribution=answer.a.value-answer.b.value ? 100*change/(answer.a.value-answer.b.value) : null;
    } else if(metric.kind==="ratio"){
      if(a.value!==null&&b.value!==null) change=a.value-b.value;
      if(answer.a.d>0&&answer.b.d>0&&(!group.a.length||a.count>0)&&(!group.b.length||b.count>0)){
        const wa=a.d/answer.a.d,wb=b.d/answer.b.d;
        const ra=a.value??b.value??0,rb=b.value??a.value??0;
        weightEffect=(wa-wb)*(ra+rb)/2;
        rateEffect=(ra-rb)*(wa+wb)/2;
        contribution=weightEffect+rateEffect;
      }
    } else if(a.value!==null&&b.value!==null) change=a.value-b.value;
    return {name:group.name,a:a.value,b:b.value,change,contribution,weightEffect,rateEffect};
  });
}
