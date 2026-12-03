import {koreaDay,shift} from "./data.js";

const platforms = {
  youtube: {name:"YouTube", hosts:new Set(["youtube.com","www.youtube.com","m.youtube.com","music.youtube.com","youtu.be"])},
  instagram: {name:"Instagram", hosts:new Set(["instagram.com","www.instagram.com","m.instagram.com"])}
};
const IG_RESERVED = new Set(["about","accounts","api","developer","direct","explore","legal","p","reel","reels","stories","tv","web"]);
const YOUTUBE_TABS = new Set(["about","community","featured","live","playlists","podcasts","shorts","streams","videos","posts","search"]);
const META = "https://graph.facebook.com/v27.0";
const GOOGLE = "https://www.googleapis.com/youtube/v3/channels";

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
      return {platform,name,account:first,filter:"forHandle",value:first,url:"https://www.youtube.com/"+encodeURIComponent(first).replace("%40","@")};
    }
    if (first === "channel" && /^UC[\w-]{22}$/.test(second) && (!third || YOUTUBE_TABS.has(third)) && path.length <= 3) {
      return {platform,name,account:second,filter:"id",value:second,url:"https://www.youtube.com/channel/"+second};
    }
    if (first === "user" && /^[\w.-]+$/.test(second) && (!third || YOUTUBE_TABS.has(third)) && path.length <= 3) {
      return {platform,name,account:second,filter:"forUsername",value:second,url:"https://www.youtube.com/user/"+second};
    }
  }
  throw new Error("YouTube 영상 주소 대신 채널의 @핸들, /channel/ 또는 /user/ 링크를 입력하세요.");
}

export function hasConnection(link,connection) {
  return link.platform === "youtube" ? Boolean(connection?.key) : Boolean(connection?.token && /^\d{5,30}$/.test(connection?.accountId));
}

function exactCount(value) {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+$/.test(value))) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function add(entries,metric,input) {
  const value = exactCount(input);
  if (value !== null) entries.push({...metric,value});
}

class ProviderError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

