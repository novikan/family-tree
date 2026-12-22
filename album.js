'use strict';

// Ключ приходит только во фрагменте ссылки. При его смене очищаем весь сеанс.
const [token] = location.hash.slice(1).split('&');
const albumFile = 'album.bin' + new URL(document.currentScript.src).search;
const home = location.href.split('#')[0] + '#' + token;
const notice = document.querySelector('#notice');
const message = notice.querySelector('p');
const back = notice.querySelector('a');
let cover, pages, loading;

function status(text, action, href) {
  notice.hidden = false;
  message.textContent = text;
  back.hidden = !action;
  if (action) {
    back.textContent = action;
    back.href = href;
  }
}

async function openFile(name, key) {
  const response = await fetch(name, { referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('download');
  const data = new Uint8Array(await response.arrayBuffer());
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, key, data.subarray(12));
}

function blobUrl(content, type) {
  return URL.createObjectURL(new Blob([content], { type }));
}

// Ссылки на фото и скрипты существуют только в открытой вкладке.
async function preparePages(album, key) {
  const bytes = await openFile(album.mediaFile, key);
  const urls = new Map();
  for (const [path, { start, length, type }] of Object.entries(album.media)) {
    urls.set(path, blobUrl(new Uint8Array(bytes, start, length), type));
  }
  const resolve = path => {
    if (!urls.has(path)) throw new Error('missing asset');
    return urls.get(path);
  };
  for (const [path, source] of Object.entries(album.scripts)) {
    if (path === 'js/jubilee.js') continue;
    const js = path === 'js/data.js' ? source.replace(/photos\/[\w.-]+/g, resolve) : source;
    urls.set(path, blobUrl(js, 'text/javascript;charset=utf-8'));
  }
  function page(html) {
    // У blob-документов нет каталога для относительных ссылок на стили и шрифты.
    const base = document.createElement('base');
    base.href = new URL('.', location.href);
    const body = html.replace('<head>', '<head>' + base.outerHTML)
      .replaceAll('href="index.html"', 'href="' + home + '"')
      .replace(/src="((?:photos|audio|js)\/[\w.-]+)"/g, (_, file) => 'src="' + resolve(file) + '"');
    return blobUrl(body, 'text/html;charset=utf-8');
  }
  const tree = page(album.tree);
  const movie = album.scripts['js/jubilee.js'].replace('drevo.html?readonly=1', tree);
  urls.set('js/jubilee.js', blobUrl(movie, 'text/javascript;charset=utf-8'));
  return { tree, wedding: page(album.wedding) };
}

async function unlock() {
  if (!token) return;
  if (!/^[\w-]{43}$/.test(token)) {
    status('Ссылка неполная. Скопируйте её целиком, включая часть после знака #.');
    return;
  }
  if (!window.crypto?.subtle) {
    status('Откройте ссылку по HTTPS в современном браузере.');
    return;
  }
  status('Открываем альбом…');
  try {
    const raw = atob(token.replaceAll('-', '+').replaceAll('_', '/') + '=');
    const key = await crypto.subtle.importKey('raw', Uint8Array.from(raw, c => c.charCodeAt(0)), 'AES-GCM', false, ['decrypt']);
    const album = JSON.parse(new TextDecoder().decode(await openFile(albumFile, key)));
    notice.insertAdjacentHTML('afterend', album.cover);
    cover = document.querySelector('main.album');
    for (const link of cover.querySelectorAll('[data-view]')) {
      link.href = home + '&' + link.dataset.view;
    }
    loading = () => preparePages(album, key);
    showView();
  } catch (error) {
    status(error.name === 'OperationError'
      ? 'Ключ не подошёл. Проверьте, что у вас последняя семейная ссылка целиком.'
      : 'Не удалось загрузить альбом. Проверьте соединение и обновите страницу.');
  }
}

async function showView() {
  const [current, view] = location.hash.slice(1).split('&');
  if (current !== token) return location.reload();
  if (!cover) return;
  document.querySelector('.viewer')?.remove();
  document.body.classList.remove('viewing');
  notice.hidden = true;
  cover.hidden = view === 'tree' || view === 'wedding';
  document.title = 'Семейный альбом';
  if (!cover.hidden) return;

  const route = location.hash;
  status('Загружаем фотографии…', '← На главную', home);
  try {
    pages ??= loading();
    const urls = await pages;
    if (route !== location.hash || document.querySelector('.viewer')) return;
    const frame = document.createElement('iframe');
    frame.className = 'viewer';
    frame.title = view === 'tree' ? 'Семейное древо' : 'Юбилейное поздравление';
    frame.src = urls[view];
    document.title = frame.title;
    document.body.classList.add('viewing');
    notice.hidden = true;
    document.body.append(frame);
    frame.focus();
  } catch {
    pages = null;
    if (route === location.hash) {
      status('Не удалось загрузить фотографии. Проверьте соединение и откройте раздел ещё раз.', '← На главную', home);
    }
  }
}

window.addEventListener('hashchange', showView);
unlock();
