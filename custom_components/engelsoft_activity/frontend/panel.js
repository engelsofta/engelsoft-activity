import { activityLanguage, activityLocale, activityTranslator, activityNumber } from "./localization.js?v=1.4.1";
import {escapeHTML as esc,timestamp,mergeEvents,eventKey,category,eventAppearance,eventImportance,previousStates,eventCause,filterEvents,histogram,topEntities,domainOf,conciseEventLabel} from './model.js?v=1.4.1';
import {updateDOM} from './dom-update.js?v=1.4.1';
import './history-chart.js?v=1.4.1';
const panelCache=new WeakMap();
const DOMAIN_LABELS={switch:'Schalter',light:'Licht',sensor:'Sensoren',binary_sensor:'Binäre Sensoren',cover:'Rollläden',climate:'Heizung / Klima',media_player:'Mediengeräte',automation:'Automationen',script:'Skripte',scene:'Szenen',input_boolean:'Schalt-Helfer',button:'Taster',input_button:'Taster-Helfer',lock:'Schlösser',fan:'Lüfter',person:'Personen',device_tracker:'Anwesenheit',weather:'Wetter',event:'Ereignisse',number:'Zahlenwerte',select:'Auswahlwerte',vacuum:'Staubsauger'};
const SOURCE_LABELS={mqtt:'MQTT',matter:'Matter',zha:'Zigbee · ZHA',zwave_js:'Z-Wave',hue:'Hue',shelly:'Shelly',reolink:'Reolink',homekit_controller:'HomeKit',esphome:'ESPHome'};
const assets=new URL('.',import.meta.url).href;
const icon=name=>`<ha-icon icon="${esc(name)}" aria-hidden="true"></ha-icon>`;
const icons={light:'mdi:lightbulb-outline',switch:'mdi:power-socket-eu',binary_sensor:'mdi:motion-sensor',sensor:'mdi:chart-line',automation:'mdi:robot-outline',script:'mdi:script-text-outline',climate:'mdi:thermostat',cover:'mdi:window-shutter',media_player:'mdi:speaker',person:'mdi:account-outline',scene:'mdi:palette-outline'};
class ActivityPanel extends HTMLElement {
  get locale() { return activityLocale(this._hass); }
  get translate() { return activityTranslator(this.locale); }
  get hour12() {
    const format = this._hass?.locale?.time_format;
    return format === '12' ? true : format === '24' ? false : undefined;
  }
  number(value) { return activityNumber(this.locale, value); }