async function request(url, headers, platform, fetcher) {
  let response;
  try {
    response = await fetcher(url,{headers,credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  } catch {
    throw new ProviderError(platform+" API에 연결하지 못했어요. 연결 상태를 확인한 뒤 다시 시도하세요.");
  }
  let body;
  try { body = await response.json(); }
  catch { throw new ProviderError(platform+" API 응답을 읽지 못했어요."); }
  if (response.ok && !body?.error) return body;
  const code = body?.error?.code;
  const reason = body?.error?.errors?.[0]?.reason;
  if (code === 190 || code === 200 || response.status === 401 || response.status === 403) {
    if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") throw new ProviderError("YouTube API의 조회 한도를 초과했어요.",code);
    if (platform === "YouTube") throw new ProviderError("YouTube API 키, API 활성화 상태 또는 웹사이트 제한 설정을 확인하세요.",code);
    throw new ProviderError("Instagram 토큰의 만료 여부와 대상 계정 조회 권한을 확인하세요.",code);
  }
  if (response.status === 429 || code === 80002) throw new ProviderError(platform+" API의 조회 한도에 도달했어요. 잠시 뒤 다시 시도하세요.",code);
  if (platform === "YouTube" && response.status === 400) throw new ProviderError("YouTube 채널 주소와 API 키를 다시 확인하세요.",code);
  throw new ProviderError(platform+" API가 조회를 완료하지 못했어요. 계정 주소, 연동 정보, 조회 권한을 확인하세요.",code);
}

async function youtube(link,connection,fetcher) {
  const query = new URLSearchParams({part:"snippet,statistics",[link.filter]:link.value});
  const body = await request(GOOGLE+"?"+query,{"X-Goog-Api-Key":connection.key},link.name,fetcher);
  const channel = body?.items?.[0];
  if (!/^UC[\w-]{22}$/.test(channel?.id || "")) throw new Error("입력한 YouTube 링크에서 채널을 찾지 못했어요.");
  const stats = channel.statistics || {};
  const entries = [], notes = [];
  if (stats.hiddenSubscriberCount !== true) {
    add(entries,{id:"subscribers",name:"구독자 수",unit:"명",definition:"YouTube Data API의 공개 구독자 수 · 유효숫자 세 자리로 내림"},stats.subscriberCount);
  }
  if (!entries.length) notes.push("이 채널의 구독자 수가 비공개이거나 API에서 제공되지 않았어요.");
  add(entries,{id:"videos",name:"공개 동영상 수",unit:"개",definition:"YouTube Data API에서 집계한 공개 업로드 동영상 수"},stats.videoCount);
  add(entries,{id:"views",name:"채널 누적 조회수",unit:"회",definition:"YouTube Data API에서 집계한 채널 전체 형식의 누적 동영상 조회수"},stats.viewCount);
  return {identity:channel.id,name:channel.snippet?.title || link.account,url:"https://www.youtube.com/channel/"+channel.id,source:"YouTube Data API · channels.list",docs:"https://developers.google.com/youtube/data/reference/rest/v3/channels",entries,notes};
}

function viewsFromMedia(entries, notes, media) {
  const byId = new Map();
  for (const item of media?.data || []) {
    if (item?.id) byId.set(item.id,exactCount(item.view_count) ?? byId.get(item.id) ?? null);
  }
  const counts = [...byId.values()].filter(value => value !== null);
  const views = counts.reduce((sum,value) => sum+value,0);
  if (!counts.length || exactCount(views) === null) return false;
  add(entries,{id:"views",name:"조회한 게시물의 조회수 합계",unit:"회",definition:"Meta가 반환한 게시물 "+byId.size+"개 중 조회수가 제공된 "+counts.length+"개의 누적 조회수 합계 · 유료 및 자연 조회 포함"},views);
  if (media?.paging?.next || counts.length < byId.size) notes.push("게시물 조회수는 첫 조회 응답에서 집계 가능한 게시물만 합산한 값이에요. 계정 전체 누적 조회수와 범위가 달라요.");
  return true;
}

async function ownInstagramViews(endpoint,headers,fetcher,entries) {
  const end = koreaDay();
  const start = shift(end,-28);
  const timestamp = day => String(Date.parse(day+"T00:00:00+09:00")/1000);
  const params = new URLSearchParams({metric:"views",period:"day",metric_type:"total_value",since:timestamp(start),until:timestamp(end)});
  try {
    const response = await request(endpoint+"/insights?"+params,headers,"Instagram",fetcher);
    const total = exactCount(response?.data?.find(item=>item.name==="views")?.total_value?.value);
    if (total === null) return false;
    add(entries,{id:"insight-views",name:"최근 28일 콘텐츠 조회수",unit:"회",definition:"Instagram Insights · "+start+" ~ "+shift(end,-1)+" (KST) 공식 콘텐츠 조회수"},total);
    return true;
  } catch(error) {
    if (!(error instanceof ProviderError)) throw error;
    return false;
  }
}

async function instagram(link,connection,fetcher) {
  const endpoint = META+"/"+connection.accountId;
  const headers = {Authorization:"Bearer "+connection.token};
  const profileFields = "username,followers_count,media_count";
  const mediaFields = "media.limit(25){id,view_count}";
  const get = fields => request(endpoint+"?"+new URLSearchParams({fields}),headers,link.name,fetcher);
  const owner = await get(profileFields);
  const own = owner?.username?.toLowerCase() === link.username;
  const notes = [], entries = [];
  let account = owner;
  if (own) {
    try { account = {...owner,...await get(mediaFields)}; }
    catch (error) {
      if (!(error instanceof ProviderError)) throw error;
    }
  } else {
    const discovery = fields => get("business_discovery.username("+link.username+"){"+fields+"}");
    try { account = (await discovery(profileFields+","+mediaFields))?.business_discovery; }
    catch(error) {
      if (error.code !== 100 && error.code !== 200) throw error;
      account = (await discovery(profileFields))?.business_discovery;
    }
  }
  if (!account || account.username?.toLowerCase() !== link.username) throw new Error("Instagram 프로필의 조회 가능한 프로페셔널 계정을 확인하지 못했어요.");
  add(entries,{id:"followers",name:"팔로워 수",unit:"명",definition:"Instagram API의 현재 팔로워 수"},account.followers_count);
  add(entries,{id:"posts",name:"게시물 수",unit:"개",definition:"Instagram API의 게시된 미디어 수"},account.media_count);
  const mediaViews=viewsFromMedia(entries,notes,account.media);
  const insights=own&&!mediaViews&&await ownInstagramViews(endpoint,headers,fetcher,entries);
  if(!mediaViews&&!insights) notes.push("이 계정의 조회수를 가져오지 못했어요. 조회수가 제공되는 게시물이나 관리 계정의 Insights 권한을 확인하세요.");
  return {identity:link.username,name:"@"+link.username,url:link.url,source:own?(insights?"Instagram API · IG User / Insights":"Instagram API · IG User"):"Instagram API · Business Discovery",docs:own?(insights?"https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/insights/":"https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user"):"https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/business-discovery",entries,notes};
}

export async function socialSnapshot(link,connection,fetcher=fetch) {
  if (!hasConnection(link,connection)) throw new Error(link.name+" API 연결 정보가 필요해요.");
  const output = await (link.platform === "youtube" ? youtube(link,connection,fetcher) : instagram(link,connection,fetcher));
  if (!output.entries.length) throw new Error(link.name+" API에서 표시할 수치를 반환하지 않았어요.");
  const observed = new Date().toISOString();
  return {
    platform:link.name,connectionPlatform:link.platform,providerIdentity:output.identity,kind:"link",
    name:output.name,url:output.url,lookupUrl:link.url,provider:output.source,providerDocs:output.docs,providerNotes:output.notes,
    observed,updated:observed,sheet:"API 스냅샷",rows:[{day:null,values:output.entries.map(entry=>entry.value)}],
    columns:output.entries.map(entry=>entry.name),dates:[],dimensions:[],snapshot:true,
    metrics:output.entries.map(({value,...entry},index)=>({...entry,index,kind:"sum"}))
  };
}
