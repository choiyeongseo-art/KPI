const platforms = {
  youtube: {name:"YouTube", hosts:new Set(["youtube.com","www.youtube.com","m.youtube.com","music.youtube.com","youtu.be"])},
  instagram: {name:"Instagram", hosts:new Set(["instagram.com","www.instagram.com","m.instagram.com"])}
};
const IG_RESERVED = new Set(["about","accounts","api","developer","direct","explore","legal","p","reel","reels","stories","tv","web"]);
const YOUTUBE_TABS = new Set(["about","community","featured","live","playlists","podcasts","shorts","streams","videos","posts","search"]);
const PUBLIC_READER = "https://proxy.cors.dev/";
const READER_DOCS = "https://cors.dev/docs";

export function accountLink(input) {
  const raw = input.trim();
  let url;
  try { url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : "https://"+raw); }
  catch { return null; }
  const platform = Object.keys(platforms).find(key => platforms[key].hosts.has(url.hostname));
  if (!platform) return null;
  const name = platforms[platform].name;
  if (!["https:","http:"].includes(url.protocol) || url.username || url.password || url.port) {
    throw new Error(name+"의 공식 계정 링크를 입력하세요.");
  }
  let path;
  try { path = url.pathname.split("/").filter(Boolean).map(decodeURIComponent); }
  catch { throw new Error(name+" 링크의 주소 형식이 올바르지 않아요."); }
  if (platform === "instagram") {
    const username = (path[0] || "").toLowerCase();
    if (!/^[a-z\d._]{1,30}$/.test(username) || IG_RESERVED.has(username) ||
        !(path.length === 1 || path.length === 2 && ["reels","tagged"].includes(path[1]))) {
      throw new Error("Instagram 게시물·릴스 주소 대신 instagram.com/계정이름 형식의 프로필 링크를 입력하세요.");
    }
    return {platform,name,account:"@"+username,username,url:"https://www.instagram.com/"+username+"/"};
  }
  const [first="",second="",third=""] = path;
  if (url.hostname !== "youtu.be") {
    if (/^@[\p{L}\p{M}\p{N}_.·・-]+$/u.test(first) && (!second || YOUTUBE_TABS.has(second)) && path.length <= 2) {
      return {platform,name,account:first,handle:first,url:"https://www.youtube.com/"+encodeURIComponent(first).replace("%40","@")};
    }
    if (first === "channel" && /^UC[\w-]{22}$/.test(second) && (!third || YOUTUBE_TABS.has(third)) && path.length <= 3) {
      return {platform,name,account:second,channelId:second,url:"https://www.youtube.com/channel/"+second};
    }
    if (["user","c"].includes(first) && /^[\w.-]+$/.test(second) && (!third || YOUTUBE_TABS.has(third)) && path.length <= 3) {
      return {platform,name,account:second,url:"https://www.youtube.com/"+first+"/"+second};
    }
  }
  throw new Error("YouTube 영상 주소 대신 채널의 @핸들, /channel/ 또는 /user/ 링크를 입력하세요.");
}

const countSuffixes = {k:1000,m:1000000,b:1000000000,t:1000000000000,"천":1000,"만":10000,"억":100000000,"조":1000000000000};

