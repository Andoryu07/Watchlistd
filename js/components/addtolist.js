// "Add to a list…": tick your hand-made lists to add a title to them (untick
// to take it out), or start a new list with it.

import { openSheet, toast, icons } from '../ui.js';
import { esc } from '../utils.js';
import { manualLists, listsWith, addToList, removeFromList, createManualList, listIdOf } from '../lists.js';

/** `title` is a library item or a search result ({ type, sourceId, title, … }). */
export function openAddToList(title) {
  if (!listIdOf(title)) { toast('This title can\'t be added to lists'); return Promise.resolve(); }
  return openSheet((sheet) => {
    const paint = () => {
      const lists = manualLists();
      const inLists = listsWith(title);
      sheet.innerHTML = `
        <div class="sheet-handle"></div>
        <h2>Add to a list</h2>
        <p class="sheet-sub">${esc(title.title)}</p>
        ${lists.length ? `<div class="atl-lists">${lists.map((l) => `
          <label class="check atl-item">
            <input type="checkbox" data-key="${esc(l.key)}" ${inLists.has(l.key) ? 'checked' : ''}>
            <span class="atl-name">${esc(l.name)}</span>
            <span class="faint small">${l.items.length} title${l.items.length === 1 ? '' : 's'}</span>
          </label>`).join('')}</div>` : '<p class="faint small">You haven\'t made any lists yet. Start one:</p>'}
        <div class="atl-new">
          <input type="text" id="atl-name" placeholder="New list, e.g. Christmas movies" maxlength="60">
          <button class="btn btn-primary btn-sm" id="atl-create">${icons.plus} Create</button>
        </div>`;
      sheet.querySelectorAll('[data-key]').forEach((box) => {
        box.onchange = () => {
          const list = box.checked ? addToList(box.dataset.key, title) : removeFromList(box.dataset.key, listIdOf(title));
          if (list) toast(box.checked ? `Added to “${list.name}”` : `Removed from “${list.name}”`);
          paint();
        };
      });
      const name = sheet.querySelector('#atl-name');
      const create = () => {
        if (!name.value.trim()) { name.focus(); return; }
        const list = createManualList(name.value);
        addToList(list.key, title);
        toast(`Added to “${list.name}”`);
        paint();
      };
      sheet.querySelector('#atl-create').onclick = create;
      name.onkeydown = (e) => { if (e.key === 'Enter') create(); };
    };
    paint();
  });
}
