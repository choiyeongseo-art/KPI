import {readFile,readLink,profile,candidates,buildData,defaults,koreaDay,shift,distance,num,aggregates,analyze,series,contributions,segmentValue} from "./data.js";
import {accountLink,hasConnection,socialSnapshot} from "./social.js";

const paths={
activity:'<path d="M3 12h4l3-7 4 14 3-7h4"/>', plus:'<path d="M12 5v14M5 12h14"/>',
grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
link:'<path d="M10 13a4 4 0 0 0 6 .5l4-4a4 4 0 0 0-5.7-5.7L12 6m2 5a4 4 0 0 0-6-.5l-4 4a4 4 0 1 0 5.7 5.7l2.3-2.3"/>',
upload:'<path d="M12 16V4m-4 4 4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
spark:'<path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3z"/>',
lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4"/>',
menu:'<path d="M4 6h16M4 12h16M4 18h16"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>',
clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
delta:'<path d="M4 18 10 12l4 4 6-8m-5 0h5v5"/>',
target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
file:'<path d="M7 3h7l5 5v13H6V3h1zm7 0v6h5M9 13h6m-6 4h6"/>',
chart:'<path d="M4 4v16h16M8 15l3-4 4 2 5-6"/>',
filter:'<path d="M4 6h16M7 12h10m-7 6h4"/>'
};
const icon=(name)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>';
const $=selector=>document.querySelector(selector);
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,letter=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[letter]);
const fmtNumber=new Intl.NumberFormat("ko-KR",{maximumFractionDigits:2});
const fmt=(value,unit="")=>value===null||value===undefined?"—":fmtNumber.format(value)+unit;
const signed=(value,unit="")=>value===null||value===undefined?"—":(value>0?"+":"")+fmt(value,unit);
const short=date=>date?.slice(5)?.replace("-",".")||"—";
const dateLabel=date=>date.replaceAll("-",".");
const period=(a,b)=>a===b?dateLabel(a):dateLabel(a)+" – "+dateLabel(b);
const currentTime=value=>new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"medium",timeStyle:"short"}).format(new Date(value));
const storageKey="kpi-studio-v1";
const selfId=()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2);
let selection=[], mapping=[], busy=false, resize, drawTicket, storageFailed=false;
let groups=[], prefs={}, active="overview";
const connections={};
let connectionPlatform="youtube",resumeAnalysis=false;
try{
  const saved=JSON.parse(localStorage.getItem(storageKey)||"{}");
  groups=saved.groups||[];
  prefs=saved.prefs||{};
  active=saved.active||"overview";
}catch{storageFailed=true;}
for(const element of document.querySelectorAll("[data-icon]")) element.innerHTML=icon(element.dataset.icon);