export function publicCount(label) {
  if (typeof label === "number") {
    return Number.isSafeInteger(label) && label >= 0 ? {value:label} : null;
  }
  if (typeof label !== "string") return null;
  const text=label.trim();
  const match = text.match(/^(?<number>\d{1,3}(?:[, \u00a0\u202f]\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)(?:\s*(?<suffix>[kmbt천만억조])(?![a-z]))?/i);
  if (!match) return null;
  const {number,suffix}=match.groups;
  if (!suffix && (!/^\d+$|^\d{1,3}(?:[, \u00a0\u202f]\d{3})+$/.test(number) || /^[\d,.]/.test(text.slice(match[0].length)))) return null;
  const cleaned = suffix && /^\d+,\d{1,2}$/.test(number) ? number.replace(",",".") : number.replace(/[, \u00a0\u202f]/g,"");
  const value = Math.round(Number(cleaned)*(suffix ? countSuffixes[suffix.toLowerCase()] : 1));
  if (!Number.isSafeInteger(value) || value < 0) return null;
  return suffix ? {value,abbreviated:number+suffix} : {value};
}

function jsonObjectAt(html,start) {
  let depth=0, quoted=false, escape=false;
  for(let i=start;i<html.length;i++){
    const c=html[i];
    if(quoted){
      if(escape) escape=false;
      else if(c==="\\") escape=true;
      else if(c==='"') quoted=false;
    }else if(c==='"') quoted=true;
    else if(c==="{") depth++;
    else if(c==="}"&&--depth===0){
      try{return JSON.parse(html.slice(start,i+1));}catch{return null;}
    }
  }
  return null;
}

function youtubeFields(html,field) {
  const pattern=new RegExp('"'+field+'"\\s*:\\s*\\{',"g");
  return [...html.matchAll(pattern)].map(match=>jsonObjectAt(html,match.index+match[0].length-1)).filter(Boolean);
}

function oneText(value) {
  if(typeof value==="string") return value;
  if(typeof value?.content==="string") return value.content;
  if(typeof value?.simpleText==="string") return value.simpleText;
  return Array.isArray(value?.runs) ? value.runs.map(run=>run.text||"").join("") : "";
}

function metric(entries,id,name,unit,definition,input){
  const parsed=publicCount(input);
  if(parsed) entries.push({id,name,unit,definition,value:parsed.value,abbreviated:parsed.abbreviated});
}

export function youtubePublic(html,link){
  const about=youtubeFields(html,"aboutChannelViewModel").find(value=>/^UC[\w-]{22}$/.test(value.channelId || ""));
  if(!about || (link.channelId && about.channelId!==link.channelId)) return null;
  const meta=youtubeFields(html,"channelMetadataRenderer").find(value=>value.externalId===about.channelId);
  if(link.handle&&about.canonicalChannelUrl){
    let handle;
    try{handle=accountLink(about.canonicalChannelUrl)?.handle;}catch{return null;}
    if(handle && handle.toLowerCase()!==link.handle.toLowerCase()) return null;
  }
  const entries=[];
  metric(entries,"subscribers","구독자 수","명","YouTube 채널 정보에 공개된 구독자 수",oneText(about.subscriberCountText));
  metric(entries,"videos","공개 동영상 수","개","YouTube 채널 정보에 공개된 동영상 수",oneText(about.videoCountText));
  metric(entries,"views","채널 누적 조회수","회","YouTube 채널 정보에 공개된 누적 조회수",oneText(about.viewCountText));
  if(!entries.length) return null;
  const notes=[];
  if(entries.some(entry=>entry.abbreviated)) notes.push("‘약’이 붙은 수치는 플랫폼이 공개 페이지에 축약 표시한 값이에요.");
  if(entries.length<3) notes.push("공개 페이지에 표시되지 않은 채널 지표는 생략했어요.");
  return {identity:about.channelId,name:meta?.title || link.account,url:"https://www.youtube.com/channel/"+about.channelId,entries,notes};
}

function igContext(html,username) {
  for(const match of html.matchAll(/"contextJSON"\s*:\s*("(?:\\.|[^"\\])*")/g)){
    try{
      const {context}=JSON.parse(JSON.parse(match[1]));
      if(context?.username?.toLowerCase()===username && context.is_private!==true) return context;
    }catch{continue;}
  }
  return null;
}

function igMediaViews(entries,context,notes) {
  const posts=new Map();
  if(!Array.isArray(context.graphql_media)) return;
  for(const item of context.graphql_media){
    const post=item?.shortcode_media;
    if(!post?.shortcode || post.owner?.username?.toLowerCase()!==context.username.toLowerCase() ||
      post.owner?.is_private===true || post.like_and_view_counts_disabled===true) continue;
    posts.set(post.shortcode,post);
  }
  const count=(fields)=>{
    const values=[...posts.values()].map(post=>fields.map(field=>post[field]).find(v=>Number.isSafeInteger(v)&&v>=0)).filter(v=>v!==undefined);
    const total=values.reduce((sum,value)=>sum+value,0);
    return {n:values.length,total};
  };
  const views=count(["video_view_count","view_count"]);
  const plays=count(["video_play_count","play_count"]);
  const useViews=views.n>0;
  const result=useViews?views:plays;
  if(!result.n || !Number.isSafeInteger(result.total)) return;
  const label=useViews?"조회수":"재생수";
  metric(entries,"views","임베드 공개 영상 "+label+" 합계","회","임베드 게시물 "+posts.size+"개 중 "+label+"가 공개된 "+result.n+"개 영상의 합계",result.total);
  notes.push(label+"는 공개 임베드에서 집계 가능한 영상에 한정돼요.");
}

function attr(html,name){
  const re=new RegExp("(?:^|\\s)"+name+"\\s*=\\s*([\"'])(.*?)\\1","i");
  return html.match(re)?.[2]||"";
}
function htmlText(raw){
  const chars={amp:"&",quot:'"',apos:"'",nbsp:"\u00a0",lt:"<",gt:">"};
  return raw.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|nbsp|lt|gt);/gi,(full,code)=>{
    if(code[0]!=="#") return chars[code.toLowerCase()]??full;
    const ordinal=/^#x/i.test(code)?Number.parseInt(code.slice(2),16):Number(code.slice(1));
    return ordinal>0&&ordinal<=0x10ffff?String.fromCodePoint(ordinal):full;
  });
}
function igPublicDescription(html,username){
  const head=html.split(/<\/head\s*>/i,1)[0];
  const tag=[...head.matchAll(/<meta\b[^>]*>/gi)].find(match=>attr(match[0],"property")==="og:description");
  const description=tag?htmlText(attr(tag[0],"content")):"";
  const mentioned=description.match(/\(@([a-z\d._]+)\)/i)?.[1]?.toLowerCase();
  if(mentioned!==username) return null;
  const values=description.match(/^\s*(.*?)\s+Followers?\s*,\s*.*?\s+Following\s*,\s*(.*?)\s+Posts?\b/i);
  if(!values) return null;
  return {followers:values[1],posts:values[2]};
}

