import { setTopbar, toast } from '../ui.js';
import { getTmdbKey, setTmdbKey, testTmdbKey } from '../api.js';

export function render(root) {
  setTopbar({ title: 'Settings' });
  root.innerHTML = `
    <section class="card">
      <h2 class="card-title">Movie database (TMDB)</h2>
      <p class="muted small">
        Searching movies needs a free personal API key from
        <a class="link" href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">themoviedb.org</a>.
        TV shows can be searched without it (via TVmaze), and anything can be added manually.
        The key is stored only on this device.
      </p>
      <div class="field">
        <label for="tmdb-key">API key or read access token</label>
        <input id="tmdb-key" type="password" autocomplete="off" spellcheck="false" placeholder="Paste key here">
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" id="save-key">Save</button>
        <button class="btn" id="toggle-key">Show</button>
      </div>
    </section>
    <div id="settings-extra"></div>
    <p class="faint small center">Movies & TV · all data stays on this device</p>`;

  const input = root.querySelector('#tmdb-key');
  input.value = getTmdbKey();

  root.querySelector('#toggle-key').onclick = (e) => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? 'Hide' : 'Show';
  };

  root.querySelector('#save-key').onclick = async (e) => {
    const key = input.value.trim();
    if (!key) {
      setTmdbKey('');
      toast('API key removed');
      return;
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Checking…';
    const ok = await testTmdbKey(key);
    btn.disabled = false;
    btn.textContent = 'Save';
    if (ok) {
      setTmdbKey(key);
      toast('API key saved');
    } else {
      toast('That key did not work');
    }
  };
}