  constructor(){
    super();this.attachShadow({mode:'open'});this.events=[];this.reg={};this.devices={};this.areas={};this.entries={};this.filtersOpen=false;this.pickerQueries={};this.connected=false;this.generation=0;this.hours=1;this.anchor=null;this.live=true;this.loading=false;this.error='';this.registryWarning='';this.limit=100;this.view='timeline';
    this.filters={query:'',kind:'all',area:[],domain:[],integration:[],entity:[],cause:[],favoritesOnly:false,hideMuted:true,favorites:[],muted:[],bucket:null};
    this.chartIds=new Set();this.overviewHidden=false;this.preferencesReady=false;this.preferencesSaving=false;this.preferencesError='';
    this.shadowRoot.addEventListener('activity-chart-selection',e=>this.updateChartSelection(e.detail));
    this.shadowRoot.addEventListener('click',e=>void this.click(e));
    this.shadowRoot.addEventListener('input',e=>{if(e.target.dataset.pickerSearch){this.pickerQueries[e.target.dataset.pickerSearch]=e.target.value;this.render();return;}if(e.target.dataset.search!==undefined){this.filters.query=e.target.value;this.limit=100;this.render();}});
    this.shadowRoot.addEventListener('change',e=>void this.change(e));
    this.shadowRoot.addEventListener('pointerdown',e=>{for(const menu of this.shadowRoot.querySelectorAll('details[open]'))if(!menu.contains(e.target))menu.open=false;});
    this.shadowRoot.addEventListener('keydown',e=>{if(e.key==='Escape'){const menu=e.target.closest('details[open]')||this.shadowRoot.querySelector('details[open]');if(menu){menu.open=false;menu.querySelector('summary')?.focus();e.preventDefault();e.stopPropagation();}}});
    this.onReady=()=>{void this.loadPreferences();void this.load();};this.onDisconnected=()=>{this.offline=true;this.render();};
  }
  set hass(value){const old=this._hass;this._hass=value;if(this.connected){if(!old){this.restore();void this.initialize();}else if(old.connection!==value.connection){this.unbind(old.connection);this.bind();void this.initialize();}else if((old.themes!==value.themes||activityLocale(old)!==this.locale||old.config?.time_zone!==value.config?.time_zone||old.locale?.time_format!==value.locale?.time_format))this.render();}}
  get hass(){return this._hass;}
  connectedCallback(){this.connected=true;this.render();if(this._hass){this.restore();void this.initialize();}}
  disconnectedCallback(){this.connected=false;this.generation++;this.stop();this.unbind(this._hass?.connection);clearTimeout(this.renderTimer);this.renderTimer=null;}
  bind(){this.unbind(this._hass?.connection);this._hass.connection.addEventListener('ready',this.onReady);this._hass.connection.addEventListener('disconnected',this.onDisconnected);}
  unbind(c){c?.removeEventListener('ready',this.onReady);c?.removeEventListener('disconnected',this.onDisconnected);}
  storageKey(){return `engelsoft-activity:${this._hass?.user?.id||'local'}`;}
  restore(){try{const p=JSON.parse(localStorage.getItem(this.storageKey())||'{}');for(const key of ['favorites','muted'])if(Array.isArray(p[key]))this.filters[key]=p[key].filter(v=>typeof v==='string');}catch{/* Storage may be disabled. */}}
  save(){try{localStorage.setItem(this.storageKey(),JSON.stringify({favorites:this.filters.favorites,muted:this.filters.muted}));}catch{/* Preferences remain available in this session. */}}
  async initialize(){this.bind();void this.loadPreferences();void this.loadRegistry();await this.load();}
  async loadPreferences(){
    this.preferencesReady=false;this.preferencesError='';this.render();
    try{const p=await this._hass.callWS({type:'engelsoft_activity/preferences/get'});this.overviewHidden=p.overview_hidden===true;this.preferencesReady=true;}
    catch{this.preferencesError='Die Anzeigeeinstellung konnte nicht geladen werden. Bitte erneut versuchen.';}
    this.render();
  }
  async toggleOverview(){
    if(!this.preferencesReady||this.preferencesSaving)return;
    this.preferencesSaving=true;this.preferencesError='';this.render();
    try{const p=await this._hass.callWS({type:'engelsoft_activity/preferences/set',overview_hidden:!this.overviewHidden});this.overviewHidden=p.overview_hidden===true;}
    catch{this.preferencesError='Die Anzeigeeinstellung konnte nicht gespeichert werden. Bitte erneut versuchen.';}
    finally{this.preferencesSaving=false;this.render();}
  }
  async loadRegistry(){
    const specs=[['config/entity_registry/list','reg','entity_id'],['config/device_registry/list','devices','id'],['config/area_registry/list','areas','area_id'],['config_entries/get','entries','entry_id']];
    const results=await Promise.allSettled(specs.map(([type])=>this._hass.callWS({type})));
    if(!this.connected)return;
    results.forEach((r,i)=>{if(r.status==='fulfilled'&&Array.isArray(r.value))this[specs[i][1]]=Object.fromEntries(r.value.map(v=>[v[specs[i][2]],v]));});
    this.registryWarning=results.some(r=>r.status==='rejected');this.render();
  }
  stop(){if(this.unsubscribe){const fn=this.unsubscribe;this.unsubscribe=null;void Promise.resolve().then(fn).catch(()=>{});}}
  now(){return this.serverClock?this.serverClock.time+(performance.now()-this.serverClock.at):Date.now();}
  async syncClock(){if(typeof this._hass?.fetchWithAuth!=='function')return;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3000);try{const response=await this._hass.fetchWithAuth('/api/',{cache:'no-store',signal:controller.signal});const time=Date.parse(response.headers.get('Date'));if(response.ok&&Number.isFinite(time))this.serverClock={time:time-2000,at:performance.now()};}catch{/* Keep history available even if clock discovery is unavailable. */}finally{clearTimeout(timer);}}
  async load(clockRetry=false){
    const t = this.translate;
    if(!this.connected||!this._hass)return;
    const generation=++this.generation;this.stop();this.loading=true;this.error='';this.offline=false;this.limit=100;this.historyLoading=false;
    this.render();await this.syncClock();if(generation!==this.generation||!this.connected)return;
    this.end=this.anchor??this.now();this.start=this.end-this.hours*3600000;this.filters.bucket=null;
    this.events=mergeEvents([],this.events,this.start,this.end);
    const cache=this.live&&!this.anchor?panelCache.get(this._hass.connection):null;
    if(cache?.user===this.storageKey()&&Date.now()-cache.saved<120000){this.events=mergeEvents(this.events,cache.events,this.start,this.end);}
    this.render();
    try{
      if(this.live&&!this.anchor){
        // A finite snapshot owns loading; the indefinite live stream never does.
        const snapshotStart=this.start,snapshotEnd=this.end;
        const backfill=async()=>{
          let end=snapshotEnd,first=true;
          try{while(end>snapshotStart&&generation===this.generation&&this.connected){
            const start=Math.max(snapshotStart,end-(first?15*60000:3600000));
            const batch=await this.requestEvents(start,end);
            if(generation!==this.generation||!this.connected)return;
            this.events=mergeEvents(this.events,batch||[],this.start,this.end);this.remember();this.scheduleRender();end=start;first=false;
          }}catch(e){if(generation===this.generation&&this.connected)this.error=this.translate('Aktivitäten konnten nicht vollständig geladen werden.')+' '+(e.message||'');}
          finally{if(generation===this.generation&&this.connected){this.loading=false;this.scheduleRender();}}
        };
        const subscription=this._hass.connection.subscribeMessage(message=>{
          if(generation!==this.generation||!this.connected)return;
          const now=this.now();this.end=now;this.start=now-this.hours*3600000;
          this.events=mergeEvents(this.events,message.events||[],this.start,this.end);
          this.remember();this.scheduleRender();
        },{type:'logbook/event_stream',start_time:new Date(clockRetry?snapshotStart:snapshotEnd-60000).toISOString()},{resubscribe:false});
        void backfill();
        try{const unsub=await subscription;if(generation!==this.generation||!this.connected)void Promise.resolve().then(unsub).catch(()=>{});else this.unsubscribe=unsub;}
        catch(e){if(generation===this.generation&&this.connected){if(!clockRetry&&(e.code==='invalid_start_time'||/invalid start_time/i.test(e.message||''))){await this.load(true);return;}this.offline=true;this.error=this.translate('Live-Verbindung nicht verfügbar.')+' '+(e.message||'');this.scheduleRender();}}
      }else{
        // Show the newest slice first, including paused and historical windows.
        let end=this.end,first=true;
        while(end>this.start){
          const start=Math.max(this.start,end-(first?15*60000:3600000));
          const events=await this.requestEvents(start,end);
          if(generation!==this.generation||!this.connected)return;
          this.events=mergeEvents(this.events,events||[],this.start,this.end);
          end=start;first=false;this.loading=end>this.start;this.render();
        }
      }
    }catch(e){if(generation===this.generation&&this.connected){this.loading=false;this.error=e.message||this.translate("Aktivitäten konnten nicht geladen werden.");this.render();}}
  }
  async requestEvents(start,end){const t=this.translate;let timer;try{return await Promise.race([this._hass.callWS({type:'logbook/get_events',start_time:new Date(start).toISOString(),end_time:new Date(end).toISOString()}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(t("Home Assistant antwortet nicht rechtzeitig. Bitte erneut laden."))),30000);})]);}finally{clearTimeout(timer);}}
  remember(){if(this.live&&!this.anchor)panelCache.set(this._hass.connection,{user:this.storageKey(),hours:this.hours,events:this.events,saved:Date.now()});}
  scheduleRender(){if(this.renderTimer)return;this.renderTimer=setTimeout(()=>{this.renderTimer=null;if(this.connected)this.render();},80);}
  meta(e){const t=this.translate;const cached=this.metaCache?.get(e);if(cached)return cached;const id=e.entity_id,r=this.reg[id],device=this.devices[r?.device_id],areaId=r?.area_id||device?.area_id||'',s=this._hass?.states?.[id];const result={entity:s,cause:eventCause(e,this.people),name:s?.attributes?.friendly_name||e.name||id||e.domain||t("Ereignis"),areaId,area:this.areas[areaId]?.name||t("Ohne Raum"),integration:r?.platform||this.entries[r?.config_entry_id]?.domain||e.domain||domainOf(e),icon:e.icon||s?.attributes?.icon||icons[domainOf(e)]||'mdi:timeline-text-outline'};this.metaCache?.set(e,result);return result;}
  stateLabel(e){const t=this.translate;if(e.message)return e.message;const s=this._hass?.states?.[e.entity_id];if(s&&e.state!==undefined&&this._hass.formatEntityState){try{return this._hass.formatEntityState({...s,state:e.state},e.state);}catch{/* Raw fallback below. */}}return ({on:t("Ein"),off:t("Aus"),unavailable:t("Nicht verfügbar"),unknown:t("Unbekannt"),home:t("Zuhause"),not_home:t("Abwesend"),open:t("Offen"),closed:t("Geschlossen")})[e.state]??e.state??t("Ausgeführt");}
  transitionParts(e){
    const previous=this.previous?.get(e);
    return {
      from:previous===undefined?'':this.stateLabel({...e,state:previous,message:undefined})+' → ',
      to:conciseEventLabel(e,this.stateLabel(e),this.translate),
    };
  }
  transitionLabel(e){const {from,to}=this.transitionParts(e);return from+to;}
  formatter(kind){const zone=this._hass?.config?.time_zone||'Europe/Berlin';if(this.formatZone!==zone||this.formatLocale!==this.locale||this.formatHour12!==this.hour12){this.formatZone=zone;this.formatLocale=this.locale;this.formatHour12=this.hour12;this.formatters={};}return this.formatters[kind]??=new Intl.DateTimeFormat(this.locale,{timeZone:zone,...(kind==='date'?{weekday:'short',day:'2-digit',month:'short'}:{hour12:this.hour12,hour:'2-digit',minute:'2-digit',...(kind==='seconds'?{second:'2-digit'}:{})})});}
  time(t,seconds=false){return this.formatter(seconds?'seconds':'time').format(t);}
  date(t){return this.formatter('date').format(t);}
  filtered(extra={}){return filterEvents(this.events,{...this.filters,...extra},e=>this.meta(e),this.locale);}
  reset(){Object.assign(this.filters,{query:'',kind:'all',area:[],domain:[],integration:[],entity:[],cause:[],favoritesOnly:false,hideMuted:true,bucket:null});this.limit=100;}
  chartLabel(){const t=this.translate;return `Charts · ${this.number(this.chartIds.size)} ${this.chartIds.size===1?t("Entität ausgewählt"):t("Entitäten ausgewählt")}`;}
  updateChartSelection(ids){
    if(ids.length===this.chartIds.size&&ids.every(id=>this.chartIds.has(id)))return;
    this.chartIds=new Set(ids);
    const button=this.shadowRoot.querySelector('.chart-nav');
    if(button){
      button.querySelector('.chart-count').textContent=this.chartIds.size;
      button.setAttribute('aria-label',this.chartLabel());
      button.title=this.chartLabel();
    }
    this.scheduleRender();
  }
  async change(e){const t=e.target;if(t.dataset.multi){const key=t.dataset.multi,current=this.filters[key];this.filters[key]=t.checked?[...current.filter(v=>v!==t.value),t.value]:current.filter(v=>v!==t.value);this.limit=100;this.render();return;}if(t.dataset.filter){this.filters[t.dataset.filter]=t.value;this.limit=100;this.render();}if(t.dataset.hours!==undefined){this.hours=Number(t.value);await this.load();}}
  async click(e){const b=e.target.closest('button[data-action]');if(!b||b.disabled)return;const a=b.dataset.action,id=b.dataset.entity;
    if(a==='menu')this.dispatchEvent(new Event('hass-toggle-menu',{bubbles:true,composed:true}));
    if(a==='refresh')await this.load();
    if(a==='toggle-overview')await this.toggleOverview();
    if(a==='retry-preferences')await this.loadPreferences();
    if(a==='toggle-filters'){this.filtersOpen=!this.filtersOpen;this.render();}
    if(a==='remove-chip'){const key=b.dataset.filterKey,value=b.dataset.value;if(Array.isArray(this.filters[key]))this.filters[key]=this.filters[key].filter(v=>v!==value);else if(key==='query')this.filters.query='';else if(key==='kind')this.filters.kind='all';else if(key==='bucket')this.filters.bucket=null;else if(key==='favoritesOnly')this.filters.favoritesOnly=false;else if(key==='hideMuted')this.filters.hideMuted=false;this.limit=100;this.render();}
    if(a==='live'){this.anchor=null;this.live=!this.live;await this.load();}
    if(a==='previous'||a==='next'){this.anchor=Math.min(Date.now(),(this.anchor??this.end)+(a==='previous'?-1:1)*this.hours*3600000);this.live=false;await this.load();}
    if(a==='now'){this.anchor=null;this.live=true;await this.load();}
    if(a==='kind'){this.view='timeline';this.filters.kind=b.dataset.value;this.filters.bucket=null;this.limit=100;this.render();}
    if(a==='view'){this.view=b.dataset.value;this.render();}
    if(a==='chart-event'){
      const event=this.events[Number(b.dataset.index)];
      if(!event?.entity_id||!Number.isFinite(timestamp(event)))return;
      this.view='chart';
      this.render();
      this.shadowRoot.querySelector('engelsoft-activity-history').pin({
        id:event.entity_id,time:timestamp(event),key:eventKey(event),label:this.transitionLabel(event),
      });
      this.shadowRoot.querySelector('.chart-nav').focus();
    }
    if(a==='reset'){this.reset();this.pickerQueries={};this.render();}
    if(a==='clear-multi'){this.filters[b.dataset.key]=[];this.limit=100;this.render();}
    if(a==='favorites'){this.filters.favoritesOnly=!this.filters.favoritesOnly;this.limit=100;this.render();}
    if(a==='unmute-all'){this.filters.muted=[];this.filters.hideMuted=true;this.save();this.render();}
    if(a==='quiet'){this.filters.hideMuted=!this.filters.hideMuted;this.limit=100;this.render();}
    if(a==='star'||a==='mute'){const key=a==='star'?'favorites':'muted',list=this.filters[key];this.filters[key]=list.includes(id)?list.filter(x=>x!==id):[...list,id];this.save();this.render();}
    if(a==='add-entity'){
      if(!id||this.filters.entity.includes(id))return;
      this.filters.entity=[...this.filters.entity,id];
      this.limit=100;
      this.render();
    }
    if(a==='entity'||a==='area'||a==='integration'){
      this.reset();
      this.filters[a]=[a==='entity'?id:b.dataset.value];
      this.view='timeline';
      this.render();
    }
    if(a==='more'){this.limit+=100;this.render();}
    if(a==='bucket'){this.filters.bucket=[Number(b.dataset.start),Number(b.dataset.end)];this.limit=100;this.render();}
    if(a==='clearbucket'){this.filters.bucket=null;this.render();}
    if(a==='export')this.export();
  }
  export(){const rows=this.filtered().map(e=>({time:new Date(timestamp(e)).toISOString(),entity:e.entity_id||'',name:this.meta(e).name,state:e.state??'',message:e.message||'',context:e.context_id||''}));const csv=[Object.keys(rows[0]||{time:0,entity:0,name:0,state:0,message:0,context:0}),...rows.map(Object.values)].map(row=>row.map(v=>'"'+String(v).replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\r\n');const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='engelsoft-activity.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  causeOptions() {
    const t = this.translate;
    return [['automation',t("Automationen")], ['script',t("Skripte")], ['integration',t("Integrationen")], ['other',t("Sonstige")],
      ...Array.from(this.people, ([id, name]) => ['person:' + id, name]).sort((a,b) => a[1].localeCompare(b[1], this.locale))];
  }
  filterChips(){const t=this.translate;const chips=[];for(const key of ['area','domain','integration','entity','cause'])for(const value of this.filters[key]){const label=key==='area'?this.areas[value]?.name||value:key==='domain'?t(DOMAIN_LABELS[value]||value):key==='entity'?this.meta({entity_id:value}).name:key==='cause'?(new Map(this.causeOptions()).get(value)||t("Person")):value;chips.push({key,value,label:({area:t("Raum"),domain:t("Typ"),integration:t("Integration"),entity:t("Entität"),cause:t("Ausgelöst durch")})[key]+': '+label});}if(this.filters.query)chips.push({key:'query',value:'',label:t("Suche")+": "+this.filters.query});if(this.filters.favoritesOnly)chips.push({key:'favoritesOnly',value:'',label:t("Favoriten")});if(this.filters.hideMuted&&this.filters.muted.length)chips.push({key:'hideMuted',value:'',label:t("Ruhefilter")});if(this.filters.kind!=='all')chips.push({key:'kind',value:'',label:this.filters.kind==='attention'?t("Hinweise"):this.filters.kind==='automation'?t("Automationen"):t("Zustände")});if(this.filters.bucket)chips.push({key:'bucket',value:'',label:this.time(this.filters.bucket[0])+'–'+this.time(this.filters.bucket[1])});return chips;}
  origin(e){const t=this.translate;const id=e.context_entity_id,domain=id?.split('.')[0]||e.context_domain,name=this._hass?.states?.[id]?.attributes?.friendly_name||e.context_name||(id?this.meta({entity_id:id}).name:'');if(name&&['automation','script','scene'].includes(domain))return t("Durch {{type}} ›{{name}}‹", { type: t({automation:t("Automation"),script:t("Skript"),scene:t("Szene")}[domain]), name });if(e.context_user_id){const person=this.people.get(e.context_user_id);return person?t("Durch {{person}}", { person }):t("Durch Benutzerkonto");}if(name)return t("Ausgelöst durch ›{{name}}‹", { name });return '';}
  mutedPicker(){const t=this.translate;const q=(this.pickerQueries.muted||'').toLocaleLowerCase(this.locale),shown=this.filters.muted.filter(id=>`${id} ${this.meta({entity_id:id}).name}`.toLocaleLowerCase(this.locale).includes(q));return `<details class="multi-picker muted-picker" data-key="picker-muted"><summary aria-label="${esc(t("Ausgeblendete Entitäten"))}">${icon('mdi:bell-off-outline')}${esc(t("Ausgeblendet"))}<b>${this.number(this.filters.muted.length)}</b>${icon('mdi:chevron-down')}</summary><div class="multi-popover"><label class="picker-search">${icon('mdi:magnify')}<input data-key="picker-search-muted" data-picker-search="muted" value="${esc(this.pickerQueries.muted||'')}" placeholder="${esc(t("Ausgeblendete Entitäten durchsuchen"))}" aria-label="${esc(t("Ausgeblendete Entitäten durchsuchen"))}"></label><div class="picker-caption"><span>${esc(t("{{count}} ausgeblendet", { count: this.number(this.filters.muted.length) }))}</span><button class="text-action" data-action="unmute-all" ${this.filters.muted.length?'':'disabled'}>${esc(t("Alle wieder einblenden"))}</button></div><div class="picker-options">${shown.map(id=>`<div class="muted-entry" data-key="muted-${esc(id)}"><span>${esc(this.meta({entity_id:id}).name)}<small>${esc(id)}</small></span><button class="text-action unmute" data-action="mute" data-entity="${esc(id)}" aria-label="${esc(t("{{name}} wieder einblenden", { name: this.meta({entity_id:id}).name }))}">${esc(t("Einblenden"))}</button></div>`).join('')||`<p>${esc(t("Keine ausgeblendeten Entitäten gefunden."))}</p>`}</div></div></details>`;}
  multiPicker(key,label,options){const t=this.translate;const selected=this.filters[key],q=(this.pickerQueries[key]||'').toLocaleLowerCase(this.locale);const selectedOptions=options.filter(o=>selected.includes(o[0])),shown=options.filter(([id,name])=>`${id} ${name}`.toLocaleLowerCase(this.locale).includes(q));return `<details class="multi-picker" data-key="picker-${key}"><summary aria-label="${esc(label)}" title="${esc(selectedOptions.map(o=>o[1]).join(', '))}">${esc(label)}${selected.length?`<b>${this.number(selected.length)}</b>`:''}${icon('mdi:chevron-down')}</summary><div class="multi-popover"><label class="picker-search">${icon('mdi:magnify')}<input data-key="picker-search-${key}" data-picker-search="${key}" value="${esc(this.pickerQueries[key]||'')}" placeholder="${esc(t("{{label}} durchsuchen", { label }))}" aria-label="${esc(t("{{label}} durchsuchen", { label }))}"></label><div class="picker-caption"><span>${selected.length?t("{{count}} ausgewählt", { count: this.number(selected.length) }):t('Alle eingeschlossen')}</span><button class="subtle" data-action="clear-multi" data-key="${key}">${esc(t("Auswahl leeren"))}</button></div><div class="picker-options">${shown.slice(0,150).map(([value,name])=>`<label data-key="option-${esc(value)}"><input type="checkbox" data-multi="${key}" value="${esc(value)}" ${selected.includes(value)?'checked':''}><span>${esc(name)}${key==='entity'?`<small>${esc(value)}</small>`:''}</span></label>`).join('')||`<p>${esc(t("Keine Treffer"))}</p>`}</div>${shown.length>150?`<p class="picker-hint">${esc(t("Die ersten 150 Treffer. Mit der Suche eingrenzen."))}</p>`:''}</div></details>`;}
  row(e){const t=this.translate;const index=this.events.indexOf(e),m=this.meta(e),favorite=this.filters.favorites.includes(e.entity_id),muted=this.filters.muted.includes(e.entity_id),appearance=eventAppearance(e,this._hass?.states?.[e.entity_id]),importance=eventImportance(e,this._hass?.states?.[e.entity_id]);const origin=this.origin(e),entity=e.entity_id,source=SOURCE_LABELS[m.integration]||m.integration;
    const {from,to}=this.transitionParts(e);
    const chartSelected=this.chartIds.has(entity);
    const chartTitle=chartSelected?'Entität ist in der Chart-Auswahl':'Entität zum Chart hinzufügen';
    const entityFilter=entity?`<button class="event-filter event-entity" aria-pressed="${this.filters.entity.includes(entity)}" data-action="entity" data-entity="${esc(entity)}" title="${esc(entity)}" aria-label="Nach Entität ${esc(entity)} filtern">${esc(entity)}</button>`:'';
    const areaFilter=m.areaId?`<button class="event-filter" aria-pressed="${this.filters.area.includes(m.areaId)}" data-action="area" data-value="${esc(m.areaId)}" aria-label="Nach Raum ${esc(m.area)} filtern">${esc(m.area)}</button>`:esc(m.area);
    const sourceFilter=m.integration?`<button class="event-source event-filter" aria-pressed="${this.filters.integration.includes(m.integration)}" data-action="integration" data-value="${esc(m.integration)}" aria-label="Nach Datenquelle ${esc(source)} filtern"><span class="source-caption">Datenquelle</span>${esc(source)}</button>`:'<span class="event-source">–</span>';
    return `<article class="event-row ${category(e,this._hass?.states?.[e.entity_id])} status-${appearance.tone}${importance?' important-event':''}" data-key="${esc(eventKey(e))}"><time>${this.time(timestamp(e),true)}</time><span class="event-icon">${icon(m.icon)}</span><div class="event-main"><div class="event-identity">${entity?`<button class="event-name" data-action="add-entity" data-entity="${esc(entity)}" title="Entitätsfilter für ${esc(m.name)} hinzufügen" aria-pressed="${this.filters.entity.includes(entity)}"><strong>${esc(m.name)}</strong></button>`:`<strong>${esc(m.name)}</strong>`}${entityFilter}${origin?`<small class="event-origin" title="${esc(origin)}">${esc(origin)}</small>`:''}</div><span class="event-state" title="${esc(e.state==='unknown'?'Noch kein gültiger Zustand bekannt.':e.state==='unavailable'?'Die Entität liefert aktuell keinen verfügbaren Zustand.':this.stateLabel(e))}">${icon(appearance.icon)}<span><span class="state-from">${esc(from)}</span><b class="state-to">${esc(to)}</b></span></span><div class="event-area">${areaFilter}</div>${sourceFilter}</div><div class="row-actions">${e.entity_id?`<button class="icon-button chart-event ${chartSelected?'chart-selected':''}" data-action="chart-event" data-index="${index}" aria-label="${chartSelected?'Ereignis im Chart anzeigen. Entität bereits ausgewählt.':'Ereignis in den Chart übernehmen'}" title="${chartTitle}">${icon('mdi:chart-line')}</button><button class="icon-button ${favorite?'selected':''}" data-action="star" data-entity="${esc(e.entity_id)}" aria-label="${favorite?'Favorit entfernen':'Als Favorit merken'}" title="Favorit">${icon(favorite?'mdi:star':'mdi:star-outline')}</button><button class="icon-button ${muted?'selected':''}" data-action="mute" data-entity="${esc(e.entity_id)}" aria-label="${muted?'Meldungen einblenden':'Meldungen ausblenden'}" title="${muted?'Einblenden':'Ausblenden'}">${icon(muted?'mdi:bell-off':'mdi:bell-off-outline')}</button>`:''}</div></article>`;}
  render(){
    const t = this.translate;
    if(!this.connected)return;
    this.people = new Map();
    for (const [id, entity] of Object.entries(this._hass?.states || {})) {
      if (id.startsWith('person.') && entity.attributes?.user_id) {
        this.people.set(entity.attributes.user_id, entity.attributes.friendly_name || id);
      }
    }
    this.metaCache=new Map();this.previous=previousStates(this.events);
    const all=this.events,rows=this.filtered(),meta=e=>this.meta(e),base=this.filtered({kind:'all',bucket:null}),attention=base.filter(e=>category(e,this._hass?.states?.[e.entity_id])==='attention').length,auto=base.filter(e=>category(e)==='automation').length,entities=new Set(rows.map(e=>e.entity_id).filter(Boolean)),tops=topEntities(rows,meta),bins=histogram(this.filtered({bucket:null}),this.start||Date.now()-10800000,this.end||Date.now()),peak=Math.max(1,...bins.map(b=>b.count));
    const extraCount=this.filters.domain.length+this.filters.integration.length+this.filters.cause.length;
    const areaOptions=Object.values(this.areas).sort((a,b)=>a.name.localeCompare(b.name,this.locale)),integrations=[...new Set(all.map(e=>meta(e).integration))].sort();
    const option=(value,label,selected)=>`<option value="${esc(value)}" ${selected===value?'selected':''}>${esc(label)}</option>`;

    let timeline=rows.length?`<div class="timeline-columns"><span>${esc(t("Zeit"))}</span><div class="timeline-column-labels"><span>${esc(t("Entität"))}</span><span>${esc(t("Zustand"))}</span><span>${esc(t("Raum"))}</span><span>${esc(t("Quelle"))}</span></div></div>`:'',day='';for(const e of rows.slice(0,this.limit)){const label=this.date(timestamp(e));if(label!==day){day=label;timeline+=`<h3 class="day-label">${esc(day)}</h3>`;}timeline+=this.row(e);}
    updateDOM(this.shadowRoot,`<link rel="stylesheet" href="${assets}background.css?v=1.4.1"><link rel="stylesheet" href="${assets}styles.css?v=1.4.1"><main lang="${activityLanguage(this.locale)}" class="${this._hass?.themes?.darkMode===false?'light':''} ${this.view==='chart'?'history-view':''}"><div class="shell"><nav class="floor-rail glass" aria-label="${esc(t("Activity Navigation"))}"><button data-action="kind" data-value="all" title="${esc(t("Alle Aktivitäten"))}" aria-label="${esc(t("Alle Aktivitäten"))}" aria-pressed="${this.view!=='chart'&&this.filters.kind==='all'}">${icon('mdi:timeline-text-outline')}</button><button class="chart-nav" data-action="view" data-value="chart" aria-label="${this.chartLabel()}" title="${this.chartLabel()}" aria-pressed="${this.view==='chart'}">${icon('mdi:chart-timeline-variant')}<span class="chart-count" aria-hidden="true">${this.number(this.chartIds.size)}</span></button></nav><header><div class="brand"><div class="eyebrow">${esc(t("DEIN ZUHAUSE · IN BEWEGUNG"))}</div><h1>Engelsoft Activity</h1></div><div class="header-actions"><button class="icon-button menu" data-action="menu" aria-label="${esc(t("Home-Assistant-Menü öffnen"))}">${icon('mdi:menu')}</button><button class="subtle" data-action="toggle-overview" aria-pressed="${!this.overviewHidden}" title="Kennzahlen und Aktivitätsverteilung ein- oder ausblenden" ${!this.preferencesReady||this.preferencesSaving?'disabled':''}>${icon(this.overviewHidden?'mdi:eye-outline':'mdi:eye-off-outline')}Übersicht ${this.overviewHidden?'einblenden':'ausblenden'}</button><button class="subtle live ${this.live&&!this.anchor?'selected':''}" data-action="live" aria-pressed="${this.live&&!this.anchor}"><i></i>${this.offline?t("Getrennt"):this.live&&!this.anchor?'Live':t("Pausiert")}</button><button class="icon-button refresh-activity ${this.loading?'is-loading':''}" data-action="refresh" aria-label="${this.loading?t("Aktivitäten werden geladen · {{count}} Ereignisse", { count: this.number(this.events.length) }):t("Aktivitäten neu laden")}" title="${this.loading?t("{{count}} Ereignisse geladen · weitere folgen", { count: this.number(this.events.length) }):t("Aktivitäten neu laden")}" aria-busy="${this.loading}">${icon('mdi:refresh')}${this.loading&&this.events.length?`<small class="loading-count" aria-hidden="true">${this.events.length.toLocaleString(this.locale)}</small>`:''}</button><button class="icon-button" data-action="export" aria-label="${esc(t("Gefilterte Aktivitäten als CSV exportieren"))}" title="${esc(t("CSV exportieren"))}">${icon('mdi:download-outline')}</button></div><div class="header-loading" data-key="header-loading" ${this.loading?'':'hidden'} role="progressbar" aria-label="${esc(t("Aktivitäten werden geladen"))}"><i></i><b></b></div></header>


    ${this.preferencesError?`<div class="notice error" role="alert">${esc(this.preferencesError)}<button class="subtle" data-action="${this.preferencesReady?'toggle-overview':'retry-preferences'}">Erneut versuchen</button></div>`:''}
    <section ${this.overviewHidden?'hidden':''} class="metrics" aria-label="${esc(t("Aktivitätsübersicht"))}"><button class="metric glass" data-action="kind" data-value="all"><span>${esc(t("Ereignisse · Im Zeitraum"))}</span><strong>${base.length.toLocaleString(this.locale)}</strong><small>${esc(t("im gewählten Zeitraum"))}</small></button><div class="metric glass"><span>${esc(t("Entitäten · Nach Filterung"))}</span><strong>${this.number(entities.size)}</strong><small>${esc(t("{{count}} passende Ereignisse", { count: this.number(rows.length) }))}</small></div><button class="metric glass ${attention?'warning':''}" data-action="kind" data-value="attention"><span>${esc(t("Hinweis-Ereignisse"))}</span><strong>${this.number(attention)}</strong><small>${esc(t("unbekannt oder nicht verfügbar"))}</small></button><button class="metric glass automation-metric" data-action="kind" data-value="automation" aria-pressed="${this.filters.kind==='automation'}"><span>${icon('mdi:robot-outline')}${esc(t("Automationen"))}</span><strong>${auto.toLocaleString(this.locale)}</strong><small>${esc(t("Automationen, Skripte & Szenen anzeigen"))}</small></button></section>

    <section ${this.overviewHidden?'hidden':''} class="pulse glass" aria-label="${esc(t("Aktivitätsverteilung"))}"><div class="section-heading"><h2>${esc(t("Der Puls deines Zuhauses"))}</h2><span>${esc(t("{{count}} Treffer", { count: this.number(rows.length) }))}${this.loading?t(" · lädt …"):''}</span></div><div class="histogram">${bins.map(b=>`<button data-action="bucket" data-start="${b.start}" data-end="${b.end}" style="--bar:${Math.max(3,b.count/peak*100)}%" class="${this.filters.bucket?.[0]===b.start?'active':''}" title="${this.time(b.start)}–${this.time(b.end)} · ${esc(t("{{count}} Ereignisse", { count: this.number(b.count) }))}" aria-label="${esc(t("{{start}} bis {{end}}: {{count}} Ereignisse", { start: this.time(b.start), end: this.time(b.end), count: this.number(b.count) }))}"><i></i>${b.count?`<span class="bar-count ${b.count/peak>.75?'on-fill':''}" aria-hidden="true">${this.number(b.count)}</span>`:''}</button>`).join('')}</div><div class="axis"><span>${this.time(this.start||Date.now())}</span><span>${this.date(this.end||Date.now())}</span><span>${this.time(this.end||Date.now())}</span></div></section>
    <section class="filters glass filter-card" aria-label="${esc(t("Aktivitäten filtern"))}">
      <div class="filter-top"><label class="search">${icon('mdi:magnify')}<input data-key="search" data-search placeholder="${esc(t("Aktivitäten durchsuchen …"))}" aria-label="${esc(t("Aktivitäten durchsuchen"))}" value="${esc(this.filters.query)}"></label><div class="period" role="group" aria-label="${esc(t("Zeitraum wählen"))}"><button class="icon-button" data-action="previous" title="${esc(t("Vorheriger Zeitraum"))}" aria-label="${esc(t("Vorheriger Zeitraum"))}">${icon('mdi:chevron-left')}</button><select data-key="hours" data-hours aria-label="${esc(t("Zeitraum"))}">${[1,3,6,12,24].map(h=>option(String(h),this.anchor?(h===1?t("1 Stunde"):t("{{count}} Stunden", { count: this.number(h) })):(h===1?t("Letzte Stunde"):t("Letzte {{count}} Stunden", { count: this.number(h) })),String(this.hours))).join('')}</select><button class="icon-button" data-action="next" title="${esc(t("Nächster Zeitraum"))}" aria-label="${esc(t("Nächster Zeitraum"))}" ${!this.anchor||this.anchor>=Date.now()-1000?'disabled':''}>${icon('mdi:chevron-right')}</button><button class="subtle ${this.anchor?'return-now':''}" data-action="now" title="${esc(t("Zum aktuellen Zeitraum"))}" aria-label="${esc(t("Zum aktuellen Zeitraum"))}">${esc(t("Jetzt"))}</button></div></div>
      <div class="filter-bottom primary-filters">
        ${this.multiPicker('area',t("Räume"),areaOptions.map(a=>[a.area_id,a.name]))}
        ${this.multiPicker('entity',t("Einzelne Entitäten"),[...new Set([...all.map(e=>e.entity_id).filter(Boolean),...this.filters.entity])].map(id=>[id,this.meta({entity_id:id}).name]).sort((a,b)=>a[1].localeCompare(b[1],this.locale)))}
        <button class="subtle favorites-filter" data-action="favorites" aria-pressed="${this.filters.favoritesOnly}">${icon(this.filters.favoritesOnly?'mdi:star':'mdi:star-outline')}${esc(t("Favoriten"))}</button>
        <details class="extra-filters" data-key="extra-filters"><summary class="subtle ${extraCount?'has-selection':''}">${icon('mdi:filter-variant')}${esc(t("Weitere Filter"))}${extraCount?'<b>'+(extraCount)+'</b>':''}${icon('mdi:chevron-down')}</summary><div class="extra-filter-panel">${this.multiPicker('domain',t("Entitätstypen"),[...new Set([...all.map(domainOf),...this.filters.domain])].sort((a,b)=>(t(DOMAIN_LABELS[a]||a)).localeCompare(t(DOMAIN_LABELS[b]||b),this.locale)).map(v=>[v,t(DOMAIN_LABELS[v]||v)]))}${this.multiPicker('integration',t("Integrationen"),[...new Set([...integrations,...this.filters.integration])].sort((a,b)=>a.localeCompare(b,this.locale)).map(v=>[v,v]))}${this.multiPicker('cause',t("Ausgelöst durch"),this.causeOptions())}</div></details>
        ${this.mutedPicker()}
      </div>
      ${this.filterChips().filter(c=>!['favoritesOnly','hideMuted'].includes(c.key)).length?`<div class="filter-selection"><div class="active-filter-chips" aria-label="${esc(t("Aktive Filter"))}">${this.filterChips().filter(c=>!['favoritesOnly','hideMuted'].includes(c.key)).map(c=>`<button class="filter-chip" data-action="remove-chip" data-key="chip-${esc(c.key)}-${esc(c.value)}" data-filter-key="${esc(c.key)}" data-value="${esc(c.value)}" aria-label="${esc(t("{{label}} entfernen", { label: c.label }))}"><span>${esc(c.label)}</span>${icon('mdi:close')}</button>`).join('')}</div><button class="clear-filters" data-action="reset">${esc(t("Alle Filter löschen"))}</button></div>`:''}
    </section>
    ${this.error?`<div class="notice error" role="alert">${esc(this.error)}<button class="subtle" data-action="refresh">${esc(t("Erneut versuchen"))}</button></div>`:''}${this.registryWarning?`<div class="notice">${esc(t("Einige Raum- oder Integrationsdaten sind für dieses Konto nicht verfügbar. Die Zeitleiste bleibt nutzbar."))}</div>`:''}${this.offline?`<div class="notice" role="status">${esc(t("Verbindung unterbrochen. Die angezeigten Daten können veraltet sein."))}</div>`:''}
    <div class="content"><section class="feed glass"><div class="section-heading feed-heading"><div class="tabs">${[['timeline',t("Zeitleiste")],['insights',t("Einblicke")]].map(([v,label])=>`<button class="subtle" data-action="view" data-value="${v}" aria-pressed="${this.view===v}">${label}</button>`).join('')}</div>${this.view==='chart'?'':`<span>${esc(t("{{count}} Ereignisse", { count: this.number(rows.length) }))}</span>`}</div><engelsoft-activity-history data-key="activity-history" ${this.view==='chart'?'':'hidden'}></engelsoft-activity-history>${this.view==='chart'?'':this.view==='timeline'?timeline||`<div class="empty">${icon(this.loading?'mdi:timer-sand':'mdi:timeline-check-outline')}<h2>${this.loading?t("Dein Zuhause wird geladen …"):t("Hier ist es gerade ruhig.")}</h2><p>${this.loading?t("Die Aktivitäten werden direkt aus Home Assistant geladen."):t("Keine Aktivitäten für diese Filter. Wähle einen anderen Zeitraum oder setze die Filter zurück.")}</p>${!this.loading?`<button class="subtle" data-action="reset">${esc(t("Filter zurücksetzen"))}</button>`:''}</div>`:`<div class="insights"><h3>${esc(t("Die aktivsten Entitäten"))}</h3><p class="muted">${esc(t("Aus deiner aktuellen Filterauswahl. Tippe auf eine Entität für ihren Verlauf."))}</p>${tops.slice(0,15).map((item,i)=>`<div class="ranking"><span class="rank">${String(i+1).padStart(2,'0')}</span><button data-action="entity" data-entity="${esc(item.id)}"><strong>${esc(item.name)}</strong><span class="rank-track"><i style="width:${item.count/(tops[0]?.count||1)*100}%"></i></span></button><b>${this.number(item.count)}</b><button class="icon-button" data-action="mute" data-entity="${esc(item.id)}" aria-label="${esc(t("Meldungen dieser Entität ausblenden"))}">${icon('mdi:bell-off-outline')}</button></div>`).join('')||`<p class="muted">${esc(t("Keine passenden Aktivitäten."))}</p>`}<div class="insight-note">${esc(t("Viele Meldungen sind kein Fehlernachweis. Der Ruhefilter blendet ausgewählte Entitäten nur hier aus."))}</div>${this.filters.muted.length?`<h3>${esc(t("Ausgeblendete Entitäten"))}</h3>${this.filters.muted.map(id=>`<button class="subtle unmute" data-action="mute" data-entity="${esc(id)}">${esc(t("{{name}} · einblenden", { name: this.meta({entity_id:id}).name }))}</button>`).join('')}`:''}</div>`}${this.view==='timeline'&&rows.length>this.limit?`<button class="subtle load-more" data-action="more">${esc(t("Weitere {{more}} anzeigen · {{count}} von {{total}}", { more: this.number(Math.min(100,rows.length-this.limit)), count: this.number(this.limit), total: this.number(rows.length) }))}</button>`:''}</section></div></div></main>`);
    this.shadowRoot.querySelector('engelsoft-activity-history')?.setContext(this._hass,()=>this.now());
    for(const input of this.shadowRoot.querySelectorAll('input[data-multi]'))input.checked=this.filters[input.dataset.multi].includes(input.value);
  }
}
customElements.define('engelsoft-activity-panel',ActivityPanel);
