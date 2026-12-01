'use strict';
const stage = document.querySelector('#stage');
const shell = document.querySelector('.shell');
const panel = document.querySelector('#panel');
const chapter = document.querySelector('#chapter');
const navigation = document.querySelector('#chapter-navigation');
const fullscreenToggle = document.querySelector('#fullscreen-toggle');
const media = name => 'media/' + name;
const key = 'grotto-journey-v1';
const languageKey = 'grotto-journey-language';
const languageButtons = document.querySelectorAll('[data-game-lang]');
let language = 'zh-Hans';
try { if (localStorage.getItem(languageKey) === 'en') language = 'en'; } catch {}
const launchLanguage = new URLSearchParams(window.location.search).get('lang');
if (launchLanguage === 'en' || launchLanguage === 'zh-Hans') language = launchLanguage;
let refreshDialogue = null;
function setFullscreen(active) {
  document.body.classList.toggle('game-fullscreen',active);
  fullscreenToggle.setAttribute('aria-pressed',String(active));
  copy(fullscreenToggle,active ? '退出全屏' : '进入全屏');
}
async function toggleFullscreen() {
  if (document.body.classList.contains('game-fullscreen')) {
    setFullscreen(false);
    window.screen.orientation?.unlock?.();
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    return;
  }
  setFullscreen(true);
  try {
    await document.documentElement.requestFullscreen?.();
    if (document.fullscreenElement && matchMedia('(pointer: coarse)').matches) {
      await window.screen.orientation?.lock?.('landscape');
    }
  } catch {
    // The viewport-sized layout also works when the browser denies fullscreen or orientation lock.
  }
}
function translate(value) {
  if (language !== 'en') return value;
  if (Object.hasOwn(english,value)) return english[value];
  if (value.startsWith('已获得 ')) return value.replace('已获得 ','Unlocked ');
  if (value.startsWith('第三幕 · ')) return 'Act III · '+translate(value.slice(6));
  const progress = value.match(/^第 (\d+) \/ 3 轮/);
  if (progress) return 'Round '+progress[1]+' of 3 · Listen to the demo, then play along with the highlighted beats.';
  const hits = value.match(/^(通过 · )?命中 (\d+) \/ (\d+)(?:，额外敲击 (\d+) 次。)?$/);
  if (hits) return (hits[1] ? 'Passed · ' : '')+hits[2]+' / '+hits[3]+' hits'+(hits[4] ? ' · '+hits[4]+' extra taps' : '');
  const status = value.match(/^(.*)，(已获得|未获得|已找到|待寻找)$/);
  if (status) return translate(status[1])+', '+({'已获得':'unlocked','未获得':'locked','已找到':'found','待寻找':'still hidden'})[status[2]];
  if (value.includes(' · ')) return value.split(' · ').map(translate).join(' · ');
  return value;
}
function copy(node,value,kind='text') {
  node.setAttribute('data-copy-'+kind,value);
  if (kind === 'text') node.textContent = translate(value);
  else node.setAttribute(kind,translate(value));
}
function updateLanguage() {
  document.documentElement.lang = language;
  document.title = translate('石窟寻像');
  for (const button of languageButtons) button.setAttribute('aria-pressed',String(button.dataset.gameLang === language));
  for (const kind of ['text','aria-label','alt','title']) {
    document.querySelectorAll('[data-copy-'+kind+']').forEach(node => copy(node,node.getAttribute('data-copy-'+kind),kind));
  }
  refreshDialogue?.();
}
const fresh = () => ({scene:'intro', room:[], roomOpened:[], items:[], bag:[], round:0, awards:[]});
let save = fresh();
try { save = {...save, ...JSON.parse(localStorage.getItem(key))}; } catch {}
let version = 0;
let audio = null;
let ensemble = null;
const muralTitle = '第二幕 · 敦煌';
let muralAudio = null;
let onBeat = null;
let failure = 0;
let screen = 'menu';
let sceneEntry = null;
const sceneHistory = [];
const chapters = [
  ['intro','museumChoice','early'],
  ['wake','trust','museumEnding','room'],
  ['storm','stormChoice','treeEnding','outside','caveApproach','dunhuang','muralChoices','muralLeft','muralRight','muralDrummer','rhythm','dance'],
  ['market','search','marketDone'],
  ['reveal','watch','watchSeated','watchDeparture','ending']
];
const predecessors = {
  museumChoice:'intro',early:'museumChoice',wake:'museumChoice',trust:'wake',museumEnding:'trust',room:'trust',
  storm:'room',stormChoice:'storm',treeEnding:'stormChoice',outside:'stormChoice',caveApproach:'outside',dunhuang:'caveApproach',
  muralChoices:'dunhuang',muralLeft:'muralChoices',muralRight:'muralChoices',muralDrummer:'muralRight',rhythm:'muralDrummer',
  dance:'rhythm',market:'dance',search:'market',marketDone:'search',reveal:'marketDone',watch:'reveal',watchSeated:'watch',
  watchDeparture:'watchSeated',ending:'watchDeparture'
};
const persist = () => { try { localStorage.setItem(key,JSON.stringify(save)); } catch {} };
function el(tag, cls, parent, content) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (content) copy(node,content);
  parent.append(node);
  return node;
}
function button(parent, label, fn, cls) {
  const node = el('button',cls,parent,label);
  node.type = 'button';
  node.onclick = fn;
  return node;
}
function img(name, cls='layer', parent=stage, extension='webp') {
  const art = el('img',cls,parent);
  art.src = media(name + '.' + extension);
  art.alt = '';
  art.draggable = false;
  return art;
}
function reset(label, bg) {
  ++version;
  audio?.pause();
  if (label !== muralTitle && muralAudio) stopMuralDrums();
  stage.querySelector('video')?.pause();
  audio = null;
  onBeat = null;
  refreshDialogue = null;
  stage.replaceChildren();
  stage.onclick = null;
  shell.classList.remove('opening-view','story-view','ending-view','awards-view','rhythm-view');
  stage.classList.remove('speaker-left','blackout');
  stage.classList.toggle('white',label === '终幕 · 白光');
  panel.replaceChildren();
  copy(chapter,label);
  if (bg === 'room') drawRoom();
  else if (typeof bg === 'function') bg();
  else if (bg) img(bg);
  updateNavigation();
  return version;
}
function later(ms, fn, token=version) {
  setTimeout(() => { if (version === token) fn(); },ms);
}
function actions() { return el('div','actions',panel); }
const endingChoices = {early:'museumChoice',museumEnding:'trust',treeEnding:'stormChoice'};
function updateNavigation() {
  const index = chapters.findIndex(group => group.includes(screen));
  navigation.hidden = index < 0;
  navigation.querySelector('#previous-chapter').disabled = index <= 0;
  navigation.querySelector('#next-chapter').disabled = index < 0 || index === chapters.length-1;
  navigation.querySelector('#previous-step').disabled = index < 0 || !predecessors[screen];
}
function previousStep() {
  const prior = predecessors[screen];
  if (!prior) return;
  stopEnsemble();
  const index = sceneHistory.findLastIndex(entry => entry.screen === prior);
  if (index >= 0) {
    const {awards,museumEndingSeen} = save;
    const previous = sceneHistory[index];
    sceneHistory.length = index;
    save = {...JSON.parse(previous.snapshot),awards,museumEndingSeen};
    panoramaX = previous.panoramaX;
    failure = previous.failure;
  } else {
    sceneHistory.length = 0;
    prepareChapter(chapters.findIndex(group => group.includes(prior)));
  }
  go(prior,false);
}
function prepareChapter(target) {
  save.room = target >= 2 ? roomObjects.map(([id]) => id) : [];
  save.roomOpened = [];
  save.round = target >= 3 ? beatmap.rounds.length : 0;
  save.items = target >= 4 ? names.map((_,i) => i) : [];
  save.bag = target >= 2 ? ['琉璃珠','灯芯'] : [];
  if (target >= 4) save.bag.push('灯油');
  panoramaX = failure = 0;
}
function jumpChapter(offset) {
  const index = chapters.findIndex(group => group.includes(screen));
  const target = index+offset;
  if (index < 0 || !chapters[target]) return;
  stopEnsemble();
  sceneHistory.length = 0;
  prepareChapter(target);
  go(chapters[target][0],false);
}
function go(scene,record=true) {
  if (record && sceneEntry?.screen === screen && scene !== screen) {
    sceneHistory.push(sceneEntry);
    if (sceneHistory.length > 100) sceneHistory.shift();
  }
  save.scene = endingChoices[scene] ?? scene;
  persist();
  screen = scene;
  sceneEntry = {screen,snapshot:JSON.stringify(save),panoramaX,failure};
  scenes[scene]();
}
function stopEnsemble() {
  ensemble?.pause();
  ensemble = null;
}
function award(id) {
  if (save.awards.includes(id)) return false;
  save.awards.push(id);
  persist();
  return true;
}
function menu(ignite=false) {
  stopEnsemble();
  screen = 'menu';
  const first = save.scene === 'intro' && !save.started && !save.awards.length;
  const act = save.awards.includes(2) ? 3 : save.round >= 3 ? 2 : save.room.length === 6 ? 1 : 0;
  reset('',first ? 'opening' : 'menu-revised'+(act+1));
  shell.classList.add('opening-view');
  img(first ? 'menu' : 'menu-background'+(act+1),'layer english-menu');
  if (ignite === true) img('lamp-off','layer lamp-off');
  button(stage,'清除存档',() => {
    if (!confirm(translate('清除本游戏的所有进度和成就，从头开始？'))) return;
    try { localStorage.removeItem(key); } catch {}
    save = fresh();
    sceneHistory.length = 0;
    failure = 0;
    panoramaX = 0;
    menu(true);
  },'clear-save');
  function start() {
    if (!first && !confirm(translate('重新开始这次寻像？已获得的成就会保留。'))) return;
    save = {...fresh(),awards:save.awards};
    sceneHistory.length = 0;
    save.started = true;
    failure = 0;
    panoramaX = 0;
    go('intro');
  }
  function entry(label,y,asset,fn,w=24,offset=0,extension='webp') {
    const hit = button(stage,'',fn,'menu-hit');
    el('span','menu-lettering',hit,label);
    position(hit,49,y,w,10);
    const glow = img(asset,'layer menu-glow',stage,extension);
    if (offset) glow.style.translate = '-0.55% '+offset+'%';
  }
  if (first) {
    entry('开始',51,'start-lit',start,17);
    return;
  }
  entry('继续寻像',34,'continue-lit',() => go(endingChoices[save.scene] ?? save.scene),24,6.7);
  entry('重新开始',46,'restart-lit',start,24,6.7);
  entry('成就',58,'awards-highlight',achievements,14,0,'png');
}
const awards = ['未选择的路','博物馆不妙夜','第一次出门远行','种下一棵树最好的时间'];
function achievements() {
  reset('成就','menu');
  shell.classList.add('awards-view');
  const grid = el('div','achievements',stage);
  awards.forEach((name,i) => {
    const unlocked = save.awards.includes(i);
    const figure = el('figure','',grid);
    copy(figure,name + (unlocked ? '，已获得' : '，未获得'),'aria-label');
    img('achievement'+i+(unlocked ? '' : '-locked'),'achievement-icon',figure);
    el('figcaption','',figure,name);
  });
  const footer = el('div','awards-footer',stage);
  el('p','',footer,'已获得 '+awards.filter((_,id) => save.awards.includes(id)).length+' / '+awards.length);
  button(footer,'返回主菜单',menu);
}
function ending(label,background,id,asset,lines) {
  const token = reset(label,background);
  const returnTo = endingChoices[screen];
  shell.classList.add('ending-view');
  const first = award(id) || (id === 1 && !save.museumEndingSeen);
  if (id === 1) { save.museumEndingSeen = true; persist(); }
  const credits = el('div','ending-lines',stage);
  credits.setAttribute('aria-live','polite');
  const lineInterval = 660;
  lines.forEach((line,i) => {
    later(i*lineInterval,() => {
      const text = img(asset+'-line'+i,'ending-line chinese-ending-line',credits);
      copy(text,line,'alt');
      text.style.width = (line.length*2.6)+'cqw';
      el('p','english-ending-line',credits,line);
    },token);
  });
  if (first) {
    later(1000,() => {
      const notice = el('div','achievement-toast',stage);
      notice.setAttribute('role','status');
      img('achievement'+id,'achievement-icon',notice);
      el('span','',notice,awards[id]);
      later(3700,() => notice.remove(),token);
    },token);
  }
  if (!returnTo) {
    const back = button(stage,'',menu,'scene-entry');
    copy(back,'回到主菜单','aria-label');
    return;
  }
  later(Math.max(4800,(lines.length-1)*lineInterval+3000),() => {
    const row = el('div','ending-actions',stage);
    button(row,'回到上一个选项',() => go(returnTo));
    button(row,'回到主菜单',menu);
  },token);
}
function rightPortrait(portrait,bg) {
  const chapterIndex = chapters.findIndex(group => group.includes(screen));
  const translucent = (chapterIndex >= 1 && chapterIndex <= 3
    && (screen !== 'wake' || bg === 'room'))
    || (screen === 'reveal' && bg === null);
  return portrait === 'hero' && translucent ? 'hero-translucent' : portrait;
}
function dialogue(label,bg,lines,done,keepPortrait=false) {
  let index = 0;
  let box, portraitNode, detailNode;
  function next() {
    if (index === lines.length) { done(); return; }
    const [speaker,words,portrait,other,detail,effect] = lines[index++];
    const token = keepPortrait && box ? ++version : reset(label,bg);
    const whiteScene = label === '终幕 · 白光';
    const left = portrait === 'ruyuan' || effect === 'item' || (whiteScene && portrait === 'hero');
    shell.classList.add('story-view');
    stage.classList.toggle('speaker-left',left);
    detailNode?.remove();
    detailNode = detail ? img(detail,effect === 'item' ? 'market-reveal' : 'room-detail') : null;
    if (other) img(other,'portrait left');
    if (!keepPortrait || !box) box = el('div','dialogue-box',stage);
    else box.replaceChildren();
    box.setAttribute('role','group');
    copy(box,speaker,'aria-label');
    const message = el('p',effect === 'shock' ? 'shocked-line' : '',box);
    message.setAttribute('aria-live','polite');
    if (portrait && (!keepPortrait || !portraitNode)) {
      portraitNode = img(left ? portrait : rightPortrait(portrait,bg),'portrait '+(left ? 'left' : 'right'));
      if (effect === 'shake') portraitNode.classList.add('portrait-shake');
    }
    if (effect === 'shadow') img('shadow','approaching-shadow');
    if (whiteScene) img('final-halo','layer final-halo');
    let chars = Array.from(translate(words));
    let count = 0;
    refreshDialogue = () => {
      const complete = count >= chars.length;
      const fraction = count/chars.length;
      chars = Array.from(translate(words));
      count = complete ? chars.length : Math.floor(chars.length*fraction);
      message.textContent = chars.slice(0,count).join('');
    };
    const advance = button(box,'点击继续',() => {
      if (count < chars.length) { reveal(); return; }
      next();
    },'story-next');
    advance.classList.add('typing');
    stage.onclick = event => {
      if (event.target !== advance && stage.contains(event.target) && token === version) advance.click();
    };
    function reveal() {
      count = chars.length;
      message.textContent = chars.join('');
      advance.classList.remove('typing');
      if (effect === 'mural-question') done();
    }
    function type() {
      if (count >= chars.length) { reveal(); return; }
      message.textContent += chars[count++];
      later(Math.min(36,1000/chars.length),type,token);
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) reveal();
    else type();
  }
  next();
}
function choice(label,bg,prompt,options,portrait) {
  reset(label,bg);
  if (portrait) {
    shell.classList.add('story-view');
    const box = el('div','dialogue-box',stage);
    el('p','',box,prompt);
    img(rightPortrait(portrait,bg),'portrait right');
    const row = el('div','story-options',stage);
    options.forEach(([label,fn]) => button(row,label,fn));
    return;
  }
  el('p','',panel,prompt);
  const row = actions();
  options.forEach(([label,fn]) => button(row,label,fn));
}
const roomObjects = [
  ['gap1','佛像肩部的缺口',52.1,40.5,5.5,10],
  ['gap2','佛像膝部的缺口',70.8,65.9,8,12],
  ['gap3','佛像脸部的缺口',58.5,22.4,9,12],
  ['wall','左侧壁画机关',21.8,55,12,22],
  ['base','佛像台座机关',54.2,86.2,17,13],
  ['rubble','右下柱脚的碎块',86.5,96,8,12]
];
const roomRepairs = {wall:'gap1',rubble:'gap2',base:'gap3'};
if (save.scene === 'room') {
  // Old saves could mark a mechanism and its matching gap independently.
  for (const [source,gap] of Object.entries(roomRepairs)) {
    if (save.room.includes(source) !== save.room.includes(gap)) {
      save.room = save.room.filter(id => id !== source && id !== gap);
    }
  }
}
function drawRoom() {
  img('fixed');
  for (const [id] of roomObjects) {
    if (!save.room.includes(id)) img(save.roomOpened.includes(id) ? id+'-open' : id);
  }
}
function position(node,x,y,w,h) {
  Object.assign(node.style,{left:x+'%',top:y+'%',width:w+'%',height:h+'%'});
  return node;
}
function hotspot(parent,name,fn,x,y,w,h,cls='',showTitle=cls !== 'secret') {
  const spot = button(parent,'',fn,'hotspot '+cls);
  copy(spot,name,'aria-label');
  if (showTitle) copy(spot,name,'title');
  return position(spot,x,y,w,h);
}
function explore() {
  if (save.room.length === roomObjects.length) {
    go('storm');
    return;
  }
  reset('第一幕 · 石窟密室','room');
  const row = actions();
  button(row,'跳过修复',() => {
    save.room = roomObjects.map(([id]) => id);
    save.roomOpened = [];
    save.bag = [...new Set([...save.bag,'琉璃珠','灯芯'])];
    persist();
    explore();
  });
  roomObjects.forEach(([id,name,x,y,w,h]) => {
    if (save.room.includes(id)) return;
    const opened = save.roomOpened.includes(id);
    hotspot(stage,name,() => inspectRoomObject(id),x,y,w,h,'room-hit',!opened);
    if (!opened) img(id+'-outline','layer room-outline');
  });
}
function inspectRoomObject(id) {
  const title = '第一幕 · 石窟密室';
  const gap = roomRepairs[id];
  if (!gap) {
    dialogue(title,'room',[['主角','（这里需要修复……）','hero']],explore);
    return;
  }
  if (id !== 'rubble' && !save.roomOpened.includes(id)) {
    save.roomOpened.push(id);
    persist();
    explore();
    return;
  }
  const complete = () => {
    save.room = [...new Set([...save.room,id,gap])];
    save.roomOpened = save.roomOpened.filter(open => open !== id);
    if (id === 'base') save.bag = [...new Set([...save.bag,'琉璃珠','灯芯'])];
    persist();
    explore();
  };
  const asset = id === 'base' ? 'bead' : id === 'wall' ? 'fragment1' : 'fragment2';
  const lines = id === 'base' ? [
    ['主角','（据说古人就用这个做眼珠。）','hero',null,asset],
    ['主角','（这是……灯芯？）','hero',null,'wick']
  ] : [['主角','（这好像是佛像上的……）','hero',null,asset]];
  reset(title,'room');
  img(asset,'room-detail');
  const advance = () => dialogue(title,'room',lines,complete,id === 'base');
  stage.onclick = advance;
  button(actions(),'点击继续',advance,'story-advance');
}
const names = ['联珠纹丝织卷','蓝色琉璃珠串','银币盒','滚筒印章','锦囊'];
const lore = [
  '这是联珠纹的丝绸布料，最近这种花样卖得很好。',
  '品相这么好的蓝色琉璃珠可不好找，愿意出高价的人多得是！',
  '这种花瓣形银盒很受女士们欢迎，她们用它来放化妆品。',
  '这是我的滚轮印章！我还得用它做防伪标记呢。',
  '这个香料袋是长安的朋友送我的，那里流行这种宝相花纹。'
];
const goods = [[242,184,383,335],[949,20,1112,120],[1531,575,1676,705],[412,694,561,827],[1388,351,1509,507]];
let panoramaX = 0;
function drawGoods(interactive=false) {
  const pan = el('div',interactive ? 'pan' : 'pan pan-still',stage);
  const roll = el('div','roll',pan);
  img('goods','layer',roll);
  goods.forEach(([x,y,right,bottom],i) => {
    if (save.items.includes(i)) return;
    const left = x/21.06, top = y/9.41, width = (right-x)/21.06, height = (bottom-y)/9.41;
    position(img('hidden'+(i+1),'prop',roll),left,top,width,height);
    if (interactive) hotspot(roll,names[i],() => {
      panoramaX = pan.scrollLeft;
      found(i);
    },left+width/2,top+height/2,width,height,'secret');
  });
  pan.scrollLeft = panoramaX;
  return pan;
}
function search() {
  if (save.items.length === 5) { go('marketDone'); return; }
  reset('第三幕 · 集市寻物');
  const pan = drawGoods(true);
  pan.onscroll = () => { panoramaX = pan.scrollLeft; };
  let speed = 0;
  let frame = 0;
  function slide() {
    if (!pan.isConnected || !speed) { frame = 0; return; }
    pan.scrollLeft += speed;
    frame = requestAnimationFrame(slide);
  }
  pan.onpointermove = event => {
    if (event.pointerType !== 'mouse') return;
    const bounds = pan.getBoundingClientRect();
    const ratio = (event.clientX-bounds.left)/bounds.width;
    speed = ratio < .09 ? -4 : ratio > .91 ? 4 : 0;
    if (speed && !frame) frame = requestAnimationFrame(slide);
  };
  pan.onpointerleave = () => { speed = 0; };
  const tray = el('div','market-tray',stage);
  el('p','market-request',tray,'帮我找找这些东西');
  button(tray,'跳过寻物',() => {
    save.items = names.map((_,i) => i);
    go('marketDone');
  },'skip-search');
  const tokens = el('ul','market-items',tray);
  names.forEach((name,i) => {
    const collected = save.items.includes(i);
    const token = el('li',collected ? 'found' : '',tokens);
    copy(img('item'+(i+1),'',token),name+(collected ? '，已找到' : '，待寻找'),'alt');
  });
  img('merchant','market-guide');
}
function found(i) {
  save.items.push(i);
  persist();
  dialogue('第三幕 · '+names[i],drawGoods,[
    ['粟特商人',lore[i],'merchant',null,'item'+(i+1),'item']
  ],search);
}
function clip(label,video,bg,done,{playbackRate=1}={}) {
  const token = reset(label,bg);
  const movie = el('video','',stage);
  movie.src = media(video+'.mp4');
  movie.playsInline = true;
  movie.muted = true;
  movie.playbackRate = playbackRate;
  movie.onended = () => { if (version === token) done(); };
  movie.onerror = () => { if (version === token) done(); };
  movie.play().catch(() => { if (version === token && !movie.error) done(); });
}
function fadeEnsemble() {
  const track = ensemble;
  if (!track) return;
  track.loop = false;
  const duration = 1500;
  const start = performance.now();
  const volume = track.volume;
  const fade = setInterval(() => {
    if (ensemble !== track) { clearInterval(fade); return; }
    const remaining = Math.max(0,Math.min(1,1-(performance.now()-start)/duration));
    track.volume = volume*remaining;
  },25);
  setTimeout(() => {
    clearInterval(fade);
    track.pause();
    if (ensemble === track) ensemble = null;
  },duration);
}
const drumVoices = Array.from({length:5},() => new Audio(media('hit.wav')));
let drumVoice = 0;
function drumSound() {
  const sound = drumVoices[drumVoice++ % drumVoices.length];
  sound.currentTime = 0;
  sound.play().catch(() => {});
}
function rhythm() {
  const round = beatmap.rounds[save.round];
  if (!round) { go('dance'); return; }
  const label = '第二幕 · 敦煌鼓乐';
  const token = reset(label,'rhythm-background');
  shell.classList.add('rhythm-view');
  const drumArt = img('drum'+save.round,'layer rhythm-drum');
  const demoMallet = img('mallet-left','rhythm-mallet mallet-left');
  const playerMallet = img('mallet-right','rhythm-mallet mallet-right');
  const drumSurface = button(stage,'',() => onBeat?.(),'rhythm-surface');
  copy(drumSurface,'敲鼓（空格）','aria-label');
  drumSurface.disabled = true;
  const status = el('p','',panel,'第 '+round.round+' / 3 轮 · 先听示范，再跟着亮起的节拍敲鼓。');
  const track = el('div','beats',panel);
  const slots = Array.from({length:16},(_,i) => el('i',round.slots.includes(i) ? 'target' : '',track));
  track.setAttribute('aria-hidden','true');
  const row = actions();
  const start = button(row,'播放示范',begin);
  const drum = button(row,'敲鼓（空格）',() => onBeat?.(),'drum-input');
  button(row,'跳过敲鼓',() => {
    save.round = beatmap.rounds.length;
    failure = 0;
    go('dance');
  },'skip-rhythm');
  drum.disabled = true;
  function cursor(i) { slots.forEach((slot,j) => slot.classList.toggle('current',i===j)); }
  function strike(mallet) {
    mallet.classList.remove('striking');
    void mallet.offsetWidth;
    mallet.classList.add('striking');
  }
  function begin() {
    start.disabled = true;
    copy(status,'听乐师示范……');
    audio = new Audio(media(round.filename));
    audio.play().then(() => demo(true)).catch(() => demo(false));
  }
  function demo(playing) {
    if (version !== token) return;
    const epoch = performance.now();
    let nextHit = 0;
    function sweep(now) {
      if (version !== token) return;
      const t = playing ? audio.currentTime*1000 : now-epoch;
      while (nextHit < round.target_offsets_seconds.length && t >= round.target_offsets_seconds[nextHit]*1000) {
        strike(demoMallet);
        nextHit++;
      }
      if (t >= 5000) { cursor(-1); ready(); return; }
      cursor(Math.floor(t/312.5));
      requestAnimationFrame(sweep);
    }
    requestAnimationFrame(sweep);
  }
  function ready() {
    copy(status,'轮到你 · 从第一个亮格开始。');
    drum.disabled = false;
    drumSurface.disabled = false;
    const epoch = performance.now()+850;
    const hits = new Set();
    let extras = 0;
    const tolerance = failure >= 2 ? 350 : 250;
    onBeat = () => {
      drumSound();
      strike(playerMallet);
      const t = performance.now()-epoch;
      if (t < -tolerance) return;
      let nearest = -1, distance = Infinity;
      round.target_offsets_seconds.forEach((offset,i) => {
        const difference = Math.abs(t-offset*1000);
        if (!hits.has(i) && difference < distance) { nearest = i; distance = difference; }
      });
      if (distance <= tolerance) {
        hits.add(nearest);
        slots[round.slots[nearest]].classList.add('hit');
      } else extras++;
    };
    function sweep(now) {
      if (version !== token) return;
      const t = now-epoch;
      if (t >= 5000) {
        cursor(-1);
        drum.disabled = true;
        drumSurface.disabled = true;
        onBeat = null;
        if (hits.size >= round.success_required && extras <= 1) {
          save.round++;
          persist();
          failure = 0;
          drumArt.src = media('drum'+save.round+'.webp');
          if (save.round === 3) {
            ensemble = new Audio(media('ensemble.wav'));
            ensemble.loop = true;
            ensemble.play().catch(() => {});
            later(1200,() => go('dance'),token);
          }
          else {
            copy(status,'通过 · 命中 '+hits.size+' / '+round.hit_count);
            button(row,'下一轮',rhythm);
          }
        } else {
          failure++;
          copy(status,'命中 '+hits.size+' / '+round.hit_count+'，额外敲击 '+extras+' 次。');
          button(row,'重试本轮',rhythm);
          if (failure >= 2) button(row,'交给乐师',() => { save.round++; persist(); failure=0; rhythm(); });
        }
        return;
      }
      cursor(Math.floor(t/312.5));
      requestAnimationFrame(sweep);
    }
    requestAnimationFrame(sweep);
  }
}
function watch() {
  reset('终幕 · 带如愿离开','broken');
  img('watch','layer watch-appear');
  let selected = false;
  let drag = null;
  let suppressClick = false;
  const spirit = button(stage,'',() => {
    if (suppressClick) return;
    selected = true;
    spirit.setAttribute('aria-pressed','true');
  },'watch-spirit');
  copy(spirit,'选中如愿','aria-label');
  spirit.setAttribute('aria-pressed','false');
  const idle = img('watch-idle','',spirit);
  const flying = img('watch-flying','',spirit);
  flying.hidden = true;
  const target = hotspot(stage,'表盘',() => { if (selected) go('watchSeated'); },64.6,62,10,16,'watch-target');
  spirit.onpointerdown = event => {
    if (event.button !== 0 || drag) return;
    drag = {id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};
    spirit.setPointerCapture(event.pointerId);
  };
  spirit.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX-drag.x, dy = event.clientY-drag.y;
    const rotated = document.body.classList.contains('game-fullscreen') &&
      matchMedia('(pointer: coarse) and (orientation: portrait)').matches;
    const x = rotated ? dy : dx, y = rotated ? -dx : dy;
    if (!drag.moved && Math.hypot(x,y) <= 8) return;
    drag.moved = true;
    idle.hidden = true;
    flying.hidden = false;
    spirit.style.translate = x+'px '+y+'px';
    spirit.style.zIndex = '2';
  };
  spirit.onlostpointercapture = () => {
    drag = null;
    idle.hidden = false;
    flying.hidden = true;
    spirit.style.translate = '';
    spirit.style.zIndex = '';
  };
  spirit.onpointerup = event => {
    if (drag?.id !== event.pointerId || !drag.moved) return;
    suppressClick = true;
    later(0,() => { suppressClick = false; });
    const bounds = target.getBoundingClientRect();
    if (event.clientX >= bounds.left && event.clientX <= bounds.right &&
        event.clientY >= bounds.top && event.clientY <= bounds.bottom) go('watchSeated');
  };
}
function seatSpirit() {
  reset('终幕 · 带如愿离开','broken');
  img('watch');
  img('watch-seated','watch-small');
  const advance = button(stage,'',() => go('watchDeparture'),'scene-entry');
  copy(advance,'点击继续','aria-label');
}
function watchDeparture() {
  const label = '终幕 · 带如愿离开';
  const token = reset(label,'broken');
  img('watch','layer watch-disappear');
  img('watch-seated','watch-small watch-disappear');
  later(460,() => {
    let leaving = false;
    const finish = () => {
      if (leaving) return;
      leaving = true;
      const fadeToken = ++version;
      stage.onclick = null;
      el('div','departure-fade',stage);
      later(460,() => go('ending'),fadeToken);
    };
    dialogue(label,'broken',[['主角','走吧！我们一起离开这里！','hero']],finish);
    later(3200,finish);
  },token);
}
const roomTitle = '第一幕 · 石窟密室';
function trustChoice() {
  choice(roomTitle,'room','（我要相信她吗？）',[
    ['没办法信一下吧',() => dialogue(roomTitle,'room',[
      ['如愿','看到那边的石像了吗？就从这儿开始吧！','ruyuan']
    ],() => go('room'))],
    ['奇装异服的人不可信',() => go('museumEnding')]
  ],'hero');
}
function caveEntry(background,label,next) {
  reset(muralTitle,background);
  const entrance = button(stage,'',() => go(next),'scene-entry');
  copy(entrance,label,'aria-label');
}
function stopMuralDrums() {
  muralAudio?.pause();
  muralAudio = null;
}
function startMuralDrums() {
  if (muralAudio) return;
  const drums = new Audio(media(beatmap.rounds[0].filename));
  muralAudio = drums;
  drums.loop = true;
  drums.volume = 0;
  const start = performance.now();
  function fade(now) {
    if (muralAudio !== drums) return;
    const progress = Math.min(1,(now-start)/1200);
    drums.volume = progress*.48;
    if (progress < 1) requestAnimationFrame(fade);
  }
  drums.play().then(() => requestAnimationFrame(fade)).catch(() => {});
}
function muralChoices() {
  choice(muralTitle,'dunhuang','（哪里来的鼓声？）',[
    ['查看左边的壁画',() => go('muralLeft')],
    ['查看右边的壁画',() => go('muralRight')]
  ],'hero');
  stage.querySelector('.story-options').classList.add('mural-options');
}
function drawDrummingMural() {
  img('mural-right');
  const movie = el('video','',stage);
  movie.src = media('mural-drumming.mp4');
  movie.muted = true;
  movie.playsInline = true;
  movie.loop = true;
  movie.onerror = () => { movie.hidden = true; };
  movie.play().catch(() => { movie.hidden = true; });
}
function muralRight() {
  reset(muralTitle,drawDrummingMural);
  const advance = button(stage,'',() => dialogue(muralTitle,drawDrummingMural,[
    ['主角','（画里的人，在打鼓？）','hero']
  ],() => go('muralDrummer')),'scene-entry');
  copy(advance,'查看壁画中的乐师','aria-label');
}
function smokeBlackout() {
  const token = reset(roomTitle,'broken');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { wakeSequence(); return; }
  img('shadow','approaching-shadow smoke-spread');
  el('div','smoke-blackout',stage);
  later(690,wakeSequence,token);
}
function wakeSequence() {
  const token = reset(roomTitle);
  stage.classList.add('blackout');
  later(1400,() => el('div','wake-call',stage,'喂！醒醒！'),token);
  later(3450,() => {
    const roomToken = reset(roomTitle,'room');
    el('div','room-fade',stage);
    later(800,() => dialogue(roomTitle,'room',[
      ['如愿','你终于醒啦！','ruyuan'],
      ['如愿','你还好吗？','ruyuan'],
      ['主角','？','hero']
    ],() => {
      const handsToken = reset(roomTitle,'room');
      img('hands','wake-hands');
      later(1150,() => dialogue(roomTitle,'room',[
        ['主角','这是怎么回事！！！','hero',null,null,'shock'],
        ['如愿','哇，看来你的麻烦不小！','ruyuan'],
        ['如愿','不过还好你遇见了我！','ruyuan'],
        ['如愿','你情况就是亏心事做多了，这边建议亲做点好事恢复一下呢！','ruyuan'],
        ['主角','（我要相信她吗？）','hero']
      ],() => go('trust')),handsToken);
    }),roomToken);
  },token);
}
function stormChallenge() {
  const token = reset('第二幕 · 沙尘暴','storm');
  const background = stage.firstElementChild;
  const hit = button(stage,'连续点击 抵挡沙尘暴！',tap,'storm-hit storm-prompt');
  const arm = img('storm-arm','layer storm-arm');
  const gauge = el('progress','storm-progress',stage);
  gauge.max = 100;
  gauge.value = 0;
  copy(gauge,'抵挡沙尘暴进度','aria-label');
  gauge.hidden = true;
  const drain = 0.010;
  let started = false, last = 0, previous = 0, value = 0, ended = false, emptySince = null;
  stage.onclick = event => { if (event.target === stage) tap(); };
  function decay(now) {
    const remaining = value-(now-previous)*drain;
    if (remaining <= 0 && emptySince === null) emptySince = previous+value/drain;
    value = Math.max(0,remaining);
    previous = now;
    if (emptySince !== null && now-emptySince > 1000) {
      go('treeEnding');
      return false;
    }
    return true;
  }
  function frame(now) {
    if (version !== token || ended) return;
    if (!decay(now)) return;
    gauge.value = value;
    arm.style.opacity = Math.max(0,1-(now-last)/770);
    requestAnimationFrame(frame);
  }
  function tap() {
    if (ended) return;
    const now = performance.now();
    if (!started) {
      started = true;
      previous = now;
      hit.classList.remove('storm-prompt');
      gauge.hidden = false;
      background.classList.add('storm-shake');
      requestAnimationFrame(frame);
    }
    if (!decay(now)) return;
    emptySince = null;
    last = now;
    arm.style.opacity = 1;
    gauge.value = value = Math.min(100,value+11);
    if (value < 100) return;
    ended = true;
    background.classList.remove('storm-shake');
    hit.disabled = true;
    arm.remove();
    gauge.remove();
    later(350,() => {
      go('outside');
      const transition = img('storm','layer storm-transition');
      transition.addEventListener('animationend',() => transition.remove(),{once:true});
      later(1500,() => transition.remove());
    },token);
  }
}
const scenes = {
  intro:() => {
    const label = '序章 · 博物馆';
    const token = reset(label,'museum');
    shell.classList.add('story-view');
    later(900,() => dialogue(label,'museum',[
      ['主角','好久没来博物馆了。这尊佛像……好像在哪里见过。','hero']
    ],() => go('museumChoice')),token);
  },
  museumChoice:() => choice('序章 · 博物馆','museum','博物馆好像要关门了，要回去吗？',[
    ['回家',() => go('early')],['再逛逛',() => go('wake')]
  ],'hero'),
  early:() => ending('结局 · 未选择的路','ending-dark',0,'early',[
    '你决定回家','毕竟第二天还要早起上班','不如现在回家多睡一会','冒险什么的','还是交给别人吧'
  ]),
  wake:() => {
    const token = reset(roomTitle,'broken');
    later(1000,() => dialogue(roomTitle,'broken',[
      ['主角','（好古老的石像，不知道它刚修好的时候什么样……）','hero'],
      ['主角','（嗯？台座那里……）','hero',null,null,'shadow']
    ],smokeBlackout,true),token);
  },
  trust:trustChoice,
  museumEnding:() => ending('结局 · 博物馆不妙夜','ending-dark',1,'museum',[
    '你选择留在博物馆','你成为了博物馆的一部分','不必担心','你并不孤独','博物馆常年开放','总会有细心的游人找到你的蛛丝马迹'
  ]),
  room:explore,
  storm:() => clip('第二幕 · 沙尘暴','storm-intro','fixed',() => go('stormChoice')),
  stormChoice:stormChallenge,
  treeEnding:() => ending('结局 · 种一棵树','tree-ending',3,'tree',[
    '你迷失在风沙之中','是救助站的志愿者把你唤醒','就这样',
    '你加入了当地植树造林的队伍','种子总会发芽','新生活什么时候开始都不迟'
  ]),
  outside:() => caveEntry('cave-mouth','走近洞窟','caveApproach'),
  caveApproach:() => caveEntry('outside','进入洞窟','dunhuang'),
  dunhuang:() => {
    reset(muralTitle,'dunhuang');
    startMuralDrums();
    el('div','room-fade',stage);
    const advance = button(stage,'',() => {
      startMuralDrums();
      dialogue(muralTitle,'dunhuang',[
        ['主角','（哪里来的鼓声？）','hero',null,null,'mural-question']
      ],() => go('muralChoices'));
    },'scene-entry');
    copy(advance,'查看敦煌洞窟','aria-label');
  },
  muralChoices:() => { startMuralDrums(); muralChoices(); },
  muralLeft:() => {
    startMuralDrums();
    reset(muralTitle,'mural-left');
    const advance = button(stage,'',() => dialogue(muralTitle,'mural-left',[
      ['主角','（一张精美的壁画，没什么特别的……）','hero']
    ],() => go('muralChoices')),'scene-entry');
    copy(advance,'继续查看左边的壁画','aria-label');
  },
  muralRight:() => { startMuralDrums(); muralRight(); },
  muralDrummer:() => {
    stopMuralDrums();
    reset(muralTitle,'mural-right');
    hotspot(stage,'壁画里的打鼓人',() => go('rhythm'),28,60,38,63,'room-hit');
    img('mural-drummer-outline','layer room-outline');
  },
  rhythm,
  dance:() => {
    if (!ensemble) {
      ensemble = new Audio(media('ensemble.wav'));
      ensemble.loop = true;
      ensemble.play().catch(() => {});
    }
    clip('第二幕 · 壁画复苏','dance','dance',() =>
      clip('第三幕 · 丝路集市','transition','market',() => go('market')),
      {playbackRate:2});
  },
  market:() => {
    dialogue('第三幕 · 丝路集市','market',[
    ['主角','我们到哪儿来了！？','hero'],
    ['如愿','那边有人，去问问路吧！','ruyuan'],
    ['粟特商人','你们也是来赶集的吗？其他人都不见了……我的几件货物也散在货堆里，能帮我找找吗？','merchant'],
    ['如愿','好呀！我们乐意效劳！','ruyuan']
    ],() => go('search'));
    fadeEnsemble();
  },
  search,
  marketDone:() => dialogue('第三幕 · 丝路集市','night',[
    ['粟特商人','真感谢！看你的灯都快熄灭了，就把我随身带着的灯油都给你吧！','merchant-real'],
    ['主角','什么灯？','hero']
  ],() => {
    if (!save.bag.includes('灯油')) save.bag.push('灯油');
    persist();
    clip('第三幕 · 集市亮灯','lights','night',() =>
      clip('第三幕 · 集市复苏','crowd','lit',() => dialogue('第三幕 · 集市复苏','lit',[
        ['主角','好热闹的集市！','ghost'],
        ['如愿','我也要把我的灯点起来了！','ruyuan']
      ],() => go('reveal'))));
  }),
  reveal:() => dialogue('终幕 · 白光',null,[
    ['如愿','这样就完成了','hero'],
    ['主角','？！','ghost'],
    ['主角','你是谁！','ghost'],
    ['如愿','谢谢你陪我走完全程！你的身体我就收下了！','hero'],
    ['如愿','我本是佛像脚下的提灯供养人画像','hero'],
    ['如愿','这么多年被困在石窟，终于有机会出去看看了','hero'],
    ['主角','你骗我！','ghost'],
    ['如愿','怎么回事？','hero',null,null,'shake'],
    ['如愿','这具身体，在排斥我？','hero',null,null,'shake'],
    ['主角','把身体还我，我想办法带你出去！','ghost']
  ],() => {
    const token = reset('终幕 · 回到石窟');
    stage.classList.add('blackout');
    later(460,() => {
      const fadeToken = reset('终幕 · 回到石窟','broken');
      el('div','room-fade',stage);
      later(760,() => dialogue('终幕 · 回到石窟','broken',[
        ['主角','我的身体！','hero'],
        ['主角','恢！复！了！','hero',null,null,'shock'],
        ['如愿','你答应要带我出去的！','ruyuan'],
        ['主角','当然！','hero']
      ],() => go('watch')),fadeToken);
    },token);
  }),
  watch,
  watchSeated:seatSpirit,
  watchDeparture,
  ending:() => ending('真结局 · 第一次出门远行','ending',2,'true',[
    '你久违地去了博物馆','还交到了新朋友','现在该回家了','明天又是新的一天'
  ])
};
document.querySelector('#menu').onclick = menu;
fullscreenToggle.onclick = toggleFullscreen;
document.addEventListener('fullscreenchange',() => {
  if (document.fullscreenElement || !document.body.classList.contains('game-fullscreen')) return;
  window.screen.orientation?.unlock?.();
  setFullscreen(false);
});
navigation.querySelector('#previous-chapter').onclick = () => jumpChapter(-1);
navigation.querySelector('#next-chapter').onclick = () => jumpChapter(1);
navigation.querySelector('#previous-step').onclick = previousStep;
document.addEventListener('keydown',event => {
  if (event.code !== 'Space' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target.closest('button:not(.drum-input):not(:disabled),a,input,textarea,select,[contenteditable]')) return;
  const advance = shell.querySelector('.story-next,.story-advance,.scene-entry');
  if (!onBeat && !advance) return;
  event.preventDefault();
  if (event.repeat) return;
  if (onBeat) onBeat();
  else advance.click();
});
for (const button of languageButtons) {
  button.onclick = () => {
    language = button.dataset.gameLang;
    try { localStorage.setItem(languageKey,language); } catch {}
    if (launchLanguage === 'en' || launchLanguage === 'zh-Hans') {
      const url = new URL(window.location.href);
      url.searchParams.set('lang',language);
      try { window.history.replaceState(null,'',url); } catch {}
    }
    updateLanguage();
  };
}
copy(document.querySelector('header strong'),'石窟寻像');
copy(document.querySelector('#menu'),'主菜单');
copy(stage,'游戏场景','aria-label');
copy(navigation,'章节导航','aria-label');
copy(navigation.querySelector('#previous-step'),'上一步');
copy(navigation.querySelector('#previous-chapter'),'上一章节');
copy(navigation.querySelector('#next-chapter'),'下一章节');
if (window.self !== window.top) document.body.classList.add('embedded');
setFullscreen(false);
menu(true);
updateLanguage();
