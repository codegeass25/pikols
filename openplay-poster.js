(function () {
  'use strict';
  function loadLogo(url) {
    return new Promise(function(resolve,reject){
      var img=new Image();
      img.crossOrigin='anonymous';img.onload=function(){resolve(img);};img.onerror=reject;img.src=url;
    });
  }
  async function poster(event,brand,registrationUrl) {
    var fallback='icons/wenjelly-v73-512.png';
    var logo=await loadLogo(brand.logo||fallback).catch(()=>loadLogo(fallback));
    var canvas=document.createElement('canvas');
    canvas.width=1200;canvas.height=1500;
    var ctx=canvas.getContext('2d');
    if(!ctx)throw Error('This browser does not support poster rendering.');
    var bg=ctx.createLinearGradient(0,0,1200,1500);
    bg.addColorStop(0,'#061d29');bg.addColorStop(1,'#143e42');
    ctx.fillStyle=bg;ctx.fillRect(0,0,1200,1500);
    ctx.strokeStyle='#6dd2b7';ctx.lineWidth=4;ctx.strokeRect(45,45,1110,1410);
    var scale=Math.min(170/logo.width,170/logo.height);
    ctx.drawImage(logo,90,90,logo.width*scale,logo.height*scale);
    function text(value,x,y,size,color,max,weight){
      ctx.fillStyle=color;ctx.font=(weight||600)+' '+size+'px system-ui, sans-serif';
      ctx.fillText(String(value),x,y,max||1000);
    }
    function lines(value,y,size,maxLines){
      ctx.font='750 '+size+'px system-ui, sans-serif';
      var words=String(value||'').trim().split(/\s+/), output=[], line='';
      words.forEach(function(word){
        if(line&&ctx.measureText(line+' '+word).width>1010){output.push(line);line=word;}
        else line+=(line?' ':'')+word;
      });
      if(line)output.push(line);
      if(output.length>maxLines)output[maxLines-1]=output[maxLines-1]+'…';
      output.slice(0,maxLines).forEach((str,i)=>text(str,90,y+i*(size+9),size,'#f7fbfa',1010,750));
      return y+Math.min(output.length,maxLines)*(size+9);
    }
    text(brand.name||'WenJelly Sports Center',285,175,42,'#f7fbfa',795);
    text('PIKOL OPEN PLAY',90,335,31,'#a6f5a5',1000,750);
    var y=lines(event.title,450,76,3)+20;
    text([event.event_date,event.start_time&&event.end_time?event.start_time+'–'+event.end_time+' PHT':''].filter(Boolean).join('  ·  '),90,y,42,'#b8d9d9');
    y+=100;
    text(event.venue_name||event.location||brand.name,90,y,46,'#f7fbfa');
    text('₱'+Number(event.entrance_fee||0).toFixed(2)+' entry · Maximum '+Number(event.capacity)+' players',90,y+74,38,'#f7fbfa');
    if(event.court_name)text(event.court_name,90,y+148,34,'#b8d9d9');
    if(registrationUrl)text(registrationUrl,90,1360,29,'#b8d9d9');
    return canvas;
  }
  function download(canvas,filename) {
    var a=document.createElement('a');a.href=canvas.toDataURL('image/png');a.download=filename;
    document.body.appendChild(a);a.click();a.remove();
  }
  window.PikolOpenPlayPoster={poster,download};
})();
