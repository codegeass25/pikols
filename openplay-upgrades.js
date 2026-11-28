(function (root) {
  'use strict';

  function capacitySummary(event) {
    return event.slots_left + ' available of ' + event.capacity + ' · ' + Number(event.confirmed || 0) + ' confirmed';
  }

  function mountGuests(host, event, initial, {esc, money, quote}) {
    const list=host.querySelector('[data-op-guest-list]');
    const add=host.querySelector('[data-op-guest-add]');
    const total=host.querySelector('[data-op-group-total]');
    const status=host.querySelector('[data-op-group-status]');
    let count=0, version=0, slots=Number(event.slots_left), timer;

    function read() {
      return Array.from(list.querySelectorAll('input')).map(input => ({
        key:input.dataset.guestKey,
        name:input.value.trim(),
      }));
    }

    function show(result) {
      const people=Number(result.group_size || 1);
      if(result.capacity)slots=Number(result.capacity.slots_left);
      add.disabled=people>=slots;
      total.textContent=people+' '+(people===1?'participant':'participants')+' · '+money(result.amount);
      status.textContent=people>Number(result.capacity?.slots_left)
        ? 'Only '+result.capacity.slots_left+' places remain.' : '';
    }

    function reprice() {
      clearTimeout(timer);
      const request=++version;
      const companions=read();
      add.disabled=companions.length+1>=slots;
      status.textContent='Enter every guest’s complete name.';
      if (companions.some(guest=>!guest.name)) return;
      status.textContent='Updating total…';
      timer=setTimeout(async () => {
        if (!host.isConnected) return;
        try {
          const result=await quote(companions);
          if (request===version) show(result);
        } catch (error) {
          if (request===version) status.textContent=error.message;
        }
      }, 450);
    }

    add.onclick=function () {
      const id='op-guest-'+(++count);
      const item=document.createElement('div');
      item.className='op-group-person field';
      item.innerHTML='<label class="label" for="'+id+'">Guest '+count+' complete name</label>'+
        '<input class="input" id="'+id+'" data-guest-key="'+esc(crypto.randomUUID())+'" maxlength="100" autocomplete="off">'+
        '<button type="button" class="btn btn-ghost btn-sm" data-op-guest-remove>Remove Guest</button>';
      list.appendChild(item);
      item.querySelector('input').focus();
      reprice();
    };
    list.addEventListener('input', reprice);
    list.addEventListener('click', function (event) {
      const remove=event.target.closest('[data-op-guest-remove]');
      if (!remove) return;
      remove.closest('.op-group-person').remove();
      reprice();
      add.focus();
    });
    show(initial);

    return async function finalQuote() {
      const companions=read();
      if (companions.some(guest=>!guest.name)) throw Error('Enter every guest’s complete name.');
      clearTimeout(timer);
      ++version;
      const result=await quote(companions);
      show(result);
      if (Number(result.capacity?.slots_left)<result.group_size) throw Error('There are too few available places for your group.');
      return {companions, result};
    };
  }

  root.PikolOpenPlay={capacitySummary,mountGuests};
})(window);