function save(){
  const savedGroups=groups.filter(group=>!group.providerIdentity);
  const savedPrefs=Object.fromEntries(Object.entries(prefs).filter(([key])=>savedGroups.some(group=>key.startsWith(group.id+":"))));
  const savedActive=savedGroups.some(group=>active.startsWith(group.id+":"))?active:"overview";
  try{localStorage.setItem(storageKey,JSON.stringify({groups:savedGroups,prefs:savedPrefs,active:savedActive}));storageFailed=false;}
  catch{storageFailed=true;}
}
function status(message=""){
  $("#status").textContent=message;
  $("#status").hidden=!message;
}
function setBusy(value){
  busy=value;
  $("#analyze").disabled=value;
  $("#upload").disabled=value;
  $("#analyze-label").textContent=value?"데이터 확인 중":"분석 시작";
}
function drawer(open){
  $("#sidebar").classList.toggle("open", open);
  $("#scrim").hidden=!open;
  $("#menu").setAttribute("aria-expanded",String(open));
}
function kpis(){return groups.flatMap(group=>group.metrics.map(metric=>({group,metric,key:group.id+":"+metric.id}))); }
function getSettings(item){
  return prefs[item.key] ||= {...defaults(item.group.dates),dimension:item.group.dimensions[0]??null};
}
function sourceName(group){
  return group.kind==="sample"?"웹 성과 예시":(group.platform?group.platform+" · ":"")+group.name+(group.kind==="file"&&group.sheet!=="CSV"?" · "+group.sheet:"");
}
const accountKey=group=>"account:"+group.id;
function navigate(key){
  active=key;
  save();
  drawer(false);
  render();
}
function navButton(label,key,shape,selected,account=false){
  return '<button class="nav-item'+(account?' nav-account':'')+'" type="button" data-nav="'+escapeHtml(key)+'" '+(selected?'aria-current="page"':'')+'>'+icon(shape)+'<span>'+escapeHtml(label)+'</span></button>';
}
function navigation(){
  $("#navigation").innerHTML=navButton("전체 보기","overview","grid",active==="overview")+'<div class="nav-section">내 KPI</div>'+
    (groups.length ? groups.map(group=>(group.providerIdentity
      ? navButton(sourceName(group),accountKey(group),"grid",active===accountKey(group),true)
      : '<div class="nav-source" title="'+escapeHtml(sourceName(group))+'">'+escapeHtml(sourceName(group))+'</div>')+
      group.metrics.map(metric=>navButton(metric.name,group.id+":"+metric.id,"activity",active===group.id+":"+metric.id)).join("")).join("")
      : '<p class="nav-note">분석을 시작하면 KPI가 여기에 표시돼요.</p>');
}
function stat(title,value,hint,shape){
  return '<div class="stat"><div class="stat-label">'+icon(shape)+escapeHtml(title)+'</div><strong>'+escapeHtml(value)+'</strong><small>'+escapeHtml(hint)+'</small></div>';
}
function header(title,sub,actions="",sample=false){
  return '<header class="view-header"><div>'+(sample?'<span class="pill">샘플 데이터</span>':'')+'<h1>'+escapeHtml(title)+'</h1><p>'+escapeHtml(sub)+'</p></div>'+(actions?'<div class="header-actions">'+actions+'</div>':'')+'</header>';
}
function legend(){
  return '<div class="legend"><span><i class="key"></i> 대상 기간</span><span><i class="key compare"></i> 비교 기간</span></div>';
}
function emptyOverview(){
  return header("KPI 대시보드","데이터를 연결하고 기간별 성과와 변동을 확인하세요.",'<button class="soft" type="button" data-example>'+icon("chart")+' 예시 보기</button>')+
    '<div class="summary-grid">'+stat("현재 값","—","대상 기간의 집계", "activity")+stat("비교 기간 값","—","비교 기간의 집계","clock")+stat("증감","—","두 기간의 변화","delta")+stat("목표 달성률","—","설정된 목표 기준","target")+'</div>'+
    '<div class="analysis-grid"><section class="panel"><div class="panel-head"><div><h2>KPI 추이</h2><p>대상 기간과 비교 기간을 함께 살펴보세요.</p></div>'+legend()+'</div><div class="empty-chart"><div class="empty-callout"><div class="empty-icon">'+icon("activity")+'</div><strong>첫 데이터를 연결해 보세요</strong><p>위에 링크를 붙여넣거나 CSV · XLSX 파일을 추가하세요.</p><button class="primary" type="button" data-upload>'+icon("upload")+' 데이터 파일 선택</button></div></div></section>'+
    '<section class="panel"><div class="panel-head"><div><h2>주요 변동 구간</h2><p>최근 성과가 크게 달라진 시점을 확인하세요.</p></div></div><div class="side-insight"><div class="insight-main"><strong>—</strong><small>시계열 데이터 연결 후 표시됩니다.</small></div><div class="steps"><div class="step"><span>'+icon("file")+'</span>데이터 확인</div><div class="step"><span>'+icon("filter")+'</span>분석할 KPI 선택</div><div class="step"><span>'+icon("chart")+'</span>추이와 기여도 확인</div></div></div></section></div>'+
    '<section class="segments"><div class="panel-head"><h2>세그먼트별 기여도</h2></div><p class="muted">채널, 지역 등의 분해 기준이 있는 데이터를 연결하면 기여도를 볼 수 있어요.</p></section>';
}
function overview(items,account){
  if(!items.length) return emptyOverview();
  const cards=items.map(item=>{
    const {group,metric,key}=item,s=getSettings(item);
    const {a,b,current}=analyze(group,metric,s);
    const difference=a.value!==null&&b.value!==null?a.value-b.value:null;
    const dateText=account?metric.definition:group.snapshot ? (group.observed?"스냅샷 · "+currentTime(group.observed):"업로드 데이터 스냅샷") : period(s.start,s.end);
    const spark=group.snapshot?[]:series(current,metric,s.start,s.end,Math.max(1,Math.ceil((distance(s.start,s.end)+1)/28)));
    return '<button class="overview-card" type="button" data-nav="'+escapeHtml(key)+'"><span class="overview-name">'+icon("activity")+escapeHtml(metric.name)+'</span><strong>'+escapeHtml(fmt(a.value,metric.unit))+'</strong>'+
      (account?"":'<small>'+escapeHtml(difference===null?"비교 데이터 없음":signed(difference,metric.kind==="ratio"?"%p":"")+" 변화")+'</small><canvas class="spark" aria-hidden="true" data-spark="'+escapeHtml(JSON.stringify(spark.map(bin=>bin.value)))+'"></canvas>')+
      '<small>'+escapeHtml(dateText)+(group.kind==="sample"?" · 샘플 데이터":"")+'</small></button>';
  }).join("");
  const actions='<button class="soft" type="button" data-example>'+icon("chart")+' 예시 보기</button>';
  if(account){
    const refresh='<button class="soft" type="button" data-refresh="'+escapeHtml(account.lookupUrl)+'">'+icon("clock")+' 다시 조회</button>';
    return header(account.name,account.platform+" 계정 KPI · "+currentTime(account.observed),refresh)+
      '<div class="overview-grid">'+cards+'</div><div class="account-note"><p>출처 <a href="'+escapeHtml(account.providerDocs)+'" target="_blank" rel="noopener noreferrer">'+escapeHtml(account.provider)+'</a> · <a href="'+escapeHtml(account.url)+'" target="_blank" rel="noopener noreferrer">원본 계정</a></p>'+
      account.providerNotes.map(note=>'<p>'+escapeHtml(note)+'</p>').join("")+
      '<p>API 조회 결과는 현재 탭에서 확인할 수 있어요.</p></div>';
  }
  return header("KPI 대시보드",items.length+"개 지표 · "+groups.length+"개 데이터 소스",actions)+'<div class="overview-grid">'+cards+'</div>';
}
function filterDate(id,title,value){
  return '<label class="filter"><span>'+title+'</span><input type="date" data-date="'+id+'" value="'+escapeHtml(value)+'"></label>';
}
function filterFields(group,s){
  const dates=group.snapshot?"":filterDate("start","대상 시작",s.start)+filterDate("end","대상 종료",s.end)+filterDate("from","비교 시작",s.from)+filterDate("to","비교 종료",s.to);
  const dims=group.dimensions.map(dim=>{
    const values=[...new Set(group.rows.map(row=>segmentValue(row,dim)))].sort((a,b)=>a.localeCompare(b,"ko"));
    return '<label class="filter"><span>'+escapeHtml(group.columns[dim])+'</span><select data-filter="'+dim+'"><option value="">전체</option>'+
      values.map(value=>'<option value="'+escapeHtml(value)+'" '+(s.filters[dim]===value?"selected":"")+'>'+escapeHtml(value)+'</option>').join("")+'</select></label>';
  }).join("");
  return '<div class="filters" aria-label="기간과 조건">'+dates+dims+'<label class="filter goal"><span>목표값</span><input type="number" inputmode="decimal" step="any" data-goal value="'+escapeHtml(s.goal)+'" placeholder="미설정"></label><button class="text-button" type="button" data-reset>초기화</button></div>';
}
function binCaption(bin){
  return bin.day===bin.end?short(bin.day):short(bin.day)+"–"+short(bin.end);
}
function insight(bins,metric,group,dimension){
  let largest=null;
  for(let i=1;i<bins.length;i++){
    const next=bins[i],previous=bins[i-1];
    if(next.value===null||previous.value===null||distance(next.day,next.end)!==distance(previous.day,previous.end)) continue;
    const change=next.value-previous.value;
    if(change!==0&&(!largest||Math.abs(change)>Math.abs(largest.change))) largest={next,previous,change};
  }
  if(!largest) return '<p class="muted">같은 길이의 연속 집계 구간에서 주요 변동이 확인되면 표시됩니다.</p>';
  const {next,previous,change}=largest;
  let note='<p>[확인 필요] 변동의 원인을 판단할 추가 자료가 필요해요.</p>';
  if(dimension!==null&&metric.kind!=="mean"){
    const answer={current:next.items,previous:previous.items,a:aggregates(next.items,metric),b:aggregates(previous.items,metric)};
    const candidates=contributions(answer,metric,dimension).map(row=>({name:row.name,delta:metric.kind==="ratio"?row.contribution:row.change})).filter(row=>row.delta!==null&&Math.sign(row.delta)===Math.sign(change)).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
    if(candidates.length) note='<p>원인 후보 · '+escapeHtml(group.columns[dimension])+' <strong>'+escapeHtml(candidates[0].name)+'</strong> '+escapeHtml(signed(candidates[0].delta,metric.kind==="ratio"?"%p":""))+' 기여</p><p>[확인 필요] 원인으로 확인하려면 추가 자료가 필요해요.</p>';
  }
  return '<div class="insight-main"><small>'+escapeHtml(binCaption(previous)+" → "+binCaption(next))+'</small><strong>'+escapeHtml(signed(change,metric.kind==="ratio"?"%p":metric.unit))+'</strong><small>'+escapeHtml(fmt(previous.value,metric.unit)+" → "+fmt(next.value,metric.unit))+'</small></div>'+note;
}
function segments(group,metric,s,answer){
  if(!group.dimensions.length) return '<section class="segments"><h2>세그먼트별 기여도</h2><p class="muted">분해 기준으로 선택한 열이 없어요.</p></section>';
  const dim=group.dimensions.includes(s.dimension)?s.dimension:group.dimensions[0];
  const tabs=group.dimensions.map(value=>'<button type="button" data-dimension="'+value+'" aria-pressed="'+(value===dim)+'">'+escapeHtml(group.columns[value])+'</button>').join("");
  const all=contributions(answer,metric,dim);
  const magnitude=row=>metric.kind==="ratio"?row.contribution:row.change;
  const positive=all.filter(row=>magnitude(row)>0).sort((a,b)=>magnitude(b)-magnitude(a));
  const negative=all.filter(row=>magnitude(row)<0).sort((a,b)=>magnitude(a)-magnitude(b));
  const neutral=all.filter(row=>!magnitude(row)).sort((a,b)=>(b.a??-Infinity)-(a.a??-Infinity));
  const max=Math.max(1,...all.map(row=>Math.abs(magnitude(row)??0)));
  const bar=value=>{
    if(!value) return "";
    const width=Math.abs(value)/max*50;
    return '<span class="bar-track" aria-hidden="true"><i class="'+(value<0?"neg":"")+'" style="--left:'+(value>0?50:50-width)+'%;--right:'+(value>0?50-width:50)+'%"></i></span>';
  };
  const rowHtml=row=>{
    const unit=metric.kind==="ratio"?"%p":metric.unit;
    const contribUnit=metric.kind==="ratio"?"%p":"%";
    const name=escapeHtml(row.name);
    return '<tr><td><button class="seg-label" type="button" data-segment="'+name+'" data-col="'+dim+'">'+name+'</button></td><td>'+escapeHtml(fmt(row.a,metric.unit))+'</td><td>'+escapeHtml(fmt(row.b,metric.unit))+'</td><td>'+escapeHtml(signed(row.change,unit))+bar(magnitude(row))+'</td><td>'+escapeHtml(signed(row.contribution,contribUnit))+'</td>'+
    (metric.kind==="ratio"?'<td>'+escapeHtml(signed(row.weightEffect,"%p"))+'</td><td>'+escapeHtml(signed(row.rateEffect,"%p"))+'</td>':"")+'</tr>';
  };
  const explain=group.snapshot?"스냅샷의 세그먼트별 집계입니다.":metric.kind==="mean"?"단순 평균 지표는 기여도를 계산할 수 없어요.":metric.kind==="ratio"?"기여도는 분모 비중 변화와 세그먼트 내부 비율 변화의 합입니다.":answer.a.value!==null&&answer.a.value===answer.b.value?"전체 변화량이 0이라 기여율 대신 변화량을 표시합니다.":"변화량 기준 증가·감소 항목을 확인하세요. 기여율은 세그먼트 변화량 ÷ 전체 변화량입니다.";
  const rows=[...positive,...negative,...neutral];
  const table=(list)=>'<div class="table-wrap"><table><thead><tr><th scope="col">세그먼트</th><th scope="col">현재</th><th scope="col">비교</th><th scope="col">변화량</th><th scope="col">기여도</th>'+(metric.kind==="ratio"?'<th scope="col">비중 효과</th><th scope="col">내부 변화</th>':"")+'</tr></thead><tbody>'+list.map(rowHtml).join("")+'</tbody></table></div>';
  const body=(!rows.length?'<p class="muted">선택한 조건에 해당하는 세그먼트가 없어요.</p>':rows.length<=10?table(rows):table([...positive.slice(0,5),...negative.slice(0,5),...neutral.slice(0,Math.max(0,10-Math.min(positive.length,5)-Math.min(negative.length,5)))])+'<details class="more"><summary>전체 세그먼트 '+rows.length+'개 보기</summary>'+table(rows)+'</details>');
  return '<section class="segments"><div class="panel-head"><div><h2>세그먼트별 기여도</h2><p>'+explain+'</p></div><div class="tabset" aria-label="분해 기준">'+tabs+'</div></div>'+body+'</section>';
}
function formula(group,metric){
  if(metric.definition) return metric.definition;
  if(metric.kind==="ratio") return "100 × "+group.columns[metric.n]+" 합계 ÷ "+group.columns[metric.d]+" 합계";
  if(metric.kind==="mean") return group.columns[metric.index]+"의 유효 숫자 단순 평균 (가중치 미설정)";
  return group.columns[metric.index]+"의 유효 숫자 합계";
}
function sources(group,metric,s,answer,step){
  const warnings=[];
  if(group.duplicates) warnings.push("완전히 같은 행 "+group.duplicates+"개가 원본에 포함돼 있어요. 집계에 포함했습니다.");
  if(group.invalidDates) warnings.push("날짜를 읽을 수 없는 행 "+group.invalidDates+"개를 제외했어요.");
  if(group.extra) warnings.push("헤더 뒤에 값이 있는 행 "+group.extra+"개에서 매핑되지 않은 열을 제외했어요.");
  if(answer.a.missing+answer.b.missing) warnings.push("선택 기간에서 값이 비어 있거나 지표 계산에 사용할 수 없는 행 "+(answer.a.missing+answer.b.missing)+"개를 제외했어요.");
  if(!group.snapshot){
    const expected=distance(s.start,s.end)+distance(s.from,s.to)+2;
    const covered=new Set(answer.current.map(row=>row.day)).size+new Set(answer.previous.map(row=>row.day)).size;
    if(covered<expected) warnings.push((expected-covered)+"일은 선택한 기간·필터에 집계할 행이 없어요. 추이에서 빈 구간으로 처리합니다.");
    if(distance(s.start,s.end)!==distance(s.from,s.to)) warnings.push("대상 기간과 비교 기간의 일수가 달라요.");
    if(s.end>=koreaDay()||s.to>=koreaDay()) warnings.push("오늘 이후 날짜가 포함되어 있어 부분 집계일 수 있어요.");
  }
  if(metric.kind==="mean") warnings.push("단순 평균입니다. 공식 집계에 가중치가 필요한지 확인하세요.");
  if(group.providerIdentity) warnings.push(...group.providerNotes);
  else if(group.kind==="link"&&group.snapshot) warnings.push("웹·SNS 공개 응답의 수치는 조회 시점에 확인한 값입니다. 방문·전환·매출에는 승인된 분석 데이터가 필요해요.");
  if(storageFailed) warnings.push("브라우저 저장 공간에 현재 분석을 기록하지 못했어요. 새로고침 전에 원본 파일을 보관하세요.");
  const dateText=group.snapshot?(group.observed?"공개 조회 스냅샷 · "+currentTime(group.observed):"날짜 미매핑 · 업로드 데이터 전체"):"대상 "+period(s.start,s.end)+" / 비교 "+period(s.from,s.to);
  const filters=Object.entries(s.filters).map(([dim,value])=>group.columns[dim]+" = "+value).join(", ")||"전체";
  const line=(name,value)=>'<dt>'+name+'</dt><dd>'+escapeHtml(value)+'</dd>';
  const origin=group.url?'<dt>원본 출처</dt><dd><a href="'+escapeHtml(group.url)+'" target="_blank" rel="noopener noreferrer">'+escapeHtml(group.url)+'</a></dd>':line("원본 출처",group.kind==="sample"?"샘플 데이터 · 앱에 포함된 예시":group.name+" · "+group.sheet);
  const provider=group.provider?'<dt>조회 API</dt><dd><a href="'+escapeHtml(group.providerDocs)+'" target="_blank" rel="noopener noreferrer">'+escapeHtml(group.provider)+'</a></dd>':"";
  return {warnings,content:'<details class="source"><summary>데이터 기준 및 출처'+(warnings.length?" · 확인 필요 "+warnings.length+"건":"")+'</summary><dl>'+origin+provider+(group.endpoint&&group.endpoint!==group.url?line("조회 엔드포인트",group.endpoint):"")+line("적용 기간",dateText)+line("적용 필터",filters)+line("지표 정의",formula(group,metric))+line("집계 단위",group.snapshot?"스냅샷":step+"일 · Asia/Seoul (KST)")+line("분석 갱신",currentTime(group.updated))+'</dl>'+
    (warnings.length?'<ul>'+warnings.map(warning=>'<li>[확인 필요] '+escapeHtml(warning)+'</li>').join("")+'</ul>':"")+'</details>'};
}
function detail(item){
  const {group,metric}=item,s=getSettings(item),answer=analyze(group,metric,s);
  const {a,b}=answer;
  const difference=a.value!==null&&b.value!==null?a.value-b.value:null;
  const relative=difference!==null&&b.value!==0?100*difference/Math.abs(b.value):null;
  const goal=num(s.goal),attainment=a.value!==null&&goal!==null&&goal>0?100*a.value/goal:null;
  const atLeastOne=Math.max(distance(s.start,s.end),distance(s.from,s.to))+1;
  const step=atLeastOne>180?7:1;
  const current=group.snapshot?[]:series(answer.current,metric,s.start,s.end,step);
  const previous=group.snapshot?[]:series(answer.previous,metric,s.from,s.to,step);
  const src=sources(group,metric,s,answer,step);
  const summary=stat("현재 값",fmt(a.value,metric.unit),group.snapshot?"스냅샷":period(s.start,s.end),"activity")+
    stat("비교 기간 값",fmt(b.value,metric.unit),group.snapshot?"기간 비교 없음":period(s.from,s.to),"clock")+
    stat("증감",signed(difference,metric.kind==="ratio"?"%p":metric.unit),relative===null?(b.value===0?"비교값 0 · 상대 증감률 계산 불가":"비교 데이터 없음"):signed(relative,"%")+" · 상대 증감률","delta")+
    stat("목표 달성률",fmt(attainment,"%"),goal===null?"목표 미설정":goal<=0?"양수 목표값이 필요해요":"목표 "+fmt(goal,metric.unit),"target");
  const count=Math.max(current.length,previous.length);
  const hasTrend=[...current,...previous].some(bin=>bin.value!==null);
  const plot=hasTrend?'<div class="plot"><canvas id="plot" role="img" aria-label="대상 기간과 비교 기간의 KPI 추이"></canvas></div><div class="plot-control"><label for="plot-point">구간 탐색</label><input type="range" id="plot-point" min="0" max="'+(count-1)+'" value="'+(count-1)+'" '+(count===1?"disabled":"")+'></div><div id="plot-readout" class="plot-readout" aria-live="polite"></div>'
    :'<div class="empty-chart"><div class="empty-callout"><div class="empty-icon">'+icon("chart")+'</div><strong>'+(group.snapshot?"스냅샷 지표":"표시할 데이터가 없어요")+'</strong><p>'+(group.snapshot?"날짜별 데이터 파일을 추가하면 추이를 볼 수 있어요.":"기간이나 필터를 바꿔 보세요.")+'</p></div></div>';
  const name=(group.kind==="sample"?"예시 데이터":sourceName(group))+" · "+formula(group,metric);
  const notice=src.warnings.length?'<button class="text-button" type="button" data-source>[확인 필요] '+src.warnings.length+'건</button>':"";
  return {current,previous,metric,hasTrend,html:header(metric.name,name,notice,group.kind==="sample")+filterFields(group,s)+'<div class="summary-grid">'+summary+'</div>'+
    '<div class="analysis-grid"><section class="panel"><div class="panel-head"><div><h2>KPI 추이</h2><p>'+(group.snapshot?"조회 가능한 값 한 시점":step+"일 단위 · 기간 시작부터 같은 순번으로 비교")+'</p></div>'+(!group.snapshot?legend():"")+'</div>'+plot+'</section>'+
    '<section class="panel"><div class="panel-head"><div><h2>주요 변동 구간</h2><p>대상 기간에서 가장 큰 변화</p></div></div><div class="side-insight">'+insight(current,metric,group,s.dimension)+'</div></section></div>'+
    segments(group,metric,s,answer)+src.content};
}

