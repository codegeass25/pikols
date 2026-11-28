(function(global){
  'use strict';
  function install(c) {
    const {esc,money,humanTime,humanDate,api,toast}=c,host=document.getElementById('venue-booking');
    let venues=[],venueId=null,data=null,selection=new Map(),quote=null,quoteSerial=0,request=0,date=c.date(),busy=false,key=null,quoteTimer=null,requestedCourt=null;
    let review=null, closeReview=null, draft={}, draftVenue=null, quoteStamp='', quoteTask=null, quoteError='', idempotencyContext='';
    host.innerHTML='<section class="vg-booking-section vg-venue-section" aria-labelledby="vg-venue-title"><div class="vg-section-head"><h2 id="vg-venue-title">Select a Venue</h2></div><div class="vg-venues" id="vg-venue-rail" role="region" aria-label="Venue cards" tabindex="0"></div><div class="vg-venue-carousel-controls" hidden><button class="vg-venue-step" type="button" data-vg-carousel="prev" aria-controls="vg-venue-rail" aria-label="Previous venue">‹</button><div class="vg-venue-pages" role="group" aria-label="Browse venues"></div><button class="vg-venue-step" type="button" data-vg-carousel="next" aria-controls="vg-venue-rail" aria-label="Next venue">›</button></div></section><section class="vg-booking-section vg-schedule-section" aria-labelledby="vg-schedule-title"><div class="vg-section-head"><h2 id="vg-schedule-title">Court Schedule</h2><div class="vg-date-host"></div></div><p class="vg-schedule-help">Select a time to book. Choose a court name to see photos.</p><div class="vg-legend" aria-label="Availability legend"><span class="vg-key-available">Available</span><span class="vg-key-selected">Selected</span><span class="vg-key-booked">Booked</span><span class="vg-key-hosted">Hosted Open Play</span><span class="vg-key-smart">Smart Open Play</span><span class="vg-key-private">Private Event</span><span class="vg-key-held">Pending</span><span class="vg-key-blocked">Blocked</span></div><div class="vg-matrix-scroll" role="region" tabindex="0" aria-label="Court availability"></div><div class="vg-selection-live sr-only" aria-live="polite"></div></section>';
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
    const playersInput=document.getElementById('bk-players'),notesInput=document.getElementById('bk-notes');
    function token(s){return s.court_id+':'+s.start_time+':'+s.end_time;}
    function selections(){return [...selection.values()].sort((a,b)=>a.start_time.localeCompare(b.start_time)||a.court_id-b.court_id);}
    function clear(){selection.clear();quote=null;key=null;quoteSerial++;render();}
    function changeDate(next){if(next===date)return true;if(selection.size&&!confirm('Changing date clears your selected court times. Continue?'))return false;date=next;clear();return true;}
    function selectVenue(id){if(id===venueId||venues.find(v=>v.id===id)?.status!=='active')return;if(selection.size&&!confirm('Changing venue clears your selected court times. Continue?'))return;selection.clear();quote=null;key=null;quoteSerial++;clearTimeout(quoteTimer);venueId=id;render();browseVenue(venues.findIndex(venue=>venue.id===id));}
    function currentVenue(){return venues.find(v=>v.id===venueId);}
    // Public listing: never show inactive venues or inactive/retired courts.
    // Maintenance courts remain visible (but unbookable). Admin retains every record.
    function courtVisible(ct){return ct.status==='active'||ct.status==='maintenance';}
    function visibleCourts(venue){return (data?.courts||[]).filter(ct=>ct.venue_id===venue.id&&courtVisible(ct));}
    function eligible(){const venue=currentVenue();return venue?visibleCourts(venue):[];}
    function visibleVenues(rows){return (Array.isArray(rows)?rows:[]).filter(v=>v.status==='active'&&visibleCourts(v).length>0);}
    function expected(report=false){
      const purpose=review?review.read(report):{booking_purpose:'just_playing'};
      return purpose&&{...purpose,date,venue_id:venueId,selections:selections().map(s=>({court_id:s.court_id,start_time:s.start_time,end_time:s.end_time}))};
    }
    function stamp(payload){
      const config=currentVenue()?.booking_configuration;
      const eventFee=payload?.booking_purpose==='private_event'&&[config?.private_event_fee_enabled,config?.private_event_fee_amount,config?.private_event_fee_description];
      return JSON.stringify([payload,selections().map(slot=>slot.price),eventFee]);
    }
    function currentQuote(payload){return payload&&quote&&quoteStamp===stamp(payload)?quote:null;}
    async function refreshQuote(payload,signature,serial){
      try {
        const q=await api('/api/booking-groups/quote',{method:'POST',body:payload});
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
      if(selection.size&&c.signedIn()&&payload&&(currentQuote(payload)||(quoteTask?.signature===signature&&quoteTask.serial===quoteSerial)))return;
      quote=null;quoteError='';quoteTask=null;
      const serial=++quoteSerial;
      clearTimeout(quoteTimer);
      if(selection.size&&c.signedIn()&&payload){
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
      const list=selections(),payload=expected(),q=currentQuote(payload);
      button.disabled=busy||!list.length||matrix.inert;
      quickCheckout.hidden=!list.length;
      const count=list.length+(list.length===1?' slot':' slots')+' selected';
      if(selectionAnnouncement.textContent!==count)selectionAnnouncement.textContent=count;
      if(selectedCount.textContent!==count)selectedCount.textContent=count;
      const estimate=compactMoney.format(q?.court_rental_amount??q?.amount??list.reduce((total,slot)=>total+Number(slot.price||0),0));
      if(estimatedTotal.textContent!==estimate)estimatedTotal.textContent=estimate;
      if(review){
        review.setContext({venue:currentVenue(),date,selections:list});
        const reviewedPayload=expected(),reviewedQuote=currentQuote(reviewedPayload);
        const status=!list.length?'Choose available court times to continue.':!reviewedPayload?'Complete the required details to see your total.':reviewedQuote?'':quoteError||'Calculating your total…';
        review.paintInvoice(reviewedQuote,status);
      }
    }

    const rail=host.querySelector('.vg-venues');
    const carousel=host.querySelector('.vg-venue-carousel-controls');
    const venuePages=carousel.querySelector('.vg-venue-pages');
    const previousVenue=carousel.querySelector('[data-vg-carousel="prev"]');
    const nextVenue=carousel.querySelector('[data-vg-carousel="next"]');
    const compactMoney=new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP',minimumFractionDigits:0,maximumFractionDigits:2});
    const scroller=host.querySelector('.vg-matrix-scroll');
    const schedule=host.querySelector('.vg-schedule-section');
    const landscapeMedia=global.matchMedia?.('(min-width: 760px) and (orientation: landscape)');
    const rangeDetails=new Map();
    const slotButtons=new Map();
    const matrix=document.createElement('table');
    matrix.className='vg-matrix';
    matrix.hidden=true;
    const caption=matrix.createCaption();
    caption.className='sr-only';
    const columns=matrix.appendChild(document.createElement('colgroup'));
    const columnHeading=matrix.createTHead().insertRow();
    const matrixBody=matrix.createTBody();
    const matrixMessage=document.createElement('div');
    matrixMessage.className='vg-schedule-message';
    scroller.append(matrix,matrixMessage);

    function keyed(parent, items, tag, update) {
      const remaining=new Map(Array.from(parent.children,node=>[node.dataset.renderKey,node]));
      let cursor=parent.firstElementChild;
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

    function venueCards(){return Array.from(rail.querySelectorAll('[data-card]'));}

    function carouselStops(cards){
      const max=Math.max(0,rail.scrollWidth-rail.clientWidth);
      const firstLeft=cards[0]?.getBoundingClientRect().left||0;
      return cards.map(card=>Math.min(max,card.getBoundingClientRect().left-firstLeft));
    }

    function carouselIndex(cards){
      const stops=carouselStops(cards);
      let nearest=0;
      for(let index=1;index<stops.length;index++){
        if(Math.abs(stops[index]-rail.scrollLeft)<Math.abs(stops[nearest]-rail.scrollLeft))nearest=index;
      }
      return nearest;
    }

    function updateCarousel(){
      const max=rail.scrollWidth-rail.clientWidth;
      const enabled=max>1&&venues.length>1;
      previousVenue.disabled=!enabled||rail.scrollLeft<=1;
      nextVenue.disabled=!enabled||rail.scrollLeft>=max-1;
      const visible=enabled?carouselIndex(venueCards()):0;
      for(const [index,dot] of Array.from(venuePages.children).entries()){
        if(index===visible)dot.setAttribute('aria-current','true');
        else dot.removeAttribute('aria-current');
      }
    }

    function browseVenue(index,focus=false){
      const cards=venueCards();
      if(rail.scrollWidth<=rail.clientWidth+1||!cards.length)return;
      index=Math.max(0,Math.min(index,cards.length-1));
      const behavior=global.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
      rail.scrollTo({left:carouselStops(cards)[index],behavior});
      if(focus)cards[index].querySelector('[data-venue]').focus({preventScroll:true});
    }

    rail.addEventListener('scroll',updateCarousel,{passive:true});
    global.addEventListener('resize',updateCarousel);
    rail.addEventListener('keydown',event=>{
      if(rail.scrollWidth<=rail.clientWidth+1||event.altKey||event.ctrlKey||event.metaKey||
        (event.target!==rail&&!event.target.matches('[data-venue]')))return;
      const current=carouselIndex(venueCards());
      const targets={ArrowLeft:current-1,ArrowRight:current+1,Home:0,End:venues.length-1};
      if(!Object.hasOwn(targets,event.key))return;
      event.preventDefault();
      browseVenue(targets[event.key],true);
    });

    function renderVenues() {
      const items=venues.map(venue=>({key:String(venue.id),venue}));
      if(!items.length&&data)items.push({key:'empty'});
      if(!items.length)for(let i=0;i<2;i++)items.push({key:'skeleton-'+i});
      keyed(rail,items,'article',(card,{key,venue})=>{
        if(!venue){
          card.className=key==='empty'?'empty':'vg-venue-skeleton';
          setContent(card,key==='empty'?'No current venues. Please contact the club.':'<div aria-hidden="true"></div><span class="sr-only">Loading venues</span>');
          return;
        }
        const v=venue,selected=v.id===venueId,photo=v.card_image_url||v.image_url;
        const location=v.location_label||v.address||'View location';
        const mapsURL=global.PikolVenueUI.safeMapsURL(v.maps_url);
        const maps='<button type="button" class="vg-location-action" data-location="'+v.id+'"'+(mapsURL?'':' disabled')+' title="'+esc(mapsURL?'View venue location':'Location not configured')+'"><img class="vg-google-pin" src="assets/booking/maps-pin.svg" alt="" width="20" height="26"><span>'+esc(location)+'</span>'+(mapsURL?'<span aria-hidden="true">↗</span>':'')+'</button>';
        const rates=(v.pricing_summary||[]).map(p=>'<div class="vg-rate-period"><span><strong>'+esc(p.label)+'</strong><small>'+humanTime(p.start)+' – '+humanTime(p.end)+'</small></span><b>'+money(p.min_rate)+(p.max_rate>p.min_rate?'–'+money(p.max_rate):'')+'<em>/hr</em></b></div>').join('');
        const pricing=rates?'<div class="vg-venue-pricing" aria-label="All configured hourly prices">'+rates+'</div>':'<p class="vg-rate-empty">No bookable court rates configured</p>';
        card.dataset.card=v.id;
        setContent(card,'<button type="button" class="vg-venue-select" data-venue="'+v.id+'"><span class="vg-venue-photo"><img src="'+esc(global.PikolVenueUI.photoUrl(photo,'venue',c.assetUrl))+'" '+global.PikolVenueUI.fallbackAttr('venue')+' alt="'+esc(photo?v.name+' venue':v.name+' illustrative venue image')+'" width="640" height="360" loading="lazy" decoding="async">'+(!photo?'<span class="vg-image-disclaimer">Illustrative image</span>':'')+'<span class="vg-venue-badge"></span></span><span class="vg-venue-copy"><strong>'+esc(v.name)+'</strong><span>'+esc(v.description||visibleCourts(v).length+' listed courts')+'</span></span></button><div class="vg-venue-meta">'+maps+pricing+'</div>');
        card.className='vg-venue'+(selected?' is-selected':'');
        card.querySelector('.vg-venue-select').setAttribute('aria-pressed',String(selected));
        const badge=card.querySelector('.vg-venue-badge');
        badge.classList.toggle('vg-badge-selected',selected);
        badge.textContent=selected?'Selected':'';
        badge.hidden=!selected;
      });
      rail.dataset.venueCount=String(venues.length);
      carousel.hidden=venues.length<2;
      keyed(venuePages,venues.map((venue,index)=>({key:String(venue.id),venue,index})),'button',(dot,{venue,index})=>{
        dot.type='button';
        dot.dataset.vgVenueIndex=index;
        dot.setAttribute('aria-controls','vg-venue-rail');
        dot.setAttribute('aria-label','Show '+venue.name);
      });
      updateCarousel();
    }

    const reservationLabels={
      booking:'Booked',hosted_open_play:'Hosted Open Play',private_event:'Private Event',
      open_play:'Smart Open Play',tournament:'Tournament',hold:'Pending',blocked:'Blocked'
    };
    const cellLabels={maintenance:'Maintenance',inactive:'Inactive',past:'Unavailable',unconfigured:'Unavailable'};
    const reservationKinds={booked:'booking',held:'hold',pending:'hold',blocked:'blocked',open_play:'open_play',tournament:'tournament'};
    function reservationKind(slot){return slot?.reservation_kind||reservationKinds[slot?.status];}
    function identity(slot){
      if(!slot)return null;
      return slot.reservation_key||(['open_play','tournament'].includes(slot.event?.type)&&slot.event.id?slot.event.type+':'+slot.event.id:null);
    }

    function timeKey(slot){return slot.start+'|'+slot.end;}

    function layoutFor(courts,times,landscape) {
      const timeRows=times.map(time=>({key:timeKey(time),time,cells:[],height:0}));
      const courtRows=courts.map(court=>{
        const courtRow={key:String(court.id),court,cells:[]};
        const slots=new Map(court.slots.map(slot=>[timeKey(slot),slot]));
        for(let index=0;index<timeRows.length;index++){
          const row=timeRows[index],slot=slots.get(row.key);
          const kind=reservationKind(slot),group=identity(slot);
          let end=index;
          if(kind&&group){
            while(end+1<timeRows.length){
              const next=slots.get(timeRows[end+1].key);
              if(timeRows[end].time.end!==timeRows[end+1].time.start||reservationKind(next)!==kind||identity(next)!==group)break;
              end++;
            }
          }
          const last=timeRows[end];
          const key=landscape?row.key:courtRow.key;
          const cells=landscape?courtRow.cells:row.cells;
          cells.push({key,court,slot,kind,span:end-index+1,start:row.time.start,end:last.time.end,reservationEnd:slots.get(last.key)?.reservation_end});
          if(kind==='hosted_open_play'&&end===index)row.height=118;
          index=end;
        }
        return courtRow;
      });
      return landscape?courtRows:timeRows;
    }

    function renderReservation(node,cell,landscape) {
      const {court,slot,kind,start,end,span}=cell;
      const displayStart=slot.reservation_start&&slot.reservation_start>start?slot.reservation_start:start;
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
        const link=global.PikolBookingPurpose?.safeReclubURL(hosted.reclub_url);
        const hours='<span class="vg-reservation-range">'+esc(range)+'</span>';
        const fee=hosted.player_fee!=null?'<span class="vg-reservation-fee">'+(Number(hosted.player_fee)===0?'Free':'<span class="vg-price-full">'+money(hosted.player_fee)+' per player</span><span class="vg-price-compact" aria-label="'+esc(money(hosted.player_fee)+' per player')+'">'+compactMoney.format(hosted.player_fee)+'/p</span>')+'</span>':'';
        const content=landscape?strong+'<span class="vg-reservation-meta">'+hours+fee+'</span>':hours+strong+fee;
        html='<article class="'+classes+'">'+content+
          (link?'<a class="vg-join" href="'+esc(link)+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc('Join '+title+' on Reclub')+'"><span>Join<span class="vg-join-network"> on Reclub</span></span></a>':'')+'</article>';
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
      button.setAttribute('aria-label',slot.court_name+' '+humanTime(slot.start_time)+' to '+humanTime(slot.end_time)+', '+label+', '+price);
      if(button.children[0].textContent!==label)button.children[0].textContent=label;
      if(button.children[1].textContent!==price)button.children[1].textContent=price;
    }

    function renderSlot(node,cell) {
      const {court,slot,start,end}=cell;
      const item={court_id:court.id,court_name:court.name,start_time:start,end_time:end,price:slot?.price,bookable:!!slot?.bookable};
      const id=token(item);
      const allowed=item.bookable&&court.status==='active'&&currentVenue()?.status==='active';
      const label=cellLabels[slot?.status]||'Unavailable';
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

    function timelineTime(value) {
      const [hours,minutes]=value.split(':');
      const hour=Number(hours)%24;
      return (hour%12||12)+':'+minutes+(hour>=12?'PM':'AM');
    }

    function renderMatrix(){
      const venue=currentVenue(),courts=eligible(),timesByKey=new Map();
      for(const court of courts)for(const slot of court.slots)timesByKey.set(timeKey(slot),slot);
      const times=[...timesByKey.values()].sort((a,b)=>a.start.localeCompare(b.start)||global.PikolAvailability.duration(a.start,a.end)-global.PikolAvailability.duration(b.start,b.end));
      const landscape=!!landscapeMedia?.matches;
      const title='Court Schedule'+(venue?' at '+venue.name:'');
      const heading=host.querySelector('#vg-schedule-title');
      if(heading.textContent!==title)heading.textContent=title;
      const loadingDate=data?.date&&data.date!==date;
      matrix.hidden=!times.length;
      matrix.inert=!!loadingDate;
      matrix.classList.toggle('vg-matrix-updating',!!loadingDate);
      matrix.classList.toggle('vg-matrix-landscape',landscape);
      matrixMessage.hidden=!!times.length;
      schedule.dataset.courtCount=String(times.length?courts.length:0);
      schedule.dataset.layout=landscape?'landscape':'portrait';
      schedule.style.setProperty('--vg-courts',String(courts.length));
      schedule.style.setProperty('--vg-time-count',String(times.length));
      rangeDetails.clear();
      slotButtons.clear();
      if(!times.length){
        setContent(matrixMessage,data?'<div class="empty">'+(courts.length?'No time slots are configured for this venue.':'No courts are currently available.')+'</div>':'<div class="vg-matrix-skeleton" role="status"><span class="sr-only">Loading the court schedule</span></div>');
        return;
      }
      const matrixLabel=(venue?.name||'Court availability')+' · '+humanDate(date);
      if(caption.textContent!==matrixLabel)caption.textContent=matrixLabel;
      const headers=landscape?[{key:'courts'},...times.map(time=>({key:timeKey(time),time}))]:
        [{key:'time'},...courts.map(court=>({key:String(court.id),court}))];
      keyed(columns,headers,'col',(col,{key})=>{
        col.className=key==='courts'?'vg-timeline-court-col':key==='time'?'vg-time-col':'';
      });
      keyed(columnHeading,headers,'th',(th,{court,time})=>{
        th.scope='col';
        if(time){
          th.className='vg-timeline-time';
          th.setAttribute('aria-label',humanTime(time.start)+' to '+humanTime(time.end));
          setContent(th,'<span>'+timelineTime(time.start)+'</span><small>'+timelineTime(time.end)+'</small>');
        }else if(court){
          renderCourtHeader(th,court,false);
        }else{
          th.className=landscape?'vg-timeline-courts':'vg-time';
          setContent(th,landscape?'Courts':'Time');
        }
      });
      keyed(matrixBody,layoutFor(courts,times,landscape),'tr',(row,position)=>{
        row.classList.toggle('vg-row-tall',position.height>0);
        const axis=landscape?{key:'court',courtHeader:position.court}:{key:'time',time:position.time};
        keyed(row,[axis,...position.cells],cell=>cell.time||cell.courtHeader?'th':'td',(node,cell)=>{
          if(cell.time){
            node.scope='row';
            node.className='vg-time';
            setContent(node,'<span>'+humanTime(cell.time.start)+'</span><small>'+humanTime(cell.time.end)+'</small>');
          }else if(cell.courtHeader){
            node.scope='row';
            node.className='vg-timeline-court';
            renderCourtHeader(node,cell.courtHeader,true);
          }else{
            node.className=cell.kind?'vg-range-cell':'vg-slot-cell';
            const spanAttribute=landscape?'colSpan':'rowSpan';
            if(node[spanAttribute]!==cell.span)node[spanAttribute]=cell.span;
            if(cell.kind)renderReservation(node,cell,landscape);
            else renderSlot(node,cell);
          }
        });
      });
    }

    const rotateMatrix=()=>{
      const focused=document.activeElement;
      const action=matrix.contains(focused)&&['data-cell','data-gallery','data-vg-details','data-op-join','data-home-event','href']
        .find(attribute=>focused.hasAttribute(attribute));
      const value=action&&focused.getAttribute(action);
      renderMatrix();
      scroller.scrollLeft=0;
      if(action){
        const equivalent=Array.from(matrix.querySelectorAll('['+action+']')).find(node=>node.getAttribute(action)===value);
        (equivalent||scroller).focus({preventScroll:true});
      }
    };
    if(landscapeMedia?.addEventListener)landscapeMedia.addEventListener('change',rotateMatrix);
    else landscapeMedia?.addListener?.(rotateMatrix);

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
    }
    async function refresh(){
      const ticket=++request,newDate=c.date();
      if(!changeDate(newDate)){c.setDate(date);return;}
      const changingDate=data?.date&&data.date!==date;
      if(!data||changingDate){host.setAttribute('aria-busy','true');button.disabled=true;render();}
      try {
        const [vs,availability]=await Promise.all([api('/api/venues'),api('/api/availability?date='+encodeURIComponent(date))]);
        if(ticket!==request)return;data=availability;venues=visibleVenues(vs);c.received(data);c.scheduleExpiry(data);
        if(requestedCourt!==null){const target=data.courts.find(ct=>ct.id===requestedCourt);requestedCourt=null;if(target&&courtVisible(target)&&venues.some(v=>v.id===target.venue_id))selectVenue(target.venue_id);}
        if(!venues.some(v=>v.id===venueId&&v.status==='active')){
          const hadVenue=venueId!=null,hadSelection=selection.size>0;
          venueId=venues.find(v=>v.status==='active')?.id||null;
          selection.clear();quote=null;key=null;quoteSerial++;clearTimeout(quoteTimer);
          if(hadVenue&&hadSelection)toast('The selected venue is no longer available. Your selected times were cleared.','warning');
        }
        let lost=0;
        for(const [k,s] of selection){const ct=eligible().find(ct=>ct.id===s.court_id),cell=ct?.slots.find(sl=>sl.start===s.start_time&&sl.end===s.end_time&&sl.bookable);if(!cell){selection.delete(k);lost++;}else{s.price=cell.price;s.court_name=ct.name;}}
        if(lost){quote=null;key=null;quoteSerial++;clearTimeout(quoteTimer);toast(lost+' selected time'+(lost===1?' is':'s are')+' no longer available. Your selection has been updated.','warning');}
        render();if(selection.size)queueQuote();
      }catch(e){if(ticket!==request)return;if(data&&!changingDate){toast(e.message,'warning');return;}
        button.disabled=true;matrixMessage.hidden=false;setContent(matrixMessage,'<div class="empty"><strong>Availability could not load</strong><p>'+esc(e.message)+'</p><button type="button" class="btn btn-outline" data-vg-retry>Retry</button></div>');}
      finally{if(ticket===request)host.setAttribute('aria-busy','false');}
    }
    function checkout(){
      if(!c.requirePlayer(()=>checkout()))return;
      if(!selection.size||busy||review||matrix.inert)return;
      const purpose=global.PikolBookingPurpose;
      let submitted=false;
      const dlg=c.modal({
        title:'Review your booking',wide:true,locked:true,body:purpose.checkoutHtml(),initialFocus:'[name="booking_purpose"]:checked',
        confirmText:'Reserve all selected slots',cancelText:'Go back',onCancel:()=>!busy,
        onClose:()=>{
          draft=submitted?{}:review.saveDraft();draftVenue=venueId;
          review.restoreFields();review=null;closeReview=null;
          queueQuote();
        },
        onConfirm:async()=>{
          const payload=expected(true);
          if(!payload)return false;
          if(!selection.size)throw new Error('Choose available court times to continue.');
          const q=currentQuote(payload);
          if(!q){queueQuote(true);throw new Error('Review the updated total before reserving the court times.');}
          const body={...payload,players:payload.booking_purpose==='just_playing'?Number(playersInput.value):1,notes:notesInput.value,
            expected_amount:q.amount,expected_quote_token:q.quote_token,use_credit:review.useCredit()};
          const context=JSON.stringify(body);
          if(!key||idempotencyContext!==context){key=crypto.randomUUID?crypto.randomUUID():Date.now()+'_'+Math.random().toString(36).slice(2);idempotencyContext=context;}
          busy=true;
          try {
            const booking=await api('/api/booking-groups',{method:'POST',body:{...body,idempotency_key:key}});
            submitted=true;clear();notesInput.value='';await c.loadBookings();c.loadCredit();c.goto('bookings');
            toast(booking.payment_required?'All selected times are held. Complete one payment before the timer expires.':'Booking confirmed.','success');
            if(booking.payment_required)setTimeout(()=>c.paymentDialog(booking.id),250);
          } catch(e) {
            if(!submitted&&/quote|price|pricing|amount|available/i.test(e.message)){quote=null;queueQuote(true);refresh();}
            throw e;
          } finally {busy=false;renderSummary();}
        }
      });
      closeReview=dlg.close;
      review=purpose.mount(dlg.host,{money,esc,humanTime,humanDate,creditHtml:c.creditHtml,
        playersField:playersInput.closest('.field'),notesField:notesInput.closest('.field'),
        draft:draftVenue===venueId?draft:{},onChange:()=>queueQuote()});
      renderSummary();queueQuote(true);c.loadCredit().then(()=>renderSummary());
    }
    host.addEventListener('click',e=>{
      const dot=e.target.closest('[data-vg-venue-index]');
      if(dot){browseVenue(Number(dot.dataset.vgVenueIndex));return;}
      const step=e.target.closest('[data-vg-carousel]');
      if(step){browseVenue(carouselIndex(venueCards())+(step===previousVenue?-1:1));return;}
      if(e.target.closest('[data-vg-checkout]')){checkout();return;}
      const locationButton=e.target.closest('[data-location]');if(locationButton){const venue=venues.find(v=>v.id===Number(locationButton.dataset.location));if(venue)global.PikolVenueUI.maps(venue);return;}
      const details=e.target.closest('[data-vg-details]');if(details){showDetails(rangeDetails.get(details.dataset.vgDetails));return;}
      const v=e.target.closest('[data-venue]');if(v){selectVenue(Number(v.dataset.venue));return;}
      const b=e.target.closest('[data-cell]');if(b&&!b.disabled&&!matrix.inert){
        const found=slotButtons.get(b.dataset.cell);
        if(!found?.bookable)return;const k=token(found);if(selection.has(k))selection.delete(k);else selection.set(k,found);key=null;syncAvailableButton(b,found,selection.has(k));queueQuote();return;}
      const card=e.target.closest('[data-card]');if(card&&!e.target.closest('[data-venue]')){selectVenue(Number(card.dataset.card));return;}
      const gallery=e.target.closest('[data-gallery]');if(gallery){const ct=eligible().find(ct=>ct.id===Number(gallery.dataset.gallery));global.PikolVenueUI.gallery(ct,ct.images,c.assetUrl);}
      if(e.target.closest('[data-vg-retry]'))refresh();
    });
    return {refresh,render,changeDate,clear,invalidateQuote,renderCheckout:()=>{if(review)renderSummary();},closeCheckout:()=>{closeReview?.();draft={};draftVenue=null;queueQuote();},chooseCourt:id=>{const ct=(data?.courts||[]).find(c=>c.id===Number(id));if(ct&&!courtVisible(ct))return;if(ct)selectVenue(ct.venue_id);else requestedCourt=Number(id);},getData:()=>data};
  }
  global.PikolVenueMatrix={install};
})(window);
