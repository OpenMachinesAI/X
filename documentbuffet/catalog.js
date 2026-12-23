"use strict";

const api = "https://api.milezerotours.com";
const $ = id => document.getElementById(id);
const value = (row, index) => String(row[index] ?? "").trim();
const key = text => text.trim().toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ");
const isTrue = text => /^(true|yes|1)$/i.test(text);
const escapeHtml = text => String(text).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
const money = text => text && !/^\$?0(?:\.00)?$/.test(text) ? "$" + text.replace(/^\$/, "") : "";

let rows = [];
let model;
let requestNumber = 0;
let projects = [], activeProjectId = null, saveChain = Promise.resolve(), dbPromise;
let historyProjectId=null, historyStates=[], historyIndex=-1, historyLastTag="", historyLastTime=0;
const makeId = () => globalThis.crypto?.randomUUID?.() || 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const currentProject = () => projects.find(project => project.id === activeProjectId);
function openProjectsDb() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open('document-buffet-3-projects', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('data');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}
function historySignature(project) {
  return JSON.stringify(project,(key,value)=>value instanceof Map?{__db3map:Array.from(value.entries())}:value);
}
function updateHistoryButtons() {
  $('undo-edit').disabled=historyIndex<=0;
  $('redo-edit').disabled=historyIndex<0 || historyIndex>=historyStates.length-1;
}
function initializeHistory(project) {
  if (historyProjectId===project.id) return;
  historyProjectId=project.id; historyStates=[{data:structuredClone(project),signature:historySignature(project)}]; historyIndex=0; historyLastTag=''; historyLastTime=0; updateHistoryButtons();
}
function rememberHistory(tag) {
  const project=currentProject(); if (!project || tag==='history') return;
  if (historyProjectId!==project.id) { initializeHistory(project); return; }
  const signature=historySignature(project);
  if (historyStates[historyIndex]?.signature===signature) return;
  const now=Date.now(), merge=tag && tag.startsWith('typing:') && historyLastTag===tag && now-historyLastTime<1000 && historyIndex===historyStates.length-1 && historyIndex>0;
  historyStates=historyStates.slice(0,historyIndex+1);
  const state={data:structuredClone(project),signature};
  if (merge) historyStates[historyIndex]=state; else { historyStates.push(state); historyIndex++; }
  if (historyStates.length>30) { historyStates.shift(); historyIndex--; }
  historyLastTag=tag||''; historyLastTime=now; updateHistoryButtons();
}
function moveHistory(delta) {
  const index=historyIndex+delta;
  if (index<0 || index>=historyStates.length || historyProjectId!==activeProjectId) return;
  clearTimeout(editTimer); historyIndex=index; historyLastTag='';
  const project=structuredClone(historyStates[index].data), at=projects.findIndex(item=>item.id===historyProjectId);
  if (at<0) return; projects[at]=project; chooseProject(project.id,false); updateHistoryButtons(); saveProjects('history');
}
$('undo-edit').addEventListener('click',()=>moveHistory(-1));
$('redo-edit').addEventListener('click',()=>moveHistory(1));
function saveProjects(tag) {
  rememberHistory(tag);
  const snapshot = structuredClone({projects, activeProjectId});
  saveChain = saveChain.catch(() => {}).then(async () => {
    const db = await openProjectsDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('data', 'readwrite');
      tx.objectStore('data').put(snapshot, 'projects');
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    $('project-status').textContent = 'Saved on this device.'; return true;
  }).catch(() => { $('project-status').textContent = 'Could not save this project. Check your browser storage.'; return false; });
  return saveChain;
}
function newProject(name) { return {id:makeId(), name, tours:[], order:[], selectedId:null, imagePages:[], blockOrder:[], cover:{dates:'',image:''}, ending:{image:''}}; }
function prepareProject(project) {
  project.imagePages ||= []; project.cover ||= {dates:'',image:''}; project.ending ||= {image:''};
  if (!Array.isArray(project.blockOrder)) {
    project.blockOrder=[];
    for (const page of project.order || []) { const id=page.slice(0,page.lastIndexOf(':')), block='tour:'+id; if (project.tours.some(t=>t.id===id) && !project.blockOrder.includes(block)) project.blockOrder.push(block); }
  }
  for (const tour of project.tours) if (!project.blockOrder.includes('tour:'+tour.id)) project.blockOrder.push('tour:'+tour.id);
  for (const image of project.imagePages) if (!project.blockOrder.includes('image:'+image.id)) project.blockOrder.push('image:'+image.id);
  const choices=availableTourImages(project);
  for (const target of ['cover','ending']) if (!project[target].image && choices.length) project[target].image=choices[Math.floor(Math.random()*choices.length)];
}
function showProjectChooser() {
  requestNumber++; $('project-workspace').hidden=true; $('project-chooser').hidden=false;
  $('chooser-projects').replaceChildren(...projects.map(project=>{
    const button=document.createElement('button'); button.type='button'; button.className='chooser-project';
    prepareProject(project);
    const cover=document.createElement('div'); cover.className='chooser-cover';
    if (project.cover.image) {
      const photo=document.createElement('img'); photo.className='chooser-cover-photo'; photo.src=project.cover.image; photo.alt='';
      const preview=document.createElement('div'); preview.className='chooser-cover-overlay';
      const logo=document.createElement('img'); logo.className='chooser-cover-logo'; logo.src='assets/milezerotours-wordmark.png'; logo.alt='';
      const title=document.createElement('div'); title.className='chooser-cover-title'; title.textContent=project.name;
      const dates=document.createElement('div'); dates.className='chooser-cover-dates'; dates.textContent=project.cover.dates || '';
      preview.append(logo,title,dates); cover.append(photo,preview);
    } else { cover.classList.add('chooser-cover-placeholder'); cover.textContent='No cover image yet'; }
    const name=document.createElement('strong'); name.textContent=project.name;
    const detail=document.createElement('span'); detail.textContent=project.tours.length+' '+(project.tours.length===1?'tour':'tours');
    button.append(cover,name,detail); button.addEventListener('click',()=>{ chooseProject(project.id); $('project-chooser').hidden=true; $('project-workspace').hidden=false; renderProject(); });
    button.addEventListener('contextmenu',event=>openProjectContextMenu(event,project)); return button;
  }));
}
let contextProject=null;
function closeProjectContextMenu() { $('project-context-menu').hidden=true; contextProject=null; }
function openProjectContextMenu(event,project) {
  event.preventDefault(); contextProject=project;
  const menu=$('project-context-menu'); menu.hidden=false;
  menu.style.left=Math.max(0,Math.min(event.clientX,window.innerWidth-menu.offsetWidth-8))+'px';
  menu.style.top=Math.max(0,Math.min(event.clientY,window.innerHeight-menu.offsetHeight-8))+'px';
  $('context-export').focus();
}
document.addEventListener('pointerdown',event=>{ if (!$('project-context-menu').contains(event.target)) closeProjectContextMenu(); });
document.addEventListener('keydown',event=>{ if (event.key==='Escape') closeProjectContextMenu(); });
function exportProject(project) {
  const data={format:'DocumentBuffet3Project',version:1,project:{...project,tours:project.tours.map(tour=>({...tour,crops:Array.from(tour.crops instanceof Map?tour.crops.entries():[])}))}};
  const blob=new Blob([JSON.stringify(data)],{type:'application/json'}), url=URL.createObjectURL(blob);
  const a=document.createElement('a'); a.href=url; a.download=(project.name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim() || 'catalog')+'.db3';
  document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function decodeProjectFile(data) {
  if (!data || data.format!=='DocumentBuffet3Project' || data.version!==1 || !data.project || typeof data.project!=='object') throw new Error('This is not a supported DB3 project file.');
  const source=data.project;
  if (typeof source.name!=='string' || !source.name.trim() || !Array.isArray(source.tours) || source.tours.length>1000 || !Array.isArray(source.blockOrder) || !Array.isArray(source.imagePages)) throw new Error('This DB3 project is missing required information.');
  const project={...source,id:makeId(),name:source.name.trim()};
  project.tours=source.tours.map(tour=>{
    if (!tour || typeof tour.id!=='string' || typeof tour.title!=='string' || !Array.isArray(tour.row) || !Array.isArray(tour.gallery) || !Array.isArray(tour.departures) || !Array.isArray(tour.crops)) throw new Error('A tour in this project is invalid.');
    if (!tour.crops.every(pair=>Array.isArray(pair) && pair.length===2 && (pair[0]===null || Number.isInteger(pair[0])) && pair[1] && ['x','y','zoom'].every(k=>typeof pair[1][k]==='number' && Number.isFinite(pair[1][k])))) throw new Error('An image crop in this project is invalid.');
    return {...tour,crops:new Map(tour.crops)};
  });
  if (!project.imagePages.every(page=>page && typeof page.id==='string' && typeof page.name==='string' && typeof page.image==='string') || !project.blockOrder.every(item=>typeof item==='string')) throw new Error('A page in this project is invalid.');
  if (!project.cover || typeof project.cover!=='object' || !project.ending || typeof project.ending!=='object') throw new Error('The cover or ending page is invalid.');
  if (!Array.isArray(project.order)) project.order=[];
  prepareProject(project); return project;
}
$('context-export').addEventListener('click',()=>{ const project=contextProject; closeProjectContextMenu(); if (project) exportProject(project); });
$('context-delete').addEventListener('click',()=>{
  const project=contextProject; closeProjectContextMenu(); if (!project || !confirm('Delete project "'+project.name+'" and all its tours?')) return;
  requestNumber++; projects=projects.filter(item=>item!==project);
  if (activeProjectId===project.id) activeProjectId=projects[0]?.id || null;
  showProjectChooser(); saveProjects();
});
$('chooser-import').addEventListener('click',()=>{ $('project-import-file').value=''; $('project-import-file').click(); });
$('project-import-file').addEventListener('change',async event=>{
  const file=event.target.files[0]; if (!file) return;
  if (file.size>100*1024*1024) { $('chooser-status').textContent='This DB3 file is too large to import (maximum 100 MB).'; return; }
  try {
    const project=decodeProjectFile(JSON.parse(await file.text())); projects.push(project); const saved=await saveProjects(); showProjectChooser();
    $('chooser-status').textContent=saved?'Imported '+project.name+'.':'Imported for this session, but browser storage could not save it.';
  } catch(error) { $('chooser-status').textContent='Could not import project: '+(error.message||'Invalid file.'); }
});
$('project-back').addEventListener('click',showProjectChooser);
let coverSetupStep=0, coverSetupImage='', coverSetupImagePending=null;
function renderCoverSetup() {
  ['setup-name-step','setup-dates-step','setup-tour-step','setup-image-step'].forEach((id,index)=>{ $(id).hidden=index!==coverSetupStep; });
  $('setup-step-label').textContent=`Step ${coverSetupStep+1} of 4`;
  $('setup-back').hidden=coverSetupStep===0;
  $('setup-next').textContent=coverSetupStep===3?'Create project':'Next';
  $('setup-status').textContent='';
}
function startCoverSetup() {
  coverSetupStep=0; coverSetupImage=''; coverSetupImagePending=null;
  $('cover-setup-form').reset(); $('setup-image-preview').hidden=true; $('setup-image-preview').removeAttribute('src');
  renderCoverSetup(); $('cover-setup').showModal(); $('setup-name').focus();
}
$('chooser-new').addEventListener('click',startCoverSetup);
$('setup-cancel').addEventListener('click',()=>$('cover-setup').close());
$('cover-setup').addEventListener('cancel',event=>{ if ($('setup-next').disabled) event.preventDefault(); });
$('setup-back').addEventListener('click',()=>{ if (coverSetupStep>0) { coverSetupStep--; renderCoverSetup(); } });
$('setup-image').addEventListener('change',event=>{
  coverSetupImage=''; const file=event.target.files[0];
  $('setup-image-preview').hidden=true; $('setup-status').textContent='';
  if (!file) { coverSetupImagePending=null; return; }
  coverSetupImagePending=(async()=>{
    if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
    const url=await new Promise((resolve,reject)=>{ const reader=new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error); reader.readAsDataURL(file); });
    const image=new Image(); image.src=url; await image.decode();
    if (event.target.files[0]!==file) return;
    coverSetupImage=url; $('setup-image-preview').src=url; $('setup-image-preview').hidden=false;
  })().catch(()=>{ if (event.target.files[0]===file) $('setup-status').textContent='This image could not be opened. Choose another file.'; });
});
$('cover-setup-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if (coverSetupStep===0 && !$('setup-name').value.trim()) { $('setup-name').focus(); return; }
  if (coverSetupStep===2 && !$('setup-tour').value.trim()) { $('setup-status').textContent='Enter your first tour name or code.'; $('setup-tour').focus(); return; }
  if (coverSetupStep<3) { coverSetupStep++; renderCoverSetup(); if (coverSetupStep===1) $('setup-dates').focus(); if (coverSetupStep===2) $('setup-tour').focus(); return; }
  const next=$('setup-next'), back=$('setup-back'), cancel=$('setup-cancel');
  next.disabled=back.disabled=cancel.disabled=true;
  try {
    if (coverSetupImagePending) await coverSetupImagePending;
    if ($('setup-image').files.length && !coverSetupImage) { $('setup-status').textContent='Choose a valid image or clear the selection.'; return; }
    $('setup-status').textContent='Loading your first tour and its banner…';
    let firstTour;
    try {
      indexRequest ||= loadIndex().catch(error=>{ indexRequest=null; throw error; });
      await indexRequest;
      firstTour=await makeTourDocument(resolveTour($('setup-tour').value));
    } catch(error) {
      coverSetupStep=2; renderCoverSetup(); $('setup-status').textContent=error.message || 'Could not load the tour. Please try again.'; $('setup-tour').focus(); return;
    }
    const project=newProject($('setup-name').value.trim()); project.cover.dates=$('setup-dates').value.trim();
    project.tours.push(firstTour); project.blockOrder.push('tour:'+firstTour.id); project.selectedId=firstTour.id;
    project.cover.image=coverSetupImage || firstTour.banner || '';
    project.ending.image=firstTour.banner || '';
    projects.push(project); chooseProject(project.id); $('cover-setup').close(); $('project-chooser').hidden=true; $('project-workspace').hidden=false; renderProject();
    if (!project.cover.image || !project.ending.image) $('status').textContent='No banner is available for this tour. Choose a photo or add another tour.';
  } finally { next.disabled=back.disabled=cancel.disabled=false; }
});