export function instagramPublic(html,link){
  const entries=[],notes=[];
  const context=igContext(html,link.username);
  if(context){
    metric(entries,"followers","팔로워 수","명","Instagram 공개 프로필 임베드에 표시된 팔로워 수",context.followers_count);
    metric(entries,"posts","게시물 수","개","Instagram 공개 프로필 임베드에 표시된 게시물 수",context.posts_count);
    igMediaViews(entries,context,notes);
  }else{
    const description=igPublicDescription(html,link.username);
    if(!description) return null;
    metric(entries,"followers","팔로워 수","명","Instagram 공개 프로필 설명에 표시된 팔로워 수",description.followers);
    metric(entries,"posts","게시물 수","개","Instagram 공개 프로필 설명에 표시된 게시물 수",description.posts);
  }
  if(!entries.length) return null;
  if(entries.some(entry=>entry.abbreviated)) notes.push("‘약’이 붙은 수치는 Instagram의 공개 프로필에 축약 표시된 값이에요.");
  if(!entries.some(entry=>entry.id==="views")) notes.push("이 공개 페이지에서 확인 가능한 영상 조회수나 재생수가 없어요.");
  return {identity:link.username,name:context?.full_name||link.account,entries,notes};
}

class PublicFetchError extends Error {
  constructor(message,status){
    super(message);
    this.status=status;
  }
}

async function publicHTML(url,platform,fetcher){
  let response;
  try{
    response=await fetcher(PUBLIC_READER+url,{credentials:"omit",redirect:"error",headers:{"Accept-Language":"en-US,en;q=0.9"},signal:AbortSignal.timeout(14000)});
  }catch{
    throw new PublicFetchError(platform+" 공개 페이지 조회 서비스에 연결하지 못했어요. 잠시 뒤 다시 시도하세요.");
  }
  if(response.status===429) throw new PublicFetchError(platform+" 공개 페이지의 요청이 제한됐어요. 잠시 뒤 다시 시도하세요.",429);
  if(!response.ok) throw new PublicFetchError(platform+" 공개 페이지를 읽을 수 없어요 (HTTP "+response.status+").",response.status);
  return response.text();
}

export async function socialSnapshot(link,fetcher=fetch) {
  let result,source,sourceLabel,name;
  if(link.platform==="youtube"){
    source=link.url+"/about?hl=en";
    sourceLabel="YouTube 공개 채널 정보";
    result=youtubePublic(await publicHTML(source,link.name,fetcher),link);
    name=result?.name;
  }else{
    source=link.url+"embed/";
    sourceLabel="Instagram 공개 프로필 임베드";
    try{result=instagramPublic(await publicHTML(source,link.name,fetcher),link);}
    catch(error){if(![403,404].includes(error.status)) throw error;}
    if(!result){
      source=link.url;
      sourceLabel="Instagram 공개 프로필 설명";
      result=instagramPublic(await publicHTML(source,link.name,fetcher),link);
    }
    name=result?.name===link.account?link.account:result?.name+" ("+link.account+")";
  }
  if(!result) throw new Error(link.name+" 계정의 공개 페이지에서 확인할 수 있는 KPI를 찾지 못했어요. 공개 계정인지 확인하거나 CSV·XLSX 파일을 올려 주세요.");
  const observed=new Date().toISOString();
  return {
    platform:link.name,connectionPlatform:link.platform,providerIdentity:result.identity,kind:"link",
    name,url:result.url||link.url,lookupUrl:link.url,provider:sourceLabel,providerDocs:source,readerDocs:READER_DOCS,providerNotes:result.notes,
    observed,updated:observed,sheet:"공개 페이지 스냅샷",rows:[{day:null,values:result.entries.map(entry=>entry.value)}],
    columns:result.entries.map(entry=>entry.name),dates:[],dimensions:[],snapshot:true,
    metrics:result.entries.map(({value,...entry},index)=>({...entry,index,kind:"sum"}))
  };
}
