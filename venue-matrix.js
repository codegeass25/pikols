(function(global){
  'use strict';
  function install(c) {
    const {esc,money,humanTime,humanDate,api,toast}=c,host=document.getElementById('venue-booking');
    let venues=[],venueId=null,data=null,selection=new Map(),quote=null,quoteSerial=0,request=0,date=c.date(),busy=false,key=null,quoteTimer=null,requestedCourt=null;
    let review=null, closeReview=null, draft={}, draftVenue=null, quoteStamp='', quoteTask=null, quoteError='', idempotencyContext='';
    let checkoutAccess=null;
    host.innerHTML='<section class="vg-booking-section vg-venue-section" aria-labelledby="vg-venue-title"><div class="vg-section-head"><h2 id="vg-venue-title">Select a Venue</h2></div><div class="vg-venues" id="vg-venue-rail" role="region" aria-label="Venue cards"></div></section><section class="vg-booking-section vg-schedule-section" aria-labelledby="vg-schedule-title"><div class="vg-section-head"><h2 id="vg-schedule-title">Court Schedule</h2><div class="vg-date-host"></div></div><p class="vg-schedule-help">Select a time to book. Choose a court name to see photos.</p><div class="vg-legend" aria-label="Availability legend"><span class="vg-key-available">Available</span><span class="vg-key-selected">Selected</span><span class="vg-key-booked">Booked</span><span class="vg-key-hosted">Hosted Open Play</span><span class="vg-key-open-play">Open Play</span><span class="vg-key-private">Private Event</span><span class="vg-key-held">Pending</span><span class="vg-key-blocked">Blocked</span></div><div class="vg-matrix-scroll" role="region" tabindex="0" aria-label="Court availability"></div><div class="vg-selection-live sr-only" aria-live="polite"></div></section>';
    host.querySelector('.vg-schedule-section').insertAdjacentHTML('beforeend',
      '<section class="vg-quick-checkout" aria-labelledby="vg-selection-title" hidden>' +
      '<div class="vg-selection-copy"><strong id="vg-selection-title" class="vg-selection-title">Your Selection</strong><span class="vg-selection-count"></span></div>' +
      '<div class="vg-selection-estimate"><span class="vg-selection-estimate-label">Estimated total</span><output></output></div>' +
      '<button type="button" class="btn btn-lime" id="btn-confirm" data-vg-checkout disabled>CHECK OUT</button></section>');
    const dateHost=host.querySelector('.vg-date-host'),fields=document.querySelector('.vg-date-fields'),calendar=document.querySelector('.booking-calendar-details');
    if(fields){fields.previousElementSibling?.remove();dateHost.append(fields);}if(calendar)dateHost.append(calendar);
    const quickCheckout=host.querySelector('.vg-quick-checkout');
    const button=quickCheckout.querySelector('[data-vg-checkout]');
    const selectedCount=quickCheckout.querySelector('.vg-selection-count');
    const estimatedTotal=quickCheckout.querySelector('output');
    const selectionAnnouncement=host.querySelector('.vg-selection-live');
    function token(s){return s.court_id+':'+s.start_time+':'+s.end_time;}
    function selections(){return [...selection.values()].sort((a,b)=>a.start_time.localeCompare(b.start_time)||a.court_id-b.court_id);}
    function selectedVenues(){return new Set([...selection.values()].map(slot=>slot.venue_id));}
    function highlightedVenues(){return selection.size?selectedVenues():new Set([venueId]);}
    function bookingVenue(){return venues.find(v=>v.id===(selection.values().next().value?.venue_id??venueId));}
    function clear(){selection.clear();quote=null;key=null;quoteSerial++;render();}
    function changeDate(next){if(next===date)return true;if(selection.size&&!confirm('Changing date clears your selected court times. Continue?'))return false;date=next;clear();return true;}
    function selectVenue(id,target=true){
      if(venues.find(v=>v.id===id)?.status!=='active')return false;
      if(id!==venueId){
        venueId=id;
        renderVenues();
        highlightVenue();
      }
      if(target)scrollToVenue(id);
      return true;
    }
    // Public listing: never show inactive venues or inactive/retired courts.
    // Maintenance courts remain visible (but unbookable). Admin retains every record.
    function courtVisible(ct){return ct.status==='active'||ct.status==='maintenance';}
    function visibleCourts(venue){return (data?.courts||[]).filter(ct=>Number(ct.venue_id)===venue.id&&courtVisible(ct));}
    const mainVenues=['calocan','buhang','beach'];
    function venueOrder(name){
      const normalized=String(name||'').toLowerCase().replace(/[^a-z]/g,'');
      const rank=mainVenues.findIndex(prefix=>normalized.startsWith(prefix));
      return rank<0?mainVenues.length:rank;
    }
    function visibleVenues(rows){
      return (Array.isArray(rows)?rows:[]).filter(v=>v.status==='active')
        .map(v=>({...v,id:Number(v.id)})).sort((a,b)=>venueOrder(a.name)-venueOrder(b.name));
    }
    function expected(report=false){
      const purpose=review?review.read(report):{booking_purpose:'just_playing'};
      const scope=selectedVenues().size>1?{multi_venue:true}:{venue_id:bookingVenue()?.id};
      return purpose&&{...purpose,date,...scope,selections:selections().map(s=>({court_id:s.court_id,start_time:s.start_time,end_time:s.end_time}))};
    }
    function stamp(payload){
      const config=bookingVenue()?.booking_configuration;
      const eventFee=payload?.booking_purpose==='private_event'&&[config?.private_event_fee_enabled,config?.private_event_fee_amount,config?.private_event_fee_description];
      return JSON.stringify([payload,selections().map(slot=>slot.price),eventFee]);
    }
    function currentQuote(payload){return payload&&quote&&quoteStamp===stamp(payload)?quote:null;}
    async function refreshQuote(payload,signature,serial){
      try {
        const q=await api('/api/booking-groups/quote',{method:'POST',body:payload,checkoutToken:checkoutAccess?.checkout_token});
        if(serial!==quoteSerial)return;
        quote=q;quoteStamp=signature;
      } catch(e) {
        if(serial!==quoteSerial)return;
        quote=null;quoteError=e.message;
        if(!review)toast(e.message,'warning');
      } finally {
        if(serial===quoteSerial){quoteTask=null;renderSummary();}
      }
    }
    function queueQuote(immediate=false){
      const payload=expected();
      const signature=stamp(payload);
      if(selection.size&&checkoutAccess&&payload&&(currentQuote(payload)||(quoteTask?.signature===signature&&quoteTask.serial===quoteSerial)))return;
      quote=null;quoteError='';quoteTask=null;
      const serial=++quoteSerial;
      clearTimeout(quoteTimer);
      if(selection.size&&checkoutAccess&&payload){
        quoteTask={signature,serial};
        if(immediate)refreshQuote(payload,signature,serial);
        else quoteTimer=setTimeout(()=>refreshQuote(payload,signature,serial),180);
      }
      renderSummary();
    }
    function invalidateQuote(){
      if(!selection.size)return;
      quote=null;quoteSerial++;queueQuote();
    }
    function renderSummary(){
      const list=selections(),venueCount=selectedVenues().size;
      if(review)review.setContext({venue:bookingVenue(),date,selections:list,multiVenue:venueCount>1,maximumPlayers:data?.maximum_players});
      const payload=expected(),q=currentQuote(payload);
      button.disabled=busy||!list.length||matrix.inert;
      quickCheckout.hidden=!list.length;
      const count=list.length+(list.length===1?' slot':' slots')+' selected'+(venueCount>1?' · '+venueCount+' venues':'');
      if(selectionAnnouncement.textContent!==count)selectionAnnouncement.textContent=count;
      if(selectedCount.textContent!==count)selectedCount.textContent=count;
      const estimate=compactMoney.format(q?.court_rental_amount??q?.amount??list.reduce((total,slot)=>total+Number(slot.price||0),0));
      if(estimatedTotal.textContent!==estimate)estimatedTotal.textContent=estimate;
      if(review){
        const status=!list.length?'Choose available court times to continue.':!payload?'Complete the required details to see your total.':q?'':quoteError||'Calculating your total…';
        review.paintInvoice(q,status);
      }
    }

    const rail=host.querySelector('.vg-venues');
    const compactMoney=new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP',minimumFractionDigits:0,maximumFractionDigits:2});
    const scroller=host.querySelector('.vg-matrix-scroll');
    const schedule=host.querySelector('.vg-schedule-section');
    const landscapeMedia=global.matchMedia?.('(min-aspect-ratio: 1/1)');
    const agent=global.navigator.userAgent;
    const phone=!/\biPad\b/i.test(agent)&&(
      global.navigator.userAgentData?.mobile===true||/\b(?:iPhone|iPod|Windows Phone)\b|\bAndroid\b.*\bMobile\b/i.test(agent)
    );
    let pendingTarget=null, portraitScroll=0;
    let clockSample=null, rolloverTimer=null;
    const rangeDetails=new Map();
    const slotButtons=new Map();
    const matrix=document.createElement('table');
    matrix.className='vg-matrix vg-matrix-unified';
    matrix.hidden=true;
    const caption=matrix.createCaption();
    caption.className='sr-only';
    const matrixHead=matrix.createTHead();
    const matrixMessage=document.createElement('div');
    matrixMessage.className='vg-schedule-message';
    scroller.append(matrix,matrixMessage);

    function keyed(parent, items, tag, update, children=parent.children, before=null) {
      const existing=Array.from(children);
      const remaining=new Map(existing.map(node=>[node.dataset.renderKey,node]));
      let cursor=existing[0]||before;
      for(const item of items){
        let node=remaining.get(item.key);
        if(node)remaining.delete(item.key);
        else{
          node=document.createElement(typeof tag==='function'?tag(item):tag);
          node.dataset.renderKey=item.key;
        }
        if(node!==cursor)parent.insertBefore(node,cursor);
        update(node,item);
        cursor=node.nextElementSibling;
      }
      for(const node of remaining.values())node.remove();
    }

    const contentByNode=new WeakMap();
    function setContent(node,html) {
      if(contentByNode.get(node)===html)return;
      node.innerHTML=html;
      contentByNode.set(node,html);
    }

    function highlightVenue(){
      const highlighted=highlightedVenues();
      for(const group of matrix.querySelectorAll('[data-vg-venue-group]')){
        group.classList.toggle('is-selected',highlighted.has(Number(group.dataset.vgVenueGroup)));
      }
      for(const column of matrix.querySelectorAll('[data-vg-court-venue]')){
        column.classList.toggle('vg-venue-court-active',highlighted.has(Number(column.dataset.vgCourtVenue)));
      }
    }

    function scrollToVenue(id){
      if(!scroller.clientWidth){pendingTarget=id;return;}
      pendingTarget=null;
      const group=matrix.querySelector('[data-vg-venue-group="'+id+'"]');
      if(!group)return;
      const behavior=global.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
      if(schedule.dataset.layout==='landscape'){
        const heading=group.querySelector('.vg-venue-heading');
        const rect=heading.getBoundingClientRect();
        if(rect.top<72||rect.bottom>global.innerHeight-72)heading.scrollIntoView?.({behavior,block:'start'});
      }else{
        const left=group.getBoundingClientRect().left;
        const viewport=scroller.getBoundingClientRect().left+scroller.clientLeft;
        const frozen=matrix.querySelector('thead .vg-time')?.getBoundingClientRect().width||0;
        const target=Math.max(0,Math.min(scroller.scrollWidth-scroller.clientWidth,scroller.scrollLeft+left-viewport-frozen));
        if(scroller.scrollTo)scroller.scrollTo({left:target,behavior});
        else scroller.scrollLeft=target;
      }
    }

    function renderVenues() {
      const highlighted=highlightedVenues();
      const items=venues.map(venue=>({key:String(venue.id),venue}));
      if(!items.length&&data)items.push({key:'empty'});
      if(!items.length)for(let i=0;i<3;i++)items.push({key:'skeleton-'+i});
      keyed(rail,items,'article',(card,{key,venue})=>{
        if(!venue){
          card.className=key==='empty'?'empty':'vg-venue-skeleton';
          setContent(card,key==='empty'?'No current venues. Please contact the club.':'<div aria-hidden="true"></div><span class="sr-only">Loading venues</span>');
          return;
        }
        const v=venue,selected=highlighted.has(v.id),photo=v.card_image_url||v.image_url;
        const location=v.location_label||v.address||'View location';
        const courtCount=visibleCourts(v).length;
        const courtSummary=courtCount+' listed '+(courtCount===1?'court':'courts');
        const mapsURL=global.PikolVenueUI.safeMapsURL(v.maps_url);
        const maps='<button type="button" class="vg-location-action" data-location="'+v.id+'"'+(mapsURL?'':' disabled')+' title="'+esc(mapsURL?'View venue location':'Location not configured')+'"><img class="vg-google-pin" src="assets/booking/maps-pin.svg" alt="" width="20" height="26"><span>'+esc(location)+'</span>'+(mapsURL?'<span aria-hidden="true">↗</span>':'')+'</button>';
        const rates=(v.pricing_summary||[]).map(p=>'<div class="vg-rate-period"><span><strong>'+esc(p.label)+'</strong><small>'+humanTime(p.start)+' – '+humanTime(p.end)+'</small></span><b>'+money(p.min_rate)+(p.max_rate>p.min_rate?'–'+money(p.max_rate):'')+'<em>/hr</em></b></div>').join('');
        const pricing=rates?'<div class="vg-venue-pricing" aria-label="All configured hourly prices">'+rates+'</div>':'<p class="vg-rate-empty">No bookable court rates configured</p>';
        const startRate=Math.min(...(v.pricing_summary||[]).map(rate=>Number(rate.min_rate)).filter(Number.isFinite));
        const compactRate=Number.isFinite(startRate)
          ?'<details class="vg-rate-disclosure"><summary class="vg-compact-rate"><span>From '+esc(compactMoney.format(startRate))+'/hr</span><span class="sr-only"> · Show hourly rates</span></summary>'+pricing+'</details>'
          :'<span class="vg-compact-rate">Rates unavailable</span>';
        card.dataset.card=v.id;
        setContent(card,'<button type="button" class="vg-venue-select" data-venue="'+v.id+'"><span class="vg-venue-photo"><img src="'+esc(global.PikolVenueUI.photoUrl(photo,'venue',c.assetUrl))+'" '+global.PikolVenueUI.fallbackAttr('venue')+' alt="'+esc(photo?v.name+' venue':v.name+' illustrative venue image')+'" width="640" height="360" loading="lazy" decoding="async">'+(!photo?'<span class="vg-image-disclaimer">Illustrative image</span>':'')+'<span class="vg-venue-badge"></span></span><span class="vg-venue-copy"><strong>'+esc(v.name)+'</strong><span>'+esc(v.description||courtSummary)+'</span></span></button><div class="vg-venue-meta">'+maps+pricing+compactRate+'</div>');
        card.className='vg-venue'+(selected?' is-selected':'');
        card.classList.toggle('has-booking-selection',selected&&selection.size>0);
        card.querySelector('.vg-venue-select').setAttribute('aria-pressed',String(selected));
        const badge=card.querySelector('.vg-venue-badge');
        badge.classList.toggle('vg-badge-selected',selected);
        badge.textContent=selected?'Selected':'';
        badge.hidden=!selected;
      });
      rail.dataset.venueCount=String(venues.length);
    }

    const reservationLabels={
      booking:'Booked',hosted_open_play:'Hosted Open Play',private_event:'Private Event',
      open_play:'Open Play',tournament:'Tournament',hold:'Pending',blocked:'Blocked'
    };
    const cellLabels={maintenance:'Maintenance',inactive:'Inactive',past:'PAST',unconfigured:'Unavailable'};
    const reservationKinds={booked:'booking',held:'hold',pending:'hold',blocked:'blocked',open_play:'open_play',tournament:'tournament'};
    function reservationKind(slot){return slot?.reservation_kind||reservationKinds[slot?.status];}
    function identity(slot){
      if(!slot)return null;
      return slot.reservation_key||(['open_play','tournament'].includes(slot.event?.type)&&slot.event.id?slot.event.type+':'+slot.event.id:null);
    }

    function timeKey(slot){return slot.start+'|'+slot.end;}
    const minute=value=>typeof value==='string'&&/^\d{2}:\d{2}$/.test(value)?Number(value.slice(0,2))*60+Number(value.slice(3)):NaN;
    const endMinute=value=>value==='00:00'?1440:minute(value);
    const hhmm=value=>String(Math.floor(value/60)%24).padStart(2,'0')+':'+String(value%60).padStart(2,'0');

    function sampleClock(availability){
      if(!phone)return;
      const timestamp=Date.parse(availability.server_now);
      if(!Number.isFinite(timestamp))return;
      const formatter=new Intl.DateTimeFormat('en-GB',{
        timeZone:availability.facility_timezone||'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit',
        hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
      });
      clockSample={timestamp,formatter,received:performance.now()};
    }

    function facilityClock(){
      if(!clockSample)return null;
      const now=clockSample.timestamp+(performance.now()-clockSample.received);
      const fields=Object.fromEntries(clockSample.formatter.formatToParts(now).map(part=>[part.type,part.value]));
      return {date:`${fields.year}-${fields.month}-${fields.day}`,minutes:minute(`${fields.hour}:${fields.minute}`),
        elapsedInMinute:Number(fields.second)*1000+now%1000};
    }

    function removeExpiredSelections(clock){
      if(!clock||date>clock.date)return false;
      let removed=0;
      for(const [id,slot] of selection){
        if(date<clock.date||minute(slot.start_time)<=clock.minutes){selection.delete(id);removed++;}
      }
      if(!removed)return false;
      key=null;
      toast(removed+' selected time'+(removed===1?' has':'s have')+' started. Your selection has been updated.','warning');
      return true;
    }

    function updatePhoneSchedule(){
      const clock=facilityClock();
      if(!clock)return;
      const removed=removeExpiredSelections(clock);
      if(date<clock.date){
        if(removed)queueQuote();
        c.setDate(clock.date);
        refresh();
        return;
      }
      render();
      if(removed)queueQuote();
    }

    function queuePhoneRollover(clock,nextTime){
      clearTimeout(rolloverTimer);
      if(!clock||document.hidden)return;
      const nextMinute=date===clock.date&&nextTime?nextTime.startMin:1440;
      rolloverTimer=setTimeout(updatePhoneSchedule,Math.max(50,(nextMinute-clock.minutes)*60000-clock.elapsedInMinute+50));
    }

    function scheduleTimes(courts){
      const points=new Set([1440]);
      for(let boundary=360;boundary<1440;boundary+=60)points.add(boundary);
      for(const court of courts)for(const slot of court.slots||[]){
        const start=minute(slot.start),end=endMinute(slot.end);
        if(start>=0&&end<=1440&&end>start){points.add(start);points.add(end);}
      }
      const bounds=[...points].sort((a,b)=>a-b);
      return bounds.slice(0,-1).map((startMin,index)=>({start:hhmm(startMin),end:hhmm(bounds[index+1]),startMin,endMin:bounds[index+1]}));
    }

    function gapEvent(court,time){
      if(court.status!=='active')return null;
      const actual=(court.events||[]).find(event=>['open_play','tournament'].includes(event.type)&&
        minute(event.start_time)<time.endMin&&endMinute(event.end_time)>time.startMin);
      return actual&&{status:actual.type,event:actual,reservation_key:'event:'+actual.type+':'+actual.id,
        reservation_start:actual.start_time,reservation_end:actual.end_time};
    }

    function layoutFor(courts,times,landscape,firstVisible) {
      const timeRows=times.map(time=>({key:timeKey(time),time,cells:[],height:0}));
      const boundaryIndex=new Map(times.map((time,index)=>[time.startMin,index]));
      boundaryIndex.set(times.at(-1).endMin,times.length);
      const courtRows=courts.map(court=>{
        const courtRow={key:String(court.id),court,cells:[]};
        const configured=new Map((court.slots||[]).map(slot=>[slot.start,slot]));
        const slots=times.map(time=>configured.get(time.start)||gapEvent(court,time));
        const endAt=(index,slot)=>(slot&&boundaryIndex.get(endMinute(slot.end))>index)?boundaryIndex.get(endMinute(slot.end))-1:index;
        const opening=minute(data.open_time),closing=endMinute(data.close_time);
        for(let index=0;index<timeRows.length;index++){
          const original=timeRows[index],slot=slots[index];
          const kind=reservationKind(slot),group=identity(slot);
          let end=endAt(index,slot),lastSlot=slot;
          if(kind&&group){
            while(end+1<timeRows.length){
              const next=slots[end+1];
              if(reservationKind(next)!==kind||identity(next)!==group)break;
              end=endAt(end+1,next);
              lastSlot=next;
            }
          }
          if(end<firstVisible){index=end;continue;}
          const start=Math.max(index,firstVisible),row=timeRows[start];
          const clipped=start!==index;
          const last=timeRows[end];
          const key=landscape?row.key:courtRow.key;
          const cells=landscape?courtRow.cells:row.cells;
          const closed=!slot&&(row.time.startMin<opening||row.time.startMin>=closing);
          cells.push({key,court,slot:clipped&&!kind?null:slot,kind,closed,span:end-start+1,start:row.time.start,end:last.time.end,
            reservationStart:clipped&&(slot?.reservation_start||original.time.start),reservationEnd:lastSlot?.reservation_end});
          if(kind==='hosted_open_play'&&end===start)row.height=118;
          index=end;
        }
        return courtRow;
      });
      return landscape?courtRows:timeRows.slice(firstVisible);
    }

    function renderReservation(node,cell,landscape) {
      const {court,slot,kind,start,end,span}=cell;
      const displayStart=cell.reservationStart||(slot.reservation_start&&slot.reservation_start>start?slot.reservation_start:start);
      const reservationEnd=cell.reservationEnd;
      const displayEnd=reservationEnd&&reservationEnd!=='00:00'&&(end==='00:00'||reservationEnd<end)?reservationEnd:end;
      const range=humanTime(displayStart)+' – '+humanTime(displayEnd);
      const label=kind==='blocked'&&slot.label==='Maintenance'?'Maintenance':reservationLabels[kind]||'Reserved';
      const hosted=kind==='hosted_open_play'?slot.hosted_open_play:null;
      const sourceId=Number(slot.event?.id||0);
      const title=hosted?.title||(['open_play','tournament'].includes(kind)?slot.event?.title:'')||label;
      const statusTitle=kind==='hold'&&slot.status==='held'?'Temporarily held':title;
      const aria=esc(statusTitle+' · '+court.name+' · '+range);
      const detailsKey=token({court_id:court.id,start_time:start,end_time:end})+':'+(identity(slot)||kind);
      const classes='vg-reservation vg-reservation-'+esc(kind)+(span===1?' vg-reservation-short':'');
      const strong='<strong>'+(kind==='hold'?'<span class="vg-hold-clock" aria-hidden="true"></span>':'')+esc(title)+'</strong>';
      let html;
      if(hosted){
        const link=global.PikolBookingPurpose?.safeEventRegistrationURL(hosted.event_registration_url ?? hosted.reclub_url);
        const hours='<span class="vg-reservation-range">'+esc(range)+'</span>';
        const fee=hosted.player_fee!=null?'<span class="vg-reservation-fee">'+(Number(hosted.player_fee)===0?'Free':'<span class="vg-price-full">'+money(hosted.player_fee)+' per player</span><span class="vg-price-compact" aria-label="'+esc(money(hosted.player_fee)+' per player')+'">'+compactMoney.format(hosted.player_fee)+'/p</span>')+'</span>':'';
        const content=landscape?strong+'<span class="vg-reservation-meta">'+hours+fee+'</span>':hours+strong+fee;
        html='<article class="'+classes+'">'+content+
          (link?'<a class="vg-join" href="'+esc(link)+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc('Join Open Play: '+title)+'"><span>Join<span class="vg-join-network"> Open Play</span></span></a>':'')+'</article>';
      }else if(kind==='booking'||kind==='private_event'){
        rangeDetails.set(detailsKey,{court:court.name,date,start:displayStart,end:displayEnd,kind,slot,label});
        html='<button type="button" class="'+classes+'" data-vg-details="'+esc(detailsKey)+'" aria-label="'+aria+'">'+strong+'<span class="vg-reservation-range">'+esc(range)+'</span></button>';
      }else if(kind==='open_play'&&sourceId>0){
        html='<button type="button" class="'+classes+'" data-op-join="'+sourceId+'" aria-label="'+esc('Register for '+title+' · '+range)+'">'+strong+'<span class="vg-reservation-range">'+esc(range)+'</span></button>';
      }else if(kind==='tournament'&&sourceId>0){
        html='<button type="button" class="'+classes+'" data-home-event="tournament:'+sourceId+'" aria-label="'+aria+'">'+strong+'<span class="vg-reservation-range">'+esc(range)+'</span></button>';
      }else{
        const groupLabel=kind==='hold'?' role="group" aria-label="'+aria+'"':'';
        html='<div class="'+classes+'"'+groupLabel+'>'+strong+'<span class="vg-reservation-range">'+esc(range)+'</span></div>';
      }
      setContent(node,html);
    }

    function syncAvailableButton(button,slot,selected){
      button.classList.toggle('vg-available',!selected);
      button.classList.toggle('vg-selected',selected);
      button.setAttribute('aria-pressed',String(selected));
      const label=selected?'Selected':'Available';
      const price=compactMoney.format(slot.price);
      button.setAttribute('aria-label',[slot.venue_name,slot.court_name].filter(Boolean).join(' · ')+' '+humanTime(slot.start_time)+' to '+humanTime(slot.end_time)+', '+label+', '+price);
      if(button.children[0].textContent!==label)button.children[0].textContent=label;
      if(button.children[1].textContent!==price)button.children[1].textContent=price;
    }

    function renderSlot(node,cell) {
      const {court,slot,start,end,closed}=cell;
      const item={court_id:court.id,venue_id:Number(court.venue_id),venue_name:venues.find(v=>v.id===Number(court.venue_id))?.name,
        court_name:court.name,start_time:start,end_time:end,price:slot?.price,bookable:!!slot?.bookable};
      const id=token(item);
      const allowed=item.bookable&&court.status==='active';
      const label=cellLabels[slot?.status]||(court.status==='maintenance'?'Maintenance':closed?'Closed':'Unavailable');
      if(allowed){
        slotButtons.set(id,item);
        setContent(node,'<button type="button" class="vg-cell" data-cell="'+esc(id)+'"><span class="vg-slot-status"></span><span class="vg-slot-rate"></span></button>');
        syncAvailableButton(node.firstElementChild,item,selection.has(id));
      }else{
        setContent(node,'<span class="vg-cell vg-unavailable">'+esc(label)+'</span>');
      }
    }

    function renderCourtHeader(node,court,compact) {
      const photo=court.thumbnail_url||court.image_url;
      const rates=(court.pricing_periods||[]).map(p=>Number(p.rate)).filter(Number.isFinite);
      const min=Math.min(...rates),max=Math.max(...rates);
      const format=compact?price=>compactMoney.format(price):money;
      const hourly=rates.length?format(min)+(max>min?'–'+format(max):'')+'/hr':court.description||court.surface||'Court photos';
      setContent(node,'<button type="button" class="vg-court-header" data-gallery="'+court.id+'" aria-label="View photos of '+esc(court.name)+'"><img src="'+esc(global.PikolVenueUI.photoUrl(photo,'court',c.assetUrl))+'" '+global.PikolVenueUI.fallbackAttr('court')+' width="96" height="64" loading="lazy" alt=""><span><strong>'+esc(court.name)+'</strong><small>'+esc(hourly)+'</small></span></button>');
    }

    function timeHeader(node,time,landscape){
      node.scope=landscape?'col':'row';
      node.className=landscape?'vg-timeline-time':'vg-time';
      node.dataset.vgTime=time.start;
      const start=humanTime(time.start),end=humanTime(time.end);
      const label=value=>landscape?value.replace(/\s+(?=[AP]M$)/i,''):value;
      const closing=time.endMin===1440?' data-vg-closing':'';
      node.setAttribute('aria-label',start+' to '+end);
      setContent(node,'<span>'+esc(label(start))+'</span>'+
        '<small class="vg-time-end"'+closing+'>'+esc(label(end))+'</small>');
    }

    function landscapeLayout(){return !phone&&scroller.clientWidth>=860&&!!landscapeMedia?.matches;}

    function renderMatrix(landscape=landscapeLayout()){
      const venueGroups=venues.map(venue=>({key:String(venue.id),venue,courts:visibleCourts(venue)}));
      const courts=venueGroups.flatMap(group=>group.courts);
      const portraitGroups=venueGroups.filter(group=>group.courts.length);
      const firstCourts=new Set(portraitGroups.map(group=>group.courts[0].id));
      const lastCourts=new Set(portraitGroups.map(group=>group.courts.at(-1).id));
      function markCourtColumn(node,court){
        node.dataset.vgCourtVenue=court.venue_id;
        node.classList.toggle('vg-group-start',firstCourts.has(court.id));
        node.classList.toggle('vg-group-end',lastCourts.has(court.id));
      }
      const loadingDate=data?.date&&data.date!==date;
      const allTimes=courts.length?scheduleTimes(courts):[];
      const clock=facilityClock();
      const today=!loadingDate&&clock?.date===data?.date&&clock?.date===date;
      const firstVisible=today?allTimes.findIndex(time=>time.startMin>clock.minutes):0;
      const cutoff=allTimes[firstVisible]?.startMin;
      const hasRemaining=!today||firstVisible>=0&&courts.some(court=>
        (court.slots||[]).some(slot=>endMinute(slot.end)>cutoff)||(court.events||[]).some(event=>endMinute(event.end_time)>cutoff)
      );
      const times=hasRemaining?allTimes.slice(firstVisible):[];
      queuePhoneRollover(clock,times[0]);
      matrix.hidden=!times.length;
      matrix.inert=!!loadingDate;
      matrix.classList.toggle('vg-matrix-updating',!!loadingDate);
      matrix.classList.toggle('vg-matrix-landscape',landscape);
      matrix.dataset.denseTimeline=String(times.length>24);
      matrixMessage.hidden=!!times.length;
      schedule.dataset.courtCount=String(times.length?courts.length:0);
      schedule.dataset.layout=landscape?'landscape':'portrait';
      schedule.style.setProperty('--vg-courts',String(courts.length));
      schedule.style.setProperty('--vg-time-count',String(times.length));
      rangeDetails.clear();
      slotButtons.clear();
      if(!times.length){
        if(data){
          const message=today&&courts.length?'No more court times today':'No courts are currently available.';
          setContent(matrixMessage,'<div class="empty" role="status">'+message+'</div>');
        }else setContent(matrixMessage,'<div class="vg-matrix-skeleton" role="status"><span class="sr-only">Loading the court schedule</span></div>');
        return;
      }
      const matrixLabel='Court availability · '+humanDate(date);
      if(caption.textContent!==matrixLabel)caption.textContent=matrixLabel;
      const headers=landscape?[{key:'courts'},...times.map(time=>({key:timeKey(time),time}))]:
        [{key:'time'},...courts.map(court=>({key:String(court.id),court}))];
      const columnGroups=landscape?[{key:'timeline',columns:headers}]:[
        {key:'time',columns:headers.slice(0,1)},
        ...portraitGroups.map(group=>({key:group.key,columns:group.courts.map(court=>({key:String(court.id)}))}))
      ];
      keyed(matrix,columnGroups,'colgroup',(group,{columns})=>{
        keyed(group,columns,'col',(col,{key})=>{
          col.className=key==='courts'?'vg-timeline-court-col':key==='time'?'vg-time-col':'';
        });
      },matrix.querySelectorAll(':scope > colgroup'),matrixHead);
      const headRows=landscape?[{key:'timeline'}]:[{key:'groups'},{key:'courts'}];
      keyed(matrixHead,headRows,'tr',(row,{key})=>{
        if(key==='groups'){
          row.className='vg-group-headings';
          keyed(row,[{key:'time'},...portraitGroups],'th',(th,group)=>{
            if(group.venue){
              th.className='vg-venue-heading';
              th.scope='colgroup';
              th.colSpan=group.courts.length;
              th.dataset.vgVenueGroup=group.venue.id;
              setContent(th,'<span>'+esc(group.venue.name)+'</span>');
            }else{
              th.scope='col';
              th.rowSpan=2;
              th.className='vg-time';
              setContent(th,'Time');
            }
          });
        }else if(key==='courts'){
          row.className='vg-court-headings';
          keyed(row,headers.slice(1),'th',(th,{court})=>{
            th.scope='col';
            th.className='';
            markCourtColumn(th,court);
            renderCourtHeader(th,court,false);
          });
        }else{
          row.className='vg-timeline-headings';
          keyed(row,headers,'th',(th,{time})=>{
            if(time)timeHeader(th,time,true);
            else{
              th.className='vg-timeline-courts';
              th.scope='col';
              setContent(th,'Courts');
            }
          });
        }
      });
      const bodies=landscape?venueGroups:[{key:'portrait',courts}];
      keyed(matrix,bodies,'tbody',(tbody,group)=>{
        tbody.className=landscape?'vg-venue-group':'vg-portrait-body';
        if(group.venue)tbody.dataset.vgVenueGroup=group.venue.id;
        const rows=layoutFor(group.courts,allTimes,landscape,firstVisible);
        if(landscape){
          rows.unshift({key:'venue-heading',venueHeading:group.venue});
          if(!group.courts.length)rows.push({key:'empty-venue',emptyVenue:true});
        }
        keyed(tbody,rows,'tr',(row,position)=>{
          if(position.venueHeading){
            row.className='vg-venue-band';
            keyed(row,[{key:'title'}],'th',node=>{
              node.scope='rowgroup';
              node.className='vg-venue-heading';
              node.colSpan=headers.length;
              setContent(node,'<span>'+esc(position.venueHeading.name)+'</span>');
            });
            return;
          }
          if(position.emptyVenue){
            row.className='vg-empty-venue';
            keyed(row,[{key:'empty-venue'}],'td',node=>{
              node.colSpan=headers.length;
              setContent(node,'No public courts at this venue.');
            });
            return;
          }
          row.className=position.height>0?'vg-row-tall':'';
          const axis=landscape?{key:'court',courtHeader:position.court}:{key:'time',time:position.time};
          keyed(row,[axis,...position.cells],cell=>cell.time||cell.courtHeader?'th':'td',(node,cell)=>{
            if(cell.time)timeHeader(node,cell.time,false);
            else if(cell.courtHeader){
              node.scope='row';
              node.className='vg-timeline-court';
              renderCourtHeader(node,cell.courtHeader,true);
            }else{
              node.className=cell.kind?'vg-range-cell':'vg-slot-cell';
              if(!landscape){
                markCourtColumn(node,cell.court);
                node.classList.toggle('vg-group-bottom',cell.end===times.at(-1).end);
              }
              const spanAttribute=landscape?'colSpan':'rowSpan';
              if(node[spanAttribute]!==cell.span)node[spanAttribute]=cell.span;
              if(cell.kind)renderReservation(node,cell,landscape);
              else renderSlot(node,cell);
            }
          });
        });
      },matrix.tBodies);
      highlightVenue();
    }

    const rotateMatrix=()=>{
      if(!scroller.clientWidth)return;
      const landscape=landscapeLayout(),previous=schedule.dataset.layout;
      if(previous===(landscape?'landscape':'portrait')){
        if(pendingTarget!==null)scrollToVenue(pendingTarget);
        return;
      }
      const focused=document.activeElement;
      const action=matrix.contains(focused)&&['data-cell','data-gallery','data-vg-details','data-op-join','data-home-event','href']
        .find(attribute=>focused.hasAttribute(attribute));
      const value=action&&focused.getAttribute(action);
      if(previous==='portrait')portraitScroll=scroller.scrollLeft;
      renderMatrix(landscape);
      if(!landscape)scroller.scrollLeft=portraitScroll;
      if(pendingTarget!==null)scrollToVenue(pendingTarget);
      if(action){
        const equivalent=Array.from(matrix.querySelectorAll('['+action+']')).find(node=>node.getAttribute(action)===value);
        (equivalent||scroller).focus({preventScroll:true});
      }
    };
    if(global.ResizeObserver)new global.ResizeObserver(rotateMatrix).observe(scroller);
    global.addEventListener('resize',rotateMatrix,{passive:true});
    if(landscapeMedia?.addEventListener)landscapeMedia.addEventListener('change',rotateMatrix);
    else landscapeMedia?.addListener?.(rotateMatrix);
    if(phone){
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)updatePhoneSchedule();});
      global.addEventListener('pageshow',event=>{if(event.persisted)updatePhoneSchedule();});
    }

    function showDetails(details){
      if(!details)return;
      const {court,date,start,end,kind,slot,label}=details;
      const name=kind==='booking'?slot.customer_display_name:'';
      const status={approved:'Confirmed',confirmed:'Confirmed',completed:'Completed',no_show:'No-show',walk_in:'Walk-in'};
      const body=(name?'<div class="vg-booking-name"><span>Booked by</span><strong>'+esc(name)+'</strong></div>':'')+
        '<dl class="vg-booking-details"><div><dt>Date</dt><dd>'+humanDate(date)+'</dd></div><div><dt>Court</dt><dd>'+esc(court)+'</dd></div><div><dt>Time</dt><dd>'+esc(humanTime(start)+' – '+humanTime(end))+'</dd></div><div><dt>Status</dt><dd>'+esc(status[slot.reservation_status]||label)+'</dd></div></dl>';
      const dialog=global.PikolVenueUI.dialog(kind==='private_event'?'Private Event':'Booking Details',body);
      dialog.classList.add('vg-details-dialog');
    }

    function render(){
      renderVenues();
      renderMatrix();
      renderSummary();
      if(pendingTarget!==null&&scroller.clientWidth)scrollToVenue(pendingTarget);
    }
    async function refresh(){
      const ticket=++request,newDate=c.date();
      if(!changeDate(newDate)){c.setDate(date);return;}
      const requestedDate=date,changingDate=data?.date&&data.date!==requestedDate;
      if(!data||changingDate){host.setAttribute('aria-busy','true');button.disabled=true;render();}
      try {
        const [vs,availability]=await Promise.all([api('/api/venues'),api('/api/availability?date='+encodeURIComponent(requestedDate))]);
        if(ticket!==request||date!==requestedDate)return;
        data=availability;venues=visibleVenues(vs);sampleClock(data);
        const expired=removeExpiredSelections(facilityClock());
        if(expired)queueQuote();
        c.received(data);
        if(ticket!==request||date!==requestedDate)return;
        c.scheduleExpiry(data);
        if(requestedCourt!==null){
          const target=data.courts.find(ct=>ct.id===requestedCourt);
          requestedCourt=null;
          if(target&&courtVisible(target)&&selectVenue(Number(target.venue_id),false))pendingTarget=Number(target.venue_id);
        }
        if(!venues.some(v=>v.id===venueId&&v.status==='active')){
          venueId=venues.find(v=>visibleCourts(v).length)?.id??venues[0]?.id??null;
        }
        let lost=0;
        for(const [k,s] of selection){
          const venue=venues.find(v=>v.id===s.venue_id);
          const court=venue&&data.courts.find(ct=>ct.id===s.court_id&&Number(ct.venue_id)===venue.id&&ct.status==='active');
          const cell=court?.slots.find(sl=>sl.start===s.start_time&&sl.end===s.end_time&&sl.bookable);
          if(!cell){selection.delete(k);lost++;}
          else{s.price=cell.price;s.court_name=court.name;s.venue_name=venue.name;}
        }
        if(lost){quote=null;key=null;quoteSerial++;clearTimeout(quoteTimer);toast(lost+' selected time'+(lost===1?' is':'s are')+' no longer available. Your selection has been updated.','warning');}
        render();if(selection.size)queueQuote();
      }catch(e){if(ticket!==request)return;if(data&&!changingDate){toast(e.message,'warning');return;}
        button.disabled=true;matrixMessage.hidden=false;setContent(matrixMessage,'<div class="empty"><strong>Availability could not load</strong><p>'+esc(e.message)+'</p><button type="button" class="btn btn-outline" data-vg-retry>Retry</button></div>');}
      finally{if(ticket===request)host.setAttribute('aria-busy','false');}
    }
    function checkout(access){
      if(!selection.size||busy||review||matrix.inert)return;
      if(!access){c.startCheckout('court', null, checkout);return;}
      checkoutAccess=access;
      const purpose=global.PikolBookingPurpose;
      let submitted=false;
      const dlg=c.modal({
        title:'Review your booking',protectCheckout:true,wide:true,locked:true,body:purpose.checkoutHtml(),initialFocus:'[name="booking_purpose"]:checked',
        confirmText:'Reserve all selected slots',cancelText:'Go back',onCancel:()=>!busy,
        onClose:()=>{
          const closedReview=review;
          review=null;closeReview=null;checkoutAccess=null;draftVenue=bookingVenue()?.id;
          try {draft=submitted?{}:closedReview?.saveDraft()??{};}
          finally {queueQuote();}
        },
        onConfirm:async()=>{
          const payload=expected(true);
          if(!payload)return false;
          if(!selection.size)throw new Error('Choose available court times to continue.');
          const q=currentQuote(payload);
          if(!q){queueQuote(true);throw new Error('Review the updated total before reserving the court times.');}
          const body={...payload,players:payload.booking_purpose==='just_playing'?review.players():1,notes:review.notes(),
            expected_amount:q.amount,expected_quote_token:q.quote_token,use_credit:!!(access.private_benefits&&review.useCredit())};
          const context=JSON.stringify([body,access.checkout_token]);
          if(!key||idempotencyContext!==context){key=crypto.randomUUID?crypto.randomUUID():Date.now()+'_'+Math.random().toString(36).slice(2);idempotencyContext=context;}
          busy=true;
          try {
            const booking=await api('/api/booking-groups',{method:'POST',body:{...body,idempotency_key:key},checkoutToken:access.checkout_token});
            submitted=true;clear();
            toast(booking.payment_required?'All selected times are held. Complete one payment before the timer expires.':'Booking confirmed.','success');
            if(booking.payment_required)c.queueBookingStep(()=>c.paymentDialog(booking,access),250);
            else c.queueBookingStep(()=>c.showCheckoutConfirmation(booking,'Booking confirmed'));
          } catch(e) {
            if(!submitted&&/quote|price|pricing|amount|available/i.test(e.message)){quote=null;queueQuote(true);refresh();}
            throw e;
          } finally {busy=false;renderSummary();}
        }
      });
      closeReview=dlg.close;
      review=purpose.mount(dlg.host,{money,esc,humanTime,humanDate,creditHtml:(...args)=>c.checkoutCreditHtml(access,...args),
        maximumPlayers:data?.maximum_players,
        draft:draftVenue===bookingVenue()?.id?{...draft,use_credit:false}:{},onChange:()=>queueQuote()});
      renderSummary();queueQuote(true);
    }
    host.addEventListener('click',e=>{
      if(e.target.closest('[data-vg-checkout]')){checkout();return;}
      const locationButton=e.target.closest('[data-location]');if(locationButton){const venue=venues.find(v=>v.id===Number(locationButton.dataset.location));if(venue)global.PikolVenueUI.maps(venue);return;}
      const details=e.target.closest('[data-vg-details]');if(details){showDetails(rangeDetails.get(details.dataset.vgDetails));return;}
      const v=e.target.closest('[data-venue]');if(v){selectVenue(Number(v.dataset.venue));return;}
      const b=e.target.closest('[data-cell]');if(b&&!b.disabled&&!matrix.inert){
        const found=slotButtons.get(b.dataset.cell);
        if(!found?.bookable)return;
        const clock=facilityClock();
        if(clock&&(date<clock.date||date===clock.date&&minute(found.start_time)<=clock.minutes)){
          updatePhoneSchedule();
          return;
        }
        const k=token(found);
        if(selection.has(k))selection.delete(k);
        else{
          const conflict=selections().find(slot=>slot.venue_id!==found.venue_id&&
            minute(slot.start_time)<endMinute(found.end_time)&&minute(found.start_time)<endMinute(slot.end_time));
          if(conflict){
            const label=[conflict.venue_name,conflict.court_name,humanTime(conflict.start_time)+' – '+humanTime(conflict.end_time)].filter(Boolean).join(' · ');
            const message='This time overlaps with '+label+'. Choose a different time.';
            selectionAnnouncement.textContent=message;
            toast(message,'warning');
            return;
          }
          selection.set(k,found);
          venueId=found.venue_id;
        }
        renderVenues();highlightVenue();
        key=null;syncAvailableButton(b,found,selection.has(k));queueQuote();return;}
      const card=e.target.closest('[data-card]');
      if(card&&!e.target.closest('button,a,.vg-rate-disclosure')){selectVenue(Number(card.dataset.card));return;}
      const gallery=e.target.closest('[data-gallery]');if(gallery){
        const ct=(data?.courts||[]).find(ct=>Number(ct.id)===Number(gallery.dataset.gallery)&&courtVisible(ct));
        if(ct)global.PikolVenueUI.gallery(ct,ct.images,c.assetUrl);
      }
      if(e.target.closest('[data-vg-retry]'))refresh();
    });
    return {refresh,render,changeDate,clear,invalidateQuote,hasSelection:()=>selection.size>0,renderCheckout:()=>{if(review)renderSummary();},closeCheckout:()=>{closeReview?.();draft={};draftVenue=null;queueQuote();},chooseCourt:id=>{const ct=(data?.courts||[]).find(c=>c.id===Number(id));if(ct&&!courtVisible(ct))return;if(ct)selectVenue(Number(ct.venue_id));else requestedCourt=Number(id);},getData:()=>data};
  }
  global.PikolVenueMatrix={install};
})(window);