async function restoreProjects() {
  try {
    const db = await openProjectsDb();
    const saved = await new Promise((resolve, reject) => {
      const request = db.transaction('data').objectStore('data').get('projects');
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    if (Array.isArray(saved?.projects) && saved.projects.length) {
      projects = saved.projects; activeProjectId = saved.activeProjectId;
    }
  } catch { $('project-status').textContent = 'Project storage is unavailable; changes may not persist.'; }
  if (!projects.length) { activeProjectId=null; showProjectChooser(); return; }
  if (!currentProject()) activeProjectId = projects[0].id;
  chooseProject(activeProjectId, false);
  showProjectChooser();
}
function projectMenu() {
  $('project-select').replaceChildren(...projects.map(project => {
    const option = document.createElement('option'); option.value=project.id; option.textContent=project.name; return option;
  }));
  $('project-select').value=activeProjectId;
}
function chooseProject(id, save=true) {
  requestNumber++; activeProjectId=id;
  const project=currentProject();
  prepareProject(project);
  $("cover-dates").value=project.cover.dates || "";
  model=project.tours.find(tour=>tour.id===project.selectedId) || project.tours[0];
  project.selectedId=model?.id || null;
  projectMenu(); showEditor(); renderProject(); initializeHistory(project); if (save) saveProjects();
}
function showEditor() {
  $('editor').disabled=!model;
  fields.forEach(field => { $(field).value=model?.[field] || ''; });
}
function selectTour(tour) {
  if (model===tour) return;
  model=tour; currentProject().selectedId=tour.id; showEditor(); renderPageList(); saveProjects();
}
$('project-select').addEventListener('change', event=>chooseProject(event.target.value));
$('project-new').addEventListener('click',startCoverSetup);
$('project-rename').addEventListener('click',()=>{
  const project=currentProject(), name=prompt('Project name:', project.name);
  if (name===null || !name.trim()) return; project.name=name.trim(); projectMenu(); renderProject(); saveProjects();
});
$('project-delete').addEventListener('click',()=>{
  const project=currentProject(); if (!confirm('Delete project "'+project.name+'" and all its tours?')) return;
  projects=projects.filter(item=>item!==project);
  if (!projects.length) { activeProjectId=null; model=undefined; showProjectChooser(); saveProjects(); return; }
  chooseProject(projects[0].id);
});
let bookImageTarget='';
function availableTourImages(project) {
  return [...new Set(project.tours.map(tour=>tour.banner || (/\/banner(?:[?#]|$)/i.test(tour.hero || '')?tour.hero:'')).filter(Boolean))];
}
function chooseRandomBookImage(project, target) {
  const choices=availableTourImages(project);
  if (!choices.length) { $('status').textContent='Add a tour with photos first, or choose an image from your computer.'; return false; }
  project[target].image=choices[Math.floor(Math.random()*choices.length)]; return true;
}
let bannerPickerTarget='cover';
function openBannerPicker(target) {
  bannerPickerTarget=target; $('banner-picker-title').textContent=target==='cover'?'Choose a cover banner':'Choose an ending banner';
  $('banner-tour-code').value=''; $('banner-picker-status').textContent=''; $('banner-picker').showModal();
}
$('banner-picker-close').addEventListener('click',()=>$('banner-picker').close());
$('banner-picker-random').addEventListener('click',()=>{
  const project=currentProject(), choices=availableTourImages(project);
  if (!choices.length) { $('banner-picker-status').textContent='No project tours have an available banner. Enter a tour code or add a tour with a banner.'; return; }
  project[bannerPickerTarget].image=choices[Math.floor(Math.random()*choices.length)]; $('banner-picker').close(); renderProject(); saveProjects();
});
$('banner-picker-form').addEventListener('submit',async event=>{
  event.preventDefault(); const code=$('banner-tour-code').value.trim(), project=currentProject(), target=bannerPickerTarget;
  if (!code) { $('banner-picker-status').textContent='Enter a tour name or code.'; return; }
  const use=$('banner-picker-use'); use.disabled=true; $('banner-picker-status').textContent='Loading tour banner…';
  try {
    indexRequest ||= loadIndex().catch(error=>{ indexRequest=null; throw error; }); await indexRequest;
    const row=resolveTour(code), photos=await tourPhotos(row);
    if (!photos.banner) throw new Error('This tour does not have a banner.');
    project[target].image=photos.banner; $('banner-picker').close(); if (project===currentProject()) renderProject(); saveProjects();
  } catch(error) { $('banner-picker-status').textContent=error.message || 'Could not load the tour banner.'; }
  finally { use.disabled=false; }
});
$('cover-dates').addEventListener('input',event=>{ currentProject().cover.dates=event.target.value; renderProject(); saveProjects(); });
for (const [button,target] of [['cover-image-button','cover'],['back-image-button','ending'],['add-image-page','page']]) {
  $(button).addEventListener('click',()=>{ bookImageTarget=target; $('book-image-input').value=''; $('book-image-input').click(); });
}
for (const [button,target] of [['cover-random','cover'],['back-random','ending']]) {
  $(button).addEventListener('click',()=>{ if (chooseRandomBookImage(currentProject(),target)) { renderProject(); saveProjects(); } });
}
$('book-image-input').addEventListener('change',async event=>{
  const file=event.target.files[0], project=currentProject(), target=bookImageTarget;
  if (!file || !file.type.startsWith('image/')) return;
  try {
    const url=await new Promise((resolve,reject)=>{ const reader=new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error); reader.readAsDataURL(file); });
    const image=new Image(); image.src=url; await image.decode();
    if (target==='page') { const page={id:makeId(),name:file.name,image:url}; project.imagePages.push(page); project.blockOrder.push('image:'+page.id); }
    else project[target].image=url;
    if (project===currentProject()) renderProject(); saveProjects();
  } catch { $('status').textContent='This image could not be opened. Choose a different image file.'; }
});
const fields = ["title", "hero", "itinerary", "included", "hotels", "notes"];
const photoHeight = 127;
const minPhotoHeight = 90;
const photoGap = 8;

// Sheet cells may contain legacy HTML. Keep their readable content and discard
// styles, active elements, URLs and embedded media before building print markup.
function sheetText(raw) {
  const template = document.createElement("template");
  template.innerHTML = raw;
  template.content.querySelectorAll("script,style,template,iframe,object,svg").forEach(node => node.remove());
  template.content.querySelectorAll("br").forEach(node => node.replaceWith("\n"));
  template.content.querySelectorAll("p,li,div,h1,h2,h3,h4,section,ul,ol").forEach(node => {
    node.before("\n");
    node.after("\n");
  });
  return template.content.textContent.replace(/\r/g, "").split("\n")
    .map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

function noteText(raw) {
  const marker = raw.match(/^\s*<NoteType=(TXT|HTML)>\s*/i);
  const body = marker ? raw.slice(marker[0].length) : raw;
  return marker?.[1].toUpperCase() === "TXT" ? body.trim() : sheetText(body);
}

function itineraryText(raw) {
  // Some exports use </br> for line breaks and omit a break before the meal.
  return sheetText(raw.replace(/<\/br\s*>/gi, "<br>")
    .replace(/<(?:strong|b)(\s[^>]*)?>\s*(?=Day\s+\d+\b|Today[’']s\b)/gi, "<br>"));
}

function inclusionText(raw) {
  return sheetText(raw).replace(/(Airport|Heritage Centre)(?=Transportation (?:on|by) deluxe charter vehicle)/g, "$1\n");
}

function photoUrl(raw) {
  try {
    const url = new URL(raw);
    return /^https?:$/.test(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

async function getJson(url) {
  const response = await fetch(url, {signal: AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error("The tour API returned " + response.status + ".");
  return response.json();
}

const photoChecks = new Map();

function checkPhoto(url) {
  if (!photoChecks.has(url)) {
    const check = new Promise(resolve => {
      const image = new Image();
      const timer = setTimeout(() => {
        image.onload = image.onerror = null;
        image.removeAttribute("src");
        resolve(null);
      }, 5000);
      image.crossOrigin = "anonymous";
      image.onerror = () => {
        if (image.crossOrigin) {
          // A valid image can still render when its server forbids canvas access.
          image.removeAttribute("crossorigin");
          image.src = url;
          return;
        }
        clearTimeout(timer);
        resolve(null);
      };
      image.onload = () => {
        clearTimeout(timer);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 16;
        const ctx = canvas.getContext("2d");
        try {
          const size = Math.min(image.naturalWidth, image.naturalHeight);
          ctx.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 16, 16);
          resolve(ctx.getImageData(0, 0, 16, 16).data);
        } catch {
          resolve(new Uint8Array());
        }
      };
      image.src = url;
    });
    photoChecks.set(url, check);
    check.then(result => { if (!result) photoChecks.delete(url); });
  }
  return photoChecks.get(url);
}

function samePhoto(a, b) {
  return a.length && a.length === b.length &&
    a.reduce((difference, pixel, index) => difference + Math.abs(pixel - b[index]), 0) / a.length < 3;
}

function mayUseThirdPage(row, itineraryLength = value(row, 22).length) {
  return isTrue(value(row, 39)) || parseInt(value(row, 2), 10) >= 18 || itineraryLength >= 15000;
}

async function tourPhotos(row) {
  let name = value(row, 0).replace(/^\d+\s*[-–—]\s*/, "");
  const match = value(row, 28).match(/\/imageget\/([^/?]+)\.json(?:[?#]|$)/i);
  if (match) {
    try { name = decodeURIComponent(match[1]); } catch { /* Use the tour code name. */ }
  }
  const data = await getJson(api + "/imagelist/" + encodeURIComponent(name) + ".json");
  const images = (Array.isArray(data.images) ? data.images : []).map(item => {
    if (typeof item.url !== "string" || !item.url.startsWith("/imageserve/")) return null;
    return {type: item.type, url: photoUrl(api + item.url)};
  }).filter(item => item?.url);
  const banner = images.find(item => item.type === 'banner');
  const hero = banner || images.find(item => item.type === "cover");
  const candidates = [...new Set(images.filter(item => /^carousel-/.test(item.type)).map(item => item.url))]
    .filter(url => url !== hero?.url);
  const gallery = [];
  const limit = mayUseThirdPage(row) ? 6 : 3;
  const signatures = hero ? [await checkPhoto(hero.url)].filter(Boolean) : [];
  for (let i = 0; i < candidates.length && gallery.length < limit; i += 4) {
    const batch = candidates.slice(i, i + 4);
    const results = await Promise.all(batch.map(checkPhoto));
    results.forEach((signature, index) => {
      if (!signature || gallery.length >= limit || signatures.some(other => samePhoto(signature, other))) return;
      signatures.push(signature);
      gallery.push(batch[index]);
    });
  }
  return {hero: hero?.url || "", banner: banner?.url || "", gallery};
}

function siblingsFor(row) {
  const series = key(value(row, 38));
  const title = key(value(row, 1));
  const departures = rows.filter(other => {
    const otherSeries = key(value(other, 38));
    return other === row || (series && otherSeries ? series === otherSeries : title === key(value(other, 1)));
  }).sort((a, b) => (Date.parse(value(a, 3)) || 0) - (Date.parse(value(b, 3)) || 0));
  return [...new Set(departures.map(other => {
    const dates = value(other, 5) || [value(other, 3), value(other, 4)].filter(Boolean).join(" – ");
    const from = value(other, 19);
    return dates && [dates, from].filter(Boolean).join(" · ");
  }).filter(Boolean))];
}

function piece(title, html, style = "") {
  return '<section class="piece ' + style + '">' +
    (title ? "<h2>" + escapeHtml(title) + "</h2>" : "") + html + "</section>";
}

function paragraph(text) {
  return text ? "<p>" + escapeHtml(text) + "</p>" : "";
}

function policyParagraphs(text) {
  return text.split("\n").filter(line => line.trim()).map(line => {
    const label = line.match(/^(\p{L}[\p{L}\s/&’'()-]{0,55}:)\s*(.*)$/u);
    if (!label) return paragraph(line);
    return "<p><strong>" + escapeHtml(label[1]) + "</strong>" +
      (label[2] ? " " + escapeHtml(label[2]) : "") + "</p>";
  }).join("");
}

function summaryEntries(text, kind) {
  const entries = text.split("\n").filter(line => line.trim()).map(line => [line]);
  if (kind === "hotels") {
    for (let i = 0; i + 1 < entries.length; i++) {
      if (/^Days?\s+\d/i.test(entries[i][0]) && !/^Days?\s+\d/i.test(entries[i + 1][0])) {
        entries[i].push(...entries.splice(i + 1, 1)[0]);
      }
    }
  }
  return entries.map((lines, i) => ({kind, lines, first: i === 0}));
}

function appendPiece(column, block) {
  if (typeof block === "string") {
    column.insertAdjacentHTML("beforeend", block);
    const element = column.lastElementChild;
    return () => element.remove();
  }

  const previous = column.lastElementChild;
  const existing = previous?.classList.contains("summary");
  const panel = existing ? previous : document.createElement("section");
  if (!existing) {
    panel.className = "piece inset summary";
    column.append(panel);
  }
  const additions = [];
  if (block.first) {
    const heading = document.createElement("h2");
    heading.textContent = block.kind === "included" ? "What’s included" : "Accommodations";
    panel.append(heading);
    additions.push(heading);
  }
  if (block.kind === "included") {
    let items = panel.lastElementChild;
    if (items?.tagName !== "UL") {
      items = document.createElement("ul");
      panel.append(items);
      additions.push(items);
    }
    const item = document.createElement("li");
    item.textContent = block.lines[0];
    items.append(item);
    additions.push(item);
  } else {
    const entry = document.createElement("p");
    entry.className = "hotel-entry";
    entry.textContent = block.lines.join("\n");
    panel.append(entry);
    additions.push(entry);
  }
  return () => {
    if (!existing) panel.remove();
    else additions.forEach(element => element.remove());
  };
}

const monthName = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const weekdayName = "(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)";
const dayOfMonth = "(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?";
const calendarDate = "(?:" + monthName + "\\.?\\s+" + dayOfMonth + "|" + dayOfMonth + "\\s+" + monthName + "\\.?)(?:,?\\s+\\d{4})?";
const datePrefix = new RegExp("^\\(?\\s*(?:" + weekdayName + "\\.?[,]?\\s+)?(?:" +
  calendarDate + "|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/(?:\\d{4}|\\d{2}))(?![\\w/])\\s*\\)?", "i");

function formatDayHeading(line) {
  const match = line.match(/^Day\s+(\d+)\b\s*(?:[-–—:]\s*)?(.*)$/i);
  if (!match) return line;
  const [, day, heading] = match;
  const route = heading.replace(datePrefix, "").replace(/^[\s:–—-]+/, "").trim();
  return route ? "Day " + day + " – " + route : "Day " + day;
}

function itineraryPieces(text) {
  const blocks = [];
  let title = "Itinerary";
  let content = "";
  for (const line of text.split("\n").filter(line => line.trim())) {
    if (/^Day\s+\d+(?=\D|$)/i.test(line)) {
      if (content || title !== "Itinerary") blocks.push(piece(title, content));
      title = formatDayHeading(line);
      content = "";
    } else if (/^Today[’']s\b.*\bincluded\b/i.test(line)) {
      content += "<p><strong>" + escapeHtml(line) + "</strong></p>";
    } else {
      content += paragraph(line);
    }
  }
  if (content || title !== "Itinerary") blocks.push(piece(title, content));
  return blocks;
}

function documentPieces(doc) {
  const {row} = doc;
  const inclusions = summaryEntries(doc.included, "included");
  const hotels = summaryEntries(doc.hotels, "hotels");
  const blocks = [];
  const blurb = value(row, 21);
  if (blurb && !/^(false|true)$/i.test(blurb)) blocks.push(piece("Overview", paragraph(sheetText(blurb))));
  blocks.push(...itineraryPieces(doc.itinerary));
  const itinerary = blocks.slice();

  const departures = doc.departures.length ? piece("Departure dates", doc.departures.map(paragraph).join("") +
    (doc.departures.length > 1 ? paragraph("Pricing, itinerary and policies shown are for the selected departure.") : ""), "facts") : "";
  if (departures) blocks.push(departures);
  const policies = sheetText(value(row, 25));
  if (policies) blocks.push(piece("Tour policies", policyParagraphs(policies), "facts tour-policies"));
  const cancellation = sheetText(value(row, 32));
  if (cancellation && !/cancellation policy/i.test(policies)) {
    blocks.push(piece("Cancellation policy", paragraph(cancellation), "facts"));
  }
  const offer = value(row, 37);
  if (offer && !/early booking/i.test(policies)) {
    blocks.push(piece("Early booking", paragraph(money(offer)), "facts"));
  }
  if (doc.notes) blocks.push(piece("Notes", paragraph(doc.notes), "facts"));
  return {inclusions, hotels, blocks, departures, itinerary, reference: blocks.slice(itinerary.length)};
}

function frontTourDetails(row) {
  const details = [
    ["Own air deduct", money(value(row, 11)), "full-width"],
    ["Capacity", value(row, 12), "full-width"],
    ["Depart from", value(row, 19), "full-width"]
  ].filter(([, text]) => text);
  if (!details.length) return "";
  const items = details.map(([label, text, style = ""]) =>
    '<div class="' + style + '"><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(text) + '</dd></div>');
  return piece("Tour details", '<dl class="tour-facts">' + items.join("") + "</dl>", "facts");
}

function bannerPricing(row) {
  const price = money(value(row, 6));
  const adjustments = [["Single add", money(value(row, 7))], ["Triple deduct", money(value(row, 8))]]
    .filter(([, amount]) => amount);
  if (!price && !adjustments.length) return "";
  return '<div class="banner-pricing">' +
    (price ? '<div class="banner-price">From <strong>' + escapeHtml(price) + '</strong> per person</div>' : "") +
    adjustments.map(([label, amount]) => "<div>" + label + " " + escapeHtml(amount) + "</div>").join("") +
    "</div>";
}

function createPage(doc, index, size, heroHeight) {
  const page = document.createElement("article");
  page.className = size <= 7 ? "page compact" : "page";
  page.id = "page-" + (index + 1);
  page.style.fontSize = size + "pt";
  page.style.setProperty("--hero-height", heroHeight + "in");
  const title = escapeHtml(doc.title);
  const badge = doc.short ? "Short Escape" : isTrue(value(doc.row, 39)) ? "Combination" : "";
  const duration = value(doc.row, 2);
  const subtitle = duration ? escapeHtml(duration) + " days" : "";
  page.innerHTML = (index === 0
    ? '<header class="hero">' +
      '<div class="title-band"><div class="banner-title"><h1>' + title + "</h1>" + subtitle +
      (badge ? "<b>" + badge + "</b>" : "") + "</div>" + bannerPricing(doc.row) + "</div></header>"
    : '<header class="running">' + title + "</header>") +
    '<div class="columns"><div class="column"></div><div class="column"></div><div class="column">' +
    (index === 0 ? frontTourDetails(doc.row) : "") + "</div></div>" +
    "<footer>Mile Zero Tours Ltd. · 108-1175 Cook Street, Victoria BC V8V 4A1 · (250) 590 0811<br>" +
    "www.MileZeroTours.com · CPBC LIC#67275 · Page <span class='book-page-number'>" + (index + 1) + "</span></footer>";
  return page;
}

function fits(column) {
  return !column.lastElementChild ||
    column.lastElementChild.getBoundingClientRect().bottom <= column.getBoundingClientRect().bottom + 0.5;
}

function shortEscapePage(doc, {inclusions, hotels, itinerary, reference, departures}, size, heroHeight) {
  const staging = document.createElement("div");
  staging.className = "measuring";
  document.body.append(staging);
  const page = createPage(doc, 0, size, heroHeight);
  staging.append(page);
  const layout = page.querySelector(".columns");
  layout.className = "columns short-layout";
  layout.innerHTML = '<div class="short-grid short-itinerary"></div><div class="short-grid short-reference"></div>';
  const itineraryGrid = layout.querySelector(".short-itinerary");
  const referenceGrid = layout.querySelector(".short-reference");
  const makeColumns = (grid, count) => {
    grid.style.gridTemplateColumns = "repeat(" + count + ", minmax(0, 1fr))";
    return Array.from({length: count}, () => {
      const column = document.createElement("div");
      column.className = "column";
      grid.append(column);
      return column;
    });
  };
  const dayColumns = makeColumns(itineraryGrid, Math.max(1, Math.min(3, itinerary.length)));
  itinerary.forEach(block => appendPiece(dayColumns[0], block));
  const dayNodes = [...dayColumns[0].children];
  const heights = dayNodes.map(node => node.getBoundingClientRect().height + parseFloat(getComputedStyle(node).marginBottom));
  // Each day remains intact. Balance contiguous day groups, never rearrange them.
  if (dayColumns.length === 3) {
    let best;
    const sum = (start, end) => heights.slice(start, end).reduce((total, height) => total + height, 0);
    for (let first = 1; first < dayNodes.length - 1; first++) {
      for (let second = first + 1; second < dayNodes.length; second++) {
        const groups = [sum(0, first), sum(first, second), sum(second, dayNodes.length)];
        const score = Math.max(...groups);
        if (!best || score < best.score) best = {first, second, score};
      }
    }
    dayColumns[1].append(...dayNodes.slice(best.first, best.second));
    dayColumns[2].append(...dayNodes.slice(best.second));
  } else if (dayColumns.length === 2) {
    dayColumns[1].append(dayNodes[1]);
  }

  const [includedColumn, hotelColumn, policiesColumn] = makeColumns(referenceGrid, 3);
  referenceGrid.style.gridTemplateColumns = "minmax(0, 1.05fr) minmax(0, .8fr) minmax(0, 1.15fr)";
  inclusions.forEach(entry => appendPiece(includedColumn, entry));
  hotels.forEach(entry => appendPiece(hotelColumn, entry));
  const details = frontTourDetails(doc.row);
  if (details) appendPiece(hotelColumn, details);
  if (departures) appendPiece(hotelColumn, departures);
  for (const block of reference) {
    if (block === departures) continue;
    if (block.includes("facts tour-policies")) {
      appendPiece(policiesColumn, block);
    } else {
      const shortest = [includedColumn, hotelColumn, policiesColumn].reduce((a, b) =>
        a.getBoundingClientRect().height <= b.getBoundingClientRect().height ? a : b);
      appendPiece(shortest, block);
    }
  }

  const fitsPage = referenceGrid.getBoundingClientRect().bottom <= layout.getBoundingClientRect().bottom + 0.5;
  staging.remove();
  return fitsPage ? {pages: [page], oversized: false, bottomRowSpace: 0} : null;
}

function pack(doc, {inclusions, hotels, blocks, departures}, size, heroHeight, minimum, photoRow = null) {
  const staging = document.createElement("div");
  staging.className = "measuring";
  document.body.append(staging);
  const pages = [];
  let inclusionCursor = 0;
  let hotelCursor = 0;
  let cursor = 0;
  let flow = blocks;
  let oversized = false;

  function fillColumn(page, column, items, start, end, allowOversized) {
    let next = start;
    while (next < end) {
      const wasEmpty = !column.lastElementChild;
      const undo = appendPiece(column, items[next]);
      const section = column.lastElementChild;
      if (column.lastElementChild.classList.contains("tour-policies") && column.querySelector(".hotel-entry")) {
        undo();
        break;
      }
      if (!fits(column)) {
        if (wasEmpty && allowOversized) {
          // Preserve an oversized block in the preview while disabling print.
          oversized = true;
          page.style.height = Math.ceil(page.offsetHeight + column.scrollHeight - column.clientHeight + 4) + "px";
          next++;
        } else {
          undo();
        }
        break;
      }
      next++;
    }
    return next;
  }

  function fillHotels(page, column) {
    const wasEmpty = !column.lastElementChild;
    const entries = hotels.slice(hotelCursor);
    const undo = entries.map(entry => appendPiece(column, entry));
    if (fits(column)) return hotels.length;
    undo.reverse().forEach(remove => remove());
    // Only split the hotel list when it exceeds a whole continuation column.
    if (wasEmpty && pages.length > 1) {
      return fillColumn(page, column, hotels, hotelCursor, hotels.length, true);
    }
    return hotelCursor;
  }

  while (inclusionCursor < inclusions.length || hotelCursor < hotels.length || cursor < flow.length || pages.length < minimum) {
    const reserveHere = photoRow?.page === pages.length + 1;
    const page = createPage(doc, pages.length, reserveHere ? photoRow.size : size, heroHeight);
    pages.push(page);
    staging.append(page);
    const grid = page.querySelector(".columns");
    if (reserveHere) {
      grid.style.paddingBottom = photoRow.height + photoGap + "px";
    }
    const columns = [...page.querySelectorAll(".column")];
    // The reference material has its own column. The itinerary starts beside
    // it, and can use all three columns after the reference list is finished.
    const referenceColumn = columns[0];
    const hasReference = inclusionCursor < inclusions.length || hotelCursor < hotels.length;
    inclusionCursor = fillColumn(page, referenceColumn, inclusions, inclusionCursor, inclusions.length, true);
    if (inclusionCursor === inclusions.length && hotelCursor < hotels.length) {
      hotelCursor = fillHotels(page, referenceColumn);
    }
    if (pages.length === 1 && hasReference) {
      const details = columns[2].firstElementChild;
      if (details) {
        referenceColumn.append(details);
        if (!fits(referenceColumn)) columns[2].prepend(details);
      }
      if (departures) {
        const undo = appendPiece(referenceColumn, departures);
        if (fits(referenceColumn)) flow = flow.filter(block => block !== departures);
        else undo();
      }
    }
    const referenceContinues = inclusionCursor < inclusions.length || hotelCursor < hotels.length;
    const keepSidebar = hasReference && (pages.length === 1 || referenceContinues);
    const bodyColumns = keepSidebar ? columns.slice(1) : columns;
    const limit = Math.min(flow.length, cursor + Math.ceil((flow.length - cursor) / Math.max(1, minimum - pages.length + 1)));
    const firstEmpty = bodyColumns.find(column => !column.lastElementChild);
    for (const column of bodyColumns) {
      cursor = fillColumn(page, column, flow, cursor, limit, column === firstEmpty);
      if (pages.length > 1 &&
          [...column.querySelectorAll(":scope > .piece > h2")].some(heading => /^Day \d+\b/i.test(heading.textContent))) {
        // Keep the chronological entry point at the top of the column.
        const reference = column.querySelector(":scope > .summary");
        if (reference) column.append(reference);
      }
    }
  }
  pages.forEach(page => page.querySelector(".columns").style.removeProperty("padding-bottom"));
  const spaces = [...pages.at(-1).querySelectorAll(".column")].map(photoSpace).sort((a, b) => b - a);
  const bottomRowSpace = spaces[Math.max(0, Math.min(doc.gallery.length, 3) - 1)];
  staging.remove();
  return {pages, oversized, bottomRowSpace};
}

let photoSelection;
let cropDrag;
const cropFrame = $("crop-frame");
const cropImage = $("crop-preview");
const cropZoom = $("crop-zoom");
const defaultCrop = {zoom: 1, x: 50, y: 50};
let draftCrop = {...defaultCrop};

function applyPhotoCrop(image, {x, y, zoom} = defaultCrop) {
  const position = x + "% " + y + "%";
  image.style.objectPosition = position;
  image.style.transformOrigin = position;
  image.style.transform = "scale(" + zoom + ")";
}

function setCrop(crop) {
  draftCrop = {...crop};
  cropZoom.value = draftCrop.zoom;
  applyPhotoCrop(cropImage, draftCrop);
}

function setCropPreview(url) {
  if (url) cropImage.src = url;
  else cropImage.removeAttribute("src");
  $("apply-crop").disabled = !url;
}

function photoControl(index) {
  const doc = model;
  const button = document.createElement("button");
  button.type = "button";
  button.className = index === null ? "photo-control" : "photo-control photo piece";
  const label = index === null ? "Edit banner photo" : "Edit tour photo " + (index + 1);
  button.setAttribute("aria-label", label);
  button.title = label;
  const image = document.createElement("img");
  image.alt = "";
  const url = index === null ? model.heroOverride || photoUrl(model.hero) : model.gallery[index];
  if (url) image.src = url;
  applyPhotoCrop(image, model.crops.get(index));
  button.append(image);
  button.addEventListener("click", () => {
    const url = image.getAttribute("src") || "";
    selectTour(doc);
    photoSelection = {doc, index, image};
    $("photo-editor").style.setProperty("--crop-ratio", button.offsetWidth / button.offsetHeight);
    $("crop-status").textContent = "";
    setCrop(doc.crops.get(index) || defaultCrop);
    setCropPreview(url);
    $("photo-editor").showModal();
  });
  return button;
}

function panCrop(dx, dy) {
  if (!cropImage.naturalWidth || !cropImage.naturalHeight) return;
  const {width, height} = cropFrame.getBoundingClientRect();
  const scale = Math.max(width / cropImage.naturalWidth, height / cropImage.naturalHeight) * draftCrop.zoom;
  const overflowX = cropImage.naturalWidth * scale - width;
  const overflowY = cropImage.naturalHeight * scale - height;
  const shifted = (position, delta, overflow) =>
    overflow > 0.5 ? Math.max(0, Math.min(100, position - delta * 100 / overflow)) : position;
  draftCrop.x = shifted(draftCrop.x, dx, overflowX);
  draftCrop.y = shifted(draftCrop.y, dy, overflowY);
  applyPhotoCrop(cropImage, draftCrop);
}

cropZoom.addEventListener("input", () => {
  draftCrop.zoom = Number(cropZoom.value);
  applyPhotoCrop(cropImage, draftCrop);
});
cropFrame.addEventListener("pointerdown", event => {
  if (event.button !== 0 || cropDrag || !cropImage.naturalWidth) return;
  cropDrag = {id: event.pointerId, x: event.clientX, y: event.clientY};
  cropFrame.setPointerCapture(event.pointerId);
  cropFrame.classList.add("dragging");
});
cropFrame.addEventListener("pointermove", event => {
  if (cropDrag?.id !== event.pointerId) return;
  panCrop(event.clientX - cropDrag.x, event.clientY - cropDrag.y);
  cropDrag.x = event.clientX;
  cropDrag.y = event.clientY;
});
cropFrame.addEventListener("lostpointercapture", event => {
  if (cropDrag?.id !== event.pointerId) return;
  cropDrag = null;
  cropFrame.classList.remove("dragging");
});
cropFrame.addEventListener("keydown", event => {
  const step = event.shiftKey ? 20 : 5;
  const direction = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]}[event.key];
  if (!direction) return;
  event.preventDefault();
  panCrop(...direction);
});
$("reset-crop").addEventListener("click", () => setCrop(defaultCrop));
$("cancel-crop").addEventListener("click", () => $("photo-editor").close());
$("choose-photo").addEventListener("click", () => {
  $("replace-photo").value = "";
  $("replace-photo").click();
});
$("photo-editor").addEventListener("close", () => {
  if (photoSelection?.replacement?.startsWith("blob:")) URL.revokeObjectURL(photoSelection.replacement);
  photoSelection = null;
});
$("apply-crop").addEventListener("click", () => {
  const selection = photoSelection;
  if (!selection || selection.doc !== model) return;
  const {index, image, replacement} = selection;
  if (replacement) {
    const old = index === null ? model.heroOverride : model.gallery[index];
    if (index === null) model.heroOverride = replacement;
    else model.gallery[index] = replacement;
    image.src = replacement;
    selection.replacement = "";
    if (old?.startsWith("blob:")) URL.revokeObjectURL(old);
  }
  const crop = {...draftCrop};
  model.crops.set(index, crop);
  applyPhotoCrop(image, crop);
  $("photo-editor").close();
  saveProjects();
});

$("replace-photo").addEventListener("change", async event => {
  const selection = photoSelection;
  const file = event.target.files[0];
  if (!file || !selection || selection.doc !== model) return;
  let url;
  try { url = await new Promise((resolve, reject) => { const reader=new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error); reader.readAsDataURL(file); }); }
  catch { $('crop-status').textContent='This image could not be opened. Choose a different file.'; return; }
  if (selection !== photoSelection || selection.doc !== model || !$('photo-editor').open) return;
  const load = Symbol();
  selection.load = load;
  let accepted = false;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (selection !== photoSelection || selection.doc !== model || selection.load !== load || !$("photo-editor").open) return;
    if (selection.replacement?.startsWith("blob:")) URL.revokeObjectURL(selection.replacement);
    selection.replacement = url;
    accepted = true;
    setCrop(defaultCrop);
    setCropPreview(url);
    $("crop-status").textContent = "";
  } catch {
    if (selection === photoSelection && selection.doc === model) {
      $("crop-status").textContent = "This image could not be opened. Choose a different file.";
    }
  } finally {
    if (!accepted && url.startsWith("blob:")) URL.revokeObjectURL(url);
  }
});

function photoSpace(column) {
  const bounds = column.getBoundingClientRect();
  const content = column.lastElementChild?.getBoundingClientRect();
  return Math.floor(bounds.bottom - (content ? content.bottom + photoGap : bounds.top));
}

function fillPhotos(pages, gallery) {
  pages[0].querySelector(".hero").prepend(photoControl(null));
  if (pages.length === 1) return true;

  function placePhotos(column, photos) {
    const stack = document.createElement("div");
    stack.className = "column-photos";
    stack.style.gap = photoGap + "px";
    for (const {index, height} of photos) {
      const button = photoControl(index);
      button.style.height = height + "px";
      stack.append(button);
    }
    column.append(stack);
  }

  const lastColumns = [...pages.at(-1).querySelectorAll(".column")];
  const count = Math.min(gallery.length, 3);
  const selectedColumns = count === 3 ? lastColumns : lastColumns
    .map((column, index) => ({column, index, space: photoSpace(column)}))
    .sort((a, b) => b.space - a.space || Math.abs(a.index - 1) - Math.abs(b.index - 1))
    .slice(0, count).sort((a, b) => a.index - b.index).map(item => item.column);
  const rowHeight = Math.min(photoHeight, ...selectedColumns.map(photoSpace));
  const completeRow = rowHeight >= minPhotoHeight;
  selectedColumns.forEach((column, index) => {
    const height = completeRow ? rowHeight : Math.min(photoHeight, photoSpace(column));
    if (height >= minPhotoHeight) placePhotos(column, [{index, height}]);
  });

  let index = 3;
  for (const page of pages.slice(1, -1)) {
    for (const column of page.querySelectorAll(".column")) {
      let remaining = photoSpace(column);
      const photos = [];
      while (remaining >= minPhotoHeight && index < gallery.length) {
        const height = Math.min(photoHeight, remaining);
        photos.push({index: index++, height});
        remaining -= height + photoGap;
      }
      if (photos.length) placePhotos(column, photos);
    }
  }
  return completeRow;
}

function buildTourPages() {
  const blocks = documentPieces(model);
  const days = parseInt(value(model.row, 2), 10);
  const shortTour = model.short || (days > 0 && days <= 5);
  const minimum = shortTour ? 1 : 2;
  const maximum = mayUseThirdPage(model.row, model.itinerary.length) ? 3 : 2;
  const sizes = [[9, 3.1], [9, 2.9], [8.5, 3.1], [8, 2.9], [7.5, 2.8], [7, 2.65], [6.5, 2.5]];
  let layout;
  if (shortTour) {
    for (const [size, height] of [[9, 3.1], [9, 2.9], [8.5, 3.1], [8.5, 2.9], ...sizes.slice(3), [6.5, 2.3]]) {
      layout = shortEscapePage(model, blocks, size, height);
      if (layout) break;
    }
  }
  if (!layout) for (const [size, height] of sizes) {
    layout = pack(model, blocks, size, height, 1);
    if (layout.pages.length < minimum) layout = pack(model, blocks, size, height, minimum);
    if (!layout.oversized && layout.pages.length === minimum) break;
    if ((maximum === 3 && size === 8) || (shortTour && size === 7)) break;
  }
  if ((maximum === 3 || shortTour) && (layout.oversized || layout.pages.length > minimum)) {
    for (const [size, height] of sizes) {
      layout = pack(model, blocks, size, height, 1);
      if (!layout.oversized && layout.pages.length >= minimum && layout.pages.length <= maximum) break;
    }
  }
  if (layout.oversized || layout.pages.length > maximum) {
    return {pages: [], error: 'This tour does not fit in ' + maximum + ' pages. Shorten the content in the editor and update the preview.'};
  }
  if (layout.pages.length > 1 && model.gallery.length && layout.bottomRowSpace < photoHeight) {
    const total = layout.pages.length;
    const size = parseFloat(layout.pages[0].style.fontSize);
    const heroHeight = parseFloat(layout.pages[0].style.getPropertyValue("--hero-height"));
    for (let photoSize = size; photoSize >= 6.5 && layout.bottomRowSpace < photoHeight; photoSize -= .5) {
      for (const height of [photoHeight, minPhotoHeight]) {
        if (height <= layout.bottomRowSpace) continue;
        const candidate = pack(model, blocks, size, heroHeight, minimum, {page: total, height, size: photoSize});
        if (!candidate.oversized && candidate.pages.length === total && candidate.bottomRowSpace >= height) {
          layout = candidate;
          break;
        }
      }
    }
  }
  return {pages: layout.pages, oversized: layout.oversized};
}
function makeImageSheet(kind, image, project, imagePage) {
  const sheet=document.createElement('div'); sheet.className='print-sheet';
  const page=document.createElement('article'); page.className='page '+kind+'-page';
  page.id=kind==='import'?'image-page-'+imagePage.id:kind+'-page';
  if (image) { const photo=document.createElement('img'); photo.className='full-page-image'; photo.src=image; photo.alt=''; page.append(photo); }
  else { const empty=document.createElement('div'); empty.className=kind==='cover'?'cover-empty':'end-empty'; empty.textContent='Choose an image in Cover & pages'; page.append(empty); }
  if (kind==='cover' || kind==='end') {
    const edit=document.createElement('button'); edit.type='button'; edit.className='book-image-picker'; edit.setAttribute('aria-label',kind==='cover'?'Change cover image':'Change ending image');
    const label=document.createElement('span'); label.textContent='Change image'; edit.append(label); edit.addEventListener('click',()=>openBannerPicker(kind==='cover'?'cover':'ending')); page.append(edit);
  }
  if (kind==='cover') {
    const overlay=document.createElement('div'); overlay.className='cover-overlay';
    const logo=document.createElement('div'); logo.className='cover-logo-panel';
    const wordmark=document.createElement('img'); wordmark.src='assets/milezerotours-wordmark.png'; wordmark.alt='MileZeroTours'; logo.append(wordmark);
    const title=document.createElement('h1'); title.className='cover-title'; title.textContent=project.name;
    const dates=document.createElement('div'); dates.className='cover-dates'; dates.textContent=project.cover.dates || '';
    if (pageEditMode!=='off') {
      title.setAttribute('contenteditable','true'); title.setAttribute('aria-label','Project name on cover');
      const oldName=project.name;
      title.addEventListener('input',()=>{ project.name=title.textContent; projectMenu(); saveProjects('typing:cover-name'); });
      title.addEventListener('blur',()=>{ if (!project.name.trim()) { project.name=oldName; title.textContent=oldName; projectMenu(); saveProjects(); } });
      dates.setAttribute('contenteditable','true'); dates.setAttribute('aria-label','Cover date line');
      dates.addEventListener('input',()=>{ project.cover.dates=dates.textContent; $('cover-dates').value=project.cover.dates; saveProjects('typing:cover-dates'); });
    }
    overlay.append(logo,title,dates); page.append(overlay);
    const footer=document.createElement('div'); footer.className='cover-footer'; footer.textContent='Complimentary home pickup and return · Travel that starts and ends at your door! We take care of everything in between. · Page '; const number=document.createElement('span'); number.className='book-page-number'; footer.append(number); page.append(footer);
  }
  if (kind==='end') {
    const details=document.createElement('section'); details.className='end-contact';
    const heading=document.createElement('h2'); heading.className='end-heading'; heading.textContent='To book a tour or for more information please contact:';
    const card=document.createElement('div'); card.className='end-contact-card';
    const wordmark=document.createElement('img'); wordmark.src='assets/milezerotours-wordmark.png'; wordmark.alt='MileZeroTours';
    const lines=['Phone: (250) 590 0811','Toll Free: 1 844 590 0811','Email: info@MileZeroTours.com','Website: www.MileZeroTours.com','108-1175 Cook Street, Victoria BC V8V 4A1'];
    card.append(wordmark); for (const text of lines) { const line=document.createElement('p'); line.textContent=text; card.append(line); }
    const marks=document.createElement('div'); marks.className='end-marks';
    const licence=document.createElement('span'); licence.textContent='CPBC LIC#67275';
    const owned=document.createElement('span'); owned.textContent='Proud to be BC Owned and Operated';
    marks.append(licence,owned); details.append(heading,card,marks); page.append(details);
    const textNodes=[heading,...card.querySelectorAll('p'),licence,owned];
    textNodes.forEach((node,index)=>{
      if (typeof project.ending.texts?.[index]==='string') node.textContent=project.ending.texts[index];
      if (pageEditMode!=='off') { node.setAttribute('contenteditable','true'); node.addEventListener('input',()=>{ project.ending.texts=textNodes.map(item=>item.textContent); saveProjects('typing:ending:'+index); }); }
    });
  }
  if (kind==='import' || kind==='end') { const footer=document.createElement('div'); footer.className='image-page-footer'; footer.append('Page '); const number=document.createElement('span'); number.className='book-page-number'; footer.append(number); page.append(footer); }
  sheet.append(page); return sheet;
}
let pageEditMode='off';
function findSectionPosition(x,y,width,height,bounds,obstacles) {
  if (width>bounds.right-bounds.left || height>bounds.bottom-bounds.top) return null;
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const wantedX=clamp(x,bounds.left,bounds.right-width), wantedY=clamp(y,bounds.top,bounds.bottom-height);
  const xs=[wantedX,bounds.left,bounds.right-width], ys=[wantedY,bounds.top,bounds.bottom-height];
  for (const obstacle of obstacles) { xs.push(obstacle.left-width,obstacle.right); ys.push(obstacle.top-height,obstacle.bottom); }
  const near=(values,wanted,min,max)=>[...new Set(values.map(v=>clamp(v,min,max)).filter(v=>Math.abs(v-wanted)<=48))];
  let best=null;
  for (const left of near(xs,wantedX,bounds.left,bounds.right-width)) for (const top of near(ys,wantedY,bounds.top,bounds.bottom-height)) {
    const collides=obstacles.some(box=>left<box.right-.5 && left+width>box.left+.5 && top<box.bottom-.5 && top+height>box.top+.5);
    if (collides) continue;
    const distance=(left-wantedX)**2+(top-wantedY)**2;
    if (!best || distance<best.distance) best={left,top,distance};
  }
  return best?{x:best.left,y:best.top,width}:null;
}
function findFullPosition(x,y,width,height,bounds,obstacles) {
  if (width>bounds.right-bounds.left || height>bounds.bottom-bounds.top) return null;
  const left=Math.max(bounds.left,Math.min(bounds.right-width,x)), top=Math.max(bounds.top,Math.min(bounds.bottom-height,y));
  const collides=obstacles.some(box=>left<box.right-.5 && left+width>box.left+.5 && top<box.bottom-.5 && top+height>box.top+.5);
  return collides?null:{x:left,y:top,width};
}
function findSnapPosition(x,y,width,height,bounds,obstacles,columns) {
  if (width>bounds.right-bounds.left || height>bounds.bottom-bounds.top) return null;
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const wantedX=clamp(x,bounds.left,bounds.right-width), wantedY=clamp(y,bounds.top,bounds.bottom-height);
  const xs=[bounds.left,bounds.right-width], ys=[bounds.top,bounds.bottom-height,Math.round(wantedY/24)*24];
  for (const col of columns) { xs.push(col.left,col.right-width); ys.push(col.top,col.bottom-height); }
  for (const box of obstacles) { xs.push(box.left-width,box.right); ys.push(box.top-height,box.bottom); }
  const near=(values,wanted,min,max)=>[...new Set(values.map(v=>clamp(v,min,max)).filter(v=>Math.abs(v-wanted)<=120))];
  let best=null;
  for (const left of near(xs,wantedX,bounds.left,bounds.right-width)) for (const top of near(ys,wantedY,bounds.top,bounds.bottom-height)) {
    if (obstacles.some(box=>left<box.right-.5 && left+width>box.left+.5 && top<box.bottom-.5 && top+height>box.top+.5)) continue;
    const distance=(left-wantedX)**2+(top-wantedY)**2;
    if (!best || distance<best.distance) best={x:left,y:top,width,distance};
  }
  return best?{x:best.x,y:best.y,width}:null;
}
function pinSection(section,page,position) {
  if (section.parentElement!==page) {
    const rect=section.getBoundingClientRect(), scale=page.getBoundingClientRect().width/page.offsetWidth || 1;
    const slot=document.createElement('div'); slot.className='section-slot';
    slot.style.height=(rect.height/scale)+'px'; slot.style.marginBottom=getComputedStyle(section).marginBottom;
    section.replaceWith(slot); page.append(section);
  }
  section.classList.add('free-section');
  section.style.left=position.x+'px'; section.style.top=position.y+'px'; section.style.width=position.width+'px';
}
function sectionTextTargets(section) {
  return [...section.querySelectorAll('h2,p,li,dt,dd')].filter(el=>!el.parentElement.closest('h2,p,li,dt,dd'));
}
function applyPageEdits(tour,pages) {
  const edits=tour.pageEdits ||= {texts:{},placements:{}};
  edits.texts ||= {}; edits.placements ||= {}; edits.free ||= {};
  const occurrences=new Map();
  pages.forEach((page,pageIndex)=>{
    if (pageEditMode!=='off' && pageIndex===0) {
      const title=page.querySelector('.banner-title h1');
      if (title) {
        title.setAttribute('contenteditable','true'); title.setAttribute('aria-label','Tour title');
        title.addEventListener('input',()=>{ tour.title=title.textContent; if (model===tour) $('title').value=tour.title; pages.slice(1).forEach(other=>{ const running=other.querySelector('.running'); if (running) running.textContent=tour.title.toUpperCase(); }); renderPageList(); saveProjects('typing:title:'+tour.id); });
      }
    }
    const columns=[...page.querySelectorAll('.column')];
    for (const section of page.querySelectorAll('.column > .piece')) {
      const heading=section.querySelector('h2')?.textContent.trim() || section.textContent.trim().slice(0,60);
      const base=heading||'section', n=(occurrences.get(base)||0)+1; occurrences.set(base,n);
      const id=base+' #'+n; section.dataset.editSection=id;
      const saved=edits.texts[id];
      if (Array.isArray(saved)) sectionTextTargets(section).forEach((target,index)=>{ if (typeof saved[index]==='string') target.textContent=saved[index]; });
    }
    const placement=edits.placements[pageIndex];
    if (Array.isArray(placement)) {
      const sections=new Map([...page.querySelectorAll('.column > .piece')].map(section=>[section.dataset.editSection,section]));
      placement.forEach((ids,columnIndex)=>{ if (!Array.isArray(ids) || !columns[columnIndex]) return; for (const id of ids) { const section=sections.get(id); if (section) { columns[columnIndex].append(section); sections.delete(id); } } });
    }
    const editableSections=[...page.querySelectorAll('.column > .piece')];
    const free=edits.free[pageIndex] || {};
    for (const section of editableSections) {
      const position=free[section.dataset.editSection];
      if (position && ['x','y','width'].every(k=>Number.isFinite(position[k])) && position.width>0) pinSection(section,page,position);
    }
    if (pageEditMode==='off') return;
    let dragged=null, pointerOffset=null, dropPreview=null;
    function hideDropPreview() { if (dropPreview) { dropPreview.remove(); dropPreview=null; } }
    function findDrop(event) {
      const rect=page.getBoundingClientRect(), scale=rect.width/page.offsetWidth || 1;
      const box=dragged.getBoundingClientRect(), width=box.width/scale, height=box.height/scale;
      const toPage=el=>{ const r=el.getBoundingClientRect(); return {left:(r.left-rect.left)/scale,right:(r.right-rect.left)/scale,top:(r.top-rect.top)/scale,bottom:(r.bottom-rect.top)/scale}; };
      const obstacles=[...page.querySelectorAll('.piece,.column-photos,.hero,.running,footer')].filter(el=>el!==dragged && !dragged.contains(el)).map(toPage);
      const x=(event.clientX-rect.left)/scale-pointerOffset.x, y=(event.clientY-rect.top)/scale-pointerOffset.y;
      const bounds={left:4,top:4,right:page.offsetWidth-4,bottom:page.offsetHeight-4};
      const position=pageEditMode==='snap'?findSnapPosition(x,y,width,height,bounds,obstacles,columns.map(toPage)):findFullPosition(x,y,width,height,bounds,obstacles);
      return {position,width,height,x:Math.max(bounds.left,Math.min(bounds.right-width,x)),y:Math.max(bounds.top,Math.min(bounds.bottom-height,y))};
    }
    function showDropPreview(result) {
      if (!dropPreview) { dropPreview=document.createElement('div'); dropPreview.className='section-drop-preview'; dropPreview.setAttribute('aria-hidden','true'); page.append(dropPreview); }
      const pos=result.position || result;
      dropPreview.classList.toggle('invalid',!result.position);
      dropPreview.style.left=pos.x+'px'; dropPreview.style.top=pos.y+'px'; dropPreview.style.width=result.width+'px'; dropPreview.style.height=result.height+'px';
      dropPreview.textContent=result.position?(pageEditMode==='snap'?'Snap here':'Drop here'):'Not enough space';
    }
    page.addEventListener('dragover',event=>{
      if (!dragged) return; event.preventDefault(); event.dataTransfer.dropEffect='move'; page.classList.add('section-drop-page');
      showDropPreview(findDrop(event));
    });
    page.addEventListener('dragleave',event=>{ if (!page.contains(event.relatedTarget)) { page.classList.remove('section-drop-page'); hideDropPreview(); } });
    page.addEventListener('drop',event=>{
      if (!dragged) return; event.preventDefault(); page.classList.remove('section-drop-page');
      const {position}=findDrop(event); hideDropPreview();
      if (!position) { $('edit-status').textContent='There is not enough open space there. Move the section to a clear area on this page.'; dragged=null; return; }
      edits.free[pageIndex] ||= {}; edits.free[pageIndex][dragged.dataset.editSection]=position;
      pinSection(dragged,page,position); dragged=null; saveProjects(); checkEditedOverflow();
    });
    for (const section of editableSections) {
      const id=section.dataset.editSection, handle=document.createElement('button');
      handle.type='button'; handle.className='section-drag-handle'; handle.draggable=true; handle.textContent='↕ Move'; handle.setAttribute('aria-label','Drag section '+id);
      handle.addEventListener('dragstart',event=>{ const rect=section.getBoundingClientRect(), scale=page.getBoundingClientRect().width/page.offsetWidth || 1; dragged=section; pointerOffset={x:(event.clientX-rect.left)/scale,y:(event.clientY-rect.top)/scale}; event.dataTransfer.effectAllowed='move'; event.dataTransfer.setData('text/plain',id); });
      handle.addEventListener('dragend',()=>{ dragged=null; hideDropPreview(); page.classList.remove('section-drop-page'); });
      section.prepend(handle);
      for (const target of sectionTextTargets(section)) {
        target.setAttribute('contenteditable','true'); target.setAttribute('spellcheck','true');
        target.addEventListener('paste',event=>{ event.preventDefault(); const text=event.clipboardData?.getData('text/plain') || ''; const selection=window.getSelection(); if (!selection || !selection.rangeCount) return; const range=selection.getRangeAt(0); if (!target.contains(range.commonAncestorContainer)) return; range.deleteContents(); const node=document.createTextNode(text); range.insertNode(node); range.setStartAfter(node); range.collapse(true); selection.removeAllRanges(); selection.addRange(range); target.dispatchEvent(new Event('input',{bubbles:true})); });
        target.addEventListener('input',()=>{ edits.texts[id]=sectionTextTargets(section).map(el=>el.textContent); saveProjects('typing:'+tour.id+':'+id); checkEditedOverflow(); });
      }
    }
  });
}
function checkEditedOverflow() {
  const preview=$('preview');
  const columnOverflow=[...preview.querySelectorAll('.column')].some(column=>[...column.children].filter(el=>el.classList.contains('piece')).some(el=>el.getBoundingClientRect().bottom>column.getBoundingClientRect().bottom+.5));
  const freeOverflow=[...preview.querySelectorAll('.free-section')].some(section=>{
    const page=section.closest('.page'), box=section.getBoundingClientRect(), boundary=page.getBoundingClientRect();
    if (box.left<boundary.left-.5 || box.top<boundary.top-.5 || box.right>boundary.right+.5 || box.bottom>boundary.bottom+.5) return true;
    return [...page.querySelectorAll('.piece,.column-photos,.hero,.running,footer')].filter(el=>el!==section && !section.contains(el)).some(el=>{ const r=el.getBoundingClientRect(); return box.left<r.right-.5 && box.right>r.left+.5 && box.top<r.bottom-.5 && box.bottom>r.top+.5; });
  });
  const overflow=columnOverflow || freeOverflow;
  $('print').disabled=preview.dataset.basePrintDisabled==='true' || overflow;
  const status=$('edit-status'); status.textContent=overflow?'A section overlaps other content or extends beyond its page. Move it or shorten the text before printing.':'';
}
function renderProject() {
  const project=currentProject(); if (!project) return;
  prepareProject(project);
  const selected=model, groups=new Map(), warnings=[];
  const preview=$('preview'), wasTwoPage=preview.classList.contains('two-page-view');
  if (wasTwoPage) preview.classList.remove('two-page-view'); // Measure and lay out each tour at print size.
  preview.replaceChildren();
  for (const tour of project.tours) {
    model=tour;
    const result=buildTourPages();
    if (result.error) { warnings.push(tour.title + ': ' + result.error); groups.set('tour:'+tour.id,[]); continue; }
    const sheets=result.pages.map((page,index)=>{
      const sheet=document.createElement('div'); sheet.className='print-sheet';
      page.id='page-'+tour.id+'-'+index; sheet.append(page); $('preview').append(sheet); return sheet;
    });
    if (!fillPhotos(result.pages,tour.gallery)) warnings.push(tour.title+': not enough room for a full photo row.');
    applyPageEdits(tour,result.pages);
    if (tour.photoError) warnings.push(tour.title+': tour photos could not be loaded.');
    groups.set('tour:'+tour.id,sheets);
  }
  model=selected;
  for (const image of project.imagePages) groups.set('image:'+image.id,[makeImageSheet('import',image.image,project,image)]);
  project.blockOrder=project.blockOrder.filter(id=>groups.has(id));
  $('preview').replaceChildren(makeImageSheet('cover',project.cover.image,project));
  for (const id of project.blockOrder) for (const sheet of groups.get(id)) $('preview').append(sheet);
  $('preview').append(makeImageSheet('end',project.ending.image,project));
  $('preview').querySelectorAll('.print-sheet').forEach((sheet,index)=>{ const number=sheet.querySelector('.book-page-number'); if (number) number.textContent=String(index+1); });
  const count=2+[...groups.values()].reduce((sum,group)=>sum+group.length,0);
  $('count').textContent=count+' '+(count===1?'page':'pages');
  $('print').disabled=warnings.some(w=>w.includes('does not fit')) || !project.cover.image || !project.ending.image;
  preview.dataset.basePrintDisabled=String($('print').disabled);
  if (!project.cover.image || !project.ending.image) warnings.push('Choose cover and ending images before printing.');
  $('status').textContent=warnings.join(' · ');
  if (wasTwoPage) { preview.classList.add('two-page-view'); updateSpreadScale(); }
  checkEditedOverflow();
  renderPageList();
}
function renderPageList() {
  const project=currentProject(), list=$('page-list'); list.replaceChildren(); if (!project) return;
  function fixed(label,id) { const entry=document.createElement('div'); entry.className='page-item fixed-page'; const button=document.createElement('button'); button.type='button'; button.className='page-select'; button.textContent=label; button.addEventListener('click',()=>document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'})); entry.append(button); list.append(entry); }
  fixed('Cover','cover-page');
  let dragging=null;
  function move(from,to) {
    if (from<0 || to<0 || from>=project.blockOrder.length || to>=project.blockOrder.length || from===to) return;
    const [id]=project.blockOrder.splice(from,1); project.blockOrder.splice(to,0,id); renderProject(); saveProjects();
  }
  project.blockOrder.forEach((id,index)=>{
    const isTour=id.startsWith('tour:'), entity=isTour?project.tours.find(t=>t.id===id.slice(5)):project.imagePages.find(p=>p.id===id.slice(6));
    if (!entity) return;
    const item=document.createElement('div'); item.className='page-item'; item.draggable=true;
    const select=document.createElement('button'); select.type='button'; select.className='page-select'; select.textContent=isTour?entity.title:'Image: '+entity.name;
    if (isTour) select.setAttribute('aria-current',String(model===entity));
    select.addEventListener('click',()=>{ if (isTour) selectTour(entity); document.getElementById(isTour?'page-'+entity.id+'-0':'image-page-'+entity.id)?.scrollIntoView({behavior:'smooth',block:'start'}); });
    const actions=document.createElement('div'); actions.className='page-actions';
    for (const [symbol,offset,label] of [['↑',-1,'Move up'],['↓',1,'Move down']]) {
      const button=document.createElement('button'); button.type='button'; button.textContent=symbol; button.title=label; button.setAttribute('aria-label',label+' '+(isTour?entity.title:entity.name)); button.disabled=index+offset<0 || index+offset>=project.blockOrder.length;
      button.addEventListener('click',()=>move(index,index+offset)); actions.append(button);
    }
    if (!isTour) { const remove=document.createElement('button'); remove.type='button'; remove.textContent='×'; remove.title='Remove image page'; remove.setAttribute('aria-label','Remove image page '+entity.name); remove.addEventListener('click',()=>{ if (!confirm('Remove this image page?')) return; project.imagePages=project.imagePages.filter(page=>page!==entity); project.blockOrder=project.blockOrder.filter(block=>block!==id); renderProject(); saveProjects(); }); actions.append(remove); }
    item.addEventListener('dragstart',event=>{ dragging=id; event.dataTransfer.effectAllowed='move'; event.dataTransfer.setData('text/plain',id); item.classList.add('dragging'); });
    item.addEventListener('dragend',()=>{ dragging=null; list.querySelectorAll('.drop-target,.dragging').forEach(el=>el.classList.remove('drop-target','dragging')); });
    item.addEventListener('dragover',event=>{ event.preventDefault(); item.classList.add('drop-target'); });
    item.addEventListener('dragleave',()=>item.classList.remove('drop-target'));
    item.addEventListener('drop',event=>{ event.preventDefault(); item.classList.remove('drop-target'); const dragged=dragging||event.dataTransfer.getData('text/plain'); move(project.blockOrder.indexOf(dragged),index); });
    item.append(select,actions); list.append(item);
  });
  fixed('Ending page','end-page');
}

function resolveTour(query) {
  const target = key(query);
  const exact = rows.find(row => key(value(row, 0)) === target);
  if (exact) return exact;
  const named = rows.filter(row => key(value(row, 1)) === target);
  if (named.length === 1) return named[0];
  if (named.length > 1) throw new Error("This tour has multiple departures. Select a tour code from the list.");
  throw new Error("Tour not found. Choose a tour code or enter its full name.");
}

async function makeTourDocument(row) {
  const doc={row, title:value(row,1), short:isTrue(value(row,27)), itinerary:itineraryText(value(row,22)), included:inclusionText(value(row,23)), hotels:sheetText(value(row,24)), notes:noteText(value(row,36)), departures:siblingsFor(row)};
  const photos=await tourPhotos(row).catch(()=>({hero:'',banner:'',gallery:[],photoError:true}));
  return {...doc,...photos,id:makeId(),crops:new Map()};
}
async function loadTour(query) {
  const request = ++requestNumber;
  $("status").textContent = "Loading tour details and photos…";
  try {
    const row = resolveTour(query);
    const doc=await makeTourDocument(row);
    if (request !== requestNumber) return;
    model=doc;
    const project=currentProject(); project.tours.push(model); project.selectedId=model.id; project.blockOrder.push('tour:'+model.id);
    for (const target of ['cover','ending']) if (!project[target].image && availableTourImages(project).length) chooseRandomBookImage(project,target);
    $('tour').value = ''; showEditor(); renderProject(); saveProjects();

  } catch (error) {
    if (request === requestNumber) $("status").textContent = error.message;
  }
}

async function loadIndex() {
  $("status").textContent = "Loading tours…";
  const data = await getJson(api + "/sheets/A1:AN1000");
  rows = (data.values || []).slice(1).filter(row => value(row, 0) && value(row, 1));
  if (!rows.length) throw new Error("The tour sheet contained no departures.");
  $("tour-options").replaceChildren(...rows.map(row => {
    const option = document.createElement("option");
    option.value = value(row, 0);
    option.label = [value(row, 1), value(row, 5)].filter(Boolean).join(" · ");
    return option;
  }));
  $("status").textContent = "";
}

let indexRequest;
async function loadSelection(query) {
  try {
    indexRequest ||= loadIndex().catch(error => { indexRequest = null; throw error; });
    await indexRequest;
    if (query) await loadTour(query);
  } catch (error) {
    $("status").textContent = error.message + " Use Load tour to try again.";
  }
}

$("tour-form").addEventListener("submit", event => {
  event.preventDefault();
  loadSelection($("tour").value);
});
let editTimer;
$('editor').addEventListener('input',event=>{
  if (!model || !fields.includes(event.target.id)) return;
  const field=event.target.id;
  if (field==='hero' && model.hero!==event.target.value && model.heroOverride) {
    if (model.heroOverride.startsWith('blob:')) URL.revokeObjectURL(model.heroOverride);
    model.heroOverride=''; model.crops.delete(null);
  }
  model[field]=event.target.value;
  clearTimeout(editTimer);
  saveProjects('typing:editor:'+model.id+':'+field);
  editTimer=setTimeout(()=>{ if (currentProject()) { renderProject(); saveProjects(); } },600);
});
$("update").addEventListener("click", () => {
  if ($("hero").value.trim() !== model.hero) {
    if (model.heroOverride?.startsWith("blob:")) URL.revokeObjectURL(model.heroOverride);
    model.heroOverride = "";
    model.crops.delete(null);
  }
  fields.forEach(field => { model[field] = $(field).value.trim(); });
  model.title ||= value(model.row, 1);
  renderProject(); saveProjects();
});
$('remove-tour').addEventListener('click',()=>{
  if (!model || !confirm('Remove "'+model.title+'" and its pages from this project?')) return;
  const project=currentProject(), removed=model;
  project.tours=project.tours.filter(tour=>tour!==removed);
  project.order=project.order.filter(id=>!id.startsWith(removed.id+':'));
  project.blockOrder=project.blockOrder.filter(id=>id!=='tour:'+removed.id);
  model=project.tours[0]; project.selectedId=model?.id || null;
  showEditor(); renderProject(); saveProjects();
});
$('edit-mode').addEventListener('click',()=>{
  pageEditMode=pageEditMode==='off'?'snap':pageEditMode==='snap'?'full':'off';
  const label=pageEditMode==='off'?'Off':pageEditMode==='snap'?'Snap':'Full';
  const next=pageEditMode==='off'?'Snap':pageEditMode==='snap'?'Full':'Off';
  $('edit-mode').textContent='Edit: '+label;
  $('edit-mode').setAttribute('aria-label','Editing mode: '+label+'. Click for '+next+' mode.');
  $('preview').classList.toggle('edit-active',pageEditMode!=='off'); renderProject();
});
const previewViewButton=$('preview-view');
let twoPageView=false;
try { twoPageView=localStorage.getItem('db3-preview-view')==='two'; } catch { /* Use single-page view. */ }
function updateSpreadScale() {
  if (!twoPageView) return;
  const shell=document.querySelector('.preview-shell');
  const style=getComputedStyle(shell);
  const width=shell.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
  if (width<=0) return;
  const sheetWidth=8.5*96+($('print-bleed').checked ? .25*96 : 0);
  const scale=Math.min(1,Math.max(.1,(width-24)/(2*sheetWidth)));
  $('preview').style.setProperty('--spread-scale',String(scale));
}
if (typeof ResizeObserver!=='undefined') new ResizeObserver(updateSpreadScale).observe(document.querySelector('.preview-shell'));
else window.addEventListener('resize',updateSpreadScale);
function updatePreviewView() {
  $('preview').classList.toggle('two-page-view',twoPageView);
  updateSpreadScale();
  previewViewButton.textContent=twoPageView?'View: 2 pages':'View: 1 page';
  previewViewButton.setAttribute('aria-pressed',String(twoPageView));
  previewViewButton.setAttribute('aria-label',twoPageView?'Switch to one-page view':'Switch to two-page view');
}
previewViewButton.addEventListener('click',()=>{
  twoPageView=!twoPageView; updatePreviewView();
  try { localStorage.setItem('db3-preview-view',twoPageView?'two':'one'); } catch { /* Keep this session’s view. */ }
});
updatePreviewView();
$("print-bleed").addEventListener("change", event => {
  document.body.classList.toggle("with-bleed", event.target.checked);
  updateSpreadScale();
});
document.body.classList.toggle("with-bleed", $("print-bleed").checked);
$("print").addEventListener("click", async () => {
  $("print").disabled = true;
  const photos = [...$("preview").querySelectorAll("img")];
  let timer;
  try {
    await Promise.race([
      Promise.allSettled(photos.map(image => image.decode())),
      new Promise(resolve => { timer = setTimeout(resolve, 5000); })
    ]);
    window.print();
  } finally {
    clearTimeout(timer);
    $("print").disabled = false;
  }
});

const tour = new URLSearchParams(location.search).get("tour");
if (tour) $("tour").value = tour;
restoreProjects().then(() => {
  if (!tour || !currentProject()) { loadSelection(null); return; }
  $("project-chooser").hidden=true; $("project-workspace").hidden=false; renderProject();
  const existing=tour && currentProject().tours.find(doc=>key(value(doc.row,0))===key(tour));
  if (existing) { selectTour(existing); loadSelection(null); }
  else loadSelection(tour);
});
