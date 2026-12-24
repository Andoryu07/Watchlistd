// Rating a title: tap the score ring in the page header.

import { openSheet, toast, icons } from '../ui.js';
import { esc } from '../utils.js';
import * as db from '../db.js';
import { createRatingInput } from './rating.js';
import { offerDiaryRatingSync } from './log.js';
import { publicCompareHTML, updateHeroRing, syncToggles } from './detail.js';

/** Wire the header's score ring. `refreshDiary` redraws the page's diary card. */
export function bindRating(root, item, store, refreshDiary = () => {}) {
  const ring = root.querySelector('#hero-ring');
  if (!ring) return;
  ring.onclick = () => openSheet((sheet, close) => {
    sheet.insertAdjacentHTML('beforeend', `
      <h2>Rate ${esc(item.title)}</h2>
      <div class="rate-input"></div>
      <div class="rate-compare"></div>
      <div class="rate-sync"></div>
      <button class="btn btn-primary btn-block" data-done>${icons.check} Done</button>`);
    const $ = (s) => sheet.querySelector(s);
    const compare = () => { $('.rate-compare').innerHTML = publicCompareHTML(item); };
    $('.rate-input').appendChild(createRatingInput({
      value: item.rating,
      label: 'Your rating',
      onChange: async (value) => {
        item.rating = value;
        if (value !== null) {
          item.watched = true;
          if (item.watchlist) {
            item.watchlist = false;
            toast('Rated and removed from watchlist');
          }
        }
        await db.put(store, item);
        syncToggles(root, item);
        updateHeroRing(root, value);
        compare();
        offerDiaryRatingSync($('.rate-sync'), item, value, refreshDiary);
      },
    }));
    compare();
    $('[data-done]').onclick = () => close();
  });
}