function pointsLine(context,values,x,y,stroke,dashed=false){
  context.strokeStyle=stroke;context.lineWidth=2;context.setLineDash(dashed?[5,4]:[]);
  context.beginPath();let started=false;
  values.forEach((value,i)=>{
    if(value===null){started=false;return;}
    if(started) context.lineTo(x(i),y(value));
    else context.moveTo(x(i),y(value));
    started=true;
  });
  context.stroke();context.setLineDash([]);
  context.fillStyle=stroke;
  values.forEach((value,i)=>{
    if(value===null||(values.length>42&&values[i-1]!=null&&values[i+1]!=null)) return;
    context.beginPath();context.arc(x(i),y(value),values[i-1]==null&&values[i+1]==null?3:1.6,0,Math.PI*2);context.fill();
  });
}
function setupCanvas(canvas){
  const box=canvas.getBoundingClientRect(),ratio=Math.min(window.devicePixelRatio||1,3);
  canvas.width=Math.max(1,Math.round(box.width*ratio));
  canvas.height=Math.max(1,Math.round(box.height*ratio));
  const context=canvas.getContext("2d");
  context.scale(ratio,ratio);
  return {context,w:box.width,h:box.height};
}
function drawSparks(){
  for(const canvas of document.querySelectorAll("[data-spark]")){
    const values=JSON.parse(canvas.dataset.spark);
    const usable=values.filter(value=>value!==null);
    const {context,w,h}=setupCanvas(canvas);
    if(!usable.length){context.strokeStyle="#cbd4dd";context.setLineDash([4,4]);context.beginPath();context.moveTo(0,h/2);context.lineTo(w,h/2);context.stroke();continue;}
    const lo=Math.min(...usable),hi=Math.max(...usable);
    pointsLine(context,values,i=>values.length===1?w/2:3+i*(w-6)/(values.length-1),value=>hi===lo?h/2:h-3-(h-6)*(value-lo)/(hi-lo),"#477fa9");
  }
}
function hookPlot(model){
  const canvas=$("#plot"),slider=$("#plot-point"),readout=$("#plot-readout");
  if(!canvas||!slider) return;
  const {current,previous,metric}=model;
  const values=[...current,...previous].map(bin=>bin.value).filter(value=>value!==null);
  const count=Math.max(current.length,previous.length);
  const min=Math.min(0,...values),max=Math.max(...values,min+1);
  const span=max-min,padding=span*.13,top=max+padding,bottom=min<0?min-padding:0;
  let selected=Math.max(current.findLastIndex(bin=>bin.value!==null),previous.findLastIndex(bin=>bin.value!==null),0),space=null;
  function draw(){
    const {context,w,h}=setupCanvas(canvas);
    const left=58,right=13,plotTop=12,plotBottom=h-27;
    const available=Math.max(1,w-left-right);
    const x=i=>left+(count===1?available/2:i*available/(count-1));
    const y=value=>plotBottom-(plotBottom-plotTop)*(value-bottom)/(top-bottom);
    space={left,available};
    context.font="11px system-ui";
    context.textAlign="right";context.textBaseline="middle";
    for(let i=0;i<=4;i++){
      const value=bottom+(top-bottom)*i/4,yy=y(value);
      context.strokeStyle="#dce3e9";context.lineWidth=1;
      context.beginPath();context.moveTo(left,yy);context.lineTo(w-right,yy);context.stroke();
      context.fillStyle="#596674";
      const tick=new Intl.NumberFormat("ko-KR",{notation:Math.abs(value)>=10000?"compact":"standard",maximumFractionDigits:1}).format(value);
      context.fillText(tick+(metric.unit==="%"?"%":""),left-7,yy);
    }
    const labels=[...new Set(Array.from({length:Math.min(count,5)},(_,i)=>Math.round(i*(count-1)/Math.max(1,Math.min(count,5)-1))))];
    context.textAlign="center";
    labels.forEach(i=>{
      context.fillStyle="#596674";
      context.fillText(short((current[i]||previous[i])?.day),Math.min(w-17,Math.max(left,x(i))),h-8);
    });
    pointsLine(context,previous.map(bin=>bin.value),x,y,"#788796",true);
    pointsLine(context,current.map(bin=>bin.value),x,y,"#477fa9");
    context.lineWidth=1;context.strokeStyle="#8aaec8";context.setLineDash([3,4]);
    context.beginPath();context.moveTo(x(selected),plotTop);context.lineTo(x(selected),plotBottom);context.stroke();context.setLineDash([]);
    for(const [bin,color] of [[current[selected],"#477fa9"],[previous[selected],"#788796"]]){
      if(bin?.value==null) continue;
      context.beginPath();context.fillStyle=color;context.arc(x(selected),y(bin.value),4,0,Math.PI*2);context.fill();
    }
  }
  function pick(i){
    selected=i;slider.value=String(i);
    const entry=(label,bin)=>label+" "+(bin?period(bin.day,bin.end)+" "+fmt(bin.value,metric.unit):"—");
    readout.textContent=entry("대상",current[i])+" · "+entry("비교",previous[i]);
    slider.setAttribute("aria-valuetext",readout.textContent);
    draw();
  }
  function pointer(event){
    if(!space) return;
    const offset=event.clientX-canvas.getBoundingClientRect().left-space.left;
    const i=Math.max(0,Math.min(count-1,Math.round(offset/space.available*(count-1))));
    if(i!==selected) pick(i);
  }
  canvas.addEventListener("pointermove",pointer);
  canvas.addEventListener("click",pointer);
  slider.addEventListener("input",()=>pick(Number(slider.value)));
  resize=new ResizeObserver(draw);
  resize.observe(canvas);
  pick(selected);
}
function render(){
  resize?.disconnect();
  cancelAnimationFrame(drawTicket);
  const items=kpis(),item=items.find(kpi=>kpi.key===active);
  const account=groups.find(group=>group.providerIdentity&&accountKey(group)===active);
  if(!item&&!account) active="overview";
  $("#breadcrumb").textContent=item?.metric.name||account?.name||"전체 보기";
  const group=item?.group||account;
  $("#active-source").hidden=!group;
  $("#active-source").textContent=group?sourceName(group)+" · 갱신 "+currentTime(group.updated):"";
  navigation();
  const model=item?detail(item):null;
  $("#view").innerHTML='<div class="view">'+(model?model.html:overview(account?items.filter(kpi=>kpi.group===account):items,account))+'</div>';
  drawTicket=requestAnimationFrame(()=>{
    if(model?.hasTrend) hookPlot(model);
    if(!model){drawSparks();resize=new ResizeObserver(drawSparks);resize.observe($("#view"));}
  });
}
function updateSetting(view,key,value){
  const item=kpis().find(kpi=>kpi.key===active);
  if(!item) return;
  const settings=getSettings(item);
  if(view==="date"){
    const proposed={...settings,[key]:value};
    if(!value||proposed.start>proposed.end||proposed.from>proposed.to||
       distance(proposed.start,proposed.end)>3659||distance(proposed.from,proposed.to)>3659){
      status("시작일부터 종료일까지 순서대로 선택하세요. 기간별 최대 10년까지 분석할 수 있어요.");
      render();return;
    }
    settings[key]=value;
  }else if(view==="filter"){
    if(value) settings.filters[key]=value;
    else delete settings.filters[key];
  }else if(view==="reset") prefs[item.key]={...defaults(item.group.dates),dimension:item.group.dimensions[0]??null};
  else settings[key]=value;
  status();
  save();
  render();
}

