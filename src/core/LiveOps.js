/** Lobby event rail and popup. Reuses the profile save, goals, drawer views and news badge. */
export const DAILY = [50, 75, 100, 125, 150, 200, 400];
const CHARACTERS = [{ id: 'wanderer', name: 'Explorer Jay', info: 'Jungle explorer', unlocked: true }];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ICONS = {
  daily: 'M3 8h18v4H3zM5 13h6v8H5zm8 0h6v8h-6zM11 8C5 8 6 2 9 3l3 4 3-4c3-1 4 5-2 5z',
  chars: 'M12 3a4.5 4.5 0 110 9 4.5 4.5 0 010-9zM4 21c0-10 16-10 16 0z',
  event: 'M11 2h2v5l3-2 1 2-4 3v4l4 3-1 2-3-2v5h-2v-5l-3 2-1-2 4-3v-4L7 7l1-2 3 2z',
  goals: 'M5 3h2v18H5zm3 1h12l-3 4 3 4H8z',
  leaderboard: 'M7 3h10v2h4c0 5-2 7-5 7l-3 3v3h4v3H7v-3h4v-3l-3-3c-3 0-5-2-5-7h4z',
  news: 'M12 3c-8 0-6 11-8 14h16c-2-3 0-14-8-14zm-2 16h4a2 2 0 01-4 0z',
};
const LABELS = { daily: 'Daily', chars: 'Heroes', event: 'Winter', goals: 'Missions', leaderboard: 'Ranks', news: 'News' };

export function initLiveOps({ profile, goals, sfx, openDrawer, play, hasUnseen, onWallet, onFocus }) {
  const lobby = document.getElementById('lobby');
  const rail = Object.assign(document.createElement('nav'), { className: 'rail' });
  rail.setAttribute('aria-label', 'Events');
  rail.innerHTML = Object.keys(ICONS).map((k) => `<button data-k="${k}"><svg class="ic" viewBox="0 0 24 24"><path d="${ICONS[k]}"/></svg><span>${LABELS[k]}</span><em hidden></em></button>`).join('');
  const pop = Object.assign(document.createElement('div'), { className: 'pop' });
  pop.innerHTML = '<div class="pop-card" role="dialog" aria-modal="true" aria-labelledby="popTitle"><button class="pop-x" aria-label="Close">&times;</button><h2 id="popTitle"></h2><div class="pop-body"></div></div>';
  pop.inert = true;
  lobby.append(rail, pop);
  const title = pop.querySelector('h2'), body = pop.querySelector('.pop-body');
  let open = null;
  const claimable = () => today() > (profile.get('dailyLast') || '');   // a clock set back cannot re-claim

  function refresh() {
    const left = goals.list.filter((g) => !goals.isDone(g.id)).length;
    const marks = { daily: claimable() ? '!' : '', goals: left || '', event: profile.get('eventSeen') === 'winter' ? '' : 'NEW', news: hasUnseen() ? '!' : '' };
    rail.querySelectorAll('button').forEach((b) => { const m = String(marks[b.dataset.k] ?? ''), e = b.querySelector('em'); e.textContent = m; e.hidden = !m; });
  }
  const action = (text, fn, disabled) => {
    const b = Object.assign(document.createElement('button'), { className: 'slab gold', textContent: text, disabled: !!disabled });
    b.addEventListener('click', () => { b.disabled = true; sfx.click(); fn(); });
    body.append(b);
  };
  const views = {
    daily() {
      title.textContent = 'Daily rewards';
      const can = claimable(), next = profile.get('dailyDay') % DAILY.length;
      const done = !can && next === 0 ? DAILY.length : next;   // show a full week after claiming day 7
      body.innerHTML = `<ol class="days">${DAILY.map((n, i) => `<li class="${i < done ? 'got' : i === done && can ? 'now' : ''}"><small>Day ${i + 1}</small><i></i><b>${n}</b><small>${i < done ? 'Claimed' : i === done && can ? 'Today' : 'Upcoming'}</small></li>`).join('')}</ol>`;
      action(can ? `Claim ${DAILY[next]} treasure` : 'Come back tomorrow', () => {
        if (!claimable()) return;
        profile.data.wallet += DAILY[next];
        profile.data.dailyDay = (next + 1) % DAILY.length;
        profile.data.dailyLast = today();
        profile.save(); profile.store.flush();
        sfx.powerup(); onWallet(); views.daily();
      }, !can);
    },
    chars() {
      title.textContent = 'Heroes';
      body.innerHTML = '';
      for (const c of CHARACTERS) {
        const on = profile.get('character') === c.id || CHARACTERS.length === 1;
        const p = document.createElement('p'); p.textContent = `${c.name}: ${c.info}. ${c.unlocked ? 'Unlocked' : 'Locked'}. ${profile.get('runs')} runs played.`;
        body.append(p);
        action(on ? 'Selected' : c.unlocked ? 'Select' : 'Locked', () => { profile.set('character', c.id); views.chars(); }, on || !c.unlocked);
      }
    },
    event() {
      title.textContent = 'Winter Edition';
      body.innerHTML = '<p>Run the snowy temple while the winter theme is live.</p>';
      profile.set('eventSeen', 'winter'); refresh();
      action('Play now', () => { close(); play(); });
    },
  };
  function close() { if (!open) return; const k = open; open = null; onFocus(false); pop.classList.remove('on'); pop.inert = true; rail.querySelector(`[data-k="${k}"]`).focus({ preventScroll: true }); }

  rail.addEventListener('click', (e) => {
    const k = e.target.closest('button')?.dataset.k;
    if (!k) return;
    sfx.unlock(); sfx.click();
    if (!views[k]) return openDrawer(k);
    open = k; onFocus(k === 'chars'); pop.dataset.k = k; views[k](); pop.inert = false; pop.classList.add('on');
    pop.querySelector('.pop-x').focus({ preventScroll: true });
  });
  pop.addEventListener('click', (e) => { if (e.target === pop || e.target.closest('.pop-x')) close(); });
  pop.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); if (open) views[open](); } });
  return { refresh, close, isOpen: () => !!open };
}
