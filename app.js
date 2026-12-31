/* SZF Airport Halı Saha — Supabase bağlantılı istemci */
(() => {
'use strict';
const C = window.SZF_CONFIG || {};
const configured = Boolean(C.supabaseUrl && /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(C.supabaseUrl) && C.supabasePublishableKey && !C.supabasePublishableKey.startsWith('BURAYA_'));
let openMatchRosters=new Set(), manualRed=new Set(), leagueMatches=[], leagueWallet=null, leagueBets=[], leagueStandings=[], weeklyPlayers=[], matchDeclines=[], assessments=[], teamMode='auto', adminInfo=false, canDeleteMatch=false, weeklyIndex=0, selectedStakes=100, currentResult='red';
let extras={guests:[],waitlist:[],events:[],mvp:[]}, extraReady=true;
let szfGoalkeepers=[];
let mvpStates={}, mvpEnabled=false;

let szfWeeklyAwardStates={};
const szfAwardsStart=Date.parse('2026-12-29T00:00:00+03:00');
const szfAwardCategories=[['goal','⚽ Haftanın Golü'],['assist','🎯 Haftanın Asisti']];
function szfAwardEvents(m,category){
 const all=extras.events.filter(e=>String(e.match_id)===String(m.id)).sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||''))||String(a.id).localeCompare(String(b.id)));
 const guests=extras.guests.filter(g=>String(g.match_id)===String(m.id));
 const guestFor=e=>guests.find(g=>String(g.id)===String(e.guest_id));
 const personId=e=>e.player_id||linkedPlayerId(guestFor(e))||e.guest_id;
 const name=e=>{const g=guestFor(e);return formatPersonName(currentCards().find(c=>String(c.id)===String(personId(e)))?.display_name||(g?guestDisplayName(g):'Oyuncu'));};
 const goals=all.filter(e=>e.kind==='goal'||e.kind==='own_goal');
 const group=all.filter(e=>e.kind===category);
 return group.map(e=>{
  const target=category==='assist'?goals.find(g=>String(g.id)===String(e.goal_event_id)):e;
  const num=group.filter(x=>String(personId(x))===String(personId(e))).indexOf(e)+1;
  const repeats=group.filter(x=>String(personId(x))===String(personId(e))).length;
  const goalNumber=target?goals.indexOf(target)+1:0;
  const linkedAssist=category==='goal'?all.find(a=>a.kind==='assist'&&String(a.goal_event_id)===String(e.id)):null;
  const label=name(e)+(repeats>1?' · '+num+'. '+(category==='goal'?'gol':'asist'):'')+(category==='assist'&&target?' → '+name(target):linkedAssist?' · Asist: '+name(linkedAssist):'')+(goalNumber?' · Gol kaydı #'+goalNumber:'');
  return {id:String(e.id),label,self:String(personId(e))===String(user?.id)};
 });
}
function szfWeeklyAwardsMarkup(m,home=false){
 const st=szfWeeklyAwardStates[String(m.id)];if(!st?.enabled||(!st.open&&!st.finished))return '';
 if(home&&st.finished&&Date.now()>=new Date(st.deadline).getTime()+86400000)return '';
 return szfAwardCategories.map(([kind,title])=>{
  const v=st[kind]||{},candidates=szfAwardEvents(m,kind),choices=candidates.filter(e=>!e.self);
  let body='';
  if(st.finished){
   const winners=(v.winners||[]).map(id=>candidates.find(e=>e.id===String(id))).filter(Boolean);
   body=winners.length?'<p><strong>'+(winners.length>1?'Ortak kazananlar: ':'🏅 ')+winners.map(w=>esc(w.label)).join(' · ')+'</strong></p>':'<p class="soft">'+(candidates.length?'Oy kullanılmadı.':'Kayıtlı aday yok.')+'</p>';
  }else{
   const count='<p class="soft">Kullanılan oy: <strong>'+Number(v.vote_count||0)+'/'+Number(st.eligible_count||0)+'</strong> · Oy dağılımı gizli.</p>';
   body=count+(v.voted?'<p><strong>✓ Oyun kaydedildi.</strong></p>':!st.eligible?'<p class="soft">Yalnızca maçın katılımcıları oy verebilir.</p>':!choices.length?'<p class="soft">'+(candidates.length?'Kendi pozisyonuna oy veremezsin.':'Henüz kayıtlı aday yok.')+'</p>':'<div class="szf-mvp-options">'+choices.map(e=>'<label class="szf-mvp-option"><input type="radio" name="award-'+attrs(kind)+'-'+attrs(m.id)+'" value="'+attrs(e.id)+'"><span>'+esc(e.label)+'</span></label>').join('')+'</div><button class="btn lime" data-weekly-award="'+attrs(kind)+'" data-award-match="'+attrs(m.id)+'">Oyumu Onayla</button>');
  }
  return '<section class="'+(home?'szf-home-mvp':'szf-mvp-panel')+'" data-award-panel><'+(home?'h2':'h4')+'>'+title+'</'+(home?'h2':'h4')+'>'+(home?'<p>'+esc(matchDateText(m.match_date))+'</p>':'')+body+'</section>';
 }).join('');
}
async function szfLoadWeeklyAwardStates(matches){
 const eligible=matches.filter(m=>new Date(m.match_date).getTime()>=szfAwardsStart);
 const fetched=await Promise.all(eligible.map(m=>db.rpc('szf_weekly_awards_state_v480',{p_match:m.id})));
 for(let i=0;i<eligible.length;i++){const r=fetched[i];if(!r.error)szfWeeklyAwardStates[String(eligible[i].id)]=r.data||{};else console.warn('Haftanın ödülleri',r.error);}
}
async function szfVoteWeeklyAward(button){
 const kind=button.dataset.weeklyAward,match=button.dataset.awardMatch;
 const chosen=button.closest('[data-award-panel]')?.querySelector('input[type="radio"]:checked')?.value;
 if(!chosen)return toast('Bir pozisyon seç.',true);
 if(!confirm('Oyun kaydedilsin mi?'))return;
 button.disabled=true;
 try{
  const {error}=await db.rpc('szf_weekly_awards_cast_v480',{p_match:match,p_category:kind,p_event:chosen});
  if(error)return toast('Oy kaydedilemedi: '+formatError(error),true);
  await loadLeagueData();render();toast('Oyun kaydedildi.');
 }finally{button.disabled=false;}
}

let guestOverallRatings={}; // Geçici, sadece takım dengesi için; FC değerlendirmesi değildir.
let guestMatchRatings={}; // Misafirlerin maç bazlı denge puanı; isim değişikliğinde korunur.
let teamRatingOverrides={}; // Yönetici tarafından, yalnızca takım dengesi için girilen geçici puanlar.
let playerSort='rating_desc', rankingSort='rating_desc', rosterPickerMatch=null, rosterSearch='';
let assessmentFlash=null;
let ownVotesReadError=null;
let myMatchRatingChanges=[];
let v70Ready=false;
let authBooting = true;
let publicProfiles = [], db = null, user = null, profile = null, cards = [], myVotes = [], view = 'home', search = '', selectedPlayer = null, signup = false, teamSelections = new Set(), teamData = null, loading = false;
const demoCards = [
  {id:'d1',display_name:'ÖRNEK FORVET',position:'FOR',overall_rating:68,hiz:76,sut:74,pas:64,dripling:70,defans:57,dayaniklilik:67,voter_count:9},
  {id:'d2',display_name:'ÖRNEK ORTA SAHA',position:'ORT',overall_rating:65,hiz:64,sut:60,pas:73,dripling:68,defans:62,dayaniklilik:63,voter_count:6},
  {id:'d3',display_name:'ÖRNEK DEFANS',position:'DEF',overall_rating:62,hiz:59,sut:52,pas:63,dripling:57,defans:75,dayaniklilik:66,voter_count:4},
  {id:'d4',display_name:'ÖRNEK KALECİ',position:'KL',overall_rating:60,hiz:60,sut:60,pas:60,dripling:60,defans:60,dayaniklilik:60,voter_count:0}
];
const $ = (id)=>document.getElementById(id);
// Turkish-aware title casing for every name, including existing records.
function formatPersonName(value){
 return String(value??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('tr-TR')
  .replace(/(^|[\s'-])([a-zçğıöşü])/giu,(_,sep,letter)=>sep+letter.toLocaleUpperCase('tr-TR'));
}
const esc = (s)=>String(s??'').replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attrs = (s)=>esc(s);
const features = [ ['hiz','HIZ','Hız'], ['sut','ŞUT','Şut'], ['pas','PAS','Pas'], ['dripling','DRİ','Dripling'], ['defans','DEF','Defans'], ['dayaniklilik','KON','Kondisyon'] ];
const keeperFeatures=[['gk_diving','ATL','Atlama'],['gk_handling','KON','Top kontrolü'],['gk_kicking','VUR','Vuruş'],['gk_reflexes','REF','Refleks'],['gk_speed','HIZ','Hız'],['gk_positioning','POZ','Pozisyon']];
const getFeatures=c=>c.position==='KL'?keeperFeatures:features;
const ability=(c,k)=>Number(c[k]??({gk_diving:c.defans,gk_handling:c.dayaniklilik,gk_kicking:c.pas,gk_reflexes:c.hiz,gk_speed:c.hiz,gk_positioning:c.defans}[k])??60);
const score=(c)=>{const f=getFeatures(c);return Math.round(f.reduce((s,[k])=>s+ability(c,k),0)/6)};
const publicRating=c=>configured && !c.is_guest && (!v70Ready || Number(c.v70_count||0)<10)?'?':Number(c.overall_rating||score(c));
const publicAbility=(c,k)=>configured && !c.is_guest && (!v70Ready || Number(c.v70_count||0)<10)?'?':ability(c,k);
const rankTier=c=>{if(configured&&!c.is_guest&&(!v70Ready||Number(c.v70_count||0)<10))return 'bronze';const n=Number(c.overall_rating||score(c));return n>=85?'icon':n>=75?'gold':n>=65?'silver':'bronze'};
const posName = {KL:'Kaleci',DEF:'Defans',ORT:'Orta saha',FOR:'Forvet'};
const roleQuota = {KL:1,DEF:3,ORT:2,FOR:1};
const toast=(message,error=false)=>{const x=$('toast');if(!x)return;clearTimeout(toast.timer);x.textContent=message;x.className='show'+(error?' error':'');toast.timer=setTimeout(()=>{x.className='';x.textContent='';},3000)};
const avatarUrl=(path)=>path&&db?db.storage.from('avatars').getPublicUrl(path).data.publicUrl:null;
const isDemo=()=>!configured || !user;
/* v199 MVP bonuses: derived from finished server tally, applied after rating averages. */
let szfMvpBonusCounts=new Map(),szfMvpBonusRevision=0;
let szfBonusCardsCache={base:null,revision:-1,items:[]};
function szfRebuildMvpBonuses(){
 const awards=new Map();
 // 29 October exhibition vote is excluded. 3 November and later qualify.
 const firstEligible=Date.parse('2026-11-03T00:00:00+03:00');
 const recentMatches=leagueMatches.filter(m=>m.status==='completed').sort((a,b)=>new Date(b.match_date)-new Date(a.match_date)||String(b.id).localeCompare(String(a.id))).slice(0,5);
 for(const match of recentMatches){
  if(new Date(match.match_date).getTime()<firstEligible)continue;
  const state=mvpStates[String(match.id)];
  if(!state?.finished||Number(state.vote_count||0)<1||!Array.isArray(state.winners))continue;
  const winnersInMatch=new Set();
  for(const candidate of state.winners){
   const key=String(typeof candidate==='object'&&candidate!==null?(candidate.target||candidate.id||candidate.player_id||''):candidate);
   let id='';
   if(key.startsWith('p:'))id=key.slice(2);
   else if(key.startsWith('g:')){
    const guest=extras.guests.find(g=>String(g.match_id)===String(match.id)&&String(g.id)===key.slice(2));
    id=String(linkedPlayerId(guest)||'');
   }else if(/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(key))id=key;
   if(id)winnersInMatch.add(id);
  }
  for(const id of winnersInMatch)awards.set(id,(awards.get(id)||0)+1);
 }
 szfMvpBonusCounts=awards;
 szfMvpBonusRevision++;
}
function szfCardsWithMvpBonus(){
 if(szfBonusCardsCache.base===cards&&szfBonusCardsCache.revision===szfMvpBonusRevision)return szfBonusCardsCache.items;
 const items=cards.map(card=>{
  const count=Math.min(3,szfMvpBonusCounts.get(String(card.id))||0);
  if(!count)return card;
  const adjusted={...card,mvp_bonus_count:count};
  // Preserve unpublished ratings; apply the active award to the real interim team average too.
  const interim=Number(card.team_builder_rating);
  if(Number(card.v70_count||0)>0&&Number(card.v70_count||0)<10&&Number.isFinite(interim)&&interim>=1&&interim<=99)adjusted.team_builder_rating=Math.min(99,interim+count);
  // The six displayed position-specific attributes receive +1 for each MVP win, capped at +3.
  // The underlying average, individual votes and raw database rows remain unchanged.
  for(const [key] of getFeatures(card))adjusted[key]=Math.min(99,Math.max(1,ability(card,key)+count));
  adjusted.overall_rating=score(adjusted);
  return adjusted;
 });
 szfBonusCardsCache={base:cards,revision:szfMvpBonusRevision,items};
 return items;
}
const currentCards=()=>configured?(user?szfCardsWithMvpBonus():[]):demoCards;
// player_cards view contains distinct voter count, not the individual number of votes.
function myStatsFromCards(){return cards.reduce((n,c)=>n+Number(c.voter_count||0),0)+' kişi';}
function displayMode(){
 const badge=$('badgeMode');badge.textContent=!configured?'ÖNİZLEME':'CANLI';badge.classList.toggle('hidden',!!user);
 const profileBtn=$('topProfileBtn');profileBtn.classList.toggle('hidden',!user);
 $('topCreditBalance').classList.toggle('hidden',!user);
 $('topCreditAmount').textContent=leagueWallet && Number.isFinite(Number(leagueWallet.balance)) ? pointsFmt(leagueWallet.balance) : '—';
 if(user){
   const displayName=formatPersonName(profile?.display_name) || user.email?.split('@')[0] || 'Hesabım';
   $('topProfileName').textContent=displayName;
   const avatar=$('topProfileAvatar');avatar.replaceChildren();
   const url=profile?.avatar_path?avatarUrl(profile.avatar_path):null;
   if(url){const img=document.createElement('img');img.src=url;img.alt='';img.loading='lazy';avatar.appendChild(img)}
   else{avatar.textContent=displayName.trim().charAt(0).toLocaleUpperCase('tr')||'👤'}
 }

 $('topAuthBtn').textContent=user?'Çıkış yap':'Giriş yap';
 $('configAlert').classList.toggle('hidden',configured);
 if(!configured){$('configAlert').innerHTML='⚙️ <strong>Kurulum gerekli:</strong> Bu bir önizleme. Gerçek hesap ve oy sistemini açmak için <code>config.js</code> dosyasına Supabase <strong>publishable/anon</strong> anahtarını ekle. Gizli <code>service_role</code> anahtarını asla kullanma.';}
}
function cardDisplayName(c,showNumber=false){
 const person=publicProfiles.find(p=>String(p.id)===String(c.id));
 const jersey=Number(person?.jersey_number??c.jersey_number);
 const number=showNumber&&Number.isInteger(jersey)&&jersey>=1&&jersey<=99?`${jersey} `:'';
 const full=formatPersonName(c.display_name);
 const key=String(c.display_name||'').trim().toLocaleLowerCase('tr-TR');
 const shortName=/^ahmet\s+hakan\s+inan\b/i.test(key)?'Ahmet H. İnan':/^bedirhan\s+çırakoğlu\b/i.test(key)?'Bedirhan Ç.':full;
 return number+shortName;
}
/* v221 — Per-player portrait tuning. Add requested corrections here,
   indexed by the stable player UUID (preferred) or full display name.
   Each value adjusts the visible card portrait only; stored avatars are unchanged.
   x/y are percentages of portrait box; scale is a multiplier. */
const szfPortraitOverrides={
 'ed6c37d5-da9c-49d6-9be8-c4bb06e8b7a4': {x:0,y:0,scale:1},
};
let szfStoredCardPhotoSettings=new Map();
let szfEditorDraft=null;
let szfEditorPlayerId='';
function szfCardSettings(c){
 return szfStoredCardPhotoSettings.get(String(c?.id))||szfPortraitOverrides[String(c?.id)]||{x:0,y:0,scale:1};
}
function szfPortraitStyle(c){
 const settings=szfCardSettings(c);
 const clamp=(n,min,max,def)=>Number.isFinite(Number(n))?Math.max(min,Math.min(max,Number(n))):def;
 const x=clamp(settings.x,-35,35,0);
 const y=clamp(settings.y,-35,35,0);
 const scale=clamp(settings.scale,0.65,2.2,1);
 return ` style="--szf-portrait-x:${x}%;--szf-portrait-y:${y}%;--szf-portrait-scale:${scale}"`;
}
async function szfLoadCardPhotoSettings(){
 if(!db||!user)return;
 const result=await db.from('szf_card_photo_settings_v232').select('player_id,mode,x,y,scale');
 if(result.error){console.warn('Fotoğraf düzenleri yüklenemedi:',result.error);return}
 szfStoredCardPhotoSettings=new Map((result.data||[]).map(row=>[String(row.player_id),row]));
}
function szfCutoutAvailable(c){
 return String(c.id)==='2a56dc03-3fbd-416d-9533-ff53e4331241'||
 !!szfGeneratedPhotoManifest[String(c.id)]?.path;
}
function szfEditorCardPanel(){
 if(!adminInfo||!user)return '';
 const players=publicProfiles.filter(p=>p.avatar_path).sort((a,b)=>String(a.display_name).localeCompare(String(b.display_name),'tr'));
 if(!players.length)return '';
 const selected=players.find(p=>String(p.id)===String(szfEditorPlayerId))||players[0];
 szfEditorPlayerId=String(selected.id);
 const card=currentCards().find(c=>String(c.id)===String(selected.id))||selected;
 const stored=szfStoredCardPhotoSettings.get(String(selected.id));
 const mode=stored?.mode||(SZF_APPROVED_CUTOUT_PLAYER_IDS.has(String(selected.id))?'cutout':'original');
 const initial=szfEditorDraft&&szfEditorDraft.id===String(selected.id)?szfEditorDraft:{id:String(selected.id),mode,x:Number(stored?.x??0),y:Number(stored?.y??0),scale:Number(stored?.scale??1)};
 const opt=players.map(p=>`<option value="${attrs(p.id)}" ${String(p.id)===String(selected.id)?'selected':''}>${esc(p.display_name)}</option>`).join('');
 const available=szfCutoutAvailable(card);
 const cutoutOption=(available?'<option value="cutout">Arka plansız fotoğraf</option>':'')+(String(mode).startsWith('manual:')?`<option value="${attrs(mode)}">Manuel düzenlenen fotoğraf</option>`:'');
 return `<section class="profile-panel szf-card-editor" id="szf-card-editor"><h3>🖼️ Kart Fotoğrafı Düzenle</h3>
 <p class="soft">Sadece yöneticiler düzenler. Deniz kartını örnek alarak fotoğrafı büyüt, taşı ve kaydet. Orijinal dosya değişmez.</p>
 <div class="szf-editor-layout">
  <div class="szf-editor-controls">
   <label>Oyuncu<select id="szf-editor-player" class="text-input">${opt}</select></label>
   <label>Fotoğraf türü<select id="szf-editor-mode" class="text-input"><option value="original">Orijinal fotoğraf</option>${cutoutOption}</select></label>
   <label>Yakınlaştır <output id="szf-editor-scale-label"></output><input id="szf-editor-scale" type="range" min="65" max="220" step="1" value="${Math.round(initial.scale*100)}"></label>
   <label>Sağa / sola <output id="szf-editor-x-label"></output><input id="szf-editor-x" type="range" min="-35" max="35" step="1" value="${initial.x}"></label>
   <label>Yukarı / aşağı <output id="szf-editor-y-label"></output><input id="szf-editor-y" type="range" min="-35" max="35" step="1" value="${initial.y}"></label>
   <div class="szf-editor-actions"><button type="button" class="btn lime" id="szf-editor-save">Kaydet</button>
   <button type="button" class="btn ghost" id="szf-editor-reset">Sıfırla</button>
   <button type="button" class="btn ghost" id="szf-editor-original">Eski fotoğrafa dön</button></div>
   <details id="szf-mask-panel" class="szf-mask-panel"><summary>🖌️ Manuel arka plan silgisi (yalnızca yönetici)</summary><p class="micro">Fotoğraf üzerinde parmağınla veya fareyle sil. Kaydettiğinde oyuncu kartı güncellenir.</p><canvas aria-label="Fotoğraf silme alanı"></canvas><label>Fırça boyutu <input id="szf-mask-size" type="range" min="4" max="90" value="28"></label><div class="szf-editor-actions"><button type="button" class="btn ghost" id="szf-mask-erase">Silgi</button><button type="button" class="btn ghost" id="szf-mask-restore">Geri Getir</button><button type="button" class="btn ghost" id="szf-mask-undo">Geri Al</button><button type="button" class="btn ghost" id="szf-mask-reload">Baştan Başla</button><button type="button" class="btn lime" id="szf-mask-save">Şeffaf Fotoğrafı Kaydet</button></div><p class="micro" id="szf-mask-status" role="status"></p></details>
   <p class="micro" id="szf-editor-status" role="status">Önizleme değişiklikleri kaydedilene kadar yalnızca burada görünür.</p>
  </div>
  <div class="szf-editor-preview"><p class="micro">Canlı kart önizlemesi</p><div id="szf-editor-preview-card" class="szf-editor-card-host">${cardHTML(card,true)}</div></div>
 </div></section>`;
}
function szfEditorBind(){
 if(!adminInfo||view!=='account')return;
 const area=document.getElementById('szf-card-editor');
 if(!area)return;
 const cardEl=area.querySelector('.fut-card');
 const imageEl=cardEl?.querySelector('.fut-photo img');
 const selected=publicProfiles.find(p=>String(p.id)===String(szfEditorPlayerId));
 if(!selected||!imageEl)return;
 const settings=szfStoredCardPhotoSettings.get(String(selected.id));
 const mode=settings?.mode||(SZF_APPROVED_CUTOUT_PLAYER_IDS.has(String(selected.id))?'cutout':'original');
 const current=szfEditorDraft&&szfEditorDraft.id===String(selected.id)?szfEditorDraft:{id:String(selected.id),mode,x:Number(settings?.x??0),y:Number(settings?.y??0),scale:Number(settings?.scale??1)};
 const controls={mode:area.querySelector('#szf-editor-mode'),scale:area.querySelector('#szf-editor-scale'),x:area.querySelector('#szf-editor-x'),y:area.querySelector('#szf-editor-y')};
 const paint=()=>{
  current.mode=controls.mode.value;
  current.scale=Number(controls.scale.value)/100;
  current.x=Number(controls.x.value);
  current.y=Number(controls.y.value);
  szfEditorDraft={...current};
  for(const key of ['scale','x','y']){
   const label=area.querySelector('#szf-editor-'+key+'-label');
   if(label)label.textContent=key==='scale'?Math.round(current.scale*100)+'%':current[key]+'%';
  }
  cardEl.style.setProperty('--szf-portrait-scale',String(current.scale));
  cardEl.style.setProperty('--szf-portrait-x',current.x+'%');
  cardEl.style.setProperty('--szf-portrait-y',current.y+'%');
  const c=currentCards().find(p=>String(p.id)===String(selected.id))||selected;
  const source=publicProfiles.find(p=>String(p.id)===String(selected.id))?.avatar_path;
  imageEl.src=szfPlayerPhotoUrl(c,source,current.mode);
 };
 controls.mode.value=String(current.mode).startsWith('manual:')?current.mode:current.mode==='cutout'&&szfCutoutAvailable(selected)?'cutout':'original';
 controls.scale.value=Math.round(current.scale*100);controls.x.value=current.x;controls.y.value=current.y;
 Object.values(controls).forEach(el=>el?.addEventListener('input',paint));
 area.querySelector('#szf-editor-player')?.addEventListener('change',event=>{szfEditorPlayerId=event.target.value;szfEditorDraft=null;render()});
 const persist=async(modeOverride,reset)=>{
  const next=reset?{id:String(selected.id),mode:modeOverride||'original',scale:1,x:0,y:0}:{...current,mode:modeOverride||controls.mode.value};
  const status=area.querySelector('#szf-editor-status');
  const save=area.querySelector('#szf-editor-save');if(save)save.disabled=true;
  if(status)status.textContent='Kaydediliyor…';
  const {error}=await db.from('szf_card_photo_settings_v232').upsert({
   player_id:selected.id,mode:next.mode,x:next.x,y:next.y,scale:next.scale,updated_by:user.id,updated_at:new Date().toISOString()
  },{onConflict:'player_id'});
  if(error){if(status)status.textContent='Kaydedilemedi: '+formatError(error);if(save)save.disabled=false;return}
  szfStoredCardPhotoSettings.set(String(selected.id),{player_id:selected.id,...next});
  szfEditorDraft=null;render();toast('Kart fotoğrafı kaydedildi. Herkes yeni konumu görecek.');
 };
 area.querySelector('#szf-editor-save')?.addEventListener('click',()=>persist(null,false));
 area.querySelector('#szf-editor-original')?.addEventListener('click',()=>persist('original',true));
 area.querySelector('#szf-editor-reset')?.addEventListener('click',()=>{
  controls.scale.value='100';controls.x.value='0';controls.y.value='0';paint();
 });
 paint();
 szfManualMaskEditor(area,selected,controls,paint);
}


/* Admin-only manual portrait mask editor; saves transparent PNG to existing avatar storage. */
function szfManualMaskEditor(area,selected,controls,paint){
 const wrap=area.querySelector('#szf-mask-panel');if(!wrap)return;
 const canvas=wrap.querySelector('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 const status=wrap.querySelector('#szf-mask-status');
 let history=[],drawing=false,tool='erase',imageLoaded=false,originalCanvas=document.createElement('canvas');
 const setStatus=t=>{status.textContent=t};
 const source=()=>{const c=currentCards().find(p=>String(p.id)===String(selected.id))||selected;return szfPlayerPhotoUrl(c,selected.avatar_path,controls.mode.value)};
 const load=async()=>{try{const url=source();if(!url)throw Error('Fotoğraf bulunamadı');const img=new Image();img.crossOrigin='anonymous';await new Promise((ok,fail)=>{img.onload=ok;img.onerror=()=>fail(Error('Fotoğraf yüklenemedi'));img.src=url});canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0);originalCanvas.width=canvas.width;originalCanvas.height=canvas.height;originalCanvas.getContext('2d').drawImage(img,0,0);history=[];imageLoaded=true;setStatus('Fırçayla sil; geri almak için Geri Al kullan.');}catch(e){imageLoaded=false;setStatus('Düzenleme açılamadı: '+e.message)}};
 const position=e=>{const rect=canvas.getBoundingClientRect();return {x:(e.clientX-rect.left)*canvas.width/rect.width,y:(e.clientY-rect.top)*canvas.height/rect.height}};
 const stroke=(a,b)=>{const size=Number(wrap.querySelector('#szf-mask-size').value)*canvas.width/400;ctx.save();if(tool==='restore'){ctx.beginPath();ctx.lineWidth=size;ctx.lineCap='round';ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.clip();ctx.drawImage(originalCanvas,0,0)}else{ctx.globalCompositeOperation='destination-out';ctx.lineWidth=size;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke()}ctx.restore()};
 let previous=null;
 canvas.addEventListener('pointerdown',e=>{if(!imageLoaded)return;e.preventDefault();history.push(ctx.getImageData(0,0,canvas.width,canvas.height));if(history.length>12)history.shift();drawing=true;canvas.setPointerCapture(e.pointerId);previous=position(e);stroke(previous,previous)});
 canvas.addEventListener('pointermove',e=>{if(!drawing)return;e.preventDefault();const p=position(e);stroke(previous,p);previous=p});
 const stop=()=>{drawing=false;previous=null};canvas.addEventListener('pointerup',stop);canvas.addEventListener('pointercancel',stop);
 wrap.querySelector('#szf-mask-undo').onclick=()=>{const prev=history.pop();if(prev)ctx.putImageData(prev,0,0)};
 wrap.querySelector('#szf-mask-erase').onclick=()=>{tool='erase';setStatus('Silgi etkin')};
 wrap.querySelector('#szf-mask-restore').onclick=()=>{tool='restore';setStatus('Geri getirme fırçası etkin')};
 wrap.querySelector('#szf-mask-reload').onclick=load;
 wrap.querySelector('#szf-mask-save').onclick=async()=>{if(!adminInfo||!user||!imageLoaded)return;const btn=wrap.querySelector('#szf-mask-save');btn.disabled=true;setStatus('Şeffaf fotoğraf kaydediliyor…');try{
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('PNG oluşturulamadı');
 const path=user.id+'/card-cutout-'+selected.id+'-'+Date.now()+'.png';
 const uploaded=await db.storage.from('avatars').upload(path,blob,{contentType:'image/png',upsert:false});if(uploaded.error)throw uploaded.error;
 const mode='manual:'+path;
 const settings=szfStoredCardPhotoSettings.get(String(selected.id))||{x:0,y:0,scale:1};
 const saved=await db.from('szf_card_photo_settings_v232').upsert({player_id:selected.id,mode,x:Number(controls.x.value),y:Number(controls.y.value),scale:Number(controls.scale.value)/100,updated_by:user.id,updated_at:new Date().toISOString()},{onConflict:'player_id'});if(saved.error)throw saved.error;
 szfStoredCardPhotoSettings.set(String(selected.id),{...settings,mode,x:Number(controls.x.value),y:Number(controls.y.value),scale:Number(controls.scale.value)/100});szfEditorDraft=null;render();toast('Manuel arka plan kaydedildi.');
 }catch(e){setStatus('Kaydedilemedi: '+(e.message||String(e)));btn.disabled=false}};
 load();
}
/* v225 — generated cutouts can be disabled globally, without touching avatars.
   Also supports ?originalPhotos=1 for side-by-side comparison and easy rollback. */
const SZF_USE_GENERATED_CARD_PHOTOS=true; // One-line global rollback: set false.
let szfGeneratedPhotoManifest={};
let szfGeneratedPhotoLoading=null;
async function szfLoadGeneratedPhotos(){
 if(szfGeneratedPhotoLoading)return szfGeneratedPhotoLoading;
 szfGeneratedPhotoLoading=fetch('card-cutouts/manifest.json?v=231',{cache:'no-store'})
  .then(r=>r.ok?r.json():null)
  .then(data=>{szfGeneratedPhotoManifest=data?.portraits||{};})
  .catch(e=>{console.info('Cutout manifest unavailable, original portraits remain active',e);szfGeneratedPhotoManifest={};});
 return szfGeneratedPhotoLoading;
}
/* v228 — Only the seven approved players use transparent cutout portraits.
   Others always use their original Supabase avatar, with no data mutation. */
const SZF_APPROVED_CUTOUT_PLAYER_IDS=new Set([
 '2a56dc03-3fbd-416d-9533-ff53e4331241', // Deniz
 '36ce0697-2ce2-4435-ba3a-41d82ba98f78', // Zafer Akgül
 'ed6c37d5-da9c-49d6-9be8-c4bb06e8b7a4', // Murat Alptekin
 '493cd3dd-0c75-4837-879a-8ddd2065cc83', // Üzeyir Bayık
 'c877569d-419d-4df4-a873-77ca889fad88', // Bedirhan Çırakoğlu
 'd49f4c5a-0335-496c-a449-4be8894f9765', // Hasan Limon
 'ab3b9a8b-0df8-48a9-bbf8-56e7b345daf0', // Serkan Yücel (profile: Serkanycl)
 'ede12ef4-f7e6-4f10-a9f5-4a2b88e37350'  // Ozan Aydın
]);
function szfPlayerPhotoUrl(c,originalPath,previewMode){
 const original=avatarUrl(originalPath);
 const forceOriginal=new URLSearchParams(location.search).has('originalPhotos');
 const configured=previewMode||szfStoredCardPhotoSettings.get(String(c.id))?.mode;
 if(String(configured||'').startsWith('manual:'))return db.storage.from('avatars').getPublicUrl(String(configured).slice(7)).data.publicUrl;
 const useCutout=configured==='cutout'||(configured!=='original'&&SZF_APPROVED_CUTOUT_PLAYER_IDS.has(String(c.id)));
 if(!originalPath||forceOriginal||!SZF_USE_GENERATED_CARD_PHOTOS||!useCutout)return original;
 if(String(c.id)==='2a56dc03-3fbd-416d-9533-ff53e4331241')
   return 'deniz-cutout-preview.svg?v=219';
 const match=szfGeneratedPhotoManifest[String(c.id)];
 if(!match||match.source!==originalPath)return original;
 return './'+match.path+'?v=231';
}
function cardHTML(c,showNumber=false){
 const f=getFeatures(c),photo=publicProfiles.find(p=>p.id===c.id)?.avatar_path;
 const denizTrial=!!photo&&/^deniz(?:\s|$)/iu.test(String(c.display_name||'').trim());
 const cardPhotoUrl=szfPlayerPhotoUrl(c,photo);
 const initials=String(c.display_name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(s=>s[0]).join('').toLocaleUpperCase('tr');
 const values=f.map(([k,l])=>`<div class="fut-attr"><span>${l}</span><b>${publicAbility(c,k)}</b></div>`).join('');
 return `<button type="button" class="card-face fut-card tier-${rankTier(c)} ${showNumber?'szf-numbered-card':''} ${denizTrial?'szf-deniz-cutout-trial':''}" data-player="${attrs(c.id)}"${szfPortraitStyle(c)} aria-label="${attrs(formatPersonName(c.display_name))} oyuncu kartı">
 <div class="fut-head"><div class="fut-overall">${publicRating(c)}</div><div class="fut-pos">${esc(c.position==='ORT'?'OS':c.position)}</div></div>
 <div class="fut-photo">${photo?`<img src="${attrs(cardPhotoUrl)}" alt="" loading="lazy">`:`<span>${esc(initials)}</span>`}</div>
 <div class="fut-name ${cardDisplayName(c,showNumber).length>22?'szf-name-very-long':cardDisplayName(c,showNumber).length>15?'szf-name-long':''}">${esc(cardDisplayName(c,showNumber))}</div><div class="fut-stats">${values}</div><div class="fut-emblems"><img class="fut-flag-img" src="turkiye-bayragi.svg" alt="Türkiye"></div></button>`;
}
function getAvatarInitials(name){
 const parts=String(name||'').trim().split(/\s+/).filter(Boolean);
 if(!parts.length)return '?';
 const first=(parts[0]||'').charAt(0);
 const last=parts.length>1?(parts[parts.length-1]||'').charAt(0):(parts[0]||'').slice(1,2);
 return `${first}${last}`.trim().toLocaleUpperCase('tr')||'?';
}
function assessmentVoteFor(targetId,category){
 return myVotes.find(v=>String(v.target_id)===String(targetId)&&v.category===category) || null;
}
function assessmentDeltaHTML(delta){
 if(delta===null||delta===undefined)return '';
 const n=Number(delta)||0;
 const cls=n>0?'pos':n<0?'neg':'neu';
 const label=n>0?`+${n}`:String(n);
 return `<em class="assessment-delta ${cls}">${label}</em>`;
}
function assessmentCardHTML(c){
 const f=getFeatures(c),photo=publicProfiles.find(p=>p.id===c.id)?.avatar_path;
 const cardPhotoUrl=szfPlayerPhotoUrl(c,photo);
 const initials=String(c.display_name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(s=>s[0]).join('').toLocaleUpperCase('tr');
 const values=f.map(([k,l])=>{
  const vote=null,delta=null;
  const flash=assessmentFlash?.target===String(c.id)&&assessmentFlash?.category===k?assessmentFlash:null;
  return `<div class="fut-attr assessment-fut-attr ${delta>0?'boosted':delta<0?'reduced':delta===0?'neutral':''} ${flash?'assessment-flash '+flash.tone:''}"><span>${l}</span><div class="assessment-fut-stat"><b>${publicAbility(c,k)}</b>${assessmentDeltaHTML(delta)}</div></div>`;
 }).join('');
 return `<div class="assessment-card-box"><div class="card-face fut-card assessment-static-card tier-${rankTier(c)}"${szfPortraitStyle(c)}>
 <div class="fut-head"><div class="fut-overall">${publicRating(c)}</div><div class="fut-pos">${esc(c.position==='ORT'?'OS':c.position)}</div></div>
 <div class="fut-photo">${photo?`<img src="${attrs(cardPhotoUrl)}" alt="" loading="lazy">`:`<span>${esc(initials)}</span>`}</div>
 <div class="fut-name">${esc(cardDisplayName(c))}</div><div class="fut-stats assessment-fut-stats">${values}</div><div class="fut-emblems"><img class="fut-flag-img" src="turkiye-bayragi.svg" alt="Türkiye"></div></div></div>`;
}
function optimisticVotePatch(target,category,newDelta){
 const existing=myVotes.find(v=>String(v.target_id)===String(target)&&v.category===category);
 const oldDelta=existing?Number(existing.delta)||0:0;
 if(existing)existing.delta=newDelta;
 else myVotes.push({id:`temp-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,voter_id:user?.id,target_id:target,category,delta:newDelta});
 if(oldDelta===newDelta)return;
 cards=cards.map(c=>{
  if(String(c.id)!==String(target))return c;
  const clone={...c};
  clone[category]=Math.max(1,Math.min(99,ability(c,category)+(newDelta-oldDelta)));
  clone.overall_rating=score(clone);
  return clone;
 });
}
function sectionHead(title,desc,right=''){return `<div class="section-head"><div><h2>${title}</h2><p>${desc}</p></div>${right}</div>`}
function sortPlayerCards(list){
 const k=playerSort;
 const order={KL:0,DEF:1,ORT:2,FOR:3};
 return [...list].sort((a,b)=>k==='name_asc'
  ?String(a.display_name).localeCompare(String(b.display_name),'tr')
  :(k==='position'
    ? (((order[a.position]??99)-(order[b.position]??99)) || Number(b.overall_rating||0)-Number(a.overall_rating||0) || String(a.display_name).localeCompare(String(b.display_name),'tr'))
    : ((k==='rating_desc'?Number(b.overall_rating||0)-Number(a.overall_rating||0):ability(b,k)-ability(a,k))||String(a.display_name).localeCompare(String(b.display_name),'tr'))));
}
function renderReservePlayers(m,queue){return `<section class="szf-attendance-list"><div class="szf-attendance-list-head"><h4>Yedek Oyuncular (${queue.length})</h4></div><div class="szf-attendance-players">${queue.map((x,i)=>{const p=currentCards().find(c=>String(c.id)===String(x.player_id))||publicProfiles.find(c=>String(c.id)===String(x.player_id));return `<div class="szf-attendance-person"><span class="szf-attendance-number">${i+1}.</span><strong>${esc(formatPersonName(p?.display_name||'Kayıtlı oyuncu'))}</strong><small>${esc(p?.position||'—')}</small>${user&&String(x.player_id)===String(user.id)?`<button type="button" class="btn small ghost" data-leave-queue="${attrs(m.id)}">Yedekten çık</button>`:''}</div>`}).join('')||'<p class="soft">Henüz yedek oyuncu yok.</p>'}</div></section>`;}
function homeNextMatchCard(m){
 const t=matchTitleInfo(m.title),people=weeklyPlayers.filter(p=>String(p.match_id)===String(m.id));
 const guests=extras.guests.filter(g=>String(g.match_id)===String(m.id)&&!people.some(p=>String(p.player_id)===String(linkedPlayerId(g))));
 const count=people.length+guests.length,declined=!!user&&matchDeclines.some(x=>String(x.match_id)===String(m.id)&&String(x.player_id)===String(user.id));
 const joined=!!user&&!declined&&people.some(x=>String(x.player_id)===String(user.id));
 const homeQueue=extras.waitlist.filter(x=>String(x.match_id)===String(m.id)).sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')));
 const waiting=!!user&&homeQueue.some(x=>String(x.player_id)===String(user.id));
 return `<div class="home-next szf-next-v123"><small>SIRADAKİ MAÇ</small><h2>${esc(t.title||'Haftalık Maç')}</h2><p>📅 ${esc(new Date(m.match_date).toLocaleString('tr-TR',{dateStyle:'full',timeStyle:'short',timeZone:'Europe/Istanbul'}))}</p><p>📍 ${esc((t.venue||'Saha belirtilmedi').replace(new RegExp("^\\s*"+new Date(m.match_date).toLocaleDateString("tr-TR",{day:"numeric",month:"long",timeZone:"Europe/Istanbul"}).replace(/[.*+?^${}()|[\]\\]/g,"\\📍 ${esc(t.venue||'Saha belirtilmedi')}")+"(?:\\s*[-–,:]\\s*|\\s+)","i"),"").trim()||'Saha belirtilmedi')}</p><div class="szf-countdown-label">MAÇA KALAN SÜRE</div><div class="szf-countdown" data-countdown-to="${attrs(m.match_date)}"><div><strong data-cd-days>--</strong><span>GÜN</span></div><div><strong data-cd-hours>--</strong><span>SAAT</span></div><div><strong data-cd-minutes>--</strong><span>DAKİKA</span></div><div><strong data-cd-seconds>--</strong><span>SANİYE</span></div></div><div class="szf-next-attendance"><span>👥 ${count}/14 katılımcı</span><span>${Math.max(0,14-count)} boş yer</span></div>${renderReservePlayers(m,homeQueue)}${user?`<p class="szf-next-question">Maça katılacak mısın? ${waiting?'(Yedek listedesin)':''}</p><div class="szf-next-actions"><button type="button" class="btn ${joined?'lime':'ghost'}" data-join="${attrs(m.id)}" aria-pressed="${joined}">${joined?'✓ Katılıyorum ✓':waiting?'Yedek listedesin ✓':count>=14?'Yedek Ol':'✓ Katılıyorum'}</button><button type="button" class="btn ${declined?'lime':'ghost'}" data-decline="${attrs(m.id)}" aria-pressed="${declined}">✕ Katılamıyorum${declined?' ✓':''}</button></div>`:'<p class="soft">Katılım için giriş yap.</p>'}<button type="button" class="btn lime" data-home-nav="matches">Maçlara git →</button></div>`;
}
function szfMvpPendingText(state){
 if(!Array.isArray(state?.pending_names))return 'Katılım bilgisi yükleniyor…';
 return state.pending_names.length?state.pending_names.map(n=>'• '+formatPersonName(n)).join('\n'):'Oy kullanabilecek herkes oy verdi.';
}
function szfMvpPendingMarkup(state,id){
 const unlinked=extras.guests.filter(g=>String(g.match_id)===String(id)&&!g.linked_user_id);
 const guestNote=unlinked.length?`<p class="soft" style="margin:6px 0 10px;font-size:.85em">ℹ️ ${unlinked.map(g=>esc(formatPersonName(guestDisplayName(g)))).join(', ')} ${unlinked.length===1?'misafir oyuncu olduğu':'misafir oyuncu oldukları'} için oy kullanamaz.</p>`:'';
 return `${guestNote}<div style="margin:8px 0 12px;padding:10px 12px;border:1px solid currentColor;border-radius:10px"><strong>Henüz oy vermeyenler</strong><span data-mvp-pending-names="${attrs(id)}" style="display:block;margin-top:5px;white-space:pre-line;line-height:1.65" aria-live="polite">${esc(szfMvpPendingText(state))}</span></div>`;
}
function szfMvpCountdownMarkup(deadline,id){
 if(!deadline)return '';
 return `<div class="szf-countdown-label" style="margin-top:10px">OYLAMANIN BİTMESİNE KALAN SÜRE</div><div class="szf-countdown" data-countdown-to="${attrs(deadline)}" data-mvp-countdown="${attrs(id)}"><div><strong data-cd-days>--</strong><span>GÜN</span></div><div><strong data-cd-hours>--</strong><span>SAAT</span></div><div><strong data-cd-minutes>--</strong><span>DAKİKA</span></div><div><strong data-cd-seconds>--</strong><span>SANİYE</span></div></div>`;
}
let szfMvpDeadlineRefreshBusy=false,szfMvpDeadlineRefreshNext=0;
async function szfRefreshFinishedMvp(){
 if(!db||!user||szfMvpDeadlineRefreshBusy||Date.now()<szfMvpDeadlineRefreshNext)return;
 const ids=[...new Set([...document.querySelectorAll('[data-mvp-countdown]')].filter(el=>Date.now()>=new Date(el.dataset.countdownTo).getTime()).map(el=>el.dataset.mvpCountdown))];
 if(!ids.length)return;
 szfMvpDeadlineRefreshBusy=true;szfMvpDeadlineRefreshNext=Date.now()+5000;
 try{
 let changed=false;
 for(const id of ids){const {data,error}=await db.rpc('szf_mvp_state_v130',{p_match:id});if(!error&&data?.finished){mvpStates[id]=data;await szfLoadWeeklyAwardStates(leagueMatches.filter(m=>String(m.id)===String(id)));changed=true;}}
 if(changed&&(view==='home'||view==='matches'))render();
 }catch(e){console.warn('MVP kapanışı',e)}finally{szfMvpDeadlineRefreshBusy=false;}
}
function refreshHomeCountdown(){
 document.querySelectorAll('[data-countdown-to]').forEach(el=>{
  const end=new Date(el.dataset.countdownTo).getTime();let seconds=Math.max(0,Math.floor((end-Date.now())/1000));
  const vals=[Math.floor(seconds/86400),Math.floor(seconds%86400/3600),Math.floor(seconds%3600/60),seconds%60];
  ['days','hours','minutes','seconds'].forEach((k,i)=>{const n=el.querySelector('[data-cd-'+k+']');if(n)n.textContent=String(vals[i]).padStart(2,'0')});
 });
}
setInterval(()=>{if(view==='home'||view==='matches'){refreshHomeCountdown();szfRefreshFinishedMvp();}},1000);
// Automatically restore the ordinary player list when the match rating window ends.
setInterval(()=>{if(view!=='assessment'||!user)return;const current=assessmentFocusMatch();const id=current?String(current.id):null;if(id!==assessmentPickerFocusId)render();},30000);
function guestKey(name){return formatPersonName(name||'').toLocaleLowerCase('tr-TR').replace(/\s+/g,' ').trim()}
function guestTeamRating(g){
 // A guest's score is attached to this specific appearance, not to their name.
 // A later week's score must never override an earlier match's saved score.
 const embedded=g?.szf_guest_match_ratings;
 const saved=Array.isArray(embedded)?embedded[0]?.overall:embedded?.overall;
 if(saved!==undefined&&saved!==null&&Number.isFinite(Number(saved)))return Number(saved);
 const matchScore=guestMatchRatings[String(g.id)];
 if(matchScore!==undefined&&matchScore!==null&&Number.isFinite(Number(matchScore)))return Number(matchScore);
 const defaultScore=guestOverallRatings[guestKey(g.display_name)];
 return defaultScore!==undefined&&defaultScore!==null&&Number.isFinite(Number(defaultScore))?Number(defaultScore):70;
}
function recurringGuestStats(){
 const groups=new Map();
 extras.guests.filter(g=>!linkedPlayerId(g)).forEach(g=>{
  const key=guestKey(g.display_name);if(!key)return;
  if(!groups.has(key))groups.set(key,{name:formatPersonName(g.display_name),rows:[],matches:new Set(),goals:0,assists:0,wins:0,draws:0,losses:0});
  const a=groups.get(key);a.rows.push(g);const m=leagueMatches.find(x=>String(x.id)===String(g.match_id));
  if(m&&m.status==='completed'&&!a.matches.has(String(m.id))){
   a.matches.add(String(m.id));const r=Number(m.red_score),w=Number(m.white_score);
   if(g.team_color&&m.red_score!=null&&m.white_score!=null){const own=g.team_color==='red'?r:w,other=g.team_color==='red'?w:r;if(own>other)a.wins++;else if(own===other)a.draws++;else a.losses++}
  }
  extras.events.filter(e=>String(e.guest_id)===String(g.id)).forEach(e=>{if(e.event_type==='goal'||e.kind==='goal')a.goals++;if(e.event_type==='assist'||e.kind==='assist')a.assists++});
 });
 return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'tr'));
}
function guestStatsPanel(){
 if(!adminInfo)return '';
 const a=recurringGuestStats();
 return `<details class="szf-guest-history"><summary>👤 Misafir İstatistikleri (${a.length})</summary><p class="soft">Aynı tam adla gelen eşleştirilmemiş misafirlerin geçmiş maçları birlikte gösterilir. Farklı kişilerin aynı adı kullanmamasına dikkat edin.</p>${a.length?a.map(g=>`<div class="szf-guest-stat"><div class="szf-guest-stat-name"><strong>${esc(g.name)} (Misafir)</strong><button type="button" class="btn small lime" data-link-guest-group="${attrs(g.rows.map(x=>x.id).join(','))}">Eşleştir</button></div><span>${g.matches.size} maç · ${g.goals} gol · ${g.assists} asist · ${g.wins} G / ${g.draws} B / ${g.losses} M</span></div>`).join(''):'<p class="soft">Henüz misafir kaydı yok.</p>'}</details>`;
}

/* v201 — SZF SPOR: serious-looking newspaper, playful headlines, real match facts. */
function szfNewspaperData(match){
 if(!match||match.red_score==null||match.white_score==null)return null;
 const mv=mvpStates[String(match.id)];
 if(!mv?.finished||Number(mv.vote_count||0)<1||!Array.isArray(mv.winners)||!mv.winners.length)return null;
 const guests=extras.guests.filter(g=>String(g.match_id)===String(match.id));
 const cardsById=new Map(currentCards().map(c=>[String(c.id),c.display_name]));
 const findName=key=>{
  const k=String(key);
  if(k.startsWith('p:'))return cardsById.get(k.slice(2))||publicProfiles.find(p=>String(p.id)===k.slice(2))?.display_name||'';
  if(k.startsWith('g:')){
   const guest=guests.find(g=>String(g.id)===k.slice(2));
   if(!guest)return '';
   return (linkedPlayerId(guest)&&cardsById.get(String(linkedPlayerId(guest))))||guest.display_name||'';
  }
  return '';
 };
 const winners=[...new Set(mv.winners.map(findName).filter(Boolean).map(formatPersonName))];
 if(!winners.length)return null;
 const events=extras.events.filter(e=>String(e.match_id)===String(match.id)&&e.kind==='goal');
 const scorers=new Map();
 for(const event of events){
  const guest=event.guest_id?guests.find(g=>String(g.id)===String(event.guest_id)):null;
  const name=guest?(linkedPlayerId(guest)&&cardsById.get(String(linkedPlayerId(guest))))||guest.display_name:cardsById.get(String(event.player_id))||publicProfiles.find(p=>String(p.id)===String(event.player_id))?.display_name;
  if(name)scorers.set(formatPersonName(name),(scorers.get(formatPersonName(name))||0)+1);
 }
 const topScorers=[...scorers].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'tr'));
 const red=Number(match.red_score),white=Number(match.white_score);
 const winningTeam=red>white?'KIRMIZI':white>red?'BEYAZ':'BERABERLİK';
 // v206: maç istatistiklerinden farklı, doğrulanabilir gazete hikâyeleri üret.
 const validScore=x=>x?.red_score!=null&&x?.white_score!=null&&Number.isFinite(Number(x.red_score))&&Number.isFinite(Number(x.white_score));
 const totals=leagueMatches.filter(x=>x.status==='completed'&&validScore(x)).map(x=>Number(x.red_score)+Number(x.white_score)).sort((a,b)=>a-b);
 const typical=totals.length>=3?totals[Math.floor(totals.length/2)]:8;
 const total=red+white,difference=Math.abs(red-white);
 const currentPeople=weeklyPlayers.filter(p=>String(p.match_id)===String(match.id));
 const playersInMatch=new Map();
 const resolveId=(p,g)=>{
  if(p)return String(p);
  const guest=guests.find(x=>String(x.id)===String(g));
  return String(linkedPlayerId(guest)||'');
 };
 for(const p of currentPeople)if(['red','white'].includes(p.team_color))playersInMatch.set(String(p.player_id),p.team_color);
 for(const g of guests)if(linkedPlayerId(g)&&['red','white'].includes(g.team_color))playersInMatch.set(String(linkedPlayerId(g)),g.team_color);
 const getName=id=>formatPersonName(cardsById.get(String(id))||publicProfiles.find(p=>String(p.id)===String(id))?.display_name||'');
 const scoreWinner=red>white?'red':white>red?'white':null;
 const winnerSide=scoreWinner==='red'?'KIRMIZI':'BEYAZ';
 // Her sayı, aynı maç için aynı kalır; tarih ve maç kimliği manşet çeşitliliğini sağlar.
 const hash=[...String(match.id)].reduce((n,c)=>((n*31+c.charCodeAt(0))>>>0),7);
 const stories=[];
 const add=(type,weight,headlines,description)=>{if(!headlines.length)return;stories.push({type,weight,headline:headlines[(hash+stories.length*7)%headlines.length],summary:description})};
 if(total>=Math.max(11,typical+3)){
  add('gol-yagmuru',3,['GOL YAĞMURU! KALELER MESAİYE KALDI','FİLELERİN İZİN GÜNÜ YOK!','SAVUNMALAR TATİLDE, GOLLER MESAİDE!','GOL SAĞANAĞI: TABELA YETİŞEMEDİ'],total+' golün atıldığı maç '+red+'-'+white+' sonuçlandı. Kale ağları bu hafta fazla mesai yaptı.');
 }
 if(total<=Math.min(5,typical-3)){
  add('kisir',3,['KISIR GECE: GOLLER İZNE ÇIKTI','GOL KITLIĞI: TABELA SAKİN KALDI','FORVETLER BUGÜN GÖREVDE MİYDİ?'],total===0?'Maç golsüz bitti. Skor tabelası gece boyunca sessiz kaldı.':'Toplam '+total+' gol görülen mücadele '+red+'-'+white+' bitti. Gol yolları bu hafta pek işlek değildi.');
 }
 if(scoreWinner&&Math.min(red,white)<=3){
  const conceded=Math.min(red,white);
  add('savunma',3,[winnerSide+' SAVUNMASI GEÇİT VERMEDİ!','ARKAYI SAĞLAM TUTTULAR, SONUCU ALDILAR','SAVUNMA DUVARI: RAKİBE '+conceded+' GOL İZNİ'],winnerSide+' takımı '+conceded+' gol yiyerek '+red+'-'+white+' kazandı. Savunma hattının katkısı skora yansıdı.');
 }
 if(scoreWinner&&Math.max(red,white)>=7){
  add('hucum',3,[winnerSide+' HÜCUM HATTI VİTES YÜKSELTTİ!','KALEYE ABONE OLDULAR: '+Math.max(red,white)+' GOL','HÜCUMDA FRENİ UNUTTULAR!'],winnerSide+' takımı '+Math.max(red,white)+' gol bulup '+red+'-'+white+' kazandı. Rakip savunmaya rahat bir gece yaşatmadılar.');
 }
 if(scoreWinner&&Math.min(red,white)>=5){
  const loser=scoreWinner==='red'?'BEYAZ':'KIRMIZI';
  add('kaybeden',3,[loser+' KAYBETTİ AMA PES ETMEDİ','MAĞLUBİYETİN İÇİNDEN '+Math.min(red,white)+' GOL ÇIKTI!','BU KADAR GOLLE KAYBETMEK DE MARİFET!'],loser+' takımı '+Math.min(red,white)+' gol atmasına rağmen '+red+'-'+white+' mağlup oldu. Hücumun mesaisi galibiyete yetmedi.');
 }
 if(difference>=5)add('fark',2,['FARK AÇILDI, HESAP MAKİNELERİ ÇIKTI!','SAHADA TEK TARAFLI TRAFİK','SKOR TABELASINDA AĞIR MESAİ'],winnerSide+' takımı '+difference+' farkla kazandı. Son skor '+red+'-'+white+'.');
 if(red===white)add('beraberlik',3,['PUANLAR PAYLAŞILDI, TARTIŞMA BİTMEDİ','SAHADA DENGE, SOHBETTE REKABET','KAZANAN YOK, KONUŞACAK ÇOK ŞEY VAR'],red+'-'+white+' biten maçta iki takım birbirine üstünlük kuramadı.');
 const hatTrick=topScorers.find(([,n])=>n>=3);
 if(hatTrick)add('golcu',4,['HAT-TRICK ALARMI: '+hatTrick[0].toLocaleUpperCase('tr-TR')+' DURDURULAMADI!','GOL DOSYASINI '+hatTrick[0].toLocaleUpperCase('tr-TR')+' KAPATTI!'],hatTrick[0]+' kayıtlara geçen '+hatTrick[1]+' golle maçın öne çıkan golcüsü oldu.');
 else if(topScorers[0]?.[1]>=2){
  const scorer=topScorers[0];
  add('golcu',2,['FİLELERİ '+scorer[0].toLocaleUpperCase('tr-TR')+' YOKLADI!','GOLCÜ SAHNEDE: '+scorer[0].toLocaleUpperCase('tr-TR')],scorer[0]+' '+scorer[1]+' gol attı. Maç '+red+'-'+white+' bitti.');
 }
 // Kaydedilmiş gol-asist bağlantıları: sadece gerçek ikililer gazeteye girer.
 const byEventId=new Map(extras.events.filter(e=>String(e.match_id)===String(match.id)&&e.kind==='goal').map(e=>[String(e.id),e]));
 const collaborations=new Map();
 for(const assist of extras.events.filter(e=>String(e.match_id)===String(match.id)&&e.kind==='assist')){
  const goal=byEventId.get(String(assist.goal_event_id||''));
  if(!goal)continue;
  const assister=resolveId(assist.player_id,assist.guest_id),scorer=resolveId(goal.player_id,goal.guest_id);
  const assistedName=assister?getName(assister):findName('g:'+String(assist.guest_id||''));
  const scoredName=scorer?getName(scorer):findName('g:'+String(goal.guest_id||''));
  if(!assistedName||!scoredName||assistedName===scoredName)continue;
  const key=assistedName+'|'+scoredName;
  collaborations.set(key,(collaborations.get(key)||0)+1);
 }
 const pairs=[...collaborations].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'tr'));
 // Aynı golcüye aynı maçta en az iki kayıtlı asist yoksa ortaklık manşeti yazma.
 if(pairs.length&&pairs[0][1]>=2){
  const [pair,n]=pairs[0],[assister,scorer]=pair.split('|');
  const titles=n>=3?[
   'MUHTEŞEM ORTAKLIK! '+assister.toLocaleUpperCase('tr-TR')+' HAZIRLADI, '+scorer.toLocaleUpperCase('tr-TR')+' BİTİRDİ!',
   'BU İKİLİ DURDURULAMIYOR: '+n+' GOLDE AYNI İMZA!'
  ]:[
   'MÜTHİŞ İKİLİ! '+assister.toLocaleUpperCase('tr-TR')+' & '+scorer.toLocaleUpperCase('tr-TR'),
   'İKİ KEZ AYNI TARİFE: '+assister.toLocaleUpperCase('tr-TR')+' → '+scorer.toLocaleUpperCase('tr-TR')
  ];
  add('asist',2,titles,assister+' aynı maçta '+scorer+' için '+n+' gol pası verdi. '+n+' golde aynı ikili sahneye çıktı.');
 }
 // H2H ve takım arkadaşlığı: aynı maçta bulunan kayıtlı/eşleşmiş oyuncuların
 // yalnızca daha önce tamamlanmış karşılaşmalarını say; hayalî seri üretme.
 const prior=leagueMatches.filter(m=>m.status==='completed'&&validScore(m)&&new Date(m.match_date)<new Date(match.match_date)).sort((a,b)=>new Date(a.match_date)-new Date(b.match_date));
 const currentIds=[...playersInMatch.keys()].filter(id=>getName(id));
 const histories=prior.map(m=>{
  const sides=new Map();
  for(const p of weeklyPlayers)if(String(p.match_id)===String(m.id)&&['red','white'].includes(p.team_color))sides.set(String(p.player_id),p.team_color);
  for(const g of extras.guests)if(String(g.match_id)===String(m.id)&&linkedPlayerId(g)&&['red','white'].includes(g.team_color))sides.set(String(linkedPlayerId(g)),g.team_color);
  return {m,sides,winner:Number(m.red_score)>Number(m.white_score)?'red':Number(m.white_score)>Number(m.red_score)?'white':null};
 });
 let dominant=null,duo=null;
 for(let i=0;i<currentIds.length;i++)for(let j=i+1;j<currentIds.length;j++){
  const a=currentIds[i],b=currentIds[j],currentSame=playersInMatch.get(a)===playersInMatch.get(b);
  let together=0,togetherWins=0,opposed=0,aWins=0,bWins=0;
  for(const row of histories){
   const sa=row.sides.get(a),sb=row.sides.get(b);
   if(!sa||!sb)continue;
   if(sa===sb){together++;if(row.winner===sa)togetherWins++}
   else{opposed++;if(row.winner===sa)aWins++;else if(row.winner===sb)bWins++}
  }
  if(!currentSame&&opposed>=3&&Math.abs(aWins-bWins)>=3){
   const leader=aWins>bWins?a:b,lagger=aWins>bWins?b:a,lead=Math.max(aWins,bWins);
   if(!dominant||lead>dominant.lead)dominant={leader,lagger,lead,opposed};
  }
  if(currentSame&&together>=3&&togetherWins>=3){
   if(!duo||togetherWins>duo.wins)duo={a,b,wins:togetherWins,played:together};
  }
 }
 if(dominant){
  const leader=getName(dominant.leader),lagger=getName(dominant.lagger);
  add('rekabet',4,[leader.toLocaleUpperCase('tr-TR')+' RAKİBİNE ŞANS TANIMIYOR!','EZELİ REKABETTE İBRE '+leader.toLocaleUpperCase('tr-TR')+' TARAFINDA!'],leader+' ile '+lagger+' daha önce '+dominant.opposed+' kez rakip oldu. '+leader+' bu karşılaşmaların '+dominant.lead+' tanesini kazandı. Rövanş kapıda.');
 }
 if(duo){
  const a=getName(duo.a),b=getName(duo.b);
  add('arkadaslik',3,['AYNI FORMADA GÜÇ BİRLİĞİ: '+a.toLocaleUpperCase('tr-TR')+' & '+b.toLocaleUpperCase('tr-TR'),'BU İKİLİ BİRBİRİNİ BULDU!'],a+' ve '+b+' daha önce '+duo.played+' kez takım arkadaşı oldu, bunların '+duo.wins+' tanesini birlikte kazandı.');
 }
 // Sonuç serileri: oyuncunun sadece katıldığı, sonuçlandırılmış maçlar hesaba katılır.
 const currentOutcome=id=>{
  const side=playersInMatch.get(id);
  if(!side||!scoreWinner)return null;
  return scoreWinner===side?'W':'L';
 };
 let winStreak=null,lossStreak=null;
 for(const id of currentIds){
  const latest=currentOutcome(id);
  if(!latest)continue;
  let run=1;
  for(let n=histories.length-1;n>=0;n--){
   const row=histories[n],side=row.sides.get(id);
   if(!side)continue; // Oynamadığı hafta seriyi bozmaz.
   const outcome=!row.winner?'D':row.winner===side?'W':'L';
   if(outcome!==latest)break;
   run++;
  }
  if(latest==='W'&&run>=3&&(!winStreak||run>winStreak.run))winStreak={id,run};
  if(latest==='L'&&run>=3&&(!lossStreak||run>lossStreak.run))lossStreak={id,run};
 }
 if(winStreak){
  const name=getName(winStreak.id);
  add('galibiyet-serisi',4,[name.toLocaleUpperCase('tr-TR')+' DURDURULAMIYOR!','KAZANMAYA ABONE OLDU: '+name.toLocaleUpperCase('tr-TR'),'BU SERİYİ KİM BOZACAK?'],name+' oynadığı son '+winStreak.run+' maçtan galibiyetle ayrıldı. Kazanma alışkanlığı rakipleri düşündürüyor.');
 }
 if(lossStreak){
  const name=getName(lossStreak.id);
  add('maglubiyet-serisi',4,[name.toLocaleUpperCase('tr-TR')+' İÇİN ÇIKIŞ KAPISI ARANIYOR!','KARA BULUTLAR DAĞILMIYOR: '+name.toLocaleUpperCase('tr-TR'),'GALİBİYET HASRETİ MANŞET OLDU!'],name+' forma giydiği son '+lossStreak.run+' maçta yenildi. Spor servisi, çıkış için yeni taktikler bekliyor.');
 }
 // Eğlenceli kulis başlıkları; gerçek kavga, tartışma veya oyuncu açıklaması iddia edilmez.
 if(scoreWinner&&difference>=4){
  const losingColor=scoreWinner==='red'?'BEYAZ':'KIRMIZI';
  add('mizahi-kulis',3,[losingColor+' SOYUNMA ODASINDA NELER OLUYOR?','BU SKORDAN SONRA TAKTİK TAHTASI TEHLİKEDE!','TAKIM İÇİNDE TAKTİK ANLAŞMAZLIK MI VAR?'],losingColor+' takımı '+red+'-'+white+' kaybetti. “Taktik anlaşmazlık mı var?” sorusu tamamen gazetenin esprili yorumu; gerçek bir anlaşmazlık bilgisi bulunmuyor.');
 }else if(scoreWinner&&lossStreak){
  add('mizahi-kulis',2,['SOYUNMA ODASINDA BİRİLERİ HESAP SORUYOR MU?','GALİBİYET NEREDE? KULİSLER HAREKETLİ!'],getName(lossStreak.id)+' için yenilgi serisi sürüyor. Kulisten haber değil, skor tabelasına bakıp yapılmış bir spor gazetesi şakası.');
 }
 if(winners.length>1)add('mvp',2,['MVP KÜRSÜSÜNDE ORTAKLIK VAR!','MANŞETİ PAYLAŞAMADILAR!'],'Maçın Adamı oylamasında '+winners.length+' oyuncu aynı en yüksek oya ulaştı.');
 if(!stories.length)add('mac',1,['MAÇ BİTTİ, MUHABBET BİTMEDİ','SAHADA MÜCADELE, MANŞETTE REKABET','SKOR KONUŞTU, RÖVANŞ MASADA'],red+'-'+white+' biten karşılaşma yeni haftanın rekabetini başlattı.');
 // Hiçbir hikâye zorunlu manşet değildir: uygun konulardan dengeli seçim yap.
 // Özellikle gol-asist ortaklığı, MVP veya başka tek bir konu manşeti ele geçirmesin.
 const chosen=stories[(hash>>>3)%stories.length];
 // v210: Manşetler gerçek oyuncuları anmalı; sadece renk veya skor arkadaşlara hitap etmiyor.
 const sideRoster=color=>{
  const seen=new Set(),result=[];
  const push=(id,name,position)=>{
   const k=String(id||name||'').trim();if(!k||seen.has(k)||!name)return;
   seen.add(k);result.push({id:k,name:formatPersonName(name),position:String(position||'').toUpperCase()});
  };
  for(const p of currentPeople.filter(p=>p.team_color===color)){
   const card=currentCards().find(c=>String(c.id)===String(p.player_id));
   const profile=publicProfiles.find(c=>String(c.id)===String(p.player_id));
   push(p.player_id,card?.display_name||profile?.display_name,card?.position||profile?.position);
  }
  for(const g of guests.filter(g=>g.team_color===color)){
   const linked=linkedPlayerId(g),card=linked?currentCards().find(c=>String(c.id)===String(linked)):null;
   const profile=linked?publicProfiles.find(p=>String(p.id)===String(linked)):null;
   push(linked||'guest:'+g.id,card?.display_name||profile?.display_name||g.display_name,card?.position||profile?.position||g.position);
  }
  return result;
 };
 const redPlayers=sideRoster('red'),whitePlayers=sideRoster('white');
 const winningPlayers=scoreWinner==='red'?redPlayers:whitePlayers;
 const losingPlayers=scoreWinner==='red'?whitePlayers:redPlayers;
 const choosePerson=(list,preferred)=>{
  const matching=preferred?list.filter(x=>preferred.includes(x.position)):[];
  const group=matching.length?matching:list;
  return group.length?group[hash%group.length]:null;
 };
 const winningKeeper=winningPlayers.find(x=>x.position==='KL');
 const defensiveHero=winningKeeper||choosePerson(winningPlayers,['DEF'])||choosePerson(winningPlayers);
 const attackingHero=topScorers.find(([name])=>winningPlayers.some(x=>x.name===name));
 const losingHero=topScorers.find(([name])=>losingPlayers.some(x=>x.name===name));
 const winName=choosePerson(winningPlayers)?.name||winners[0];
 const loseName=choosePerson(losingPlayers)?.name||winners[0];
 const sampleNames=[...redPlayers,...whitePlayers].map(p=>p.name);
 const pickedName=sampleNames.length?sampleNames[hash%sampleNames.length]:winners[0];
 const caps=name=>String(name||'').toLocaleUpperCase('tr-TR');
 // v213: Skor ve gol adedi aşağıdaki tabloda zaten var. Üst haberde sayı tekrarlamak yerine
 // kısa, oyuncu odaklı, mizahi spor yazarlığı kullan.
 const editorial=(options)=>options[(hash>>>5)%options.length];
 let headline=chosen.headline,summary=chosen.summary;
 if(chosen.type==='golcu'&&topScorers.length){
  const name=topScorers[0][0];
  headline=editorial([caps(name)+' RAKİBİN EZBERİNİ BOZDU!','SAVUNMANIN BAŞ AĞRISI: '+caps(name),'BU HAFTA '+caps(name)+' İÇİN AYRI ÖNLEM GEREKİYORDU!']);
  summary=editorial([
   name+' gol yollarını iyi biliyor; karşı savunmanın gelecek hafta toplantı gündemi belli.',
   'Rakip savunmanın başını ağrıtan isim '+name+'. Bir dahaki maçta özel markaj konuşulursa şaşırmayın.',
   name+' bugün sahada iz bıraktı. Rakipler önümüzdeki karşılaşma için yeni plan arayabilir.'
  ]);
 }else if(chosen.type==='savunma'&&defensiveHero){
  const name=defensiveHero.name;
  headline=editorial([caps(name)+' VE ARKADAŞLARI KALEYİ KOLAY AÇTIRMADI!','SAVUNMADA NÖBETÇİ: '+caps(name),'ARKA TARAFTA '+caps(name)+' FAKTÖRÜ!']);
  summary=editorial([
   name+' ve savunma arkadaşları rakibin işini zorlaştırdı. Hücumcuların kapıyı çalmadan girmesi mümkün olmadı.',
   'Savunmada '+name+' öne çıktı; rakip atakların işi bu hafta kolay değildi.',
   name+' için sessiz sedasız görev gecesi. Savunma başarılı olunca manşeti hep golcüler mi alacak?'
  ]);
 }else if(chosen.type==='hucum'){
  const name=attackingHero?.[0]||winName;
  headline=editorial([caps(name)+' ÖNDE, RAKİP SAVUNMA DÜŞÜNCEDE!','HÜCUM HATTININ İŞTAHI AÇILDI: '+caps(name),'GOL YOLLARINDA '+caps(name)+' ETKİSİ']);
  summary=editorial([
   name+' ve takım arkadaşları hücumda tempoyu artırdı. Rakibin savunma planları bir sonraki maç için yeniden masaya yatırılabilir.',
   'Hücumun bu kadar işlediği gecede '+name+' da gündemde. Karşı takımın savunma toplantısı uzayabilir.'
  ]);
 }else if(chosen.type==='kaybeden'){
  const name=losingHero?.[0]||loseName;
  headline=caps(name)+' UĞRAŞTI, TAKIM YİNE DE KAYBETTİ!';
  summary=editorial([
   name+' tarafında hücum çabası vardı ama tabelanın son sözü başka oldu. Teselli konuşması isteyenler sıraya girebilir.',
   'Hücumda '+name+' dikkat çekti, savunma ise aynı mutlulukta değil. Bir sonraki maç için toplantı şart gibi.'
  ]);
 }else if(chosen.type==='gol-yagmuru'){
  headline=caps(pickedName)+' BU GOL YAĞMURUNDAN KAÇAMADI!';
  summary=editorial([
   'Kale ağları dinlenmeye fırsat bulamadı. '+pickedName+' da sahadaydı; savunmaların hafta içi düşünmesi gereken çok şey var.',
   'Bu kadar hareketli gecede '+pickedName+' da işin içindeydi. Gol yağmuru için şemsiye henüz icat edilmedi.'
  ]);
 }else if(chosen.type==='kisir'){
  headline=caps(pickedName)+' DA SAHADAYDI, GOLLER İZİNDEYDİ!';
  summary=editorial([
   'Fileler fazla yorulmadı. '+pickedName+' ve arkadaşları için hücum planı gelecek haftanın ev ödevi olabilir.',
   'Skor tabelası sakin, saha sohbeti hareketli. '+pickedName+' için gol orucunu bozacak yeni fırsatlar sırada.'
  ]);
 }else if(chosen.type==='fark'){
  headline=caps(winName)+' VE ARKADAŞLARI FRENİ UNUTTU!';
  summary=editorial([
   winName+' kazanan taraftaydı. Karşı takımın dönüş yolunda taktik tahtasını yeniden açması şaşırtıcı olmaz.',
   'Fark açılınca rövanşın konusu da belli oldu. '+winName+' ve ekip arkadaşları bir sonraki maçı şimdiden bekliyor.'
  ]);
 }else if(chosen.type==='beraberlik'){
  const a=redPlayers[0]?.name||winners[0],b=whitePlayers[0]?.name||winners[0];
  headline=caps(a)+' İLE '+caps(b)+' YENİŞEMEDİ!';
  summary=editorial([
   'İki taraf da son sözü söyleyemedi. '+a+' ile '+b+' arasındaki saha hesabı gelecek maça kaldı.',
   'Kazanan çıkmadı; '+a+' ve '+b+' için rövanş sohbeti şimdiden başladı.'
  ]);
 }else if(chosen.type==='mizahi-kulis'&&losingPlayers.length){
  headline=caps(loseName)+' VE EKİBİNDE TAKTİK KRİZ Mİ VAR?';
  summary='Yenilginin ardından '+loseName+' ve arkadaşları için taktik soruları havada uçuşuyor. Elbette bu yalnızca gazetenin mizahi yakıştırması.';
 }else if(chosen.type==='asist'){
  // Gerçekten en az iki kez birlikte gol üreten ikililer için haber zaten doğrulanmış.
  const pair=pairs[0]?.[0]?.split('|')||[];
  if(pair.length===2){
   headline=editorial(['BU İKİLİ GÖZÜ KAPALI ANLAŞIYOR: '+caps(pair[0])+' & '+caps(pair[1]),caps(pair[0])+' ADRESİ BİLİYOR, '+caps(pair[1])+' NOKTALIYOR!']);
   summary=pair[0]+' ile '+pair[1]+' arasındaki uyum rakip savunmanın yeni meselesi. Bir dahaki sefere pas kanalı kapatılabilecek mi?';
  }
 }else if(chosen.type==='galibiyet-serisi'&&winStreak){
  const name=getName(winStreak.id);
  headline=caps(name)+' KAZANMAYI ALIŞKANLIK YAPTI!';
  summary='Galibiyet serisini sürdüren '+name+' için en zor soru artık şu: Bu seriyi kim bitirecek?';
 }else if(chosen.type==='maglubiyet-serisi'&&lossStreak){
  const name=getName(lossStreak.id);
  headline=caps(name)+' İÇİN ÇIKIŞ KAPISI ARANIYOR!';
  summary='Üst üste gelen yenilgilerin ardından '+name+' için kayıp galibiyet ilanı mı verilecek? Spor servisinin merakı büyük.';
 }else if(chosen.type==='mac'){
  headline=caps(pickedName)+' BU HAFTANIN SAHA GÜNDEMİNDE!';
  summary='Saha kapandı ama '+pickedName+' ve arkadaşlarının muhabbeti daha bitmemiş olabilir. Rövanşa kadar tartışacak konu bol.';
 }else if(chosen.type==='rekabet'&&dominant){
  const leader=getName(dominant.leader),lagger=getName(dominant.lagger);
  summary=leader+' bu eşleşmede üstünlüğünü sürdürüyor. '+lagger+' için rövanş, sıradan bir maç olmaktan çıktı.';
 }else if(chosen.type==='arkadaslik'&&duo){
  const a=getName(duo.a),b=getName(duo.b);
  summary=a+' ile '+b+' aynı takıma gelince işler yolunda gidiyor. Rakipler eşleşme listesine yeniden bakabilir.';
 }else if(chosen.type==='mvp'){
  summary=winners.join(' ile ')+' oylamada zirveyi paylaştı. Tek ödüle iki aday çıkınca gazete de manşeti bölüştü.';
 }
 // Bir maçta skor ve gol sayısı zaten görünüyor: haberin altına bir kez daha aynı rakamları yazma.
 // Diğer haber türleri için de skoru yineleyen kalıpları temizle.
 summary=String(summary).replace(new RegExp('\\b'+red+'\\s*[-–]\\s*'+white+'\\b','g'),'maç').replace(/\s+/g,' ').trim();
 const mentioned=sampleNames.concat(winners).some(n=>n&&headline.toLocaleLowerCase('tr-TR').includes(n.toLocaleLowerCase('tr-TR')));
 if(!mentioned)headline=caps(pickedName)+': '+headline;
 return {match,winners,headline,summary,topScorers,red,white,winningTeam,votes:Number(mv.vote_count||0)};
}
/* Third story is about a real player recorded in this match; no invented statistics. */
function szfThirdNewspaperStory(match,d){
 const excluded=new Set(d.winners.map(n=>String(n).toLocaleLowerCase('tr-TR')));
 const eligible=n=>n&&!['emre','talha'].some(word=>String(n).toLocaleLowerCase('tr-TR').split(/\s+/).includes(word))&&!excluded.has(String(n).toLocaleLowerCase('tr-TR'));
 const scorer=d.topScorers.find(([name])=>eligible(name));
 if(scorer){
  const [name,goals]=scorer;
  return {headline:String(name).toLocaleUpperCase('tr-TR')+' RAKİP SAVUNMANIN EV ÖDEVİ OLDU!',
   body:name+' bu maçta '+goals+' gol kaydetti. Rövanş öncesi rakip savunmanın taktik defterini yeniden açması gerekebilir!'};
 }
 const roster=weeklyPlayers.filter(p=>String(p.match_id)===String(match.id)).map(p=>
  currentCards().find(c=>String(c.id)===String(p.player_id))?.display_name||
  publicProfiles.find(c=>String(c.id)===String(p.player_id))?.display_name
 );
 const guests=extras.guests.filter(g=>String(g.match_id)===String(match.id)).map(g=>g.display_name);
 const candidates=[...new Set([...roster,...guests].filter(Boolean).map(formatPersonName).filter(eligible))];
 if(candidates.length){
  const seed=[...String(match.id)].reduce((a,c)=>a+c.charCodeAt(0),0);
  const name=candidates[seed%candidates.length];
  return {headline:name.toLocaleUpperCase('tr-TR')+' İÇİN TAKTİK MASASI KURULDU!',
   body:name+' sahadaydı. Spor servisinin kritik sorusu: Bir sonraki maçta sürpriz bu isimden mi gelecek? Taktik masası tamamen mizahi bir yakıştırma.'};
 }
 return {headline:'RÖVANŞ ÖNCESİ TAKTİK DEFTERİ AÇILDI!',
  body:'Takımlar için bir sonraki maçın gündemi belli: Savunmada açık bırakmadan hücumda fırsat yakalamak. Spor servisi rövanşı bekliyor.'};
}
/* v256 — Gazete: otomatik, maç kayıtlarına dayalı mizahi oyuncu açıklaması. */
function szfNewspaperPressVoice(match){
 const guests=extras.guests.filter(g=>String(g.match_id)===String(match.id));
 const cards=currentCards();
 const nameFor=id=>formatPersonName(cards.find(c=>String(c.id)===String(id))?.display_name||publicProfiles.find(p=>String(p.id)===String(id))?.display_name||'Oyuncu');
 const roster=new Map();
 for(const p of weeklyPlayers.filter(p=>String(p.match_id)===String(match.id))){
  roster.set(String(p.player_id),{key:'p:'+p.player_id,name:nameFor(p.player_id),team:p.team_color,playerId:String(p.player_id),guestIds:[]});
 }
 for(const g of guests){
  const linked=linkedPlayerId(g);
  const key=linked?'p:'+linked:'g:'+g.id;
  if(roster.has(key)){roster.get(key).guestIds.push(String(g.id));continue;}
  roster.set(key,{key,name:linked?nameFor(linked):formatPersonName(g.display_name||'Misafir'),team:g.team_color,playerId:linked?String(linked):null,guestIds:[String(g.id)]});
 }
 const candidates=[...roster.values()].filter(p=>p.name&&['red','white'].includes(p.team));
 if(!candidates.length)return {name:'SZF oyuncusu',quote:'Skor tabelası konuştu, bizim takımın açıklaması bir sonraki maça kaldı.'};
 const seed=[...String(match.id)].reduce((n,c)=>((n*33+c.charCodeAt(0))>>>0),17);
 const player=candidates[seed%candidates.length];
 const scored=extras.events.filter(e=>String(e.match_id)===String(match.id)&&e.kind==='goal'&&
   (player.playerId&&String(e.player_id)===player.playerId||player.guestIds.includes(String(e.guest_id))));
 const assisted=extras.events.filter(e=>String(e.match_id)===String(match.id)&&e.kind==='assist'&&
   (player.playerId&&String(e.player_id)===player.playerId||player.guestIds.includes(String(e.guest_id))));
 const red=Number(match.red_score),white=Number(match.white_score);
 const ours=player.team==='red'?red:white, theirs=player.team==='red'?white:red;
 const mates=candidates.filter(p=>p.key!==player.key&&p.team===player.team);
 const mate=mates.length?mates[(seed>>>3)%mates.length].name:'takım arkadaşlarım';
 let choices=[];
 if(scored.length>=2)choices=[
  'Ben '+scored.length+' gol attım, daha ne yapayım? '+mate+' bile maçtan sonra bana taktik vermeye başladı.',
  'Bugün '+scored.length+' gol buldum. Soyunma odasında hâlâ benden fazlasını isteyenler var.'
 ];
 else if(scored.length===1)choices=[
  'Golümü attım, görevimi yaptım. '+mate+' biraz daha yardım etseydi manşet daha da güzel olurdu.',
  'Bir gol yazdırdım ama bazı arkadaşlar hâlâ benden hat-trick bekliyor.'
 ];
 else if(assisted.length>=1)choices=[
  assisted.length+' asist yaptım. Ben servis yapıyorum, golün alkışını başkaları topluyor!',
  'Bugün '+assisted.length+' asist yaptım; yine de soyunma odasında kimse teşekkür etmedi.'
 ];
 else if(ours>theirs)choices=[
  'Kazandık ama nasıl kazandığımızı bizim takım da tam çözebilmiş değil.',
  'Galibiyet güzel. '+mate+' bir dahaki maçta beni de oyuna dahil ederse daha da güzel olacak.'
 ];
 else if(ours<theirs)choices=[
  'Yenildik ama suçlu aramayalım. Özellikle de bana bakmayalım.',
  'Maçı kaybettik. '+mate+' ile bir toplantı yapacağız; kendisinin henüz haberi yok.'
 ];
 else choices=[
  'Berabere bitti; kimse küsmesin diye böyle planlamıştık.',
  'Ne yenildik ne kazandık. Soyunma odasında herkes kendini başarılı ilan etti.'
 ];
 // Yayımlanmış 15 Kasım sayısını olduğu gibi koru.
 const originalQuote=choices[(seed>>>1)%choices.length];
 if(String(match.id)==='126eb952-5660-4378-9c30-8ec8b2f3c46a')
  return {name:player.name,quote:originalQuote};
 // 3 Kasım sayısında önceki haftayla tekrarlanan tek-gol / hat-trick esprisini değiştir.
 if(String(match.id)==='2f58f6a1-0536-4c31-8813-c1fe8cb174c6')
  return {name:player.name,quote:scored.length===1
   ? 'Bir golü ben attım, geri kalanını takım arkadaşlarına bıraktım. Her şeyi de benden beklemeyin!'
   : ours>theirs
    ? 'Maçı aldık ama soyunma odasında herkes kendini teknik direktör ilan etti!'
    : 'Bizim takımda bahane çok, sıra bana gelmeden mikrofonu kapatın!'};
 // v261: Her oyuncu konuşabilir. Gol/asist, kaleci, takım arkadaşı, rakip, övgü ve tatlı atışma.
 const rivals=candidates.filter(p=>p.key!==player.key&&p.team!==player.team);
 const rival=rivals.length?rivals[(seed>>>5)%rivals.length].name:'rakip takım';
 const matesWithNames=mates.filter(p=>p.name);
 const mateName=matesWithNames.length?matesWithNames[(seed>>>3)%matesWithNames.length].name:'takım arkadaşlarım';
 const positionFor=p=>{
  const card=p.playerId?cards.find(c=>String(c.id)===p.playerId):null;
  const guest=p.guestIds.length?guests.find(g=>String(g.id)===p.guestIds[0]):null;
  return String(card?.position||guest?.position||'').toUpperCase();
 };
 const isKeeper=['KL','GK','KALECI','KALECİ'].includes(positionFor(player));
 const scoredCount=scored.length, assistedCount=assisted.length;
 const win=ours>theirs,loss=ours<theirs,draw=ours===theirs;
 const speakerKey=String(player.playerId||player.key);
 const thisMatchEvents=extras.events.filter(e=>String(e.match_id)===String(match.id));
 const goalCount=p=>thisMatchEvents.filter(e=>e.kind==='goal'&&
  ((p.playerId&&String(e.player_id)===p.playerId)||p.guestIds.includes(String(e.guest_id)))).length;
 const assistCount=p=>thisMatchEvents.filter(e=>e.kind==='assist'&&
  ((p.playerId&&String(e.player_id)===p.playerId)||p.guestIds.includes(String(e.guest_id)))).length;
 // Bilinen verilere dayalı övgü; gol/asist kaydı olmayan birine gol veya asist atfetme.
 const helpful=matesWithNames.map(p=>({name:p.name,goals:goalCount(p),assists:assistCount(p)}))
  .sort((a,b)=>(b.goals+b.assists)-(a.goals+a.assists));
 const star=helpful.find(p=>p.goals+p.assists>0);
 const themes=[];
 const add=(name,lines)=>{if(lines.length)themes.push({name,lines})};
 add('takilma',[
  'Maçtan sonra '+mateName+' yine konuştu. Ben de mikrofonu ona bırakayım dedim!',
  mateName+' ile taktik konusunda anlaşamadık. İkimiz de kendimizi haklı bulduk!',
  rival+' rövanş istiyorsa takvime yazsın, biz buradayız!',
  'Rakip takımın açıklamalarını bekliyorum. Özellikle '+rival+' ne diyecek merak ettim!',
  'Soyunma odasında herkes teknik direktör, ben sadece basın toplantısına geldim.',
  'Sahada 14 kişi, maçtan sonra 14 ayrı hikâye var!'
 ]);
 add('ovgu',[
  mateName+' olmasa maç sonrası bu kadar rahat konuşamazdım. Hakkını verelim!',
  'Takımdaki herkes konuşuyor ama '+mateName+' bu hafta alkışı hak etti!',
  'Ben konuşmayı severim ama bugün övgüyü '+mateName+' alsın!'
 ]);
 if(star)add('kayitli-katki',[
  star.name+' için ayrı bir alkış istiyorum; '+star.goals+' gol, '+star.assists+' asist yazdırmış!',
  'Bu maç '+star.name+' iş yaptı. Gazetede sadece benim adım geçmesin!'
 ]);
 if(isKeeper)add('kaleci',[
  'Kaleciler hep son konuşur derler, bu kez mikrofonu ben aldım!',
  'Kaleye geçince herkes teknik direktör kesiliyor. '+mateName+' de istisna değil!',
  win?'Kaleci olarak kazandık diye mutluyum; '+mateName+' yine de taktik anlatıyor!':
   loss?'Skor tabelasını ben de gördüm. '+mateName+' benden önce açıklama yapmasın!':
   'Kalede beraberliği izledim, soyunma odasında herkes zafer konuşuyor!'
 ]);
 if(scoredCount)add('gol',[
  'Golümü attım, ama asıl konuşulacak konu '+rival+' ile rövanş!',
  scoredCount+' gol buldum; '+mateName+' yine de eksik arayacak bir şey bulur!',
  'Gol tamam. Şimdi '+mateName+' konuşsun da gündem değişsin!'
 ]);
 if(assistedCount)add('asist',[
  assistedCount+' asist yaptım, alkışlar golcülere gitti. Mikrofon bari bende kalsın!',
  'Pasları ben dağıttım, maç sonu övgüleri '+mateName+' topluyor!'
 ]);
 if(win)add('galibiyet',[
  'Skor güzel, ama '+mateName+' soyunma odasında şimdiden gelecek haftayı anlatıyor!',
  rival+' kusura bakmasın, bu hafta gazete bizim tarafta!',
  'Galibiyet geldi, şimdi herkes kendi kahramanlık hikâyesini anlatıyor!'
 ]);
 else if(loss)add('maglubiyet',[
  'Rövanşta '+rival+' ile tekrar görüşeceğiz, o zaman konuşuruz!',
  'Yenilgiyi konuşmayalım, '+mateName+' ile gelecek maçın planını yapacağız!',
  'Soyunma odasında bahane çoktu, ben mikrofonu kapatmayı tercih ettim!'
 ]);
 else add('beraberlik',[
  rival+' ile yenişemedik, rövanşa kadar atışmaya devam!',
  'Berabere kaldık. '+mateName+' hâlâ kendini galip sayıyor!'
 ]);
 // Sadece oynanan maçlardan ve tekil ID'lerden deterministik seçim; eski gazeteler sabit.
 const chronological=[...leagueMatches].filter(x=>x.status==='completed')
  .sort((a,b)=>new Date(a.match_date)-new Date(b.match_date));
 const sequence=Math.max(0,chronological.findIndex(x=>String(x.id)===String(match.id)));
 const theme=themes[(seed+sequence*11)%themes.length];
 const quote=theme.lines[(Math.floor(seed/9)+sequence*7)%theme.lines.length];
 return {name:player.name,quote:quote||originalQuote};
}
/* v258 — Skor altı kısa, esprili ve maç farkına uygun gazete yorumu. */
function szfNewsScoreComment(m,d){
 const red=Number(d.red),white=Number(d.white),diff=Math.abs(red-white);
 const winner=red>white?'Kırmızılar':'Beyazlar';
 const loser=red>white?'Beyazlar':'Kırmızılar';
 const total=red+white;
 let options;
 if(diff===0){
  options=total===0?[
   'İki takım da kaleyi bulamadı, tabela uyukladı!',
   'Sahada mücadele vardı, goller izinliydi!'
  ]:[
   'Kimse pes etmedi, kimse de son sözü söyleyemedi!',
   'Gol düellosunda kazanan çıkmadı, rövanş kapıda!',
   'İki taraf da bastırdı, düğüm çözülemedi!'
  ];
 }else if(diff===1){
  options=[
   winner+' kıl payı kurtuldu, '+loser+' fırsatları tepti!',
   winner+' son sözü söyledi, '+loser+' bir gole yandı!',
   'İnce hesap tuttu: '+winner+' sevindi, '+loser+' hayıflandı!'
  ];
 }else if(diff<=3){
  options=[
   winner+' işi bitirdi, '+loser+' geri dönüşü yetiştiremedi!',
   winner+' vitesi yükseltti, '+loser+' frene takıldı!',
   winner+' güldü, '+loser+' rövanş hesabına başladı!'
  ];
 }else if(diff<=5){
  options=[
   winner+' farkı açtı, '+loser+' çıkış kapısını aradı!',
   winner+' gaza bastı, '+loser+' tabelayla baş başa kaldı!',
   winner+' fırtına gibi esti, '+loser+' sığınacak yer aradı!'
  ];
 }else{
  options=[
   winner+' gol olup yağdı, '+loser+' sığınacak yer aradı!',
   winner+' şov yaptı, '+loser+' tabelaya bakamadı!',
   winner+' durdurulamadı, '+loser+' geceyi unutmak istiyor!'
  ];
 }
 const seed=[...String(m.id)].reduce((n,c)=>((n*31+c.charCodeAt(0))>>>0),11);
 return options[seed%options.length];
}
/* v262 — Maç sonu köşe yazarları: maçın gerçek skoruna ve MVP sonucuna bağlı parodi yorumlar. */
const szfSportsWriters=["Serdar Ali Çekirdekler","Uğur Karayollukçu","Mehmet Demirgöl","Rıdvan Dilim","Sergen Alçın","Nihat Çaycı","Sinan Yengin","Uğur Menemen","Şansal Küçüka","Ömer Üfürdül","Ali Gece","Emre Özkan","Cem Düzdar","Serhat Sakın","Kaya Anahtarcıoğlu","Abdülkerim Durur","Rasim Ozan Samsunlu","Levent Düzemen","Güntekin Ret","Önder Üzen","Ümit Uzat","Emre Dar","Ilgaz Pınar","Yağız Şampuancıoğlu","Batuhan Akdeniz"];
const szfRefereeWriters=["Erman Torpiloğlu","Ahmet Çakmaz","Fırat Karanlıkus","Bünyamin Tozar","Mustafa Çullu","Bülent Kaldırım"];
let szfWriterCounts=[],szfPreWriterSnapshots=[];
async function szfLoadWriterRotation(){
 if(!db||!user)return;
 const [counts,plans]=await Promise.all([db.from('szf_writer_counts_v421').select('*'),db.from('szf_pre_writer_snapshot_v421').select('match_id,names,frozen_at,source')]);
 if(!counts.error)szfWriterCounts=counts.data||[];
 if(!plans.error)szfPreWriterSnapshots=plans.data||[];
}
function szfRotatingWriters(match,names,edition='pre'){
 const snapshot=szfPreWriterSnapshots.find(x=>String(x.match_id)===String(match.id));
 if(edition==='pre'&&snapshot?.names?.length)return [...snapshot.names];
 if(!szfWriterCounts.length)return null;
 const counts=new Map(szfWriterCounts.map(x=>[x.name,Number(x.pre_count)+Number(x.post_count)]));
 const preNames=new Set(edition==='post'?snapshot?.names||[]:[]);
 const pick=(pool,n)=>[...pool].sort((a,b)=>(counts.get(a)||0)-(counts.get(b)||0)||Number(preNames.has(a))-Number(preNames.has(b))||pool.indexOf(a)-pool.indexOf(b)).slice(0,n);
 return [...pick(names,3),...pick(szfRefereeWriters,1)];
}
const szfExtraWriterVoices={"Sergen Alçın":["Ya kardeşim, kadro değil sahadaki iş önemli.","Bana sonucu getiren hamleyi gösterin, gerisi hikâye."],"Nihat Çaycı":["Bakın arkadaşlar, mücadele çok önemli!","Bu işin hakkını veren oyuncuya ayrı parantez açmak lazım."],"Ali Gece":["Oyunun ritmini kolektif hareket belirleyecek.","Futbolu yalnızca skor üzerinden okumayalım."],"Emre Özkan":["Takımların geçişlerdeki karar kalitesi belirleyici olabilir.","Sonucu değerlendirirken takım yerleşimini de hesaba katmak lazım."],"Cem Düzdar":["Futbol birlikte düşünme meselesidir.","Tabela oyunun tamamını anlatmaz."],"Serhat Sakın":["Arkadaş, sahaya çıkıyorsan sorumluluk alacaksın!","Ben mücadele görmek isterim, isimlerin arkasına saklanmayın!"],"Kaya Anahtarcıoğlu":["Basit tercihleri doğru yapan avantaj sağlar.","Özgüven kadar takım uyumu da önemli."],"Abdülkerim Durur":["Kardeşim, önce mücadele edeceksin!","Sahada alın teri olmadan başarı gelmez."],"Rasim Ozan Samsunlu":["Bu maç çok konuşulacak, ben size söyleyeyim!","Bu sonucun yankısı büyük olur!"],"Levent Düzemen":["Takım disiplini ve oyun ciddiyeti şart.","Sorumluluk alanların hakkını teslim etmek gerekir."],"Güntekin Ret":["Şimdi asıl soru şu: plan sahaya nasıl yansıyacak?","Bu tabloyu bireysel ve kolektif açıdan değerlendirelim."],"Önder Üzen":["Destek açıları ve oyuncular arası mesafeler kritik.","Oyuncuların birbirine sunduğu pas seçenekleri de değerlendirilmeli."],"Ümit Uzat":["Teknik adam gözüyle söylüyorum, herkes görevini yapacak.","Organizasyon olmadan bireysel kalite yetmez."],"Emre Dar":["Bu maçtan çok konuşulacak isimler çıkabilir!","İddian varsa sahada göstereceksin!"],"Ilgaz Pınar":["Rakibin bıraktığı alanları kullanmak önemli olacak.","Topa sahip olmakla oyunu kontrol etmek aynı şey değil."],"Yağız Şampuancıoğlu":["Beklentileri somut kadro verileriyle karşılaştıralım.","Performansın devamlılığı önümüzdeki haftalar için önemli."],"Batuhan Akdeniz":["Abi, futbolcu dediğin fırsat geldiğinde sorumluluk alır!","Sahada cesaret göstereceksin abi, bu iş böyle."],"Fırat Karanlıkus":["Temasın niteliği ve doğal hareket ayrı değerlendirilmeli.","Görüntü olmadan kesin karar vermek doğru olmaz."],"Bünyamin Tozar":["Hakemin görüş açısı ve pozisyona yakınlığı önemli.","Benzer temaslarda aynı kriter uygulanmalı."],"Mustafa Çullu":["Oyun kuralları kişiye göre değişmez.","Pozisyonun bütününü görmeden ihlal hükmü vermem."],"Bülent Kaldırım":["Müdahalenin şiddeti ve topa oynama ihtimali önemli.","Hakemin tutarlılığı oyunun güvenini sağlar."]};
function szfPostMatchColumnists(match,data){
 if(!match||!data||new Date(match.match_date).getTime()<Date.parse('2026-11-23T00:00:00+03:00'))return '';
 const names=szfSportsWriters;
 const seed=[...String(match.id)].reduce((n,c)=>n+c.charCodeAt(0),0);
 const selected=szfRotatingWriters(match,names,'post')||[names[seed%10],names[(seed+3)%10],names[(seed+7)%10],szfRefereeWriters[seed%szfRefereeWriters.length]];
 const r=Number(data.red),w=Number(data.white),draw=r===w;
 const winner=draw?'iki takım':r>w?'Kırmızı takım':'Beyaz takım';
 const loser=draw?'iki takım':r>w?'Beyaz takım':'Kırmızı takım';
 const star=(data.winners||[]).join(' ve ')||'maçın öne çıkan oyuncuları';
 const voices={
  'Ahmet Çakmaz':[`Veriyi açalım: skor ${r}-${w}. ${draw?'Denge bozulmamış.':'Kazanan '+winner+'.'} Sonuç belli; şimdi oyunun neden böyle bittiğini konuşmak lazım.`,`Skor ${r}-${w}. Algıyla değil, kayıtla konuşalım; ${star} MVP oylamasında öne çıktı.`],
  'Uğur Karayollukçu':[`Arkadaşlar, ${r}-${w} bitmiş maç. ${draw?'İki taraf da kazanma fırsatını kaçırmış.':loser+' için bahane değil çözüm zamanı.'} Bunu bir kenara yazın.`,`${star} alkışı hak etmiş. Ama bu maçın bütün hesabını tek kişiye bağlamak doğru değil.`],
  'Rıdvan Dilim':[`Futbolda bazen küçük detaylar sonucu belirler. ${r}-${w} bize sonucu gösteriyor; sahadaki tercihleri ayrıca değerlendirmek gerekir.`,`${star} öne çıkmış ama takım oyunu olmadan sonuç gelmez. Doğru pozisyon almak her şeydir.`],
  'Erman Torpiloğlu':[`Yahu kardeşim, maç ${r}-${w} bitmiş! ${draw?'Kimse galibiyet pozu kesmesin.':loser+' şimdi aynaya bakacak.'} Top yuvarlak ama bahane köşeli!`,`Bak şimdi, ${star} maçın adamı olmuş. Helal olsun! Ötekiler de çay içmeye mi gelmiş, sahada mücadele edeceksin arkadaş!`],
  'Uğur Menemen':[`Arkadaşlar bu skor konuşulur! ${r}-${w}! ${draw?'İki taraf da son sözü söyleyemedi!':winner+' kazandı ve mesajı verdi!'}`,`Ben net söylüyorum: ${star} bugün adını yazdırdı! Böyle maçlarda sorumluluk alan fark yaratır!`],
  'Şansal Küçüka':[`Değerli futbolseverler, ${r}-${w} sonuçlanan karşılaşmanın ardından bütün gözler ${star} üzerinde. Gecenin gündemi belli.`,`Sevgili seyirciler, ${winner} açısından dikkat çekici bir akşam geride kaldı. Maçın yankıları sürecek.`],
  'Serdar Ali Çekirdekler':[`Abi skor ${r}-${w}. ${draw?'Kimse bunu zafer diye pazarlamasın.':loser+' için bu tablo kabul edilebilir değil.'} Net!`,`Abi ${star} öne çıkmış, tamam. Ama sahada mücadele etmeyene de hikâye yazmayalım. Net!`],
  'Mehmet Demirgöl':[`Skor ${r}-${w}; futbol mücadele ve disiplin işidir. ${draw?'İki taraf da ders çıkarmalı.':winner+' emeğinin karşılığını aldı.'}`,`${star} alkışlanır ama futbol bireysel gösteri değildir. Takım için ter dökmek gerekir.`],
  'Ömer Üfürdül':[`Maç ${r}-${w} bitti. ${draw?'Dengeyi değiştirecek hamle gelmedi.':winner+' sonuç almayı bildi.'} Alan paylaşımı ve geçişler önemliydi.`,`${star} için önemli bir gece. Yine de bu sonucun arkasında takımın birlikte hareket etmesi var.`],
  'Sinan Yengin':[`Bana kimse masal anlatmasın! Tabela ${r}-${w} yazıyor. ${draw?'İki taraf da kazanamamış!':loser+' kaybetmiş, mesele bu!'}`,`${star} öne çıkmış, tebrik ederim! Ama geri kalanlar da sorumluluk alacak, başka yolu yok!`]
 };
 const columns=selected.map((writer,i)=>{
  const pool=voices[writer]||[szfRefereeWriters.includes(writer)?`Skor ${r}-${w}. ${szfExtraWriterVoices[writer]?.[1]||""}`:`Skor ${r}-${w}; ${star} öne çıktı. ${szfExtraWriterVoices[writer]?.[1]||""}`],comment=pool[(seed+i)%pool.length];
  return '<p><strong>'+esc(writer)+':</strong> “'+esc(comment)+'”</p>';
 }).join('');
 return '<section class="szf-news-third"><div class="szf-news-kicker">✍️ MAÇ SONU · KÖŞE YAZARLARI</div>'+columns+'</section>';
}
let szfSavedNews=[];
function szfSavedEdition(id,edition){return szfSavedNews.find(n=>String(n.match_id)===String(id)&&n.edition===edition&&n.published_at);}
function szfNewsHeadlineIcon(h){
 const t=String(h).toLocaleUpperCase('tr-TR');
 if(/BEYAZ\s+FIRTINA/.test(t))return '❄️';
 if(/HAVA DURUMU/.test(t))return '🌤️';
 if(/TAHMİN KÖŞESİ/.test(t))return '🔮';
 if(/KADROLAR/.test(t))return '👕';
 if(/DİKKAT ÇEK|KİLİT OYUNCU/.test(t))return '⭐';
 if(/MAÇIN HİK/.test(t))return '📰';
 if(/ŞEREF TRİBÜN|MAÇIN ADAMI|ORTAK MVP/.test(t))return '🏆';
 if(/KÖŞE YAZAR/.test(t))return '✍️';
 if(/TARTIŞMALI/.test(t))return '🔍';
 if(/HAKEM/.test(t))return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="24" height="24" aria-hidden="true" style="display:inline-block;vertical-align:middle"><rect x="1" y="1" width="30" height="30" rx="5" fill="#fffaf1"/><path d="M5 11h12c1.8-2 4.3-2.8 6.6-2.1a7.4 7.4 0 0 1 4.2 10.9c-2 3.4-6.6 4.5-10 2.2L10 17H5z" fill="#171717"/><circle cx="21.5" cy="15.9" r="3.1" fill="#fffaf1"/><path d="M8 12.8h5.5v1.6H8z" fill="#fffaf1"/><path d="M27 10l2-2M28 13l2-.5" stroke="#171717" stroke-width="1.4" stroke-linecap="round"/></svg>';
 if(/KALE|ELDİVEN/.test(t))return '🧤';
 if(/GALİBİYET|KAZAN|RAKAMLAR|REKOR/.test(t))return '📊';
 if(/DÖNÜŞ|HASRET|ZİNCİR/.test(t))return '🔄';
 if(/KULİS|MİKROFON|RÖPORTAJ/.test(t))return '🎙️';
 if(/GOL|TARİFE|FİLE|SAVUNMA/.test(t))return '⚽';
 return '▸';
}
function szfNewsTitle(h,main=false){
 h=String(h).replace(/\s*[·–—-]\s*(?:PAROD[İI]|KURGU)\s*$/iu,'').trim();
 const tag=main?'h2':'h3';
 return '<'+tag+' class="'+(main?'szf-news-group-title':'szf-news-subheadline')+'"><span class="szf-news-head-icon" aria-hidden="true">'+szfNewsHeadlineIcon(h)+'</span><span>'+esc(h)+'</span></'+tag+'>';
}
function szfSavedNewsSection(s,matchId){
 const lines=String(s).split('\n'),heading=lines.shift()||'';let body=lines.join('\n');
 const writerName=[...szfSportsWriters,...szfRefereeWriters].find(name=>heading.trim()===name||heading.trim().startsWith(name+':'));
 if(writerName){
  const tail=heading.trim().slice(writerName.length).replace(/^:\s*/,'');
  const hasSubtitle=!!body.trim()&&!!tail;
  const comment=hasSubtitle?body:([tail,body].filter(Boolean).join('\n'));
  return '<section class="szf-news-third szf-news-saved-writer"><h3 class="szf-news-writer-name">'+esc(writerName)+'</h3><p class="szf-news-writer-comment" style="white-space:pre-wrap">'+(hasSubtitle?'<strong class="szf-news-writer-subtitle">'+esc(tail)+'</strong>\n':'')+esc(comment)+'</p></section>';
 }

 if(/^HAFTANIN RÖPORTAJI(?:\s*[·–—-]\s*.*)?$/u.test(heading.trim().toLocaleUpperCase('tr-TR'))){
  const person=lines[0]?.trim();
  const dialogue=lines.slice(1).filter(x=>x.trim());
  if(person&&dialogue.length>=2&&dialogue.every(x=>/^\s*[—–-]\s*/u.test(x))){
   const turns=dialogue.map((line,i)=>{
    const question=i%2===0;
    return '<div class="szf-news-interview-turn '+(question?'szf-news-interview-question':'szf-news-interview-answer')+'"><div class="szf-news-interview-speaker">'+(question?'🎙️ Muhabir':'👤 '+esc(person))+'</div><p>'+esc(line.replace(/^\s*[—–-]\s*/u,''))+'</p></div>';
   }).join('');
   return '<section class="szf-news-third">'+szfNewsTitle(heading,true)+'<div class="szf-news-interview">'+turns+'</div></section>';
  }
 }

 if(heading.trim().toLocaleUpperCase('tr-TR')==='KADROLAR'){
  const teams=lines.filter(line=>line.trim()).map(line=>line.trim().match(/^(KIRMIZILAR|BEYAZLAR)\s*:\s*(.+)$/u)).filter(Boolean);
  if(teams.length===2&&new Set(teams.map(t=>t[1])).size===2){
   const cards=teams.sort((a,b)=>Number(a[1]==='BEYAZLAR')-Number(b[1]==='BEYAZLAR')).map(t=>{
    const red=t[1]==='KIRMIZILAR',players=t[2].replace(/\.\s*$/u,'').split(',').map(x=>x.trim()).filter(Boolean);
    const normalize=x=>String(x||'').trim().replace(/[.]/g,'').replace(/\s+/g,' ').toLocaleLowerCase('tr-TR');
    const cards=currentCards(),side=red?'red':'white';
    const entries=[...weeklyPlayers.filter(p=>String(p.match_id)===String(matchId)&&p.team_color===side).map(p=>{const card=cards.find(c=>String(c.id)===String(p.player_id)),profile=publicProfiles.find(c=>String(c.id)===String(p.player_id));return {name:card?.display_name||profile?.display_name,number:profile?.jersey_number??card?.jersey_number};}),...extras.guests.filter(g=>String(g.match_id)===String(matchId)&&g.team_color===side).map(g=>{const card=linkedCard(g);return {name:guestDisplayName(g),number:card?.jersey_number??g.jersey_number};})];
    const rows=players.map(name=>{
     const key=String(matchId)==='fb1321e2-d96c-4f99-8941-d87a2e9404cd'&&normalize(name)==='yusuf'?normalize('Ysf A.'):normalize(name),exact=entries.filter(e=>normalize(e.name)===key);
     const partial=entries.filter(e=>normalize(e.name).startsWith(key+' ')||key.startsWith(normalize(e.name)+' '));
     const candidates=exact.length?exact:partial;
     const number=candidates.length===1?Number(candidates[0].number):NaN;
     const valid=Number.isInteger(number)&&number>=1&&number<=99;
     return '<li class="szf-news-roster-player">'+(valid?'<span class="szf-news-roster-num">'+number+'</span>':'<span class="szf-news-roster-num szf-news-roster-no-number" aria-label="Forma numarası kayıtlı değil">—</span>')+'<span>'+esc(name)+'</span></li>';
    }).join('');
    return '<div class="szf-news-roster-team '+(red?'szf-news-roster-red':'szf-news-roster-white')+'"><div class="szf-news-roster-head"><svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true"><path d="M10 4 4 7 1 14 7 17 9 14 9 28 23 28 23 14 25 17 31 14 28 7 22 4 19 7 13 7Z" fill="'+(red?'#fff4ed':'#fff')+'" stroke="'+(red?'#f4b8b8':'#a7a299')+'" stroke-width="1.2"/></svg><strong>'+esc(t[1])+'</strong><small>'+players.length+' oyuncu</small></div><ol class="szf-news-roster-list">'+rows+'</ol></div>';
   }).join('');
   return '<section class="szf-news-third">'+szfNewsTitle(heading,true)+'<div class="szf-news-roster-grid">'+cards+'</div></section>';
  }
 }

 if(heading.trim().toLocaleUpperCase('tr-TR')==='RAKAMLARIN DİLİ'){
  const rows=lines.map(line=>line.trim().match(/^([^:]+):\s*(%?\d+(?:[.,]\d+)?(?:\/\d+)?%?)\s*(?:\(([^)]+)\))?$/u)).filter(Boolean);
  if(rows.length>=2&&rows.length===lines.filter(line=>line.trim()).length){
   const cards=rows.map(row=>{
    const label=row[1].trim(),value=row[2],note=row[3]||(/galibiyet sayısı/i.test(label)&&value==='0/2'?'İlk galibiyetini arıyor':'');
    const pct=value.startsWith('%')||value.endsWith('%')?Number(value.replace('%','').replace(',','.')):null;
    const bar=pct!==null&&Number.isFinite(pct)&&pct>=0&&pct<=100?'<div class="szf-news-stat-meter" role="meter" aria-label="'+esc(label)+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+pct+'"><span style="width:'+pct+'%"></span></div>':'';
    return '<div class="szf-news-stat-card"><div class="szf-news-stat-label">'+esc(label)+'</div><strong class="szf-news-stat-value">'+esc(value)+'</strong>'+(note?'<div class="szf-news-stat-note">'+esc(note)+'</div>':'')+bar+'</div>';
   }).join('');
   return '<section class="szf-news-third">'+szfNewsTitle(heading,true)+'<div class="szf-news-stat-grid">'+cards+'</div></section>';
  }
 }

 if(heading.trim().toLocaleUpperCase('tr-TR')==='TAHMİN KÖŞESİ'){
  const cards=[];let valid=true;
  for(let i=0;i<lines.length;i+=2){
   const match=lines[i]?.match(/^(BANKO|DENGELİ|SÜRPRİZ)\s*—\s*(.+?)\s*\|\s*(\d+[,.]\d{2})$/u);
   if(!match||!lines[i+1]){valid=false;break;}
   const [_,role,label,odds]=match;
   const color=role==='BANKO'?'#38774b':role==='DENGELİ'?'#8c641a':'#a31520';
   cards.push('<div style="border-bottom:1px solid #d8ccba;padding:12px 0;break-inside:avoid"><div style="font:800 12px/1.3 Arial,sans-serif;color:'+color+';margin-bottom:7px">● '+esc(role)+'</div><div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><strong style="font:800 16px/1.3 Arial,sans-serif">'+esc(label)+'</strong><strong style="font:900 26px/1 Arial,sans-serif;color:#24221e;flex:none">'+esc(odds)+'</strong></div><p style="margin:7px 0 0">'+esc(lines[i+1])+'</p></div>');
  }
  if(valid&&cards.length)return '<section class="szf-news-third">'+szfNewsTitle(heading,true)+cards.join('')+'</section>';
 }

 if(heading.trim()==='MAÇ GÜNÜ HAVA DURUMU' && lines.length>=6){
  const cells=lines.slice(2,6).map(line=>{const pos=line.indexOf(':');return pos<0?'':'<div style="min-width:0;padding:7px"><div style="font-size:12px;color:#5c605f">'+esc(line.slice(0,pos))+'</div><strong style="font-size:17px">'+esc(line.slice(pos+1).trim())+'</strong></div>';}).join('');
  const parts=lines[1].split(' • ');
  return '<section class="szf-news-third">'+szfNewsTitle(heading,true)+'<div style="border:1px solid #c9c2b2;border-radius:9px;background:#f3f0e8;color:#24221e;padding:12px"><div style="font-size:12px;color:#5c605f">'+esc(lines[0])+'</div><div style="display:flex;align-items:center;gap:12px;padding:10px 0"><span aria-hidden="true" style="font-size:38px">☁️🌙</span><div><strong style="font-size:28px">'+esc(parts[0])+'</strong><div>'+esc(parts.slice(1).join(' • '))+'</div></div></div><div style="border-top:1px solid #c9c2b2;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;padding-top:7px">'+cells+'</div><div style="font-size:11px;color:#5c605f">'+esc(lines.slice(6).join(' '))+'</div></div></section>';
 }

 if(/^(MAÇIN ADAMI|ORTAK MVP)(?:\s|$|[:·–-])/u.test(heading.trim().toLocaleUpperCase('tr-TR')))body=body.replace(/^[^\n—]+\s*—\s*Maçın Adamı (?:seçildi|ödülünü paylaştı)\.\s*/u,'');
 if(heading.trim()==='ŞEREF TRİBÜNÜ'){
  const odds=body.match(/(\d+(?:[,.]\d+)?)\s+oranlı kuponlarıyla/u)?.[1];
  const sentence=body.match(/(?:^|[.!?]\s+)([^.!?]*\d+(?:,\d+)?\s+puan kazandı\.)/u)?.[1];
  const rows=(sentence||'').split(/,\s+(?=[\p{L}])/u).map(t=>t.match(/^([\p{L}][\p{L} .'-]*?)\s+(?:ise\s+)?(\d+(?:[,.]\d+)?)(?:\s+puan kazandı\.)?$/u)?.slice(1)).filter(Boolean);
  if(odds&&rows.length>=2){
   const cards=rows.map(([name,points])=>'<div style="min-width:0;flex:1 1 115px;background:#e5dfd0;color:#24221e;border:1px solid #c9c2b2;border-radius:5px;padding:12px;text-align:center;box-sizing:border-box"><div style="font-size:24px;line-height:1.2;color:#99751e">🏆</div><div style="font-weight:800;font-size:13px;overflow-wrap:anywhere;margin-top:5px">'+esc(name)+'</div><div style="font-size:30px;line-height:1.2;font-weight:900;margin:6px 0 2px">'+esc(odds)+'</div><div style="font-size:11px">Kupon oranı</div><div style="margin-top:7px;color:#38774b;font-weight:800">'+esc(points)+' puan</div></div>').join('');
   return '<section class="szf-news-third">'+szfNewsTitle(heading,true)+'<div style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0">'+cards+'</div><p style="white-space:pre-wrap">'+esc(body.replace(sentence,'').replace(/\\s{2,}/g,' ').trim())+'</p></section>';
  }
 }
 if(heading.trim()==='GALİBİYETİN ABONELERİ'){
  const nums={'bir':1,'iki':2,'üç':3,'dört':4,'beş':5,'altı':6,'yedi':7,'sekiz':8,'dokuz':9,'on':10};
  const parseNum=x=>/^\d+$/.test(x)?Number(x):nums[x.toLocaleLowerCase('tr-TR')];
  const rows=[...body.matchAll(/(?:^|[.!?]\s+)([\p{L}][\p{L} .'-]*?),?\s+(?:ise\s+)?(\d+|bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on)\s+maçta\s+(\d+|bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on)\s+galibiyetle\s+%(\d+(?:[,.]\d+)?)/gu)].map(m=>({name:m[1].trim(),played:parseNum(m[2]),wins:parseNum(m[3]),pct:Number(m[4].replace(',','.'))})).filter(x=>x.name&&x.played>0&&x.wins<=x.played&&x.pct>=0&&x.pct<=100&&Math.abs(x.pct-100*x.wins/x.played)<0.11);
  if(rows.length>=2){
   const cards=rows.map(x=>'<div style="min-width:0;flex:1 1 110px;background:#e5dfd0;color:#24221e;border:1px solid #c9c2b2;border-radius:5px;padding:12px;box-sizing:border-box"><div style="font-weight:800;font-size:13px;overflow-wrap:anywhere">'+esc(x.name.toLocaleUpperCase('tr-TR'))+'</div><div style="font-size:30px;line-height:1.2;font-weight:900;margin:5px 0">%'+esc(x.pct.toLocaleString('tr-TR'))+'</div><div style="font-size:11px;margin-bottom:8px">'+x.played+' maç · '+x.wins+' galibiyet</div><div role="meter" aria-label="Galibiyet oranı" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+x.pct+'" style="height:7px;border-radius:10px;background:#c9c2b2;overflow:hidden"><div style="height:100%;width:'+x.pct+'%;background:#38774b;border-radius:10px"></div></div></div>').join('');
   return '<section class="szf-news-third">'+szfNewsTitle(heading,szfNewsMainHeading(heading))+'<div style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0">'+cards+'</div><p style="white-space:pre-wrap">'+esc(body)+'</p></section>';
  }
 }
 if(heading.trim()&&szfNewsMainHeading(heading))return '<section class="szf-news-third">'+szfNewsTitle(heading,true)+(body.trim()?'<p style="white-space:pre-wrap">'+esc(body)+'</p>':'')+'</section>';
 if(body.trim()&&heading.length<=100&&heading===heading.toLocaleUpperCase('tr-TR'))return '<section class="szf-news-third">'+szfNewsTitle(heading,szfNewsMainHeading(heading))+'<p style="white-space:pre-wrap">'+esc(body)+'</p></section>';
 return '<section class="szf-news-third"><p style="white-space:pre-wrap">'+esc(s)+'</p></section>';
}
function szfNewsMainHeading(h){return /^(MAÇIN HİK[ÂA]YESİ|MAÇIN ADAMI|ORTAK MVP|KÖŞE YAZARLARI|HAKEM GÖZÜYLE|TARTIŞMALI POZİSYONLAR|ŞEREF TRİBÜNÜ|KİLİT OYUNCULAR|MAÇIN KİLİT OYUNCULARI|KADROLAR|MAÇ GÜNÜ HAVA DURUMU|TAHMİN KÖŞESİ|HAFTANIN RÖPORTAJI|KAZANMA OLASILIĞI|RAKAMLARIN DİLİ|KULİS|MAÇ SONU RÖPORTAJLARI|SON DAKİKA|DİKKAT ÇEK[İE]Cİ PERFORMANSLAR)(?:\s*[·:–-]|$)/u.test(String(h).trim().toLocaleUpperCase('tr-TR'));}
function szfSavedNewsBody(body,matchId){
 const chunks=String(body).split(/\n\s*\n/).filter(x=>x.trim());
 let output='',performance=false;
 for(const chunk of chunks){
  const heading=chunk.split('\n')[0].trim();
  if(/^(DİKKAT ÇEK[İE]Cİ PERFORMANSLAR|(?:MAÇIN )?KİLİT OYUNCULAR(?:I)?)$/u.test(heading.toLocaleUpperCase('tr-TR'))){
   if(performance)output+='</section>';
   output+='<section class="szf-news-performance-group">'+szfNewsTitle(heading,true);
   const remainder=chunk.split('\n').slice(1).join('\n').trim();
   if(remainder)output+='<p>'+esc(remainder)+'</p>';
   performance=true;continue;
  }
  if(performance&&szfNewsMainHeading(heading)){output+='</section>';performance=false;}
  output+=szfSavedNewsSection(chunk,matchId);
 }
 if(performance)output+='</section>';
 return output;
}
function szfNewsMvpPraise(m,d){
 const names=d.winners,matchId=String(m.id),cards=new Map(currentCards().map(c=>[String(c.id),c.display_name]));
 const guests=extras.guests.filter(g=>String(g.match_id)===matchId);
 const assists=new Map();
 for(const e of extras.events.filter(e=>String(e.match_id)===matchId&&e.kind==='assist')){
  const g=e.guest_id?guests.find(x=>String(x.id)===String(e.guest_id)):null;
  const raw=g?(cards.get(String(linkedPlayerId(g)))||g.display_name):(cards.get(String(e.player_id))||publicProfiles.find(p=>String(p.id)===String(e.player_id))?.display_name);
  if(raw){const name=formatPersonName(raw);assists.set(name,(assists.get(name)||0)+1);}
 }
 const descriptions=names.map(name=>{
  const goals=d.topScorers.find(x=>x[0]===name)?.[1]||0,ast=assists.get(name)||0;
  if(goals&&ast)return name+', '+goals+' gol ve '+ast+' asistle gecenin en çok konuşulan isimlerinden biri oldu.';
  if(goals>=3)return name+', '+goals+' golle fileleri havalandırarak gecenin yıldızları arasına adını yazdırdı.';
  if(goals)return name+', '+goals+' golle skora katkı verirken sahadaki performansıyla da alkış topladı.';
  if(ast)return name+', '+ast+' asistle takım arkadaşlarını golle buluşturdu ve gecenin alkışlarını topladı.';
  return name+', sahadaki performansıyla arkadaşlarının takdirini kazandı.';
 });
 return descriptions.join(' ')+' '+(names.length>1?'Gecenin yıldızlarına tebrikler!':'SZF Spor’dan gecenin yıldızına alkışlar!');
}
function szfSavedPaper(n){const pending='MVP oylaması henüz tamamlanmadı. Kazanan açıklandığında bu bölüm güncellenecek.';let newsBody=String(n.body||'');const mv=mvpStates[String(n.match_id)];if(n.edition==='post'&&newsBody.includes(pending)&&mv?.finished){const m=leagueMatches.find(x=>String(x.id)===String(n.match_id));const d=szfNewspaperData(m);if(d?.winners?.length)newsBody=newsBody.replace(pending,szfNewsMvpPraise(m,d));else if(Number(mv.vote_count||0)===0)newsBody=newsBody.replace(pending,'Oylamada oy kullanılmadığı için Maçın Adamı seçilmedi.');}return '<article class="szf-news-paper"><header class="szf-news-topline"><span>SZF AIRPORT HALI SAHA</span><span>'+esc((()=>{const m=leagueMatches.find(x=>String(x.id)===String(n.match_id));return m?matchDateText(m.match_date):'';})())+'</span></header><div class="szf-news-masthead">SZF <span>SPOR</span></div><div class="szf-news-strip">'+(n.edition==='pre'?'MAÇ ÖNÜ ÖZEL':'MAÇ SONU ÖZEL SAYISI')+'</div><h1>'+(/BEYAZ\s+FIRTINA/.test(String(n.headline).toLocaleUpperCase('tr-TR'))&&!String(n.headline).includes('❄')?'❄️ ':'')+esc(n.headline)+'</h1><p class="szf-news-deck">'+esc(n.summary)+'</p>'+szfSavedNewsBody(newsBody,n.match_id)+'<footer>'+( /KÖŞE YAZARLARI|HAFTANIN RÖPORTAJI|HAKEM GÖZÜYLE/u.test(newsBody.toLocaleUpperCase('tr-TR'))?'<small style="display:block;font-size:10px;font-weight:400;letter-spacing:0;line-height:1.4;margin-bottom:6px">Köşe yazıları ve röportajlar mizah amaçlı temsili içeriklerdir.</small>':'')+'SZF SPOR</footer></article>';}
async function szfLoadSavedNews(){if(!db)return;try{const {data,error}=await db.from('szf_news_editions').select('*').not('published_at','is',null);if(!error)szfSavedNews=data||[];}catch(e){console.warn('Gazete kayıtları',e);}}
setInterval(async()=>{if(!db||!user)return;const old=JSON.stringify(szfSavedNews);const rotationBefore=JSON.stringify([szfWriterCounts,szfPreWriterSnapshots]);await Promise.all([szfLoadSavedNews(),szfLoadWriterRotation()]);if(view==='home'&&(old!==JSON.stringify(szfSavedNews)||rotationBefore!==JSON.stringify([szfWriterCounts,szfPreWriterSnapshots])))render();},60000);

function szfNewspaperMarkup(id){
 const saved=szfSavedEdition(id,'post');if(saved)return szfSavedPaper(saved);
 if(String(id)==='f3143a21-49b5-4f69-b06f-5577b31aff8f')return "<article class=\"szf-news-paper szf-news-editorial\"><header class=\"szf-news-topline\"><span>SZF AIRPORT HALI SAHA</span><span>30 Kasım 2026</span></header><div class=\"szf-news-masthead\">SZF <span>SPOR</span></div><div class=\"szf-news-slogan\">SAHANIN NABZI · TAKIMLARIN GÜNDEMİ</div><div class=\"szf-news-strip\">MAÇ SONU ÖZEL SAYISI</div><h1>KIRMIZI FIRTINA!</h1><p class=\"szf-news-deck\">Bahçeşehir’de Kırmızılar acımadı, Beyazlar dağıldı!</p><div class=\"szf-news-score\"><span>KIRMIZI</span><strong>13 <i>–</i> 7</strong><span>BEYAZ</span></div><div class=\"szf-news-columns\"><section><div class=\"szf-news-kicker\">🏆 MAÇIN ADAMI</div><h2>Batuhan Tayfur</h2><p>9 oy · 5 gol · 3 asist</p><p>Sekiz gole doğrudan katkı sağlayan Batuhan, gecenin yıldızı oldu.</p></section><section><div class=\"szf-news-kicker\">⭐ DİKKAT ÇEKEN PERFORMANS</div><h2>Üzeyir Bayık</h2><p>5 gol · 2 asist</p><p>Yedi gole doğrudan katkı sağlayan Üzeyir, rakip savunmaya unutulmaz bir gece yaşattı.</p></section></div><section class=\"szf-news-third\"><h2>BEYAZLAR HEZİMETİ YAŞADI!</h2><p>Bahçeşehir’de futbolun değil, gol yağmurunun gecesi yaşandı! Kırmızılar rakip fileleri tam 13 kez havalandırarak adeta gövde gösterisi yaptı. Batuhan ve Üzeyir’in on golle damga vurduğu karşılaşmada Beyazların yedi golü bile hezimeti önlemeye yetmedi. Kırmızılar sahadan zaferle, Beyazlar ağır bir yenilgiyle ayrıldı!</p></section><section class=\"szf-news-interviews\"><div class=\"szf-news-section-band\">🎙️ MAÇ SONU RÖPORTAJLARI</div><div class=\"szf-news-interview-grid\"><section class=\"szf-news-third\"><h2>ENGİN Ç.: “HAFTAYA DA DEMLESİN!”</h2><p>“Serdar Ali maçtan önce bana sinameki demiş. İki gol, bir asist yaptım. Kendisine selam söylüyorum, çayını içerken bir daha düşünsün. Sinameki bu kadar etkiliyse haftaya da demlesin!”</p></section><section class=\"szf-news-third\"><h2>YUNUS: “BUNUN ADI REZİLLİK!”</h2><p>“Bunun adı mağlubiyet değil, rezillik. Yedi gol atıp altı farkla yenilmeyi nasıl başardık, ben de anlamadım. Futbol oynamaya geldik, bir saat boyunca santra yaptık. Bu gecenin telafisi şart.”</p></section><section class=\"szf-news-third\"><h2>ÜZEYİR BAYIK: “BU LİGİN AYARI KAÇMIŞ!”</h2><p>“Beş gol attığım maçta bile maçın adamı olamadım. Bu ligin ayarı kaçmış.”</p></section></div></section><section><div class=\"szf-news-section-band\">✍️ MAÇ SONU · KÖŞE YAZARLARI</div><section class=\"szf-news-third\"><h2>Uğur Karakollukçu</h2><p>Herkes beşer gol atan Batuhan ve Üzeyir'i konuşuyor ama futbol sadece gol atmaktan ibaret değil. Kırmızıların gizli kahramanlarına da hakkını teslim etmek lazım. Golü atan manşete çıkıyor, o golün hazırlanmasında emeği olanlar unutuluyor. Benim için bu galibiyetin asıl değeri takım oyununda.</p></section><section class=\"szf-news-third\"><h2>Nihat Çaycı</h2><p>Deniz kardeşim, bu maçtan sonra eldivenleri garantiye gönder. Ya eldivenlerde bir problem var ya da fabrika çıkışında kurtarış özelliğini yüklemeyi unutmuşlar!</p></section><section class=\"szf-news-third\"><h2>Batuhan Karabeniz</h2><p>Üç maç üst üste kaybettiğinde herkes Emre’ye sallıyordu. Şimdi iki maçtır kazanıyor, üç de asist yapmış, kimsenin sesi çıkmıyor. Nerede o konuşanlar? Ben size söyleyeyim, bu adam bir kere kazanmaya alıştı mı kolay kolay maç kaybetmez.</p></section></section><section><div class=\"szf-news-section-band\">🟨 HAKEM GÖZÜYLE</div><section class=\"szf-news-third\"><h2>Bünyamin Tozar</h2><p>Hakemlik pozisyon olmadı. Zaten yirmi golün atıldığı bir maçta hakemi en çok zorlayan şey santrayı gösteren koludur.</p></section></section><section class=\"szf-news-third\"><div class=\"szf-news-section-band\" style=\"background:#a72323;color:white;white-space:normal;\">🚨 SON DAKİKA · BEYAZLARDA TRANSFER ALARMI!</div><p>Kalesinde 13 gol gören Beyazların, savunmada yaşanan ciddi sıkıntıların ardından önümüzdeki dönemde transfer hamleleri yapması bekleniyor. Savunma hattını güçlendirmek isteyen Beyazların transfer gündeminde Hamza Bilal Kaya, Serkanycl ve Vedat Senses isimleri öne çıkıyor. Üç oyuncudan hangisinin Beyazların formasını giyeceği şimdiden merak konusu.</p></section><footer>SZF SPOR</footer></article>";

 const m=leagueMatches.find(x=>String(x.id)===String(id)),d=szfNewspaperData(m);
 // 15 Kasım 2026 tarihli yayımlanmış Emre manşeti arşivde kalıcıdır.
 const emreEdition=!!m&&String(m.id)==='126eb952-5660-4378-9c30-8ec8b2f3c46a';
 if(!d)return '<p>Gazete, Maçın Adamı oylaması sonuçlandığında yayımlanır.</p>';
 const date=matchDateText(m.match_date);
 const names=d.winners.join(' & ');
 const press=szfNewspaperPressVoice(m);
 const third=szfThirdNewspaperStory(m,d);
 const mvpLabel=d.winners.length>1?'ORTAK MVP':'MAÇIN ADAMI';
 const mvpPraise=(()=>{
  const choices=[];
  const winner=d.winners[0];
  const scored=d.topScorers.find(([name])=>name===winner);
  if(d.winners.length>1)return 'Saha performansları oylamayı böldü; yıldızlık koltuğuna tek isim sığmadı!';
  if(scored?.[1]>=3)choices.push('Gol yollarında fırtına gibi esti, ödülü de kimseye bırakmadı!');
  else if(scored?.[1]>=2)choices.push('Golleriyle öne çıktı, gecenin alkışlarını da topladı!');
  else if(scored?.[1]===1)choices.push('Golünü yazdırdı, gecenin yıldızı unvanını da kaptı!');
  choices.push(
   'Sahadaki izini arkadaşları unutmadı; gecenin yıldızı ilan edildi!',
   'Spor servisinin yorumu net: Bu haftanın alkışları ona gidiyor!',
   'Rakipler hesap yapadursun, haftanın yıldızı çoktan belli oldu!',
   'Kameralar onu arıyor, manşetler peşinden geliyor!',
   'Bu haftanın sahne ışıkları onun üzerinde. Tebrikler!',
   'Maç bitti, yıldız tartışması da kapandı: Alkışlar ona!'
  );
  const seed=[...String(m.id)].reduce((n,c)=>n+c.charCodeAt(0),0);
  return choices[seed%choices.length];
 })();
 if(String(m.id)==='e841f7b0-100e-484e-ae76-44c4ee7c2e78'){
 const story=(h,b)=>'<section class="szf-news-third"><h2>'+esc(h)+'</h2><p>'+esc(b)+'</p></section>';
 return '<article class="szf-news-paper szf-news-editorial"><header class="szf-news-topline"><span>SZF AIRPORT HALI SAHA</span><span>23 Kasım 2026</span></header><div class="szf-news-masthead">SZF <span>SPOR</span></div><div class="szf-news-slogan">SAHANIN NABZI · TAKIMLARIN GÜNDEMİ</div><div class="szf-news-strip">MAÇ SONU ÖZEL SAYISI</div><h1>BAHÇEŞEHİR\'DE GOL YAĞMURU!</h1><p class="szf-news-deck">Tam 15 golün atıldığı gecede kırmızı takım galibiyete uzandı.</p><div class="szf-news-score"><span>KIRMIZI</span><strong>9 <i>–</i> 6</strong><span>BEYAZ</span></div><div class="szf-news-columns"><section><div class="szf-news-kicker">🏆 '+mvpLabel+'</div><h2>'+esc(names)+'</h2><p>'+esc(mvpPraise)+'</p></section><section><div class="szf-news-kicker">⭐ DİKKAT ÇEKEN PERFORMANS</div><h2>Efe Tatar</h2><p>Efe Tatar üç golle rakip savunmaya zor anlar yaşattı.</p></section></div>'+story("SON DAKİKADA EL KRİZİ!","Maçın son dakikasında skor 9-5 iken Necati’nin topa elle müdahale ettiği iddiası ortalığı karıştırdı. Oyuna devam eden beyaz takım, tartışmalı pozisyonun ardından skoru 9-6’ya getirdi.")+'<p class="szf-news-var-note">Pozisyonun ardından gözler VAR’a çevrildi ancak Bahçeşehir’de VAR’ın henüz kurulmaması nedeniyle tartışma sonuçsuz kaldı.</p><section class="szf-news-interviews"><div class="szf-news-section-band">🎙️ MAÇ SONU RÖPORTAJLARI</div><div class="szf-news-interview-grid">'+story('MEHMET ÇALMAN: “MAÇ BİTTİ SANDIM!”','“Ben maç bitti diye Necati topu eline aldı, gidiyor sandım.”')+story('İSMAİL GÖÇMEL: “BÖYLE MAÇ YÖNETİLMEZ!”','“Benim pozisyonumda el yoktu, el verildi. Hem benim hem Necati’nin eli kapalıydı. Gözümün önünde oldu, böyle el olmaz. İlk dakikalarda penaltım da verilmedi. Böyle maç yönetilmez!”')+story("ÜZEYİR’DEN ŞAŞIRTAN AÇIKLAMA!","“Top falso almıyordu.” Maçın ardından mikrofonlarımıza konuşan Üzeyir Bayık, bu açıklamasıyla dikkat çekti. Gecenin tartışmalarına bir de topun fizik kuralları eklendi.")+'</div></section>'+szfPostMatchColumnists(m,d)+'<div class="szf-news-bottom"><strong>SON DAKİKA</strong><span>Bir sonraki maçın gündemi şimdiden merak ediliyor.</span></div><footer>SZF SPOR</footer></article>';
 }
 return '<article class="szf-news-paper"><header class="szf-news-topline"><span>SZF AIRPORT HALI SAHA</span><span>'+esc(date)+'</span></header><div class="szf-news-masthead">SZF <span>SPOR</span></div><div class="szf-news-slogan">SAHANIN NABZI · TAKIMLARIN GÜNDEMİ</div><div class="szf-news-strip">MAÇ SONU ÖZEL SAYISI</div><h1>'+esc(emreEdition?'EMRE 3 MAÇTIR GALİBİYETE HASRET!':d.headline)+'</h1><p class="szf-news-deck">'+esc(emreEdition?'Üç maç, sıfır galibiyet! Emre’nin galibiyet hanesinde yaprak kımıldamıyor. SZF Spor soruyor: İlk zafer ne zaman gelecek?':d.summary)+'</p><div class="szf-news-score"><span>KIRMIZI</span><strong>'+d.red+' <i>–</i> '+d.white+'</strong><span>BEYAZ</span></div><div class="szf-news-caption">'+esc(szfNewsScoreComment(m,d))+'</div><div class="szf-news-columns"><section><div class="szf-news-kicker">🏆 '+mvpLabel+'</div><h2>'+esc(names)+'</h2><p>'+esc(mvpPraise)+'</p></section><section><div class="szf-news-kicker">🎙️ MİKROFON SAHADA</div><h2>'+esc(press.name)+' konuştu!</h2><p>“'+esc(press.quote)+'”</p></section></div><section class="szf-news-third"><div class="szf-news-kicker">📰 SAHANIN GÜNDEMİ · ÜÇÜNCÜ HABER</div><h2>'+esc(third.headline)+'</h2><p>'+esc(third.body)+'</p></section>'+szfPostMatchColumnists(m,d)+'<div class="szf-news-bottom"><strong>SON DAKİKA</strong><span>Bir sonraki maçın gündemi şimdiden merak ediliyor.</span></div><footer>SZF SPOR · SAYI: '+esc(String(m.id).slice(0,6).toUpperCase())+' · KAYNAK: RESMÎ MAÇ KAYITLARI</footer></article>';
}
/* Özel manşet yalnızca üst haberi değiştirir; skor, MVP ve mikrofon bölümü korunur. */
function szfEmreSpecialMatch(){
 const now=Date.now();
 return [...leagueMatches].filter(m=>{
  const start=new Date(m.match_date).getTime(),v=mvpStates[String(m.id)];
  return v?.finished&&now>=new Date(v.deadline||start+90000000).getTime()&&now<start+262860000&&szfNewspaperData(m);
 }).sort((a,b)=>new Date(b.match_date)-new Date(a.match_date))[0]||null;
}
function szfEmreSpecialActive(){
 const now=Date.now();
 return now>=Date.parse('2026-11-16T00:00:00+03:00')&&now<Date.parse('2026-11-18T00:00:00+03:00')&&!!szfEmreSpecialMatch();
}
function szfEmreSpecialMarkup(){
 const m=szfEmreSpecialMatch();
 if(!m)return '<p>Gazete, Maçın Adamı oylaması sonuçlandığında yayımlanır.</p>';
 return szfNewspaperMarkup(m.id);
}
function szfHomePaperPreview(markup,id,edition='post'){
 const template=document.createElement('template');
 template.innerHTML=markup;
 const source=template.content.querySelector('.szf-news-paper');
 if(!source)return '';
 const card=document.createElement('article');
 card.className='szf-news-paper szf-news-home-preview';
 for(const selector of ['.szf-news-topline','.szf-news-masthead','.szf-news-strip','h1','.szf-news-deck']){
  const el=source.querySelector(selector);
  if(el)card.appendChild(el.cloneNode(true));
 }
 if(edition==='post'){
  const heading=[...source.querySelectorAll('h2,h3,.szf-news-section-band')].find(el=>/MAÇIN HİK[ÂA]YES[İI]/.test(el.textContent.toLocaleUpperCase('tr-TR')));
  const story=heading?.parentElement;
  const paragraphs=story?[...story.querySelectorAll('p')].map(p=>p.textContent.trim()).filter(Boolean):[];
  const fallback=source.querySelector('.szf-news-caption')?.textContent.trim();
  const body=paragraphs.join(' ')||fallback;
  if(body){
   const section=document.createElement('section');section.className='szf-news-home-story';
   section.innerHTML='<h2 class="szf-news-group-title">📰 MAÇIN HİKÂYESİ</h2><p></p>';
   section.querySelector('p').textContent=body;
   card.appendChild(section);
  }
 }
 const actions=document.createElement('div');actions.className='szf-news-home-open';
 const button=document.createElement('button');button.type='button';button.className='btn lime';button.dataset.szfNewspaper=String(id);button.dataset.newsEdition=edition;button.textContent='📰 Gazeteyi Oku';
 actions.appendChild(button);card.appendChild(actions);
 return card.outerHTML;
}
function szfEmreSpecialHome(){
 const m=szfEmreSpecialMatch();
 return m?szfHomePaperPreview(szfEmreSpecialMarkup(),'emre-17-kasim-2026'):'';
}
function szfLatestNewspaperHome(){
 const now=Date.now();
 const saved=szfSavedNews.filter(n=>n.edition==='post'&&now>=Date.parse(n.published_at)&&now-Date.parse(n.published_at)<172800000).sort((a,b)=>Date.parse(b.published_at)-Date.parse(a.published_at))[0];
 if(saved)return szfHomePaperPreview(szfSavedPaper(saved),saved.match_id);
 if(szfEmreSpecialActive())return szfEmreSpecialHome();
 const match=[...leagueMatches].filter(m=>{const start=new Date(m.match_date).getTime(),v=mvpStates[String(m.id)];return !szfSavedEdition(m.id,'post')&&v?.finished&&now>=new Date(v.deadline||start+90000000).getTime()&&now<start+262860000&&szfNewspaperData(m);}).sort((a,b)=>new Date(b.match_date)-new Date(a.match_date))[0];
 return match?szfHomePaperPreview(szfNewspaperMarkup(match.id),match.id):'';
}

/* Capture with a bounded wait and a second independent renderer.
   Never leave mobile export controls disabled while external libraries load. */
let szfAlternateCapturePromise;
function szfLoadAlternateCapture(){
 if(window.htmlToImage?.toBlob)return Promise.resolve(window.htmlToImage);
 if(szfAlternateCapturePromise)return szfAlternateCapturePromise;
 szfAlternateCapturePromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js';
  script.async=true;
  script.onload=()=>window.htmlToImage?.toBlob?resolve(window.htmlToImage):reject(new Error('Alternatif görsel motoru açılamadı'));
  script.onerror=()=>reject(new Error('Alternatif görsel motoru yüklenemedi'));
  document.head.appendChild(script);
 }).catch(err=>{szfAlternateCapturePromise=null;throw err;});
 return szfAlternateCapturePromise;
}
async function szfCaptureSharePNG(element,filename,background){
 const timeout=(promise,ms,message)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error(message)),ms))]);
 const mobile=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
 const newspaper=element.classList.contains('szf-news-paper');
 const ratio=newspaper?Math.min(5, Math.sqrt(15000000/Math.max(1,element.offsetWidth*element.offsetHeight)), 12000/Math.max(1,element.offsetHeight)):Math.min(4,Math.max(2,Math.sqrt(22000000/Math.max(1,element.scrollWidth*element.scrollHeight))));
 if(newspaper&&Math.floor(element.offsetWidth*ratio)<2160)throw new Error('Gazete bu boyutta çok uzun; HD görsel oluşturulamadı.');
 let blob=null,firstError=null;
 try{
  const capture=await timeout(szfLoadPosterCapture(),7000,'İlk görsel motoru yüklenemedi');
  const canvas=await timeout(Promise.resolve().then(()=>capture(element,{
   scale:ratio,backgroundColor:background,useCORS:true,logging:false,
   scrollX:0,scrollY:0,imageTimeout:3000,
   ...(newspaper?{width:element.offsetWidth,height:element.offsetHeight}: {})
  })),25000,'İlk görsel motoru yanıt vermedi');
  blob=await timeout(new Promise(resolve=>canvas.toBlob(resolve,'image/png')),12000,'PNG dönüştürme tamamlanmadı');
 }catch(err){firstError=err;console.warn('SZF birinci görsel motoru:',err);}
 if(!blob){
  try{
   const alt=await timeout(szfLoadAlternateCapture(),7000,'İkinci görsel motoru yüklenemedi');
   blob=await timeout(alt.toBlob(element,{
    cacheBust:false,backgroundColor:background,width:element.scrollWidth,height:element.scrollHeight,canvasWidth:Math.round(element.scrollWidth*ratio),canvasHeight:Math.round(element.scrollHeight*ratio),pixelRatio:1
   }),25000,'İkinci görsel motoru yanıt vermedi');
  }catch(err){
   console.error('SZF ikinci görsel motoru:',err);
   throw new Error('Görsel oluşturulamadı. '+(firstError?.message||err?.message||'Bağlantıyı kontrol edip tekrar dene'));
  }
 }
 if(!blob)throw new Error('Görsel dosyası boş döndü');
 const header=new DataView(await blob.slice(0,24).arrayBuffer());
 const width=header.getUint32(16),height=header.getUint32(20);
 if(newspaper&&width<2160)throw new Error('PNG çözünürlüğü yetersiz: '+width+' × '+height+' px');
 return {file:new File([blob],filename,{type:'image/png'}),url:URL.createObjectURL(blob),width,height};
}
function szfSharePNGNow(file,notice){
 if(!file)return;
 if(typeof navigator.share==='function'&&(!navigator.canShare||navigator.canShare({files:[file]}))){
  try{
   Promise.resolve(navigator.share({files:[file],title:'SZF Airport Halı Saha'})).catch(err=>{
    if(err?.name!=='AbortError')notice.textContent='Paylaşım açılmadı. Görseli Aç ile fotoğrafa basılı tutup kaydedebilirsin.';
   });
  }catch(err){notice.textContent='Paylaşım açılamadı. Görseli Aç seçeneğini kullan.';}
 }else{
  notice.textContent='Tarayıcıda paylaşma desteklenmiyor. Görseli Aç seçeneğini kullan.';
 }
}
function szfSaveOrSharePNG(result,alt,notice){
 if(!result?.file)return;
 // Native iOS sharing MUST originate from the button's actual tap.
 if(typeof navigator.share==='function'&&(!navigator.canShare||navigator.canShare({files:[result.file]}))){
  try{
   const pending=navigator.share({files:[result.file],title:alt||'SZF Airport Halı Saha'});
   Promise.resolve(pending).catch(err=>{
    if(err?.name==='AbortError')return;
    if(notice)notice.textContent='Paylaşım açılamadı. Dosya olarak indir seçeneğini kullan.';
    szfDownloadPNG(result);
   });
   return;
  }catch(err){console.warn('PNG paylaşımı:',err);}
 }
 szfDownloadPNG(result);
 if(notice)notice.textContent='PNG dosyası indirildi. Fotoğraflara eklemek için Dosyalar uygulamasından açabilirsin.';
}
function szfDownloadPNG(result){
 if(!result?.url)return;
 const link=document.createElement('a');
 link.href=result.url;link.download=result.file?.name||'SZF-Gorsel.png';
 document.body.appendChild(link);link.click();link.remove();
}


// Newspaper export: a fixed, single-column paper layout independent of the phone screen.
// Capture only the paper, never the surrounding app or buttons.
async function szfCaptureNewspaperPNG(source,filename){
 const host=document.createElement('div');
 Object.assign(host.style,{position:'fixed',left:'-20000px',top:'0',width:'760px',height:'auto',overflow:'visible',pointerEvents:'none'});
 const paper=source.cloneNode(true);
 // Cross-origin images without CORS remain visible on the website; use a safe
 // initials fallback for export if their host prevents canvas access.
 await Promise.all([...paper.querySelectorAll('.szf-news-writer-visual img')].map(async img=>{
  if(img.dataset.localPortrait){
   // Embed the same-origin file so both capture engines can render it offline.
   try{
    const response=await fetch(img.src,{signal:AbortSignal.timeout?AbortSignal.timeout(6000):undefined});
    if(!response.ok)throw new Error('Portrait unavailable');
    const blob=await response.blob();
    const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
    img.removeAttribute('crossorigin');img.src=data;
   }catch(err){console.warn('SZF portrait embedding:',err);}
   img.parentElement.classList.add('has-photo');
   return;
  }
  if(img.dataset.directRetry||!img.complete||!img.naturalWidth){
   img.parentElement.classList.remove('has-photo');
   img.remove();
  }
 }));
 Object.assign(paper.style,{width:'760px',maxWidth:'none',minWidth:'0',height:'auto',maxHeight:'none',margin:'0',padding:'24px',boxSizing:'border-box',boxShadow:'none',overflow:'visible',background:'#faf7ef',webkitTextSizeAdjust:'100%',textSizeAdjust:'100%'});
 const styleAll=(selector,style)=>paper.querySelectorAll(selector).forEach(el=>Object.assign(el.style,style));
 styleAll('.szf-news-masthead',{fontSize:'54px'});
 styleAll('.szf-news-topline',{fontSize:'12px'});
 styleAll('h1',{fontSize:'32px',lineHeight:'1.1'});
 styleAll('.szf-news-deck',{fontSize:'21px',lineHeight:'1.45',color:'#29241f'});
 styleAll('.szf-news-columns,.szf-news-interview-grid',{display:'grid',gridTemplateColumns:'minmax(0,1fr)',gap:'14px'});
 styleAll('.szf-news-columns>section+section',{borderLeft:'0',borderTop:'1px solid #b9b0a0',padding:'14px 0 0',marginTop:'0'});
 styleAll('.szf-news-columns h2,.szf-news-interview-grid h2,.szf-news-subheadline,.szf-news-third>h2:not(.szf-news-group-title),.szf-news-third>h3:not(.szf-news-writer-name)',{fontSize:'23px',lineHeight:'1.25'});
 styleAll('p,.szf-news-bottom>span',{fontSize:'21px',lineHeight:'1.52',color:'#231f1b'});
 styleAll('.szf-news-deck',{fontSize:'21px',lineHeight:'1.45'});
 styleAll('.szf-news-roster-player',{fontSize:'17px',lineHeight:'1.35'});
 styleAll('.szf-news-roster-num,.szf-news-roster-head small',{fontSize:'14px'});
 styleAll('.szf-news-roster-head,.szf-news-interview-speaker,.szf-news-stat-label,.szf-news-stat-note',{fontSize:'16px'});
 styleAll('.szf-preview-odds',{fontSize:'25px'});
 styleAll('.szf-news-score',{gap:'16px'});
 styleAll('.szf-news-score strong',{fontSize:'44px'});
 styleAll('.szf-news-score span',{fontSize:'12px'});
 styleAll('.szf-news-group-title,.szf-news-section-band',{fontSize:'20px',lineHeight:'1.3'});
 styleAll('.szf-news-writer-card',{gridTemplateColumns:'88px minmax(0,1fr)',gap:'12px'});
 styleAll('.szf-news-writer-visual',{width:'88px',height:'110px'});
 styleAll('.szf-news-writer-name',{fontSize:'23px'});
 styleAll('.szf-news-writer-subtitle',{fontSize:'19px'});
 styleAll('.szf-news-writer-comment',{fontSize:'20px',lineHeight:'1.5'});
 host.appendChild(paper);document.body.appendChild(host);
 try{
  if(document.fonts?.ready)await Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,2000))]);
  // Balance the two pages at complete editorial blocks, not through text.
  const date=source.querySelector('.szf-news-topline span:nth-child(2)')?.textContent||'';
  // Treat each performance story as a separate breakable unit for balanced export.
  for(const group of [...paper.querySelectorAll(':scope > .szf-news-performance-group')]){
   const title=group.querySelector(':scope > .szf-news-group-title');
   const stories=[...group.children].filter(el=>el!==title);
   if(stories.length){stories[0].prepend(title);for(const story of stories){story.classList.add('szf-news-performance-export');group.before(story);}group.remove();}
  }
  const original=[...paper.children],deck=original.findIndex(el=>el.classList.contains('szf-news-deck')),footer=original.find(el=>el.tagName==='FOOTER');
  const blocks=original.slice(Math.max(0,deck+1)).filter(el=>el!==footer);
  // Measure actual page heights; keep 5x rasterization rather than squeezing long
  // editions into a low-resolution image. Only split between editorial blocks.
  const header=original.slice(0,Math.max(0,deck+1));
  const makePage=(from,to,index,count)=>{
   const page=paper.cloneNode(false);
   if(index===0)header.forEach(el=>page.appendChild(el.cloneNode(true)));
   else{
    const mast=document.createElement('div');mast.className='szf-news-masthead';mast.style.fontSize='35px';mast.innerHTML='SZF <span>SPOR</span>';page.appendChild(mast);
    const continuation=document.createElement('div');continuation.className='szf-news-strip';continuation.textContent=(date?date+' · ':'')+'DEVAM SAYFASI';page.appendChild(continuation);
   }
   blocks.slice(from,to).forEach(el=>page.appendChild(el.cloneNode(true)));
   const f=footer?footer.cloneNode(true):document.createElement('footer');
   f.append(document.createTextNode(' · '+(index+1)+'/'+count));page.appendChild(f);
   return page;
  };
  const canBreak=i=>i>0&&i<blocks.length&&!blocks[i-1].classList.contains('szf-news-score')&&!blocks[i].classList.contains('szf-news-caption')&&!(blocks[i-1].querySelector('.szf-news-group-title,.szf-news-section-band')&&blocks[i-1].children.length===1);
  const maxPageHeight=2300; // Wider, longer pages: about 14.2M pixels at 2160px minimum output width.
  const measure=(from,to,index)=>{
   const p=makePage(from,to,index,99);host.replaceChildren(p);return p.offsetHeight;
  };
  const ranges=[];
  // Dedicated opinion page: keep the three sports writers and referee
  // together, and balance the preceding editorial sections over two pages.
  const writerStart=blocks.findIndex(el=>/KÖŞE YAZARLARI/u.test((el.querySelector('.szf-news-group-title,.szf-news-section-band')?.textContent||'').toLocaleUpperCase('tr-TR')));
  const writerCount=writerStart<0?0:blocks.slice(writerStart).filter(el=>el.classList.contains('szf-news-saved-writer')||el.classList.contains('szf-news-writer-card')||el.querySelector('.szf-news-writer-card')).length;
  if(writerStart>1&&writerCount===4&&canBreak(writerStart)&&measure(writerStart,blocks.length,2)<=maxPageHeight){
   let bestOpinionSplit=null;
   for(let i=1;i<writerStart;i++){
    if(!canBreak(i))continue;
    const h1=measure(0,i,0),h2=measure(i,writerStart,1);
    if(h1<=maxPageHeight&&h2<=maxPageHeight&&(!bestOpinionSplit||Math.abs(h1-h2)<bestOpinionSplit.diff))bestOpinionSplit={i,diff:Math.abs(h1-h2)};
   }
   if(bestOpinionSplit)ranges.push([0,bestOpinionSplit.i],[bestOpinionSplit.i,writerStart],[writerStart,blocks.length]);
  }
  if(ranges.length){/* Dedicated opinion page selected. */}
  else if(blocks.length<2){ranges.push([0,blocks.length]);}
  else{
   // Prefer two balanced pages when both fit the mobile-readable page budget.
   let best=null;
   for(let i=1;i<blocks.length;i++){
    if(!canBreak(i))continue;
    const h1=measure(0,i,0),h2=measure(i,blocks.length,1);
    if(h1<=maxPageHeight&&h2<=maxPageHeight&&(!best||Math.abs(h1-h2)<best.diff))best={i,diff:Math.abs(h1-h2)};
   }
   if(best){ranges.push([0,best.i],[best.i,blocks.length]);}
   else{
    let from=0;
    while(from<blocks.length){
     let to=from+1,lastFit=0,firstValid=0;
     for(;to<=blocks.length;to++){
      if(to<blocks.length&&!canBreak(to))continue;
      if(!firstValid)firstValid=to;
      if(measure(from,to,ranges.length)<=maxPageHeight)lastFit=to;
      else break;
     }
     const next=lastFit||firstValid||blocks.length;
     ranges.push([from,next]);from=next;
    }
   }
  }
  const results=[];
  try{
   for(const [i,[from,to]] of ranges.entries()){
    const page=makePage(from,to,i,ranges.length);host.replaceChildren(page);
    const portraits=[...page.querySelectorAll('.szf-news-writer-visual img')];
    await Promise.race([Promise.allSettled(portraits.map(img=>typeof img.decode==='function'?img.decode():Promise.resolve())),new Promise(resolve=>setTimeout(resolve,5000))]);
    for(const img of portraits){if(img.complete&&img.naturalWidth){img.parentElement.classList.add('has-photo');}else{img.parentElement.classList.remove('has-photo');img.remove();}}
    results.push(await szfCaptureSharePNG(page,filename.replace(/\.png$/i,'')+'-'+(i+1)+'.png','#faf7ef'));
   }
   return results;
  }catch(err){results.forEach(r=>URL.revokeObjectURL(r.url));throw err;}
 }finally{host.remove();}
}
function szfNewsDownloadAll(results){results.forEach(szfDownloadPNG);}
function szfNewsRelease(results){results.forEach(r=>URL.revokeObjectURL(r.url));}
function szfNewsReady(results,note){
 note.textContent=results.length+' sayfa · '+Math.min(...results.map(r=>r.width))+' px genişlik · PNG';
}
function szfNewsShareAll(results,note){
 const files=results.map(r=>r.file);
 try{
  if(typeof navigator.share==='function'&&(!navigator.canShare||navigator.canShare({files}))){
   navigator.share({files,title:'SZF Spor gazetesi'}).catch(e=>{if(e?.name!=='AbortError'){szfNewsDownloadAll(results);note.textContent='Paylaşım açılamadı; görseller indirilmeye gönderildi.';}});
   return;
  }
 }catch(e){}
 szfNewsDownloadAll(results);szfNewsReady(results,note);
}
const szfHomeNewsExports=new WeakMap();
document.addEventListener('click',async event=>{
 const button=event.target.closest?.('[data-home-news-export]');
 if(!button)return;
 const actions=button.closest('.szf-home-news-actions'),paper=actions?.previousElementSibling;
 if(!paper?.classList.contains('szf-news-paper'))return;
 const note=actions.querySelector('[data-home-news-note]');
 const buttons=actions.querySelectorAll('button');
 let state=szfHomeNewsExports.get(paper);
 if(state?.result){
  if(button.dataset.homeNewsExport==='share')szfNewsShareAll(state.result,note);
  else szfNewsDownloadAll(state.result);
  return;
 }
 if(state?.busy)return;
 state={busy:true,result:null};szfHomeNewsExports.set(paper,state);
 buttons.forEach(b=>b.disabled=true);
 note.textContent='HD PNG hazırlanıyor…';
 try{
  const result=await szfCaptureNewspaperPNG(paper,'SZF-SPOR-Mac-Onu-'+actions.dataset.match+'.png');
  state.result=result;
  szfNewsReady(result,note);
  if(button.dataset.homeNewsExport==='share')note.append(' Paylaşmak için tekrar dokun.');
  else szfNewsDownloadAll(result);
  // Keep the blob available for the native share action, then release it.
  setTimeout(()=>{szfNewsRelease(result);if(szfHomeNewsExports.get(paper)===state)szfHomeNewsExports.delete(paper);},600000);
 }catch(err){szfHomeNewsExports.delete(paper);note.textContent='HD görsel hazırlanamadı: '+(err?.message||'Tekrar dene');}
 finally{state.busy=false;buttons.forEach(b=>b.disabled=false);}
});

/* Representative archive portraits for the fictional sports-column characters; source attribution is stored with each image. */
const szfNewsPortraits={
 "Abdülkerim Durur":["https://cdn.istiklal.com.tr/news/46787.jpg",null,"İstiklal",null,null,"https://sokgazetesicomtr.teimg.com/crop/1280x720/sokgazetesi-com-tr/uploads/2026/04/abdulkerim-durmaz-bazi-buyuk-agabeylerden-aldigim-bilgiye-gore-galatasaray-buyuk-ihtimalle-alacakmis-h28589-d57a7-1.jpg"],
 "Rasim Ozan Samsunlu":["https://cdn.img.anlatilaninotesi.com.tr/img/102635/07/1026350725_257%3A0%3A878%3A621_1920x0_80_0_0_708ba474305b7e50d817d78be60369f6.jpg",null,"Anlatılanın Ötesi",null,null,"https://i20.haber7.net/resize/1280x720/haber/haber7/photos/2017/47/rtukten_son_dakika_beyaz_tvye_rasim_ozan_kutahyali_yuzunden_ceza_1511525954_9276.jpg"],
 "Güntekin Ret":["https://i.gazeteoku.com/storage/files/images/2023/09/04/guntekinonay-vfV8.png",null,"Gazete Oku",null,null,"https://img.medyatava.com.tr/rcman/Cw1280h720q95gc/storage/old/uploads/news/589284e5-f952-4c73-82e3-504e17cae94c.jpg"],
 "Mustafa Çullu":["https://img.halktv.com.tr/2/1280/720/storage/old/d/news/519455.jpg",null,"Halk TV",null,null,"https://iysr.tmgrup.com.tr/2025/02/18/eski-mhk-baskani-mustafa-culcudan-hakem-yorumu-o-zaman-hepsi-yabanci-olsun-1739894127494.jpg"],
 "Erman Torpiloğlu":["https://sozcu01.sozcucdn.com/sozcu/production/uploads/images/2024/12/ermantoroglujpg-TXFuuAzp8k2JCRK4v2dE_A.jpg?h=436&mode=crop&scale=both&w=776",null,"Sözcü",null,null,"https://cdn.karar.com/news/1710225.jpg"],
 "Şansal Küçüka":["https://media04.ligtv.com.tr/img/gallery/2017118_sansal_buyuka_ile_dobra_dobra/sansal_buyuka_9d940_800.jpg",null,"beIN SPORTS",null,null,"https://sozcu01.sozcucdn.com/sozcu/production/uploads/images/2026/2/sansal1jpg-hfRPqsPA-UWtDLvE_kK-vA.jpg?h=900&mode=crop&scale=both&w=900"],
 "Mehmet Demirgöl":["https://cdn.socratesdergi.com/ffd4688e-32ae-4d8b-955e-dd1204742234/MD.png?fit=max&q=75&w=384",null,"Socrates",null,null,"https://img.halktv.com.tr/2/820/461/storage/old/d/news/184846.jpg"],
 'Kaya Anahtarcıoğlu':['https://img.piri.net/piri/upload/3/2026/2/23/c1fbe44d-k0waywn7ptchgrp05nsoi.webp',null,'Arşiv portresi',null,null],
 'Levent Düzemen':['https://img.piri.net/mnresize/720/-/piri/upload/3/2026/4/22/90a179a4-hfujbwawoaam9_l.webp',null,'Yeni Şafak',null,null],
 'Yağız Şampuancıoğlu':['https://pbs.twimg.com/profile_images/1915447651186712576/4GqP4tXG_400x400.jpg',null,'Arşiv portresi',null,null],
 'Fırat Karanlıkus':['https://cdnuploads.aa.com.tr/uploads/Contents/2015/03/19/thumbs_b_c_9a74f4d722932de51474df6e8afabf42.jpg',null,'GS Gazete',null,null],
 'Önder Üzen':['https://gsgazetecom.teimg.com/crop/1280x720/gsgazete-com/uploads/2025/01/ozen-ksqkw.jpg',null,'GS Gazete',null,null],
 'Cem Düzdar':['https://img.yenicaggazetesi.com/rcman/Cw1280h720q95gc/storage/old/d/news/1025479.jpg',null,'Yeniçağ',null,null],
 'Ümit Uzat':['https://egetelgrafcom.teimg.com/crop/1280x720/egetelgraf-com/uploads/2024/11/umit-ozat-3.png',null,'Ege Telgraf',null,null],
 'Bülent Kaldırım':['https://cdn.halktv.com.tr/news/422182.jpg',null,'Halk TV',null,null],
 "Sinan Yengin":["https://beethoven-cdn.yirmidorthaber.com/Documents/yirmidorthaber/images/2026/02/16/snan2-160220265c96f384.jpg",null,"24 TV",null,null,"https://img.tv100.com/rcman/Cw1280h720q95gc/storage/files/images/2024/04/21/glkazytw4aamxhp-geq6_cover.jpg"],
 'Rıdvan Dilim':['https://upload.wikimedia.org/wikipedia/commons/thumb/5/53/R%C4%B1dvan_Dilmen.jpg/250px-R%C4%B1dvan_Dilmen.jpg','Rıdvan_Dilmen.jpg','LuCKY','CC0','https://creativecommons.org/publicdomain/zero/1.0/'],
 'Sergen Alçın':['https://upload.wikimedia.org/wikipedia/commons/thumb/a/a0/Sergen_Yalcin.jpg/330px-Sergen_Yalcin.jpg','Sergen_Yalcin.jpg','Klasspor TV','CC BY 3.0','https://creativecommons.org/licenses/by/3.0/'],
 'Nihat Çaycı':['https://upload.wikimedia.org/wikipedia/commons/thumb/c/cf/AUT_vs._TUR_2016-03-29_%28186%29.jpg/330px-AUT_vs._TUR_2016-03-29_%28186%29.jpg','AUT_vs._TUR_2016-03-29_(186).jpg','Steindy / Wikimedia Austria desteği','CC BY-SA 3.0','https://creativecommons.org/licenses/by-sa/3.0/'],
 "Batuhan Akdeniz":["https://gsgazetecom.teimg.com/crop/1280x720/gsgazete-com/uploads/2024/09/batuhansma.jpg",null,"Galatasaray Gazetesi",null,null],
 "Ahmet Çakmaz":["https://img.haberet.com/rcman/Cw1280h720q95gc/storage/files/images/2025/02/28/unlu-yorumcu-ahmet-cakar-sampiyon-olacak-takimi-acikladi-y52t.jpg",null,"Haberet",null,null],
 "Serdar Ali Çekirdekler":["https://img.aydinlik.com.tr/rcman/Cw1280h720q95gc/storage/files/images/2025/08/18/serdar-ali-celiklerden-ikinci-haftada-ilginc-cikis-lig-bitti-nwuz.png",null,"Aydınlık",null,null],
 "Uğur Karayollukçu":["https://gsgazetecom.teimg.com/crop/1280x720/gsgazete-com/uploads/2025/01/karakulsaleosk.jpg",null,"Galatasaray Gazetesi",null,null],
 "Uğur Menemen":["https://i.gazeteduvar.com.tr/2/1280/720/storage/files/images/2021/04/01/ugur-meleke-PuvM_cover.jpg",null,"Gazete Duvar",null,null],
 "Ömer Üfürdül":["https://www.90min.tr/uploads/images/202512/image_870x_6953b03baef90.webp",null,"90min.tr",null,null],
 "Ali Gece":["https://ortacizgi.com/images/news/ali-eceden-fenerbahce-besiktas-derbisi-sonrasi-kritik-degerlendirmeler.png",null,"Orta Çizgi",null,null],
 "Emre Özkan":["https://img.piri.net/mnresize/900/-/resim/imagecrop/2021/08/09/09/36/resized_c751e-230f5831ekzin4bxyaisgc7.jpg",null,"GZT",null,null],
 "Serhat Sakın":["https://img.aydinlik.com.tr/rcman/Cw1280h720q95gc/storage/files/images/2025/10/23/serhat-akin-o-isme-dikkat-cekti-bende-soru-isareti-var-her-an-patlak-verecek-gibi-wrya.jpg",null,"Aydınlık",null,null],
 "Emre Dar":["https://www.eaglemedia.com.tr/cropImages/1280x/uploads/haberler/2026/02/lhY8-emre-boldan-hyeongyu-oh-yorumu.jpg",null,"Eagle Media",null,null],
 "Ilgaz Pınar":["https://www.habersarikirmizi.com/images/haberler/2025/04/ilgaz_cinar_galatasaray_in_aradigi_oyuncu_super_h26338_b07c7.jpg",null,"Haber Sarı Kırmızı",null,null],
 "Bünyamin Tozar":["https://www.kocaeligazetesi.com.tr/sites/77/uploads/2023/12/12/bunyamin-gezer.jpg",null,"Kocaeli Gazetesi",null,null]
};
const szfLocalNewsPortraits={"Sergen Alçın":"./news-portraits/18.jpg","Ahmet Çakmaz":"./news-portraits/21.jpg","Rıdvan Dilim":"./news-portraits/17.jpg","Batuhan Akdeniz":"./news-portraits/20.jpg","Güntekin Ret":"./news-portraits/03.jpg","Rasim Ozan Samsunlu":"./news-portraits/02.jpg","Abdülkerim Durur":"./news-portraits/01.jpg","Mehmet Demirgöl":"./news-portraits/07.jpg","Kaya Anahtarcıoğlu":"./news-portraits/08.jpg","Yağız Şampuancıoğlu":"./news-portraits/10.jpg","Erman Torpiloğlu":"./news-portraits/05.jpg","Mustafa Çullu":"./news-portraits/04.jpg","Levent Düzemen":"./news-portraits/09.jpg","Şansal Küçüka":"./news-portraits/06.jpg","Ümit Uzat":"./news-portraits/14.jpg","Sinan Yengin":"./news-portraits/16.jpg","Bülent Kaldırım":"./news-portraits/15.jpg","Cem Düzdar":"./news-portraits/13.jpg","Serdar Ali Çekirdekler":"./news-portraits/22.jpg","Nihat Çaycı":"./news-portraits/19.jpg","Uğur Karayollukçu":"./news-portraits/23.jpg","Ömer Üfürdül":"./news-portraits/25.jpg","Uğur Menemen":"./news-portraits/24.jpg","Emre Özkan":"./news-portraits/27.jpg","Ali Gece":"./news-portraits/26.jpg","Emre Dar":"./news-portraits/29.jpg","Bünyamin Tozar":"./news-portraits/31.jpg","Serhat Sakın":"./news-portraits/28.jpg"};
function szfDecorateNewsWriters(paper){
 if(!paper)return;
 const credits=document.createElement('details');credits.className='szf-news-portrait-sources';credits.hidden=true;const creditsTitle=document.createElement('summary');creditsTitle.textContent='Fotoğraf ve lisans bilgileri';credits.appendChild(creditsTitle);paper.after(credits);
 const normalize=s=>String(s).trim().toLocaleUpperCase('tr-TR');
 const aliases={'Uğur Karakollukçu':'Uğur Karayollukçu','Batuhan Karabeniz':'Batuhan Akdeniz','Batuhan Karadeniz':'Batuhan Akdeniz','Rıdvan Dilmen':'Rıdvan Dilim','Nihat Kahveci':'Nihat Çaycı','Sinan Engin':'Sinan Yengin','Sergen Yalçın':'Sergen Alçın','Ahmet Çakar':'Ahmet Çakmaz','Bünyamin Gezer':'Bünyamin Tozar','Serhat Akın':'Serhat Sakın','Ümit Özat':'Ümit Uzat'};
 const known=[...szfSportsWriters,...szfRefereeWriters,...Object.keys(aliases)].sort((a,b)=>b.length-a.length);
 const findName=t=>known.find(n=>{const s=normalize(t),k=normalize(n);return s===k||s.startsWith(k+':')||s.startsWith(k+' –')||s.startsWith(k+' -')||s.startsWith(k+' “')});
 function addPortrait(el,name){
  if(el.closest('.szf-news-writer-card'))return;
  const canonical=aliases[name]||name,photo=szfNewsPortraits[canonical],referee=szfRefereeWriters.includes(canonical);
  const card=document.createElement('div');card.className='szf-news-writer-card'+(referee?' szf-news-writer-referee':'');
  const visual=document.createElement('div');visual.className='szf-news-writer-visual';
  const fallback=document.createElement('span');fallback.className='szf-news-writer-initials';fallback.textContent=canonical.split(/\s+/).slice(0,2).map(w=>w[0]).join('');visual.appendChild(fallback);
  const content=document.createElement('div');content.className='szf-news-writer-text';

  const title=document.createElement('h3');title.className='szf-news-writer-name';title.textContent=name;
  const role=document.createElement('div');role.className='szf-news-writer-role';role.textContent=referee?'HAKEM GÖZÜYLE':'KÖŞE YAZISI';
  content.append(role,title);
  const isHeading=el.matches('h2,h3');
  const next=isHeading?el.nextElementSibling:null;
  const original=el.textContent.trim();
  const comment=original.slice(name.length).replace(/^\s*[:–-]\s*/,'').trim();
  if(comment){const p=document.createElement('p');p.className='szf-news-writer-comment';p.textContent=comment;content.appendChild(p);}
  if(next?.matches('p')){next.classList.add('szf-news-writer-comment');content.appendChild(next);}
  if(photo){
   const img=document.createElement('img');img.crossOrigin='anonymous';img.alt=name+' için kullanılan temsili arşiv fotoğrafı';img.width=84;img.height=104;img.decoding='async';
   const credit=document.createElement('small');credit.className='szf-news-photo-credit';credit.hidden=true;credit.append(name+' — ');
   const source=document.createElement('a');source.href=photo[1]?'https://commons.wikimedia.org/wiki/File:'+encodeURIComponent(photo[1]):photo[0];source.target='_blank';source.rel='noopener noreferrer';source.textContent=photo[2];
   credit.append(source);
   if(photo[3]&&photo[4]){const license=document.createElement('a');license.href=photo[4];license.target='_blank';license.rel='noopener noreferrer';license.textContent=photo[3];credit.append(' · ',license,' · Boyutlandırılmış');}
   img.addEventListener('load',()=>{visual.classList.add('has-photo');credit.hidden=false;credits.hidden=false;});
   img.addEventListener('error',()=>{
    if(img.dataset.localPortrait){delete img.dataset.localPortrait;img.src=photo[0];return;}
    if(!img.dataset.directRetry){img.dataset.directRetry='1';img.removeAttribute('crossorigin');img.src=photo[0];return;}
    if(photo[5]&&!img.dataset.backupRetry){img.dataset.backupRetry='1';source.href=photo[5];img.src=photo[5];return;}
    visual.classList.remove('has-photo');img.remove();credit.remove();
   });
   visual.appendChild(img);credits.appendChild(credit);const local=szfLocalNewsPortraits[canonical];if(local)img.dataset.localPortrait='1';img.src=local||photo[0];
  }
  el.replaceWith(card);card.append(visual,content);
 }
 // Saved editions can contain several writer names in a single multiline paragraph.
 for(const p of [...paper.querySelectorAll('p')]){
  if(p.closest('.szf-news-writer-card')||p.querySelector('strong'))continue;
  const lines=p.textContent.split('\n');if(lines.length<2)continue;
  if(!lines.some(line=>findName(line)))continue;
  let group=[];
  const groups=[];
  for(const line of lines){if(findName(line)&&group.length){groups.push(group);group=[];}group.push(line);}
  if(group.length)groups.push(group);
  if(groups.length>1){for(const g of groups){const node=document.createElement('p');node.style.whiteSpace='pre-wrap';node.textContent=g.join('\n');p.before(node);}p.remove();}
 }
 for(const el of [...paper.querySelectorAll('h2,h3,p')]){
  const raw=el.querySelector('strong')?.textContent||el.textContent.split('\n')[0];
  const name=findName(raw);
  if(name)addPortrait(el,name);
 }
}

/* Draw the award locally so the name and trophy survive PNG export. */
function szfDecorateMvpAward(paper,match){
 if(!paper||!match)return;
 const names=szfNewspaperData(match)?.winners||[];
 if(!names.length)return;
 const heading=[...paper.querySelectorAll('h2,h3,.szf-news-kicker,.szf-news-section-band')].find(el=>/^(?:🏆\s*)?(?:MAÇIN ADAMI|ORTAK MVP)(?:\s*[:·–-]|\s*$)/u.test(el.textContent.trim().toLocaleUpperCase('tr-TR')));
 if(!heading||heading.parentElement.querySelector('.szf-news-mvp-award'))return;
 const award=document.createElement('figure');award.className='szf-news-mvp-award';
 award.innerHTML='<div class="szf-mvp-award-art" aria-hidden="true"><svg viewBox="0 0 260 158" xmlns="http://www.w3.org/2000/svg" width="260" height="158"><defs><linearGradient id="szfAwardGold" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#94621d"/><stop offset=".22" stop-color="#f3d27a"/><stop offset=".5" stop-color="#fff0a9"/><stop offset=".72" stop-color="#cf9d39"/><stop offset="1" stop-color="#916021"/></linearGradient></defs><ellipse cx="130" cy="145" rx="71" ry="7" fill="#9b8151" opacity=".17"/><path d="M91 28H63V40Q63 75 101 78M169 28H197V40Q197 75 159 78" fill="none" stroke="#b58430" stroke-width="8" stroke-linecap="round"/><path d="M91 28H63V40Q63 75 101 78M169 28H197V40Q197 75 159 78" fill="none" stroke="#e6bd61" stroke-width="3" stroke-linecap="round"/><path d="M83 17H177L172 47Q168 78 141 89V112H119V89Q92 78 88 47Z" fill="url(#szfAwardGold)" stroke="#94621d" stroke-width="1.5"/><path d="M100 23Q103 61 121 75" fill="none" stroke="#fff2bd" stroke-width="3" opacity=".8"/><path d="M130 29L136 42L151 44L140 54L143 69L130 62L117 69L120 54L109 44L124 42Z" fill="#79521b" stroke="#fff0af" stroke-width="1.2"/><path d="M119 103H141L152 118H108Z" fill="url(#szfAwardGold)" stroke="#94621d"/><rect x="100" y="117" width="60" height="7" rx="2" fill="#c59a46"/><path d="M93 124H167L173 141H87Z" fill="#252725" stroke="#161817"/><rect x="112" y="128" width="36" height="8" rx="1" fill="#d0a84e"/><path d="M45 13l3 6 6 3-6 3-3 6-3-6-6-3 6-3ZM212 60l3 5 5 3-5 3-3 5-3-5-5-3 5-3Z" fill="#c49a45"/></svg></div><figcaption><div class="szf-mvp-award-label">Man of the match</div><div class="szf-mvp-award-winner"></div></figcaption>';
 award.querySelector('.szf-mvp-award-winner').textContent=names.join(' & ');
 const next=heading.nextElementSibling;
 if(next?.matches('h2,h3')&&[names.join(' & '),names.join(' ve '),names.join(', ')].some(s=>s.toLocaleUpperCase('tr-TR')===next.textContent.trim().toLocaleUpperCase('tr-TR')))next.remove();
 heading.after(award);
}

async function szfOpenNewspaper(id,edition='post'){
 const activeSpecial=szfEmreSpecialActive()?szfEmreSpecialMatch():null;
 const special=!!activeSpecial&&(id==='emre-17-kasim-2026'||String(id)===String(activeSpecial.id));
 const match=leagueMatches.find(m=>String(m.id)===String(id));
 if(edition==='pre'&&!match)return toast('Gazete bulunamadı.',true);
 if(edition!=='pre'&&!special&&!szfSavedEdition(id,'post')&&!szfNewspaperData(match))return toast('Gazete, MVP oylaması tamamlanınca yayımlanır.',true);
 document.getElementById('szf-news-overlay')?.remove();
 const layer=document.createElement('div');layer.id='szf-news-overlay';layer.className='szf-share-overlay szf-news-overlay';
 layer.innerHTML='<section class="szf-news-dialog" role="dialog" aria-modal="true" aria-label="SZF Spor gazetesi"><div class="szf-news-toolbar"><strong>📰 SZF SPOR · Gazete Arşivi</strong><button type="button" class="btn ghost" data-news-close>✕ Kapat</button></div><div class="szf-news-scroll"><div class="szf-news-capture">'+(edition==='pre'?szfPreviewPaper(match):special?szfEmreSpecialMarkup():szfNewspaperMarkup(id))+'</div></div><div class="szf-news-actions" style="flex-wrap:wrap"><button type="button" class="btn lime" data-news-export>📸 Kaydet / Paylaş</button><span data-news-message style="width:100%;font-size:12px;text-align:center;color:#d0dec9">Görsel hazırlanıyor…</span></div></section>';
 document.body.appendChild(layer);
 szfDecorateNewsWriters(layer.querySelector('.szf-news-paper'));
 layer.querySelectorAll('.szf-news-section-band,.szf-news-kicker').forEach(el=>{if(/^🟨\s*HAKEM GÖZÜYLE/.test(el.textContent)){el.innerHTML=szfNewsHeadlineIcon('HAKEM GÖZÜYLE')+' '+esc(el.textContent.replace(/^🟨\s*/,''));}});
 if(edition==='post')szfDecorateMvpAward(layer.querySelector('.szf-news-paper'),special?activeSpecial:match);
 let generated=null,closed=false;
 const button=layer.querySelector('[data-news-export]');
 const note=layer.querySelector('[data-news-message]');
 const close=()=>{closed=true;layer.remove();if(generated)setTimeout(()=>szfNewsRelease(generated),120000);};
 layer.querySelector('[data-news-close]').onclick=close;
 layer.onclick=e=>{if(e.target===layer)close()};
 let preparing=false;
 button.onclick=()=>{if(generated){szfNewsShareAll(generated,note);return;}prepare();};
 const prepare=async()=>{
  if(preparing)return;
  preparing=true;
  button.disabled=true;button.textContent='Görsel hazırlanıyor…';
  note.textContent='Yüksek kaliteli PNG hazırlanıyor…';
  try{
   const target=layer.querySelector('.szf-news-paper');
   if(!target)throw new Error('Gazete bulunamadı');
   await Promise.race([Promise.all([...target.querySelectorAll('.szf-news-writer-visual img')].map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.addEventListener('load',resolve,{once:true});img.addEventListener('error',resolve,{once:true});}))),new Promise(resolve=>setTimeout(resolve,2500))]);
   const result=await szfCaptureNewspaperPNG(target,'SZF-SPOR-'+String(special?activeSpecial.id:id).slice(0,8)+'.png');
   if(closed){szfNewsRelease(result);return;}
   if(generated)szfNewsRelease(generated);
   generated=result;
   preparing=false;
   button.disabled=false;button.textContent='📸 Kaydet / Paylaş';
   szfNewsReady(result,note);
  }catch(err){
   if(closed)return;
   console.error('SZF gazetesi görsel:',err);
   button.disabled=false;button.textContent='Tekrar Dene';
   preparing=false;
   note.textContent='Görsel hazırlanamadı: '+(err?.message||'Bilinmeyen hata');
   button.onclick=()=>{if(generated)szfNewsShareAll(generated,note);else prepare();};
  }
 };
 note.textContent='Yüksek kaliteli PNG hazırlanıyor…';
 requestAnimationFrame(()=>{document.fonts?.ready?.then(prepare,prepare)||prepare();});
}




function szfPreviewPaper(match){
 if(!match)return '';
 const saved=szfSavedEdition(match.id,'pre');if(saved)return szfSavedPaper(saved);
 const people=weeklyPlayers.filter(p=>String(p.match_id)===String(match.id));
 const guests=extras.guests.filter(g=>String(g.match_id)===String(match.id)&&!people.some(p=>String(p.player_id)===String(linkedPlayerId(g))));
 const cards=currentCards(),roster=people.map(p=>{const c=cards.find(c=>String(c.id)===String(p.player_id));return c?{id:c.id,name:c.display_name,team:p.team_color,rating:szfTeamPlayerRating(c)}:null}).filter(Boolean);
 guests.forEach(g=>{const c=linkedCard(g);roster.push({id:c?.id||null,name:guestDisplayName(g),team:g.team_color,rating:c?szfTeamPlayerRating(c):guestTeamRating(g)})});
 const red=roster.filter(p=>p.team==='red'),white=roster.filter(p=>p.team==='white');
 const avg=t=>t.length?t.reduce((n,p)=>n+p.rating,0)/t.length:0;
 const form=t=>{let n=0,w=0;t.forEach(p=>{if(!p.id)return;playerStreakData(p.id).results.slice(-5).forEach(r=>{n++;w+=r.outcome==='G'?1:r.outcome==='B'?.5:0})});return n?w/n:.5};
 const complete=red.length===7&&white.length===7;
 const delta=complete?(avg(red)-avg(white))*.065+(form(red)-form(white))*1.4:0;
 const chance=Math.round(Math.max(15,Math.min(85,100/(1+Math.exp(-delta)))));

 const name=p=>formatPersonName(p?.name||'');
 const streak=p=>p?.id?playerStreakData(p.id):{current:0,best:0,results:[]};
 const lossStreak=p=>{let n=0;for(const r of [...streak(p).results].reverse()){if(r.outcome!=='M')break;n++}return n};
 const starText=(p,i)=>{const st=streak(p),loss=lossStreak(p),goals=p.id?Math.max(0,...playerEventCountsByMatch(p.id,'goal').values()):0;
  if(st.current>=2)return 'Son '+st.current+' maçtır kazanan tarafta; bu kez de serisini sürdürmek istiyor.';
  if(loss>=2)return loss+' maçlık yenilgi zincirini kırmak için sahaya çıkacak.';
  if(goals>=3)return 'Bir maçta '+goals+' gole kadar çıkmıştı; savunmaların dikkat etmesi gereken isim.';
  if(st.results.length>=3){const recent=st.results.slice(-3),wins=recent.filter(x=>x.outcome==='G').length;return ['Son üç maçında '+wins+' galibiyet gördü; bu hafta nasıl bir performans gösterecek?','Geçmiş maçlarıyla dikkat çekiyor; bu hafta sorumluluk alması bekleniyor.','Rakibin planlarını bozabilecek tecrübeye sahip; sahadaki rolü merak konusu.'][i%3];}
  return ['Yüksek beklentiyle sahaya çıkıyor; gözler ilk düdükten itibaren üzerinde olacak.','Bu haftanın sürpriz ismi olabilir; rakipler onu hafife almamalı.','Kendini göstermek için önemli bir fırsat yakaladı.'][i%3];
 };
 const all=cards.map(c=>({id:c.id,name:c.display_name,streak:playerStreakData(c.id).best,goals:Math.max(0,...playerEventCountsByMatch(c.id,'goal').values())})).sort((a,b)=>b.goals-a.goals);
 const goalRecord=all[0]?.goals||0;
 const goalHolders=all.filter(p=>goalRecord&&p.goals===goalRecord).map(name);
 const recordNotes=[];
 const editionIndex=[...leagueMatches].sort((a,b)=>new Date(a.match_date)-new Date(b.match_date)||String(a.id).localeCompare(String(b.id))).findIndex(m=>String(m.id)===String(match.id));
 const winning=roster.map(p=>({...p,st:streak(p)})).filter(p=>p.st.current>=2).sort((a,b)=>a.st.current-b.st.current||name(a).localeCompare(name(b),'tr'));
 const losing=roster.map(p=>({...p,loss:lossStreak(p)})).filter(p=>p.loss>=2).sort((a,b)=>b.loss-a.loss);
 const nextEdition=[...leagueMatches].filter(m=>m.status==='open'&&new Date(m.match_date)>new Date()).sort((a,b)=>new Date(a.match_date)-new Date(b.match_date))[0];
 const requestedPair=winning.filter(p=>p.st.current===2&&/^(Deniz|Ozan)(\s|$)/i.test(name(p)));
 const isRequestedEdition=String(match.id)===String(nextEdition?.id)&&String(match.match_date).slice(0,10)==='2026-11-30';
 const groups=[...new Set(winning.map(p=>p.st.current))].map(n=>winning.filter(p=>p.st.current===n));
 const candidates=groups.map(g=>({players:g,kind:'win'}));
 if(losing.length)candidates.push({players:[losing[0]],kind:'loss'});
 if(goalRecord)candidates.push({players:[],kind:'goal'});
 const selected=isRequestedEdition&&requestedPair.length===2?{players:requestedPair,kind:'win'}:candidates[Math.max(0,editionIndex)%Math.max(1,candidates.length)];
 const addStat=c=>{if(!c)return;if(c.kind==='win'){const g=c.players;recordNotes.push(g.map(name).join(' ve ')+' '+g[0].st.current+' maçlık galibiyet serisini '+(g[0].st.current+1)+' maça çıkarabilecek mi?');}if(c.kind==='loss')recordNotes.push(name(c.players[0])+' '+c.players[0].loss+' maçlık yenilgi serisini bitirebilecek mi?');if(c.kind==='goal')recordNotes.push('Tek maçta '+goalRecord+' golle rekoru elinde tutan '+goalHolders.join(', ')+" bu hafta geçilebilecek mi?");};
 addStat(selected);
 const returning=roster.filter(p=>p.id).map(p=>{
  const played=new Set(playerMatchEntries(p.id).map(e=>String(e.match_id)));
  const past=leagueMatches.filter(m=>m.status==='completed'&&new Date(m.match_date)<new Date(match.match_date)).sort((a,b)=>new Date(a.match_date)-new Date(b.match_date));
  let last=-1;past.forEach((m,i)=>{if(played.has(String(m.id)))last=i});
  return {...p,absence:last<0?0:past.length-1-last};
 }).filter(p=>p.absence>=2).sort((a,b)=>b.absence-a.absence);
 for(const absence of [...new Set(returning.map(p=>p.absence))]){const group=returning.filter(p=>p.absence===absence).map(name);const names=group.length>1?group.slice(0,-1).join(', ')+' ve '+group[group.length-1]:group[0];recordNotes.push(names+' '+absence+' maçlık aranın ardından sahalara dönüyor.');}
 const statsNames=new Set([...(selected?.kind==='goal'?goalHolders:[]),...(selected?.players||[]).map(name),...returning.map(name)].map(n=>n.toLocaleLowerCase('tr-TR')));
 recordNotes.splice(3);
 for(const c of candidates){if(recordNotes.length>=3)break;if(c.kind===selected?.kind&&c.players.map(name).join()===selected.players.map(name).join())continue;const names=c.kind==='goal'?goalHolders:c.players.map(name);if(names.some(n=>statsNames.has(n.toLocaleLowerCase('tr-TR'))))continue;addStat(c);names.forEach(n=>statsNames.add(n.toLocaleLowerCase('tr-TR')));}
 if(recordNotes.length<3){const total=leagueMatches.filter(m=>m.status==='completed').length;recordNotes.push('Bugüne kadar '+total+' maç tamamlandı.');}
 if(recordNotes.length<3)recordNotes.push('Bu hafta kadroda '+roster.length+' oyuncu bulunuyor.');
 if(String(match.id)==='44e19438-5012-4879-a2a0-78cf7865c793'){const debut=roster.find(p=>/^Serdar\b/i.test(name(p)));if(debut){const slot=recordNotes.findIndex(n=>/\bTalha\b/i.test(n));const note='Serdar ilk kez SZF Halı Saha’da sahaya çıkıyor! Beyazların kalesindeki yeni ismin ilk maç performansı merak konusu.';if(slot>=0)recordNotes[slot]=note;else if(!recordNotes.some(n=>/\bSerdar\b/i.test(n))){if(recordNotes.length>=3)recordNotes[recordNotes.length-1]=note;else recordNotes.push(note);}statsNames.add(name(debut).toLocaleLowerCase('tr-TR'));}for(let i=recordNotes.length-1;i>=0;i--){if(/\bTalha\b/i.test(recordNotes[i]))recordNotes.splice(i,1);}}
 const stars=[...roster].filter(p=>!statsNames.has(name(p).toLocaleLowerCase('tr-TR'))).sort((a,b)=>b.rating-a.rating).slice(0,3);
 const taunts=['“Bu hafta rakibe topu ancak maçtan sonra veririz!”','“Onlar plan yapadursun, biz golleri sayarız!”','“Maçtan sonra bahane değil skor konuşulsun!”','“Sahada görüşürüz, gazeteye değil tabelaya bakın!”'];
 const columnists=szfSportsWriters;
 const index=new Date(match.match_date).getDate()%10;
 const writerNames=szfRotatingWriters(match,columnists)||[columnists[index],columnists[(index+3)%10],columnists[(index+7)%10],szfRefereeWriters[index%szfRefereeWriters.length]];
 const harshEdition=String(match.id)==='44e19438-5012-4879-a2a0-78cf7865c793';
 if(harshEdition&&!writerNames.includes('Serhat Sakın')){const slot=writerNames.indexOf('Sinan Yengin');if(slot>=0){const existing=writerNames.indexOf('Serhat Sakın');if(existing>=0&&existing!==slot){writerNames[existing]=columnists.find(n=>!writerNames.includes(n)&&n!=='Sinan Yengin'&&n!=='Mehmet Demirgöl');}writerNames[slot]='Serhat Sakın';}else if(!writerNames.includes('Serhat Sakın')){writerNames[0]='Serhat Sakın';}const refereeSlot=writerNames.findIndex(n=>szfRefereeWriters.includes(n));if(refereeSlot>=0)writerNames[refereeSlot]=writerNames[refereeSlot]==='Bünyamin Tozar'?'Mustafa Çullu':'Bünyamin Tozar';else writerNames[writerNames.length-1]='Bünyamin Tozar';}
 // Rekor haberinde geçen oyuncuları köşe yazılarında tekrar etmeyelim.
 const mentioned=new Set([...statsNames,...stars.map(p=>name(p).toLocaleLowerCase('tr-TR'))]);
 const eligible=roster.filter(p=>!mentioned.has(name(p).toLocaleLowerCase('tr-TR')));
 const seed=new Date(match.match_date).getDate();
 const subjects=[...eligible.slice(seed%Math.max(eligible.length,1)),...eligible.slice(0,seed%Math.max(eligible.length,1))].slice(0,3);
 // Her parodi yorumcunun ayrı söz dağarcığı ve bakış açısı var.
 // Yorumlar gerçek kişilere ait alıntı değil, karakterlerinden esinlenen kurgulardır.
 const writerComment=(writer,p,i)=>{
  const n=p?name(p):'Bu takım';
  if(writer==='Serdar Ali Çekirdekler'&&/^Engin/i.test(n)&&new Date(match.match_date).getTime()>=Date.parse('2026-11-29T00:00:00+03:00')&&new Date(match.match_date).getTime()<Date.parse('2026-12-02T00:00:00+03:00'))return 'Abi, Engin Ç. et mi balık mı, hâlâ çözemedim. Hücumcu mu, savunmacı mı? Bir ağırlığını koy kardeşim! Ben sinameki topçu sevmem. Sahaya çıkıyorsan oyuna damganı vuracaksın. Bu kadar basit.';
  const advantage=complete?(chance>=55?'Kırmızı takım':'Beyaz takım'):'iki takım';
  const voices={
   'Ahmet Çakmaz':[`Bakın, ${n} için istatistikleri açtım. Ama sahada sorumluluk almayacaksa orta sahaya trafik dubası koyun, aynı işi görür!`,`Şimdi soruyorum: ${n} bu maçta oyuna ağırlığını koyacak mı? Yoksa takımın motoru çalışırken el freni çekili mi kalacak?`,`Ben burada çok net konuşuyorum. ${n} topu ayağına aldığında karar vermekte gecikirse rakip savunma çay demleyip geri gelir!`,`Kardeşim, ${n} sahada fark yaratacaksa yaratsın. Futbol sahası vitrin değil, kimse manken seyretmeye gelmiyor!`,`Şu maçta ${n} doğru zamanda doğru yerde olmazsa bütün taktik planı delik şemsiyeye döner. Yağmur başlayınca anlarsınız!`],
   'Uğur Karayollukçu':[`${n} için beklenti büyük. Ama bu iş isimle olmuyor arkadaşlar; sahada karşılığını göreceğiz.`,`Bakın, ${n} bugün sorumluluk almazsa maçtan sonra çok konuşulur. Bunu bir kenara yazın.`],
   'Rıdvan Dilim':[`${n} doğru yerde doğru pası verirse rakibin bütün savunma dengesi bozulur. Futbol bazen bu kadar basit.`,`Şimdi ${n} üzerinden düşünelim: Topu kazandığı an ilk tercihi doğru yaparsa takımını rahatlatır.`],
   'Erman Torpiloğlu':[`Yahu ${n}, sahaya çıkınca topa mı bakacak, rakibe mi? Kardeşim, halı saha burası; ayakta kalan kazanır!`,`Bak şimdi, ${n} bugün koşmazsa takım arkadaşları onu sırtında mı taşıyacak? Böyle iş olmaz arkadaş!`],
   'Uğur Menemen':[`${n} için çok net bir şey söyleyeceğim: Bugün sahada karakter koyarsa bütün hesaplar değişir!`,`Arkadaşlar, ${n} konusunda büyük konuşuyorum; bu maçın kırılma anında onun adını duyabiliriz!`],
   'Şansal Küçüka':[`Değerli futbolseverler, ${n} için kritik bir akşam. Mücadelenin kaderini belirleyecek ayrıntıları dikkatle izleyeceğiz.`,`Sevgili seyirciler, ${n} cephesinde beklenti yüksek; bakalım sahadaki tablo bize ne gösterecek.`],
   'Serdar Ali Çekirdekler':[`Abi ${n} meselesi net. Bu tempoya ayak uyduramazsa bütün plan çöker. Kimse hikâye anlatmasın!`,`Abi bak, ${n} bugün fark yaratırsa şaşırmam. Ama yapamazsa da bahane dinlemem. Net!`],
   'Mehmet Demirgöl':[`${n} için mesele yetenekten önce mücadele. Futbol emek ister, disiplin ister; gerisi laftır.`,`Sahada herkes koşacak. ${n} de buna dahil. Takım oyunu olmadan yıldızlık olmaz.`],
   'Ömer Üfürdül':[`${n} bugün doğru zamanda doğru koşuyu yaparsa savunmanın ezberini bozar. Benim dikkat edeceğim nokta bu.`,`${n} için kilit mesele alan paylaşımı. Bir adım erken çıkarsa rakibi zor durumda bırakır.`],
   'Sinan Yengin':[`Ben ${n} konusunda iddialıyım! Bu maçta bir şey yapacaksa şimdi yapsın; sonra konuşmanın anlamı yok!`,`Bana masal anlatmayın! ${n} bugün sorumluluk alacak, almazsa eleştiriyi de duyacak!`]
  };
  const pool=voices[writer]||[szfRefereeWriters.includes(writer)?szfExtraWriterVoices[writer]?.[0]:`${n}: ${szfExtraWriterVoices[writer]?.[0]||""}`];
  const st=streak(p), recent=st.results.slice(-5), wins=recent.filter(x=>x.outcome==='G').length;
  const facts=p&&recent.length?[`${n}, son ${recent.length} maçında ${wins} galibiyet aldı.`,`${n} son maçında ${recent[recent.length-1].outcome==='G'?'kazanan taraftaydı':recent[recent.length-1].outcome==='M'?'mağlup oldu':'berabere kaldı'}.`,`${n} sahada yaptıklarıyla daha fazla takdiri hak ediyor.`]:[`Bu karşılaşmada kadro dengesi önemli.`];
  const turn=Math.max(0,editionIndex)+i;
  if(writer==='Ahmet Çakmaz'&&/^Bedirhan/i.test(n)){const lastFour=st.results.slice(-4),victories=lastFour.filter(x=>x.outcome==='G').length;return (lastFour.length?'Bakın, Bedirhan son '+lastFour.length+' maçında '+(victories<=1?'sadece ':'')+victories+' galibiyet almış. Böyle bir tablo tesadüf olamaz arkadaşlar! ':'Bakın, Bedirhan için iddialı konuşuyorum. ')+'Ben buradan açık açık söylüyorum: Bedirhan bu hafta kazansın, ben bikini giyeceğim!';}
  return facts[turn%facts.length]+' '+pool[turn%pool.length];
 };
 const engin=roster.find(p=>/^Engin/i.test(name(p)))||cards.filter(c=>/^Engin/i.test(c.display_name||'')).map(c=>({id:c.id,name:c.display_name}))[0];
 const writers=writerNames.map((w,i)=>{if(harshEdition&&['Bünyamin Tozar','Mustafa Çullu'].includes(w)){const target=roster.find(p=>String(p.name||'').toLocaleLowerCase('tr-TR').startsWith('ismail'));if(target){subjects[i]=target;return [w,`Bu hafta hakem İsmail'e özellikle dikkat etsin! Şimdiden uyarıyorum, en ufak temasta kendini yere bırakıp penaltı beklemesin. Halı sahada Oscar dağıtmıyoruz kardeşim, düdüğü hakem çalar, oyuncu değil!`];}}if(harshEdition&&w==='Serhat Sakın'){const target=roster.find(p=>/^Necati\b/i.test(name(p)))||subjects[i]||roster[0];if(target){subjects[i]=target;return [w,`Necati'yi bu hafta kadroya yazmışlar ama ben daha kalemle yazmam, kurşun kalemle yazarım! Geçen haftayı gördük. Pazartesi sahada görelim de ondan sonra konuşalım. Bu sefer son dakika haberi değil, son dakika golü bekliyoruz kardeşim!`];}}if(w==='Ahmet Çakmaz'&&new Date(match.match_date).getTime()>=Date.parse('2026-11-29T00:00:00+03:00')&&new Date(match.match_date).getTime()<Date.parse('2026-12-02T00:00:00+03:00')){const bedirhan=roster.find(p=>/^Bedirhan/i.test(name(p)));if(bedirhan){subjects[i]=bedirhan;return [w,writerComment(w,bedirhan,i)];}}return [w,writerComment(w,subjects[i]||null,i)];});
 // Kuliste, rekor/kilit/yazar bölümlerinde adı geçmeyen futbolcuları konuştur.
 const excluded=new Set([...mentioned,...subjects.map(p=>name(p).toLocaleLowerCase('tr-TR'))]);
 const fresh=roster.filter(p=>!excluded.has(name(p).toLocaleLowerCase('tr-TR')));
 const rotated=fresh.length?[...fresh.slice(seed%fresh.length),...fresh.slice(0,seed%fresh.length)]:[];
 const gossipPools=[["Kadroya bakınca Şampiyonlar Ligi, sahaya çıkınca pazartesi mesaisi.","Rakibin taktik tahtasına şimdiden geçmiş olsun.","Bize pres yapacaklarsa oksijen tüpü getirsinler.","Rakip skor tahminini silgiyle yazsın.","Onların kadrosu Excel'de güzel, maç çimde oynanıyor.","Rakip kaleye otobüs çekerse durağını da biz belirleriz.","Karşı tarafın özgüveni bizden önce sahaya çıkmış.","Rakip bizi hafife alsın, faturayı sonra keseriz.","Rakibin savunmasına fazla mesai yazılacak.","Onlar taktik çalışsın, biz gol sevincini çalıştık."],["Pas vermek ücretliyse parasını ben karşılayacağım.","Gol atınca herkes Messi, top kaybedince herkes emekli.","Takımda taktik çok, uygulayan yok.","Maçtan önce herkes Guardiola, sonra Allah'a emanet.","Savunmaya yardım edene prim teklif edeceğim.","Bizim pas trafiği Samsun trafiğinden karışık.","Koşu yoluna pas istiyorum, memleket yoluna atmayın.","Defansta kapıları açık unutmayalım.","Kaleciyi yalnız bırakmayalım, adamın da ailesi var.","Gol kaçıran çayları ısmarlasın."],["Kondisyonum iyi, ilk beş dakikadan sonrası hariç.","Bu hafta kaybedersek grubu sessize alacağım.","Gol atamazsam asist, o da olmazsa moral veririm.","Maçın adamı değil, adam gibi maç yapmak istiyorum.","Şutlarım kötü değil, kale yanlış yerde.","Son on dakikada ruhen soyunma odasındayım.","Bu hafta kondisyonu ekonomik modda kullanacağım.","Maç sonunda nefesim kalırsa röportaj veririm.","Üç gol hedefim var, hangi kaleye henüz belli değil.","Olmazsa güzel takım fotoğrafı çektiririz."],["Şutlara iniş izni vermeyelim, hedef kale.","Bu hafta paslar aktarmasız olsun.","Topu havaya diken arkadaş uçuş planı da doldursun.","Savunma pistini boş bırakmayalım.","Kondisyon alarmı çalınca kuleye haber verin.","Top kaybında acil durum ilan etmeyelim.","Rakibin hücumuna kalkış izni yok.","Kale önünde bekleme turuna gerek yok.","Pas trafiğini radar bile çözemiyor.","Maç sonunda rötarsız soyunma odasına geçelim."],["Bu hafta üç puan değil, üç çay garanti.","Direkten dönen topları da gol saydıralım.","Beni defansa yazan algoritmanın diplomasını merak ediyorum.","Herkes reytinginin hakkını verse Avrupa'daydık.","Galibiyet serisine başlayacağız, önce bir galibiyet lazım.","Hakemle değil topla uğraşsak kazanacağız.","İlk golü yersek ısınma golü sayalım.","Rakibin taktiğini çözemedim, bizimkini de zaten.","Maç öncesi favoriyiz, maç sonrası mağdur olmayalım.","Takımın eksiği transfer değil, oksijen tüpü."]];
 const ordered=[...leagueMatches].sort((a,b)=>new Date(a.match_date)-new Date(b.match_date)||String(a.id).localeCompare(String(b.id)));
 const edition=Math.max(0,ordered.findIndex(m=>String(m.id)===String(match.id)));
 const gossipCandidates=[...rotated,...roster.filter(p=>!rotated.includes(p))];
 const unique=gossipCandidates.filter((p,i)=>gossipCandidates.findIndex(q=>name(q)===name(p))===i);
 const stories=[], speakers=[];
 const first=unique[0];
 if(first){
  const rival=unique.find(p=>p.team!==first.team);
  const mate=unique.find(p=>p!==first&&p.team===first.team);
  const named=[(n)=>n+' maçtan önce çok iddialı. Skor tabelasına da aynı özgüvenle bakmasını bekliyorum.',(n)=>n+' beni tutacakmış. Kendisine şimdiden kolay gelsin.',(n)=>n+' taktik hazırlamış, umarım kullanım kılavuzunu da getirmiştir.'];
  const replies=[(n)=>n+' önce kendi kramponlarını bağlasın, sonra bizi düşünsün.',(n)=>n+' röportajı erken vermiş. Cevabı sahada alır.',(n)=>n+' için maç sonunda çay hazır, skoru da beraber okuruz.'];
  const mateJokes=[(n)=>n+' pas verirse bu hafta takvimde kırmızıyla işaretleyeceğim.',(n)=>n+' ile verkaç yapıyoruz, ver kısmı var kaç kısmını bekliyorum.',(n)=>n+' gol sevincini hazırlamış, bir de golü hazırlasa tamamdır.'];
  const pick=(pool,k)=>pool[(edition+k)%pool.length];
  const add=(p,q)=>{if(!p||speakers.includes(p))return;if(/^Talha\b/i.test(name(p))&&new Date(match.match_date).getTime()>=Date.parse('2026-11-29T00:00:00+03:00')&&new Date(match.match_date).getTime()<Date.parse('2026-12-02T00:00:00+03:00'))q='Rakibin taktiğini bilmiyorum ama bizim takımda herkes teknik direktör. Bir tek koşacak adam bulamıyoruz.';speakers.push(p);stories.push('<p><strong>'+esc(name(p))+'</strong>: “'+esc(q)+'”</p>');};
  if(edition%2===0&&rival){add(first,pick(named,0)(name(rival)));add(rival,pick(replies,0)(name(first)));}
  else {add(first,pick(gossipPools[0],0));if(mate)add(mate,pick(mateJokes,1)(name(first)));else if(rival)add(rival,pick(gossipPools[1],1));}
  for(const p of unique){if(speakers.length>=3)break;if(speakers.includes(p))continue;const st=streak(p),recent=st.results.slice(-5),wins=recent.filter(x=>x.outcome==='G').length;const q=edition%3===0&&recent.length?'Son '+recent.length+' maçta '+wins+' galibiyetim var. '+(wins<=1?'Galibiyet serisine başlamak için önce bir galibiyet lazım.':'Bu hafta da tabelayı boş bırakmayalım.'):pick(gossipPools[2+(edition%3)],speakers.length);add(p,q);}
 }
  if(harshEdition){const ismailIndex=speakers.findIndex(p=>String(p.name||'').toLocaleLowerCase('tr-TR').startsWith('ismail'));const emre=roster.find(p=>String(p.name||'').toLocaleLowerCase('tr-TR').startsWith('emre can kasar'));if(emre){const quote='<p><strong>'+esc(name(emre))+'</strong>: “Yunus abiyi geçene Deniz bedava! Yalnız ikisini de geçebilen olursa maç sonunda çayını ben ısmarlayacağım. Kafam rahat yani!”</p>';const emreIndex=speakers.findIndex(p=>String(p.id)===String(emre.id));if(ismailIndex>=0){stories[ismailIndex]=quote;speakers[ismailIndex]=emre;if(emreIndex>=0&&emreIndex!==ismailIndex){stories.splice(emreIndex,1);speakers.splice(emreIndex,1);}}else if(emreIndex>=0){stories[emreIndex]=quote;}else{const slot=Math.max(0,stories.length-1);stories[slot]=quote;speakers[slot]=emre;}}}
  if(harshEdition){const yusuf=roster.find(p=>/^(yusuf|ysf)(\s|\.|$)/i.test(String(p.name||'')));if(yusuf){const i=speakers.findIndex(p=>String(p.id)===String(yusuf.id));const quote='<p><strong>'+esc(name(yusuf))+'</strong>: “Ben buradayken Kırmızılar gol atmayı unutsun. Kaleye kadar gelirlerse de hatıra fotoğrafı çektirip dönerler!”</p>';if(i>=0)stories[i]=quote;else{const slot=speakers.findIndex(p=>!/^Emre/i.test(String(p?.name||'')));if(slot>=0){stories[slot]=quote;speakers[slot]=yusuf;}}}}
  const gossip=stories.length?stories.join(''):'<p>Bu haftanın kulislerinde taktik savaşları konuşuluyor; iki takım da kozlarını maç saatine saklıyor.</p>';
 const headline=complete?(Math.abs(avg(red)-avg(white))<1?'DENGELER BIÇAK SIRTI!':'SAHADA HESAPLAR KARIŞACAK!'):'SAHADA FIRTINA ÖNCESİ SESSİZLİK!';
 const newsSection=(title,body)=>'<section class="szf-preview-news-section"><div class="szf-news-kicker">'+title+'</div>'+body+'</section>';
 const subhead=(h)=>szfNewsTitle(h.toLocaleUpperCase('tr-TR'));
 const pickHeadline=(pool,i=0)=>pool[(Math.max(0,editionIndex)+i)%pool.length];
 const starHeadline=(p,i)=>{const n=name(p),st=streak(p),loss=lossStreak(p),g=p.id?Math.max(0,...playerEventCountsByMatch(p.id,'goal').values()):0;
  if(st.current>=2)return n+': '+pickHeadline(['Galibiyetin müdavimi','Kazanmaya alıştı','Seriyi bozmak yasak'],i);
  if(loss>=2)return n+': '+pickHeadline(['Bu zincir kırılacak mı?','Galibiyet hasreti ne zaman bitecek?'],i);
  if(g>=3)return n+': '+pickHeadline(['Savunmaya mesai var!','Filelerin korkulu rüyası'],i);
  return n+': '+pickHeadline(['Gözler onun üzerinde','Sürprize hazır olun','Söz şimdi sahada'],i);
 };
 const statHeadline=(note,i)=>{if(/ilk kez/i.test(note))return 'Eldivenler ilk sınavında!';if(/galibiyet serisi/i.test(note))return pickHeadline(['Galibiyetin aboneleri','Seri bozulacak mı?'],i);if(/yenilgi serisi/i.test(note))return 'Hasret sona erecek mi?';if(/sahalara dönüyor/i.test(note))return 'Sahalara dönüş bileti!';if(/rekor/i.test(note))return 'Rekorun tahtı sallanıyor!';return pickHeadline(['Tabelanın anlattıkları','Rakamlar konuşuyor'],i);};
 const editorialMurat=String(match.id)==='44e19438-5012-4879-a2a0-78cf7865c793'?roster.find(p=>String(p.id)==='ed6c37d5-da9c-49d6-9be8-c4bb06e8b7a4'):null;
 const editorialTalha=harshEdition?roster.find(p=>/^Talha\b/i.test(name(p))):null;
 const displayStars=harshEdition?[editorialMurat,editorialTalha,...stars.filter(p=>!/^Necati\b/i.test(name(p))&&String(p.id)!=='2a56dc03-3fbd-416d-9533-ff53e4331241'&&p!==editorialMurat&&p!==editorialTalha)].filter(Boolean).slice(0,3):stars;
 const starBody=displayStars.length?displayStars.map((p,i)=>subhead(starHeadline(p,i))+'<p>'+esc(editorialMurat&&p===editorialMurat?'Beyazların orta sahasında oyunun yönünü değiştirebilecek isimlerden biri. Top dağıtımı ve hücuma vereceği destek maçın kaderinde etkili olabilir.':editorialTalha&&p===editorialTalha?'Kırmızıların savunmasında kritik görev üstlenecek. Rakibin hücumlarını karşılaması ve doğru zamanda müdahaleleri maçın dengesini belirleyebilir.':starText(p,i))+'</p>').join(''):'<p>Kadro netleşince öne çıkan oyuncular belirlenecek.</p>';
 const oddsBody=complete?'<div class="szf-preview-odds"><b>🔴 %'+chance+'</b><b>⚪ %'+(100-chance)+'</b></div><div class="szf-preview-bar"><span style="width:'+chance+'%"></span></div><small>Oyuncu puanları ve son 5 maç formuna göre tahmin.</small>':'<p>Takımlar kesinleşince yüzdeler burada görünecek.</p>';
 const writerBody=writers.map(w=>'<p><strong>'+esc(w[0])+'</strong>: “'+esc(w[0]==='Rıdvan Dilim'&&new Date(match.match_date).getTime()>=Date.parse('2026-11-29T00:00:00+03:00')&&new Date(match.match_date).getTime()<Date.parse('2026-12-02T00:00:00+03:00')?'Bak kardeşim, bu maçta orta sahayı kazanan maçı da kazanır. Herkes gol atmanın peşinde ama birinin de takımın dengesini sağlaması lazım. Futbol sadece topla oynanmaz.':w[1])+'”</p>').join('');
 return '<article class="szf-news-paper szf-preview-edition"><header class="szf-news-topline"><span>SZF AIRPORT HALI SAHA</span><span>'+esc(matchDateText(match.match_date))+'</span></header><div class="szf-news-masthead">SZF <span>SPOR</span></div><div class="szf-news-slogan">SAHANIN NABZI · TAKIMLARIN GÜNDEMİ</div><div class="szf-news-strip">MAÇ ÖNÜ ÖZEL SAYISI</div><h1>'+esc(headline)+'</h1><p class="szf-news-deck">Haftanın karşılaşması yaklaşırken gözler oyuncuların formuna, rekorlara ve kulislerdeki atışmalara çevrildi.</p><div class="szf-news-columns">'+newsSection('⭐ KİLİT OYUNCULAR',starBody)+newsSection('📊 KAZANMA OLASILIĞI',subhead(complete?(Math.abs(chance-50)<=5?'Terazi şaşmıyor!':(chance>50?'Kırmızılar':'Beyazlar')+' bir adım önde!'):'Kadro bekleniyor')+oddsBody)+'</div><div class="szf-news-columns">'+(recordNotes.length?newsSection('📊 RAKAMLARIN DİLİ',recordNotes.map((note,i)=>subhead(statHeadline(note,i))+'<p>'+esc(note)+'</p>').join('')):'')+newsSection('🤫 KULİS · MİZAH',subhead(pickHeadline(['Düdük çalmadan ortam ısındı!','Maç başlamadan laf yarışı!','Sahadan önce mikrofonlar kızıştı!']))+gossip)+'</div><section class="szf-news-third">'+newsSection('✍️ KÖŞE YAZARLARI',writerBody)+'</section><div class="szf-news-bottom"><strong>MAÇ ÖNCESİ</strong><span>Son sözü sahadaki mücadele söyleyecek!</span></div><footer>SZF SPOR · MAÇ ÖNÜ ÖZEL SAYISI · İSTATİSTİKLER: RESMÎ MAÇ KAYITLARI</footer></article>';
}
/* v260 — Maç önü gazetesi, başka cihazda değiştirilen kadroyu da izler.
   Tamamlanmış maçların gazete arşivine müdahale edilmez. */
let szfPreviewRosterSyncAt=0,szfPreviewRosterSyncBusy=false;
async function szfSyncPreviewRoster(){
 if(szfPreviewRosterSyncBusy||!db||!user||view!=='home'||document.hidden)return;
 const upcoming=leagueMatches.some(m=>m.status==='open'&&new Date(m.match_date).getTime()>Date.now()&&(szfSavedEdition(m.id,'pre')||new Date(m.match_date).getTime()-Date.now()<=60*3600000));
 if(!upcoming)return;
 const now=Date.now();
 if(now-szfPreviewRosterSyncAt<15000)return;
 szfPreviewRosterSyncAt=now;szfPreviewRosterSyncBusy=true;
 try{
  const [participants,guests]=await Promise.all([
   db.from('szf_participants').select('*'),
   db.from('szf_guest_players_v53').select('*,szf_guest_match_ratings(overall)')
  ]);
  if(participants.error||guests.error)throw participants.error||guests.error;
  const before=JSON.stringify(weeklyPlayers.map(p=>[p.match_id,p.player_id,p.team_color]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))+
   JSON.stringify(extras.guests.map(g=>[g.id,g.match_id,g.display_name,g.team_color]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const after=JSON.stringify((participants.data||[]).map(p=>[p.match_id,p.player_id,p.team_color]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))+
   JSON.stringify((guests.data||[]).map(g=>[g.id,g.match_id,g.display_name,g.team_color]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
  if(before!==after){
   weeklyPlayers=participants.data||[];
   extras.guests=guests.data||[];
   if(view==='home')render();
  }
 }catch(err){console.warn('Maç önü kadro senkronizasyonu:',err);}
 finally{szfPreviewRosterSyncBusy=false;}
}
setInterval(szfSyncPreviewRoster,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)szfSyncPreviewRoster();});
window.addEventListener('focus',szfSyncPreviewRoster);
function renderHome(){
 if(authBooting)return `<section class="home-landing"><div class="home-next" role="status" aria-live="polite"><small>SZF AIRPORT HALI SAHA</small><h2>Oturum ve maç bilgileri yükleniyor…</h2><p class="soft">Kayıtlı hesabın kontrol ediliyor.</p></div></section>`;
 const playerCount=currentCards().length;
 const future=leagueMatches.filter(m=>m.status==='open'&&new Date(m.match_date).getTime()>Date.now()).sort((a,b)=>new Date(a.match_date)-new Date(b.match_date));
 const next=future[0];
 const preview=next&&(szfSavedEdition(next.id,'pre')||Date.now()>=new Date(next.match_date).getTime()-60*3600000)?next:null;
 return `<section class="home-landing">${next?homeNextMatchCard(next):`<div class="home-next"><small>SIRADAKİ MAÇ</small><h2>Henüz planlanmış maç yok</h2></div>`}${preview?szfHomePaperPreview(szfPreviewPaper(preview),preview.id,'pre'):''}<div class="szf-ball-plane-strip" role="img" aria-label="Futbol topu ilerlerken yeşil bir uçağa dönüşüyor">
 <svg viewBox="0 0 640 100" class="szf-ball-plane-svg" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
 <defs><linearGradient id="szf-plane-v133" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#e3ffd1"/><stop offset="1" stop-color="#9cf456"/></linearGradient></defs>
 <path d="M18 78 H622" stroke="#b9f46d" stroke-width="1" opacity=".13"/>
 <g class="szf-v133-ball"><circle r="16" fill="#f4fff0" stroke="#0a1c13" stroke-width="1.5"/><path d="M0-9L9-3L6 8H-6L-9-3Z" fill="#0b1f15"/><path d="M0-16V-9M15-6L9-3M9 13L6 8M-9 13L-6 8M-15-6L-9-3" stroke="#0b1f15" stroke-width="2.8"/></g>
 <g class="szf-v133-plane"><path d="M-79 -6 L-57 -9 L-66 -36 L-50 -36 L-22 -12 L10 -11 L-8 -60 L11 -60 L39 -11 L68 -9 Q87 -7 91 0 Q87 7 68 9 L39 11 L11 60 L-8 60 L10 11 L-22 12 L-50 36 L-66 36 L-57 9 L-79 6 Z" fill="url(#szf-plane-v133)" stroke="#e4ffd6" stroke-width="2.5" stroke-linejoin="round"/></g>
 </svg></div>
 ${leagueMatches.filter(m=>{const start=new Date(m.match_date).getTime(),v=mvpStates[String(m.id)];return v?.finished&&Date.now()>=new Date(v.deadline||start+90000000).getTime()&&Date.now()<new Date(v.deadline||start+90000000).getTime()+86400000;}).slice(0,1).map(m=>{
 const v=mvpStates[String(m.id)];const winners=(v.winners||[]);const winnerCards=winners.map(id=>{const key=String(id);const c=key.startsWith('p:')?currentCards().find(x=>String(x.id)===key.slice(2)):linkedCard(extras.guests.find(g=>String(g.id)===key.slice(2))||{});if(c)return `<div class="szf-mvp-winning-card">${cardHTML(c)}</div>`;const guest=extras.guests.find(g=>String(g.id)===key.slice(2));return `<div class="szf-mvp-guest-winner">🏆 ${esc(formatPersonName(guest?.display_name||'Misafir oyuncu'))}</div>`;}).join('');
 const tally=(v.totals||[]).map(x=>{const id=String(x.target);const name=id.startsWith('g:')?guestDisplayName(extras.guests.find(g=>String(g.id)===id.slice(2))||{display_name:'Misafir oyuncu'}):currentCards().find(c=>String(c.id)===id.replace(/^p:/,''))?.display_name||'Oyuncu';return `${esc(formatPersonName(name))}: ${Number(x.votes)} oy`;}).join(' · ');
 return `<section class="szf-home-mvp szf-mvp-result"><h2>🏆 MAÇIN ADAMI</h2><p>${esc(m.title||'Haftalık Maç')} · ${esc(matchDateText(m.match_date))}</p><div class="szf-mvp-winning-cards">${winnerCards||'<strong>Oy kullanılmadı</strong>'}</div><p class="soft">Toplam ${Number(v.vote_count||0)} oy · Kazananın aldığı ${Number(v.winning_votes||0)} oy</p>${tally?`<p class="soft">${tally}</p>`:''}</section>`;
 }).join('')}
 ${leagueMatches.filter(m=>new Date(m.match_date).getTime()<=Date.now()&&mvpStates[String(m.id)]?.open).map(m=>{
  const v=mvpStates[String(m.id)];const people=weeklyPlayers.filter(p=>String(p.match_id)===String(m.id));const guests=extras.guests.filter(g=>String(g.match_id)===String(m.id));
  const localEligible=people.some(x=>String(x.player_id)===String(user?.id))||guests.some(g=>String(g.linked_user_id)===String(user?.id));
  const opts=[...people.map(x=>({key:'p:'+x.player_id,name:currentCards().find(p=>String(p.id)===String(x.player_id))?.display_name||'Oyuncu'})),...guests.filter(g=>!g.linked_user_id||!people.some(p=>String(p.player_id)===String(g.linked_user_id))).map(g=>({key:'g:'+g.id,name:guestDisplayName(g)}))].filter(x=>x.key!=='p:'+user?.id&&!guests.some(g=>x.key==='g:'+g.id&&String(g.linked_user_id)===String(user?.id)));
  return `<section class="szf-home-mvp"><h2>🏆 Maçın Adamını Seç</h2><p>${esc(m.title||'Haftalık Maç')} · ${esc(matchDateText(m.match_date))} · Adayların oy dağılımı gizlidir.</p>${szfMvpCountdownMarkup(v.deadline,m.id)}<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;margin:8px 0;border:1px solid currentColor;border-radius:10px"><span>Kullanılan oy sayısı</span><strong data-mvp-live-count="${attrs(m.id)}" aria-live="polite">${Number(v.vote_count||0)}/${v.eligible_count??14}</strong></div>${szfMvpPendingMarkup(v,m.id)}<p class="szf-v200-mvp-prize"><span>✦ MVP ÖDÜLÜ</span> Oylama sona erdiğinde Maçın Adamı seçilen oyuncunun tüm özelliklerine <b>+1 güç bonusu</b> eklenir (sonraki 5 oynanan maç boyunca geçerli, toplam en fazla +3).</p>${v.voted?'<strong>Oyun kaydedildi.</strong>':(v.eligible||localEligible)?`<div class="szf-mvp-options">${opts.map(x=>`<label class="szf-mvp-option"><input type="radio" name="mvp-${attrs(m.id)}" value="${attrs(x.key)}"><span>${esc(formatPersonName(x.name))}</span></label>`).join('')}</div><button class="btn lime" data-mvp="${attrs(m.id)}">Oyumu Onayla</button>`:'<p class="soft">Yalnızca maçın katılımcıları oy verebilir.</p>'}</section>`;
 }).join('')}
 ${leagueMatches.map(m=>szfWeeklyAwardsMarkup(m,true)).join('')}
 ${szfLatestNewspaperHome()}
 
 <h2 class="home-shortcuts-title">Hızlı erişim</h2><div class="home-shortcuts"><button data-home-nav="players">◈ <strong>Oyuncu Kartları</strong><span>Tüm oyuncuları gör</span></button><button data-home-nav="matches">⚽ <strong>Maçlar</strong><span>Katıl veya oyuncu ekle</span></button><button data-home-nav="ranking">▥ <strong>Sıralama</strong><span>Oyuncu puanlarını incele</span></button></div>
 <div class="home-summary" aria-label="Genel sayılar"><div><small>OYUNCU KARTLARI</small><strong>${playerCount}</strong><span>Kayıtlı oyuncu</span></div><div><small>MAÇLAR</small><strong>${leagueMatches.length}</strong><span>Toplam maç</span></div></div></section>`;
}
function renderPlayers(){
 const arr=sortPlayerCards(currentCards().filter(c=>c.display_name.toLocaleLowerCase('tr').includes(search.toLocaleLowerCase('tr')) || (posName[c.position]||'').toLocaleLowerCase('tr').includes(search.toLocaleLowerCase('tr'))));
 return sectionHead('Oyuncu kartları','EA FC tarzı kartlar · Bronz / Gümüş / Altın / ICON',`<div class="control-row"><input id="playerSearch" placeholder="Oyuncu ara..." value="${attrs(search)}" autocomplete="off"/>${sortMenu("player",playerSort)}</div>`)
 + (!configured?`<p class="soft">Bunlar sadece tasarımı göstermek için hazırlanmış <b>örnek kartlardır</b>. Supabase bağlanınca gerçek oyuncular listelenir.</p>`:'')
 + (configured&&!user?`<div class="empty"><b>Oyuncu kartlarını görmek için giriş yap.</b><br>E-posta adresin ve şifrenle giriş yap.<p><button class="btn lime" data-login="1">Giriş yap / Kayıt ol</button></p></div>`:
 arr.length?`<div class="players-grid">${arr.map(c=>`<div class="player-tile">${cardHTML(c,true)}<div class="tile-under"><strong>${esc(formatPersonName(c.display_name))}</strong><button data-player="${attrs(c.id)}">Kartı aç →</button></div></div>`).join('')}</div>`:
 `<div class="empty"><b>Henüz onaylı oyuncu bulunamadı.</b><br>Oyuncular profillerini tamamladığında burada görünecek.</div>`);
}
const sortOptions={player:[['rating_desc','Genel puan'],['name_asc','İsim'],['position','Mevki'],['hiz','Hız'],['sut','Şut'],['pas','Pas'],['dripling','Dribling'],['defans','Savunma'],['dayaniklilik','Kondisyon']],ranking:[['rating_desc','Genel puan'],['name_asc','İsim'],['position','Mevki'],['hiz','Hız'],['sut','Şut'],['pas','Pas'],['dripling','Dribling'],['defans','Savunma'],['dayaniklilik','Kondisyon']]};
function sortMenu(kind,value){
 const opts=sortOptions[kind];const active=opts.find(x=>x[0]===value)||opts[0];
 return `<details class="szf-sort-dropdown"><summary aria-label="Sıralama seçeneklerini aç">${esc(active[1])} <span>▾</span></summary><div class="szf-sort-menu" role="group" aria-label="Sıralama seçenekleri"><div class="szf-sort-title">Sıralama ölçütü</div>${opts.map(([key,label])=>`<button type="button" data-sort-kind="${kind}" data-sort-value="${key}" class="${value===key?'selected':''}">${esc(label)}${value===key?' ✓':''}</button>`).join('')}</div></details>`;
}
// Bir hesaba bağlanmış misafir, eski maçta da aynı oyuncudur.
// Maç başına tek kayıt sayılır; normal katılım ve misafir kaydı çakışabilir.
// Birleştirilmiş oyuncu kimliği: kayıtlı hesabı olan eski misafir hiçbir ekranda misafir değildir.
function linkedPlayerId(g){return g?.linked_user_id||g?.linked_player_id||null;}
function linkedCard(g){const id=linkedPlayerId(g);return id?currentCards().find(c=>String(c.id)===String(id)):null;}
function guestDisplayName(g){return linkedCard(g)?.display_name||g.display_name;}
function playerIdentityKey(p){return p.is_guest?String(linkedPlayerId(p)||'guest:'+p.id):String(p.player_id||p.id);}
function playerMatchEntries(playerId){
 const id=String(playerId),entries=new Map();
 for(const p of weeklyPlayers){
  if(String(p.player_id)!==id)continue;
  entries.set(String(p.match_id),{match_id:p.match_id,team_color:p.team_color});
 }
 for(const g of extras.guests){
  if(String(linkedPlayerId(g)||'')!==id)continue;
  const key=String(g.match_id),prior=entries.get(key);
  // Geçmişteki misafir takımını koru; aynı maç iki kere sayılmasın.
  if(!prior||!['red','white'].includes(prior.team_color))
   entries.set(key,{match_id:g.match_id,team_color:g.team_color});
 }
 return [...entries.values()];
}
function playerWinStats(playerId){
 const finished=new Map(leagueMatches.filter(m=>m.status==='completed').map(m=>[String(m.id),m]));
 let wins=0,played=0;
 for(const entry of playerMatchEntries(playerId)){
  const match=finished.get(String(entry.match_id));if(!match)continue;
  const red=match.red_score,white=match.white_score;
  const validScores=red!==null&&red!==undefined&&red!==''&&white!==null&&white!==undefined&&white!==''&&Number.isFinite(Number(red))&&Number.isFinite(Number(white));
  const actualResult=validScores?(Number(red)>Number(white)?'red':Number(red)<Number(white)?'white':'draw'):match.result;
  // Katılım takım rengi eksik de olsa maç sayılır; galibiyet yalnızca belli takıma yazılır.
  played++;if(['red','white'].includes(entry.team_color)&&actualResult===entry.team_color)wins++;
 }
 return {wins,played,pct:played?100*wins/played:0};
}
function renderRanking(){
 const order={KL:0,DEF:1,ORT:2,FOR:3};
 const arr=[...currentCards()].sort((a,b)=>{
  if(rankingSort==='position'){
   const delta=(order[a.position]??99)-(order[b.position]??99);
   if(delta)return delta;
  }
  const byName=String(a.display_name).localeCompare(String(b.display_name),'tr');
  if(rankingSort==='name_asc')return byName;
  if(['sut','pas','dripling','defans','dayaniklilik','hiz'].includes(rankingSort))return ability(b,rankingSort)-ability(a,rankingSort) || Number(b.overall_rating||0)-Number(a.overall_rating||0) || byName;
  return Number(b.overall_rating||0)-Number(a.overall_rating||0) || byName;
 });
 const picker=`<div class="ranking-picker">${sortMenu("ranking",rankingSort)}</div>`;

 const activeCol = rankingSort==='rating_desc' ? 'rating' : rankingSort==='name_asc' ? 'name' : rankingSort==='position' ? 'position' : rankingSort;
 const h = (label,key='') => `<th class="${activeCol===key?'active-col':''}">${label}</th>`;
 return sectionHead('Oyuncu sıralaması','Genel puan, mevki ve özelliklere göre sıralama',picker)

 + (rankingSort==='position'?'<p class="soft">Mevki önceliği: Kaleci → Defans → Orta saha → Forvet. Her mevkide yüksek rating önce gelir; eşitlikte isim A–Z sıralanır. Asıl mevki esas alınır.</p>':'')
 +(!configured?'<p class="soft">Örnek veriler gösteriliyor.</p>':'')
 +(arr.length?`<div class="table-wrap"><table><thead><tr><th>#</th>${h('OYUNCU','name')}${h('MEVKİ','position')}${h('RATING','rating')}${h('HIZ','hiz')}${h('ŞUT','sut')}${h('PAS','pas')}${h('DRİ','dripling')}${h('DEF','defans')}${h('KON','dayaniklilik')}</tr></thead><tbody>${arr.map((p,i)=>`<tr><td class="rank">${i+1}</td><td class="${activeCol==='name'?'active-col':''}">${esc(formatPersonName(p.display_name))}</td><td class="${activeCol==='position'?'active-col':''}">${esc(posName[p.position]||p.position)}</td><td class="${activeCol==='rating'?'active-col accent':'accent'}">${publicRating(p)}</td>${features.map(([key])=>`<td class="${activeCol===key?'active-col':''}">${publicAbility(p,key)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:'<div class="empty">Henüz onaylı oyuncu yok.</div>');
}
let selectedStatsTab='wins';
let szfDuelLeft='',szfDuelRight='';
let statsSortMode={goals:'total',assists:'total'};

function szfStatisticsRecords(){
 const matches=leagueMatches.filter(m=>m.status==='completed').sort((a,b)=>new Date(a.match_date)-new Date(b.match_date));
 const cards=currentCards(),matchById=new Map(matches.map(m=>[String(m.id),m]));
 const records=[];
 const add=(title,unit,entries,minValue=1)=>{
  if(!entries.length)return;
  const max=Math.max(...entries.map(e=>e.value));
  if(!Number.isFinite(max)||max<minValue)return;
  const grouped=new Map();
  for(const e of entries.filter(e=>e.value===max)){
   const key=String(e.name).trim().toLocaleLowerCase('tr-TR');
   if(!grouped.has(key))grouped.set(key,{name:e.name,dates:[],breakdowns:[]});
   if(e.breakdown)grouped.get(key).breakdowns.push(e.breakdown);
   if(e.dates)grouped.get(key).dates.push(...e.dates);
   else if(e.date)grouped.get(key).dates.push(e.date);
  }
  records.push({title,value:max,unit,holders:[...grouped.values()].map(h=>({...h,dates:[...new Set(h.dates.filter(Boolean).map(d=>matchDateText(d)))]}))});
 };
 const goals=new Map(),assists=new Map();
 for(const c of cards){
  goals.set(String(c.id),playerEventCountsByMatch(c.id,'goal'));
  assists.set(String(c.id),playerEventCountsByMatch(c.id,'assist'));
 }
 for(const [kind,title,tallies] of [['goal','⚽ Bir maçta en çok gol',goals],['assist','🎯 Bir maçta en çok asist',assists]]){
  const entries=[];
  for(const c of cards)for(const [mid,value] of tallies.get(String(c.id))){
   const m=matchById.get(String(mid));
   if(m)entries.push({name:c.display_name,value,date:m.match_date});
  }
  add(title,kind==='goal'?'gol':'asist',entries);
 }
 const contributions=[];
 for(const c of cards){
  const g=goals.get(String(c.id)),a=assists.get(String(c.id));
  for(const mid of new Set([...g.keys(),...a.keys()])){
   const m=matchById.get(String(mid));
   if(m)contributions.push({name:c.display_name,value:(g.get(mid)||0)+(a.get(mid)||0),date:m.match_date,breakdown:(g.get(mid)||0)+' gol, '+(a.get(mid)||0)+' asist'});
  }
 }
 add('🚀 Bir maçta en çok gol katkısı','katkı',contributions);
 const contributionRecord=records[records.length-1];
 if(contributionRecord?.title==='🚀 Bir maçta en çok gol katkısı'){
  const allBreakdowns=[...new Set(contributionRecord.holders.flatMap(h=>h.breakdowns))];
  if(allBreakdowns.length===1)contributionRecord.detail=allBreakdowns[0];
 }
 const winStreaks=[],lossStreaks=[];
 for(const c of cards){
  let winDates=[],lossDates=[];
  for(const res of playerStreakData(c.id).results){
   winDates=res.outcome==='G'?[...winDates,res.date]:[];
   lossDates=res.outcome==='M'?[...lossDates,res.date]:[];
   if(winDates.length)winStreaks.push({name:c.display_name,value:winDates.length,dates:[...winDates]});
   if(lossDates.length)lossStreaks.push({name:c.display_name,value:lossDates.length,dates:[...lossDates]});
  }
 }
 const mvps=[];
 for(const c of cards){
  const dates=[];
  for(const m of matches){
   const state=mvpStates[String(m.id)];
   if(!state?.finished||!Array.isArray(state.winners))continue;
   const won=state.winners.some(w=>{
    const key=String(typeof w==='object'&&w!==null?(w.target||w.id||w.player_id||''):w);
    if(key==='p:'+String(c.id)||key===String(c.id))return true;
    if(key.startsWith('g:')){
     const guest=extras.guests.find(g=>String(g.match_id)===String(m.id)&&String(g.id)===key.slice(2));
     return String(linkedPlayerId(guest)||'')===String(c.id);
    }
    return key.toLocaleLowerCase('tr-TR')===String(c.display_name).toLocaleLowerCase('tr-TR');
   });
   if(won)dates.push(m.match_date);
  }
  if(dates.length>=2)mvps.push({name:c.display_name,value:dates.length,dates});
 }
 add('🌟 En çok Maçın Adamı','kez',mvps,2);
 add('🔥 En uzun galibiyet serisi','maç',winStreaks);
 add('💀 En uzun mağlubiyet serisi','maç',lossStreaks);
 const appearances=[],goalStreaks=[],assistStreaks=[];
 for(const c of cards){
  const playedIds=new Set(playerMatchEntries(c.id).map(e=>String(e.match_id)));
  const played=matches.filter(m=>playedIds.has(String(m.id)));
  if(played.length)appearances.push({name:c.display_name,value:played.length,dates:played.map(m=>m.match_date)});
  for(const [tally,streaks] of [[goals.get(String(c.id)),goalStreaks],[assists.get(String(c.id)),assistStreaks]]){
   let dates=[];
   for(const m of played){
    if((tally.get(String(m.id))||0)>0){
     dates.push(m.match_date);
     streaks.push({name:c.display_name,value:dates.length,dates:[...dates]});
    }else dates=[];
   }
  }
 }
 add('⚽ En uzun gol atma serisi','maç',goalStreaks,2);
 add('🎯 En uzun asist yapma serisi','maç',assistStreaks,2);
 add('🏟️ Sahanın Müdavimi','maç',appearances);
 const attendanceRecord=records.find(r=>r.title==='🏟️ Sahanın Müdavimi');
 if(attendanceRecord)attendanceRecord.description='En fazla tamamlanmış maçta forma giyen oyuncu.';

 const roster=new Map();
 for(const c of cards)for(const e of playerMatchEntries(c.id)){
  const m=matchById.get(String(e.match_id));
  if(!m||!['red','white'].includes(e.team_color))continue;
  const key=String(m.id)+'|'+e.team_color;
  if(!roster.has(key))roster.set(key,new Map());
  roster.get(key).set(String(c.id),c);
 }
 const pairs=new Map();
 for(const m of matches)for(const color of ['red','white']){
  const players=[...(roster.get(String(m.id)+'|'+color)?.values()||[])];
  const red=m.red_score,white=m.white_score;
  const valid=red!=null&&red!==''&&white!=null&&white!==''&&Number.isFinite(Number(red))&&Number.isFinite(Number(white));
  const result=valid?(Number(red)>Number(white)?'red':Number(red)<Number(white)?'white':'draw'):m.result;
  if(!['red','white','draw'].includes(result))continue;
  for(let i=0;i<players.length;i++)for(let j=i+1;j<players.length;j++){
   const duo=[players[i],players[j]].sort((a,b)=>String(a.id).localeCompare(String(b.id)));
   const key=duo.map(c=>c.id).join('|');
   if(!pairs.has(key))pairs.set(key,{name:duo.map(c=>formatPersonName(c.display_name)).join(' & '),played:0,wins:0,dates:[],matchIds:new Set(),assists:0,outcomes:[],assistByMatch:new Map()});
   const p=pairs.get(key);p.played++;p.matchIds.add(String(m.id));if(result===color)p.wins++;p.dates.push(m.match_date);p.outcomes.push({date:matchDateText(m.match_date),result:result===color?'G':result==='draw'?'B':'M'});
  }
 }
 const eligible=[...pairs.values()].filter(p=>p.played>=3);
 if(eligible.length){
  const draws=p=>p.outcomes.filter(o=>o.result==='B').length;
  const compareSuccess=(a,b)=>b.wins*a.played-a.wins*b.played||draws(b)*a.played-draws(a)*b.played;
  const best=[...eligible].sort(compareSuccess)[0];
  add('🤝 En başarılı ikili','%',eligible.filter(p=>compareSuccess(p,best)===0).map(p=>({name:p.name,value:100*best.wins/best.played,dates:p.dates})));
  const successRecord=records.find(r=>r.title==='🤝 En başarılı ikili');
  if(successRecord)successRecord.description='Galibiyet oranı eşitse beraberlik oranı daha yüksek olan ikili öndedir.';
 }
 if(eligible.length){
  const losses=p=>p.outcomes.filter(o=>o.result==='M').length;
  const draws=p=>p.outcomes.filter(o=>o.result==='B').length;
  const compareFailure=(a,b)=>losses(b)*a.played-losses(a)*b.played||draws(b)*a.played-draws(a)*b.played;
  const worst=[...eligible].sort(compareFailure)[0];
  const holders=eligible.filter(p=>compareFailure(p,worst)===0).map(p=>({name:p.name,dates:[...new Set(p.dates.map(d=>matchDateText(d)))]}));
  records.push({title:'💔 En başarısız ikili',value:100*losses(worst)/worst.played,unit:'%',holders,description:'Mağlubiyet oranı en yüksek ikili. Eşitlikte beraberlik oranı yüksek olan ikili öndedir.'});
 }
 for(const record of records.filter(r=>['🤝 En başarılı ikili','💔 En başarısız ikili'].includes(r.title)))for(const holder of record.holders){holder.outcomes=eligible.find(p=>p.name===holder.name)?.outcomes||[];}
 for(const record of records.filter(r=>['🔥 En uzun galibiyet serisi','💀 En uzun mağlubiyet serisi'].includes(r.title)))for(const holder of record.holders){const c=cards.find(c=>c.display_name===holder.name);if(!c)continue;const results=playerStreakData(c.id).results;holder.outcomes=results.filter(res=>holder.dates.includes(matchDateText(res.date))&&['G','M','B'].includes(res.outcome)&&(record.title!=='🔥 En uzun galibiyet serisi'||res.outcome==='G')&&(record.title!=='💀 En uzun mağlubiyet serisi'||res.outcome==='M')).map(res=>({date:matchDateText(res.date),result:res.outcome}));}
 const eventPlayer=e=>String(e.player_id||linkedPlayerId(extras.guests.find(g=>String(g.id)===String(e.guest_id))||{})||'');
 const goalEvents=new Map(extras.events.filter(e=>e.kind==='goal').map(e=>[String(e.id),e]));
 const countedGoals=new Set();
 for(const a of extras.events.filter(e=>e.kind==='assist')){
  const g=goalEvents.get(String(a.goal_event_id||''));
  if(!g||String(g.match_id)!==String(a.match_id)||countedGoals.has(String(g.id)))continue;
  const x=eventPlayer(a),y=eventPlayer(g);
  if(!x||!y||x===y)continue;
  const p=pairs.get([x,y].sort((a,b)=>a.localeCompare(b)).join('|'));
  if(!p||!p.matchIds.has(String(a.match_id)))continue;
  p.assists++;p.assistByMatch.set(String(a.match_id),(p.assistByMatch.get(String(a.match_id))||0)+1);countedGoals.add(String(g.id));
 }
 add('⚡ Sihirli İkili','asist/maç',eligible.map(p=>({name:p.name,value:p.assists/p.played,dates:p.dates})),Number.MIN_VALUE);
 const magic=records[records.length-1];
 if(magic?.title==='⚡ Sihirli İkili'){magic.description='En az 3 maç aynı takımda oynayan ikililer arasında maç başına birbirine en çok asist yapan ikili.';for(const h of magic.holders){const p=[...pairs.values()].find(p=>p.name===h.name);if(p)h.assistMatches=[...p.matchIds].map(id=>({date:matchDateText(matchById.get(id).match_date),count:p.assistByMatch.get(id)||0}));}}
 const totalGoals=matches.filter(m=>m.red_score!=null&&m.white_score!=null&&Number.isFinite(Number(m.red_score))&&Number.isFinite(Number(m.white_score))).map(m=>({name:'Kırmızı '+m.red_score+' – '+m.white_score+' Beyaz',value:Number(m.red_score)+Number(m.white_score),date:m.match_date}));
 add('🥅 En gollü karşılaşma','gol',totalGoals);
 if(!records.length)return '<p class="soft">Henüz hesaplanabilecek tamamlanmış maç kaydı bulunmuyor.</p>';
 return '<p class="soft">Rekor sahibine dokunarak tarihleri görebilirsiniz.</p><div class="szf-record-list">'+records.map(r=>'<article class="szf-record-entry"><div class="szf-record-emblem" aria-hidden="true">'+esc(r.title.split(' ')[0])+'</div><div class="szf-record-heading"><strong>'+esc(r.title.split(' ').slice(1).join(' '))+'</strong></div><div class="szf-record-holders">'+r.holders.map(h=>'<details class="szf-record-holder"><summary><b>'+esc(formatPersonName(h.name))+'</b><span class="szf-record-chevron">⌄</span></summary><div class="szf-record-dates">'+(h.assistMatches?.length?h.assistMatches.map(o=>'<div class="szf-record-match-result">'+esc(o.date)+' <b style="color:#e8c36a">'+o.count+' asist</b></div>').join(''):h.outcomes?.length?h.outcomes.map(o=>'<div class="szf-record-match-result">'+esc(o.date)+' <b class="szf-record-result-'+o.result+'">'+o.result+'</b></div>').join(''):h.dates.length?h.dates.map((d,i)=>'<div>'+esc(d)+(r.title==='🚀 Bir maçta en çok gol katkısı'&&!r.detail&&h.breakdowns[i]?' ('+esc(h.breakdowns[i])+')':'')+'</div>').join(''):'Tarih bilgisi bulunamadı.')+'</div></details>').join('')+'</div><div class="szf-record-score"><b>'+Number(r.value.toFixed(2)).toLocaleString('tr-TR')+'</b><small>'+esc(r.unit)+'</small></div>'+(r.detail?'<div class="szf-record-description">'+esc(r.detail)+'</div>':'')+(r.description?'<div class="szf-record-description">'+esc(r.description)+'</div>':'')+'</article>').join('')+'</div>';
}

function szfGoldenGlove(){
 const totals=new Map();
 const cards=currentCards();
 for(const match of leagueMatches.filter(m=>m.status==='completed')){
  for(const color of ['red','white']){
   const conceded=color==='red'?match.white_score:match.red_score;
   if(conceded==null||conceded===''||!Number.isFinite(Number(conceded)))continue;
   const roster=[
    ...weeklyPlayers.filter(p=>String(p.match_id)===String(match.id)&&p.team_color===color).map(p=>{const c=cards.find(c=>String(c.id)===String(p.player_id))||publicProfiles.find(c=>String(c.id)===String(p.player_id));return {id:String(p.player_id),name:c?.display_name||'Oyuncu',position:c?.position||'ORT',secondary_position:c?.secondary_position||''}}),
    ...extras.guests.filter(g=>String(g.match_id)===String(match.id)&&g.team_color===color&&!weeklyPlayers.some(p=>String(p.match_id)===String(match.id)&&String(p.player_id)===String(linkedPlayerId(g)))).map(g=>{const c=linkedCard(g);return {id:String(linkedPlayerId(g)||'guest:'+g.id),name:c?.display_name||guestDisplayName(g),position:c?.position||g.position||'ORT',secondary_position:c?.secondary_position||g.secondary_position||''}})
   ];
   if(roster.length!==7)continue;
   const keeper=pitchFormation(roster).find(p=>p.assigned_role==='KL');
   if(!keeper)continue;
   const key=String(keeper.id);
   if(!totals.has(key))totals.set(key,{name:keeper.name,played:0,conceded:0});
   const row=totals.get(key);row.played++;row.conceded+=Number(conceded);
  }
 }
 const ranked=[...totals.values()].sort((a,b)=>a.conceded/a.played-b.conceded/b.played||b.played-a.played||a.name.localeCompare(b.name,'tr'));
 return '<p class="soft">Maç başı daha az yiyen üsttedir.</p>'+(ranked.length?'<div class="table-wrap"><table><thead><tr><th>#</th><th>KALECİ</th><th>MAÇ</th><th>YENİLEN GOL</th><th>MAÇ BAŞINA</th></tr></thead><tbody>'+ranked.map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(formatPersonName(x.name))+'</td><td>'+x.played+'</td><td>'+x.conceded+'</td><td class="accent">'+(x.conceded/x.played).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+'</td></tr>').join('')+'</tbody></table></div>':'<p class="empty">Kaleci hesaplanabilecek tamamlanmış maç bulunamadı.</p>');
}
function szfPlayerDuel(){
 const players=[...currentCards()].sort((a,b)=>String(a.display_name).localeCompare(String(b.display_name),'tr'));
 if(!players.length)return '<p class="empty">Karşılaştırılacak oyuncu bulunamadı.</p>';
 const ids=new Set(players.map(p=>String(p.id)));
 const myPlayer=players.find(p=>String(p.id)===String(user?.id));
 if(myPlayer&&!szfProfileDuel)szfDuelLeft=String(myPlayer.id);
 else if(!ids.has(String(szfDuelLeft)))szfDuelLeft='';
 if(!ids.has(String(szfDuelRight))||szfDuelRight===szfDuelLeft)szfDuelRight='';
 const optionList=chosen=>'<option value="">Oyuncu seç</option>'+players.map(p=>'<option value="'+attrs(p.id)+'" '+(String(p.id)===String(chosen)?'selected':'')+'>'+esc(formatPersonName(p.display_name))+'</option>').join('');
 const first=players.find(p=>String(p.id)===szfDuelLeft),second=players.find(p=>String(p.id)===szfDuelRight);
 const select='<div class="szf-duel-pickers"><label>Oyuncu 1<select class="text-input" data-szf-duel="left" '+(myPlayer&&!szfProfileDuel?'disabled':'')+'>'+optionList(szfDuelLeft)+'</select></label><span class="szf-duel-vs">VS</span><label>Oyuncu 2<select class="text-input" data-szf-duel="right">'+optionList(szfDuelRight)+'</select></label></div>';
 if(!first||!second||String(first.id)===String(second.id))return select+'<p class="soft">Karşılaştırmak için iki farklı oyuncu seç.</p>';
 const finished=new Map(leagueMatches.filter(m=>m.status==='completed').map(m=>[String(m.id),m]));
 const entryA=new Map(playerMatchEntries(first.id).filter(e=>finished.has(String(e.match_id))).map(e=>[String(e.match_id),e]));
 const entryB=new Map(playerMatchEntries(second.id).filter(e=>finished.has(String(e.match_id))).map(e=>[String(e.match_id),e]));
 const stats=p=>{
  const w=playerWinStats(p.id);
  const goals=[...playerEventCountsByMatch(p.id,'goal').values()].reduce((a,b)=>a+b,0);
  const assists=[...playerEventCountsByMatch(p.id,'assist').values()].reduce((a,b)=>a+b,0);
  const mvp= [...finished.values()].filter(m=>{
   const st=mvpStates[String(m.id)];
   return st?.finished&&Array.isArray(st.winners)&&st.winners.some(x=>{const k=String(typeof x==='object'&&x!==null?(x.target||x.id||x.player_id||''):x);return k==='p:'+p.id||k===String(p.id)||k.toLocaleLowerCase('tr-TR')===String(p.display_name).toLocaleLowerCase('tr-TR')});
  }).length;
  return {played:w.played,wins:w.wins,pct:w.pct,goals,assists,mvp};
 };
 const a=stats(first),b=stats(second);
 const fmt=(n,percent=false)=>percent?n.toLocaleString('tr-TR',{maximumFractionDigits:1})+'%':String(n);
 const lines=[['Oynanan maç','played'],['Galibiyet','wins'],['Galibiyet yüzdesi','pct'],['Gol','goals'],['Asist','assists'],['Gol katkısı','contributions'],['Maçın Adamı','mvp']];
 a.contributions=a.goals+a.assists;b.contributions=b.goals+b.assists;
 const rows=lines.map(([label,key])=>'<tr><td class="'+(a[key]>b[key]?'accent':'')+'">'+fmt(a[key],key==='pct')+'</td><th>'+label+'</th><td class="'+(b[key]>a[key]?'accent':'')+'">'+fmt(b[key],key==='pct')+'</td></tr>').join('');
 let against=0,firstWins=0,secondWins=0,draws=0,together=0,togetherWins=0,togetherDraws=0,togetherLosses=0;
 for(const [mid,e] of entryA){
  const other=entryB.get(mid);if(!other)continue;
  if(!['red','white'].includes(e.team_color)||!['red','white'].includes(other.team_color))continue;
  const m=finished.get(mid);
  const red=m.red_score,white=m.white_score;
  const valid=red!==null&&red!==undefined&&red!==''&&white!==null&&white!==undefined&&white!==''&&Number.isFinite(Number(red))&&Number.isFinite(Number(white));
  const outcome=valid?(Number(red)>Number(white)?'red':Number(red)<Number(white)?'white':'draw'):m.result;
  if(!['red','white','draw'].includes(outcome))continue;
  if(e.team_color===other.team_color){
   together++;
   if(outcome==='draw')togetherDraws++;
   else if(outcome===e.team_color)togetherWins++;
   else togetherLosses++;
  }else{
   against++;
   if(outcome==='draw')draws++;
   else if(outcome===e.team_color)firstWins++;
   else secondWins++;
  }
 }
 const nameA=esc(formatPersonName(first.display_name)),nameB=esc(formatPersonName(second.display_name));
 const rivalry='<div class="szf-duel-head-to-head"><h3>⚔️ Rekabet</h3><div class="szf-duel-compact-grid"><div><b>'+against+'</b><small>Rakip maç</small></div><div><b>'+firstWins+'</b><small>'+nameA+' galibiyet</small></div><div><b>'+draws+'</b><small>Beraberlik</small></div><div><b>'+secondWins+'</b><small>'+nameB+' galibiyet</small></div></div></div>';
 const teammate='<div class="szf-duel-head-to-head"><h3>🤝 Takım Arkadaşlığı</h3><div class="szf-duel-compact-grid"><div><b>'+together+'</b><small>Birlikte maç</small></div><div><b>'+togetherWins+'</b><small>Galibiyet</small></div><div><b>'+togetherDraws+'</b><small>Beraberlik</small></div><div><b>'+togetherLosses+'</b><small>Mağlubiyet</small></div></div><p class="szf-duel-compact-rate">Birlikte galibiyet oranı: <strong>%'+(together?(100*togetherWins/together).toLocaleString('tr-TR',{maximumFractionDigits:1}):'0')+'</strong></p></div>';
 return select+'<div class="szf-duel-head"><strong>'+nameA+'</strong><span>⚔️</span><strong>'+nameB+'</strong></div><div class="table-wrap szf-duel-table"><table><tbody>'+rows+'</tbody></table></div>'+rivalry+teammate;
}
function renderStatistics(){
 const stats=currentCards().map(p=>({player:p,...playerWinStats(p.id)})).sort((a,b)=>(b.played?b.pct:-1)-(a.played?a.pct:-1)||b.played-a.played||String(a.player.display_name).localeCompare(String(b.player.display_name),'tr'));
 const tallyFor=kind=>{
  const tally=new Map();
  extras.events.filter(x=>x.kind===kind).forEach(e=>{
   const id=e.player_id||extras.guests.find(g=>String(g.id)===String(e.guest_id))?.linked_user_id;
   if(id)tally.set(id,(tally.get(id)||0)+1);
  });
  return [...tally.entries()].sort((a,b)=>b[1]-a[1]);
 };
 const board=(kind,label,tab)=>{
  const tally=new Map(tallyFor(kind));
  const sort=statsSortMode[tab]==='average'?'average':'total';
  const entries=stats.filter(x=>(tally.get(x.player.id)||0)>0).map(x=>({...x,total:tally.get(x.player.id)||0,avg:x.played?(tally.get(x.player.id)||0)/x.played:0})).sort((a,b)=>sort==='average'?(b.avg-a.avg||b.total-a.total||a.player.display_name.localeCompare(b.player.display_name,'tr')):(b.total-a.total||b.avg-a.avg||a.player.display_name.localeCompare(b.player.display_name,'tr')));
  const sortControl=`<div class="szf-stats-sort"><label for="szf-stats-sort-select">Sıralama ölçütü</label><select id="szf-stats-sort-select" class="text-input" data-stats-sort="${tab}"><option value="total" ${sort==='total'?'selected':''}>Toplam ${label}</option><option value="average" ${sort==='average'?'selected':''}>Maç başına ${label}</option></select></div>`;
  const sortHeader=(value,caption)=>`<button type="button" class="szf-stats-sort-heading ${sort===value?'active':''}" data-stats-sort-head="${value}" data-stats-sort-for="${tab}" aria-label="${caption} değerine göre sırala" aria-pressed="${sort===value}">${caption}${sort===value?' ↓':''}</button>`;
  return sortControl+`<div class="table-wrap"><table><thead><tr><th>#</th><th>OYUNCU</th><th>MAÇ</th><th>${sortHeader('total','TOPLAM '+label.toLocaleUpperCase('tr'))}</th><th>${sortHeader('average','MAÇ BAŞINA')}</th></tr></thead><tbody>${entries.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(formatPersonName(x.player.display_name))}</td><td>${x.played}</td><td class="${sort==='total'?'accent':''}">${x.total}</td><td class="${sort==='average'?'accent':''}">${x.avg.toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})}</td></tr>`).join('')}</tbody></table></div>`;
 };
 const tabs=[['wins','🏆 Galibiyet Yüzdesi'],['goals','⚽ Gol Krallığı'],['assists','🎯 Asist Krallığı'],['keepers','🧤 Altın Eldiven'],['records','📖 Rekorlar Kitabı'],['duel','⚔️ Oyuncu Düellosu']];
 const legacyTabMap={goals_avg:'goals',assists_avg:'assists'};
 const normalizedTab=legacyTabMap[selectedStatsTab]||selectedStatsTab;
 const active=tabs.some(t=>t[0]===normalizedTab)?normalizedTab:'wins';
 const content=active==='duel'?szfPlayerDuel():active==='records'?szfStatisticsRecords():active==='keepers'?szfGoldenGlove():active==='wins'
 ? `<p class="soft">Sıralamaya yalnızca en az 3 tamamlanmış ve takımı kaydedilmiş maç oynayan oyuncular dahil edilir.</p><div class="table-wrap szf-win-table"><table><thead><tr><th>#</th><th>OYUNCU</th><th>MAÇ</th><th>GALİBİYET</th><th>ORAN</th></tr></thead><tbody>${stats.filter(x=>x.played>=3).map((x,i)=>`<tr><td>${i+1}</td><td>${esc(formatPersonName(x.player.display_name))}</td><td>${x.played}</td><td>${x.wins}</td><td class="accent">${x.played?x.pct.toLocaleString('tr-TR',{maximumFractionDigits:1})+'%':'—'}</td></tr>`).join('')}</tbody></table></div>`
 :`${active==='goals'?'<p class="soft">Gol sıralamasında toplam gol ve maç başına gol birlikte gösterilir.</p>':'<p class="soft">Asist sıralamasında toplam asist ve maç başına asist birlikte gösterilir.</p>'}${board(active==='goals'?'goal':'assist',active==='goals'?'gol':'asist',active)}`;
 return sectionHead('İstatistikler','Tüm zamanların oyuncu performansları')
 + `<section class="szf-stats-single"><div class="szf-stats-tabs" role="tablist" aria-label="İstatistik türü">${tabs.map(([key,label])=>`<button type="button" role="tab" aria-selected="${active===key}" class="szf-stats-tab ${active===key?'active':''}" data-stats-tab="${key}">${label}</button>`).join('')}</div><div class="szf-stats-body" role="tabpanel">${content}</div></section>`;
}
function playerStreakData(playerId){
 const entries=new Map(playerMatchEntries(playerId).map(e=>[String(e.match_id),e]));
 const history=leagueMatches.filter(m=>m.status==='completed'&&entries.has(String(m.id))).sort((a,b)=>new Date(a.match_date)-new Date(b.match_date)||String(a.id).localeCompare(String(b.id)));
 let current=0,best=0;const results=[];
 for(const m of history){
  const e=entries.get(String(m.id));
  if(!['red','white'].includes(e.team_color))continue;
  const red=m.red_score,white=m.white_score;
  const valid=red!==null&&red!==undefined&&red!==''&&white!==null&&white!==undefined&&white!==''&&Number.isFinite(Number(red))&&Number.isFinite(Number(white));
  const result=valid?(Number(red)>Number(white)?'red':Number(red)<Number(white)?'white':'draw'):m.result;
  if(!['red','white','draw'].includes(result))continue;
  const outcome=result==='draw'?'B':result===e.team_color?'G':'M';
  current=outcome==='G'?current+1:0;best=Math.max(best,current);
  results.push({outcome,date:m.match_date,match_id:m.id});
 }
 return {current,best,results};
}
function playerEventCountsByMatch(id,kind){
 const tally=new Map();
 for(const e of extras.events){
  if(e.kind!==kind)continue;
  const linked=extras.guests.find(g=>String(g.id)===String(e.guest_id))?.linked_user_id;
  if(String(e.player_id||linked)!==String(id))continue;
  if(!leagueMatches.some(m=>String(m.id)===String(e.match_id)&&m.status==='completed'))continue;
  const mid=String(e.match_id);tally.set(mid,(tally.get(mid)||0)+1);
 }
 return tally;
}
function achievementData(c){
 const id=String(c.id), stat=playerWinStats(c.id);
 const eventCount=kind=>extras.events.reduce((n,e)=>{
   if(e.kind!==kind)return n;
   const linked=extras.guests.find(g=>String(g.id)===String(e.guest_id))?.linked_user_id;
   return n+(String(e.player_id||linked)===id?1:0);
 },0);
 const goals=eventCount('goal'),assists=eventCount('assist');
 const streak=playerStreakData(c.id);
 const matchGoals=playerEventCountsByMatch(id,'goal');
 const matchAssists=playerEventCountsByMatch(id,'assist');
 const topGoals=Math.max(0,...matchGoals.values()),topAssists=Math.max(0,...matchAssists.values());
 // Panter: kalecinin oynadığı, doğrulanmış skorlu ve 5'ten az gol yediği 5 ayrı maç gerekir.
 // Eski maçlarda skor bilinmiyorsa sayılmaz.
 const pantherMatches=leagueMatches.filter(m=>{
  if(m.status!=='completed')return false;
  const entry=playerMatchEntries(id).find(p=>String(p.match_id)===String(m.id));
  if(!entry||!['red','white'].includes(entry.team_color)||c.position!=='KL')return false;
  const against=entry.team_color==='red'?m.white_score:m.red_score;
  return against!==null&&against!==undefined&&against!==''&&Number.isInteger(Number(against))&&Number(against)>=0&&Number(against)<5;
 }).length;
 // v198: MVP RPC kimlikleri "p:uuid" / "g:uuid" kullanır.
 // Eski misafir hesap eşleştirmeleri de rozet hakkını korur.
 const mvp=Object.values(mvpStates).filter(v=>{
  if(!v||v.finished!==true||!Array.isArray(v.winners))return false;
  return v.winners.some(w=>{
   const raw=typeof w==='object'&&w!==null?(w.target||w.player_id||w.id||w.target_id||''):w;
   const key=String(raw);
   if(key==='p:'+id||key===id)return true;
   if(!key.startsWith('g:'))return false;
   const guest=extras.guests.find(g=>String(g.id)===key.slice(2));
   return !!guest&&String(linkedPlayerId(guest)||'')===id;
  });
 }).length;
 return [
  {emoji:'🏟️',name:'İlk Maç',value:stat.played,target:1,unit:'maç',description:'En az 1 tamamlanmış maçta oyna.'},
  {emoji:'🏅',name:'Deneyimli',value:stat.played,target:10,unit:'maç',description:'En az 10 tamamlanmış maçta oyna.'},
  {emoji:'🎖️',name:'Saha Müdavimi',value:stat.played,target:25,unit:'maç',description:'En az 25 tamamlanmış maçta oyna.'},
  {emoji:'⚽',name:'İlk Gol',value:goals,target:1,unit:'gol',description:'En az 1 normal gol at. Kendi kalene goller sayılmaz.'},
  {emoji:'🔥',name:'Golcü',value:goals,target:10,unit:'gol',description:'Maçlarda toplam en az 10 normal gol at. Kendi kalene attığın goller sayılmaz.'},
  {emoji:'🎯',name:'Keskin Nişancı',value:goals,target:25,unit:'gol',description:'Toplam en az 25 normal gol at.'},
  {emoji:'🤝',name:'İlk Asist',value:assists,target:1,unit:'asist',description:'En az 1 asist yap.'},
  {emoji:'🅰️',name:'Asist Ustası',value:assists,target:10,unit:'asist',description:'Maçlarda toplam en az 10 asist yap.'},
  {emoji:'🧠',name:'Oyun Beyni',value:assists,target:25,unit:'asist',description:'Toplam en az 25 asist yap.'},
  {emoji:'🎻',name:'Maestro',value:assists,target:50,unit:'asist',description:'Toplam en az 50 asist yap.'},
  {emoji:'🥇',name:'İlk Zafer',value:stat.wins,target:1,unit:'galibiyet',description:'En az 1 tamamlanmış maç kazan.'},
  {emoji:'🏆',name:'Kazanan',value:stat.wins,target:10,unit:'galibiyet',description:'Son kaydedilen maç sonuçlarına göre en az 10 galibiyet kazan.'},
  {emoji:'⚔️',name:'Galibiyet Avcısı',value:stat.wins,target:25,unit:'galibiyet',description:'En az 25 tamamlanmış maç kazan.'},
  {emoji:'👑',name:'Şampiyon',value:stat.wins,target:50,unit:'galibiyet',description:'En az 50 tamamlanmış maç kazan.'},
  {emoji:'🏵️',name:'Maçın Adamı',value:mvp,target:1,unit:'ödül',description:'Tamamlanmış Maçın Adamı oylamasında en az 1 kez seçil.'},
  {emoji:'🎩',name:'Hat-Trick',value:topGoals,target:3,unit:'gol / maç',description:'Tek bir tamamlanmış maçta en az 3 normal gol at.'},
  {emoji:'5️⃣',name:'Beşlik',value:topGoals,target:5,unit:'gol / maç',description:'Tek bir tamamlanmış maçta en az 5 normal gol at.'},
  {emoji:'🪄',name:'Oyun Kurucu',value:topAssists,target:3,unit:'asist / maç',description:'Tek bir tamamlanmış maçta en az 3 asist yap.'},
  {emoji:'🎼',name:'Orkestra Şefi',value:topAssists,target:5,unit:'asist / maç',description:'Tek bir tamamlanmış maçta en az 5 asist yap.'},
  {emoji:'📈',name:'Formda',value:streak.best,target:3,unit:'galibiyetlik seri',description:'Art arda 3 galibiyet kazan. Katılmadığın haftalar seriyi bozmaz.'},
  {emoji:'⚡',name:'Durdurulamaz',value:streak.best,target:5,unit:'galibiyetlik seri',description:'Art arda 5 galibiyet kazan. Katılmadığın haftalar seriyi bozmaz.'},
  {emoji:'🛡️',name:'Yenilmez',value:streak.best,target:10,unit:'galibiyetlik seri',description:'Art arda 10 galibiyet kazan. Katılmadığın haftalar seriyi bozmaz.'},
  {emoji:'⭐',name:'Yıldız Oyuncu',value:mvp,target:3,unit:'ödül',description:'3 ayrı maçta Maçın Adamı seçil.'},
  {emoji:'🌟',name:'Süperstar',value:mvp,target:5,unit:'ödül',description:'5 ayrı maçta Maçın Adamı seçil.'},
  {emoji:'🐐',name:'Efsanelerin Efsanesi',value:mvp,target:10,unit:'ödül',description:'10 ayrı maçta Maçın Adamı seçil.'},
  {emoji:'🦾',name:'Demir Adam',value:stat.played,target:50,unit:'maç',description:'En az 50 tamamlanmış maçta oyna.'},
  {emoji:'🚀',name:'Gol Makinesi',value:goals,target:50,unit:'gol',description:'Toplam en az 50 normal gol at.'},
  {emoji:'💯',name:'Efsane',value:stat.played,target:100,unit:'maç',description:'Toplam 100 tamamlanmış maçta oyna.'},
  ...(c.position==='KL'?[{emoji:'🥅',name:'File Bekçisi',value:pantherMatches,target:1,unit:'maç',description:'Kaleci olarak oynadığın en az 1 tamamlanmış maçta en fazla 4 gol ye. Skoru kayıtlı olmayan maçlar sayılmaz.'},{emoji:'🐆',name:'Panter',value:pantherMatches,target:3,unit:'maç',description:'Kaleci olarak oynadığın en az 3 tamamlanmış maçta en fazla 4 gol ye. Skoru kayıtlı olmayan maçlar sayılmaz.'},{emoji:'🧱',name:'Duvar',value:pantherMatches,target:5,unit:'maç',description:'Kaleci olarak oynadığın en az 5 tamamlanmış maçta en fazla 4 gol ye. Skoru kayıtlı olmayan maçlar sayılmaz.'},{emoji:'🧤',name:'Efsane Eldiven',value:pantherMatches,target:10,unit:'maç',description:'Kaleci olarak oynadığın en az 10 tamamlanmış maçta en fazla 4 gol ye. Skoru kayıtlı olmayan maçlar sayılmaz.'}]:[])
 ];
}

// v239 — Approved national-team jersey backs, visible only in player detail.
const szfJerseyNames = {"Ahmet Hakan İnan":"ZAZA","Alper Sezer":"SEZER","Batuhan Tayfur":"TAYFUR","Bedirhan Çırakoğlu":"ÇIRAKOĞLU","Bekir Baran Kara":"KARA","Deniz":"YILMAZ","Efe Tatar":"TATAR","Emre Can Kasar":"KASAR","Engin Ç.":"ÇELEN","Erol Sin":"SİN","Hamza Bilal Kaya":"KAYA","Hasan Limon":"LİMON","İsmail Göçmel":"GÖÇMEL","İsmail Karadağ":"KARADAĞ","Kerim Taflan":"TAFLAN","Mehmet Çalman":"ÇALMAN","Murat Alptekin":"ALPTEKİN","Mustafa Eren":"EREN","Necati K.":"KORKMAZ","Ömer F. Karadağ":"KARADAĞ","Ozan Aydın":"AYDIN","Salih Akcan":"AKCAN","Samed Akyol":"AKYOL","Serkanycl":"YÜCEL","Talha":"GÜÇLÜ","Üzeyir Bayık":"BAYIK","Vedat Senses":"ŞENSES","Ysf A.":"YSF A.","Yunus Ayaydın":"AYAYDIN","Zafer Akgül":"AKGÜL"};
function szfJerseyBack(c){
 const fullName=String(c.display_name||'').trim();
 const reverseName=szfJerseyNames[fullName]||fullName.split(/\s+/).pop().toLocaleUpperCase('tr');
 const person=publicProfiles.find(p=>String(p.id)===String(c.id));
 const number=Number(person?.jersey_number??c.jersey_number);
 const displayNumber=Number.isInteger(number)&&number>=1&&number<=99?String(number):'—';
 const visibleName=reverseName.toLocaleUpperCase('tr');
 // All players, including Deniz, use vector text rather than the low-resolution raster card.
 const nameWidth=Math.min(250,Math.max(100,visibleName.length*26));
 return `<button type="button" class="szf-kit-card" data-jersey-toggle="1" aria-label="${attrs(fullName)} forma kartı">
  <span class="szf-kit-shirt">
   <img src="szf-jersey-realistic.webp?v=290" alt="" decoding="async">
   <svg viewBox="0 0 400 448" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <text class="szf-kit-player-name" x="200" y="142" text-anchor="middle" textLength="${nameWidth}" lengthAdjust="spacingAndGlyphs">${esc(visibleName)}</text>
    <text class="szf-kit-player-number" x="200" y="336" text-anchor="middle">${esc(displayNumber)}</text>
   </svg>
  </span>
 </button>`;
}

let szfProfileDuel=false;
function szfProfileRelations(c){
 const finished=new Map(leagueMatches.filter(m=>m.status==='completed').map(m=>[String(m.id),m]));
 const entries=new Map(playerMatchEntries(c.id).map(e=>[String(e.match_id),e]));
 const rivals=[],mates=[];
 for(const p of currentCards()){
  if(String(p.id)===String(c.id))continue;
  let rn=0,rl=0,tn=0,tw=0;
  const others=new Map(playerMatchEntries(p.id).map(e=>[String(e.match_id),e]));
  for(const [mid,e] of entries){
   const m=finished.get(mid),o=others.get(mid);
   if(!m||!o||!['red','white'].includes(e.team_color)||!['red','white'].includes(o.team_color))continue;
   const valid=[m.red_score,m.white_score].every(v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v)));
   const result=valid?(Number(m.red_score)>Number(m.white_score)?'red':Number(m.red_score)<Number(m.white_score)?'white':'draw'):m.result;
   if(!['red','white','draw'].includes(result))continue;
   if(e.team_color===o.team_color){tn++;if(result===e.team_color)tw++;}
   else{rn++;if(result===o.team_color)rl++;}
  }
  if(rn>=3&&rl>0)rivals.push({p,n:rn,k:rl});
  if(tn>=3&&tw>0)mates.push({p,n:tn,k:tw});
 }
 const best=a=>a.sort((x,y)=>y.k/y.n-x.k/x.n||y.k-x.k||y.n-x.n||String(x.p.display_name).localeCompare(String(y.p.display_name),'tr'))[0];
 const tile=(x,label,unit,color)=>'<button type="button" class="btn ghost" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;white-space:normal;min-width:0;padding:12px 5px;text-align:center" '+(x?'data-profile-duel="'+attrs(x.p.id)+'" data-profile-owner="'+attrs(c.id)+'"':'disabled')+'><small>'+label+'</small>'+(x?'<strong>'+esc(formatPersonName(x.p.display_name))+'</strong><strong style="color:'+color+';font-size:20px">%'+Math.round(100*x.k/x.n)+'</strong><small>'+x.n+' maç · '+x.k+' '+unit+'</small>':'<small>Henüz yeterli veri yok</small>')+'</button>';
 return '<section class="szf-streaks" style="margin-top:18px"><h3>Rakipler ve Takım Arkadaşları</h3><div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px">'+tile(best(rivals),'💀 Kâbus Rakip','mağlubiyet','#ef6464')+tile(best(mates),'🤝 Uğurlu Takım Arkadaşı','galibiyet','#42b883')+'</div></section>';
}

function szfProfileStats(c,badges){
 const stats=p=>{
  const w=playerWinStats(p.id), results=playerStreakData(p.id).results;
  const sum=k=>Array.from(playerEventCountsByMatch(p.id,k).values()).reduce((a,b)=>a+b,0);
  const g=sum('goal'),a=sum('assist'),n=w.played;
  const entries=new Map(playerMatchEntries(p.id).map(e=>[String(e.match_id),e]));
  const scoredMatches=leagueMatches.filter(m=>m.status==='completed').flatMap(m=>{const e=entries.get(String(m.id));if(!e||!['red','white'].includes(e.team_color))return [];const scores=[m.red_score,m.white_score];if(!scores.every(x=>x!==null&&x!==undefined&&x!==''&&Number.isInteger(Number(x))&&Number(x)>=0))return [];return [[Number(e.team_color==='red'?m.red_score:m.white_score),Number(e.team_color==='red'?m.white_score:m.red_score)]];});
  const conceded=scoredMatches.map(x=>x[1]);
  const gf=scoredMatches.reduce((sum,x)=>sum+x[0],0), count=scoredMatches.length;
  const ga=conceded.reduce((a,b)=>a+b,0);
  return {id:String(p.id),kl:p.position==='KL',scored:count,teamGF:count?gf/count:0,teamGA:count?ga/count:0,teamGD:count?(gf-ga)/count:0,ga,gapg:conceded.length?ga/conceded.length:0,n,g,a,w:w.wins,b:results.filter(x=>x.outcome==='B').length,l:results.filter(x=>x.outcome==='M').length,pct:w.pct,total:g+a,gpg:n?g/n:0,apg:n?a/n:0,tpg:n?(g+a)/n:0};
 };
 const v=stats(c),all=currentCards().map(stats).filter(p=>p.n>0);
 const fmt=n=>n.toLocaleString('tr-TR',{maximumFractionDigits:2});
 const items=[['Maç','n',1],['Gol','g',1],['Asist','a',1],['Maç başı gol','gpg',1],['Maç başı asist','apg',1],['Maç başı gol katkısı','tpg',1],['Galibiyet','w'],['Beraberlik','b'],['Mağlubiyet','l'],['Galibiyet %','pct',1],['Maçın Adamı','mvp'],['Gol katkısı','total',1],['Yenen gol','ga',2],['Maç başı yenen gol','gapg',2],['Maç başı atılan gol','teamGF',3],['Maç başı yenen gol','teamGA',4],['Maç başı averaj','teamGD',3]];
 v.mvp=badges.find(b=>b.name==='Maçın Adamı')?.value||0;
 const tile=([label,key,rank])=>'<div style="min-width:0;text-align:center;padding:10px 4px"><small style="display:block;white-space:normal">'+label+'</small><strong style="display:block'+(key==='teamGD'&&v.scored&&v[key]!==0?';color:'+(v[key]>0?'#42b883':'#ef6464'):'')+'">'+(key==='pct'?'%':'')+(['ga','gapg','teamGF','teamGA','teamGD'].includes(key)&&!v.scored?'—':(key==='teamGD'&&v[key]>0?'+':'')+fmt(v[key]))+'</strong>'+(rank&&(key==='pct'?v.n>=3:rank>=2?v.scored:v.n)?(()=>{const place=1+all.filter(p=>rank===2?p.kl&&p.scored&&p[key]<v[key]:rank===4?p.scored&&p[key]<v[key]:rank===3?p.scored&&p[key]>v[key]:key==='pct'?p.n>=3&&p[key]>v[key]:p[key]>v[key]).length;return '<small style="display:block;color:'+(place===1?(key==='l'?'#ef6666;font-weight:700':'#e8b84b;font-weight:700'):'#a9e68b')+'">'+(place===1?(key==='l'?'⚠️ ':rank===2?'🧤 ':'👑 '):'')+place+'. sırada</small>';})():'')+'</div>';
 const groups=[['🏆 Maç sonuçları',['w','b','l']],['📋 Genel performans',['n','mvp','pct']],...(c.position==='KL'?[['🧤 Kaleci performansı',['ga','gapg']]]:[['⚽ Hücum performansı',['g','a','total']],['📈 Maç başı ortalamalar',['gpg','apg','tpg']]]),['⚖️ Takımının Performansı',['teamGF','teamGA','teamGD']]];
 return '<section class="szf-streaks"><h3>📊 Oyuncu İstatistikleri</h3>'+groups.map(([heading,keys])=>'<h4 style="margin:14px 0 6px">'+heading+'</h4><div class="szf-streak-grid" style="grid-template-columns:repeat('+keys.length+',minmax(0,1fr));gap:8px">'+keys.map(key=>{const item=items.find(x=>x[1]===key);return tile(heading.includes('ortalamalar')?[key==='gpg'?'Gol':key==='apg'?'Asist':'Gol katkısı',key,item[2]]:item);}).join('')+'</div>').join('')+'</section>';
}

let szfProfileTab='stats';
function detail(c){
 if(!c)return renderPlayers();
 const badges=achievementData(c),streak=playerStreakData(c.id);
 const earned=badges.filter(b=>b.value>=b.target);
 const renderProfileBadge=b=>{const unlocked=b.value>=b.target;return `<div class="szf-achievement ${unlocked?'unlocked':'locked'}" title="${attrs(b.name+': '+b.description)}" aria-label="${attrs(b.name+': '+b.description)}" tabindex="0"><div class="szf-achievement-icon" style="position:relative;display:inline-block;align-self:center;line-height:1.2">${b.emoji}${unlocked?'':'<span aria-hidden="true" style="position:absolute;right:-7px;bottom:0;font-size:13px;filter:none">🔒</span>'}</div><div class="szf-achievement-name">${esc(b.name)}</div><div class="szf-achievement-progress">${b.name==="Hat-Trick"?"Tek maçta 3 gol":b.name==="Beşlik"?"Tek maçta 5 gol":b.name==="Oyun Kurucu"?"Tek maçta 3 asist":b.name==="Orkestra Şefi"?"Tek maçta 5 asist":`${Math.min(b.value,b.target)} / ${b.target} ${esc(b.unit)}`}</div></div>`};
 const last=streak.results.slice(-5);
 const history=last.length?last.map(r=>`<button type="button" data-match-scoreboard="${attrs(r.match_id)}" class="szf-result-pill ${r.outcome==='G'?'win':r.outcome==='M'?'loss':'draw'}" title="${attrs(matchDateText(r.date))} · Skor tabelasını aç">${r.outcome}</button>`).join(''):'<span class="soft">Henüz sonuçlanmış maç bulunmuyor.</span>';
 return `<div class="section-head"><button class="btn small ghost" data-back="1">← Oyunculara dön</button></div><div class="detail-layout"><div class="detail-sidebar"><div class="szf-jersey-switch" data-jersey-switch><div class="szf-jersey-front">${cardHTML(c,true)}</div><div class="szf-jersey-reverse">${szfJerseyBack(c)}</div></div><p class="szf-jersey-hint">Karta dokun · Formayı gör / karta dön</p></div><div class="szf-achievements"><h2>${esc(formatPersonName(c.display_name))}</h2><p class="soft">${esc(posName[c.position]||c.position)} · ${rankTier(c).toLocaleUpperCase('tr')} kart</p>
 <div class="szf-match-tabs" role="group" aria-label="Oyuncu profil bölümleri" style="gap:4px;padding:5px;margin:12px 0 14px">${[['stats','İstatistikler'],['relations','Rekabet ve Seriler'],['badges','Rozetler']].map(([key,label])=>`<button type="button" class="szf-match-tab ${szfProfileTab===key?'active':''}" data-szf-profile-tab="${key}" aria-pressed="${szfProfileTab===key}" style="font-size:12px;padding:10px 3px;line-height:1.2;white-space:normal">${label}</button>`).join('')}</div>
 <div data-szf-profile-panel="stats" ${szfProfileTab==='stats'?'':'style="display:none"'}>${szfProfileStats(c,badges)}</div>
 <div data-szf-profile-panel="relations" ${szfProfileTab==='relations'?'':'style="display:none"'}>${szfProfileRelations(c)}
 <section class="szf-streaks"><h3>🔥 Galibiyet Serileri</h3><div class="szf-streak-grid"><div><small>Mevcut seri</small><strong>${streak.current} galibiyet</strong></div><div><small>En uzun seri</small><strong>${streak.best} galibiyet</strong></div></div><p class="soft">Son 5 maç (eskiden yeniye)</p><div class="szf-results">${history}</div><p class="micro">G: Galibiyet · B: Beraberlik · M: Mağlubiyet. Oynamadığın maçlar seriyi etkilemez.</p></section></div>
 <div data-szf-profile-panel="badges" ${szfProfileTab==='badges'?'':'style="display:none"'}>
 <div class="szf-achievements-heading"><h3>🏅 Başarı Rozetleri</h3><span>${badges.filter(b=>b.value>=b.target).length} / ${badges.length} rozet</span></div>${earned.length?`<h4 style="margin:12px 0 8px">Kazanılan rozetler</h4><div class="szf-achievements-grid">${earned.map(renderProfileBadge).join("")}</div>`:'<p class="micro">Henüz kazanılan rozet yok.</p>'}<h4 style="margin:18px 0 8px">Rozet kategorileri</h4><div class="szf-achievement-categories">${[{title:"⚽ Maç ve Katılım",names:["İlk Maç","Deneyimli","Saha Müdavimi","Demir Adam","Efsane"]},{title:"⚽ Gol Rozetleri",names:["İlk Gol","Golcü","Keskin Nişancı","Gol Makinesi","Hat-Trick","Beşlik"]},{title:"🎯 Asist Rozetleri",names:["İlk Asist","Asist Ustası","Oyun Beyni","Maestro","Oyun Kurucu","Orkestra Şefi"]},{title:"🏆 Galibiyet ve Seriler",names:["İlk Zafer","Kazanan","Galibiyet Avcısı","Şampiyon","Formda","Durdurulamaz","Yenilmez"]},{title:"👑 Bireysel Ödüller",names:["Maçın Adamı","Yıldız Oyuncu","Süperstar","Efsanelerin Efsanesi"]},{title:"🧤 Kalecilik",names:["File Bekçisi","Panter","Duvar","Efsane Eldiven"]}].sort((a,b)=>c.position==="KL"?["⚽ Maç ve Katılım","🏆 Galibiyet ve Seriler","🧤 Kalecilik","⚽ Gol Rozetleri","🎯 Asist Rozetleri","👑 Bireysel Ödüller"].indexOf(a.title)-["⚽ Maç ve Katılım","🏆 Galibiyet ve Seriler","🧤 Kalecilik","⚽ Gol Rozetleri","🎯 Asist Rozetleri","👑 Bireysel Ödüller"].indexOf(b.title):["⚽ Maç ve Katılım","🏆 Galibiyet ve Seriler","⚽ Gol Rozetleri","🎯 Asist Rozetleri","👑 Bireysel Ödüller","🧤 Kalecilik"].indexOf(a.title)-["⚽ Maç ve Katılım","🏆 Galibiyet ve Seriler","⚽ Gol Rozetleri","🎯 Asist Rozetleri","👑 Bireysel Ödüller","🧤 Kalecilik"].indexOf(b.title)).map(group=>{const items=group.names.map(name=>badges.find(b=>b.name===name)).filter(Boolean);return items.length?`<details class="szf-achievement-category" style="border:1px solid #31543b;border-radius:10px;padding:10px;margin:7px 0"><summary style="cursor:pointer;font-weight:700">${group.title} <small style="opacity:.7">${items.filter(b=>b.value>=b.target).length}/${items.length}</small></summary><div class="szf-achievements-grid" style="margin-top:10px">${items.map(renderProfileBadge).join("")}</div></details>`:""}).join("")}</div><p class="micro">Rozetler maç, gol, asist, galibiyet serileri ve sonuçlandırılmış Maçın Adamı verilerinden otomatik hesaplanır.</p></div></div></div>`;
}

function vestStats(playerId){
 let played=0,worn=0;
 const byMatch=new Map(leagueMatches.filter(m=>m.status==='completed'&&['red','white'].includes(m.vest_team)).map(m=>[String(m.id),m]));
 for(const entry of weeklyPlayers){
  if(String(entry.player_id)!==String(playerId))continue;
  const match=byMatch.get(String(entry.match_id));
  if(!match || !['red','white'].includes(entry.team_color))continue;
  played++;if(entry.team_color===match.vest_team)worn++;
 }
 return {played,worn,rate:played?worn/played:0};
}
function vestSuggestion(teams){
 const detail=teams.map(team=>{
  const members=team.map(p=>({player:p,stat:vestStats(p.id)}));
  const known=members.filter(x=>x.stat.played>0);
  return {members,total:members.reduce((n,x)=>n+x.stat.worn,0),known:known.length,rate:known.length?known.reduce((n,x)=>n+x.stat.rate,0)/known.length:0};
 });
 const [a,b]=detail;
 let chosen;
 if(a.rate!==b.rate)chosen=a.rate<b.rate?0:1;
 else if(a.total!==b.total)chosen=a.total<b.total?0:1;
 else chosen=null;
 const info=d=>`${d.total} kez · ${d.known}/7 oyuncunun geçmiş kaydı var · geçmişte giyme ortalaması %${Math.round(d.rate*100)}`;
 return `<section class="vest-recommendation"><h3>🎽 Bu maç yeleği kim giysin?</h3><p>🔴 Kırmızı: ${info(a)}</p><p>⚪ Beyaz: ${info(b)}</p><strong>${chosen===null?'Geçmiş eşit: bu hafta kura çekin.':'Bu hafta '+(chosen===0?'Kırmızı':'Beyaz')+' takım yelek giysin.'}</strong><p class="soft">Her oyuncunun yelek giydiği maç sayısı, oynadığı ve yelek kaydı bulunan maçlarla karşılaştırılır. İlk kez gelen oyuncular 0 geçmiş maçla taraf tutmaz. Tavsiye, maçın resmî kaydı değildir.</p></section>`;
}
// Misafirlerin 70 puani yalnizca takim dengeleme icindir; kalici rating degildir.
function nextTeamMatch(){
 const pending=leagueMatches.filter(m=>m.status!=='completed'&&Number.isFinite(new Date(m.match_date).getTime()));
 const future=pending.filter(m=>new Date(m.match_date).getTime()>=Date.now());
 return future.sort((a,b)=>new Date(a.match_date)-new Date(b.match_date))[0]||null;
}
function teamBuilderCandidates(){
 const m=nextTeamMatch();
 if(!m)return [];
 const attendees=weeklyPlayers.filter(p=>String(p.match_id)===String(m.id));
 const registered=currentCards();
 const ids=new Set();
 const result=[];
 attendees.forEach(a=>{
  const card=registered.find(p=>String(p.id)===String(a.player_id));
  if(card&&!ids.has(String(card.id))){result.push(card);ids.add(String(card.id))}
 });
 extras.guests.filter(g=>String(g.match_id)===String(m.id)).forEach(g=>{
  // Aynı kullanıcı misafir olarak eşleştirilmişse iki kez gösterme
  if(linkedPlayerId(g)&&ids.has(String(linkedPlayerId(g))))return;
  const card=linkedCard(g);
  result.push(card?{...card,id:'guest:'+g.id,is_guest:false,linked_user_id:linkedPlayerId(g)}:{id:'guest:'+g.id,display_name:g.display_name,position:g.position||'ORT',secondary_position:null,overall_rating:guestTeamRating(g),is_guest:true});
  if(card)ids.add(String(linkedPlayerId(g)));
 });
 return result;
}
function syncTeamSelection(){
 const arr=teamBuilderCandidates(),key=String(nextTeamMatch()?.id||'');
 if(window._teamMatchKey!==key){
  window._teamMatchKey=key;
  manualRed.clear();teamData=null;teamRatingOverrides={};
 }
 teamSelections=new Set(arr.map(p=>p.id));
 for(const id of [...manualRed])if(!teamSelections.has(id))manualRed.delete(id);
}
let inlineTeamBuilderOpen=false;
function renderTeams(){
 syncTeamSelection();
 const m=nextTeamMatch(),arr=teamBuilderCandidates();
 const ready=arr.length===14;
 const guestRemoveButton=p=>adminInfo?`<button type="button" class="szf-team-guest-remove" ${String(p.id).startsWith('guest:')?`data-team-remove-guest="${attrs(String(p.id).slice(6))}"`:`data-team-remove-player="${attrs(p.id)}"`} aria-label="${attrs(formatPersonName(p.display_name))} oyuncusunu maçtan çıkar" title="Bu maçın kadrosundan çıkar">✕ Çıkar</button>`:'';
 const personMarkup=p=>`<div class="szf-team-person-wrap"><div class="szf-simple-person"><span>⚽</span><span class="szf-simple-name">${esc(formatPersonName(p.display_name))}</span><small>${esc(p.position||'—')}${p.is_guest?' · Misafir · '+Number(p.overall_rating)+' GEN':''}</small></div>${adminInfo&&!p.is_guest&&Number(p.v70_count||0)<10?`<label class="szf-team-rating-label">Denge puanı <input type="number" class="szf-team-rating-input" data-team-rating="${attrs(p.id)}" min="1" max="99" step="1" value="${attrs(teamRatingOverrides[String(p.id)]??'')}" placeholder="${szfTeamPlayerRating(p)}" title="Sadece takım dengesi için geçici puan"></label>`:''}${guestRemoveButton(p)}</div>`;
 const manualPerson=p=>{
  const red=manualRed.has(p.id),full=!red&&manualRed.size>=7;
  return `<button type="button" class="szf-pick ${red?'red':'white'}" data-toggle-red="${attrs(p.id)}" ${full?'disabled':''}>
   <span class="szf-pick-info"><strong>${esc(formatPersonName(p.display_name))}</strong><small>${esc(p.position||'—')}${p.is_guest?' · Misafir · '+Number(p.overall_rating)+' GEN':''}</small></span>
   <span class="szf-pick-action">${red?'Beyaza al':full?'Beyaz':'+ Kırmızıya ekle'}</span>
  </button>`;
 };
 const selection=teamMode==='manual'?`<div class="szf-team-hint">🔴 <b>${manualRed.size}/7 kırmızı</b> · ⚪ ${arr.length-manualRed.size} beyaz<br>${manualRed.size===7?'Değişiklik için önce kırmızıdan birini beyaza al.':'Kırmızıya 7 oyuncu ekle. Kalanlar beyazda kalır.'}</div><div class="szf-picks">${arr.map(manualPerson).join('')}</div>`:`<div class="szf-simple-players">${arr.map(personMarkup).join('')}</div>`;
 return sectionHead('7’ye 7 takım kur',m?'📅 Sıradaki maç: '+matchDateText(m.match_date):'Yaklaşan maç bulunamadı.',`<div class="szf-team-header-actions"><button id="buildTeams" class="btn lime" ${!ready||(teamMode==='manual'&&manualRed.size!==7)?'disabled':''}>${teamMode==='manual'?'Takımları onayla ve maça kaydet':(teamData?'🔄 Yeniden Oluştur':'⚖ Takımları Oluştur')} (${arr.length}/14)</button><button type="button" id="resetTeamPreview" class="btn ghost">↺ Sıfırla</button></div>`)
 + `${adminInfo&&m?`<div class="szf-team-admin-tools"><button type="button" class="btn small lime" data-team-add-player="${attrs(m.id)}">＋ Oyuncu Ekle</button><span class="soft">Oyuncu değiştiğinde takım önizlemesi sıfırlanır.</span></div>`:''}<div class="mode-buttons"><button class="btn small ${teamMode==='auto'?'lime':'ghost'}" data-mode="auto">⚖ Otomatik dengeli</button><button class="btn small ${teamMode==='manual'?'lime':'ghost'}" data-mode="manual">✋ Elle dağıt</button></div>`
 + (!ready?`<p class="notice">Sıradaki maçın kadrosunda ${arr.length} kişi var. Takım kurmak için 14 katılımcı gerekli.</p>`:'')
 + selection
 + (teamData&&adminInfo?`<button class="btn lime" id="saveTeamsToMatch">✅ Beğendim, kadroyu maça kaydet</button>`:teamData?`<p class="soft">Maça kaydetme işlemini yönetici yapabilir.</p>`:'')
 + (teamData?vestSuggestion(teamData):'')
 + (teamData?`<div class="team-cols">${teamData.map((t,i)=>`<div class="team-result"><h3>${i===0?'🔴 Kırmızı takım':'⚪ Beyaz takım'}</h3><p>Toplam rating: ${t.reduce((n,x)=>n+x.overall_rating,0)} · Ortalama: ${(t.reduce((n,x)=>n+x.overall_rating,0)/7).toFixed(1)}</p><ol>${t.map(p=>`<li><b>${esc(p.assigned_role||p.position)}</b> · ${esc(formatPersonName(p.display_name))} <span>${p.overall_rating}</span></li>`).join('')}</ol></div>`).join('')}</div>`:'');
}
function registeredAccountChoices(){
 const byId=new Map();
 for(const p of [...publicProfiles,...currentCards(),...(profile?[profile]:[])])
  if(p?.id&&p?.display_name)byId.set(String(p.id),{id:p.id,display_name:formatPersonName(p.display_name)});
 return [...byId.values()].sort((a,b)=>a.display_name.localeCompare(b.display_name,'tr'));
}
function adminAccountPanel(){
 if(!adminInfo)return '';
 const options=registeredAccountChoices().filter(p=>String(p.id)!==String(user.id)).map(p=>`<option value="${attrs(p.id)}">${esc(p.display_name)}</option>`).join('');
 return `<section class="profile-panel szf-admin-accounts"><h3>🛡️ Hesap Yönetimi</h3><p class="soft">Yalnızca yöneticiler görebilir. Hesap silme geri alınamaz ve oyuncunun geçmiş maç/istatistik kayıtlarını etkileyebilir.</p><label>Silinecek hesap<select id="szf-delete-account-id" class="text-input"><option value="">Kayıtlı oyuncu seç</option>${options}</select></label><button type="button" class="btn ghost" id="szf-delete-account">🗑 Hesabı kalıcı sil</button><p class="micro">Bu işlem için SZF_v136_Hesap_Silme.sql kurulumu gerekir. Yönetici hesapları silinemez.</p></section>`;
}

const szfNewsOwner='ede12ef4-f7e6-4f10-a9f5-4a2b88e37350';
let szfNewsSelectedMatch='',szfNewsSelectedEdition='';
function szfNewsPanel(){
 if(String(user?.id)!==szfNewsOwner)return '';
 return '<section class="profile-panel" id="szf-news-manager"><h3>📰 Gazete Yönetimi</h3><p class="soft">Taslağı düzenle, kaydet, onayla ve yayınla. Onaylanan içerik kilitlenir.</p><label>Maç<select class="text-input" id="szf-nm-match">'+leagueMatches.map(m=>'<option value="'+attrs(m.id)+'">'+esc(matchDateText(m.match_date)+' · '+m.title)+'</option>').join('')+'</select></label><label>Gazete türü<select class="text-input" id="szf-nm-type"><option value="pre">Maç Önü</option><option value="post">Maç Sonu</option></select></label><p id="szf-nm-status" role="status" class="soft"></p><label>Manşet<input class="text-input" id="szf-nm-head"></label><label>Alt başlık<input class="text-input" id="szf-nm-summary"></label><label>Gazete içeriği<textarea class="text-input" id="szf-nm-body" rows="14" style="width:100%;resize:vertical"></textarea></label><div class="profile-actions" style="flex-wrap:wrap;gap:8px"><button type="button" class="btn ghost" id="szf-nm-generate">Mevcut gazeteden yeni taslak al</button><button type="button" class="btn ghost" id="szf-nm-preview">Önizle</button><button type="button" class="btn lime" id="szf-nm-save">Kaydet</button><button type="button" class="btn lime" id="szf-nm-approve">Onayla ve kilitle</button><button type="button" class="btn ghost" id="szf-nm-publish">Şimdi yayınla</button></div><div id="szf-nm-preview-area"></div><details style="margin-top:16px"><summary>📊 Yorumcu ve hakem kullanım istatistikleri</summary><p class="soft">Maç başlamadan önceki son maç önü sayısı + en son kaydedilen maç sonu sayısı. Her maçta en fazla iki sayım; eski eksik kayıtlar hariç.</p><div id="szf-nm-writer-stats"></div></details></section>';
}
function szfBindNewsPanel(){
 const root=$('szf-news-manager');if(!root||String(user?.id)!==szfNewsOwner||!db)return;
 const match=$('szf-nm-match'),type=$('szf-nm-type'),head=$('szf-nm-head'),summary=$('szf-nm-summary'),body=$('szf-nm-body'),status=$('szf-nm-status'),preview=$('szf-nm-preview-area');
 const save=$('szf-nm-save'),approve=$('szf-nm-approve'),publish=$('szf-nm-publish'),generate=$('szf-nm-generate');
 let row=null,busy=false,loadVersion=0;
 if(leagueMatches.some(m=>String(m.id)===szfNewsSelectedMatch))match.value=szfNewsSelectedMatch;
 const defaultEdition=()=>{const m=leagueMatches.find(x=>String(x.id)===match.value);return m?.red_score!=null&&m?.white_score!=null?'post':'pre';};
 type.value=szfNewsSelectedEdition||defaultEdition();
 const payload=()=>({match_id:match.value,edition:type.value,headline:head.value.trim(),summary:summary.value.trim(),body:body.value.trim()});
 const showPreview=()=>{preview.innerHTML=head.value.trim()&&body.value.trim()?szfSavedPaper(payload()):'';szfDecorateNewsWriters(preview.querySelector('.szf-news-paper'));};
 const loadWriterStats=async()=>{
  const el=$('szf-nm-writer-stats');if(!el)return;
  await szfLoadWriterRotation();
  if(!el.isConnected)return;
  if(!szfWriterCounts.length){el.textContent='İstatistikler yüklenemedi.';return;}
  const counts=szfWriterCounts.map(x=>({...x,total:Number(x.pre_count)+Number(x.post_count)})).sort((a,b)=>a.total-b.total||a.name.localeCompare(b.name,'tr'));
  const table=role=>'<div style="overflow:auto"><table style="width:100%;text-align:left;font-size:13px"><thead><tr><th>İsim</th><th>Maç önü</th><th>Maç sonu</th><th>Toplam</th></tr></thead><tbody>'+counts.filter(x=>x.role===role).map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+Number(x.pre_count)+'</td><td>'+Number(x.post_count)+'</td><td><b>'+x.total+'</b></td></tr>').join('')+'</tbody></table></div>';
  el.innerHTML='<h4>Yorumcular</h4>'+table('writer')+'<h4>Hakemler</h4>'+table('referee');
 };
 const updateControls=()=>{const locked=!!row?.approved_at;[head,summary,body,save,approve,generate].forEach(e=>e.disabled=busy||locked);publish.disabled=busy||!locked||!!row?.published_at;};
 const load=async()=>{const key=match.value,edition=type.value,version=++loadVersion;szfNewsSelectedMatch=key;szfNewsSelectedEdition=edition;busy=true;row=null;head.value=summary.value=body.value='';updateControls();status.textContent='Yükleniyor…';preview.replaceChildren();try{const {data,error}=await db.from('szf_news_editions').select('*').eq('match_id',key).eq('edition',edition).maybeSingle();if(version!==loadVersion||!root.isConnected)return;if(error)throw error;row=data;head.value=data?.headline||'';summary.value=data?.summary||'';body.value=data?.body||'';status.textContent=data?.published_at?'Yayınlandı: '+new Date(data.published_at).toLocaleString('tr-TR'):data?.approved_at?'Onaylandı · kilitli · yayın zamanı bekleniyor':data?'Taslak hazır · rütuş yapabilir, kaydedebilir veya onaylayabilirsin':'Henüz kayıtlı taslak yok';if(data)showPreview();else if(!data){busy=false;updateControls();generate.onclick();}}catch(e){if(version===loadVersion)status.textContent='Yüklenemedi: '+e.message;}finally{if(version===loadVersion){busy=false;updateControls();}}};
 match.onchange=()=>{type.value=defaultEdition();load();};type.onchange=load;
 generate.onclick=()=>{if(row?.approved_at||busy)return;if(head.value.trim()&&body.value.trim()&&!confirm('Mevcut düzenlemelerin yerine yeni taslak oluşturulsun mu?'))return;const m=leagueMatches.find(x=>String(x.id)===match.value);if(!m)return;const d=document.createElement('div');d.innerHTML=type.value==='pre'?szfPreviewPaper(m):szfNewspaperMarkup(m.id);const paper=d.querySelector('.szf-news-paper');if(!paper){status.textContent='Gazete taslağı için maç verileri henüz hazır değil.';return;}head.value=paper.querySelector('h1,h2')?.textContent||'';summary.value=paper.querySelector('.szf-news-deck')?.textContent||'';body.value=[...paper.querySelectorAll('h2,h3,p,.szf-news-score,.szf-news-caption')].filter(e=>e.textContent!==head.value&&e.textContent!==summary.value).map(e=>({text:e.textContent.trim(),heading:e.matches('h2,h3')})).filter(e=>e.text).reduce((out,e)=>{if(e.heading)out.push(e.text.toLocaleUpperCase('tr-TR'));else if(out.length&&out[out.length-1]===out[out.length-1].toLocaleUpperCase('tr-TR'))out[out.length-1]+='\n'+e.text;else out.push(e.text);return out;},[]).join('\n\n');status.textContent='Otomatik taslak hazır · henüz kaydedilmedi';showPreview();};
 $('szf-nm-preview').onclick=showPreview;
 for(const field of [head,summary,body])field.addEventListener('input',showPreview);
 const write=async(lock)=>{if(busy||row?.approved_at)return;const data=payload();if(!data.match_id||!data.headline||!data.body)return toast('Maç, manşet ve içerik gerekli.',true);if(lock&&!confirm('Gazeteyi onaylayıp değişikliğe kilitlemek istiyor musun?'))return;busy=true;updateControls();match.disabled=type.disabled=true;try{if(lock)data.approved_at=new Date().toISOString();const q=row?db.from('szf_news_editions').update(data).eq('match_id',data.match_id).eq('edition',data.edition).is('approved_at',null):db.from('szf_news_editions').insert(data);const {error}=await q.select().single();if(error)throw error;await load();await loadWriterStats();toast(lock?'Gazete onaylandı ve kilitlendi.':'Taslak kaydedildi.');}catch(e){status.textContent='Kaydedilemedi: '+e.message;toast(status.textContent,true);}finally{busy=false;match.disabled=type.disabled=false;updateControls();}};
 save.onclick=()=>write(false);approve.onclick=()=>write(true);
 publish.onclick=async()=>{if(busy||!row?.approved_at||!confirm('Gazete şimdi yayınlansın mı?'))return;busy=true;updateControls();match.disabled=type.disabled=true;try{const {error}=await db.rpc('szf_publish_news_now',{p_match:match.value,p_edition:type.value});if(error)throw error;await szfLoadSavedNews();await load();await loadWriterStats();toast('Gazete yayınlandı.');}catch(e){status.textContent='Yayınlanamadı: '+e.message;toast(status.textContent,true);}finally{busy=false;match.disabled=type.disabled=false;updateControls();}};
 load();loadWriterStats();
}

let szfAccountTab='profile',szfAccountTabUser=null;
function szfAccountTabs(markup){
 const sections=[['profile','👤 Profilim',markup],['news','📰 Gazete Yönetimi',szfNewsPanel()],['accounts','🛡️ Hesap Yönetimi',adminAccountPanel()],['cards','🖼️ Kart Düzenleme',szfEditorCardPanel()]].filter(t=>t[2]);
 if(szfAccountTabUser!==user?.id){szfAccountTabUser=user?.id;szfAccountTab='profile';}
 if(!sections.some(t=>t[0]===szfAccountTab))szfAccountTab='profile';
 if(sections.length===1)return markup;
 return '<div id="szf-account-tabs" role="tablist" aria-label="Hesabım bölümleri" style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px">'+sections.map(([key,label])=>'<button type="button" role="tab" aria-selected="'+(key===szfAccountTab)+'" class="btn '+(key===szfAccountTab?'lime':'ghost')+'" data-account-tab="'+key+'">'+label+'</button>').join('')+'</div>'+sections.map(([key,label,html])=>'<div role="tabpanel" aria-label="'+attrs(label)+'" data-account-pane="'+key+'"'+(key===szfAccountTab?'':' hidden')+' style="'+(key===szfAccountTab?'':'display:none')+'">'+html+'</div>').join('');
}
function szfBindAccountTabs(){
 const root=$('szf-account-tabs');if(!root)return;
 root.querySelectorAll('[data-account-tab]').forEach(btn=>btn.addEventListener('click',()=>{
 szfAccountTab=btn.dataset.accountTab;
 root.querySelectorAll('[data-account-tab]').forEach(b=>{const on=b.dataset.accountTab===szfAccountTab;b.setAttribute('aria-selected',String(on));b.classList.toggle('lime',on);b.classList.toggle('ghost',!on);});
 document.querySelectorAll('[data-account-pane]').forEach(p=>{const on=p.dataset.accountPane===szfAccountTab;p.hidden=!on;p.style.display=on?'':'none';});
 }));
}
function renderAccount(){
 if(!user)return sectionHead('Hesabım','E-posta adresin ve şifrenle giriş yap.')+'<div class="empty"><b>Henüz giriş yapmadın.</b><p><button class="btn lime" data-login="1">Giriş yap / Kayıt ol</button></p></div>';
 const used=new Set(publicProfiles.filter(x=>x.jersey_number&&x.id!==user.id).map(x=>Number(x.jersey_number)));
 const numberOptions='<option value="">Forma numarası seç</option>'+Array.from({length:99},(_,i)=>i+1).map(n=>`<option value="${n}" ${used.has(n)?'disabled':''} ${Number(profile?.jersey_number)===n?'selected':''}>${n}${used.has(n)?' — dolu':''}</option>`).join('');
 const positions=(selected,empty=false)=>`${empty?'<option value="">Yok</option>':''}`+Object.entries(posName).map(([k,v])=>`<option value="${k}" ${selected===k?'selected':''}>${v}</option>`).join('');
 const avatar=profile?.avatar_path?`<img class="profile-photo" src="${attrs(avatarUrl(profile.avatar_path))}" alt="Profil fotoğrafın">`:'<span class="profile-photo-placeholder">📷</span>';
 return sectionHead('Hesabım','Profilini ve yönetim alanlarını buradan düzenle.')+szfAccountTabs(`<section class="profile-panel"><div class="profile-info">${profile?.display_name&&profile?.jersey_number?'✅ Profilin hazır.':'📝 Profilini tamamla.'} ${!profile?.display_name||!profile?.jersey_number?'Profilini aşağıdan tamamla.':''}</div><label>E-posta<input class="text-input" disabled value="${attrs(user.email||'')}" /></label><form id="profileForm"><div class="photo-row">${avatar}<div><label>Oyuncu fotoğrafı (kart için yakınlaştır / kadrajla · en fazla 5 MB)<input type="file" id="editPhoto" accept="image/jpeg,image/png,image/webp" /></label>${profile?.avatar_path?'<button type="button" id="editCurrentPhoto" class="btn small ghost" style="margin-top:12px">✎ Mevcut fotoğrafı düzenle</button><button type="button" id="removeCurrentPhoto" class="btn small ghost photo-remove-btn" style="margin-top:10px">🗑 Fotoğrafı kaldır</button>':''}</div></div><div id="cropPreview" class="crop-edit hidden"><b>FC kartı fotoğraf önizlemesi</b><p class="micro">Bu önizlemede ayarladığın 4:5 kadraj kartta ikinci kez kırpılmadan gösterilir. Arka plan otomatik silinmez.</p><canvas id="cropCanvas" width="400" height="500"></canvas><label>Yakınlaştır <input id="cropZoom" type="range" min="100" max="280" value="175" step="5"></label><label>Sağa / sola <input id="cropHorizontal" type="range" min="0" max="100" value="50"></label><label>Yukarı / aşağı <input id="cropVertical" type="range" min="0" max="100" value="32"></label></div><label>Ad soyad<input class="text-input" id="editName" required minlength="2" maxlength="60" value="${attrs(profile?.display_name||'')}" /></label><label>Forma numarası (1–99)<select id="editJersey" required class="text-input">${numberOptions}</select></label><label>Asıl mevki<select id="editPos" class="text-input">${positions(profile?.position)}</select></label><label>Alternatif mevki (isteğe bağlı)<select id="editPos2" class="text-input">${positions(profile?.secondary_position,true)}</select></label><div class="profile-actions"><button class="btn lime" type="submit" id="saveProfileBtn">Profili kaydet</button><button type="button" id="signoutAccount" class="btn ghost">Çıkış yap</button></div></form><p class="micro">Her forma numarası tek kişiye aittir. Alternatif mevki asıl mevkiyle aynı olamaz.</p></section>`);
}


// v180: Once son (tercihen halen acik) macin GERCEK katilimcilari.
// Mac disindaki ilk-oy adaylari silinmez; listenin altina alinir.
function assessmentFocusMatch(){
 const now=Date.now();
 const attended=leagueMatches.filter(m=>{
  const t=new Date(m.match_date).getTime();
  if(!Number.isFinite(t)||t>now)return false;
  return weeklyPlayers.some(p=>String(p.match_id)===String(m.id)&&String(p.player_id)===String(user?.id))
   || extras.guests.some(g=>String(g.match_id)===String(m.id)&&String(g.linked_user_id)===String(user?.id));
 }).sort((a,b)=>new Date(b.match_date)-new Date(a.match_date));
 return attended.find(m=>now>=new Date(m.match_date).getTime()+3600000&&now<new Date(m.match_date).getTime()+90000000) || null;
}
let assessmentPickerFocusId = null;
function assessmentFocusRoster(){
 const m=assessmentFocusMatch();
 if(!m)return {match:null,ids:new Set()};
 const ids=new Set([
  ...weeklyPlayers.filter(p=>String(p.match_id)===String(m.id)).map(p=>String(p.player_id)),
  ...extras.guests.filter(g=>String(g.match_id)===String(m.id)&&g.linked_user_id).map(g=>String(g.linked_user_id))
 ]);
 ids.delete(String(user?.id));
 return {match:m,ids};
}
function orderedAssessmentPlayers(){
 const roster=assessmentFocusRoster();
 const voted=new Set(myVotes.filter(v=>Array.isArray(v.scores)&&v.scores.length===6).map(v=>String(v.target_id)));
 const rank=c=>{
  const id=String(c.id),inMatch=roster.ids.has(id);
  if(inMatch){
   const permission=assessmentPermission(id);
   return permission.mode==='match'?0:permission.mode==='first'?1:permission.mode==='free'?2:3;
  }
  return voted.has(id)?5:4;
 };
 return currentCards().filter(c=>String(c.id)!==String(user?.id)).sort((a,b)=>{
  const r=rank(a)-rank(b);
  return r||String(a.display_name||'').localeCompare(String(b.display_name||''),'tr');
 }).concat(currentCards().filter(c=>String(c.id)===String(user?.id)));
}
function focusAssessmentFirst(){
 const list=orderedAssessmentPlayers();
 const roster=assessmentFocusRoster();
 const first=list.findIndex(c=>roster.ids.has(String(c.id)));
 weeklyIndex=first>=0?first:Math.max(0,list.findIndex(p=>!myVotes.some(v=>String(v.target_id)===String(p.id))));
}
// Puan taslagi, ekran beklenmedik sekilde yeniden cizilse bile kaybolmaz.
const assessmentDrafts=new Map();
function renderAssessment(){
 if(!user)return sectionHead('Oyuncu Değerlendir','Puan vermek için giriş yapmalısın.');
 if(!profile?.approved)return sectionHead('Oyuncu Değerlendir','Değerlendirme için onaylı hesap gerekiyor.');
 // Puan ozeti sorgusu basarisiz olsa bile ilk oy formunu engelleme.

 const everyone=orderedAssessmentPlayers();
 const focus=assessmentFocusRoster();
 assessmentPickerFocusId=focus.match?String(focus.match.id):null;
 if(!everyone.length)return sectionHead('Oyuncu Değerlendir','Değerlendirilecek oyuncu bulunmuyor.');
 weeklyIndex=Math.max(0,Math.min(weeklyIndex,everyone.length-1));
 const c=everyone[weeklyIndex],f=getFeatures(c),vote=myVotes.find(v=>String(v.target_id)===String(c.id));
 if(String(c.id)===String(user.id)){
  const picker='<select id="v70Target" class="text-input">'+everyone.map((p,i)=>'<option value="'+i+'" '+(i===weeklyIndex?'selected':'')+'>'+esc(formatPersonName(p.display_name))+(String(p.id)===String(user.id)?' · Ben':'')+'</option>').join('')+'</select>';
  return sectionHead('Oyuncu Değerlendir','Kendi kartını görüntüleyebilirsin; kendine puan veremezsin.',picker)
   +'<div class="assessment-layout"><div class="assessment-preview"><p class="soft">'+Number(c.v70_count??c.voter_count??0)+'/10 değerlendirme tamamlandı</p>'+assessmentCardHTML(c)+'</div><div class="assessment-panel"><h3>'+esc(formatPersonName(c.display_name))+'</h3><p class="notice">Kendine oy veremezsin. Bu ekran yalnızca kendi değerlendirmeni görüntülemek içindir.</p><div class="mode-buttons"><button type="button" class="btn ghost" data-assess-prev>← Önceki</button><button type="button" class="btn lime" disabled aria-disabled="true">Son oyuncudasın</button></div></div></div>';
 }

 const permission=assessmentPermission(c.id);
 const savedChange=permission.mode==='match'?myMatchRatingChanges.find(x=>String(x.target_id)===String(c.id)&&String(x.match_id)===String(permission.match.id)):null;
 const baseline=savedChange?.base_scores?.length===6?savedChange.base_scores:vote?.scores;
 const savedDeltas=savedChange?.deltas?.length===6?savedChange.deltas:null;
 const matchAlreadySubmitted=permission.mode==='match'&&!!savedChange;
 const votesReadWarning=ownVotesReadError?`<p class="notice">Oy geçmişin okunamadı: ${esc(ownVotesReadError)}. Yanlışlıkla ikinci oy kaydı yapılmaması için kaydetme devre dışı. Bu hata düzeltilmeli.</p>`:'';
 const summaryWarning=!v70Ready?'<p class="notice">Puan özeti alınamadı. Bu durum ilk değerlendirme yapmana engel değildir.</p>':'';
 const fields=f.map(([key,short,label],i)=>{
  const old=Number((permission.mode==='match'?baseline:vote?.scores)?.[i]||0);
  if(permission.mode==='match')return `<div class="v153-field"><div class="v153-field-head"><strong>${esc(label)}</strong><span class="v153-values">${old} → <b data-v153-result="${key}">${Math.max(1,Math.min(99,old+Number(savedDeltas?.[i]??0)))}</b></span></div><div class="v153-options" role="group" aria-label="${esc(label)} puan değişimi">${[-3,-2,-1,0,1,2,3].map(d=>{const draft=szfDeltaDrafts185.get(String(permission.match.id)+':'+String(c.id));const chosen=Number(draft?.[key]??savedDeltas?.[i]??0)===d;return `<button type="button" class="v185-choice ${chosen?'selected':''}" ${matchAlreadySubmitted?'disabled aria-disabled="true" title="Bu maçta bu oyuncuya oyunu zaten kaydettin"':''} data-v185-key="${key}" data-v185-value="${d}" aria-pressed="${chosen}">${d>0?'+'+d:d<0?'−'+Math.abs(d):'0'}</button>`}).join('')}</div></div>`;
  return `<label class="v70-rating-field"><span>${esc(label)}</span><input type="text" inputmode="numeric" pattern="[1-9][0-9]?" maxlength="2" autocomplete="off" autocorrect="off" spellcheck="false" class="text-input szf-score-entry" data-v70-score="${key}" required placeholder="Puan yaz (1–99)" ${permission.mode==='locked'?'disabled':''} value="${attrs(assessmentDrafts.get(String(c.id))?.[key]??vote?.scores?.[i]??'')}"></label>`;
 }).join('');
 const picker=`${focus.match?`<p class="soft">⚽ Önce birlikte oynadığın maçın kadrosu: ${esc(matchDateText(focus.match.match_date))}. Diğer oyuncular listenin sonunda.</p>`:''}<select id="v70Target" class="text-input">${everyone.map((c,i)=>`<option value="${i}" ${i===weeklyIndex?'selected':''}>${focus.ids.has(String(c.id))?'⚽ ':''}${esc(formatPersonName(c.display_name))}${focus.ids.has(String(c.id))?' · Son maç':''}</option>`).join('')}</select>`;
 const explain=permission.mode==='special'?'Hasan Limon için yalnızca Emre Can Kasar’a özel tek seferlik düzeltme. Altı puanı 1–99 arasında yeniden yaz. Kaydedince bu özel hak kalıcı olarak kapanır.':permission.mode==='first'?'İlk değerlendirme: maç şartı ve süre sınırı yok. Altı özelliğe 1–99 arasında puan ver. İlk 24 saat serbestçe düzeltebilirsin.':permission.mode==='free'?'İlk oyunun üzerinden henüz 24 saat geçmedi: ±3 yerine 1–99 puanlarını serbestçe düzeltebilirsin. Bu süre dolduktan sonra ortak maç güncellemesi açılır.':permission.mode==='match'?`Ortak maç sonrası güncelleme: ${esc(matchDateText(permission.match.match_date))}. Her özellik için −3 / −2 / −1 / 0 / +1 / +2 / +3 seç. Bu oyuncuya bu maçta yalnızca bir defa güncelleme gönderebilirsin. Onaydan sonra değiştirilemez.`:'Önceki verdiğin puanlar aşağıda görüntülenir ancak şu anda değiştirilemez. Yeni değişiklik için ortak maç sonrası değerlendirme penceresi açılmalıdır.';
 return sectionHead('Oyuncu Değerlendir','İlk puanlama serbest; sonraki değişiklikler yalnızca ortak maçtan sonra −3 / −2 / −1 / 0 / +1 / +2 / +3.',picker)
 +`<div class="assessment-layout"><div class="assessment-preview"><p class="soft">${Number(c.v70_count||0)}/10 değerlendirme tamamlandı</p>${assessmentCardHTML(c)}</div><div class="assessment-panel"><h3>${esc(formatPersonName(c.display_name))}</h3><p class="soft">${explain}</p>${summaryWarning}${votesReadWarning}${matchAlreadySubmitted?'<p class="notice">Bu maç için bu oyuncunun değerlendirmesini tamamladın. Tek oy hakkın kullanıldı; yeniden değiştiremezsin.</p>':''}${permission.mode==='locked'&&vote?'<p class="notice">Şu anda bu oyuncunun puanlarını değiştiremezsin.</p>':''}<form id="v70VoteForm" data-target="${attrs(c.id)}" data-mode="${permission.mode}" data-match="${attrs(permission.match?.id||'')}"><div class="v70-rating-fields">${fields}</div><div id="szf-live-rating" class="szf-live-rating" aria-live="polite">${permission.mode==='match'?`<strong id="v181-old-average">${baseline?.length===6?Math.round(baseline.reduce((sum,n)=>sum+Number(n),0)/6):'—'}</strong> <span class="v153-arrow">→</span> <strong id="v153-new-average">${baseline?.length===6?Math.round(baseline.map((v,i)=>Math.max(1,Math.min(99,Number(v)+Number(savedDeltas?.[i]||0)))).reduce((sum,n)=>sum+n,0)/6):'—'}</strong><p class="v153-help">Onayladığında puanın bir kez güncellenir; kart rating'i tüm geçerli oyların ortalamasıdır.</p>`:`Verdiğin genel rating: <strong>${baseline?.length===6?Math.round(baseline.reduce((sum,n)=>sum+Number(n),0)/6):'—'}</strong>`}</div><div class="szf-rating-save-status186" hidden role="status" aria-live="polite" style="margin:10px 0"></div><button class="btn lime" type="submit" id="v70SubmitBtn" ${permission.mode==='locked'||ownVotesReadError||matchAlreadySubmitted?'disabled':''}>${matchAlreadySubmitted?'Oy kaydedildi · Kilitli':permission.mode==='special'?'Tek seferlik puanlarımı kaydet':permission.mode==='match'?'Oyumu Güncelle (−3 / −2 / −1 / 0 / +1 / +2 / +3)':vote?'Puanlarımı düzelt':'Değerlendirmeyi kaydet'}</button></form><div class="mode-buttons"><button type="button" class="btn ghost" data-assess-prev ${weeklyIndex===0?'disabled aria-disabled="true" title="İlk oyuncudasın"':''}>← Önceki</button><button type="button" class="btn lime" data-assess-next ${weeklyIndex===everyone.length-1?'disabled aria-disabled="true" title="Son oyuncudasın"':''}>Sonraki →</button></div></div></div>`;
}
// v185: selections stay in memory until explicitly saved.
const szfDeltaDrafts185=new Map();
function szfDeltaKey185(form){return String(form.dataset.match)+':'+String(form.dataset.target);}
function szfSelected185(form,key){
 const draft=szfDeltaDrafts185.get(szfDeltaKey185(form));
 if(draft && Object.prototype.hasOwnProperty.call(draft,key)) return Number(draft[key]);
 const chosen=form.querySelector(`[data-v185-key="${key}"].selected`);
 return chosen?Number(chosen.dataset.v185Value):0;
}
function onDelta185(ev){
 const btn=ev.target.closest?.('[data-v185-key]');
 if(!btn)return;
 const form=btn.closest('#v70VoteForm');
 if(!form||form.dataset.mode!=='match'||btn.disabled)return;
 ev.preventDefault();ev.stopPropagation();
 const key=btn.dataset.v185Key, value=Number(btn.dataset.v185Value);
 const draftKey=szfDeltaKey185(form),draft=szfDeltaDrafts185.get(draftKey)||{};
 draft[key]=value;szfDeltaDrafts185.set(draftKey,draft);
 form.querySelectorAll('[data-v185-key]').forEach(b=>{
  if(b.dataset.v185Key!==key)return;
  const chosen=Number(b.dataset.v185Value)===value;
  b.classList.toggle('selected',chosen);
  b.setAttribute('aria-pressed',String(chosen));
 });
 updateMatchDeltaUI(form);
}
document.addEventListener('click',onDelta185,true);
function updateMatchDeltaUI(form){
 if(!form||form.dataset.mode!=='match')return;
 const target=String(form.dataset.target);
 const vote=myVotes.find(v=>String(v.target_id)===target);
 const saved=myMatchRatingChanges.find(x=>String(x.target_id)===target&&String(x.match_id)===String(form.dataset.match));
 const base=saved?.base_scores?.length===6?saved.base_scores:vote?.scores;
 if(!Array.isArray(base)||base.length!==6)return;
 const player=currentCards().find(c=>String(c.id)===target);
 const list=player?getFeatures(player):features;
 const selected=list.map(([key],i)=>{
  const delta=szfSelected185(form,key);
  const next=Math.max(1,Math.min(99,Number(base[i])+delta));
  const node=form.querySelector(`[data-v153-result="${key}"]`);
  if(node)node.textContent=String(next);
  return {delta,next};
 });
 const out=form.querySelector('#v153-new-average');
 if(out)out.textContent=String(Math.round(selected.reduce((n,v)=>n+v.next,0)/6));
 const btn=form.querySelector('#v70SubmitBtn');
 if(btn){
  // 0/0/0/0/0/0 is an intentional match assessment, not a disabled form.
  // The database is responsible for validating that a match update is allowed.
  btn.disabled=!!ownVotesReadError||!!saved;
  btn.setAttribute('aria-disabled',String(btn.disabled));
 }
}
let szfHasanEmreRevisionAvailable233=false;
const szfHasan233='d49f4c5a-0335-496c-a449-4be8894f9765';
const szfEmre233='adc1d072-3f2d-4bfd-b92e-bc6ce6cee8ea';
function assessmentPermission(target){
 if(String(user?.id)===szfHasan233&&String(target)===szfEmre233&&szfHasanEmreRevisionAvailable233)return {mode:'special',base:myVotes.find(v=>String(v.target_id)===String(target))?.scores,match:null};
 const vote=myVotes.find(v=>String(v.target_id)===String(target));
 if(!vote)return {mode:'first',base:null,match:null};
 const since=vote.first_submitted_at?new Date(vote.first_submitted_at).getTime():0;
 if(since&&Date.now()<since+86400000)return {mode:'free',base:vote.scores,match:null};
 const eligible=leagueMatches.filter(m=>{
  const begin=new Date(m.match_date).getTime()+3600000;
  if(Date.now()<begin||Date.now()>=begin+86400000)return false;
  const people=weeklyPlayers.filter(p=>String(p.match_id)===String(m.id));
  const guests=extras.guests.filter(g=>String(g.match_id)===String(m.id));
  const ids=new Set([...people.map(p=>String(p.player_id)),...guests.map(g=>String(g.linked_user_id||''))]);
  return ids.has(String(user?.id))&&ids.has(String(target));
 }).sort((a,b)=>new Date(b.match_date)-new Date(a.match_date));
 return eligible.length?{mode:'match',base:vote.scores,match:eligible[0]}:{mode:'locked',base:vote.scores,match:null};
}
let assessmentSaving=false;
async function saveAssessmentBeforeNavigation(nextIndex,isNext=false){
 if(assessmentSaving||szfRatingSaveInProgress186)return;
 const form=$('v70VoteForm');
 const nextPlayerId=orderedAssessmentPlayers()[nextIndex]?.id;
 if(!form){weeklyIndex=nextIndex;render();return;}
 if(form.dataset.mode==='match'){
  const target=String(form.dataset.target), match=String(form.dataset.match);
  const saved=myMatchRatingChanges.some(x=>String(x.target_id)===target&&String(x.match_id)===match);
  const draft=szfDeltaDrafts185.get(szfDeltaKey185(form));
  const changed=!!draft&&Object.values(draft).some(n=>Number(n)!==0);
  if(saved||!changed||!isNext){weeklyIndex=nextIndex;render();return;}
  if(ownVotesReadError){toast('Oy geçmişi okunamadı; kayıt yapılamıyor.',true);return;}
  if(!window.confirm('Puanlarınızı güncellemek istediğinize emin misiniz?'))return;
  assessmentSaving=true;
  try{
   await szfPerformRatingSave186(form);
   if(myMatchRatingChanges.some(x=>String(x.target_id)===target&&String(x.match_id)===match)){
    weeklyIndex=Math.max(0,orderedAssessmentPlayers().findIndex(p=>String(p.id)===String(nextPlayerId)));render();
   }
  }finally{assessmentSaving=false;}
  return;
 }
 if(form.dataset.mode==='locked'||form.dataset.mode==='special'){weeklyIndex=nextIndex;render();return;}
 const inputs=[...form.querySelectorAll('[data-v70-score]')];
 const target=form.dataset.target;
 const existing=myVotes.find(v=>String(v.target_id)===String(target));
 const original=Array.isArray(existing?.scores)?existing.scores.map(Number):null;
 const empty=inputs.every(input=>input.value.trim()==='');
 const scores=inputs.map(input=>Number(input.value));
 // Tamamen bos yeni bir degerlendirmeyi gec; fakat yarim girilmis puanlari kaybetme.
 if(empty&&!original){weeklyIndex=nextIndex;render();return;}
 if(inputs.length!==6||inputs.some(input=>input.value.trim()==='')||scores.some(n=>!Number.isInteger(n)||n<1||n>99)){
  toast('Geçiş için altı özelliğin tamamına 1–99 arasında puan gir.',true);
  return;
 }
 const unchanged=original&&original.length===6&&scores.every((n,i)=>n===original[i]);
 if(unchanged){weeklyIndex=nextIndex;render();return;}
 if(isNext&&!window.confirm(original?'Puanlarınızı güncellemek istediğinize emin misiniz?':'Puanlarınızı kaydetmek istediğinize emin misiniz?'))return;
 if(ownVotesReadError){toast('Oy geçmişi okunamadı; kayıt yapılamıyor.',true);return;}
 assessmentSaving=true;
 form.querySelectorAll('button,input').forEach(el=>el.disabled=true);
 document.querySelectorAll('[data-assess-prev],[data-assess-next]').forEach(el=>el.disabled=true);
 const picker=$('v70Target');if(picker)picker.disabled=true;
 try{
  const {error}=await db.rpc('szf_submit_rating_v148',{p_target:target,p_scores:scores,p_match:null});
  if(error)throw error;
  // Veritabanina yazilan puanlari yeniden okuyarak kaydi dogrula.
  const verify=await db.from('szf_ratings_v70').select('scores').eq('voter_id',user.id).eq('target_id',target).maybeSingle();
  if(verify.error)throw verify.error;
  const persisted=verify.data?.scores;
  if(!Array.isArray(persisted)||persisted.length!==6||!scores.every((n,i)=>Number(persisted[i])===n)){
   throw new Error('Kayit dogrulanamadi; verdigin puanlar sunucuda gorunmuyor.');
  }
  assessmentDrafts.delete(String(target));
  await loadProfileAndCards();
  const sortedAfterSave=orderedAssessmentPlayers();
  weeklyIndex=Math.max(0,sortedAfterSave.findIndex(p=>String(p.id)===String(nextPlayerId)));
  render();
  toast('Puanların kaydedildi ve doğrulandı.');
 }catch(error){
  // Hata durumunda kullanicinin girdigi degerleri koru; sayfayi yeniden cizme.
  form.querySelectorAll('button,input').forEach(el=>el.disabled=false);
  const submit=$('v70SubmitBtn');if(submit)submit.disabled=false;
  document.querySelectorAll('[data-assess-prev],[data-assess-next]').forEach(el=>{el.disabled=el.hasAttribute('title')&&(/İlk oyuncu|Son oyuncu/.test(el.title));});
  if(picker){picker.disabled=false;picker.value=String(weeklyIndex);}
  toast('Puanlar kaydedilemedi, oyuncu değişmedi: '+formatError(error),true);
 }finally{assessmentSaving=false;}
}
// v186: A persistent save handler, independent of bindContent() and re-renders.
// The form can be replaced by render(), so its own submit listener is fragile.
let szfRatingSaveInProgress186=false;
function szfRatingStatus186(form,message,isError=false){
 const panel=form?.querySelector('.szf-rating-save-status186');
 if(panel){panel.textContent=message;panel.hidden=false;panel.style.color=isError?'#ffb4ae':'#cfff9e';}
 if(message)toast(message,isError);
}
async function szfPerformRatingSave186(form){
 if(szfRatingSaveInProgress186)return;
 if(form.dataset.mode==='match'){
  const target=String(form.dataset.target);
  const existing=myMatchRatingChanges.find(x=>String(x.target_id)===target&&String(x.match_id)===String(form.dataset.match));
  if(existing){szfRatingStatus186(form,'Bu oyuncu için bu maçtaki tek değerlendirme hakkını kullandın.',true);return;}
  const card=currentCards().find(c=>String(c.id)===target);
  const choices=(card?getFeatures(card):features).map(([key])=>szfSelected185(form,key));
  if(choices.length!==6||choices.some(n=>![-3,-2,-1,0,1,2,3].includes(n))){szfRatingStatus186(form,'Seçimlerin geçersiz.',true);return;}
  const labels=(card?getFeatures(card):features).map(([, ,label],i)=>`${label}: ${choices[i]>0?'+'+choices[i]:choices[i]}`);
  const message=`${card?.display_name||'Bu oyuncu'} için seçimlerin:\n${labels.join('  |  ')}\n\nEmin misin? Onayladıktan sonra bu maç için bu oyuncunun oyunu bir daha değiştiremeyeceksin.`;
  if(!window.confirm(message))return;
 }
 szfRatingSaveInProgress186=true;
 const button=form.querySelector('#v70SubmitBtn');
 if(button){button.disabled=true;button.textContent='Kaydediliyor…';}
 szfRatingStatus186(form,'Değerlendirme gönderiliyor…');
 try{
  await submitV70Vote({preventDefault(){},currentTarget:form});
 }catch(err){
  console.error('SZF rating save failed:',err);
  szfRatingStatus186(form,'Kaydedilemedi: '+formatError(err),true);
 }finally{
  szfRatingSaveInProgress186=false;
  const live=document.querySelector('#v70VoteForm');
  if(live===form){
   if(button){const locked=form.dataset.mode==='match'&&myMatchRatingChanges.some(x=>String(x.target_id)===String(form.dataset.target)&&String(x.match_id)===String(form.dataset.match));button.disabled=locked;button.textContent=locked?'Oy kaydedildi · Kilitli':form.dataset.mode==='match'?'Oyumu Güncelle (−3 / −2 / −1 / 0 / +1 / +2 / +3)':'Değerlendirmeyi kaydet';}
   if(form.dataset.mode==='match')updateMatchDeltaUI(form);
  }
 }
}
// Capture the actual click rather than depending on a form-specific handler.
document.addEventListener('click',event=>{
 const submit=event.target.closest?.('#v70VoteForm #v70SubmitBtn');
 if(!submit)return;
 event.preventDefault();event.stopImmediatePropagation();
 const form=submit.closest('#v70VoteForm');
 if(form && !submit.disabled)void szfPerformRatingSave186(form);
},true);
document.addEventListener('submit',event=>{
 if(event.target?.id!=='v70VoteForm')return;
 event.preventDefault();event.stopImmediatePropagation();
 if(!szfRatingSaveInProgress186)void szfPerformRatingSave186(event.target);
},true);

async function submitV70Vote(e){
 e.preventDefault();const form=e.currentTarget,target=form.dataset.target;
 const existing=myVotes.find(v=>String(v.target_id)===String(target));
 const permission=assessmentPermission(target);
 if(permission.mode==='locked')return toast('Ortak maç sonrasındaki değerlendirme saatini beklemelisin.',true);
 if(permission.mode==='special'&&!window.confirm('Emre Can için altı puanını kaydettiğinde tek seferlik düzeltme hakkın kapanacak. Emin misin?'))return;
 let scores;
 if(permission.mode==='match'){
  if(myMatchRatingChanges.some(x=>String(x.target_id)===String(target)&&String(x.match_id)===String(permission.match?.id)))return szfRatingStatus186(form,'Bu maçta bu oyuncuya oyunu zaten kaydettin. İkinci kez değişiklik yapılamaz.',true);
  if(String(permission.match?.id)!==String(form.dataset.match))return toast('Maç penceresi değişti; sayfayı yenile.',true);
  const card=currentCards().find(c=>String(c.id)===String(target));
  const delta=(card?getFeatures(card):features).map(([key])=>szfSelected185(form,key));
  if(delta.length!==6||delta.some(x=>![-3,-2,-1,0,1,2,3].includes(x)))return toast('Geçersiz puan değişikliği.',true);
  scores=delta;
 }else{
  const inputs=[...form.querySelectorAll('[data-v70-score]')];scores=inputs.map(x=>Number(x.value));
  if(scores.length!==6||inputs.some(x=>x.value.trim()==='')||scores.some(n=>!Number.isInteger(n)||n<1||n>99))return toast('Altı özelliğe de 1–99 arasında tam sayı gir.',true);
 }
 const btn=form.querySelector('[type=submit]');if(btn)btn.disabled=true;
 const {error}=permission.mode==='special'?await db.rpc('szf_hasan_emre_revision_submit_v233',{p_scores:scores}):await db.rpc('szf_submit_rating_v148',{p_target:target,p_scores:scores,p_match:permission.mode==='match'?permission.match.id:null});
 if(!error&&permission.mode==='special')szfHasanEmreRevisionAvailable233=false;
 if(error){if(btn)btn.disabled=false;return szfRatingStatus186(form,'Puan kaydedilemedi: '+formatError(error),true);}
 assessmentDrafts.delete(String(target));
 await loadProfileAndCards();
 if(permission.mode==='match') {
  const saved=await db.rpc('szf_my_match_rating_changes_v177');
  if(saved.error)return szfRatingStatus186(form,'Puan kaydedildi ancak değişiklik geçmişi okunamadı: '+formatError(saved.error),true);
  myMatchRatingChanges=saved.data||[];
  const check=myMatchRatingChanges.find(x=>String(x.target_id)===String(target)&&String(x.match_id)===String(permission.match.id));
  if(!check||!Array.isArray(check.deltas)||!scores.every((n,i)=>Number(check.deltas[i])===n))return szfRatingStatus186(form,'Kaydedilen ±3 seçimi doğrulanamadı. Yenile ve tekrar kontrol et.',true);
 }
 if(permission.mode==='match')szfDeltaDrafts185.delete(String(permission.match.id)+':'+String(target));
 weeklyIndex=Math.max(0,orderedAssessmentPlayers().findIndex(c=>String(c.id)===String(target)));
 render();toast('Değerlendirme kaydedildi ve kontrol edildi.');
}

function matchTitleInfo(raw){
 const val=String(raw||'');
 const i=val.lastIndexOf(' [Saha: ');
 return i>=0 && val.endsWith(']')?{title:val.slice(0,i),venue:val.slice(i+8,-1)}:{title:val,venue:''};
}
function matchDateText(date){
 return new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Istanbul'}).format(new Date(date));
}
function matchDay(date){
 const d=new Date(date);
 return {day:new Intl.DateTimeFormat('tr-TR',{day:'2-digit',timeZone:'Europe/Istanbul'}).format(d),
 month:new Intl.DateTimeFormat('tr-TR',{month:'short',timeZone:'Europe/Istanbul'}).format(d),
 weekday:new Intl.DateTimeFormat('tr-TR',{weekday:'short',timeZone:'Europe/Istanbul'}).format(d)};
}
function pitchFormation(entries){
 const slots=['KL','DEF','DEF','DEF','ORT','ORT','FOR'];
 const roleCost=(p,role)=>{
  const primary=String(p.position||'ORT').toUpperCase();
  const secondary=String(p.secondary_position||'').toUpperCase();
  if(primary===role)return 0;
  if(secondary===role)return 1;
  if(primary==='KL')return role==='KL'?0:10000;
  if(role==='KL')return 700;
  if((primary==='DEF'&&role==='FOR')||(primary==='FOR'&&role==='DEF'))return 10000;
  if(primary==='DEF'&&role==='ORT'||primary==='FOR'&&role==='ORT'||primary==='ORT'&&(role==='DEF'||role==='FOR'))return 20;
  return 400;
 };
 if(entries.length!==7)return entries.map((p,i)=>({...p,assigned_role:slots[i]||p.position}));
 // v196: 7! kombinasyon yerine en fazla 128 maske x 7 aday;
 // eşit puanda eskisi gibi kadrodaki ilk oyuncu tercih edilir.
 const memo=new Map();
 const bestCost=mask=>{
  if(mask===127)return 0;
  if(memo.has(mask))return memo.get(mask);
  const slot=slots[mask.toString(2).replace(/0/g,'').length];
  let best=Infinity;
  for(let i=0;i<7;i++){
   if(mask&(1<<i))continue;
   const cost=roleCost(entries[i],slot)+bestCost(mask|(1<<i));
   if(cost<best)best=cost;
  }
  memo.set(mask,best);
  return best;
 };
 const result=[];
 let mask=0;
 for(let slotIndex=0;slotIndex<7;slotIndex++){
  const target=bestCost(mask);
  for(let i=0;i<7;i++){
   if(mask&(1<<i))continue;
   const next=mask|(1<<i);
   if(roleCost(entries[i],slots[slotIndex])+bestCost(next)===target){
    result.push({...entries[i],assigned_role:slots[slotIndex]});
    mask=next;
    break;
   }
  }
 }
 return result.length===7?result:entries.map((p,i)=>({...p,assigned_role:slots[i]||p.position}));
}
// Saha dizilisi ve otomatik dengeleme ayni guncel puani kullanir.
// 10 oy altinda kart gizli kalir; yalnizca takim ortalamasinda ara puan kullanilir.
function szfTeamPlayerRating(card){
 const count=Number(card?.v70_count??card?.voter_count??0);
 const interim=Number(card?.team_builder_rating);
 const published=Number(card?.overall_rating);
 if(count>0 && count<10 && Number.isFinite(interim) && interim>=1 && interim<=99)return interim;
 return Number.isFinite(published) && published>=1 && published<=99 ? published : 70;
}
function szfMatchTeamRating(people,guests,color){
 const vals=[];
 people.filter(x=>x.team_color===color).forEach(x=>{
  const card=currentCards().find(c=>String(c.id)===String(x.player_id));
  vals.push(szfTeamPlayerRating(card));
 });
 guests.filter(x=>x.team_color===color).forEach(x=>{
  const card=linkedCard(x);
  vals.push(card?szfTeamPlayerRating(card):guestTeamRating(x));
 });
 return vals.length?`${(vals.reduce((a,b)=>a+b,0)/vals.length).toLocaleString('tr-TR',{minimumFractionDigits:1,maximumFractionDigits:1})} GEN`:'—';
}
function scoreEntryAllowed(id){const m=leagueMatches.find(x=>String(x.id)===String(id));return !!m&&Date.now()>=new Date(m.match_date).getTime()+3600000;}
function matchBlock(m){
 const people=weeklyPlayers.filter(x=>x.match_id===m.id);
 const guests=extras.guests.filter(x=>x.match_id===m.id&&!((x.linked_user_id)&&weeklyPlayers.some(p=>String(p.match_id)===String(m.id)&&String(p.player_id)===String(linkedPlayerId(x)))));
 const queue=extras.waitlist.filter(x=>String(x.match_id)===String(m.id)).sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')));
 const myQueue=queue.find(x=>String(x.player_id)===String(user.id));
 const reserveList=m.status!=='completed'&&new Date(m.match_date).getTime()>Date.now()?renderReservePlayers(m,queue):'';
 const mine=people.some(x=>x.player_id===user.id);
 const declined=matchDeclines.some(x=>String(x.match_id)===String(m.id)&&String(x.player_id)===String(user.id));
 const selfConfirmed=!declined&&people.some(x=>String(x.player_id)===String(user.id)&&x.self_confirmed===true);
 const scoreEntryReady=Date.now()>=new Date(m.match_date).getTime()+60*60*1000;
 const completed=m.status==='completed'||new Date(m.match_date).getTime()<=Date.now(),agedMatch=m.status==='completed'&&Date.now()-new Date(m.mvp_started_at||m.match_date).getTime()>=86400000,d=matchDay(m.match_date),t=matchTitleInfo(m.title);
 const creator=publicProfiles.find(p=>String(p.id)===String(m.created_by))||currentCards().find(p=>String(p.id)===String(m.created_by))||(String(profile?.id)===String(m.created_by)?profile:null);
 const creatorName=formatPersonName(creator?.display_name||'');
 const mayEditMatch=adminInfo||canDeleteMatch||String(m.created_by)===String(user?.id);
 const players=people.map(x=>currentCards().find(p=>p.id===x.player_id)).filter(Boolean);
 const roster=players.length?players.map(c=>{const entry=people.find(p=>p.player_id===c.id);const locked=entry?.self_confirmed===true;return `<div class="roster-person"><span>${esc(formatPersonName(c.display_name))} ${locked?'<small>✓ Kendi onayı</small>':'<small>Oyuncu Ekle</small>'}</span>${entry?.team_color==='red'?' 🔴 Kırmızı':entry?.team_color==='white'?' ⚪ Beyaz':''}${!completed&&(c.id===user.id||!locked||adminInfo||canDeleteMatch)?`<button class="btn small ghost" data-remove-roster="${attrs(m.id)}" data-playerid="${attrs(c.id)}">Çıkar</button>`:''}</div>`}).join(''):'Henüz katılımcı yok.';
 const guestRoster=guests.map(g=>`<div class="roster-person"><span>${esc(formatPersonName(guestDisplayName(g)))} <small>${linkedPlayerId(g)?'Kayıtlı oyuncu':'Misafir · takım dengesi: 70'}</small></span>${!completed?`<div class="guest-roster-actions">${g.team_color?`<span class="guest-team-badge">${esc(g.team_color==='red'?'🔴 Kırmızı':'⚪ Beyaz')}</span>`:''}<button class="btn small ghost" data-remove-guest="${attrs(g.id)}">Çıkar</button>${adminInfo?`<select data-link-guest="${attrs(g.id)}"><option value="">${linkedPlayerId(g)?'Eşleşti · değiştir':'Hesapla eşleştir'}</option>${currentCards().map(c=>`<option value="${attrs(c.id)}" ${g.linked_user_id===c.id?'selected':''}>${esc(formatPersonName(c.display_name))}</option>`).join('')}</select>`:''}</div>`:`${esc(g.team_color==='red'?'🔴':g.team_color==='white'?'⚪':'')}${adminInfo?`<select data-link-guest="${attrs(g.id)}"><option value="">${linkedPlayerId(g)?'Eşleşti · değiştir':'Hesapla eşleştir'}</option>${currentCards().map(c=>`<option value="${attrs(c.id)}" ${g.linked_user_id===c.id?'selected':''}>${esc(formatPersonName(c.display_name))}</option>`).join('')}</select>`:''}`}</div>`).join('');
 const historyEntries=[...people.map(x=>({id:x.player_id,guest:false,name:currentCards().find(c=>String(c.id)===String(x.player_id))?.display_name||'Oyuncu',team:x.team_color,linked:true})),...guests.map(g=>({id:g.id,guest:true,name:guestDisplayName(g),team:g.team_color,linked:!!linkedPlayerId(g)}))];
 const historyRow=x=>`<div class="szf-history-player"><span>${esc(formatPersonName(x.name))}${x.guest&&!x.linked?' <small>(Misafir)</small>':''}</span><div class="szf-history-actions">${x.guest&&!x.linked?`<button type="button" class="btn small lime" data-open-guest-link="${attrs(x.id)}">Eşleştir</button>`:''}<select aria-label="Takım değiştir" data-history-team="${attrs(x.id)}" data-history-guest="${x.guest?'1':'0'}" data-history-match="${attrs(m.id)}"><option value="" ${!x.team?'selected':''}>Takımsız</option><option value="red" ${x.team==='red'?'selected':''}>🔴 Kırmızı</option><option value="white" ${x.team==='white'?'selected':''}>⚪ Beyaz</option></select></div></div>`;
 const historicAssign=adminInfo&&completed?`<section class="szf-historic-assign"><h4>🛠 Geçmiş Maç Takımlarını Düzenle</h4><div class="szf-history-columns"><div class="szf-history-red"><h4>🔴 Kırmızı (${historyEntries.filter(x=>x.team==='red').length}/7)</h4>${historyEntries.filter(x=>x.team==='red').map(historyRow).join('')}</div><div class="szf-history-white"><h4>⚪ Beyaz (${historyEntries.filter(x=>x.team==='white').length}/7)</h4>${historyEntries.filter(x=>x.team==='white').map(historyRow).join('')}</div></div>${historyEntries.some(x=>!x.team)?`<details><summary>Takımı belirlenmemiş oyuncular (${historyEntries.filter(x=>!x.team).length})</summary>${historyEntries.filter(x=>!x.team).map(historyRow).join('')}</details>`:''}</section>`:'';
 const teamsReady=people.filter(x=>x.team_color==='red').length+guests.filter(x=>x.team_color==='red').length===7 && people.filter(x=>x.team_color==='white').length+guests.filter(x=>x.team_color==='white').length===7;
 const positionHTML=(color)=>{
 const rosterEntries=[...people.filter(x=>x.team_color===color).map(x=>{const p=currentCards().find(c=>String(c.id)===String(x.player_id));return {id:x.player_id,name:p?.display_name||'Oyuncu',number:p?.jersey_number||publicProfiles.find(z=>String(z.id)===String(x.player_id))?.jersey_number||'',position:p?.position||'ORT',secondary_position:p?.secondary_position||''}}),...guests.filter(x=>x.team_color===color).map(x=>({id:x.id,name:guestDisplayName(x),number:x.jersey_number||'',position:x.position||'ORT',secondary_position:x.secondary_position||''}))];
 const formed=pitchFormation(rosterEntries);
 const rows=[['FOR'],['ORT'],['DEF'],['KL']].map((types,idx)=>{
  const players=formed.filter(x=>types.includes(x.assigned_role));
  return `<div class="szf-formation-line szf-formation-line-${idx}">${players.map(x=>`<div class="szf-pitch-player"><span class="szf-pitch-shirt">${esc(x.assigned_role)}</span><strong>${esc(formatPersonName(x.name))}</strong></div>`).join('')}</div>`;
 }).join('');
 return `<div class="szf-pitch-side"><b>${color==='red'?'🔴 KIRMIZI':'⚪ BEYAZ'} · 1-3-2-1 <span class="szf-team-mean">Ort. ${szfMatchTeamRating(people,guests,color)}</span></b><div class="szf-pitch szf-formation">${rosterEntries.length===7?rows:'<small>Takım henüz oluşturulmadı</small>'}</div></div>`;
};
 const keeperFor=color=>{
  const roster=[
   ...people.filter(x=>x.team_color===color).map(x=>{const p=currentCards().find(c=>String(c.id)===String(x.player_id));return {id:String(x.player_id),guest:false,name:p?.display_name||'Oyuncu',position:p?.position||'ORT',secondary_position:p?.secondary_position||''}}),
   ...guests.filter(x=>x.team_color===color).map(g=>{const p=linkedCard(g);return {id:String(g.id),guest:true,name:guestDisplayName(g),position:p?.position||g.position||'ORT',secondary_position:p?.secondary_position||g.secondary_position||''}})
  ];
  return roster.length===7?pitchFormation(roster).find(x=>x.assigned_role==='KL'):null;
 };
 const redKeeper=teamsReady?keeperFor('red'):null;
 const whiteKeeper=teamsReady?keeperFor('white'):null;
 const events=extras.events.filter(x=>x.match_id===m.id);const goals=events.filter(x=>x.kind==='goal');const assists=events.filter(x=>x.kind==='assist');const ownGoals=events.filter(x=>x.kind==='own_goal');
 const playerName=(id,guest)=>guest?(guests.find(x=>String(x.id)===String(id))?.linked_user_id?currentCards().find(c=>String(c.id)===String(guests.find(x=>String(x.id)===String(id)).linked_user_id))?.display_name:guests.find(x=>String(x.id)===String(id))?.display_name)||'Misafir':currentCards().find(x=>x.id===id)?.display_name||'Oyuncu';
 const eventHTML=(arr)=>arr.map(x=>`<div class="szf-event-line">${esc(playerName(x.player_id||x.guest_id,!!x.guest_id))} ${adminInfo?`<button class="btn small ghost" data-delete-event="${attrs(x.id)}">Sil</button>`:''}</div>`).join('')||'<p class="soft">Henüz kayıt yok.</p>';
 const mv=mvpStates[String(m.id)]||{};
 const mvpOpen=mv.open===true;
 const mvpVoted=mv.voted===true;
 const mvpEligible=mv.eligible===true||people.some(x=>String(x.player_id)===String(user?.id))||guests.some(g=>String(g.linked_user_id)===String(user?.id));
 const mvpCount=Number(mv.vote_count||0);
 const mvpDeadline=mv.deadline?matchDateText(mv.deadline):'';
 const mvpWinnerNames=(mv.winners||[]).map(x=>String(x).startsWith('g:')?playerName(String(x).slice(2),true):playerName(String(x).replace(/^p:/,''),false));
 const mvpTotals=mv.finished?(mv.totals||[]).map(x=>`${esc(formatPersonName(String(x.target).startsWith('g:')?playerName(String(x.target).slice(2),true):playerName(String(x.target).replace(/^p:/,''),false)))}: ${Number(x.votes)} oy`).join(' · '):'';
 const mvpCandidates=[...people.map(x=>({key:'p:'+x.player_id,name:playerName(x.player_id,false)})),...guests.filter(g=>!linkedPlayerId(g)||!people.some(p=>String(p.player_id)===String(linkedPlayerId(g)))).map(g=>({key:'g:'+g.id,name:playerName(g.id,true),guest:!linkedPlayerId(g)}))];
 const mvpMarkup=new Date(m.match_date).getTime()<=Date.now()?`<section class="szf-mvp-panel"><h4>🏆 Maçın Adamı</h4>${!mvpEnabled?`<p class="soft">Maçın Adamı sistemi için SZF_v130_MVP_Gizlilik.sql dosyasını Supabase SQL Editor üzerinde çalıştır.</p>`:mvpOpen?`<p class="soft">Oy kullanabilenler: maçın kayıtlı oyuncuları. Oy tercihleri ve sayıları oylama bitene kadar gizlidir</p>${szfMvpCountdownMarkup(mv.deadline,m.id)}<p class="soft">Kullanılan oy: <strong data-mvp-live-count="${attrs(m.id)}">${mvpCount}/${mv.eligible_count??14}</strong></p>${szfMvpPendingMarkup(mv,m.id)}${mvpVoted?'<p class="soft">Oyun kaydedildi.</p>':mvpEligible?`<div class="szf-mvp-options">${mvpCandidates.filter(x=>x.key!=='p:'+user.id && !guests.some(g=>x.key==='g:'+g.id&&String(linkedPlayerId(g))===String(user.id))).map(x=>`<label class="szf-mvp-option"><input type="radio" name="mvp-${attrs(m.id)}" value="${attrs(x.key)}"><span>${esc(formatPersonName(x.name))}${x.guest?' (Misafir)':''}</span></label>`).join('')}</div><button class="btn lime" data-mvp="${attrs(m.id)}">Oyumu Onayla</button>`:`<p class="soft">Oy vermek için bu maçın kayıtlı oyuncusu olmalısın.</p>`}`:`<p>${mvpCount===0?'Oylama sona erdi; oy kullanılmadı.':mvpWinnerNames.length>1?'Beraberlik: '+esc(mvpWinnerNames.join(', '))+' · '+mv.winning_votes+' oy':'🏆 '+esc(mvpWinnerNames[0]||'Sonuç bekleniyor')+' · '+mv.winning_votes+' oy'}</p><p class="soft">Toplam ${mvpCount} oy kullanıldı.</p><p class="soft">${mvpTotals}</p>`}</section>`:'';
 const eventPeople=[...people.map(x=>({value:'p:'+x.player_id,name:playerName(x.player_id,false)})),...guests.filter(g=>!linkedPlayerId(g)||!people.some(p=>String(p.player_id)===String(linkedPlayerId(g)))).map(g=>({value:'g:'+g.id,name:guestDisplayName(g)+(linkedPlayerId(g)?'':' (misafir)')}))];
 const eventPersonOptions=eventPeople.map(x=>`<option value="${attrs(x.value)}">${esc(formatPersonName(x.name))}</option>`).join('');

 const szfTeamGoalEditor=()=>{
  const playerSide=g=>g.guest_id?guests.find(x=>String(x.id)===String(g.guest_id))?.team_color:people.find(x=>String(x.player_id)===String(g.player_id))?.team_color;
  const eventName=g=>playerName(g.player_id||g.guest_id,!!g.guest_id);
  const rows=color=>{
   const teamGoals=events.filter(g=>{
    const side=playerSide(g);
    return g.kind==='goal'?side===color:g.kind==='own_goal'?Boolean(side)&&side!==color:false;
   });
   return teamGoals.length?teamGoals.map(g=>{
    const a=assists.find(x=>String(x.goal_event_id||'')===String(g.id));
    return '<div class="szf-v191-event-row"><span><strong>'+esc(eventName(g))+'</strong>'+(g.kind==='own_goal'?' <small>(KK)</small>':a?' <small>('+esc(eventName(a))+')</small>':'')+'</span>'+(adminInfo?'<button class="btn small ghost" data-delete-event="'+attrs(g.id)+'">Sil</button>':'')+'</div>';
   }).join(''):'<p class="soft">Henüz kayıt yok.</p>';
  };
  return '<div class="szf-v191-goal-columns"><section class="szf-v191-goal-red"><h5>🔴 KIRMIZI · '+events.filter(g=>g.kind==='goal'&&playerSide(g)==='red'||g.kind==='own_goal'&&playerSide(g)==='white').length+' GOL</h5>'+rows('red')+'</section><section class="szf-v191-goal-white"><h5>⚪ BEYAZ · '+events.filter(g=>g.kind==='goal'&&playerSide(g)==='white'||g.kind==='own_goal'&&playerSide(g)==='red').length+' GOL</h5>'+rows('white')+'</section></div>';
 };
 const detailHTML=`<div class="szf-extra-details">${teamsReady?'':`<h4>👥 Takım Kadroları</h4><div class="team-cols szf-saved-rosters">${['red','white'].map(color=>{const arr=[...people.filter(x=>x.team_color===color).map(x=>({name:currentCards().find(c=>String(c.id)===String(x.player_id))?.display_name||'Oyuncu',pos:currentCards().find(c=>String(c.id)===String(x.player_id))?.position||'—'})),...guests.filter(x=>x.team_color===color).map(x=>({name:guestDisplayName(x),pos:linkedCard(x)?.position||x.position||'—'}))];return `<div class="team-result"><h3>${color==='red'?'🔴 Kırmızı takım':'⚪ Beyaz takım'} (${arr.length}/7)</h3><ol>${arr.map(p=>`<li><b>${esc(p.pos)}</b> · ${esc(formatPersonName(p.name))}</li>`).join('')||'<li>Henüz oyuncu atanmadı.</li>'}</ol></div>`}).join('')}</div>`}<h4>Maç Sonucu</h4>${adminInfo&&m.status!=='completed'?`<p class="soft">Skoru kaydettiğinde maç otomatik sonuçlandırılır; gol ve asistleri aynı ekrandan düzenleyebilirsin.</p>`:''}${adminInfo?`<div class="szf-inline-forms"><label>🔴 Kırmızı <input type="number" min="0" max="99" id="score-red-${attrs(m.id)}" value="${m.red_score??''}" placeholder="Gol"></label><label>⚪ Beyaz <input type="number" min="0" max="99" id="score-white-${attrs(m.id)}" value="${m.white_score??''}" placeholder="Gol"></label><label>İlk yarı 🔴 <input type="number" min="0" max="99" id="half-red-${attrs(m.id)}" value="${m.half_red_score??''}" placeholder="Gol"></label><label>İlk yarı ⚪ <input type="number" min="0" max="99" id="half-white-${attrs(m.id)}" value="${m.half_white_score??''}" placeholder="Gol"></label><label>Penaltı <select id="penalty-${attrs(m.id)}"><option value="">Bilinmiyor</option><option value="yes" ${m.penalty_occurred===true?'selected':''}>Oldu</option><option value="no" ${m.penalty_occurred===false?'selected':''}>Olmadı</option></select></label>${[['first-goal','İlk golü atan takım',m.first_goal_team],['last-goal','Son golü atan takım',m.last_goal_team]].map(([k,l,v])=>`<label>${l}<select id="${k}-${attrs(m.id)}"><option value="">Bilinmiyor / Gol yok</option><option value="red" ${v==='red'?'selected':''}>Kırmızı</option><option value="white" ${v==='white'?'selected':''}>Beyaz</option></select></label>`).join('')}<label>Kendi kalesine gol <select id="own-goal-${attrs(m.id)}"><option value="">Bilinmiyor</option><option value="yes" ${m.own_goal_occurred===true?'selected':''}>Oldu</option><option value="no" ${m.own_goal_occurred===false?'selected':''}>Olmadı</option></select></label><button class="btn small lime" data-save-score="${attrs(m.id)}">Sonucu Kaydet</button></div>`:`<p>🔴 ${m.red_score??'—'} – ${m.white_score??'—'} ⚪</p>`}<h4>Gol ve asistler</h4>${szfTeamGoalEditor()}${adminInfo?`<div class="szf-inline-forms"><select id="event-person-${attrs(m.id)}"><option value="">Oyuncu seç</option>${eventPersonOptions}</select><select id="event-kind-${attrs(m.id)}"><option value="goal">Gol</option><option value="own_goal">Kendi Kalesine Gol (KK)</option></select><select id="event-assist-${attrs(m.id)}"><option value="">Asist yok</option>${eventPersonOptions}</select><button class="btn small lime" data-add-event="${attrs(m.id)}">Golü kaydet</button></div>`:''}${mvpMarkup}${szfWeeklyAwardsMarkup(m)}</div>`;
 const result=completed?({red:'🔴 Kırmızı takım kazandı',draw:'🤝 Beraberlik',white:'⚪ Beyaz takım kazandı'}[m.result]||'Maç tamamlandı'):'';
 return `<article class="match-new-card ${selectedMatchTab==='history'?'szf-history-compact':''}">${selectedMatchTab==='history'?`<button type="button" class="szf-history-toggle" data-roster="${attrs(m.id)}" aria-label="Maç ayrıntılarını aç veya kapat"><span>${esc(d.day)} ${esc(d.month)} · ${esc(t.title)}</span><strong>🔴 ${m.red_score??'—'} - ${m.white_score??'—'} ⚪</strong><span>Detaylar ▾</span></button>`:''}<div class="match-date-box"><small>${esc(d.weekday)}</small><strong>${esc(d.day)}</strong><span>${esc(d.month)}</span></div>
 <div class="match-new-body"><div class="match-badges"><span class="match-status ${completed?'ended':''}">${completed?'TAMAMLANDI':m.status==='open'?'KAYIT AÇIK':'KAYIT KAPALI'}</span><span>${esc(matchDateText(m.match_date).split(' ').slice(-1)[0])}</span></div>
 <h3>${esc(t.title)}</h3>${t.venue?`<p class="match-venue">⌖ ${esc(t.venue)}</p>`:''}<p class="match-creator">Maçı oluşturan: <span>${esc(creatorName||'Bilinmiyor')}</span></p>${completed?`<strong class="match-result">${result}</strong>`:''}
 <p class="match-count">${people.length+guests.length} / 14 katılımcı ${mine?'· Sen kayıtlısın':myQueue?'· Yedek sırası: '+(queue.indexOf(myQueue)+1):declined?'· Katılamayacağını bildirdin':''}</p>
 <div class="match-new-actions">${!completed&&m.status==='open'?`<button class="btn small ${selfConfirmed?'lime':'ghost'}" data-join="${attrs(m.id)}" aria-pressed="${selfConfirmed}">${selfConfirmed?'Katılıyorum ✓':myQueue?'Yedek listedesin ✓':!mine&&people.length+guests.length>=14?'Yedek Ol':'Katılıyorum'}</button><button class="btn small ${declined?'lime':'ghost'}" data-decline="${attrs(m.id)}" aria-pressed="${declined}">${declined?'Katılamıyorum ✓':'Katılamıyorum'}</button>`:''}
 ${!completed&&m.status==='open'&&myQueue?`<button class="btn small ghost" data-leave-queue="${attrs(m.id)}">Yedekten çık</button>`:''}${!completed&&!teamsReady&&String(nextTeamMatch()?.id)===String(m.id)?`<button class="btn small lime" data-inline-build="${attrs(m.id)}">⚖ Takımı Kur</button>`:''}${!completed?`<button class="btn small ghost" data-roster="${attrs(m.id)}">⚽ Kadroyu gör</button>`:''}
 ${!completed&&m.status==='open'?`<button class="btn small ghost" data-open-roster-picker="${attrs(m.id)}">＋ Oyuncu Ekle</button>`:''}

 ${scoreEntryReady&&completed&&adminInfo&&!agedMatch?`<button class="btn small lime" data-score-editor="${attrs(m.id)}">⚽ Sonuç, Gol ve Asist Düzenle</button>`:''}${completed&&m.red_score!=null&&m.white_score!=null?`<button class="btn small lime" data-share-match="${attrs(m.id)}">↗ Sonucu Paylaş</button>${szfNewspaperData(m)?`<button type="button" class="btn small ghost" data-szf-newspaper="${attrs(szfEmreSpecialActive()&&String(szfEmreSpecialMatch()?.id)===String(m.id)?'emre-17-kasim-2026':m.id)}">📰 Gazeteyi Oku</button>`:''} `:''}

 ${mayEditMatch&&!agedMatch?`<button class="btn small ghost" data-edit-match="${attrs(m.id)}">✎ Düzenle</button>`:''}
 ${canDeleteMatch?`<button class="btn small ghost" data-delete-match="${attrs(m.id)}">Maçı Sil</button>`:''}
 ${completed&&adminInfo&&!agedMatch?`<label class="vest-record">🎽 Yelek giyen takım <select data-vest-match="${attrs(m.id)}"><option value="" ${!m.vest_team?'selected':''}>Henüz girilmedi</option><option value="red" ${m.vest_team==='red'?'selected':''}>🔴 Kırmızı</option><option value="white" ${m.vest_team==='white'?'selected':''}>⚪ Beyaz</option></select></label>`:completed?`<span class="vest-record">🎽 Yelek giyen takım: ${m.vest_team==='red'?'🔴 Kırmızı':m.vest_team==='white'?'⚪ Beyaz':'Henüz girilmedi'}</span>`:''}
 </div>${reserveList}<div id="roster-${attrs(m.id)}" class="match-roster ${openMatchRosters.has(String(m.id))?'':'hidden'}">
 ${!completed&&!teamsReady&&String(nextTeamMatch()?.id)===String(m.id)&&inlineTeamBuilderOpen?`<div class="szf-inline-builder">${renderTeams()}</div>`:''}
 ${!completed?`<section class="szf-attendance-list"><div class="szf-attendance-list-head"><h4>👥 Maça Katılanlar (${people.length+guests.length}/14)</h4><span>${Math.max(0,14-people.length-guests.length)} boş yer</span></div><div class="szf-attendance-players">${[...people.map(x=>({id:x.player_id,name:currentCards().find(c=>String(c.id)===String(x.player_id))?.display_name||publicProfiles.find(c=>String(c.id)===String(x.player_id))?.display_name||'Kayıtlı oyuncu',position:currentCards().find(c=>String(c.id)===String(x.player_id))?.position||'—',guest:false})),...guests.map(g=>({id:g.id,name:guestDisplayName(g),position:linkedCard(g)?.position||g.position||'—',guest:!linkedPlayerId(g),guestRecord:true}))].map((x,i)=>`<div class="szf-attendance-person"><span class="szf-attendance-number">${i+1}.</span><strong>${esc(formatPersonName(x.name))}</strong><small>${esc(x.position)}${x.guest?' · Misafir':''}</small>${adminInfo?`<button type="button" class="szf-attendance-remove" data-attendance-remove="${attrs(m.id)}" data-attendance-id="${attrs(x.id)}" data-attendance-guest="${x.guestRecord?'1':'0'}" data-attendance-name="${attrs(x.name)}">Çıkar</button>`:''}</div>`).join('')||'<p class="soft">Henüz katılımcı yok.</p>'}</div></section>`:''}
 ${completed?`${teamsReady?`<div class="szf-team-ready szf-history-share-card"><strong>🖼️ Maç Sonucu Görseli</strong><p class="soft">Saha dizilişi yerine paylaşım afişi önizlemesi gösterilir.</p><div class="szf-inline-share-preview" data-inline-share-preview="${attrs(m.id)}"><p class="soft">Görsel hazırlanıyor...</p></div></div>`:`<div class="szf-team-missing">Takımlar henüz belirlenmedi.</div>`}`:`${teamsReady?`<div class="szf-team-ready"><strong>⚽ Saha Dizilişi</strong><p class="soft">🎽 Yelek giyen takım: <b>🔴 KIRMIZI</b> · 7’ye 7</p><div class="szf-pitches">${positionHTML('red')}${positionHTML('white')}</div>${adminInfo?`<div class="szf-pitch-actions">${redKeeper&&whiteKeeper?`<button type="button" class="btn small lime" data-swap-keepers="${attrs(m.id)}" title="Kırmızı ve Beyaz kalecileri yer değiştirir">↔ Kalecileri Değiştir</button>`:''}<button type="button" class="btn small ghost" data-reset-saved-teams="${attrs(m.id)}">↺ Kadroyu Sıfırla</button></div>`:''}</div>`:`<div class="szf-team-missing">Takımlar henüz belirlenmedi.</div>`}`}
 ${adminInfo&&!agedMatch?`${historicAssign}${!completed?`<div class="szf-inline-forms"><input id="guest-name-${attrs(m.id)}" placeholder="Anonim oyuncunun adı" maxlength="70"><label class="szf-guest-overall-label">Genel Puan <input type="number" id="guest-overall-${attrs(m.id)}" class="text-input szf-guest-overall" min="1" max="99" step="1" value="70" required></label><label>Forma no (isteğe bağlı)<input type="number" id="guest-jersey-${attrs(m.id)}" min="1" max="99" placeholder="—" class="text-input" /></label><select id="guest-position-${attrs(m.id)}"><option value="KL">Kaleci</option><option value="DEF">Defans</option><option value="ORT">Orta saha</option><option value="FOR">Forvet</option></select><button class="btn small lime" data-guest-add="${attrs(m.id)}">Anonim oyuncuyu ekle</button></div>`:''}`:''}
 ${!agedMatch?(teamsReady?`<div class="szf-postmatch">${completed?(scoreEntryReady?detailHTML:`<p class="soft">⚽ Maç sonucu, gol ve asist girişi maçın başlamasından 1 saat sonra açılır.</p>${mvpMarkup}`):''}</div>`:(adminInfo&&scoreEntryReady?detailHTML:(completed?mvpMarkup:''))):''}
 </div></div></article>`;
}
/* v192: Sonucu Paylaş ile maç geçmişi aynı hafif afişi kullanır. PNG yalnızca istek üzerine üretilir. */
let szfPosterCapturePromise;
function szfLoadPosterCapture(){
 if(window.html2canvas)return Promise.resolve(window.html2canvas);
 if(szfPosterCapturePromise)return szfPosterCapturePromise;
 szfPosterCapturePromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
  script.async=true;
  script.onload=()=>window.html2canvas?resolve(window.html2canvas):reject(new Error('Görsel kütüphanesi açılamadı'));
  script.onerror=()=>reject(new Error('Görsel kütüphanesi yüklenemedi'));
  document.head.appendChild(script);
 }).catch(err=>{szfPosterCapturePromise=null;throw err;});
 return szfPosterCapturePromise;
}
async function shareMatchCard(id){
 const m=leagueMatches.find(x=>String(x.id)===String(id));
 if(!m||m.red_score==null||m.white_score==null)return toast('Önce maç skorunu kaydet.',true);
 document.getElementById('szf-share-preview')?.remove();
 const layer=document.createElement('div');layer.id='szf-share-preview';layer.className='szf-share-overlay szf-share-v192';
 layer.innerHTML='<section class="szf-share-dialog" role="dialog" aria-modal="true" aria-label="Maç sonucu paylaşım afişi"><div class="szf-share-toolbar"><strong>Maç sonucu · Paylaşım afişi</strong><button type="button" class="szf-share-close" aria-label="Kapat">✕</button></div><div class="szf-share-poster-wrap"><div class="szf-share-poster-capture">'+buildInlineSharePreviewMarkup(id)+'</div></div><div class="szf-share-actions" style="flex-wrap:wrap"><button type="button" class="btn lime" data-share-export>📸 Kaydet / Paylaş</button><span data-share-note style="width:100%;font-size:12px;text-align:center;color:#d0dec9">Görsel hazırlanıyor…</span></div></section>';
 document.body.appendChild(layer);
 let generated=null,closed=false;
 const button=layer.querySelector('[data-share-export]');
 const note=layer.querySelector('[data-share-note]');
 const close=()=>{closed=true;layer.remove();if(generated)setTimeout(()=>URL.revokeObjectURL(generated.url),120000);};
 layer.querySelector('.szf-share-close').onclick=close;
 layer.onclick=e=>{if(e.target===layer)close()};
 let preparing=false;
 button.onclick=()=>{if(generated){szfSaveOrSharePNG(generated,'Maç sonucu afişi',note);return;}prepare();};
 const prepare=async()=>{
  if(preparing)return;
  preparing=true;
  button.disabled=true;button.textContent='Görsel hazırlanıyor…';
  note.textContent='Yüksek kaliteli PNG hazırlanıyor…';
  try{
   const target=layer.querySelector('.szf-share-poster-capture .szf-v190-poster');
   if(!target)throw new Error('Maç afişi bulunamadı');
   const result=await szfCaptureSharePNG(target,'SZF-Mac-Sonucu-'+String(id).slice(0,8)+'.png','#08150e');
   if(closed){URL.revokeObjectURL(result.url);return;}
   if(generated)URL.revokeObjectURL(generated.url);
   generated=result;
   preparing=false;
   button.disabled=false;button.textContent='📸 Kaydet / Paylaş';
   note.textContent='Hazır. Kaydet / Paylaş düğmesine dokun; iPhone menüsünden Görseli Kaydet seç.';
  }catch(err){
   if(closed)return;
   console.error('SZF maç afişi görsel:',err);
   button.disabled=false;button.textContent='Tekrar Dene';
   preparing=false;
   note.textContent='Afiş hazırlanamadı: '+(err?.message||'Bilinmeyen hata');
   button.onclick=()=>{if(generated)szfSaveOrSharePNG(generated,'Maç sonucu afişi',note);else prepare();};
  }
 };
 note.textContent='Yüksek kaliteli PNG hazırlanıyor…';
 requestAnimationFrame(()=>{document.fonts?.ready?.then(prepare,prepare)||prepare();});
}


function inlineSharePreviewSignature(m){
 const events=extras.events.filter(e=>String(e.match_id)===String(m.id));
 const guests=extras.guests.filter(g=>String(g.match_id)===String(m.id));
 const people=weeklyPlayers.filter(p=>String(p.match_id)===String(m.id));
 const mv=mvpStates[String(m.id)]||{};
 return [m.id,m.title,m.match_date,m.red_score,m.white_score,m.result,events.map(e=>[e.id,e.kind,e.player_id,e.guest_id,e.goal_event_id].join(':')).join(','),guests.map(g=>[g.id,g.team_color,g.linked_player_id].join(':')).join(','),people.map(p=>[p.player_id,p.team_color].join(':')).join(','),mv.finished,mv.vote_count,(mv.winners||[]).join(',')].join('|');
}
function buildInlineSharePreviewMarkup(id){
 const m=leagueMatches.find(x=>String(x.id)===String(id));
 if(!m||m.red_score==null||m.white_score==null)return '<p class="soft">Sonuç afişi için skor kaydı bulunamadı.</p>';
 const guests=extras.guests.filter(g=>String(g.match_id)===String(id));
 const people=weeklyPlayers.filter(p=>String(p.match_id)===String(id));
 const events=extras.events.filter(e=>String(e.match_id)===String(id));
 const cards=currentCards();
 const nameOf=id=>cards.find(c=>String(c.id)===String(id))?.display_name||'Oyuncu';
 const guestName=g=>g?.linked_player_id?nameOf(g.linked_player_id):(g?.display_name||'Misafir');
 const personName=e=>e?.guest_id?guestName(guests.find(g=>String(g.id)===String(e.guest_id))):nameOf(e?.player_id);
 const sideOf=e=>e?.guest_id?guests.find(g=>String(g.id)===String(e.guest_id))?.team_color:people.find(p=>String(p.player_id)===String(e?.player_id))?.team_color;
 const rankRole={KL:0,DEF:1,ORT:2,FOR:3};
 const jerseyOf=(card,guest)=>{
  const profile=card?publicProfiles.find(p=>String(p.id)===String(card.id)):null;
  const n=Number(profile?.jersey_number??card?.jersey_number??guest?.jersey_number);
  return Number.isInteger(n)&&n>=1&&n<=99?String(n):'';
 };
 const roster=color=>{
  const entries=[
   ...people.filter(p=>p.team_color===color).map(p=>{
    const card=cards.find(c=>String(c.id)===String(p.player_id));
    return {name:nameOf(p.player_id),number:jerseyOf(card),position:card?.position||'ORT',secondary_position:card?.secondary_position||''};
   }),
   ...guests.filter(g=>g.team_color===color).filter(g=>!linkedPlayerId(g)||!people.some(p=>String(p.player_id)===String(linkedPlayerId(g)))).map(g=>{
    const card=linkedCard(g);
    return {name:guestName(g),number:jerseyOf(card,g),position:card?.position||g.position||'ORT',secondary_position:card?.secondary_position||g.secondary_position||''};
   })
  ];
  const arranged=entries.length===7?pitchFormation(entries):entries.map(p=>({...p,assigned_role:p.position}));
  return arranged.sort((a,b)=>(rankRole[a.assigned_role]??4)-(rankRole[b.assigned_role]??4));
 };
 const assists=events.filter(e=>e.kind==='assist');
 const goals=color=>events.filter(e=>(e.kind==='goal'&&sideOf(e)===color)||(e.kind==='own_goal'&&sideOf(e)&&sideOf(e)!==color));
 const goalMarkup=color=>{
  const goalEvents=goals(color);
  const grouped=new Map();
  for(const g of goalEvents){
   const scorer=personName(g)+(g.kind==='own_goal'?' (KK)':'');
   const a=assists.find(x=>String(x.goal_event_id||'')===String(g.id));
   const guest=g.guest_id?guests.find(x=>String(x.id)===String(g.guest_id)):null;
   const linked=linkedPlayerId(guest);
   const key=JSON.stringify([g.kind,linked?'p:'+linked:g.guest_id?'g:'+g.guest_id:'p:'+g.player_id]);
   if(!grouped.has(key))grouped.set(key,{name:scorer,count:0,assists:[]});
   const row=grouped.get(key);row.count++;
   row.assists.push(a?personName(a):null);
  }
  const entries=[...grouped.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'tr'));
  return entries.length?entries.map(info=>{
   const assisted=info.assists.filter(a=>a!==null);
   const missing=info.assists.length-assisted.length;
   const assistText=assisted.length?'Asist: '+[...assisted,...Array(missing).fill('asist yok')].join(', '):'Asist yok';
   return '<div class="szf-v190-goal"><div><strong>'+esc(info.name)+'</strong><b>×'+info.count+'</b></div><small>'+esc(assistText)+'</small></div>';
  }).join(''):'<p class="szf-v190-empty">Henüz gol kaydı yok</p>';
 };
 const mv=mvpStates[String(m.id)]||{};
 const mvpNames=mv.finished===true&&Number(mv.vote_count||0)>0?(mv.winners||[]).map(key=>{
  const k=String(key);
  if(k.startsWith('g:')){
   const guest=guests.find(g=>String(g.id)===k.slice(2));
   return guest?guestName(guest):'';
  }
  if(k.startsWith('p:'))return nameOf(k.slice(2));
  return '';
 }).filter(Boolean):[];
 const mvpMarkup=mvpNames.length?'<section class="szf-v195-mvp"><div class="szf-v195-mvp-title">🏆 MAÇIN ADAMI</div><div class="szf-v195-mvp-names">'+mvpNames.map(n=>'<strong>'+esc(n)+'</strong>').join('<span class="szf-v195-mvp-separator">·</span>')+'</div>'+(mvpNames.length>1?'<small>Oylama berabere sonuçlandı</small>':'')+'</section>':'';
 const red=Number(m.red_score),white=Number(m.white_score);
 const winner=red>white?'KIRMIZI KAZANDI':white>red?'BEYAZ KAZANDI':'BERABERE';
 const team=(color,label)=>{
  const names=roster(color);
  return '<section class="szf-v190-team szf-v190-'+color+'"><div class="szf-v190-team-title"><strong>'+label+'</strong><span>'+names.length+'/7</span></div><ol>'+names.map(n=>'<li>'+'<span class="szf-v193-shirt-number">'+(n.number?esc(n.number):'&nbsp;')+'</span>'+'<span>'+esc(n.name)+'</span></li>').join('')+'</ol><h4>⚽ GOLLER</h4>'+goalMarkup(color)+'</section>';
 };
 return '<div class="szf-v190-poster" role="img" aria-label="SZF maç sonucu, Kırmızı '+red+', Beyaz '+white+'"><div class="szf-v190-top"><div class="szf-v190-brand">✈ SZF AIRPORT <span>HALI SAHA</span></div><div class="szf-v190-overline">MAÇ SONU</div><div class="szf-v190-title">'+esc((m.title||'Haftalık Maç').split('[Saha:')[0].trim())+'</div><div class="szf-v190-date">'+esc(matchDateText(m.match_date))+'</div></div><div class="szf-v190-score"><span>KIRMIZI</span><strong>'+red+'<i>–</i>'+white+'</strong><span>BEYAZ</span></div><div class="szf-v190-winner">'+winner+'</div><div class="szf-v190-teams">'+team('red','KIRMIZI')+team('white','BEYAZ')+'</div>'+mvpMarkup+'<div class="szf-v190-footer">SZF AIRPORT HALI SAHA · BİRLİKTE DAHA GÜÇLÜ</div></div>';
}
function fillInlineSharePreviews(){
 document.querySelectorAll('[data-inline-share-preview]').forEach(node=>{
  if(node.closest('.match-roster')?.classList.contains('hidden'))return;
  const m=leagueMatches.find(x=>String(x.id)===String(node.dataset.inlineSharePreview));
  if(!m)return;
  const signature=inlineSharePreviewSignature(m);
  if(node.dataset.loadedSignature===signature)return;
  node.innerHTML=buildInlineSharePreviewMarkup(m.id);
  node.dataset.loadedSignature=signature;
 });
}

function rosterPickerItems(){
 const m=rosterPickerMatch,people=weeklyPlayers.filter(x=>String(x.match_id)===String(m));
 const guests=extras.guests.filter(g=>String(g.match_id)===String(m)&&!people.some(p=>String(p.player_id)===String(linkedPlayerId(g))));
 const full=people.length+guests.length>=14;
 const arr=sortPlayerCards(currentCards().filter(c=>c.display_name.toLocaleLowerCase('tr').includes(rosterSearch.toLocaleLowerCase('tr'))));
 return arr.map(c=>{
  const joined=people.some(x=>String(x.player_id)===String(c.id))||guests.some(g=>String(linkedPlayerId(g))===String(c.id)),declined=matchDeclines.some(x=>String(x.match_id)===String(m)&&String(x.player_id)===String(c.id)),queued=extras.waitlist.some(x=>String(x.match_id)===String(m)&&String(x.player_id)===String(c.id));
  const photo=publicProfiles.find(p=>p.id===c.id)?.avatar_path;
  const avatar=photo
   ? `<img src="${attrs(avatarUrl(photo))}" alt="" loading="lazy">`
   : `<span>${esc(getAvatarInitials(c.display_name))}</span>`;
  return `<div class="roster-pick-item"><div class="roster-pick-photo">${avatar}</div><div class="roster-pick-info"><b>${esc(formatPersonName(c.display_name))}</b><span>${esc(c.position)} · Genel ${publicRating(c)}</span></div><button class="btn small ${joined||queued||declined?'ghost':'lime'}" ${joined||queued||declined?'disabled':''} data-add-roster="${attrs(m)}" data-playerid="${attrs(c.id)}">${joined?'Kadrodaki oyuncu':declined?'Katılamıyor':queued?'Yedek listesinde':full?'＋ Yedek Ekle':'＋ Ekle'}</button></div>`
 }).join('')||'<p>Oyuncu bulunamadı.</p>';
}
function bindRosterPickerActions(){
 document.querySelectorAll('[data-add-roster]').forEach(el=>el.addEventListener('click',()=>addRosterPlayer(el.dataset.addRoster,el.dataset.playerid)));
 document.querySelectorAll('[data-remove-roster]').forEach(el=>el.addEventListener('click',()=>removeRosterPlayer(el.dataset.removeRoster,el.dataset.playerid)));
}
async function addRosterPlayer(match,player){
 if(!user)return toast('Giriş yapmalısın.',true);
 if(!match||!player)return toast('Maç veya oyuncu seçimi eksik.',true);
 const button=document.querySelector(`[data-add-roster="${match}"][data-playerid="${player}"]`);
 const previousLabel=button?.textContent||'＋ Ekle';
 if(button){button.disabled=true;button.textContent='Ekleniyor…';}
 try{
  const chosenMatch=leagueMatches.find(m=>String(m.id)===String(match));
  if(!chosenMatch||chosenMatch.status==='completed'||new Date(chosenMatch.match_date).getTime()<=Date.now())throw new Error('Tamamlanan maça oyuncu eklenemez.');
  const result=await db.rpc('szf_add_match_player_v138',{p_match:match,p_player:player});
  if(result.error)throw result.error;
  await loadLeagueData();
  const recorded=weeklyPlayers.some(p=>String(p.match_id)===String(match)&&String(p.player_id)===String(player));
  const queued=extras.waitlist.some(p=>String(p.match_id)===String(match)&&String(p.player_id)===String(player));
  if(!recorded&&!queued)throw new Error('İşlem yanıtı alındı ancak oyuncu listede doğrulanamadı. Sayfayı yenileyip kontrol edin.');
  rosterPickerMatch=null;render();toast(queued?'Oyuncu yedek listesine eklendi.':'Oyuncu kadroya eklendi.');
 }catch(err){
  toast('Oyuncu eklenemedi: '+formatError(err),true);
  if(button?.isConnected){button.disabled=false;button.textContent=previousLabel;}
  const dialog=$('rosterPickerDialog');if(dialog?.open){let errorBox=dialog.querySelector('.roster-picker-error');if(!errorBox){errorBox=document.createElement('p');errorBox.className='auth-error roster-picker-error';dialog.querySelector('.roster-picker-list').before(errorBox);}errorBox.textContent='Oyuncu eklenemedi: '+formatError(err);}
 }
}
async function removeRosterPlayer(match,player){
 if(!user)return toast('Giriş yapmalısın.',true);
 const {error}=await db.rpc('szf_remove_match_player_v23',{p_match:match,p_player:player});
 if(error)return toast('Oyuncu çıkarılamadı: '+formatError(error),true);
 teamData=null;manualRed.clear();teamMode='auto';inlineTeamBuilderOpen=false;openMatchRosters.add(String(match));await loadLeagueData();render();toast('Oyuncu çıkarıldı. Takımlar sıfırlandı; varsa ilk yedek kadroya alındı.');
}
let selectedMatchTab='upcoming';
let rivalryLeft='',rivalryRight='',rivalryCompared=false,comparisonMode='rivalry';
function matchRivalry(){
 const cards=currentCards().filter(p=>p.id&&p.display_name).sort((a,b)=>formatPersonName(a.display_name).localeCompare(formatPersonName(b.display_name),'tr'));
 const names=new Map(cards.map(p=>[String(p.id),formatPersonName(p.display_name)]));
 const choices=cards.map(p=>`<option value="${attrs(p.id)}">${esc(formatPersonName(p.display_name))}</option>`).join('');
 const picker=`<div class="szf-rival-picker"><label>Birinci oyuncu<select class="text-input" id="rivalryLeft"><option value="">Oyuncu seç</option>${choices}</select></label><span class="szf-rival-versus">VS</span><label>İkinci oyuncu<select class="text-input" id="rivalryRight"><option value="">Oyuncu seç</option>${choices}</select></label><button type="button" class="btn lime" id="rivalryCompare" ${!rivalryLeft||!rivalryRight||rivalryLeft===rivalryRight?'disabled':''}>Karşılaştır</button></div>`;
 if(!rivalryCompared||!rivalryLeft||!rivalryRight||rivalryLeft===rivalryRight)return picker;
 // Hesapla eşleştirilmiş eski misafir maçlarını da dahil et.
 // playerMatchEntries, normal ve misafir katılımları tek maç olarak birleştirir.
 const leftEntries=new Map(playerMatchEntries(rivalryLeft).filter(x=>['red','white'].includes(x.team_color)).map(x=>[String(x.match_id),x.team_color]));
 const rightEntries=new Map(playerMatchEntries(rivalryRight).filter(x=>['red','white'].includes(x.team_color)).map(x=>[String(x.match_id),x.team_color]));
 let played=0,leftWins=0,rightWins=0,draws=0;
 for(const m of leagueMatches){
  if(m.status!=='completed')continue;
  const mid=String(m.id),leftTeam=leftEntries.get(mid),rightTeam=rightEntries.get(mid);
  if(!leftTeam||!rightTeam||(comparisonMode==='rivalry'?leftTeam===rightTeam:leftTeam!==rightTeam))continue;
  const red=m.red_score,white=m.white_score;
  const scored=red!==null&&red!==undefined&&red!==''&&white!==null&&white!==undefined&&white!==''&&Number.isFinite(Number(red))&&Number.isFinite(Number(white));
  const outcome=scored?(Number(red)>Number(white)?'red':Number(white)>Number(red)?'white':'draw'):m.result;
  if(!['red','white','draw'].includes(outcome))continue;
  played++;
  if(outcome==='draw')draws++;else if(outcome===leftTeam)leftWins++;else if(outcome===rightTeam)rightWins++;
 }
 const result=comparisonMode==='rivalry'
  ? (played?`<div class="szf-rivals-grid"><div class="szf-rival-card"><div class="szf-rival-people"><strong>${esc(names.get(rivalryLeft)||'Oyuncu')}</strong><span>VS</span><strong>${esc(names.get(rivalryRight)||'Oyuncu')}</strong></div><div class="szf-rival-score"><b>${leftWins}</b><span>${draws} beraberlik · ${played} maç</span><b>${rightWins}</b></div></div></div>`:'<p class="match-empty">Bu iki oyuncu tamamlanmış maçlarda rakip olarak karşılaşmamış.</p>')
  : (played?`<div class="szf-rivals-grid"><div class="szf-rival-card"><div class="szf-rival-people"><strong>${esc(names.get(rivalryLeft)||'Oyuncu')}</strong><span>🤝</span><strong>${esc(names.get(rivalryRight)||'Oyuncu')}</strong></div><div class="szf-teammate-summary"><div><strong>${played}</strong><span>Birlikte maç</span></div><div><strong>${leftWins}</strong><span>Galibiyet</span></div><div><strong>${draws}</strong><span>Beraberlik</span></div><div><strong>${rightWins}</strong><span>Mağlubiyet</span></div></div><div class="szf-teammate-rate">Birlikte galibiyet oranı: <strong>%${(leftWins/played*100).toLocaleString('tr-TR',{maximumFractionDigits:1})}</strong></div></div></div>`:'<p class="match-empty">Bu iki oyuncu tamamlanmış maçlarda aynı takımda oynamamış.</p>');
 return picker+result;
}
function renderMatches(){
 if(!user)return sectionHead('Maçlar','Planlanan ve tamamlanan maçlar')+'<p class="empty">Maçları görmek için giriş yap.</p>';
 const future=leagueMatches.filter(m=>m.status!=='completed'&&new Date(m.match_date).getTime()>Date.now()).sort((a,b)=>new Date(a.match_date)-new Date(b.match_date));
 const past=leagueMatches.filter(m=>m.status==='completed'||new Date(m.match_date).getTime()<=Date.now()).sort((a,b)=>new Date(b.match_date)-new Date(a.match_date));
 const linkGuests=extras.guests.filter(g=>!linkedPlayerId(g));
 const linkPanel=guestStatsPanel();
 const header=`<div class="match-page-heading"><div><p class="match-overline">MAÇ TAKVİMİ</p><h2>Maç günü tamam.</h2><p>Kaydol, ekibi topla ve dengeli takımlarını kur.</p></div><button id="openMatchDialog" class="btn lime">+ Maç Oluştur</button></div>`;
 if(selectedMatchTab==='rivalry')selectedMatchTab='history';
 const tabs=[['upcoming','📅 Yaklaşan Maçlar'],['history','🕘 Maç Geçmişi']];
 const content=`<div class="szf-match-tabs" role="tablist" aria-label="Maçlar alt bölümleri">${tabs.map(([key,title])=>`<button class="szf-match-tab ${selectedMatchTab===key?'active':''}" type="button" role="tab" aria-selected="${selectedMatchTab===key}" data-match-tab="${key}">${title}</button>`).join('')}</div><div class="szf-match-tab-body" role="tabpanel">${selectedMatchTab==='history'?`${linkPanel}<div class="match-section-title">MAÇ GEÇMİŞİ · ${past.length} MAÇ</div>${past.length?past.map(matchBlock).join(''):'<p class="match-empty">Henüz tamamlanan maç yok.</p>'}`:`<div class="match-section-title">SIRADAKİ MAÇLAR · ${future.length} KAYIT</div>${future.length?future.map(matchBlock).join(''):'<p class="match-empty">Planlanan maç yok.</p>'}`}</div>`;
 const dialog=`<dialog id="matchCreateDialog" class="match-create-dialog"><form id="newMatchForm"><div class="match-dialog-head"><div><small>HAFTAYI PLANLA</small><h2 id="matchDialogHeading">Yeni maçı ayarla</h2><p>Gün ve saha seç; oyuncular maça kaydolabilsin.</p></div><button type="button" id="closeMatchDialog" class="btn small ghost" aria-label="Kapat">✕</button></div>
 <label>MAÇ ADI<input class="text-input" id="matchTitle" required maxlength="55" value="Haftalık Maç"></label>
 <label>SAHA<input class="text-input" id="matchVenue" maxlength="35" placeholder="Saha adı veya adres" /></label>
 <label>TARİH VE SAAT<input class="text-input" type="datetime-local" id="matchDate" required></label>
 <p>Maç bilgileri değiştirildiğinde mevcut katılımcılar korunur.</p><div class="match-dialog-buttons"><button type="button" class="btn ghost" id="cancelMatchDialog">Vazgeç</button><button type="submit" id="matchSubmitButton" class="btn lime">Maçı oluştur ↗</button></div></form></dialog>`;
 return `<section class="matches-page">${header}${content}</section>${dialog}${rosterPickerMatch?`<dialog id="rosterPickerDialog" class="match-create-dialog roster-picker-dialog"><div class="match-dialog-head"><div><small>KADROYU TAMAMLA</small><h2>Oyuncu Ekle</h2><p>Oyuncu kartlarından seçerek maça ekle.</p></div><button class="btn small ghost" id="closeRosterPicker">✕</button></div><input id="rosterSearch" class="text-input" placeholder="Oyuncu ismi ara..." value="${attrs(rosterSearch)}"><div class="roster-picker-list">${rosterPickerItems()}</div><div class="guest-picker-section"><button type="button" class="btn ghost" id="toggleGuestPicker">＋ Anonim Oyuncu Ekle</button><div id="guestPickerFields" class="hidden"><p class="soft">Hesabı olmayan oyuncuyu maça ekle.</p><input id="pickerGuestName" class="text-input" maxlength="70" placeholder="Anonim oyuncunun adı"><label class="szf-guest-overall-label">Genel Puan (1–99) <input id="pickerGuestOverall" class="text-input szf-guest-overall" type="number" min="1" max="99" step="1" value="70" required></label><label>Forma no (isteğe bağlı)<input type="number" id="pickerGuestJersey" class="text-input" min="1" max="99" placeholder="—" /></label><select id="pickerGuestPosition" class="text-input"><option value="KL">Kaleci</option><option value="DEF">Defans</option><option value="ORT">Orta saha</option><option value="FOR">Forvet</option></select><button type="button" class="btn lime" id="submitPickerGuest">Anonim oyuncuyu ekle</button></div></div></dialog>`:''}`;
}
let recentWinningCoupons=[], recentWinningTimer=null;
let leaguePageTab='active', leagueHistoryTab='pending', couponHistory=[], cancelableCoupons=new Set(), couponRosterVersions=new Map(), couponCancelBusy=false, couponBoard=new Map(), couponBusy=false;
const pointsFmt=n=>(Number(n||0)/10).toLocaleString('tr-TR',{maximumFractionDigits:1});
const oddsFmt=n=>Number(n).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2});
function couponState(id){
 if(!couponBoard.has(id))couponBoard.set(id,{markets:null,selected:[],quote:null,stake:'50',version:0,busy:false,error:''});
 return couponBoard.get(id);
}
function couponLegLabel(key,label,category){
 const k=String(key||'').split(':')[0];
 const categories={red:'Maç sonucu',white:'Maç sonucu',draw:'Maç sonucu',rd:'Maç sonucu',wd:'Maç sonucu',rw:'Maç sonucu',over:'Toplam gol',under:'Toplam gol',ro:'Takım golü',ru:'Takım golü',wo:'Takım golü',wu:'Takım golü',half:'İlk yarı maç sonucu',htft:'İlk yarı / Maç sonucu',period:'En çok gol atılan yarı',first:'İlk golü atan takım',last:'Son golü atan takım',penalty:'Penaltı',own:'Kendi kalesine gol',rm:'Galibiyet farkı',wm:'Galibiyet farkı',score:'Doğru skor',g1:'Oyuncu golü',g2:'Oyuncu golü',g3:'Oyuncu golü',a1:'Oyuncu asisti',a2:'Oyuncu asisti',a3:'Oyuncu asisti',ga:'Oyuncu gol / asist',mvp:'Maçın adamı',ku2:'Kaleci',ko2:'Kaleci',ku4:'Kaleci',ko4:'Kaleci',ku6:'Kaleci',ko6:'Kaleci',clean:'Kaleci'};
 const title=categories[k]||category;
 return title?title+': '+label:label;
}

function couponPicksCompatible(keys,teams){
 if(keys.length>5||new Set(keys).size!==keys.length)return false;
 const seen=new Set(),actors=new Map(),picks=keys.map(k=>k.split(':'));
 const bounds={r:[0,24],w:[0,24],total:[0,48],rg:0,wg:0,ra:0,wa:0};
 let first=null,last=null,half=null,period=null,own=false,matchResult=null,margin=null,htft=false,standalone=false;
 for(const [t,v,v2] of picks){
  const group=['over','under'].includes(t)?'total':['ro','ru'].includes(t)?'red_total':['wo','wu'].includes(t)?'white_total':['red','white','draw','rd','wd','rw'].includes(t)?'result':['rm','wm'].includes(t)?'margin':['score','half','penalty','mvp','first','last','period','htft','own'].includes(t)?t:null;
  const uniqueGroup=['total','red_total','white_total'].includes(group)?t:group;
  if(uniqueGroup&&seen.has(uniqueGroup))return false;if(uniqueGroup)seen.add(uniqueGroup);
  if(group==='result'||t==='half')standalone=true;if(t==='htft')htft=true;
  if(htft&&standalone)return false;
  const n=Number(v);
  if(t==='score'){bounds.r=[Math.max(bounds.r[0],n),Math.min(bounds.r[1],n)];bounds.w=[Math.max(bounds.w[0],Number(v2)),Math.min(bounds.w[1],Number(v2))];}
  if(group==='total'||group==='red_total'||group==='white_total'){
   const b=bounds[group==='total'?'total':group==='red_total'?'r':'w'];
   if(['over','ro','wo'].includes(t))b[0]=Math.max(b[0],n+1);else b[1]=Math.min(b[1],n);
  }
  if(group==='result')matchResult=t;
  if(t==='rm'||t==='wm')margin=[t,n,Number(v2)];
  if(t==='half'||t==='htft')half=v;
  if(t==='htft')matchResult=v2;
  if(t==='first')first=v;if(t==='last')last=v;if(t==='period')period=v;if(t==='own'&&v==='yes')own=true;
  if(['g1','g2','g3','a1','a2','a3','ga','mvp','ku2','ko2','ku4','ko4','ku6','ko6','clean'].includes(t)){
   const actor=v+':'+v2, family=/^g[123]$/.test(t)?'goal':/^a[123]$/.test(t)?'assist':'other';
   const prior=actors.get(actor)||[];
   if(prior.some(f=>f===family||f==='other'||family==='other'))return false;
   actors.set(actor,[...prior,family]);
   const team=teams[actor];if(team!=='red'&&team!=='white')continue;
   const axis=team==='red'?'r':'w',opp=axis==='r'?'w':'r';
   if(/^g[123]$/.test(t))bounds[axis+'g']+=Number(t[1]);
   if(/^a[123]$/.test(t))bounds[axis+'a']+=Number(t[1]);
   if(t==='ga')bounds[axis][0]=Math.max(bounds[axis][0],1);
   if(t==='clean')bounds[opp][1]=0;
   if(/^ku[246]$/.test(t))bounds[opp][1]=Math.min(bounds[opp][1],Number(t[2]));
   if(/^ko[246]$/.test(t))bounds[opp][0]=Math.max(bounds[opp][0],Number(t[2])+1);
  }
 }
 for(const axis of ['r','w'])bounds[axis][0]=Math.max(bounds[axis][0],bounds[axis+'g'],bounds[axis+'a']);
 for(let r=bounds.r[0];r<=bounds.r[1];r++)for(let w=bounds.w[0];w<=bounds.w[1];w++){
  const total=r+w;if(total<bounds.total[0]||total>bounds.total[1])continue;
  if(matchResult&& !({red:r>w,white:w>r,draw:r===w,rd:r>=w,wd:w>=r,rw:r!==w}[matchResult]))continue;
  if(margin){const diff=margin[0]==='rm'?r-w:w-r;if(diff<margin[1]||diff>margin[2])continue;}
  if(own&&r<=Math.max(bounds.rg,bounds.ra)&&w<=Math.max(bounds.wg,bounds.wa))continue;
  if((first==='red'||last==='red')&&r===0||(first==='white'||last==='white')&&w===0)continue;
  if(first&&first===last&&((first==='red'&&r===1&&w>0)||(first==='white'&&w===1&&r>0)))continue;
  if(!half&&!period)return true;
  for(let hr=0;hr<=r;hr++)for(let hw=0;hw<=w;hw++){
   const ht=hr+hw;
   if(half&&half!==(hr>hw?'red':hr<hw?'white':'draw'))continue;
   if(period&&period!==(2*ht>total?'first':2*ht<total?'second':'draw'))continue;
   if(first&&ht>0&&(first==='red'?hr===0:hw===0))continue;
   if(last&&ht<total&&(last==='red'?r-hr===0:w-hw===0))continue;
   return true;
  }
 }
 return false;
}
function couponCandidateKeys(selected,key){
 const [kind,...actor]=key.split(':');
 const tier=/^[ga][123]$/.test(kind)?Number(kind[1]):0;
 const actorKey=actor.join(':');
 if(tier&&actorKey){
  const existing=selected.filter(k=>/^[ga][123]:/.test(k)&&k[0]===kind[0]&&k.slice(k.indexOf(':')+1)===actorKey);
  if(existing.some(k=>Number(k[1])>=tier))return null;
  return [...selected.filter(k=>!existing.includes(k)&&k!=='ga:'+actorKey),key];
 }
 return [...selected,key];
}
function couponBlockedKeys(id,state){
 const teams=Object.create(null);
 for(const p of weeklyPlayers)if(String(p.match_id)===String(id))teams['p:'+p.player_id]=p.team_color;
 for(const g of extras.guests)if(String(g.match_id)===String(id)){teams['g:'+g.id]=g.team_color;const linked=linkedPlayerId(g);if(linked&&!teams['p:'+linked])teams['p:'+linked]=g.team_color;}
 const signature=JSON.stringify([state.selected,teams]);
 if(state.blockedCache?.signature===signature&&state.blockedCache.markets===state.markets)return state.blockedCache.keys;
 const keys=new Set();
 for(const item of state.markets||[])if(!state.selected.includes(item.key)){const next=couponCandidateKeys(state.selected,item.key);if(!next||!couponPicksCompatible(next,teams))keys.add(item.key);}
 state.blockedCache={signature,markets:state.markets,keys};return keys;
}
function couponDisabledAttr(blocked){return blocked?'disabled title="Mevcut kuponla birleştirilemez"':'';}
function renderCouponMarketOptions(category,items,id,state){
 const blocked=couponBlockedKeys(id,state);
 const button=(x,label=x.label)=>`<button type="button" class="coupon-option" ${couponDisabledAttr(blocked.has(x.key))} aria-pressed="${state.selected.includes(x.key)}" data-coupon-match="${attrs(id)}" data-coupon-key="${attrs(x.key)}"><span>${esc(label)}</span><b>${oddsFmt(x.odds)}</b></button>`;
 const split=x=>{const i=x.label.lastIndexOf(' · ');return i<0?[x.label,x.label]:[x.label.slice(0,i),x.label.slice(i+3)];};
 if(category==='Maç skoru'){
  const selectedScore=state.selected.find(k=>k.startsWith('score:'))?.split(':').slice(1);
  const red=state.scoreRed??selectedScore?.[0]??'',white=state.scoreWhite??selectedScore?.[1]??'';
  const values=[...new Set(items.map(x=>Number(x.key.split(':')[1])))].sort((a,b)=>a-b);
  const options=(v,axis,other)=>'<option value="">Seç</option>'+values.map(n=>{const allowed=items.some(x=>{if(blocked.has(x.key))return false;const [,r,w]=x.key.split(':');return Number(axis==='red'?r:w)===n&&(other===''||String(axis==='red'?w:r)===String(other));});return `<option value="${n}" ${String(n)===String(v)?'selected':''} ${allowed?'':'disabled'}>${n}</option>`;}).join('');
  const pick=red!==''&&white!==''?items.find(x=>x.key===`score:${red}:${white}`):null;
  const active=pick&&state.selected.includes(pick.key);
  return `<div class="szf-score-picker"><div class="szf-score-picker-teams"><label class="szf-score-red">🔴 Kırmızı<select aria-label="Kırmızı gol sayısı" data-score-pick-red="${attrs(id)}">${options(red,'red',white)}</select></label><strong>–</strong><label class="szf-score-white">⚪ Beyaz<select aria-label="Beyaz gol sayısı" data-score-pick-white="${attrs(id)}">${options(white,'white',red)}</select></label></div><div class="szf-score-picker-quote"><span>${pick?'Maç skoru · '+esc(red)+' - '+esc(white):'İki takımın gol sayısını seç'}</span><b>${pick?oddsFmt(pick.odds):'—'}</b></div><button type="button" class="btn ${active?'ghost':'lime'}" ${pick&&!blocked.has(pick.key)?`data-coupon-match="${attrs(id)}" data-coupon-key="${attrs(pick.key)}"`:'disabled'}>${active?'Kupondan çıkar':'Kupona ekle'}</button></div>`;
 }
 if(category==='Maçın adamı')return [...items].sort((a,b)=>Number(a.odds)-Number(b.odds)||split(a)[0].localeCompare(split(b)[0],'tr')).map(x=>button(x,split(x)[0])).join('');
 if(category!=='Oyuncu'&&category!=='Kaleci')return items.map(x=>button(x)).join('');
 const byActor=new Map();
 for(const x of items){const actor=x.key.slice(x.key.indexOf(':')+1);if(!byActor.has(actor))byActor.set(actor,{name:split(x)[0],items:[]});byActor.get(actor).items.push(x);}
 const order=category==='Oyuncu'?['g1','g2','g3','a1','a2','a3','ga']:['g1','g2','a1','a2','ku2','ko2','ku4','ko4','ku6','ko6','clean'];
 const contributionOdds=p=>{const odds=Number(p.items.find(x=>x.key.startsWith('ga:'))?.odds);return Number.isFinite(odds)&&odds>0?odds:Infinity;};
 return [...byActor.values()].sort((a,b)=>(category==='Oyuncu'?contributionOdds(a)-contributionOdds(b):0)||a.name.localeCompare(b.name,'tr')).map(p=>`<div class="szf-player-market"><h5>${esc(p.name)}</h5><div class="szf-player-market-options">${p.items.sort((a,b)=>order.indexOf(a.key.split(':')[0])-order.indexOf(b.key.split(':')[0])).map(x=>{const label=split(x)[1];return button(x,label.charAt(0).toLocaleUpperCase('tr')+label.slice(1));}).join('')}</div></div>`).join('');
}
function renderRecentWinningCoupons(){
 clearTimeout(recentWinningTimer);
 const winners=user?recentWinningCoupons.filter(x=>Date.parse(x.expires_at)>Date.now()).sort((a,b)=>Number(b.payout)-Number(a.payout)):[];
 if(!winners.length)return '';
 function prune(){
  const panel=document.getElementById('szf-recent-winners');
  if(!panel)return;
  const now=Date.now();
  for(const card of panel.querySelectorAll('[data-winner-expires]'))if(Number(card.dataset.winnerExpires)<=now)card.remove();
  const remaining=[...panel.querySelectorAll('[data-winner-expires]')].map(card=>Number(card.dataset.winnerExpires));
  if(!remaining.length)panel.remove();
  else recentWinningTimer=setTimeout(prune,Math.max(1,Math.min(...remaining)-now));
 }
 recentWinningTimer=setTimeout(prune,Math.max(1,Math.min(...winners.map(x=>Date.parse(x.expires_at)))-Date.now()));
 return `<section id="szf-recent-winners" class="match-panel" style="margin:0 0 16px"><h3>🏆 Şeref Tribünü</h3><p class="soft">Haftanın kazanan kuponları, maç bitiminden itibaren 48 saat boyunca Tahmin Ligi ana sayfasında yayınlanır.</p><div class="szf-history-list">${winners.map(x=>`<article class="szf-history-card" data-history-status="won" data-winner-expires="${Date.parse(x.expires_at)}"><div class="szf-history-head"><strong>${esc(x.display_name||'Oyuncu')}</strong><strong class="szf-history-status">✓ Kazandı</strong></div><p class="soft">${esc(new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:'long',timeZone:'Europe/Istanbul'}).format(new Date(x.match_date)))}</p><div class="szf-history-picks">${(x.labels||[]).map(l=>`<div class="szf-history-pick-row"><span class="szf-history-dot"></span><span class="szf-history-pick-label">${esc(l)}</span></div>`).join('')}</div><div class="szf-history-metrics"><div><small>Kullanılan puan</small><b>${pointsFmt(x.stake)}</b></div><div><small>Toplam oran</small><b>${oddsFmt(x.odds)}</b></div><div><small>Kazanılan puan</small><b class="szf-history-return">${pointsFmt(x.payout)}</b></div></div></article>`).join('')}</div></section>`;
}

// Weekly fictional writers for the virtual-points prediction game.
const tipsterWriters=[["Can Tongo","Gol analizi","total","player",1.72,1.65],["Genco Boran","Dengeli kupon","team","result",1.76,2],["Ozan German","Oyuncu performansı","player","total",2.05,2.35],["Ali Erim","Maç senaryosu","result","team",2,1.7],["Juan Kaan","İlk yarı analizi","half","player",2.2,1.8],["Caner İşbeğendiren","Alternatif seçimler","period","team",2.1,1.75],["Berkuk Ünyay","Hücum hattı","player","team",2.3,1.65],["Barış Dinçarslan","Skor beklentisi","total","margin",1.8,4.1],["Cem Altıparmak","Gol sırası","first","total",1.9,1.75],["İlker Yılmaz","Takım dengesi","team","half",1.8,2.2],["Kerim Can Özdal","Form analizi","player","result",1.8,2],["Magic Osman","Sürpriz senaryo","margin","player",4.2,2.6]];
function tipsterWeekWriters(m){
 const week=Math.floor((Date.parse(m.match_date)-Date.parse('2026-12-13T21:00:00Z'))/604800000);
 const group=((week%4)+4)%4;
 return tipsterWriters.slice(group*3,group*3+3);
}
function tipsterPicks(m,markets){
 const valid=(markets||[]).filter(x=>Number.isFinite(Number(x.odds))&&Number(x.odds)>=1.05);
 const keepers=new Set(valid.filter(x=>x.category==='Kaleci').map(x=>x.key.slice(x.key.indexOf(':')+1)));
 const groups={
 total:x=>/^(over|under):/.test(x.key),team:x=>/^(ro|ru|wo|wu):/.test(x.key),result:x=>/^(red|white)$/.test(x.key),
 player:x=>/^(g1|g2|a1|a2|ga):/.test(x.key)&&!keepers.has(x.key.slice(x.key.indexOf(':')+1)),
 half:x=>/^half:/.test(x.key),period:x=>/^period:/.test(x.key),margin:x=>/^(rm|wm):/.test(x.key),first:x=>/^(first|last):/.test(x.key)
 };
 const teams=Object.create(null);
 for(const p of weeklyPlayers)if(String(p.match_id)===String(m.id))teams['p:'+p.player_id]=p.team_color;
 for(const g of extras.guests)if(String(g.match_id)===String(m.id)){teams['g:'+g.id]=g.team_color;const linked=linkedPlayerId(g);if(linked&&!teams['p:'+linked])teams['p:'+linked]=g.team_color;}
 const used=new Set();
 const week=Math.floor((Date.parse(m.match_date)-Date.parse('2026-12-13T21:00:00Z'))/604800000);
 const cycle=((week%4)+4)%4;
 const rotation=((week%3)+3)%3;
 const profiles=[
 {role:'banko',style:'Banko kupon',targets:cycle%2===0?[1.55]:[1.28,1.35],min:1.10,max:1.70},
 {role:'balanced',style:'Dengeli karışık kupon',targets:cycle%2===0?[1.65,2.0]:[1.45,1.65,1.85],min:1.30,max:2.55},
 {role:'surprise',style:'Sürpriz kupon',targets:cycle%2===0?[4.5,2.7,1.95]:[3.8,3.0,2.0,1.65],min:1.55,max:10}
 ];
 return tipsterWeekWriters(m).map(([name,_,k1,k2],index)=>{
  const profile=profiles[(index+rotation)%3],{role,style,targets,min,max}=profile;
  const preference=[k1,k2,...(role==='surprise'?['margin','player','total','team','half','period','first','result']:['total','team','player','result','first','half','period','margin'])];
  const pool=valid.filter(x=>Object.values(groups).some(test=>test(x))&&Number(x.odds)>=min&&Number(x.odds)<=max);
  const family=x=>Object.keys(groups).find(k=>groups[k](x));
  const slots=targets.map((target,i)=>pool.filter(x=>role!=='surprise'||i!==0||Number(x.odds)>=3.0).sort((a,b)=>{
   const score=x=>Math.abs(Math.log(Number(x.odds)/target))+.035*Math.max(0,preference.indexOf(family(x)));
   return score(a)-score(b)||a.key.localeCompare(b.key);
  }).slice(0,48));
  let legs=[];
  function search(i,chosen,unique,diverse,n){
   if(i===n)return chosen;
   for(const x of slots[i]){
    if((unique&&used.has(x.key))||chosen.some(a=>a.key===x.key||diverse&&family(a)===family(x)))continue;
    // Do not add two predictions where one automatically implies the other.
    if(chosen.some(a=>{const [t,v]=a.key.split(':'),[u,w]=x.key.split(':');return ((t==='over'&&['ro','wo'].includes(u)&&Number(w)>=Number(v))||(u==='over'&&['ro','wo'].includes(t)&&Number(v)>=Number(w)));}))continue;
    const all=[...chosen,x];
    if(!couponPicksCompatible(all.map(a=>a.key),teams))continue;
    const result=search(i+1,all,unique,diverse,n);if(result)return result;
   }
   return null;
  }
  for(let n=targets.length;n>=1&&!legs.length;n--)legs=search(0,[],true,true,n)||search(0,[],false,true,n)||[];
  legs.forEach(x=>used.add(x.key));
  return {name,style,role,k1,legs};
 });
}
// Kırmızı/Beyaz are temporary weekly assignments, not persistent teams.
function tipsterSpotlight(m,markets,side,used,mode='attack'){
 const teams=new Map();
 for(const p of weeklyPlayers)if(String(p.match_id)===String(m.id))teams.set('p:'+p.player_id,p.team_color);
 for(const g of extras.guests)if(String(g.match_id)===String(m.id)){
  teams.set('g:'+g.id,g.team_color);
  const linked=linkedPlayerId(g);if(linked&&!teams.has('p:'+linked))teams.set('p:'+linked,g.team_color);
 }
 const keepers=new Set(markets.filter(x=>x.category==='Kaleci').map(x=>x.key.slice(x.key.indexOf(':')+1)));
 const prefix=mode==='creation'?'a1:':mode==='keeper'?'ku4:':'g1:';
 const candidates=markets.filter(x=>x.key.startsWith(prefix)&&teams.get(x.key.slice(prefix.length))===side&&(mode==='keeper'||!keepers.has(x.key.slice(prefix.length)))&&Number.isFinite(Number(x.odds)))
 .map(x=>({name:x.label.split(' · ')[0],odds:Number(x.odds)}))
 .filter(x=>x.name&&!used.has(x.name.trim().toLocaleLowerCase('tr-TR')))
 .sort((a,b)=>a.odds-b.odds||a.name.localeCompare(b.name,'tr'));
 if(!candidates.length)return '';
 // Rotate among plausible candidates, not merely the same top two every week.
 const week=Math.floor(Date.parse(m.match_date)/604800000);
 const eligible=candidates.filter(x=>x.odds<=candidates[0].odds*1.35).slice(0,3);
 const picked=eligible[((week%eligible.length)+eligible.length)%eligible.length];
 used.add(picked.name.trim().toLocaleLowerCase('tr-TR'));
 return picked.name;
}
function tipsterExplain(x,m,past,markets,used=new Set()){
 const [k,v,v2]=x.key.split(':');
 const fmt=n=>Number(n).toLocaleString('tr-TR',{maximumFractionDigits:1});
 const team=t=>t==='red'?'Kırmızı':'Beyaz';
 const scores=past.map(p=>[Number(p.red_score),Number(p.white_score)]);
 const rate=(values,test)=>values.length?' Son '+values.length+' maçın '+values.filter(test).length+' tanesi de bu tahmine uyuyor.':'';
 if(k==='over'||k==='under'){
  const n=Number(v)+.5,totals=scores.map(s=>s[0]+s[1]),avg=totals.length?totals.reduce((a,b)=>a+b,0)/totals.length:null;
  return (avg===null?'Elimizde çok fazla maç yok ama benim beklentim belli.':'Bizim maçlarda gol eksik olmuyor, ortalama '+fmt(avg)+' gol var.')+rate(totals,z=>k==='over'?z>n:z<n)+(k==='over'?' Bu hafta da filelerin boş kalacağını düşünmüyorum. '+Math.ceil(n)+' gol görürüz bence.':' Ama her maç da gol düellosuna dönmez. Bu kez '+Math.floor(n)+' golü geçmeyiz diye düşünüyorum.');
 }
 if(['ro','ru','wo','wu'].includes(k)){
  const side=k[0]==='r'?'red':'white',over=k[1]==='o',n=Number(v)+.5,values=scores.flat();
  const avg=values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
  const name=over?tipsterSpotlight(m,markets,side,used,'attack'):tipsterSpotlight(m,markets,side==='red'?'white':'red',used,'keeper');
  return (avg===null?'':'Bizim maçlarda takım başına ortalama '+fmt(avg)+' gol çıkıyor. ')+(over?(name?'Bu hafta '+name+' da '+team(side)+' kadrosunda. Onun da gol katkısı vermesini bekliyorum. ':'')+Math.ceil(n)+' gol bence uzak bir ihtimal değil.':(name?'Rakip kalede '+name+' var; onun performansı da önemli. ':'')+'Ben '+team(side)+' tarafının '+Math.floor(n)+' golü geçemeyeceğini düşünüyorum.');
 }
 if(k==='red'||k==='white'){
  const other=markets.find(a=>a.key===(k==='red'?'white':'red'));
  const name=tipsterSpotlight(m,markets,k,used,'keeper');
  const close=other&&Math.abs(Number(other.odds)-Number(x.odds))<.20;
  return (close?'Kağıt üzerinde başa baş bir maç. ':'Bu haftaki kadrolara baktığımda dengeler biraz farklı. ')+(name?'Böyle maçlarda kalecinin eli çok değerli; '+name+' iyi bir gün geçirirse '+team(k)+' tarafı avantaj sağlayabilir. ':'Bence burada tek tek golcülerden çok savunma ve takım uyumu belirleyici olacak. ')+'Benim tercihim '+team(k)+' galibiyeti, ama kolay maç değil.';
 }
 if(/^(g1|g2|a1|a2|ga)$/.test(k)){
  const actor=x.key.slice(x.key.indexOf(':')+1),id=actor.slice(2),name=x.label.split(' · ')[0];
  const guest=actor.startsWith('g:')?extras.guests.find(g=>String(g.id)===id):null;
  const registered=actor.startsWith('p:')?id:linkedPlayerId(guest);
  const guestIds=new Set(extras.guests.filter(g=>registered?String(linkedPlayerId(g)||'')===String(registered):guest&&String(g.display_name||'').trim().toLocaleLowerCase('tr-TR')===String(guest.display_name||'').trim().toLocaleLowerCase('tr-TR')).map(g=>String(g.id)));
  const pastIds=new Set(past.map(a=>String(a.id))), played=new Set();
  if(registered)for(const p of weeklyPlayers)if(String(p.player_id)===String(registered)&&pastIds.has(String(p.match_id)))played.add(String(p.match_id));
  for(const g of extras.guests)if(guestIds.has(String(g.id))&&pastIds.has(String(g.match_id)))played.add(String(g.match_id));
  let goals=0,assists=0;const per=new Map();
  for(const e of extras.events){
   const mid=String(e.match_id);if(!played.has(mid)||!((registered&&String(e.player_id||'')===String(registered))||guestIds.has(String(e.guest_id))))continue;
   const s=per.get(mid)||[0,0];if(e.kind==='goal'){goals++;s[0]++;}if(e.kind==='assist'){assists++;s[1]++;}per.set(mid,s);
  }
  const type=k==='ga'?'gol veya asist':k.startsWith('g')?'gol':'asist',threshold=k==='g2'||k==='a2'?2:1;
  if(!played.size)return name+' hakkında henüz çok şey bilmiyoruz, o yüzden büyük konuşmayayım. Bu hafta '+(k==='ga'?'skora katkı verebilir':k.startsWith('g')?'gol bulabilir':'asist yapabilir')+' diye düşünüyorum ama biraz soru işareti var.';
  const hits=[...played].filter(mid=>{const s=per.get(mid)||[0,0];return (k==='ga'?s[0]+s[1]:k.startsWith('g')?s[0]:s[1])>=threshold;}).length;
  return name+' '+played.size+' maçta '+goals+' gol, '+assists+' asist yapmış. '+(hits===0?'Daha önce bu tahmini karşılamamış, farkındayım. O yüzden burada biraz risk alıyorum.':played.size===hits?'Oynadığı her maçta bu beklentiyi karşılamış. Bu hafta da '+(k==='ga'?'skora dokunmasını':k.startsWith('g')?'fileleri havalandırmasını':'arkadaşlarına gol hazırlamasını')+' bekliyorum.':'Bu tahmin '+hits+' maçta tutmuş. '+(k==='ga'?'Skora bir şekilde katkı vermesini':k.startsWith('g')?threshold===2?'bu hafta iki gol bulmasını':'bu hafta golle buluşmasını':threshold===2?'iki asist çıkarmasını':'bir asist yapmasını')+' bekliyorum, bakalım bizi yanıltacak mı.');
 }
 if(k==='half'){
  const halves=past.filter(p=>p.half_red_score!=null&&p.half_white_score!=null);
  const draws=halves.filter(p=>p.half_red_score===p.half_white_score).length;
  if(v==='draw')return (halves.length?'Devre skorunu bildiğimiz '+halves.length+' maçın '+draws+' tanesi eşitlikle bitmiş. ':'')+'Bu haftaki kadrolar ilk yarıda birbirini tartabilir. Ben devrede beraberlik bekliyorum.';
  const name=tipsterSpotlight(m,markets,v,used,'creation');
  return (name?'Bu hafta '+name+' üzerinden pozisyon üretebilirler. ':'İlk dakikalarda uyumu yakalamak önemli. ')+'Ben '+team(v)+' kadrosunun maça iyi başlayıp devreyi önde kapatacağını düşünüyorum.';
 }
 if(k==='period'){
  const halves=past.filter(p=>p.half_red_score!=null&&p.half_white_score!=null);
  const hits=halves.filter(p=>{const h=Number(p.half_red_score)+Number(p.half_white_score),t=Number(p.red_score)+Number(p.white_score);return v==='first'?2*h>t:v==='second'?2*h<t:2*h===t;}).length;
  return (halves.length?'Devre skorlarını bildiğimiz '+halves.length+' maçın '+hits+' tanesi bu şekilde sonuçlanmış.':'Bu konuda elimizde pek fazla veri yok.')+' '+(v==='first'?'Bence goller daha çok ilk yarıda gelir.':v==='second'?'Maç ilerledikçe oyun açılır, ikinci yarıda daha çok gol bekliyorum.':'İki devrede de aynı sayıda gol çıkabilir ama kolay tahmin değil.');
 }
 if(k==='first'||k==='last'){
  const name=tipsterSpotlight(m,markets,v,used,k==='first'?'creation':'attack');
  return (name?'Bu hafta '+name+' da '+team(v)+' tarafında; bir pozisyon yaratmaları yeter. ':'Golün zamanlaması biraz şansa da bakıyor. ')+'Ben '+(k==='first'?'açılış golünü':'son sözü')+' '+team(v)+' kadrosundan bekliyorum.';
 }
 if(k==='rm'||k==='wm'){
  const lo=Number(v),hi=Number(v2),diff=scores.map(s=>Math.abs(s[0]-s[1]));
  return (diff.length?'Son '+diff.length+' maçın '+diff.filter(d=>d>=lo&&d<=hi).length+' tanesinde bu gol farkını gördük.':'Gol farkıyla ilgili elimizde çok maç yok.')+' Bu hafta '+team(k==='rm'?'red':'white')+' kadrosunun böyle bir fark yaratabileceğini düşünüyorum. Tutması kolay değil.';
 }
 return 'Benim bu maç için bir diğer beklentim de bu. Tabii sahada her şey değişebilir.';
}
function renderTipsterWriters(matches){
 const m=[...matches].sort((a,b)=>Date.parse(a.match_date)-Date.parse(b.match_date))[0];
 const intro='<div class="szf-tipster-intro"><small>HAFTANIN ÜÇ YAZARI · PARODİ</small><h3>✍️ Tahmin Yazarları</h3></div>';
 if(!m)return intro+'<p class="empty">Tahmine açık maç yok.</p>';
 const s=couponState(m.id);
 if(s.markets===null)return intro+'<p class="soft" role="status">'+(s.error?'Oranlar yüklenemedi.':'Güncel oranlar yükleniyor…')+'</p>'+(s.error?'<button class="btn small ghost" data-coupon-load="'+attrs(m.id)+'">Tekrar dene</button>':'');
 if(!s.markets.length)return intro+'<p class="soft">Öneriler takımlar kurulduğunda hazırlanır.</p>';
 const date=new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:'long',timeZone:'Europe/Istanbul'}).format(new Date(m.match_date));
 const past=leagueMatches.filter(x=>x.status==='completed'&&x.red_score!=null&&x.white_score!=null&&Date.parse(x.match_date)<Date.parse(m.match_date));
 const average=past.length?(past.reduce((n,x)=>n+Number(x.red_score)+Number(x.white_score),0)/past.length).toLocaleString('tr-TR',{maximumFractionDigits:1}):null;
 const proposals=tipsterPicks(m,s.markets);
 const usedNames=new Set(proposals.flatMap(w=>w.legs.filter(x=>/^(g1|g2|a1|a2|ga):/.test(x.key)).map(x=>x.label.split(' · ')[0].trim().toLocaleLowerCase('tr-TR'))));
 const cards=proposals.map((writer,i)=>{
  const {name,style,role,legs}=writer;
  const note=role==='banko'?'Bu hafta fazla macera aramıyorum. Daha olası gördüğüm seçimlerle gidiyorum. Tabii futbolda garanti yok.':role==='surprise'?'Biraz ters köşe yapalım! Bu hafta zor ihtimalleri de masaya koydum. Tutması kolay değil ama bakalım.':'Ne çok temkinli ne de fazla uçuk. Takım ve oyuncu tahminlerini karıştırıp orta yolu bulmaya çalıştım.';
  return '<article class="szf-tipster-card" data-tipster-role="'+attrs(role)+'"><div class="szf-tipster-head"><span class="szf-tipster-avatar" aria-hidden="true">'+esc(name.split(' ').map(n=>n[0]).slice(0,2).join(''))+'</span><div><small>'+esc(style)+'</small><h4>'+esc(name)+'</h4></div><span class="szf-tipster-num">0'+(i+1)+'</span></div><p class="szf-tipster-note">'+esc(note)+'</p><div class="szf-tipster-picks">'+(legs.length?legs.map((x,j)=>'<div class="szf-tipster-leg"><div class="szf-history-pick-row"><span class="szf-history-dot"></span><span class="szf-history-pick-label">'+esc(couponLegLabel(x.key,x.label,x.category))+'</span><b class="szf-history-pick-odd">'+oddsFmt(x.odds)+'</b></div><p class="szf-tipster-reason">'+esc(tipsterExplain(x,m,past,s.markets,usedNames))+'</p></div>').join(''):'<p class="soft">Uygun seçim henüz yok.</p>')+'</div><div class="szf-tipster-foot"><small>'+legs.length+' seçim · Toplam oran aktarırken doğrulanır</small><button class="btn small lime" type="button" data-tipster-match="'+attrs(m.id)+'" data-tipster-index="'+i+'" '+(!legs.length||s.tipsterBusy?'disabled':'')+'>'+(s.tipsterBusy?'Kontrol ediliyor…':'Kupona aktar')+'</button></div></article>';
 }).join('');
 return intro+'<p class="soft">'+esc(date)+' · '+esc(matchTitleInfo(m.title).title||m.title||'Haftalık maç')+'</p><div class="szf-tipster-grid">'+cards+'</div>';
}
async function applyTipsterCoupon(id,index){
 const m=leagueMatches.find(x=>String(x.id)===String(id)&&x.status==='open'&&Date.parse(x.match_date)>Date.now());
 const s=couponState(id);
 if(!m||!s.markets?.length||s.tipsterBusy||couponBusy)return;
 const keys=tipsterPicks(m,s.markets)[index]?.legs.map(x=>x.key);
 if(!keys?.length)return;
 if(s.selected.length&&JSON.stringify([...s.selected].sort())!==JSON.stringify([...keys].sort())&&!confirm('Mevcut kupon seçimlerin yerine bu öneri aktarılsın mı?'))return;
 const markets=s.markets,version=s.version,epoch=s.marketEpoch,owner=user?.id;
 s.tipsterBusy=true;render();
 let data,error;
 try{({data,error}=await db.rpc('szf_coupon_quote_v359',{m:id,keys}));}catch(e){error=e;}
 s.tipsterBusy=false;
 if(user?.id!==owner||couponBoard.get(id)!==s||s.markets!==markets||s.version!==version||s.marketEpoch!==epoch||view!=='league'||leaguePageTab!=='writers'){if(view==='league'&&leaguePageTab==='writers')render();return;}
 if(error||!data?.keys||!Number.isFinite(Number(data.odds))){toast(error?formatError(error):'Öneri doğrulanamadı. Güncel oranlarla tekrar dene.',true);render();return;}
 s.version++;s.selected=[...data.keys];s.quote=data;s.accepted={selected:[...s.selected],quote:data};s.scoreRed='';s.scoreWhite='';s.error='';
 leaguePageTab='active';render();
 document.querySelector('.coupon-slip')?.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function renderLeague(){
 const leagueTitles=['Bahis Baronu','Oran Mafyası','Kupon Kurdu','Risk Tüccarı','Tahmin Fedaisi'];
 const rows=leagueStandings.map((w,i)=>`<div class="league-rank ${i<5?'league-podium league-podium-'+(i+1):''}"><span>${i+1}.</span><div class="league-rank-person"><strong>${esc(formatPersonName(w.display_name||'Oyuncu'))}</strong>${leagueTitles[i]?`<small class="league-rank-title">${['👑','🕶️','🐺','🎩','🔫'][i]} ${leagueTitles[i]}</small>`:''}</div><b>${Math.round(Number(w.balance||0)/10).toLocaleString('tr-TR')} puan</b></div>`).join('');
 const matches=leagueMatches.filter(m=>m.status==='open'&&new Date(m.match_date).getTime()>Date.now());
 const cards=leaguePageTab==='active'?matches.map(m=>{
  const id=m.id,s=couponState(id),blocked=couponBlockedKeys(id,s);
  const marketActor=x=>String(x.key).slice(String(x.key).indexOf(':')+1);
  const keeperActors=new Set((s.markets||[]).filter(x=>x.category==='Kaleci').map(marketActor));
  const isKeeperPlayerMarket=x=>x.category==='Oyuncu'&&keeperActors.has(marketActor(x));
  const marketCategory=x=>String(x.key).startsWith('period:')?'En Fazla Gol Atılan Yarı':isKeeperPlayerMarket(x)?'Kaleci':x.category;
  const groups=(s.markets||[]).filter(x=>!isKeeperPlayerMarket(x)||/^[ga][12]:/.test(x.key)).reduce((a,x)=>((a[marketCategory(x)]??=[]).push(x),a),Object.create(null));
  const order=['Maç sonucu','Toplam gol','Takım golü','İlk yarı sonucu','İlk yarı / Maç sonucu','En Fazla Gol Atılan Yarı','İlk golü atan takım','Son golü atan takım','Penaltı','Kendi kalesine gol','Galibiyet farkı','Maç skoru','Oyuncu','Kaleci','Maçın adamı'];
  for(const category of Object.keys(groups))if(!order.includes(category))order.push(category);
  if(groups['İlk yarı sonucu'])groups['İlk yarı sonucu'].sort((a,b)=>['half:red','half:draw','half:white'].indexOf(a.key)-['half:red','half:draw','half:white'].indexOf(b.key));
  if(groups['Penaltı'])groups['Penaltı'].sort((a,b)=>['penalty:yes','penalty:no'].indexOf(a.key)-['penalty:yes','penalty:no'].indexOf(b.key));
  for(const [c,keys] of Object.entries({'İlk golü atan takım':['first:red','first:white'],'Son golü atan takım':['last:red','last:white'],'En Fazla Gol Atılan Yarı':['period:first','period:draw','period:second'],'Kendi kalesine gol':['own:yes','own:no'],'İlk yarı / Maç sonucu':['htft:red:red','htft:draw:red','htft:white:red','htft:red:draw','htft:draw:draw','htft:white:draw','htft:red:white','htft:draw:white','htft:white:white']}))if(groups[c])groups[c].sort((a,b)=>keys.indexOf(a.key)-keys.indexOf(b.key));
  const lineSort=(a,b)=>{const ak=a.key.split(':'),bk=b.key.split(':');const side=t=>['under','ru','wu'].includes(t)?0:['over','ro','wo'].includes(t)?1:0;return Number(ak[1]||0)-Number(bk[1]||0)||Number(ak[2]||0)-Number(bk[2]||0)||side(ak[0])-side(bk[0])||a.key.localeCompare(b.key);};
  for(const c of ['Toplam gol','Takım golü','Maç skoru','Galibiyet farkı'])if(groups[c])groups[c].sort((a,b)=>c==='Takım golü'?(a.key[0].localeCompare(b.key[0])||lineSort(a,b)):lineSort(a,b));
  const selection=s.selected.map(k=>s.markets?.find(x=>x.key===k)).filter(Boolean);
  const estimatedOdds=selection.length?Math.round(selection.reduce((p,x)=>p*Number(x.odds),1)*100)/100:null;
  const displayedOdds=s.quote?Number(s.quote.odds):s.error?null:estimatedOdds;
  return `<div class="match-panel coupon-market"><h4>${esc(matchTitleInfo(m.title).title||m.title)}</h4>
  <p class="soft">Maç başlangıcında kapanır · ${esc(new Intl.DateTimeFormat('tr-TR',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Istanbul'}).format(new Date(m.match_date)))}</p>
  ${s.markets===null?`<p class="soft" role="status">${s.error?'Oranlar yüklenemedi.':'Oranlar yükleniyor…'}</p>${s.error?`<button class="btn small ghost" data-coupon-load="${id}">Tekrar dene</button>`:''} `:s.markets.length===0?`<p class="soft">Oranlar takımlar kurulduğunda açılır.</p><button class="btn small ghost" data-coupon-load="${id}">Yenile</button>`:`
  <div class="szf-odds-overview">${['Kırmızılar kazanır','Beraberlik','Beyazlar kazanır'].map(label=>(groups['Maç sonucu']||[]).find(x=>x.label.trim().toLocaleLowerCase('tr-TR')===label.toLocaleLowerCase('tr-TR'))).filter(Boolean).map(x=>`<button type="button" class="coupon-option szf-odds-quick" ${couponDisabledAttr(blocked.has(x.key))} data-result-color="${x.label.startsWith('Kırmızı')?'red':x.label.startsWith('Beyaz')?'white':'draw'}" aria-pressed="${s.selected.includes(x.key)}" data-coupon-match="${id}" data-coupon-key="${attrs(x.key)}"><b>${oddsFmt(x.odds)}</b><span>${esc(x.label)}</span></button>`).join('')}</div><div class="szf-all-markets"><div class="coupon-groups">${order.filter(c=>c!=='Maç sonucu'&&groups[c]?.length).map(c=>`<details data-coupon-group="${id}|${attrs(c)}" ${(s.openGroups||['Toplam gol']).includes(c)?'open':''}><summary>${esc(c)} <small>${c==='Maç skoru'?'Skor seç':groups[c].length}</small></summary><div class="coupon-options szf-market-options" data-market-category="${attrs(c)}">${renderCouponMarketOptions(c,groups[c],id,s)}</div></details>`).join('')}</div>
  </div><div class="coupon-slip"><strong>Kupon · ${selection.length}/5 · ${selection.length>1?'Kombine kupon':'Tekli kupon'}</strong>
   ${selection.length?`<div class="coupon-selected">${selection.map(x=>`<div class="szf-coupon-leg"><span>${esc(couponLegLabel(x.key,x.label,x.category))}</span><b>${oddsFmt(x.odds)}</b><button type="button" class="btn small ghost" data-coupon-match="${id}" data-coupon-key="${attrs(x.key)}" aria-label="${attrs(x.label)} seçimini kaldır">×</button></div>`).join('')}</div>`:'<p class="soft">Kupon oluşturmak için bir seçenek seç.</p>'}
   <label>Kullanılacak puan <input aria-label="Kullanılacak puan" type="number" class="text-input" min="50" step="0.1" data-coupon-amount="${id}" value="${attrs(s.stake)}"></label>
   <button class="btn small ghost" data-coupon-all="${id}">Tüm puanlar</button>
   <div class="coupon-total"><span>Toplam oran <b>${displayedOdds!==null?oddsFmt(displayedOdds):'—'}</b></span><span>Olası puan kazancı <b data-coupon-total="${id}">${displayedOdds!==null?pointsFmt(Math.round(Number(s.stake)*10*displayedOdds))+' puan':'—'}</b></span></div>${selection.length&&!s.quote&&!s.error?'<p class="soft" role="status">Kupon kontrol ediliyor…</p>':''}
   <button type="button" class="btn small lime" data-coupon-place="${id}" ${s.quote&&!couponBusy?'':'disabled'}>Kuponu kaydet</button><p class="soft szf-coupon-lock-note">Kaydedilen kuponlar değiştirilemez. İlk 60 saniyede veya kadro/takım değişirse maç başlamadan iptal edilebilir.</p>
  </div>`}
  ${s.error?`<p class="coupon-error" role="alert">${esc(s.error)}</p>`:''}</div>`;
 }).join(''):'';
 const old=leagueBets.map(x=>{
  const m=leagueMatches.find(z=>z.id===x.match_id),done=m?.status==='completed';
  const odds=Number(x.odds??(x.pick==='draw'?5:2));
  return {match_id:x.match_id,labels:[x.pick==='red'?'Kırmızılar kazanır':x.pick==='white'?'Beyazlar kazanır':'Beraberlik'],stake:x.stake,odds,payout:done?(Number(x.paid_out)|| (x.pick===m.result?Number(x.stake)*odds:0)):null,status:done?(x.pick===m.result?'won':'lost'):'pending',placed_at:x.placed_at};
 });
 const all=[...couponHistory.filter(x=>x.status!=='cancelled'),...old].sort((a,b)=>String(b.placed_at||'').localeCompare(String(a.placed_at||'')));
 const tabs=[['pending','Devam Eden'],['won','Kazanan'],['lost','Kaybeden']];
 const bucket=x=>x.status==='void'?'won':x.status;
 const visible=all.filter(x=>bucket(x)===leagueHistoryTab);
 return sectionHead('🏆 Tahmin Ligi','Bu platform yalnızca eğlence amaçlı bir spor tahmin oyunudur. Gerçek para kullanılmaz. Puanların maddi değeri yoktur ve paraya çevrilemez.')+
 `<div class="league-wallet"><small>SANAL PUAN BAKİYESİ</small><h2>${pointsFmt(leagueWallet?.balance)} puan</h2><p>Başlangıç 100 · Sonuçlanan maçta oynayana +100, diğer oyunculara +50 · Minimum kupon 50 puan</p></div>
 ${renderRecentWinningCoupons()}
 <div class="szf-league-tabs" role="tablist" aria-label="Tahmin Ligi bölümleri">${[['active','Aktif Tahminler'],['writers','Tahmin Yazarları'],['coupons','Kuponlarım'],['ranking','Puan Sıralaması']].map(([k,l])=>`<button type="button" role="tab" aria-selected="${leaguePageTab===k}" class="szf-league-tab ${leaguePageTab===k?'active':''}" data-league-tab="${k}">${l}</button>`).join('')}</div>
 <section class="szf-league-tab-panel" role="tabpanel">${leaguePageTab==='active'?`<h3>Açık maçlar</h3>${cards||'<p class="empty">Tahmine açık maç yok.</p>'}`:leaguePageTab==='writers'?renderTipsterWriters(matches):leaguePageTab==='coupons'?`<h3>Kuponlarım</h3>
 <div class="coupon-tabs" aria-label="Kuponlarım filtreleri">${tabs.map(([k,l])=>`<button type="button" class="btn small ${leagueHistoryTab===k?'lime':'ghost'}" aria-pressed="${leagueHistoryTab===k}" data-coupon-tab="${k}">${l} <small>${all.filter(x=>bucket(x)===k).length}</small></button>`).join('')}</div>
 <div class="szf-history-list">${visible.length?Array.from(new Set(visible.map(x=>x.match_id))).map(id=>({id,m:leagueMatches.find(z=>z.id===id),items:visible.filter(x=>x.match_id===id)})).sort((a,b)=>String(b.m?.match_date||b.items[0]?.placed_at||'').localeCompare(String(a.m?.match_date||a.items[0]?.placed_at||''))).map(({m,items})=>{
 const date=m?.match_date?new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Istanbul'}).format(new Date(m.match_date)):'Geçmiş maç';
 return `<section class="szf-history-day"><div class="szf-history-date"><strong>${esc(date)}</strong><small>${items.length} kupon</small></div>${items.map(x=>{
 const status={pending:'Devam ediyor',won:'Kazandı',lost:'Kaybetti',void:'İade edildi'}[x.status]||'Bekliyor';
 const statusIcon={pending:'◷',won:'✓',lost:'×',void:'↩'}[x.status]||'◷';
 const labels=x.labels||[];
 const returned=x.payout!=null?Number(x.payout):null;
 const pending=x.status==='pending';
 const rosterCancel=Number(couponRosterVersions.get(String(x.match_id))||0)>Number(x.roster_revision||0);
 const cancelUntil=Math.min(new Date(x.placed_at).getTime()+60000,new Date(m?.match_date).getTime());
 const remaining=Math.max(0,Math.ceil((cancelUntil-Date.now())/1000));
 const canCancel=pending&&cancelableCoupons.has(String(x.id))&&m?.status==='open'&&new Date(m.match_date).getTime()>Date.now()&&(rosterCancel||remaining>0);
 const amount=pending?Math.round(Number(x.stake)*Number(x.odds)):returned;
 return `<article class="szf-history-card" data-history-status="${attrs(x.status)}"><div class="szf-history-head"><small>${labels.length>1?'Kombine':'Tekli'} · ${labels.length} seçim</small><strong class="szf-history-status">${statusIcon} ${status}</strong></div><div class="szf-history-picks">${labels.map((l,i)=>{const legOdd=labels.length===1?x.odds:x.subset_odds?.[String(1<<i)];return `<div class="szf-history-pick-row"><span class="szf-history-dot"></span><span class="szf-history-pick-label">${esc(couponLegLabel(x.selections?.[i],l))}</span><b class="szf-history-pick-odd">${legOdd!=null&&Number.isFinite(Number(legOdd))?oddsFmt(legOdd):'—'}</b></div>`;}).join('')}</div><div class="szf-history-metrics"><div><small>Kullanılan puan</small><b>${pointsFmt(x.stake)}</b></div><div><small>Toplam oran</small><b>${oddsFmt(x.odds)}</b></div><div><small>${pending?'Olası kazanç':x.status==='void'?'İade edilen':'Kazanılan puan'}</small><b class="szf-history-return">${amount===null?'—':pointsFmt(amount)}</b></div></div>${canCancel?`<div class="szf-history-cancel" ${rosterCancel?'':`data-coupon-cancel-until="${cancelUntil}"`}><p>${rosterCancel?'Kadro veya takımlar değişti. Kuponunu iptal edebilir ve puanını geri alabilirsin.':`İptal hakkın: <strong data-coupon-cancel-countdown>${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}</strong>`}</p><button type="button" class="btn small ghost" data-coupon-cancel="${attrs(x.id)}" ${couponCancelBusy?'disabled':''}>Kuponu iptal et · ${pointsFmt(x.stake)} puanı geri al</button></div>`:''}</article>`;
 }).join('')}</section>`;
 }).join(''):'<p class="empty">Bu sekmede kupon yok.</p>'}</div>`:`<h3>🏆 Puan sıralaması</h3>${rows||'<p class="empty">Henüz sıralama yok.</p>'}`}</section>`;
}
function couponMarketsVisible(){return view==='league'&&!selectedPlayer&&['active','writers'].includes(leaguePageTab);}
function prefetchOpenCouponMarkets(){
 if(!db||!user)return;
 for(const m of leagueMatches){
  if(m.status!=='open'||new Date(m.match_date).getTime()<=Date.now())continue;
  const s=couponState(m.id);
  if(s.markets===null&&!s.busy&&!s.error)void loadCouponMarkets(m.id,true);
 }
}
async function loadCouponMarkets(id,quiet=false){
 if(!db||!user)return;
 const s=couponState(id);if(s.busy)return;
 const owner=user.id,epoch=(s.marketEpoch||0)+1;s.marketEpoch=epoch;
 s.busy=true;s.error='';
 if(!quiet&&couponMarketsVisible())render();
 let data,error;
 try{({data,error}=await db.rpc('szf_coupon_quote_v359',{m:id,keys:null}));}catch(e){error=e;}
 if(user?.id!==owner||couponBoard.get(id)!==s||s.marketEpoch!==epoch)return;
 s.busy=false;
 if(error){if(!quiet||couponMarketsVisible())s.error='Oranlar yüklenemedi: '+formatError(error);}
 else{s.markets=data?.markets||[];s.selected=[];s.quote=null;s.accepted=null;}
 if(couponMarketsVisible())render();
}
async function toggleCouponLeg(id,key){
 const s=couponState(id);
 if(s.selected.includes(key)){s.selected=s.selected.filter(k=>k!==key);if(key.startsWith('score:')){s.scoreRed='';s.scoreWhite='';}}
 else {
  if(couponBlockedKeys(id,s).has(key))return;
  const next=couponCandidateKeys(s.selected,key);if(!next||next.length>5)return;
  s.selected=next;
 }
 const version=++s.version;
 s.error='';s.quote=null;render();
 if(!s.selected.length){s.accepted=null;return;}
 let data,error;
 try{({data,error}=await db.rpc('szf_coupon_quote_v359',{m:id,keys:[...s.selected]}));}catch(e){error=e;}
 if(version!==s.version)return;
 if(error){
  const message=formatError(error);
  if(/çelişiyor|birleştirilemez|birleştiremezsin|yalnızca bir tahmin/i.test(message)){
   const accepted=s.accepted;
   s.selected=accepted?[...accepted.selected]:[];s.quote=accepted?.quote||null;s.error='';
   toast(message+' · Son geçerli kupon korundu.',true);
  }else s.error=/statement timeout|57014/i.test(message)?'Kupon hesaplanırken zaman aşımı oldu. Seçimi kaldırıp tekrar ekleyerek yeniden deneyebilirsin.':message;
 }else{s.quote=data;s.accepted={selected:[...s.selected],quote:data};}
 render();
}
function couponAmountChanged(id,value){
 const s=couponState(id);s.stake=value;
 const total=document.querySelector(`[data-coupon-total="${id}"]`);
 if(total)total.textContent=s.quote&&Number(value)>0?pointsFmt(Math.round(Number(value)*10*Number(s.quote.odds)))+' puan':'—';
}
async function refreshCouponCancellationRights(){
 if(!db||!user)return;
 const [rights,versions]=await Promise.all([db.rpc('szf_coupon_cancelable_v383'),db.rpc('szf_coupon_roster_versions_v383')]);
 if(!user)return false;
 let changed=false;
 if(!rights.error){
  const next=new Set((rights.data||[]).map(x=>String(x.coupon_id)));
  changed=next.size!==cancelableCoupons.size||[...next].some(k=>!cancelableCoupons.has(k));cancelableCoupons=next;
 }
 if(!versions.error)for(const row of versions.data||[]){
  const id=String(row.match_id),revision=String(row.revision);
  if(couponRosterVersions.has(id)&&couponRosterVersions.get(id)!==revision){
   const st=couponState(id);st.marketEpoch=(st.marketEpoch||0)+1;st.version++;st.markets=null;st.selected=[];st.quote=null;st.accepted=null;st.busy=false;st.error='';changed=true;
  }
  couponRosterVersions.set(id,revision);
 }
 return changed;
}
function updateCouponCancelCountdowns(){
 for(const el of document.querySelectorAll('[data-coupon-cancel-until]')){
  const seconds=Math.max(0,Math.ceil((Number(el.dataset.couponCancelUntil)-Date.now())/1000));
  if(!seconds){el.remove();continue;}
  const label=el.querySelector('[data-coupon-cancel-countdown]');
  if(label)label.textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
 }
}
async function cancelSavedCoupon(id){
 if(couponCancelBusy||!cancelableCoupons.has(String(id)))return;
 if(!confirm('Kuponu iptal etmek istediğine emin misin? Kullanılan puanın tamamı geri verilecek.'))return;
 couponCancelBusy=true;render();
 const {error}=await db.rpc('szf_coupon_cancel_v383',{coupon_id:id});
 couponCancelBusy=false;
 if(error){toast(formatError(error),true);await refreshCouponCancellationRights();render();return;}
 await loadLeagueData();render();toast('Kupon iptal edildi, kullanılan puan iade edildi.');
}
async function placeCoupon(id){
 const s=couponState(id),stake=Math.round(Number(s.stake)*10),quote=s.quote;
 if(couponBusy||!quote)return;
 if(!Number.isSafeInteger(stake)||stake<500||stake>Number(leagueWallet?.balance||0))return toast('En az 50 puan gir ve bakiyeni aşma.',true);
 if(!confirm('Kuponu kaydetmek istediğine emin misin? Kaydettikten sonra seçimleri, oranı ve kullanılan puanı değiştiremezsin. İlk 60 saniyede veya kadro/takım değişirse maç başlamadan kuponu iptal edebilirsin.'))return;
 couponBusy=true;render();
 let error;
 try{({error}=await db.rpc('szf_coupon_place_v359',{m:id,keys:quote.keys,amount:stake,quoted_odds:quote.odds}));}catch(e){error=e;}
 couponBusy=false;
 if(error){s.error=formatError(error);if(s.error.includes('Oran değişti')){s.quote=null;await loadCouponMarkets(id);}else render();return;}
 s.selected=[];s.quote=null;s.accepted=null;s.scoreRed='';s.scoreWhite='';s.error='';s.version++;
 leaguePageTab='coupons';leagueHistoryTab='pending';
 await loadLeagueData();render();toast('Kupon kaydedildi. İlk 60 saniyede iptal edebilirsin.');
}

function render(){
 // A data refresh must not destroy an active score entry field mid-keystroke.
 const oldFocus=view==='assessment'?document.activeElement:null;
 const scoreFocus=oldFocus?.matches?.('[data-v70-score]')?{
   key:oldFocus.dataset.v70Score,
   target:oldFocus.closest('[data-target]')?.dataset.target,
   start:oldFocus.selectionStart,
   end:oldFocus.selectionEnd
 }:null;
 if(scoreFocus){
   const draft=assessmentDrafts.get(String(scoreFocus.target))||{};
   draft[scoreFocus.key]=oldFocus.value;
   assessmentDrafts.set(String(scoreFocus.target),draft);
 }
 displayMode();
 const headings={home:'ANA SAYFA',players:'OYUNCULAR',ranking:'SIRALAMA',statistics:'İSTATİSTİKLER',teams:'TAKIM KUR',matches:'MAÇLAR',assessment:'OYUNCU DEĞERLENDİR',league:'TAHMİN LİGİ',account:'HESABIM'};
 $('crumbPage').textContent=selectedPlayer?'OYUNCU DETAY':headings[view];
 document.querySelectorAll('[data-view]').forEach(el=>el.classList.toggle('active',el.dataset.view===view));
 $('content').innerHTML=selectedPlayer?detail(currentCards().find(c=>c.id===selectedPlayer)):view==='home'?renderHome():view==='players'?renderPlayers():view==='ranking'?renderRanking():view==='statistics'?renderStatistics():view==='teams'?renderMatches():view==='matches'?renderMatches():view==='assessment'?renderAssessment():view==='league'?renderLeague():renderAccount();
 if(scoreFocus&&view==='assessment'){const field=[...document.querySelectorAll('[data-v70-score]')].find(x=>x.dataset.v70Score===scoreFocus.key&&x.closest('[data-target]')?.dataset.target===scoreFocus.target);if(field){field.focus({preventScroll:true});try{field.setSelectionRange(scoreFocus.start,scoreFocus.end)}catch(_){}}}
 if(view==='matches')for(const id of openMatchRosters){$('roster-'+id)?.classList.remove('hidden');$('roster-'+id)?.closest('.szf-history-compact')?.classList.add('szf-history-open');}
 bindContent();
 if(couponMarketsVisible())for(const m of leagueMatches){const s=couponState(m.id);if(m.status==='open'&&new Date(m.match_date).getTime()>Date.now()&&s.markets===null&&!s.busy&&!s.error)queueMicrotask(()=>{if(couponMarketsVisible()&&!s.busy&&s.markets===null&&!s.error)loadCouponMarkets(m.id);});}
 fillInlineSharePreviews();
}
function bindContent(){
 szfBindAccountTabs();
 szfBindNewsPanel();
 document.querySelectorAll('[data-coupon-cancel]').forEach(el=>el.addEventListener('click',()=>cancelSavedCoupon(el.dataset.couponCancel)));
 document.querySelectorAll('[data-league-tab]').forEach(el=>el.addEventListener('click',async()=>{leaguePageTab=el.dataset.leagueTab;render();if(leaguePageTab==='coupons'){await refreshCouponCancellationRights();if(view==='league'&&leaguePageTab==='coupons')render();}}));
 document.querySelectorAll('[data-coupon-tab]').forEach(el=>el.addEventListener('click',()=>{leagueHistoryTab=el.dataset.couponTab;render();}));
 szfEditorBind();
 document.getElementById('szf-delete-account')?.addEventListener('click',async()=>{
  if(!adminInfo||view!=='account')return toast('Bu işlem yalnızca Hesabım bölümündeki yöneticilere açıktır.',true);
  const id=document.getElementById('szf-delete-account-id')?.value;
  const target=registeredAccountChoices().find(p=>String(p.id)===String(id));
  if(!target||String(id)===String(user.id))return toast('Silinecek oyuncuyu seç.',true);
  if(!confirm(`${target.display_name} hesabı KALICI olarak silinecek. Maç ve istatistik verileri etkilenebilir. Devam edilsin mi?`))return;
  const typed=prompt(`İşlemi onaylamak için ${target.display_name} yaz:`);
  if(typed!==target.display_name)return toast('Doğrulama iptal edildi.',true);
  const {error}=await db.rpc('szf_admin_delete_account_v136',{p_target:id});
  if(error)return toast('Hesap silinemedi: '+formatError(error),true);
  await loadProfileAndCards();await loadLeagueData();render();toast('Hesap silindi.');
 });
 document.querySelectorAll('[data-inline-build]').forEach(btn=>btn.addEventListener('click',()=>{inlineTeamBuilderOpen=!inlineTeamBuilderOpen;openMatchRosters.add(String(btn.dataset.inlineBuild));render();}));
 document.querySelectorAll('[data-comparison-mode]').forEach(btn=>btn.addEventListener('click',()=>{comparisonMode=btn.dataset.comparisonMode;render()}));
 document.querySelectorAll('[data-match-tab]').forEach(btn=>btn.addEventListener('click',()=>{selectedMatchTab=btn.dataset.matchTab;render()}));
 const rivalryA=$('rivalryLeft'),rivalryB=$('rivalryRight');
 if(rivalryA&&rivalryB){
  rivalryA.value=rivalryLeft;rivalryB.value=rivalryRight;
  const onChoice=()=>{rivalryLeft=rivalryA.value;rivalryRight=rivalryB.value;rivalryCompared=false;render()};
  rivalryA.addEventListener('change',onChoice);rivalryB.addEventListener('change',onChoice);
  $('rivalryCompare')?.addEventListener('click',()=>{if(!rivalryLeft||!rivalryRight||rivalryLeft===rivalryRight)return;rivalryCompared=true;render()});
 }

 document.querySelectorAll('[data-szf-profile-tab]').forEach(btn=>btn.addEventListener('click',()=>{
  szfProfileTab=btn.dataset.szfProfileTab;
  document.querySelectorAll('[data-szf-profile-tab]').forEach(tab=>{const active=tab.dataset.szfProfileTab===szfProfileTab;tab.classList.toggle('active',active);tab.setAttribute('aria-pressed',String(active));});
  document.querySelectorAll('[data-szf-profile-panel]').forEach(panel=>{panel.style.display=panel.dataset.szfProfilePanel===szfProfileTab?'':'none';});
 }));
 document.querySelectorAll('[data-profile-duel]').forEach(el=>el.addEventListener('click',()=>{szfProfileDuel=true;szfDuelLeft=el.dataset.profileOwner;szfDuelRight=el.dataset.profileDuel;selectedPlayer=null;view='statistics';selectedStatsTab='duel';render();window.scrollTo(0,0)}));
 document.querySelectorAll('[data-szf-duel]').forEach(el=>el.addEventListener('change',()=>{if(el.dataset.szfDuel==='left')szfDuelLeft=el.value;else szfDuelRight=el.value;render()}));
 document.querySelectorAll('[data-stats-tab]').forEach(btn=>btn.addEventListener('click',()=>{if(btn.dataset.statsTab==='duel'&&selectedStatsTab!=='duel'){szfProfileDuel=false;szfDuelRight='';}selectedStatsTab=btn.dataset.statsTab;render()}));
 document.querySelector('[data-stats-sort]')?.addEventListener('change',el=>{statsSortMode[el.target.dataset.statsSort]=el.target.value;render()});
 document.querySelectorAll('[data-stats-sort-head]').forEach(btn=>btn.addEventListener('click',()=>{statsSortMode[btn.dataset.statsSortFor]=btn.dataset.statsSortHead;render()}));
 refreshHomeCountdown();
 document.querySelectorAll('[data-home-nav]').forEach(el=>el.addEventListener('click',()=>{view=el.dataset.homeNav;selectedPlayer=null;render();window.scrollTo({top:0,behavior:'smooth'});}));
 document.querySelectorAll('[data-player]').forEach(el=>el.addEventListener('click',()=>{
  const switcher=el.closest('[data-jersey-switch]');
  if(switcher){switcher.classList.add('szf-jersey-flipped');return;}
  szfProfileTab='stats';selectedPlayer=el.dataset.player;render();document.querySelector('#content').scrollIntoView({behavior:'smooth',block:'start'});
 }));
 document.querySelectorAll('[data-jersey-toggle]').forEach(el=>el.addEventListener('click',()=>{
  el.closest('[data-jersey-switch]')?.classList.remove('szf-jersey-flipped');
 }));;
 document.querySelectorAll('[data-back]').forEach(el=>el.addEventListener('click',()=>{selectedPlayer=null;render()}));
 document.querySelectorAll('[data-login]').forEach(el=>el.addEventListener('click',()=>openAuth()));
 // v186: Save handler is attached once at document level, even if bindContent fails.

 const ratingForm=$('v70VoteForm');
 if(ratingForm){
  const target=ratingForm.dataset.target;
  const existing=myVotes.find(v=>String(v.target_id)===String(target));
  const saved=Array.isArray(existing?.scores)?existing.scores.map(Number):null;
  const mode=ratingForm.dataset.mode;
  const updateAverage=()=>{
   if(mode==='match'){updateMatchDeltaUI(ratingForm);return;}
   if(mode==='locked'){const out=$('szf-live-rating')?.querySelector('strong');if(out)out.textContent=saved?.length===6?String(Math.round(saved.reduce((a,n)=>a+n,0)/6)):'—';return;}
   const inputs=[...ratingForm.querySelectorAll('[data-v70-score]')];
   const complete=inputs.length===6&&inputs.every(el=>el.value.trim()!==''&&Number.isInteger(Number(el.value))&&Number(el.value)>=1&&Number(el.value)<=99);
   const scores=inputs.map(el=>Number(el.value));
   const out=$('szf-live-rating')?.querySelector('strong');
   if(out)out.textContent=complete?String(Math.round(scores.reduce((sum,v)=>sum+v,0)/6)):'—';
   const btn=$('v70SubmitBtn');
   if(btn){const changed=!saved||saved.length!==6||scores.some((v,i)=>v!==saved[i]);btn.disabled=!complete||!changed;btn.setAttribute('aria-disabled',String(btn.disabled));}
  };
  // Native keyboard entry: do not preventDefault, replace the focused node,
  // or rewrite input.value while a user is typing.
  ratingForm.querySelectorAll('[data-v70-score]').forEach(field=>{
   const keep=()=>{
    const key=String(ratingForm.dataset.target);
    const draft=assessmentDrafts.get(key)||{};
    draft[field.dataset.v70Score]=field.value;
    assessmentDrafts.set(key,draft);
    updateAverage();
   };
   field.addEventListener('input',keep);
   field.addEventListener('change',keep);
  });
  ratingForm.addEventListener('input',updateAverage);ratingForm.addEventListener('change',updateAverage);updateAverage();
 }

 $('v70Target')?.addEventListener('change',e=>saveAssessmentBeforeNavigation(Number(e.target.value)));
 
 document.getElementById('resetTeamPreview')?.addEventListener('click',()=>{
  teamData=null;manualRed.clear();teamMode='auto';render();toast('Takım dağılımı sıfırlandı. Katılımcılar korundu.');
 });
 document.querySelectorAll('[data-attendance-remove]').forEach(el=>el.addEventListener('click',async()=>{
  if(!adminInfo)return toast('Bu işlem yalnızca yöneticilere açıktır.',true);
  const matchId=el.dataset.attendanceRemove,personId=el.dataset.attendanceId;
  const match=leagueMatches.find(x=>String(x.id)===String(matchId));
  if(!match||match.status==='completed')return toast('Tamamlanmış maçın kadrosu değiştirilemez.',true);
  if(!confirm(`${formatPersonName(el.dataset.attendanceName)} maç kadrosundan çıkarılsın mı?`))return;
  el.disabled=true;
  if(el.dataset.attendanceGuest==='1')await guestAction(personId,'remove');
  else await removeRosterPlayer(matchId,personId);
 }));
 document.querySelectorAll('[data-swap-keepers]').forEach(el=>el.addEventListener('click',async()=>{
  if(!adminInfo||!db)return toast('Kalecileri sadece yönetici değiştirebilir.',true);
  const matchId=el.dataset.swapKeepers;
  const match=leagueMatches.find(x=>String(x.id)===String(matchId));
  if(!match||match.status==='completed')return toast('Tamamlanmış maç değiştirilemez.',true);
  const people=weeklyPlayers.filter(x=>String(x.match_id)===String(matchId));
  const guests=extras.guests.filter(x=>String(x.match_id)===String(matchId));
  const findKeeper=color=>{
   const roster=[
    ...people.filter(x=>x.team_color===color).map(x=>{const p=currentCards().find(c=>String(c.id)===String(x.player_id));return {id:String(x.player_id),guest:false,name:p?.display_name||'Oyuncu',position:p?.position||'ORT',secondary_position:p?.secondary_position||''}}),
    ...guests.filter(x=>x.team_color===color).map(g=>{const p=linkedCard(g);return {id:String(g.id),guest:true,name:guestDisplayName(g),position:p?.position||g.position||'ORT',secondary_position:p?.secondary_position||g.secondary_position||''}})
   ];
   return roster.length===7?pitchFormation(roster).find(x=>x.assigned_role==='KL'):null;
  };
  const red=findKeeper('red'),white=findKeeper('white');
  if(!red||!white)return toast('Önce iki takımı da 7 kişi olarak kaydet.',true);
  if(!confirm(`${formatPersonName(red.name)} (Kırmızı) ve ${formatPersonName(white.name)} (Beyaz) yer değiştirsin mi?`))return;
  el.disabled=true;
  const {error}=await db.rpc('szf_swap_goalkeepers_v179',{p_match:matchId,p_red_id:red.id,p_red_guest:red.guest,p_white_id:white.id,p_white_guest:white.guest});
  if(error){el.disabled=false;return toast('Kaleci değişimi kaydedilemedi: '+formatError(error),true)}
  openMatchRosters.add(String(matchId));await loadLeagueData();render();toast('Kaleciler değiştirildi. Diğer oyuncular korundu.');
 }));
 document.querySelectorAll('[data-reset-saved-teams]').forEach(el=>el.addEventListener('click',async()=>{
  if(!adminInfo)return toast('Bu işlem yalnızca yöneticilere açıktır.',true);
  const matchId=el.dataset.resetSavedTeams;
  const match=leagueMatches.find(x=>String(x.id)===String(matchId));
  if(!match||match.status==='completed')return toast('Tamamlanmış maçın takımları sıfırlanamaz.',true);
  if(!confirm('Mevcut takım dağılımı silinecek. Oyuncuların maça katılımı korunacak. Emin misiniz?'))return;
  el.disabled=true;
  const people=weeklyPlayers.filter(x=>String(x.match_id)===String(matchId)&&x.team_color);
  const guests=extras.guests.filter(x=>String(x.match_id)===String(matchId)&&x.team_color);
  let updated=0;
  for(const x of people){
   const {error}=await db.rpc('szf_assign_match_team_v32',{p_match:matchId,p_player:x.player_id,p_team:null});
   if(error){await loadLeagueData();render();return toast(`${updated} oyuncu temizlendi. Sıfırlama tamamlanamadı: ${formatError(error)}`,true)}
   updated++;
  }
  for(const x of guests){
   const {error}=await db.rpc('szf_guest_team_v53',{p_guest:x.id,p_team:null});
   if(error){await loadLeagueData();render();return toast(`${updated} oyuncu temizlendi. Sıfırlama tamamlanamadı: ${formatError(error)}`,true)}
   updated++;
  }
  teamData=null;manualRed.clear();teamMode='auto';inlineTeamBuilderOpen=false;
  openMatchRosters.add(String(matchId));await loadLeagueData();render();toast('Takım dağılımı sıfırlandı. Katılımcılar korundu.');
 }));
 document.querySelectorAll('[data-team-rating]').forEach(el=>el.addEventListener('change',()=>{
  if(!adminInfo)return;
  const raw=el.value.trim(),n=Number(raw);
  if(raw!==''&&(!Number.isInteger(n)||n<1||n>99)){toast('Denge puanı 1–99 arasında olmalı.',true);el.value=teamRatingOverrides[String(el.dataset.teamRating)]??'';return;}
  if(raw==='')delete teamRatingOverrides[String(el.dataset.teamRating)];
  else teamRatingOverrides[String(el.dataset.teamRating)]=n;
  teamData=null;render();toast('Geçici denge puanı güncellendi. Takımları yeniden oluştur.');
 }));
 document.querySelectorAll('[data-team]').forEach(el=>el.addEventListener('change',()=>{teamData=null;el.checked?teamSelections.add(el.dataset.team):teamSelections.delete(el.dataset.team);render()}));
 document.querySelectorAll('[data-mode]').forEach(el=>el.addEventListener('click',async()=>{
  const requestedMode=el.dataset.mode;
  teamMode=requestedMode;teamData=null;render();
  // Otomatik Dengeli tek tiklamada takimi kurar; yalnizca mod secmez.
  if(requestedMode==='auto')await buildTeams();
 }));
 document.querySelector('[data-team-add-player]')?.addEventListener('click',e=>{
  if(!adminInfo)return;
  rosterPickerMatch=e.currentTarget.dataset.teamAddPlayer;rosterSearch='';teamData=null;
  render();$('rosterPickerDialog')?.showModal();
 });
 document.querySelectorAll('[data-team-remove-player]').forEach(el=>el.addEventListener('click',async()=>{
  if(!adminInfo)return;
  const m=nextTeamMatch(),id=el.dataset.teamRemovePlayer;
  if(!m||!id)return;
  const person=teamBuilderCandidates().find(p=>String(p.id)===String(id));
  if(!confirm(`${formatPersonName(person?.display_name||'Oyuncu')} bu maçın kadrosundan çıkarılsın mı?`))return;
  el.disabled=true;teamData=null;
  await removeRosterPlayer(m.id,id);
 }));
 document.querySelectorAll('[data-team-remove-guest]').forEach(el=>el.addEventListener('click',async()=>{
  if(!adminInfo)return;
  const id=el.dataset.teamRemoveGuest;
  const guest=extras.guests.find(g=>String(g.id)===String(id));
  const match=nextTeamMatch();
  if(!guest||!match||String(guest.match_id)!==String(match.id))return toast('Misafir bu maçta bulunamadı. Sayfayı yenile.',true);
  if(!confirm(`${formatPersonName(guest.display_name)} (Misafir) bu maçın kadrosundan çıkarılsın mı? Önceki maçlarının istatistikleri korunur.`))return;
  el.disabled=true;
  await guestAction(id,'remove');
 }));
 document.querySelectorAll('[data-toggle-red]').forEach(el=>el.addEventListener('click',()=>{
 const id=el.dataset.toggleRed;
 if(manualRed.has(id))manualRed.delete(id);
 else if(manualRed.size>=7)return toast('Kırmızı takımda en fazla 7 oyuncu olabilir.',true);
 else manualRed.add(id);
 teamData=null;render();
}));
 document.querySelectorAll('[data-red]').forEach(el=>el.addEventListener('change',()=>{el.checked?manualRed.add(el.dataset.red):manualRed.delete(el.dataset.red);render()}));
 document.querySelector('[data-assess-prev]')?.addEventListener('click',()=>saveAssessmentBeforeNavigation(Math.max(0,weeklyIndex-1)));
 document.querySelector('[data-assess-next]')?.addEventListener('click',()=>saveAssessmentBeforeNavigation(Math.min(weeklyIndex+1,orderedAssessmentPlayers().length-1),true));
 // v182: delta clicks handled via a persistent delegated handler (safe across rerenders).
 document.querySelectorAll('[data-assessment-select]').forEach(el=>el.addEventListener('click',()=>{weeklyIndex=Number(el.dataset.assessmentSelect);render()}));
 document.querySelectorAll('[data-assess]').forEach(el=>el.addEventListener('click',()=>submitAssessment(el.dataset.match,el.dataset.player,el.dataset.assess,Number(el.dataset.delta))));
 document.querySelectorAll('[data-tipster-match]').forEach(el=>el.addEventListener('click',()=>applyTipsterCoupon(el.dataset.tipsterMatch,Number(el.dataset.tipsterIndex))));
 document.querySelectorAll('[data-coupon-load]').forEach(el=>el.addEventListener('click',()=>loadCouponMarkets(el.dataset.couponLoad)));
 document.querySelectorAll('[data-score-pick-red],[data-score-pick-white]').forEach(el=>el.addEventListener('change',()=>{const red=el.hasAttribute('data-score-pick-red');const st=couponState(red?el.dataset.scorePickRed:el.dataset.scorePickWhite);if(red)st.scoreRed=el.value;else st.scoreWhite=el.value;render();}));
 document.querySelectorAll('[data-coupon-key]').forEach(el=>el.addEventListener('click',()=>toggleCouponLeg(el.dataset.couponMatch,el.dataset.couponKey)));
 document.querySelectorAll('[data-coupon-place]').forEach(el=>el.addEventListener('click',()=>placeCoupon(el.dataset.couponPlace)));
 document.querySelectorAll('[data-coupon-amount]').forEach(el=>el.addEventListener('input',()=>couponAmountChanged(el.dataset.couponAmount,el.value)));
 document.querySelectorAll('[data-coupon-all]').forEach(el=>el.addEventListener('click',()=>{const id=el.dataset.couponAll;const f=document.querySelector(`[data-coupon-amount="${id}"]`);if(f){f.value=Number(leagueWallet?.balance||0)/10;couponAmountChanged(id,f.value)}}));
 document.querySelectorAll('[data-all-markets]').forEach(el=>el.addEventListener('toggle',()=>{if(el.isConnected)couponState(el.dataset.allMarkets).allOpen=el.open;}));
 document.querySelectorAll('[data-coupon-group]').forEach(el=>el.addEventListener('toggle',()=>{if(el.isConnected){const [id,c]=el.dataset.couponGroup.split('|');const s=couponState(id);const list=new Set(s.openGroups||['Toplam gol']);if(el.open)list.add(c);else list.delete(c);s.openGroups=[...list];}}));
 document.querySelectorAll('[data-open-guest-form]').forEach(el=>el.addEventListener('click',()=>{if(!adminInfo)return toast('Anonim oyuncu eklemek için yönetici yetkisi gerekiyor. Yönetici hesabının Supabase yetkisini kontrol et.',true);const id=el.dataset.openGuestForm;const panel=$('roster-'+id);if(panel){panel.classList.remove('hidden');panel.scrollIntoView({behavior:'smooth',block:'nearest'});$('guest-name-'+id)?.focus();}}));
 document.querySelectorAll('[data-guest-add]').forEach(el=>el.addEventListener('click',()=>addGuest(el.dataset.guestAdd)));
 $('adminLinkNow')?.addEventListener('click',async()=>{const guest=$('adminGuestLink')?.value,player=$('adminUserLink')?.value;if(!guest||!player)return toast('Anonim ve kayıtlı oyuncuyu seç.',true);const gn=extras.guests.find(g=>g.id===guest)?.display_name||'Anonim oyuncu';const pn=currentCards().find(c=>c.id===player)?.display_name||'Kayıtlı oyuncu';if(!confirm(`${gn} kaydını ${pn} hesabıyla eşleştir?`))return;await guestAction(guest,'link',player);});
 document.querySelectorAll('[data-link-guest-group]').forEach(el=>el.addEventListener('click',async()=>{
  if(!adminInfo)return toast('Bu işlem yalnızca yöneticilere açıktır.',true);
  const ids=el.dataset.linkGuestGroup.split(',').filter(Boolean);
  const group=extras.guests.filter(g=>ids.includes(String(g.id))&&!linkedPlayerId(g));
  if(!group.length)return toast('Eşleştirilecek misafir bulunamadı.',true);
  const cards=registeredAccountChoices();
  const name=prompt(`${formatPersonName(group[0].display_name)} misafirini kayıtlı oyuncuyla eşleştir. Oyuncunun tam adını yaz:\n${cards.map(c=>formatPersonName(c.display_name)).join('\n')}`);
  if(!name)return;
  const matches=cards.filter(c=>formatPersonName(c.display_name).toLocaleLowerCase('tr')===formatPersonName(name).toLocaleLowerCase('tr'));
  if(matches.length!==1)return toast('Kayıtlı oyuncunun tam adını eksiksiz yaz.',true);
  if(!confirm(`${group.length} misafir kaydı → ${formatPersonName(matches[0].display_name)} hesabına bağlansın mı?`))return;
  el.disabled=true;
  let done=0;
  for(const guest of group){
   const {error}=await db.rpc('szf_link_guest_v53',{p_guest:guest.id,p_player:matches[0].id});
   if(error){await loadLeagueData();render();return toast(`${done} kayıt eşleştirildi, kalanlarda hata: ${formatError(error)}`,true)}
   done++;
  }
  await loadLeagueData();render();toast(`${done} misafir kaydı eşleştirildi.`);
 }));
 document.querySelectorAll('[data-open-guest-link]').forEach(el=>el.addEventListener('click',async()=>{if(!adminInfo)return;const guest=extras.guests.find(g=>String(g.id)===String(el.dataset.openGuestLink));if(!guest)return;const cards=registeredAccountChoices();const name=prompt(`${guest.display_name} (Misafir) hesabını eşleştir. Kayıtlı oyuncu adını yaz:\n${cards.map(c=>formatPersonName(c.display_name)).join('\n')}`);if(!name)return;const match=cards.filter(c=>formatPersonName(c.display_name).toLocaleLowerCase('tr')===formatPersonName(name).toLocaleLowerCase('tr'));if(match.length!==1)return toast('Tek bir kayıtlı oyuncunun tam adını yaz.',true);if(!confirm(`${guest.display_name} → ${match[0].display_name} eşleştirilsin mi?`))return;await guestAction(guest.id,'link',match[0].id);}));
 document.querySelectorAll('[data-history-team]').forEach(el=>el.addEventListener('change',async()=>{if(!adminInfo)return;const match=el.dataset.historyMatch,id=el.dataset.historyTeam;const fn=el.dataset.historyGuest==='1'?'szf_history_guest_team_v97':'szf_history_player_team_v97';const args=el.dataset.historyGuest==='1'?{p_guest:id,p_team:el.value||null}:{p_match:match,p_player:id,p_team:el.value||null};const {error}=await db.rpc(fn,args);if(error)return toast('Geçmiş takım kaydı için v97 SQL kurulumunu kontrol et: '+formatError(error),true);openMatchRosters.add(match);await loadLeagueData();render();toast('Takım kaydedildi.');}));
 document.querySelectorAll('[data-link-guest]').forEach(el=>el.addEventListener('change',()=>{if(el.value&&confirm('Bu misafir kaydını seçilen kullanıcıyla eşleştir?'))guestAction(el.dataset.linkGuest,'link',el.value)}));
 document.querySelectorAll('[data-guest-team]').forEach(el=>el.addEventListener('change',()=>guestAction(el.dataset.guestTeam,'team',el.value)));
 document.querySelectorAll('[data-remove-guest]').forEach(el=>el.addEventListener('click',()=>{if(confirm('Misafiri bu maçtan çıkar?'))guestAction(el.dataset.removeGuest,'remove')}));
 document.querySelectorAll('[data-leave-queue]').forEach(el=>el.addEventListener('click',()=>leaveQueue(el.dataset.leaveQueue)));
 
 document.querySelectorAll('[data-score-editor]').forEach(el=>el.addEventListener('click',()=>{if(!adminInfo)return toast('Bu işlem yalnızca yöneticilere açıktır.',true);const panel=$('roster-'+el.dataset.scoreEditor);if(panel){openMatchRosters.add(el.dataset.scoreEditor);panel.classList.remove('hidden');panel.scrollIntoView({behavior:'smooth',block:'center'});}}));
 document.querySelectorAll('[data-save-score]').forEach(el=>el.addEventListener('click',async()=>{if(!adminInfo)return;const id=el.dataset.saveScore;if(!scoreEntryAllowed(id))return toast('Maç sonucu başlangıçtan 1 saat sonra girilebilir.',true);const r=$('score-red-'+id)?.value,w=$('score-white-'+id)?.value;if(r===''||w==='')return toast('İki takımın skorunu da gir.',true);const red=Number(r),white=Number(w);if(!Number.isInteger(red)||!Number.isInteger(white)||red<0||white<0||red>99||white>99)return toast('Skor 0-99 arası olmalı.',true);const hr=$('half-red-'+id)?.value??'',hw=$('half-white-'+id)?.value??'',pen=$('penalty-'+id)?.value??'';const halfRed=hr===''?null:Number(hr),halfWhite=hw===''?null:Number(hw);if((halfRed===null)!==(halfWhite===null)||halfRed!==null&&(!Number.isInteger(halfRed)||!Number.isInteger(halfWhite)||halfRed<0||halfWhite<0||halfRed>red||halfWhite>white))return toast('İlk yarı skoru maç sonu skorunu aşamaz.',true);const matchForScore=leagueMatches.find(m=>String(m.id)===String(id));if(matchForScore?.status!=='completed'&&(halfRed===null||!pen))return toast('İlk yarı skorunu ve penaltı bilgisini de gir. Bilinmiyorsa eski maçlar için boş bırakabilirsin.',true);const first=$('first-goal-'+id)?.value||null,last=$('last-goal-'+id)?.value||null,own=$('own-goal-'+id)?.value||'';if(matchForScore?.status!=='completed'&&((red+white>0&&(!first||!last))||!own))return toast('İlk ve son golü atan takımı ve kendi kalesine gol bilgisini de gir.',true);const {error}=await db.rpc('szf_save_match_score_v385',{p_match:id,p_red:red,p_white:white,p_half_red:halfRed,p_half_white:halfWhite,p_penalty:pen===''?null:pen==='yes',p_first:first,p_last:last,p_own:own===''?null:own==='yes'});if(error)return toast('Sonuç kaydedilemedi: '+formatError(error),true);
 const result=red>white?'red':red<white?'white':'draw';
 const existing=leagueMatches.find(m=>String(m.id)===String(id));
 if(existing?.status==='completed'){
  const changed=await db.from('szf_matches').update({result}).eq('id',id).select('id');
  if(changed.error||!changed.data?.length){await loadLeagueData();openMatchRosters.add(id);render();return toast('Skor kaydedildi, kazanan güncellenemedi: '+formatError(changed.error||{message:'Güncelleme yetkisini kontrol edin'}),true);}
 }else{
  const settled=await db.rpc('szf_settle_match',{p_match:id,p_result:result});
  if(settled.error){await loadLeagueData();openMatchRosters.add(id);render();return toast('Skor kaydedildi, ancak maç sonuçlandırılamadı: '+formatError(settled.error),true);}
 }
 await loadLeagueData();openMatchRosters.add(id);render();toast('Maç sonucu kaydedildi.');}));
 document.querySelectorAll('[data-add-event]').forEach(el=>el.addEventListener('click',()=>{if(!scoreEntryAllowed(el.dataset.addEvent))return toast('Gol ve asist girişi maç başladıktan 1 saat sonra açılır.',true);addEvent(el.dataset.addEvent)}));
 document.querySelectorAll('[data-mvp]').forEach(el=>el.addEventListener('click',()=>voteMvp(el.dataset.mvp)));
 document.querySelectorAll('[data-weekly-award]').forEach(el=>el.addEventListener('click',()=>szfVoteWeeklyAward(el)));
 document.querySelectorAll('[data-szf-newspaper]').forEach(el=>el.addEventListener('click',()=>szfOpenNewspaper(el.dataset.szfNewspaper,el.dataset.newsEdition||'post')));
 document.querySelectorAll('[data-share-match]').forEach(el=>el.addEventListener('click',()=>shareMatchCard(el.dataset.shareMatch)));
 document.querySelectorAll('[data-match-scoreboard]').forEach(el=>el.addEventListener('click',()=>shareMatchCard(el.dataset.matchScoreboard)));
 document.querySelectorAll('[data-delete-event]').forEach(el=>el.addEventListener('click',async()=>{if(!confirm('Gol/asist kaydını sil?'))return;const {error}=await db.rpc('szf_delete_event_v53',{p_event:el.dataset.deleteEvent});if(error)return toast(formatError(error),true);await loadLeagueData();render()}));
 document.querySelectorAll('[data-join]').forEach(el=>el.addEventListener('click',()=>toggleParticipant(el.dataset.join,user.id)));
 document.querySelectorAll('[data-decline]').forEach(el=>el.addEventListener('click',()=>toggleDecline(el.dataset.decline)));
 document.querySelectorAll('[data-participants]').forEach(el=>el.addEventListener('click',()=>manageParticipants(el.dataset.participants)));
 document.querySelectorAll('[data-edit-match]').forEach(el=>el.addEventListener('click',()=>openMatchEditor(el.dataset.editMatch)));
 document.querySelectorAll('[data-delete-match]').forEach(el=>el.addEventListener('click',()=>deleteMatch(el.dataset.deleteMatch)));
 document.querySelectorAll('[data-match-complete]').forEach(el=>el.addEventListener('click',()=>completeMatch(el.dataset.matchComplete)));
 $('newMatchForm')?.addEventListener('submit',createMatch);
 $('openMatchDialog')?.addEventListener('click',()=>{editingMatchId=null; $('newMatchForm')?.reset();$('matchTitle').value='Haftalık Maç';$('matchDialogHeading').textContent='Yeni maçı ayarla';$('matchSubmitButton').textContent='Maçı oluştur ↗';$('matchCreateDialog')?.showModal()});
 ['closeMatchDialog','cancelMatchDialog'].forEach(id=>$(id)?.addEventListener('click',()=>$('matchCreateDialog')?.close()));
 document.querySelectorAll('[data-roster]').forEach(el=>el.addEventListener('click',()=>{const id=el.dataset.roster;if(openMatchRosters.has(id))openMatchRosters.delete(id);else openMatchRosters.add(id);$('roster-'+id)?.classList.toggle('hidden');$('roster-'+id)?.closest('.szf-history-compact')?.classList.toggle('szf-history-open',openMatchRosters.has(id));if(openMatchRosters.has(id))fillInlineSharePreviews();}));
 document.querySelectorAll('[data-team-match]').forEach(el=>el.addEventListener('change',()=>assignMatchTeam(el.dataset.teamMatch,el.dataset.teamPlayer,el.value)));
 document.querySelectorAll('[data-vest-match]').forEach(el=>el.addEventListener('change',()=>saveVest(el.dataset.vestMatch,el.value)));
 
 $('buildTeams')?.addEventListener('click',buildTeams);
 $('saveTeamsToMatch')?.addEventListener('click',saveTeamsToNextMatch);
 $('profileForm')?.addEventListener('submit',saveProfile);
 $('editPhoto')?.addEventListener('change',e=>{const file=e.target.files?.[0];if(file)prepareCrop(file);else if(!editingCurrentPhoto)$('cropPreview')?.classList.add('hidden')});
 $('editCurrentPhoto')?.addEventListener('click',editSavedPhoto);
 $('removeCurrentPhoto')?.addEventListener('click',removeSavedPhoto);
 ['cropZoom','cropVertical','cropHorizontal'].forEach(id=>$(id)?.addEventListener('input',showCropPreview));
 $('signoutAccount')?.addEventListener('click',signOut);
 $('playerSearch')?.addEventListener('input', e=>{const pos=e.target.selectionStart;search=e.target.value;const active=document.activeElement;render();if(active?.id==='playerSearch'){$('playerSearch')?.focus();$('playerSearch')?.setSelectionRange(pos,pos)}});
 document.querySelectorAll('[data-sort-kind]').forEach(btn=>btn.addEventListener('click',()=>{
  if(btn.dataset.sortKind==='player')playerSort=btn.dataset.sortValue;
  else rankingSort=btn.dataset.sortValue;
  render();
 }));
 document.querySelectorAll('[data-open-roster-picker]').forEach(el=>el.addEventListener('click',()=>{rosterPickerMatch=el.dataset.openRosterPicker;rosterSearch='';render();$('rosterPickerDialog')?.showModal()}));
 $('closeRosterPicker')?.addEventListener('click',()=>{rosterPickerMatch=null;render()});
 $('toggleGuestPicker')?.addEventListener('click',()=>{const el=$('guestPickerFields');el?.classList.toggle('hidden');if(el&&!el.classList.contains('hidden'))$('pickerGuestName')?.focus();});
 $('submitPickerGuest')?.addEventListener('click',async()=>{await addGuest(rosterPickerMatch,true);});
 $('rosterSearch')?.addEventListener('input',e=>{rosterSearch=e.target.value;const d=$('rosterPickerDialog');d.querySelector('.roster-picker-list').innerHTML=rosterPickerItems();bindRosterPickerActions()});
 bindRosterPickerActions();
}
function balancedRoleTeams(picked,manualIds=null){
 const positions=['KL','DEF','ORT','FOR'];
 const eligible=(p,role)=>p.position===role || p.secondary_position===role;
 const slots=[0,1].flatMap(team=>positions.flatMap(role=>Array.from({length:roleQuota[role]},()=>({team,role}))));
 const used=new Set(),t=[[],[]],sum=[0,0];
 let best=null,bestDiff=Infinity,nodes=0;
 // Önce mevki seçenekleri en az olan slotu doldur.
 function solve(remaining){
  if(++nodes>160000)return;
  if(!remaining.length){
   const difference=Math.abs(sum[0]-sum[1]);
   if(difference<bestDiff || (difference===bestDiff && Math.random()<0.35)){bestDiff=difference;best=t.map(side=>side.map(p=>({...p})))}
   return;
  }
  let slotIndex=-1,choices=null;
  for(let i=0;i<remaining.length;i++){
   const slot=remaining[i];
   const pool=picked.filter(p=>!used.has(p.id)&&eligible(p,slot.role)&&(!manualIds || (slot.team===0)===manualIds.has(p.id)));
   if(!pool.length)return;
   if(!choices || pool.length<choices.length){choices=pool;slotIndex=i;if(pool.length===1)break;}
  }
  const slot=remaining[slotIndex],rest=remaining.filter((_,i)=>i!==slotIndex);
  const ordered=[...choices].sort((a,b)=>Math.abs(sum[slot.team]+Number(a.overall_rating||60)-sum[1-slot.team])-Math.abs(sum[slot.team]+Number(b.overall_rating||60)-sum[1-slot.team]));
  if(ordered.length>1 && Math.random()<0.5)ordered.reverse();
  for(const p of ordered){
   used.add(p.id);const entry={...p,assigned_role:slot.role};t[slot.team].push(entry);sum[slot.team]+=Number(p.overall_rating||60);
   solve(rest);
   sum[slot.team]-=Number(p.overall_rating||60);t[slot.team].pop();used.delete(p.id);
   if(nodes>160000)return;
  }
 }
 solve(slots);
 return best;
}
// v139: Mevki kontenjanları karşılanamasa da 14 kişiyi dengeli dağıt.
// Kalecileri ayır, defansı forvete yerleştirmemeye öncelik ver.
function flexibleBalancedTeams(players){
 if(players.length!==14)return null;
 const slots=['KL','DEF','DEF','DEF','ORT','ORT','FOR'];
 const primary=p=>String(p.position||'ORT').toUpperCase();
 const secondary=p=>String(p.secondary_position||'').toUpperCase();
 const rating=p=>Number(p.overall_rating)||70;
 const roleCost=(p,role)=>{
  const a=primary(p),b=secondary(p);
  if(a===role)return 0;
  if(b===role)return 2;
  if(role==='KL')return 1500;
  if(a==='KL')return 1500;
  if((a==='DEF'&&role==='FOR')||(a==='FOR'&&role==='DEF'))return 350;
  if(a==='ORT'&&(role==='DEF'||role==='FOR'))return 16;
  if((a==='DEF'||a==='FOR')&&role==='ORT')return 25;
  return 100;
 };
 // Tek takımda her oyuncu yalnızca bir mevkiye atanır (bitmask DP).
 function assign(team){
  let dp=new Map([[0,{cost:0,arr:[]}] ]);
  for(const slot of slots){
   const next=new Map();
   for(const [mask,entry] of dp)for(let i=0;i<7;i++){
    if(mask&(1<<i))continue;
    const key=mask|(1<<i),cost=entry.cost+roleCost(team[i],slot);
    if(!next.has(key)||next.get(key).cost>cost)next.set(key,{cost,arr:[...entry.arr,{...team[i],assigned_role:slot}]});
   }
   dp=next;
  }
  return dp.get(127);
 }
 // Seçili 14 kişiden 7'li kombinasyonları değerlendir.
 // İlk oyuncuyu kırmızıda tutarak simetrik tekrarları önle.
 let best=null,bestScore=Infinity;
 const choose=(selected,start)=>{
  if(selected.length===7){
   const chosen=new Set(selected),red=selected.map(i=>players[i]),white=players.filter((_,i)=>!chosen.has(i));
   const r=assign(red),w=assign(white);
   const diff=Math.abs(red.reduce((n,p)=>n+rating(p),0)-white.reduce((n,p)=>n+rating(p),0));
   // Mevki uyumu temel öncelik, puan dengesi ikincil öncelik.
   const score=r.cost+w.cost+diff*0.7+Math.random()*9;
   if(score<bestScore){bestScore=score;best=[r.arr,w.arr];}
   return;
  }
  for(let i=start;i<=14-(7-selected.length);i++)choose([...selected,i],i+1);
 };
 choose([0],1);
 return best;
}
async function saveTeamsToNextMatch({automatic=false}={}){
 if(!adminInfo||!db)return toast('Takımları yalnızca yönetici kaydedebilir.',true);
 const m=nextTeamMatch();
 if(!m||m.status==='completed'||!teamData||teamData.length!==2||teamData.some(t=>t.length!==7))return toast('Önce sıradaki maç için 7 kişilik iki takım oluştur.',true);
 const attendees=weeklyPlayers.filter(x=>String(x.match_id)===String(m.id));
 const guests=extras.guests.filter(x=>String(x.match_id)===String(m.id));
 const desired=teamData.flatMap((team,index)=>team.map(p=>({p,color:index===0?'red':'white'})));
 if(desired.length!==14)return toast('Kadroda tam 14 kişi olmalı.',true);
 const changes=[];
 for(const {p,color} of desired){
  if(p.is_guest||String(p.id).startsWith('guest:')){
   const gid=String(p.id).replace(/^guest:/,'');
   const item=guests.find(g=>String(g.id)===gid);
   if(!item)return toast('Misafir kadrodan çıkarılmış. Sayfayı yenile.',true);
   changes.push({type:'guest',id:gid,color});
  }else{
   const item=attendees.find(x=>String(x.player_id)===String(p.id));
   if(!item)return toast('Oyuncu artık bu maçta değil. Sayfayı yenile.',true);
   changes.push({type:'registered',id:p.id,color});
  }
 }
 if(!automatic&&!confirm('Kırmızı ve Beyaz takım kadroları sıradaki maça kaydedilsin mi?'))return;
 const button=$('saveTeamsToMatch');if(button)button.disabled=true;
 try{
  for(const x of changes){
   const result=x.type==='guest'
    ?await db.rpc('szf_guest_team_v53',{p_guest:x.id,p_team:x.color})
    :await db.rpc('szf_assign_match_team_v32',{p_match:m.id,p_player:x.id,p_team:x.color});
   if(result.error)throw result.error;
  }
  await loadLeagueData();
  const savedPeople=weeklyPlayers.filter(x=>String(x.match_id)===String(m.id));
  const savedGuests=extras.guests.filter(x=>String(x.match_id)===String(m.id));
  const counts={red:0,white:0};
  for(const item of [...savedPeople,...savedGuests])if(item.team_color==='red'||item.team_color==='white')counts[item.team_color]++;
  render();
  if(counts.red!==7||counts.white!==7)throw new Error(`Kayıt doğrulanamadı: Kırmızı ${counts.red}/7, Beyaz ${counts.white}/7. Supabase yetkilerini kontrol et.`);
  inlineTeamBuilderOpen=false;openMatchRosters.add(String(m.id));view='matches';selectedMatchTab='upcoming';render();toast('Kadrolar kaydedildi! Saha dizilişi maç kartında hazır.');
 }catch(err){await loadLeagueData();render();toast('Bazı takım kayıtları kaydedilemedi: '+formatError(err),true);}
}
async function buildTeams(){
 const picked=teamBuilderCandidates().filter(p=>teamSelections.has(p.id)).map(p=>({...p,overall_rating:teamRatingOverrides[String(p.id)]!=null?Number(teamRatingOverrides[String(p.id)]):szfTeamPlayerRating(p)}));
 if(picked.length!==14)return toast('Otomatik takım kurmak için gelecek maçta 14 katılımcı gerekli. Şu an '+picked.length+'/14 oyuncu var.',true);
 let manualIds=null;
 if(teamMode==='manual'){
  manualIds=new Set(picked.filter(p=>manualRed.has(p.id)).map(p=>p.id));
  if(manualIds.size!==7)return toast('Kırmızı takım için tam 7 oyuncu seç.',true);
 }
 let teams;
 if(teamMode==='manual'){
  // Elle dağıt: mevki kontrolü yok. 7 kırmızı, kalan 7 beyaz.
  teams=[picked.filter(p=>manualIds.has(p.id)),picked.filter(p=>!manualIds.has(p.id))];
 }else{
  // Mevki kontenjanları yalnızca Otomatik Dengeli modunda geçerli.
  teams=balancedRoleTeams(picked) || flexibleBalancedTeams(picked);
  if(!teams)return toast('14 oyuncu ile takım oluşturulamadı. Kadroyu yenileyip tekrar dene.',true);
 }
 // Aynı dağılım denk gelirse birkaç kez alternatif üret.
 const prevKey=teamData?.[0]?.map(p=>String(p.id)).sort().join('|');
 if(teamMode==='auto'&&prevKey){
  for(let attempt=0;attempt<12&&teams[0].map(p=>String(p.id)).sort().join('|')===prevKey;attempt++){
   const alternative=balancedRoleTeams([...picked].sort(()=>Math.random()-.5)) || flexibleBalancedTeams([...picked].sort(()=>Math.random()-.5));
   if(alternative)teams=alternative;
  }
 }
 teamData=teams;
 render();
 toast('Takımlar önizlendi. Beğenmezsen Yeniden Oluştur; beğenirsen Maça Kaydet.');
}
function openAuth(register=false){if(user)return toast('Zaten giriş yaptın.');if(!configured)return toast('Önce config.js dosyasına Supabase publishable anahtarını girmelisin.',true);signup=register;$('authDialog').showModal();drawAuth()}
function drawAuth(){ $('authTitle').textContent=signup?'Yeni oyuncu kaydı':'Oyuncu girişi';$('authDesc').textContent=signup?'Gerçek e-posta adresinle kayıt ol.':'E-posta adresin ve şifrenle giriş yap.';$('signupConfirm').classList.toggle('hidden',!signup);$('confirmPassword').required=signup;$('authSubmit').textContent=signup?'Hesap oluştur':'Giriş yap';$('switchAuth').textContent=signup?'Zaten hesabın var mı? Giriş yap':'Hesabın yok mu? Kayıt ol';$('password').autocomplete=signup?'new-password':'current-password';$('forgotPassword').classList.toggle('hidden',signup);$('authError').classList.add('hidden')}
function authError(message){$('authError').textContent=message;$('authError').classList.remove('hidden')}
async function submitAuth(event){
 event.preventDefault();if(loading)return;
 const email=$('username').value.trim().toLowerCase();const pwd=$('password').value;
 if(!db){authError('Supabase bağlantısı kurulamamış. Sayfayı yenile ve tekrar dene.');return}
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){authError('Geçerli bir e-posta adresi yaz.');return}
 if(pwd.length<8){authError('Şifre en az 8 karakter olmalı.');return}
 loading=true;$('authSubmit').disabled=true;$('authSubmit').textContent='İşleniyor…';$('authError').classList.add('hidden');
 try{
  let result;
  if(signup){if(pwd!==$('confirmPassword').value)throw new Error('Şifreler eşleşmiyor.');result=await db.auth.signUp({email,password:pwd,options:{data:{full_name:'Yeni Oyuncu'}}});}
  else result=await Promise.race([db.auth.signInWithPassword({email,password:pwd}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Giriş isteği 15 saniye içinde yanıt vermedi. İnternet bağlantını ve Supabase ayarlarını kontrol et.')),15000))]);
  if(result.error)throw result.error;
  if(signup && !result.data?.session)throw new Error('Hesap oluşturuldu ama oturum açılamadı. Supabase → Authentication → Sign In / Providers bölümünden Confirm email ayarını kapat.');
  user=result.data.user || result.data?.session?.user || null;
  try{await loadProfileAndCards()}catch(profileErr){console.warn('Profil verileri yüklenemedi:',profileErr)}
  $('authDialog').close();$('authForm').reset();selectedPlayer=null;view=signup?'account':'players';render();toast(signup?'Hesabın açıldı! Profilini tamamlayabilirsin.':'Giriş başarılı!');
 }catch(err){authError(formatError(err))}finally{loading=false;$('authSubmit').disabled=false;$('authSubmit').textContent=signup?'Hesap oluştur':'Giriş yap'}
}
function formatError(error){const x=String(error?.message||error||'İşlem başarısız.');if(/invalid login/i.test(x))return'E-posta adresi veya şifre yanlış.';if(/already registered|already been registered/i.test(x))return'Bu e-posta adresi zaten kayıtlı.';if(/invalid email/i.test(x))return'Geçerli bir e-posta adresi gir.';if(/email rate limit/i.test(x))return'Çok fazla kayıt denemesi yapıldı. Bir süre sonra tekrar dene.';return x}
async function loadProfileAndCards(){if(!db||!user)return;const [p,c,v,all]=await Promise.all([
 db.from('profiles').select('id,display_name,position,secondary_position,jersey_number,avatar_path,approved').eq('id',user.id).maybeSingle(),
 db.from('player_cards').select('*').order('overall_rating',{ascending:false}),
 db.from('szf_ratings_v70').select('target_id,scores,first_submitted_at').eq('voter_id',user.id),
 db.from('profiles').select('id,display_name,position,approved,jersey_number,avatar_path')
]);if(p.error)toast('Profil alınamadı: '+formatError(p.error),true);if(c.error)toast('Oyuncular alınamadı: '+formatError(c.error),true);ownVotesReadError=v.error?formatError(v.error):null;if(v.error)toast('Oylar alınamadı: '+formatError(v.error)+' — v165 SQL düzeltmesini çalıştır.',true);profile=p.data?{...p.data,display_name:formatPersonName(p.data.display_name)}:null;cards=(c.data||[]).map(c=>({...c,display_name:formatPersonName(c.display_name), overall_rating:Number(c.overall_rating)||60}));myVotes=v.data||[];
 szfHasanEmreRevisionAvailable233=false;
 if(String(user.id)===szfHasan233){const special=await db.rpc('szf_hasan_emre_revision_available_v233');if(!special.error)szfHasanEmreRevisionAvailable233=Boolean(special.data);}
 publicProfiles=(all.data||[]).map(p=>({...p,display_name:formatPersonName(p.display_name)}));
 // Start independent requests without serial waits; keep player card calculations below unchanged.
 const photoDataPromise=Promise.all([szfLoadGeneratedPhotos(),szfLoadCardPhotoSettings()]);
 const leagueDataPromise=loadLeagueData();
 const ratingsPromise=db.rpc('szf_rating_summary_v70');
 const teamRatingsPromise=db.rpc('szf_team_rating_averages_v262');
 // A new player may have no old vote-derived player_cards row yet.
 // Show a genuine baseline card from the saved profile, without altering previous scores.
 const existing=new Set(cards.map(x=>x.id));
 for(const person of publicProfiles){
  if(person.approved===true && person.display_name && person.position && !existing.has(person.id)){
   const baseline={id:person.id,display_name:person.display_name,position:person.position,overall_rating:60,
    hiz:60,sut:60,pas:60,dripling:60,defans:60,dayaniklilik:60,
    gk_diving:60,gk_handling:60,gk_kicking:60,gk_reflexes:60,gk_speed:60,gk_positioning:60,voter_count:0};
   cards.push(baseline);existing.add(person.id);
  }
 }
 cards.sort((a,b)=>Number(b.overall_rating||60)-Number(a.overall_rating||60));if(all.error)toast('Forma listesi yüklenemedi: '+formatError(all.error),true);
 const [ratings,teamRatings]=await Promise.all([ratingsPromise,teamRatingsPromise,leagueDataPromise,photoDataPromise]).then(results=>results.slice(0,2));
 v70Ready=!ratings.error;
 if(v70Ready){
  const summary=ratings.data||[];
  const byId=new Map(summary.map(r=>[String(r.target_id),r]));
  cards=cards.map(c=>{const r=byId.get(String(c.id));if(!r)return {...c,v70_count:0,overall_rating:70};const n=Number(r.voter_count)||0;const clone={...c,v70_count:n};const validScores=Array.isArray(r.scores)&&r.scores.length===6&&r.scores.every(v=>Number.isFinite(Number(v))&&Number(v)>=1&&Number(v)<=99);clone.team_builder_rating=n>0&&validScores?Math.round(r.scores.reduce((a,b)=>a+Number(b),0)/6):70;if(n>=10){getFeatures(c).forEach(([k],i)=>clone[k]=Number(r.scores[i]));clone.overall_rating=Math.round(r.scores.reduce((a,b)=>a+Number(b),0)/6)}else{clone.overall_rating=70}return clone;});
  const teamById=new Map((teamRatings.data||[]).map(r=>[String(r.target_id),r]));
  cards=cards.map(c=>{const tr=teamById.get(String(c.id));return tr?{...c,team_builder_rating:Number(tr.team_rating),v70_count:Number(tr.voter_count)}:c;});

 }
}
async function refresh(){if(!db){render();return}try{const{data:{user:u},error}=await db.auth.getUser();if(error&&!/session missing/i.test(error.message||''))throw error;user=u||null;if(user)await loadProfileAndCards();else{profile=null;cards=[];myVotes=[]}render();toast(user?'Güncel veriler yüklendi.':'Giriş yaparak başlayabilirsin.')}catch(err){toast(formatError(err),true)}}
async function castVote(target,category,delta){
 if(!db||!user||!profile?.approved)return toast('Değerlendirmek için onaylı bir hesap gerekli.',true);
 if(target===user.id)return toast('Kendine oy veremezsin.',true);
 if(!features.some(([f])=>f===category)||![-2,0,2].includes(delta))return;
 const existing=myVotes.find(v=>String(v.target_id)===String(target)&&v.category===category);
 if(existing?.delta===delta){
  return;
  return;
 }
 const snapshotVotes=myVotes.map(v=>({...v}));
 const snapshotCards=cards.map(c=>({...c}));
 optimisticVotePatch(target,category,delta);
 assessmentFlash={target:String(target),category,tone:delta>0?'pos':delta<0?'neg':'neu'};
 render();
 try{
  const result=existing?await db.from('player_votes').update({delta}).eq('id',existing.id).eq('voter_id',user.id):await db.from('player_votes').insert({voter_id:user.id,target_id:target,category,delta});
  if(result.error)throw result.error;
  await loadProfileAndCards();assessmentFlash=null;render();toast('Oyun kaydedildi. Kart puanı güncellendi.');
 }catch(err){assessmentFlash=null;myVotes=snapshotVotes;cards=snapshotCards;render();toast('Oy kaydedilemedi: '+formatError(err),true)}
}

// Hafif, çevrimdışı çalışan fotoğraf kadrajı: harici AI modeli yok.
let cropImage=null,cropBitmap=null,editingCurrentPhoto=false;
function showCropPreview(){
 const preview=$('cropPreview');if(!preview||!cropBitmap)return;
 const canvas=$('cropCanvas'),ctx=canvas.getContext('2d');
 const zoom=Number($('cropZoom').value)/100,offsetY=Number($('cropVertical').value)/100,offsetX=Number($('cropHorizontal').value)/100;
 const w=canvas.width,h=canvas.height,iw=cropBitmap.width,ih=cropBitmap.height;
 // Kart portresi için dikey 4:5 kırpma, kaydırma ve yakınlaştırma.
 let sw=Math.min(iw,ih*.8)/zoom,sh=sw*1.25;
 if(sh>ih){sh=ih/zoom;sw=sh*.8}
 const x=Math.max(0,Math.min(iw-sw,(iw-sw)*offsetX));
 const y=Math.max(0,Math.min(ih-sh,(ih-sh)*offsetY));
 ctx.clearRect(0,0,w,h);ctx.drawImage(cropBitmap,x,y,sw,sh,0,0,w,h);
}
async function removeSavedPhoto(){
 if(!db||!user||!profile?.avatar_path)return toast('Silinecek fotoğraf bulunamadı.',true);
 if(!confirm('Profil fotoğrafını kaldırmak istiyor musun? Oyuncu bilgilerin korunacak.'))return;
 const btn=$('removeCurrentPhoto');if(btn){btn.disabled=true;btn.textContent='Fotoğraf kaldırılıyor…'}
 const previous=profile.avatar_path;
 try{
  const {data,error}=await db.from('profiles').update({avatar_path:null}).eq('id',user.id).select('id,avatar_path').single();
  if(error)throw error;
  if(data.avatar_path!==null)throw new Error('Fotoğraf kaldırma işlemi doğrulanamadı.');
  // Storage silme başarısız olsa bile kimse profil fotoğrafını görmeyecek.
  const deletion=await db.storage.from('avatars').remove([previous]);
  if(deletion.error)console.warn('Eski dosya Storage üzerinden silinemedi:',deletion.error);
  editingCurrentPhoto=false;cropBitmap?.close?.();cropBitmap=null;
  await loadProfileAndCards();view='account';render();
  toast('Profil fotoğrafı kaldırıldı. Oyuncu bilgilerin korundu.');
 }catch(err){toast('Fotoğraf kaldırılamadı: '+formatError(err),true);if(btn){btn.disabled=false;btn.textContent='🗑 Fotoğrafı kaldır'}}
}
async function editSavedPhoto(){
 if(!profile?.avatar_path||!db)return toast('Kayıtlı fotoğraf bulunamadı.',true);
 const btn=$('editCurrentPhoto');if(btn){btn.disabled=true;btn.textContent='Fotoğraf açılıyor…'}
 try{
  const {data,error}=await db.storage.from('avatars').download(profile.avatar_path);
  if(error)throw error;
  editingCurrentPhoto=true;
  await prepareCrop(data,true);
  if(!cropBitmap)throw new Error('Fotoğraf okunamadı.');
  toast('Mevcut fotoğraf açıldı. Yakınlaştırıp kaydedebilirsin.');
 }catch(err){editingCurrentPhoto=false;toast('Fotoğraf açılamadı: '+formatError(err),true)}
 finally{if(btn){btn.disabled=false;btn.textContent='✎ Mevcut fotoğrafı düzenle'}}
}
async function prepareCrop(file,existing=false){
 const area=$('cropPreview');if(!area)return;
 area.classList.remove('hidden');
 if(!existing)editingCurrentPhoto=false;
 try{if(cropBitmap?.close)cropBitmap.close();cropBitmap=await createImageBitmap(file);showCropPreview()}
 catch(err){cropBitmap=null;area.classList.add('hidden');toast('Fotoğraf önizlemesi açılamadı: '+formatError(err),true)}
}
async function makeCardPhoto(){
 if(!cropBitmap)throw Error('Önce fotoğraf seçmelisin.');
 showCropPreview();const canvas=$('cropCanvas');
 let quality=.86,blob;
 do{blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));quality-=.1}
 while(blob&&blob.size>2*1024*1024&&quality>.4);
 if(!blob)throw Error('Fotoğraf hazırlanamadı.');
 return new File([blob],'oyuncu-portresi.jpg',{type:'image/jpeg'});
}

async function saveProfile(event){
 event.preventDefault();if(!db||!user)return;
 const display_name=formatPersonName($('editName').value), position=$('editPos').value, secondary_position=$('editPos2').value||null, jersey_number=Number($('editJersey').value);
 if(display_name.length<2)return toast('Ad soyad en az 2 karakter olmalı.',true);
 if(!Number.isInteger(jersey_number)||jersey_number<1||jersey_number>99)return toast('1–99 arasında forma numarası seç.',true);
 if(position===secondary_position)return toast('İki mevki birbirinden farklı olmalı.',true);
 const photo=$('editPhoto')?.files?.[0];
 if(photo&&(!['image/jpeg','image/png','image/webp'].includes(photo.type)||photo.size>5*1024*1024))return toast('JPG, PNG veya WebP ve en fazla 5 MB olmalı.',true);
 $('saveProfileBtn').disabled=true;
 try{
  let avatar_path=profile?.avatar_path||null;
  if(photo||editingCurrentPhoto){
   $('saveProfileBtn').textContent='Fotoğrafın kadrajı hazırlanıyor…';
   const portrait=await makeCardPhoto();
   $('saveProfileBtn').textContent='Profil kaydediliyor…';
   const path=`${user.id}/avatar-${Date.now()}.jpg`;
   const uploaded=await db.storage.from('avatars').upload(path,portrait,{contentType:'image/jpeg',upsert:false});
   if(uploaded.error)throw uploaded.error;
   avatar_path=path;
  }
  const patch={display_name,position,secondary_position,jersey_number,avatar_path};
  const {error}=await db.from('profiles').update(patch).eq('id',user.id);
  if(error){if(error.code==='23505')throw new Error('Bu forma numarasını başka oyuncu aldı. Başka numara seç.');throw error;}
  if((photo||editingCurrentPhoto)&&profile?.avatar_path&&profile.avatar_path!==avatar_path)await db.storage.from('avatars').remove([profile.avatar_path]);
  editingCurrentPhoto=false;await loadProfileAndCards();view='home';selectedPlayer=null;render();window.scrollTo({top:0,behavior:'smooth'});toast('Profilin kaydedildi. Ana sayfaya yönlendirildin.');
 }catch(err){toast('Kaydedilemedi: '+formatError(err),true);$('saveProfileBtn').disabled=false;$('saveProfileBtn').textContent='Profili kaydet';}
}


function applyWeeklyScores(){
 const grouped={};for(const a of assessments){const id=a.player_id;grouped[id]??={};grouped[id][a.category]=(grouped[id][a.category]||0)+Number(a.delta)};
 cards=cards.map(c=>{const adjust=grouped[c.id]||{},clone={...c};for(const[k,d]of Object.entries(adjust)){if(k.startsWith('gk_'))clone[k]=Math.max(1,Math.min(99,ability(c,k)+d));else clone[k]=Math.max(1,Math.min(99,ability(c,k)+d))}clone.overall_rating=score(clone);return clone});
}
async function saveVest(match,team){
 if(!adminInfo)return toast('Yelek bilgisini sadece yönetici kaydedebilir.',true);
 const result=await db.rpc('szf_set_vest_team_v33',{p_match:match,p_team:team||null});
 if(result.error){render();return toast('Yelek kaydı başarısız: '+formatError(result.error),true)}
 await loadLeagueData();render();toast('Yelek kaydı güncellendi.');
}
async function loadLeagueData(){
 if(!db||!user)return;
 await Promise.all([szfLoadSavedNews(),szfLoadWriterRotation()]);
 const calls=await Promise.all([db.from('szf_admins').select('user_id').eq('user_id',user.id).maybeSingle(),db.from('szf_matches').select('*').order('match_date',{ascending:false}),db.from('szf_participants').select('*'),db.from('szf_match_declines').select('*'),db.from('szf_assessments').select('*'),db.rpc('szf_claim_weekly_credits'),db.from('szf_wallets').select('balance').eq('user_id',user.id).maybeSingle(),db.from('szf_leaderboard').select('*').order('balance',{ascending:false}),db.from('szf_match_deleters').select('user_id').eq('user_id',user.id).maybeSingle()]);
 adminInfo=!!calls[0].data;canDeleteMatch=!!calls[8]?.data;leagueMatches=calls[1].data||[];weeklyPlayers=calls[2].data||[];matchDeclines=calls[3].data||[];assessments=calls[4].data||[];leagueWallet=calls[6].data||null;leagueStandings=calls[7].data||[];
 // Start market pricing while the remaining league data is loading.
 prefetchOpenCouponMarkets();
 const goalkeeperRequest=db.from('szf_match_goalkeepers').select('match_id,team_color,player_id');
 const betRequest=db.from('szf_bets').select('match_id,pick,stake,odds,paid_out,placed_at').eq('user_id',user.id);
 const winnersRequest=db.from('szf_recent_winning_coupons_v417').select('display_name,match_date,expires_at,labels,stake,odds,payout').order('payout',{ascending:false});
 const couponRequest=db.from('szf_coupons_v359').select('id,match_id,selections,labels,stake,odds,subset_odds,payout,status,placed_at,roster_revision').order('placed_at',{ascending:false});
 // Fetch each appearance together with its own saved rating.
 // This prevents a later name-based default from overriding an earlier game's score.
 const extrasRequest=Promise.all([
  db.from('szf_guest_players_v53').select('*,szf_guest_match_ratings(overall)'),
  ...['szf_waitlist_v53','szf_match_events_v53','szf_guest_match_ratings'].map(t=>db.from(t).select('*'))
 ]);
 const guestScoresRequest=db.from('szf_guest_overall_v125').select('guest_key,overall');
 const ratingChangesRequest=db.rpc('szf_my_match_rating_changes_v177');
 const [betLoad,extraCalls,guestScoresResult,ratingChanges,keeperLoad,couponLoad,winnersLoad]=await Promise.all([betRequest,extrasRequest,guestScoresRequest,ratingChangesRequest,goalkeeperRequest,couponRequest,winnersRequest]);
 recentWinningCoupons=winnersLoad.error?[]:(winnersLoad.data||[]);
 if(winnersLoad.error)console.warn('Kazanan kuponlar yüklenemedi:',winnersLoad.error.message);
 couponHistory=couponLoad.data||[];
 await refreshCouponCancellationRights();
 // A changed roster invalidates old results and restarts the authoritative request.
 prefetchOpenCouponMarkets();
 szfGoalkeepers=keeperLoad.data||[];
 if(keeperLoad.error)console.warn('Kaleci kayıtları yüklenemedi:',keeperLoad.error.message);
 leagueBets=betLoad.data||[];if(betLoad.error)console.warn('Tahminler yüklenemedi:',betLoad.error.message);
 extraReady=extraCalls.every(r=>!r.error);
 extras={guests:extraCalls[0].data||[],waitlist:extraCalls[1].data||[],events:extraCalls[2].data||[],mvp:[]};
 guestMatchRatings={};for(const row of extraCalls[3].data||[])guestMatchRatings[String(row.guest_id)]=Number(row.overall);

 guestOverallRatings={};if(!guestScoresResult.error)for(const item of guestScoresResult.data||[])guestOverallRatings[item.guest_key]=Number(item.overall);
 else console.warn('Misafir puan tablosu henüz kurulmamış:',guestScoresResult.error.message);
 const completedMatches=leagueMatches.filter(m=>m.status==='completed');
 // v130: only secure aggregate states, never SELECT raw individual ballots.
 mvpEnabled=true;mvpStates={};
 const matchesForVoting=leagueMatches.filter(m=>new Date(m.match_date).getTime()<=Date.now());
 const states=await Promise.all(matchesForVoting.map(m=>db.rpc('szf_mvp_state_v130',{p_match:m.id})));
 szfWeeklyAwardStates={};await szfLoadWeeklyAwardStates(matchesForVoting);
 for(let i=0;i<matchesForVoting.length;i++){
   if(states[i].error){mvpEnabled=false;console.warn('Maçın Adamı v130 SQL kurulumu gerekli:',states[i].error);continue;}
   const v=states[i].data||{};
   mvpStates[String(matchesForVoting[i].id)]={...v,winners:v.winners||[],totals:v.totals||[]};
 }
 szfRebuildMvpBonuses();

 if(!extraReady)console.warn('Bazı v53 ek özellikleri okunamadı (katılım yine denenebilir):',extraCalls.filter(r=>r.error).map(r=>r.error));

 myMatchRatingChanges=ratingChanges.error?[]:(ratingChanges.data||[]);
 if(ratingChanges.error)console.warn('v177 oy geçmişi sorgusu kurulmalı:',ratingChanges.error.message);
 if(calls[5].error)console.warn('Kredi tanımlama:',calls[4].error.message);
}
async function submitAssessment(match,player,category,delta){
 if(!adminInfo)return toast('Bu işlem sadece yöneticiye açık.',true);
 const {error}=await db.rpc('szf_rate_player',{p_match:match,p_player:player,p_category:category,p_delta:delta});
 if(error)return toast('Değerlendirme kaydedilemedi: '+formatError(error),true);
 await loadProfileAndCards();render();toast('Değerlendirme kaydedildi.');
}
let editingMatchId=null;
function openMatchEditor(id){
 const m=leagueMatches.find(x=>String(x.id)===String(id));
 if(!m||!(adminInfo||canDeleteMatch||String(m.created_by)===String(user?.id)))return toast('Bu maçı düzenleme yetkin yok.',true);
 editingMatchId=m.id;
 const info=matchTitleInfo(m.title);
 $('matchTitle').value=info.title||'';
 $('matchVenue').value=info.venue||'';
 // datetime-local girdisine kullanıcının yerel saatini taşı.
 const date=new Date(m.match_date);
 const local=new Date(date.getTime()-date.getTimezoneOffset()*60000);
 $('matchDate').value=local.toISOString().slice(0,16);
 $('matchDialogHeading').textContent='Maç bilgilerini düzenle';
 $('matchSubmitButton').textContent='Değişiklikleri kaydet';
 $('matchCreateDialog')?.showModal();
}
async function createMatch(e){
 e.preventDefault();if(!user)return toast('Giriş yapmalısın.',true);
 const venue=$('matchVenue')?.value.trim()||'';
 const label=$('matchTitle').value.trim();
 if(!label||!$('matchDate').value)return toast('Maç adı ve tarih zorunlu.',true);
 const title=venue?(label.slice(0,Math.max(2,61-venue.length))+' [Saha: '+venue+']'):label;
 const payload={title,match_date:new Date($('matchDate').value).toISOString()};
 let result;
 if(editingMatchId){
  const m=leagueMatches.find(x=>String(x.id)===String(editingMatchId));
  if(!m||!(adminInfo||canDeleteMatch||String(m.created_by)===String(user.id)))return toast('Düzenleme yetkin yok.',true);
  result=await db.from('szf_matches').update(payload).eq('id',editingMatchId).select('id');
  if(!result.error&&!result.data?.length)return toast('Değişiklik kaydedilemedi. Supabase güncelleme yetkisi (RLS) gerekiyor.',true);
 }else result=await db.from('szf_matches').insert({...payload,created_by:user.id});
 if(result.error)return toast('Maç kaydedilemedi: '+formatError(result.error),true);
 editingMatchId=null;$('matchCreateDialog')?.close();
 await loadLeagueData();render();toast('Maç bilgileri kaydedildi.');
}
async function deleteMatch(match){
 if(!user||!adminInfo)return toast('Maç silme yetkisi yalnızca yöneticilere ait.',true);
 const m=leagueMatches.find(x=>String(x.id)===String(match));
 if(!m)return toast('Maç bulunamadı.',true);
 if(!confirm(`“${m.title}” maçını silmek istiyor musun? Bu işlem geri alınamaz.`))return;
 if(!confirm('SON ONAY: Maç, gol ve asist kayıtları silinecek. Devam edilsin mi?'))return;
 const {error}=await db.from('szf_matches').delete().eq('id',match);
 if(error)return toast('Maç silinemedi: '+formatError(error),true);
 await loadLeagueData();render();toast('Maç silindi.');
}
// Katılım tercihi tek seçeneklidir: iki düğme aynı anda seçili olamaz.
let matchPreferenceBusy=false;
async function toggleParticipant(match,player){
 if(!user||matchPreferenceBusy)return;
 if(String(player)!==String(user.id))return toast('Yalnızca kendin için katılabilirsin.',true);
 matchPreferenceBusy=true;
 try{
  // Katılım, gol/asist ve MVP tablolarının okunmasına bağlı değildir.
  let {data,error}=await db.rpc('szf_join_or_queue_v53',{p_match:match});
  if(error && (error.code==='PGRST202'||error.code==='42883')){
   // Eski kurulumlarda mevcut, doğrulanmış v23 fonksiyonuna dön.
   const fallback=await db.rpc('szf_confirm_match_player_v23',{p_match:match});
   error=fallback.error;
   data='joined';
  }
  if(error)throw error;
  await loadLeagueData();render();
  toast(data==='queued'?'Kadro dolu. Yedek listesine alındın.':'Katılımın onaylandı.');
 }catch(e){
  console.error('SZF katılım hatası:',e);
  toast('Katılım kaydedilemedi: '+formatError(e)+(e?.code?' (Kod: '+e.code+')':''),true);
 }finally{matchPreferenceBusy=false}
}
async function toggleDecline(match){
 if(!user||matchPreferenceBusy)return;
 const attending=weeklyPlayers.some(x=>String(x.match_id)===String(match)&&String(x.player_id)===String(user.id));
 const queued=extras.waitlist.some(x=>String(x.match_id)===String(match)&&String(x.player_id)===String(user.id));
 const declined=matchDeclines.some(x=>String(x.match_id)===String(match)&&String(x.player_id)===String(user.id));
 if(declined&&!attending&&!queued)return;
 if(attending&&!confirm('Katılımını iptal etmek istediğine emin misin? Onaylarsan ilk yedek otomatik olarak senin yerine geçecek.'))return;
 matchPreferenceBusy=true;
 try{const {error}=await db.rpc('szf_decline_and_promote_v53',{p_match:match});if(error)throw error;
 if(attending){teamData=null;manualRed.clear();teamMode='auto';inlineTeamBuilderOpen=false;openMatchRosters.add(String(match));}
 await loadLeagueData();render();toast('Katılamıyorum tercihin kaydedildi.');
 }catch(e){console.error('SZF katılamıyorum hatası:',e);toast(e?.code==='PGRST202'||e?.code==='42883'?'Supabase katılım fonksiyonu eksik. Yönetici, ZIP içindeki SUPABASE_YENI_OZELLIKLER_v53.sql dosyasını SQL Editor üzerinden kurmalı.':'Tercih kaydedilemedi: '+formatError(e)+(e?.code?' (Kod: '+e.code+')':''),true)}finally{matchPreferenceBusy=false}
}
async function leaveQueue(match){if(!user)return;const {error}=await db.rpc('szf_leave_queue_v53',{p_match:match});if(error)return toast(formatError(error),true);await loadLeagueData();render();toast('Yedek listesinden çıktın.');}
async function addGuest(match,fromPicker=false){
 const name=formatPersonName((fromPicker?$('pickerGuestName'):$('guest-name-'+match))?.value);
 const position=(fromPicker?$('pickerGuestPosition'):$('guest-position-'+match))?.value;
 const input=fromPicker?$('pickerGuestOverall'):$('guest-overall-'+match);
 const overall=Number(input?.value);
 const jerseyRaw=(fromPicker?$('pickerGuestJersey'):$('guest-jersey-'+match))?.value||'';
 const jersey=jerseyRaw===''?null:Number(jerseyRaw);
 if(jersey!==null&&(!Number.isInteger(jersey)||jersey<1||jersey>99))return toast('Forma numarası 1–99 arasında olmalı.',true);
 if(!name)return toast('Misafir adı gerekli.',true);
 if(!Number.isInteger(overall)||overall<1||overall>99)return toast('Genel Puan 1 ile 99 arasında tam sayı olmalı.',true);
 const oldGuests=extras.guests.filter(g=>!linkedPlayerId(g)&&guestKey(g.display_name)===guestKey(name));
 if(oldGuests.some(g=>String(g.match_id)===String(match)))return toast('Bu maçta aynı isimli misafir zaten mevcut.',true);
 const prior=guestOverallRatings[guestKey(name)];
 if(oldGuests.length&&!confirm(`${name} daha önce ${new Set(oldGuests.map(g=>String(g.match_id))).size} maçta misafir olarak kayıtlı. Bu aynı kişi mi?\n\nAynı kişiyse TAMAM, farklı kişiyse İPTAL seç ve ayırt edici tam isim kullan.${prior?'\nÖnceki geçici puanı: '+prior:''}`))return;
 // SQL kurulumu yoksa misafiri sessizce 70 puanla kadroya almamak için önce doğrula.
 const check=await db.from('szf_guest_overall_v125').select('guest_key').limit(1);
 if(check.error)return toast('Misafir genel puanı için önce ZIP dışındaki v125 SQL dosyasını Supabase SQL Editor üzerinde çalıştır.',true);
 const {error}=await db.from('szf_guest_overall_v125').upsert({guest_key:guestKey(name),overall},{onConflict:'guest_key'});
 if(error)return toast('Geçici genel puan kaydedilemedi: '+formatError(error),true);
 const added=await db.rpc('szf_add_guest_v53',{p_match:match,p_name:name,p_position:position});
 if(added.error)return toast('Puan kaydedildi fakat misafir eklenemedi: '+formatError(added.error),true);
 if(jersey!==null){const lookup=await db.from('szf_guest_players_v53').select('id').eq('match_id',match).eq('display_name',name).limit(1);if(!lookup.error&&lookup.data?.[0]){const saved=await db.from('szf_guest_players_v53').update({jersey_number:jersey}).eq('id',lookup.data[0].id);if(saved.error)toast('Misafir eklendi fakat forma numarası kaydedilemedi: v130 SQL kurulumunu kontrol et.',true);} }
 if(fromPicker)rosterPickerMatch=null;
 await loadLeagueData();render();$('roster-'+match)?.classList.remove('hidden');toast('Misafir '+overall+' genel puanla kadroya eklendi.');
}
async function guestAction(id,action,value){const removedMatch=action==='remove'?extras.guests.find(g=>String(g.id)===String(id))?.match_id:null;let call=action==='remove'?db.rpc('szf_remove_guest_v53',{p_guest:id}):action==='team'?db.rpc('szf_guest_team_v53',{p_guest:id,p_team:value||null}):db.rpc('szf_link_guest_v53',{p_guest:id,p_player:value});const {error}=await call;if(error)return toast(formatError(error),true);if(removedMatch){teamData=null;manualRed.clear();teamMode='auto';inlineTeamBuilderOpen=false;openMatchRosters.add(String(removedMatch));}await loadLeagueData();render();toast(action==='remove'?'Misafir çıkarıldı. Takımlar sıfırlandı; varsa ilk yedek kadroya alındı.':'Misafir kaydı güncellendi.');}
async function addEvent(match){const val=$('event-person-'+match)?.value,kind=$('event-kind-'+match)?.value;if(!val)return toast('Gol atan oyuncuyu seç.',true);const [type,id]=val.split(':');const aid=kind==='goal'?($('event-assist-'+match)?.value||''):'';if(aid&&aid===val)return toast('Oyuncu kendi golüne asist yapamaz.',true);const [at,ap]=aid?aid.split(':'):[null,null];const {error}=kind==='own_goal'?await db.rpc('szf_add_own_goal_v109',{p_match:match,p_person:id,p_is_guest:type==='g'}):await db.rpc('szf_add_goal_assist_v115',{p_match:match,p_person:id,p_is_guest:type==='g',p_assist:ap||null,p_assist_is_guest:at==='g'});if(error)return toast(formatError(error),true);const assistSelect=$('event-assist-'+match);if(assistSelect)assistSelect.value='';await loadLeagueData();render();const freshAssist=$('event-assist-'+match);if(freshAssist)freshAssist.value='';toast('Gol ve varsa asisti birlikte kaydedildi.');}
async function voteMvp(match){
 const target=document.querySelector(`input[name="mvp-${CSS.escape(match)}"]:checked`)?.value;
 if(!target)return toast('Bir oyuncu seç.',true);
 // Sunucudaki canlı durum esas alınır; önceki render sırasında alınan eligible bilgisi eski olabilir.
 const state=await db.rpc('szf_mvp_state_v130',{p_match:match});
 if(state.error)return toast('Oylama durumu alınamadı: '+formatError(state.error),true);
 const fresh=state.data||{};
 mvpStates[String(match)]={...fresh,winners:fresh.winners||[],totals:fresh.totals||[]};
 if(!fresh.open)return toast('Oylama henüz açılmamış veya 24 saatlik süre sona ermiş.',true);
 if(!fresh.eligible)return toast('Bu hesap, maçın katılımcı hesabıyla eşleşmiyor. Siteden çıkış yapıp eşleştirilen hesapla giriş yapmalısın.',true);
 if(fresh.voted)return toast('Bu maçta zaten oy kullandın.',true);
 if(!confirm('Oyun kaydedilsin mi?'))return;
 const {error}=await db.rpc('szf_mvp_cast_v130',{p_match:match,p_target:target});
 if(error)return toast('Oy kaydedilemedi: '+formatError(error),true);
 await loadLeagueData();render();toast('Oyun güvenle kaydedildi.');
}
function manageParticipants(match){
 const ids=cards.map(p=>`${p.display_name} ${weeklyPlayers.some(w=>w.player_id===p.id&&w.match_id===match)?'✓':''}`).join('\n');
 const name=prompt('Oynayan oyuncunun tam adını yaz (tekrar seçilirse katılımı kaldırır):\n'+ids);
 if(!name)return;const card=cards.find(c=>c.display_name.toLocaleLowerCase('tr')===name.trim().toLocaleLowerCase('tr'));
 if(!card)return toast('Oyuncu bulunamadı.',true);toggleParticipant(match,card.id);
}
async function assignMatchTeam(match,player,color){
 if(!adminInfo)return toast('Yalnızca yönetici takım belirleyebilir.',true);
 const {error}=await db.rpc('szf_assign_match_team_v32',{p_match:match,p_player:player,p_team:color||null});
 if(error)return toast('Takım kaydedilemedi: '+formatError(error),true);
 await loadLeagueData();render();$('roster-'+match)?.classList.remove('hidden');toast('Takım bilgisi kaydedildi.');
}
async function completeMatch(match){
 if(!adminInfo)return;
 const m=leagueMatches.find(x=>String(x.id)===String(match));if(!m)return toast('Maç bulunamadı.',true);
 const people=weeklyPlayers.filter(p=>String(p.match_id)===String(match));
 const guests=extras.guests.filter(g=>String(g.match_id)===String(match));
 const all=[...people,...guests];
 if(all.length!==14||all.filter(x=>x.team_color==='red').length!==7||all.filter(x=>x.team_color==='white').length!==7)return toast('Önce takımları 7 kırmızı ve 7 beyaz olarak kaydet.',true);
 if(!Number.isInteger(m.red_score)||!Number.isInteger(m.white_score))return toast('Önce kırmızı ve beyaz takım skorlarını kaydet.',true);
 const val=m.red_score>m.white_score?'red':m.red_score<m.white_score?'white':'draw';
 if(!confirm(`Maç ${m.red_score}-${m.white_score} olarak sonuçlandırılsın mı? Sanal kredi ödülleri dağıtılabilir.`))return;
 const {error}=await db.rpc('szf_settle_match',{p_match:match,p_result:val});if(error)return toast('Maç sonuçlandırılamadı: '+formatError(error),true);
 openMatchRosters.add(match);await loadLeagueData();render();toast('Maç sonuçlandırıldı.');
}

async function signOut(){if(!db)return;const{error}=await db.auth.signOut();if(error){toast(formatError(error),true);return}user=null;profile=null;cards=[];myVotes=[];couponBoard.clear();couponHistory=[];recentWinningCoupons=[];clearTimeout(recentWinningTimer);cancelableCoupons.clear();couponRosterVersions.clear();view='home';selectedPlayer=null;teamData=null;teamSelections.clear();leagueMatches=[];leagueWallet=null;render();toast('Çıkış yapıldı.')}
// v182: Persistent event delegation avoids losing handlers when content is rerendered.
// This listener is independent of bindContent(), so transient errors in other sections
// cannot disable the rating controls.
function onRatingDeltaClick(event){
 const button=event.target.closest?.('[data-v181-delta]');
 if(!button)return;
 const form=button.closest('form#v70VoteForm');
 if(!form||form.dataset.mode!=='match')return;
 event.preventDefault();
 const key=button.dataset.v181Delta;
 for(const peer of form.querySelectorAll('[data-v181-delta]')){
  if(peer.dataset.v181Delta!==key)continue;
  const selected=peer===button;
  peer.classList.toggle('selected',selected);
  peer.setAttribute('aria-pressed',String(selected));
 }
 updateMatchDeltaUI(form);
}
async function initialize(){
 setInterval(updateCouponCancelCountdowns,1000);
 // v184: native radio selections update through the change event in bindContent().
 setInterval(async()=>{if(user&&view==='league'&&!couponBusy&&!couponCancelBusy){try{const changed=await refreshCouponCancellationRights();if(changed&&view==='league'){prefetchOpenCouponMarkets();render();}}catch(e){console.warn(e);}}},30000);
setInterval(async()=>{if(user&&view==='home'&&!document.querySelector('.szf-home-mvp input:checked')){try{await loadLeagueData();render()}catch(e){console.warn(e)}}},60000);
// Refresh turnout without replacing the voting form or clearing a selected candidate.
let szfMvpTurnoutBusy=false;
setInterval(async()=>{if(!db||!user||(view!=='home'&&view!=='matches')||document.hidden||szfMvpTurnoutBusy)return;const nodes=[...document.querySelectorAll('[data-mvp-live-count]')];if(!nodes.length)return;szfMvpTurnoutBusy=true;try{await Promise.all(nodes.map(async el=>{const id=el.dataset.mvpLiveCount;const {data,error}=await db.rpc('szf_mvp_state_v130',{p_match:id});if(error||!data||!el.isConnected)return;if(data.open){el.textContent=Number(data.vote_count||0)+'/'+(data.eligible_count??14);if(mvpStates[id]?.open)Object.assign(mvpStates[id],data);document.querySelectorAll('[data-mvp-pending-names]').forEach(node=>{if(node.dataset.mvpPendingNames===id)node.textContent=szfMvpPendingText(data);});}else if(data.finished){el.textContent='Oylama sona erdi';}}));}catch(e){console.warn('MVP katılım sayısı',e)}finally{szfMvpTurnoutBusy=false;}},15000);
 setInterval(()=>{if(!user||view!=='matches')return;const el=document.activeElement;if(el&&el.closest?.('.szf-inline-forms, #rosterPickerDialog, .match-create-dialog'))return;if([...document.querySelectorAll('input[id^="guest-name-"]')].some(x=>x.value.trim()))return;if(document.getElementById('rosterPickerDialog')?.open)return;render();},15000);

 // Render public shell before any external authentication/network requests.
 try{render()}catch(e){console.error('Initial render failed',e)}
 $('nav').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(!b)return;szfProfileDuel=false;view=b.dataset.view==='teams'?'matches':b.dataset.view;if(view==='assessment'){focusAssessmentFirst();}selectedMatchTab='upcoming';selectedPlayer=null;render()});
 $('refreshBtn').addEventListener('click',refresh);
  $('topProfileBtn').addEventListener('click',()=>{if(!user)return;view='account';selectedPlayer=null;render();window.scrollTo({top:0,behavior:'smooth'})});
 $('topAuthBtn').addEventListener('click',()=>user?signOut():openAuth());
 $('closeAuth').addEventListener('click',()=>$('authDialog').close());
 $('switchAuth').addEventListener('click',()=>{signup=!signup;drawAuth()});
 $('forgotPassword').addEventListener('click',async()=>{
  if(!db)return authError('Supabase bağlantısı kurulamadı.');
  const email=$('username').value.trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return authError('Önce e-posta adresini yaz.');
  $('forgotPassword').disabled=true;
  try{
   const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
   if(error)throw error;
   authError('E-posta kayıtlıysa şifre sıfırlama bağlantısı gönderildi. Spam klasörüne de bak.');
  }catch(err){authError(formatError(err))}finally{$('forgotPassword').disabled=false}
 });
 $('closeReset').addEventListener('click',()=>$('resetDialog').close());
 $('resetForm').addEventListener('submit',async(e)=>{
  e.preventDefault();const pwd=$('newPassword').value;
  if(pwd.length<8)return;
  $('resetSubmit').disabled=true;$('resetError').classList.add('hidden');
  try{const {data:sessionData}=await db.auth.getSession();if(!sessionData?.session)throw new Error('Şifre sıfırlama oturumu bulunamadı. Yeni bir sıfırlama e-postası iste ve e-postadaki en son bağlantıyı aynı tarayıcıda aç.');const {error}=await db.auth.updateUser({password:pwd});if(error)throw error;
   $('resetDialog').close();$('resetForm').reset();toast('Şifren değiştirildi.');
   history.replaceState({},'',location.pathname);
  }catch(err){$('resetError').textContent=formatError(err);$('resetError').classList.remove('hidden')}
  finally{$('resetSubmit').disabled=false}
 });
 $('authForm').addEventListener('submit',submitAuth);
 $('authDialog').addEventListener('click',e=>{if(e.target===$('authDialog'))$('authDialog').close()});
 if(!configured){authBooting=false;render();return}
 if(!window.supabase?.createClient){
  // External CDN is asynchronous: never block the site's first paint.
  await Promise.race([new Promise(resolve=>{
   const script=$('supabaseLibrary');
   if(!script)return resolve();
   script.addEventListener('load',resolve,{once:true});
   script.addEventListener('error',resolve,{once:true});
  }),new Promise(resolve=>setTimeout(resolve,5000))]);
 }
 if(!window.supabase?.createClient){authBooting=false;$('configAlert').classList.remove('hidden');$('configAlert').textContent='Veri servisi yüklenemedi. Ana sayfa açıldı; giriş için Yenile düğmesini kullanabilirsin.';render();return} 
 try{
  db=window.supabase.createClient(C.supabaseUrl,C.supabasePublishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  const url=new URL(location.href);
  const hashParams=new URLSearchParams(url.hash.replace(/^#/,''));
  const isRecovery=hashParams.get('type')==='recovery'||url.searchParams.get('type')==='recovery';
  let callbackError=null;
  // Recover the actual Supabase session before displaying the new-password form.
  // Supabase supports implicit hash tokens, PKCE code URLs and token_hash links.
  if(isRecovery){
   const access=hashParams.get('access_token'),refresh=hashParams.get('refresh_token');
   const code=url.searchParams.get('code'),tokenHash=url.searchParams.get('token_hash');
   let exchange;
   if(access&&refresh)exchange=await db.auth.setSession({access_token:access,refresh_token:refresh});
   else if(code)exchange=await db.auth.exchangeCodeForSession(code);
   else if(tokenHash)exchange=await db.auth.verifyOtp({token_hash:tokenHash,type:'recovery'});
   if(exchange?.error)callbackError=exchange.error.message;
  }
  // Recover the locally persisted session first, without waiting for a network getUser request.
  // Protected data is still authorized by Supabase on every database request.
  const authResult=await Promise.race([
   db.auth.getSession().then(value=>({value})).catch(error=>({error})),
   new Promise(resolve=>setTimeout(()=>resolve({timedOut:true}),8000))
  ]);
  if(authResult.timedOut){
   user=null;
   $('configAlert').classList.remove('hidden');
   $('configAlert').textContent='Oturum bağlantısı uzun sürdü. Yenile ile tekrar deneyebilirsin.';
  }else if(authResult.error||authResult.value?.error){
   console.warn('Oturum kontrolü başarısız:',authResult.error||authResult.value?.error);
   user=null;
  }else{user=authResult.value?.data?.session?.user||null;}

  if(isRecovery){
   const {data:active}=await db.auth.getSession();
   if(active?.session){$('resetDialog').showModal();history.replaceState({},'',location.pathname);}
   else{toast('Şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş. Giriş ekranındaki Şifremi unuttum ile yeni bağlantı iste.'+(callbackError?' ('+callbackError+')':''),true);}
  }
  if(user){
   try{
    await Promise.race([
     loadProfileAndCards(),
     new Promise((_,reject)=>setTimeout(()=>reject(new Error('Profil yükleme zaman aşımı')),12000))
    ]);
   }catch(err){console.warn('Profil yüklenemedi:',err);toast('Bağlantı yavaş. Profil verileri yüklenemedi, Yenile ile tekrar deneyebilirsin.',true)}
  }
  authBooting=false;
  db.auth.onAuthStateChange((_event,session)=>{
   if(_event==='PASSWORD_RECOVERY'&&session&&!$('resetDialog').open)$('resetDialog').showModal();
   if(session?.user?.id!==user?.id){user=session?.user||null;if(user){setTimeout(async()=>{try{await loadProfileAndCards()}catch(err){console.warn(err)}render()},0)}else{profile=null;cards=[];myVotes=[];selectedPlayer=null;render()}}
  });
 }catch(err){toast('Supabase bağlantı hatası: '+formatError(err),true)}
 authBooting=false;
 render();
}
window.addEventListener('DOMContentLoaded',initialize);
})();