function fileChips(){
  $("#files").innerHTML=selection.map((file,index)=>'<span class="file-chip"><strong>'+escapeHtml(file.name)+'</strong><button type="button" aria-label="'+escapeHtml(file.name)+" 제거"+'" data-remove="'+index+'">×</button></span>').join("");
}
function addFiles(list){
  const files=[...list],good=files.filter(file=>/\.(csv|xlsx)$/i.test(file.name));
  const next=new Map([...selection,...good].map(file=>[file.name+"|"+file.size+"|"+file.lastModified,file]));
  selection=[...next.values()].slice(0,8);
  status(next.size>8?"한 번에 파일 8개까지 분석할 수 있어요.":good.length<files.length?"지원 형식은 CSV와 XLSX입니다.":"");
  fileChips();
}
async function setSheet(source,index){
  source.sheet=index;
  source.error="";
  source.profile=null;
  const sheet=source.sheets[index];
  try{
    if(!sheet) throw new Error("데이터 시트가 없어요.");
    const data=profile(await sheet.load(),sheet.excel);
    source.profile=data;
    source.date=data.dateColumns[0]??null;
    source.dims=[...data.dimensions].filter(i=>i!==source.date);
    resetCandidates(source);
  }catch(error){source.error=error.message;}
}
function resetCandidates(source){
  if(!source.profile) return;
  source.metrics=candidates(source.profile,source.date,source.dims);
  const recommended=source.metrics.filter(metric=>metric.recommended);
  source.chosen=new Set((recommended.length?recommended:source.metrics.filter(metric=>metric.kind!=="mean").length?source.metrics.filter(metric=>metric.kind!=="mean"):source.metrics).map(metric=>metric.id));
}
function mappingDialog(){
  const html=mapping.map((source,i)=>{
    const sheetControl=source.sheets.length>1?'<label class="filter"><span>시트</span><select data-sheet="'+i+'">'+source.sheets.map((sheet,index)=>'<option value="'+index+'" '+(index===source.sheet?"selected":"")+'>'+escapeHtml(sheet.name)+'</option>').join("")+'</select></label>':"";
    if(!source.profile) return '<section class="mapping-section"><h3>'+escapeHtml(source.name)+'</h3>'+sheetControl+'<p class="muted">[확인 필요] '+escapeHtml(source.error||"시트를 확인 중이에요.")+'</p></section>';
    const {columns,rows}=source.profile;
    const dateOptions=columns.map((name,index)=>'<option value="'+index+'" '+(index===source.date?"selected":"")+'>'+escapeHtml(name)+'</option>').join("");
    const dates=buildData(source.profile,source.date,source.dims).dates;
    const shown=columns.slice(0,8);
    const choices=source.metrics.map(metric=>'<label title="'+escapeHtml(formula(source.profile,metric))+'"><input type="checkbox" data-metric="'+metric.id+'" data-map="'+i+'" '+(source.chosen.has(metric.id)?"checked":"")+'><span>'+escapeHtml(metric.name)+(metric.kind==="mean"?" · 단순 평균":"")+'</span></label>').join("");
    const dims=columns.map((name,index)=>index===source.date?"":'<label><input type="checkbox" data-dim-map="'+index+'" data-map="'+i+'" '+(source.dims.includes(index)?"checked":"")+'><span>'+escapeHtml(name)+'</span></label>').join("");
    return '<section class="mapping-section"><h3>'+escapeHtml(source.name)+'</h3><p class="muted">'+rows.length.toLocaleString("ko-KR")+'개 행 · '+escapeHtml(dates.length?period(dates[0],dates.at(-1)):source.date===null?"스냅샷":"[확인 필요] 날짜를 읽을 수 있는 행이 없어요.")+'</p><div class="mapping-controls">'+sheetControl+
      '<label class="filter"><span>날짜 열</span><select data-date-map="'+i+'"><option value="">없음 · 스냅샷</option>'+dateOptions+'</select></label></div>'+
      '<div class="mapping-preview"><table aria-label="데이터 미리보기"><thead><tr>'+shown.map(name=>'<th scope="col">'+escapeHtml(name)+'</th>').join("")+'</tr></thead><tbody>'+rows.slice(0,2).map(row=>'<tr>'+shown.map((_,index)=>'<td>'+escapeHtml(row[index])+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>'+
      '<details><summary>분해 기준 '+source.dims.length+'개</summary><div class="mapping-options">'+dims+'</div></details><p class="muted">생성할 KPI</p><div class="mapping-options">'+(choices||'<p class="muted">매핑 후 수치 열을 확인하세요.</p>')+'</div></section>';
  }).join("");
  $("#mapping-content").innerHTML=html;
  checkBuild();
}
function checkBuild(){
  $("#build").disabled=!mapping.some(source=>source.chosen?.size&&source.profile&&(source.date===null||source.profile.rows.some(row=>buildData({...source.profile,rows:[row]},source.date,[]).dates.length)));
}
function renderConnection(){
  const youtube=connectionPlatform==="youtube";
  const name=youtube?"YouTube":"Instagram";
  const saved=connections[connectionPlatform];
  for(const button of $("#account-connection").querySelectorAll("[data-provider]")){
    button.setAttribute("aria-pressed",String(button.dataset.provider===connectionPlatform));
  }
  $("#connect-title").textContent=name+" 연결";
  $("#connect-detail").textContent=youtube
    ?"YouTube Data API v3 키를 연결하면 채널 링크에서 공개 지표를 가져올 수 있어요."
    :"Meta 앱으로 권한을 받은 프로페셔널 계정 ID와 액세스 토큰을 연결하세요.";
  $("#connection-fields").innerHTML=youtube
    ? '<label>YouTube Data API 키<textarea id="connection-secret" rows="1" autocomplete="off" spellcheck="false" required></textarea></label><a href="https://developers.google.com/youtube/v3/getting-started" target="_blank" rel="noopener noreferrer">Google API 키 설정 안내</a>'
    : '<label>연동한 Instagram 프로페셔널 계정 ID<input id="connection-id" type="text" inputmode="numeric" autocomplete="off" pattern="[0-9]{5,30}" required></label><label>Meta 액세스 토큰<textarea id="connection-secret" rows="1" autocomplete="off" spellcheck="false" required></textarea></label><a href="https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/business-discovery" target="_blank" rel="noopener noreferrer">Meta Business Discovery 연결 안내</a>';
  if(!youtube&&saved) $("#connection-id").value=saved.accountId;
  $("#clear-connection").hidden=!saved;
  $("#save-connection").textContent=resumeAnalysis?"연결하고 분석":"연결";
}
function connect(platform,resume=false){
  connectionPlatform=platform;
  resumeAnalysis=resume;
  renderConnection();
  $("#account-connection").showModal();
}
function saveSocial(snapshot){
  const index=groups.findIndex(group=>group.connectionPlatform===snapshot.connectionPlatform&&group.providerIdentity===snapshot.providerIdentity);
  const group={...snapshot,id:index===-1?selfId():groups[index].id};
  if(index===-1) groups.push(group);
  else groups[index]=group;
  return group;
}
async function startAnalysis(event){
  event?.preventDefault();
  if(busy) return;
  const url=$("#url").value.trim();
  if(!url&&!selection.length){status("링크를 입력하거나 CSV · XLSX 파일을 선택하세요.");$("#url").focus();return;}
  let social;
  try{social=url?accountLink(url):null;}
  catch(error){status(error.message);return;}
  const connection=connections[social?.platform];
  if(social&&!hasConnection(social,connection)){
    status(social.name+" API 연결 정보를 입력하면 계정 KPI를 조회합니다.");
    connect(social.platform,true);
    return;
  }
  setBusy(true);status("데이터 출처와 사용할 수 있는 열을 확인하는 중이에요.");
  const tasks=[...selection.map(file=>[file.name,()=>readFile(file)]),...(url?[[url,()=>readLink(url)]]:[])];
  if(social) tasks[tasks.length-1]=[social.name,()=>socialSnapshot(social,connection)];
  const results=await Promise.allSettled(tasks.map(([,load])=>load()));
  mapping=[];
  const failed=[];
  let account;
  for(let i=0;i<results.length;i++){
    const result=results[i];
    if(result.status==="fulfilled"){
      if(result.value.providerIdentity) account=saveSocial(result.value);
      else mapping.push(result.value);
    }
    else failed.push(tasks[i][0]+": "+result.reason.message);
  }
  await Promise.all(mapping.map(source=>setSheet(source,0)));
  setBusy(false);
  const note=failed.join(" · ");
  if(account){
    navigate(accountKey(account));
    $("#url").value="";
  }
  status(note||(account?account.platform+" 계정의 KPI "+account.metrics.length+"개를 불러왔어요.":mapping.length>1?"여러 출처에서 KPI를 추출했어요. 출처별로 생성합니다.":""));
  if(mapping.length){
    mappingDialog();
    if(failed.length) $("#mapping-content").insertAdjacentHTML("afterbegin",'<p class="muted" role="status">'+escapeHtml(note)+'</p>');
    $("#mapping").showModal();
  }
}
function buildDashboards(){
  const added=[];
  for(const source of mapping){
    if(!source.profile||!source.chosen?.size) continue;
    const data=buildData(source.profile,source.date,source.dims);
    if(!data.rows.length) continue;
    added.push({...data,id:selfId(),name:source.name,sheet:source.sheets[source.sheet].name,kind:source.kind,url:source.url,endpoint:source.endpoint,observed:source.observed,updated:new Date().toISOString(),metrics:source.metrics.filter(metric=>source.chosen.has(metric.id))});
  }
  if(!added.length)return;
  groups.push(...added);
  $("#mapping").close();
  mapping=[];selection=[];$("#file").value="";$("#url").value="";
  fileChips();
  navigate(added[0].id+":"+added[0].metrics[0].id);
  status(added.reduce((sum,group)=>sum+group.metrics.length,0)+"개 KPI를 생성했어요."+(storageFailed?" 브라우저 저장 공간이 부족해요.":""));
}
function sample(){
  const existing=groups.find(group=>group.kind==="sample");
  if(existing){navigate(existing.id+":"+existing.metrics[0].id);return;}
  const end=shift(koreaDay(),-1);
  const header=["날짜","채널","지역","세션","전환수","매출"];
  const rows=[header];
  const channels=["자연 검색","유료 검색","소셜","직접 유입"];
  for(let i=0;i<56;i++){
    for(const [index,channel] of channels.entries()){
      const online=Math.round(110-index*13+i*2.1+Math.sin(i*.54+index)*19+(i>=40&&index===0?56:0));
      const sales=Math.max(1,Math.round(online*(.054+index*.01)+Math.cos(i*.62+index)*1.8));
      rows.push([shift(end,i-55),channel,index%2?"수도권 외":"수도권",online,sales,sales*(26500+index*6500)]);
    }
  }
  const parsed=profile(rows);
  const data=buildData(parsed,0,[1,2]);
  const metrics=candidates(parsed,0,[1,2]).map(metric=>metric.name==="매출"?{...metric,unit:"원"}:metric);
  const group={...data,id:selfId(),name:"웹 성과 예시",sheet:"샘플",kind:"sample",updated:new Date().toISOString(),metrics};
  groups.push(group);
  navigate(group.id+":"+metrics[0].id);
}
$("#intake").addEventListener("submit",startAnalysis);
$("#accounts").addEventListener("click",()=>{
  let platform=connectionPlatform;
  try{platform=accountLink($("#url").value.trim())?.platform||platform;}catch{}
  connect(platform);
});
$("#account-connection").addEventListener("click",event=>{
  const platform=event.target.closest("[data-provider]")?.dataset.provider;
  if(!platform||platform===connectionPlatform) return;
  connectionPlatform=platform;
  resumeAnalysis=false;
  renderConnection();
});
$("#close-connection").addEventListener("click",()=>$("#account-connection").close());
$("#clear-connection").addEventListener("click",()=>{
  delete connections[connectionPlatform];
  $("#account-connection").close();
  status("현재 탭의 API 연결 정보를 지웠어요.");
});
$("#account-connection").addEventListener("close",()=>{ $("#connection-fields").replaceChildren(); });
$("#connection-form").addEventListener("submit",event=>{
  event.preventDefault();
  const secret=$("#connection-secret");
  const value=secret.value.trim();
  if(!value){secret.value="";secret.reportValidity();return;}
  connections[connectionPlatform]=connectionPlatform==="youtube"
    ? {key:value}
    : {token:value,accountId:$("#connection-id").value};
  const run=resumeAnalysis;
  $("#account-connection").close();
  if(run) startAnalysis();
  else status("API 연결 정보를 설정했어요. 같은 탭에서 계정 링크를 입력해 분석을 시작하세요.");
});
$("#upload").addEventListener("click",()=>$("#file").click());
$("#file").addEventListener("change",event=>{addFiles(event.target.files);event.target.value="";});
$("#files").addEventListener("click",event=>{
  const button=event.target.closest("[data-remove]");
  if(!button||busy) return;
  selection.splice(Number(button.dataset.remove),1);fileChips();
});
const intake=$(".intake");
for(const eventName of ["dragenter","dragover"]) intake.addEventListener(eventName,event=>{event.preventDefault();if(!busy) intake.classList.add("drag");});
intake.addEventListener("dragleave",event=>{if(!intake.contains(event.relatedTarget)) intake.classList.remove("drag");});
intake.addEventListener("drop",event=>{event.preventDefault();intake.classList.remove("drag");if(!busy)addFiles(event.dataTransfer.files);});
$("#new").addEventListener("click",()=>{
  if(busy)return;
  selection=[];fileChips();status();$("#url").value="";navigate("overview");$("#url").focus();
});
$("#menu").addEventListener("click",()=>drawer(!$("#sidebar").classList.contains("open")));
$("#scrim").addEventListener("click",()=>{drawer(false);$("#menu").focus();});
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&$("#sidebar").classList.contains("open")){drawer(false);$("#menu").focus();}});
for(const selector of ["#close-mapping","#cancel-mapping"]) $(selector).addEventListener("click",()=>$("#mapping").close());
$("#build").addEventListener("click",buildDashboards);
$("#mapping-content").addEventListener("change",async event=>{
  const {dataset,value,checked}=event.target;
  if(dataset.sheet!==undefined){
    const source=mapping[+dataset.sheet];
    $("#build").disabled=true;
    event.target.disabled=true;
    await setSheet(source,+value);mappingDialog();
  }else if(dataset.dateMap!==undefined){
    const source=mapping[+dataset.dateMap];
    source.date=value===""?null:+value;
    source.dims=source.dims.filter(i=>i!==source.date);
    resetCandidates(source);mappingDialog();
  }else if(dataset.dimMap!==undefined){
    const source=mapping[+dataset.map],dim=+dataset.dimMap;
    source.dims=checked?[...source.dims,dim]:source.dims.filter(i=>i!==dim);
    resetCandidates(source);mappingDialog();
    $("#mapping-content").querySelector('[data-dim-map="'+dim+'"][data-map="'+dataset.map+'"]')?.closest("details")?.setAttribute("open","");
  }else if(dataset.metric!==undefined){
    const source=mapping[+dataset.map];
    if(checked) source.chosen.add(dataset.metric);else source.chosen.delete(dataset.metric);
    checkBuild();
  }
});
document.addEventListener("click",event=>{
  const button=event.target.closest("button");
  if(!button) return;
  const data=button.dataset;
  if(data.nav!==undefined) navigate(data.nav);
  if(data.upload!==undefined&&!busy) $("#file").click();
  if(data.example!==undefined) sample();
  if(data.dimension!==undefined) updateSetting("field","dimension",+data.dimension);
  if(data.segment!==undefined) updateSetting("filter",data.col,data.segment);
  if(data.reset!==undefined) updateSetting("reset");
  if(data.refresh!==undefined&&!busy){$("#url").value=data.refresh;startAnalysis();}
  if(data.source!==undefined){$(".source").open=true;$(".source").scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth",block:"center"});$(".source summary").focus({preventScroll:true});}
});
$("#view").addEventListener("change",event=>{
  const {dataset,value}=event.target;
  if(dataset.date) updateSetting("date",dataset.date,value);
  if(dataset.filter!==undefined) updateSetting("filter",dataset.filter,value);
  if(dataset.goal!==undefined) updateSetting("field","goal",value);
});
render();
