(function () {
    'use strict';
    // The short URL is only for installation; subsequent starts use the JS host.
    // Run before the duplicate-load guard so an existing cached copy can migrate too.
    function migrateInstallation() {
        var app = window.Lampa, direct = 'https://sargeryz.github.io/lampa-stream/plugin.js';
        if (!app || !app.Plugins || !app.Plugins.get || !app.Plugins.save || !app.Plugins.remove) return;
        try {
            var installed = app.Plugins.get(), owned = [], aliases = [];
            installed.forEach(function (entry) {
                if (!entry || typeof entry.url !== 'string') return;
                var short = false;
                try { var url = new URL(entry.url); short = /^https?:$/.test(url.protocol) && /^(www\.)?is\.gd$/.test(url.hostname) && url.pathname === '/ryzmc'; } catch (error) {}
                if (short) aliases.push(entry);
                if (short || entry.url === direct) owned.push(entry);
            });
            if (!aliases.length) return;
            var enabled = owned.filter(function (entry) { return Number(entry.status) === 1; });
            var keep = enabled.filter(function (entry) { return entry.url === direct; })[0] || enabled[0] || owned[0];
            keep.url = direct;
            if (!keep.name) keep.name = 'Мой кинотеатр';
            owned.forEach(function (entry) { if (entry !== keep) app.Plugins.remove(entry); });
            app.Plugins.save();
        } catch (error) { if (window.console && console.warn) console.warn('Мой кинотеатр: не удалось сохранить прямой адрес установки.'); }
    }
    migrateInstallation();
    if (window.mycinema_loaded) return;
    window.mycinema_loaded = true;

    var ID = 'mycinema', NAME = 'Мой кинотеатр', initialized = false, playbackSequence = 0;
    var ICON = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-2 5 7 5-7 5z"/></svg>';

    function httpURL(value) { return typeof value === 'string' && /^https?:\/\/[^\s]+$/i.test(value); }
    function escapeText(value) { return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    var ALLOHA = 'http://88.218.62.180:9118';
    var WTCH = 'http://wtch.ch';
    // Reserved internal origin. These navigation URLs never reach the network.
    var DEVICE_ORIGIN = 'https://mycinema.invalid';
    var VEO_API = 'https://api.rstprgapipt.com';
    var VEO_INDEX = 'https://sargeryz.github.io/lampa-stream/data/veoveo/v1/';
    var veoParts = {}, veoPartOrder = [];
    function veoName(value) { return String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-z0-9а-я]+/g, ''); }
    function veoPart(key) {
        var hash = 5381;
        for (var i = 0; i < key.length; i++) hash = (hash * 33 + key.charCodeAt(i)) >>> 0;
        return ('0' + (hash % 128).toString(16)).slice(-2);
    }
    function veoVideoURL(value) {
        if (!httpURL(value)) return false;
        try { var url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && /\.(m3u8|mp4|json)(?:$|\/)/i.test(url.pathname); }
        catch (error) { return false; }
    }
    function veoRead(network, url, done, failed) {
        network.timeout(20000);
        network.native(url, function (data) {
            if (typeof data === 'string') { try { data = JSON.parse(data); } catch (error) { failed('VeoVeo: неверный JSON.'); return; } }
            if (!data || typeof data !== 'object') { failed('VeoVeo: пустой ответ.'); return; }
            try { done(data); } catch (error) { failed('VeoVeo: неподдерживаемый ответ источника.'); }
        }, function (error) {
            var status = Number(error && error.status);
            failed('VeoVeo: ' + (status === 404 && url.indexOf(VEO_INDEX) === 0 ? 'индекс не опубликован. Обновите расширение вместе с папкой data/veoveo.' : status === 429 ? 'слишком много запросов. Повторите позже.' : status ? 'HTTP ' + status + '.' : 'нет ответа. Проверьте сеть и доступ к источнику.'));
        }, false, {dataType: 'json', timeout: 20000});
    }
    function deviceVeoVeo(params, network, done, failed) {
        function link(query) {
            var url = new URL('/veoveo', DEVICE_ORIGIN);
            ['title', 'original_title', 'year', 'serial', 'kinopoisk_id', 'imdb_id'].forEach(function (key) { if (params[key]) url.searchParams.set(key, params[key]); });
            Object.keys(query).forEach(function (key) { url.searchParams.set(key, query[key]); });
            return url.href;
        }
        function validID(value) { return /^[1-9]\d{0,14}$/.test(String(value || '')); }
        function variants(episode) {
            var result = [], byTitle = {};
            (Array.isArray(episode.episodeVariants) ? episode.episodeVariants : []).forEach(function (variant) {
                if (!variant || !validID(variant.id) || !veoVideoURL(variant.filepath)) return;
                var key = 'v:' + String(variant.title || 'Видео');
                var score = /\.m3u8(?:$|[?\/])/i.test(variant.filepath) ? 3 : /\.json(?:$|[?\/])/i.test(variant.filepath) ? 2 : 1;
                if (!byTitle[key]) { byTitle[key] = {index: result.length, score: score}; result.push(variant); }
                else if (score > byTitle[key].score) { result[byTitle[key].index] = variant; byTitle[key].score = score; }
            });
            return result;
        }
        function row(episode, variant, tv) {
            var query = {item: params.item, ep: episode.id, variant: variant.id};
            var result = {id: episode.id + ':' + variant.id, translate: variant.title || 'Видео', method: 'call', url: '', duration: variant.duration,
                img: httpURL(variant.previewImageFilepath) ? variant.previewImageFilepath : '', maxquality: /\.mp4(?:$|[?\/])/i.test(variant.filepath) ? '' : 'Авто'};
            if (tv) { result.s = Number(episode.season.order); result.e = Number(episode.order); result.name = episode.title || 'Серия ' + result.e; query.s = result.s; query.e = result.e; }
            result.url = link(query); return result;
        }
        if (params.item) {
            if (!validID(params.item) || (params.ep && (!validID(params.ep) || !validID(params.variant)))) { failed('VeoVeo: неверный идентификатор.'); return; }
            veoRead(network, VEO_API + '/balancer-api/proxy/playlists/catalog-api/episodes?content-id=' + encodeURIComponent(params.item), function (data) {
                if (!Array.isArray(data)) { failed('VeoVeo: неверный список эпизодов.'); return; }
                var episodes = data.filter(function (episode) { return episode && validID(episode.id) && episode.season && Number(episode.season.order) >= 0 && Number(episode.season.order) % 1 === 0; });
                if (params.ep) {
                    var episode = episodes.filter(function (entry) { return String(entry.id) === String(params.ep) && (params.s == null || String(entry.season.order) === String(params.s)) && (params.e == null || String(entry.order) === String(params.e)); })[0];
                    var variant = episode && (Array.isArray(episode.episodeVariants) ? episode.episodeVariants : []).filter(function (entry) { return entry && String(entry.id) === String(params.variant) && veoVideoURL(entry.filepath); })[0];
                    if (!variant) { failed('VeoVeo: выбранное видео больше не доступно.'); return; }
                    if (/\.json(?:$|[?\/])/i.test(variant.filepath)) {
                        veoRead(network, variant.filepath, function (parsed) {
                            var source = (Array.isArray(parsed.sources) ? parsed.sources : []).filter(function (entry) { return entry && veoVideoURL(entry.link) && !/\.json(?:$|[?\/])/i.test(entry.link); })[0];
                            if (!source) { failed('VeoVeo: ссылка на видео не найдена.'); return; }
                            done({url: source.link});
                        }, failed);
                    } else done({url: variant.filepath});
                    return;
                }
                var seasons = [];
                episodes.forEach(function (episode) { var season = Number(episode.season.order); if (season > 0 && seasons.indexOf(season) < 0) seasons.push(season); });
                seasons.sort(function (a, b) { return a - b; });
                if (seasons.length && params.s == null) { done({type: 'season', data: seasons.map(function (season) { return {id: season, name: 'Сезон ' + season, method: 'link', url: link({item: params.item, s: season})}; })}); return; }
                var rows = [];
                episodes.filter(function (episode) { return seasons.length ? Number(episode.season.order) === Number(params.s) && Number(episode.order) > 0 : Number(episode.season.order) === 0; }).sort(function (a, b) { return Number(a.order) - Number(b.order); }).forEach(function (episode) {
                    variants(episode).forEach(function (variant) { rows.push(row(episode, variant, seasons.length > 0)); });
                });
                var voice = [];
                if (seasons.length) {
                    var names = [];
                    rows.forEach(function (entry) { if (names.indexOf(entry.translate) < 0) names.push(entry.translate); });
                    var selected = names.indexOf(params.voice) >= 0 ? params.voice : names[0];
                    voice = names.map(function (name) {
                        return {name: name, active: name === selected, url: link({item: params.item, s: params.s, voice: name})};
                    });
                    rows = rows.filter(function (entry) { return entry.translate === selected; });
                }
                done({type: seasons.length ? 'episode' : 'movie', voice: voice, data: rows});
            }, failed); return;
        }
        var keys = [], attempts = 0, maxResults = 100;
        function add(key) { if (key && keys.indexOf(key) < 0) keys.push(key); }
        if (params.clarification !== '1' && validID(params.kinopoisk_id)) add('k:' + params.kinopoisk_id);
        if (params.clarification !== '1' && /^tt\d+$/i.test(params.imdb_id || '')) add('i:' + params.imdb_id.toLowerCase());
        if (params.clarification !== '1' && veoName(params.original_title)) add('t:' + veoName(params.original_title));
        if (veoName(params.title)) add('t:' + veoName(params.title));
        function search() {
            if (!keys.length || attempts++ >= 4) { done({type: 'similar', data: []}); return; }
            var key = keys.shift(), part = veoPart(key);
            function found(index) {
                var matches = (Array.isArray(index.keys[key]) ? index.keys[key] : []).filter(function (record) { return Array.isArray(record) && validID(record[0]) && typeof record[1] === 'string'; });
                if (!matches.length) { search(); return; }
                if (key.indexOf('t:') === 0 && Number(params.year) > 0) {
                    var near = matches.filter(function (record) { return Math.abs(Number(record[3]) - Number(params.year)) <= 1; });
                    if (near.length) matches = near;
                }
                done({type: 'similar', data: matches.slice(0, maxResults).map(function (record) { return {id: record[0], name: record[1], year: record[3], info: record[2], method: 'link', url: link({item: record[0]})}; })});
            }
            if (veoParts[part]) { found(veoParts[part]); return; }
            veoRead(network, VEO_INDEX + part + '.json', function (index) {
                if (index.v !== 1 || !index.keys || typeof index.keys !== 'object' || Array.isArray(index.keys)) { failed('VeoVeo: неверный индекс фильмов.'); return; }
                veoParts[part] = index; veoPartOrder.push(part);
                if (veoPartOrder.length > 6) delete veoParts[veoPartOrder.shift()];
                found(index);
            }, failed);
        }
        search();
    }
    function onlineURL(value, params, connection) {
        var url = new URL(String(value).replace(/\{localhost\}/g, connection.base), connection.base + '/');
        if ((connection.kind === 'rezka' && !/^\/lite\/filmixrezka(?:\/video)?\/?$/.test(url.pathname)) ||
            (connection.kind === 'alloha' && !/^\/(?:lite\/alloha(?:\/video)?|externalids)\/?$/.test(url.pathname)) ||
            url.origin !== connection.base || url.username || url.password ||
            (connection.kind === 'filmix' && !/^\/lite\/fxapi(?:\/video)?\/?$/.test(url.pathname))) {
            throw new Error('Недопустимый адрес запроса источника.');
        }
        Object.keys(params || {}).forEach(function (key) { if (!url.searchParams.has(key)) url.searchParams.set(key, params[key]); });
        return url.href;
    }
    function onlineParams(movie) {
        var params = {id: movie.id, source: namespace(movie), title: movie.title || movie.name || '',
            original_title: movie.original_title || movie.original_name || '', serial: mediaType(movie) === 'tv' ? 1 : 0,
            original_language: movie.original_language || '', year: String(movie.release_date || movie.first_air_date || '0000').slice(0, 4)};
        ['imdb_id', 'kinopoisk_id', 'tmdb_id'].forEach(function (key) { if (movie[key]) params[key] = movie[key]; });
        return params;
    }
    // Keep the original master playlist whenever variants depend on external tracks.
    function rutubeLevels(text, master) {
        var levels = {'Авто': master}, seen = {}, lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
        if (lines[0].trim() !== '#EXTM3U' || /#EXT-X-(?:MEDIA:|SESSION-KEY:|DEFINE:)/i.test(text)) return levels;
        lines.forEach(function (line, i) {
            if (line.indexOf('#EXT-X-STREAM-INF:') !== 0 || /(?:AUDIO|SUBTITLES|VIDEO)=/i.test(line)) return;
            var size = line.match(/RESOLUTION=(\d+)x(\d+)/i), path = (lines[i + 1] || '').trim();
            if (!size || !path || path.charAt(0) === '#' || Number(size[1]) < 1 || Number(size[2]) < 1) return;
            try {
                var url = new URL(path, master);
                if (url.protocol !== 'https:' || url.username || url.password) return;
                var label = size[1] + '×' + size[2];
                if (seen[label]) return;
                seen[label] = true; levels[label] = url.href;
            } catch (ignore) {}
        });
        return levels;
    }
    function rutubeStream(network, stream, done) {
        var finished = false;
        function finish(text) {
            if (finished) return;
            finished = true;
            done({url: stream, quality: rutubeLevels(text, stream)});
        }
        network.timeout(8000);
        network.native(stream, finish, function () { finish(''); }, false, {dataType: 'text', timeout: 8000});
    }
    function deviceRutube(params, network, done, failed) {
        var origin = 'https://rutube.ru';
        function api(path, query, callback) {
            var url = new URL(path, origin);
            Object.keys(query || {}).forEach(function (key) { url.searchParams.set(key, query[key]); });
            network.timeout(15000);
            network.native(url.href, function (data) {
                for (var pass = 0; typeof data === 'string' && pass < 2; pass++) {
                    var text = data.replace(/^\uFEFF/, '').trim();
                    if (!text) { failed('Rutube вернул пустой ответ.'); return; }
                    if (text.charAt(0) === '<') { failed('Rutube вернул HTML-страницу вместо JSON. Возможна проверка браузера или ограничение доступа.'); return; }
                    try { data = JSON.parse(text); }
                    catch (error) { failed('Rutube: ответ не является корректным JSON.'); return; }
                }
                if (!data || typeof data !== 'object' || Array.isArray(data)) { failed('Rutube: неожиданный тип ответа — ' + typeof data + '.'); return; }
                if (data.error || (Array.isArray(data.errors) ? data.errors.length : data.errors)) { failed('Rutube вернул ошибку или ограничил доступ к видео.'); return; }
                try { callback(data); }
                catch (error) {
                    failed('Ошибка расширения Rutube: ' + String(error.message || error).replace(/https?:\/\/\S+/g, '[URL]').slice(0, 160));
                }
            }, function (error) {
                failed(error && error.status ? 'Rutube: HTTP ' + error.status + '. Попробуйте другое видео или источник.' :
                    'Нет прямого доступа к Rutube из Lampa. Возможны CORS, ограничения сети или ошибка API. Успешный запрос из терминала не проверяет ограничения приложения.');
            }, false, {dataType: 'text', headers: {Accept: 'application/json'}});
        }
        function link(query) {
            var url = new URL('/rutube', DEVICE_ORIGIN);
            Object.keys(query).forEach(function (key) { url.searchParams.set(key, query[key]); });
            return url.href;
        }
        function restricted(video) {
            return ['is_hidden', 'is_deleted', 'is_locked', 'is_paid', 'is_adult', 'is_audio', 'is_livestream'].some(function (key) { return video[key] === true; });
        }
        function normal(value) {
            return String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/[\s\-–—.,:;!?"'«»()[\]{}\/\\_]+/g, ' ').trim();
        }
        function duration(value) {
            var seconds = Math.floor(Number(value)), hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds % 3600 / 60);
            return (hours ? hours + ':' + ('0' + minutes).slice(-2) : String(minutes)) + ':' + ('0' + seconds % 60).slice(-2);
        }
        if (params.video) {
            if (!/^[a-f0-9]{32}$/i.test(params.video)) { failed('Некорректный ID видео Rutube.'); return; }
            api('/api/play/options/' + params.video + '/', {format: 'json', no_404: 'true', pver: 'v2', client: 'wdp'}, function (data) {
                if (restricted(data) || data.can_play === false || data.has_video === false) { failed('Это видео Rutube недоступно для прямого воспроизведения.'); return; }
                var stream = data.video_balancer && data.video_balancer.m3u8;
                if (typeof stream !== 'string' || !/^https:\/\//i.test(stream) || !httpURL(stream)) {
                    failed('Rutube не вернул прямой HTTPS HLS-поток. Выберите другое видео.'); return;
                }
                rutubeStream(network, stream, done);
            }); return;
        }
        if (String(params.serial) === '1') { failed('Прямой поиск Rutube пока поддерживает только фильмы.'); return; }
        var title = params.title || params.original_title;
        if (!title) { failed('В карточке нет названия для поиска Rutube.'); return; }
        var page = /^\d+$/.test(params.page || '') ? Number(params.page) : 1;
        if (page < 1 || page > 25) { failed('Некорректная страница поиска Rutube.'); return; }
        var releaseYear = /^\d{4}$/.test(params.year || '') ? Number(params.year) : 0;
        if (releaseYear < 1888 || releaseYear > new Date().getFullYear() + 2) { failed('Для точного поиска Rutube в карточке нужен год выпуска.'); return; }
        var names = [normal(params.title), normal(params.original_title)].filter(function (name, i, all) { return name && all.indexOf(name) === i; });
        function exactTitle(value) {
            return String(value || '').split(/\s(?:\/|\||—|–|-)\s|[([]/).some(function (part) {
                part = part.replace(/\s+(?:19|20)\d{2}(?:\D.*)?$/, '');
                return names.indexOf(normal(part)) >= 0 || names.indexOf(normal(part.replace(/^(?:художественный\s+фильм|фильм|кино|смотреть)(?:\s*[:—-]\s*|\s+)/i, ''))) >= 0;
            });
        }
        function videoYear(value) {
            var metadata = ' ' + normal(value) + ' ';
            names.forEach(function (name) { metadata = metadata.replace(' ' + name + ' ', ' '); });
            var years = metadata.match(/\b(?:19|20)\d{2}\b/g) || [];
            years.sort(function (a, b) { return Math.abs(Number(a) - releaseYear) - Math.abs(Number(b) - releaseYear); });
            return years.length && Math.abs(Number(years[0]) - releaseYear) <= 1 ? Number(years[0]) : 0;
        }
        var searchQuery = {query: params.query || title + ' ' + releaseYear, content_type: 'video', duration: 'movie'};
        if (page > 1) searchQuery.page = page;
        api('/api/search/video/', searchQuery, function (data) {
            if (!Array.isArray(data.results)) { failed('Rutube: нет results[]. Поля ответа: ' + Object.keys(data).slice(0, 8).join(', ')); return; }
            var seen = Object.create(null);
            var rows = data.results.filter(function (video) {
                if (!video || !/^[a-f0-9]{32}$/i.test(String(video.id)) || seen[video.id] || restricted(video) || !isFinite(Number(video.duration)) || Number(video.duration) < 1200) return false;
                seen[video.id] = true;
                if (Number(video.category && typeof video.category === 'object' ? video.category.id : video.category) !== 4 || !exactTitle(video.title) || !videoYear(video.title)) return false;
                var name = normal(video.title);
                return !/(^|\s)(трейлер|trailer|обзор|реакция)(\s|$)/.test(name);
            }).sort(function (a, b) { return Math.abs(videoYear(a.title) - releaseYear) - Math.abs(videoYear(b.title) - releaseYear); }).slice(0, 100).map(function (video) {
                return {id: video.id, translate: video.title, method: 'call', url: link({video: video.id}),
                    year: videoYear(video.title), duration: duration(video.duration), img: video.thumbnail_url,
                    details: video.author && video.author.name ? 'Канал: ' + video.author.name : 'Rutube'};
            });
            var nextPage = 0;
            if (typeof data.next === 'string') {
                try {
                    var next = new URL(data.next, origin);
                    if (next.origin === origin && next.pathname === '/api/search/video/' && /^\d+$/.test(next.searchParams.get('page') || '')) nextPage = Number(next.searchParams.get('page'));
                } catch (error) { /* Ignore invalid pagination links. */ }
            } else if (data.has_next === true) nextPage = page + 1;
            if (nextPage > page && nextPage <= 25) rows.push({name: 'Следующая страница', method: 'link',
                url: link({title: title, original_title: params.original_title || '', year: releaseYear, serial: params.serial || 0, page: nextPage, query: params.query || ''})});
            done({type: 'movie', data: rows});
        });
    }
    function directURL(value, base) {
        if (typeof value !== 'string' || !value) return '';
        try { var url = new URL(value.split(' or ')[0], base); return httpURL(url.href) ? url.href : ''; } catch (error) { return ''; }
    }
    function reserveURL(value, base) {
        return typeof value === 'string' ? directURL(value.split(' or ')[1], base) : '';
    }
    function resolution(label) {
        var text = String(label || '').toLowerCase();
        var size = text.match(/(\d{3,5})\s*[xх×]\s*(\d{3,5})/);
        if (size) return Math.max(Number(size[2]), Number(size[1]) >= 3840 ? 2160 : 0);
        if (/\b8k\b/.test(text)) return 4320;
        if (/\b(?:4k|uhd)\b/.test(text)) return 2160;
        var height = text.match(/(?:^|\D)(4320|2160|1440|1080|900|800|720|576|540|480|432|360|240|144)(?!\d)/);
        if (height) return Number(height[1]);
        return /full\s*hd|fhd/.test(text) ? 1080 : /\bhd\b/.test(text) ? 720 : 0;
    }
    function qualityKeys(item) {
        var quality = item.quality || {}, keys = Object.keys(quality);
        return keys.filter(function (key) { return httpURL(directURL(quality[key])); }).sort(function (a, b) {
            return resolution(b) - resolution(a) || keys.indexOf(a) - keys.indexOf(b);
        });
    }
    function qualityKey(keys, preferred) {
        var target = resolution(preferred) || 720;
        var hd = keys.filter(function (name) { return resolution(name) >= target; });
        return hd.length ? hd[hd.length - 1] : keys[0];
    }
    function lowStream(value) {
        return typeof value === 'string' && /(?:^|[_.\/-])(?:144|240|360|432|480|540|576)p?(?:[_.\/-]|$)/i.test(value.split(/[?#]/)[0].split('/').pop());
    }
    function audioTracks(raw) {
        var translate = raw.translate && typeof raw.translate === 'object' ? raw.translate : {};
        var tracks = raw.audioTracks || raw.audio_tracks || raw.audios || translate.tracks || (Array.isArray(translate) ? translate : []);
        return (Array.isArray(tracks) ? tracks : []).map(function (track, index) {
            if (typeof track === 'string') return {name: track};
            track = track || {};
            var extra = track.extra || {}, channels = Number(track.channels || extra.channels);
            return {name: String(track.name || track.title || 'Дорожка ' + (index + 1)), language: String(track.language || track.lang || ''),
                label: String(track.label || track.author && track.author.title || (track.language || track.lang) && (track.name || track.title) || ''),
                extra: {channels: channels > 0 && isFinite(channels) ? channels : undefined, fourCC: String(track.codec || extra.fourCC || '')}};
        });
    }
    function streamLabel(label) {
        // WTCH can advertise the source master (4K) even for a 720p stream.
        return typeof label === 'string' ? label.replace(/\[\s*(?:[248]K|\d{3,4}p)\s*,\s*/ig, '[')
            .replace(/\s*\[\s*(?:[248]K|\d{3,4}p)(?:\s+(?:SDR|HDR))?\s*\]/ig, '') : label;
    }
    function onlineItem(raw, type, base) {
        var method = raw.method || (type === 'season' || type === 'similar' ? 'link' : 'play');
        var quality = {}, qualityReserve = {};
        Object.keys(raw.quality || {}).forEach(function (key) {
            if (resolution(key) && resolution(key) < 720) return;
            var value = directURL(raw.quality[key], base); if (value && !lowStream(value)) quality[key] = value;
            var reserve = reserveURL(raw.quality[key], base); if (reserve && !lowStream(reserve)) qualityReserve[key] = reserve;
        });
        var filmix = base && base.indexOf(WTCH + '/') === 0;
        var translate = filmix ? streamLabel(raw.translate) : raw.translate;
        var maxLabel = filmix || type === 'episode' ? '' : raw.maxquality;
        var fallbackURL = directURL(raw.url, base);
        if (method === 'play' && (lowStream(fallbackURL) || (resolution(raw.maxquality) && resolution(raw.maxquality) < 720) ||
            (Object.keys(raw.quality || {}).length && !Object.keys(quality).length))) fallbackURL = '';
        return {id: String(raw.id || raw.url || raw.title || raw.name || ''), method: method, kind: type,
            title: type === 'episode' ? raw.name || raw.title || translate || 'Серия ' + raw.e : translate || raw.name || raw.title || 'Видео',
            voice: (filmix ? streamLabel(raw.voice_name) : raw.voice_name) || (typeof translate === 'string' ? translate : ''),
            info: [raw.year, raw.details, maxLabel].filter(Boolean).join(' • '),
            url: fallbackURL, url_reserve: directURL(raw.url_reserve, base) || reserveURL(raw.url, base), quality: quality, qualityReserve: qualityReserve,
            subtitles: (Array.isArray(raw.subtitles) ? raw.subtitles : []).map(function (sub) {
                return {label: sub.label || sub.name || '', url: directURL(sub.url, base)};
            }), headers: raw.headers, season: raw.s, episode: raw.e, poster: directURL(raw.img || raw.thumbnail, base),
            date: raw.air_date || '', rating: raw.vote_average, qualityLabel: maxLabel || '',
            audioTracks: audioTracks(raw), ffprobe: raw.ffprobe,
            duration: raw.duration, browse: method === 'link', hls_manifest_timeout: raw.hls_manifest_timeout};
    }
    function mediaType(movie) { return movie.media_type === 'tv' || movie.first_air_date || movie.name ? 'tv' : 'movie'; }
    function namespace(movie) { return movie.source || 'tmdb'; }
    function movieKey(movie) { return [namespace(movie), mediaType(movie), movie.id].join(':'); }
    function open(movie) {
        Lampa.Activity.push({url: '', title: NAME, component: ID, movie: movie, page: 1});
    }

    function Screen(object) {
        var self = this, movie = object.movie;
        if (!movie.title && movie.name) movie.title = movie.name;
        if (!movie.original_title && movie.original_name) movie.original_title = movie.original_name;
        var files = new Lampa.Explorer(object);
        var scroll = new Lampa.Scroll({mask: true, over: true});
        var searchParams = Object.assign({}, object, {search: object.search || movie.title || movie.name || '',
            search_one: movie.title || movie.name || '', search_two: movie.original_title || movie.original_name || ''});
        var filter = new Lampa.Filter(searchParams);
        var network = new Lampa.Reguest();
        var metadataNetwork = new Lampa.Reguest();
        var playbackNetwork = new Lampa.Reguest(), playbackID = 0;
        var audioNetwork = new Lampa.Reguest(), audioRequest = 0, audioSeeking = false, episodeResolving = false, cancelAudioSeek = function () {};
        var sources = [], sourceID = '', items = [], season = '', last = null;
        var ready = false, alive = true, generation = 0;
        var sourceStorageKey = 'mycinema_source_simple', currentBackend = null;
        var currentOnlineURL = '', currentOnlineType = '', onlineStack = [], voices = [], resolving = false;
        var seasonChoices = [], selectedSeason = '', queryOverride = object.clarification ? object.search || '' : '';
        var metadata = {}, metadataPending = {}, globalSearch = false, historyRow = null, autoSeasonOpened = false;
        var voiceRestoreAttempts = 0, externalIDsTried = {}, stallTimer = null, monitored = null;
        var resumeRow, restoreFocus = true, lastPlayed = null, jumpSeason = true;
        var listCache = [], standby = null, standbyTimer, preferTimer;
        var recoveryNetwork = new Lampa.Reguest(), playingContext;
        function favorite() { return Lampa.Storage.get('mycinema_favorite_voice', ''); }
        function rememberVoice(name) {
            if (name && mediaType(movie) === 'tv') Lampa.Storage.set('mycinema_favorite_voice', streamLabel(name));
        }
        function sharedKey() { return 'series|' + movieKey(movie); }
        function sharedChoice() { return choices()[sharedKey()] || {}; }
        function initialSeason() { return String(sharedChoice().season || savedChoice().season || ''); }
        function choiceKey() { return sourceID + '|' + movieKey(movie); }
        function choices() { return Lampa.Storage.cache('mycinema_choices', 300, {}); }
        function savedChoice() { return choices()[choiceKey()] || {}; }
        function saveChoice(update) {
            var saved = choices(), key = choiceKey();
            if (mediaType(movie) === 'tv' && update.season) saved[sharedKey()] = {season: update.season};
            saved[key] = Object.assign({}, saved[key] || {}, update);
            Lampa.Storage.set('mycinema_choices', saved);
        }
        function forgetChoice() {
            var saved = choices(); delete saved[sharedKey()]; saved[choiceKey()] = {ignoreFavorite: true};
            Lampa.Storage.set('mycinema_choices', saved);
        }
        function episodeTitle(item) {
            var episode = episodeMetadata(item);
            return episode.name && (!item.title || /^(?:(?:серия|episode)\s*\d+|\d+\s*(?:серия|episode))$/i.test(item.title)) ? episode.name : item.title || item.voice || 'Видео';
        }

        function searchURL(url, connection) {
            if (!queryOverride) return url;
            var parsed = new URL(url);
            if (connection.kind === 'rutube') parsed.searchParams.set('query', queryOverride);
            else { parsed.searchParams.set('title', queryOverride); parsed.searchParams.set('clarification', '1'); }
            if (globalSearch) parsed.searchParams.set('similar', 'true');
            return parsed.href;
        }
        function activeVoice() {
            var active = voices.filter(function (voice) { return voice.active; })[0];
            return active ? active.name || '' : '';
        }
        function seasonNumber(item) {
            var match = String(item.title || '').match(/\d+/);
            return item.season != null ? String(item.season) : match ? String(Number(match[0])) : '';
        }
        function durationText(value) {
            if (typeof value !== 'number') return value || '';
            if (!isFinite(value) || value <= 0) return '';
            return Math.floor(value / 60) + ':' + ('0' + Math.floor(value % 60)).slice(-2);
        }
        function dateText(value) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return value || '';
            try { return Lampa.Utils.parseTime(value).full; } catch (error) { return value; }
        }
        function enrichEpisodes() {
            var numbers = [];
            items.forEach(function (item) {
                if (!item.browse && item.episode != null && item.season != null && numbers.indexOf(String(item.season)) < 0) numbers.push(String(item.season));
            });
            if (mediaType(movie) !== 'tv' || ['tmdb', 'cub'].indexOf(namespace(movie)) < 0 || !/^\d+$/.test(String(movie.id))) return;
            numbers.forEach(function (number) {
                if (!/^\d+$/.test(number) || metadata[number] || metadataPending[number] || !Lampa.TMDB || typeof Lampa.TMDB.api !== 'function' || typeof Lampa.TMDB.key !== 'function') return;
                metadataPending[number] = true;
                var language = String(Lampa.Storage.field('language') || 'ru');
                var url = Lampa.TMDB.api('tv/' + movie.id + '/season/' + number + '?api_key=' + encodeURIComponent(Lampa.TMDB.key()) + '&language=' + encodeURIComponent(language));
                metadataNetwork.timeout(10000);
                metadataNetwork.native(url, function (data) {
                    if (!alive || !data || !Array.isArray(data.episodes)) return;
                    metadata[number] = data.episodes;
                    updateMetadata();
                }, function () { /* Optional artwork must not block playback. */ }, false, {dataType: 'json'});
            });
        }
        function episodeMetadata(item) {
            return (metadata[String(item.season)] || []).filter(function (episode) { return Number(episode.episode_number) === Number(item.episode); })[0] || {};
        }
        function updateMetadata() {
            scroll.render().find('.mycinema-row').each(function () {
                var row = $(this), item = row.data('mycinema-item');
                if (item) decorateRow(row, item);
            });
        }

        function isActive() {
            var active = Lampa.Activity.active();
            return alive && active && active.activity === self.activity;
        }
        function refocus() { if (isActive()) self.start(); }
        function message(text, retry) {
            scroll.clear(); scroll.reset(); last = null;
            var row = $('<div class="mycinema-message"></div>').text(text);
            scroll.append(row);
            if (retry) {
                var button = $('<div class="simple-button selector">Повторить</div>');
                button.on('hover:enter', typeof retry === 'function' ? retry : load);
                scroll.append(button);
            }
            refocus();
        }
        function readOnline(url, done, failed, jsonMode, connection, transport) {
            connection = connection || currentBackend;
            transport = transport || network;
            try {
                url = onlineURL(url, null, connection);
                if (jsonMode) { var parsed = new URL(url); parsed.searchParams.set('rjson', 'true'); url = parsed.href; }
            } catch (error) { failed(error.message); return; }
            if (connection.kind === 'rutube' || connection.kind === 'veoveo') {
                var internal = new URL(url), params = {};
                var route = connection.kind === 'veoveo' ? '/veoveo' : '/rutube';
                if (internal.origin !== DEVICE_ORIGIN || internal.pathname !== route) { failed('Некорректный переход клиентского адаптера.'); return; }
                internal.searchParams.forEach(function (value, key) { params[key] = value; });
                if (connection.kind === 'veoveo') { deviceVeoVeo(params, transport, function (data) { done(data, url); }, failed); return; }
                if (connection.kind === 'rutube') { deviceRutube(params, transport, function (data) { done(data, url); }, failed); return; }
            }
            var requestTimeout = 16000;
            var started = Date.now();
            transport.timeout(requestTimeout);
            transport.native(url, function (data) {
                if (typeof data === 'string') { try { data = JSON.parse(data); } catch (error) { failed('Источник вернул страницу вместо списка видео.'); return; } }
                if (!data || typeof data !== 'object') { failed('Пустой ответ источника.'); return; }
                if (data.rch) { failed('Источник требует Remote Control Hub. Выберите другой источник.'); return; }
                if (data.accsdb) { failed('Источник требует авторизацию. Выберите другой источник.'); return; }
                if (data.error) { failed('Источник вернул ошибку.'); return; }
                done(data, url);
            }, function (error, exception) {
                var host = new URL(url).host;
                var status = Number(error && error.status) || 0;
                var reason = String(exception || error && error.statusText || '');
                var elapsed = Math.round((Date.now() - started) / 100) / 10;
                if (reason === 'timeout') { failed(host + ': Тайм-аут ' + requestTimeout / 1000 + ' с. Сервер не успел ответить. Нажмите «Повторить».'); return; }
                if (reason === 'parsererror') { failed(host + ': Ответ не является JSON' + (status ? ' (HTTP ' + status + ')' : '') + '. Проверьте адрес API.'); return; }
                if (reason === 'abort') { failed(host + ': Запрос отменён.'); return; }
                if (status) { failed(host + ': HTTP ' + status + (status === 401 || status === 403 ? '. Сервер отклонил доступ.' : '. Ошибка ответа сервера.')); return; }
                var nativeAndroid = Lampa.Platform && Lampa.Platform.is && Lampa.Platform.is('android');
                var mixed = location.protocol === 'https:' && new URL(url).protocol === 'http:' && !nativeAndroid;
                failed(host + ': Нет HTTP-ответа за ' + elapsed + ' с (статус 0). ' + (mixed ?
                    'Lampa открыта по HTTPS, а API использует HTTP: возможна блокировка браузером. Нужен доступный HTTPS-адрес API.' :
                    'Проверьте доступ к серверу из сети устройства; возможны ограничения сети, TLS или CORS.'));
            }, false, {dataType: 'json', timeout: requestTimeout});
        }
        // Per-card cache. Playback resolution and retries never use this cache.
        function cacheList(url, data, resolved) {
            if (!data || !Array.isArray(data.data) || !data.data.length) return;
            listCache = listCache.filter(function (entry) { return entry.url !== url && entry.until > Date.now(); });
            listCache.push({url: url, data: JSON.stringify(data), resolved: resolved,
                until: Date.now() + (data.type === 'season' ? 120000 : 30000)});
            if (listCache.length > 10) listCache.shift();
        }
        function cancelStandby() {
            clearTimeout(standbyTimer); clearTimeout(preferTimer);
            var prior = standby; standby = null;
            if (prior) prior.network.clear();
        }
        function loadList(url, done, failed) {
            var cached = listCache.filter(function (entry) { return entry.url === url && entry.until > Date.now(); })[0];
            if (cached) { done(JSON.parse(cached.data), cached.resolved); return; }
            var choice = sources.filter(function (entry) { return entry.connection.kind === 'alloha'; })[0];
            var ticket = generation;
            if (sourceID === 'public-fxapi' && !queryOverride && !onlineStack.length &&
                !Lampa.Storage.get(sourceStorageKey, '') && choice && choice.connection.kind === 'alloha') {
                var job = {network: new Lampa.Reguest(), ready: false, expired: false, pending: false};
                standby = job;
                function promote() {
                    if (standby !== job || !job.ready || !job.expired || !alive || generation !== ticket) return;
                    sourceID = choice.id; load();
                }
                function lookup() {
                    if (standby !== job) return;
                    job.pending = true;
                    function miss() {
                        job.pending = false;
                        if (standby === job && job.fallback) job.fallback();
                    }
                    readOnline(choice.url, function (data, resolved) {
                        if (standby !== job || !Array.isArray(data.data) || !data.data.length ||
                            ['movie','season','episode'].indexOf(data.type) < 0) { miss(); return; }
                        job.pending = false;
                        cacheList(choice.url, data, resolved); job.ready = true; promote();
                    }, miss, true, choice.connection, job.network);
                }
                standbyTimer = setTimeout(lookup, 1200);
                preferTimer = setTimeout(function () { job.expired = true; promote(); }, 6000);
            }
            function waitForBackup(resume) {
                if (!job || standby !== job || !job.pending) return false;
                job.expired = true;
                job.fallback = function () { cancelStandby(); resume(); };
                return true;
            }
            readOnline(url, function (data, resolved) {
                if (!alive || generation !== ticket) return;
                if ((!Array.isArray(data.data) || !data.data.length) && waitForBackup(function () { done(data, resolved); })) return;
                cancelStandby(); cacheList(url, data, resolved); done(data, resolved);
            }, function (error) {
                if (!alive || generation !== ticket) return;
                if (waitForBackup(function () { failed(error); })) return;
                cancelStandby(); failed(error);
            }, true);
        }
        function loadOnline(url, push) {
            cancelStandby();
            var ticket = ++generation;
            if (push) voices = [];
            resolving = false; network.clear(); items = []; season = '';
            if (push && currentOnlineURL) onlineStack.push(currentOnlineURL);
            currentOnlineURL = url;
            currentOnlineType = '';
            message('Загружаем видео из источника…');
            function fallback() {
                if (push || queryOverride || onlineStack.length || Lampa.Storage.get(sourceStorageKey, '') === sourceID) return false;
                var index = sources.map(function (s) { return s.id; }).indexOf(sourceID);
                if (index < 0 || !sources[index + 1] || sources[index + 1].connection.kind === 'rezka') return false;
                var next = sources[index + 1];
                Lampa.Noty.show(sources[index].name + ' не вернул видео. Проверяем ' + next.name + '.');
                sourceID = next.id;
                load();
                return true;
            }
            loadList(url, function (data, resolvedURL) {
                if (!alive || ticket !== generation) return;
                if (['movie', 'episode', 'season', 'similar'].indexOf(data.type) < 0 || !Array.isArray(data.data)) {
                    if (!fallback()) message('Источник не вернул список видео.', load);
                    return;
                }
                if (!data.data.length && fallback()) return;
                currentOnlineType = data.type;
                if (Array.isArray(data.voice)) voices = data.voice.filter(function (voice) { return voice && voice.url; });
                else if (data.type !== 'episode' && data.type !== 'movie') voices = [];
                items = data.data.filter(function (raw) { return raw && typeof raw === 'object'; }).map(function (raw) { return onlineItem(raw, data.type, resolvedURL); });
                if (data.type === 'movie' || data.type === 'episode') {
                    items = items.filter(function (item) { return item.url || qualityKeys(item).length; });
                    if (!items.length && fallback()) return;
                }
                if (data.type === 'season') {
                    seasonChoices = items.map(function (item) { return {title: item.title, season: seasonNumber(item), online_url: item.url}; });
                    if (mediaType(movie) === 'tv' && seasonChoices.length && !autoSeasonOpened) {
                        autoSeasonOpened = true;
                        var first = seasonChoices.filter(function (choice) { return choice.season === selectedSeason; })[0] || seasonChoices[0];
                        selectedSeason = first.season;
                        loadOnline(first.online_url, true); return;
                    }
                }
                if (data.type === 'episode' && items.length && items[0].season != null) selectedSeason = String(items[0].season);
                var wanted = savedChoice().voice || (!savedChoice().ignoreFavorite && favorite());
                var voice = voices.filter(function (entry) { return wanted && streamLabel(entry.name) === streamLabel(wanted); })[0];
                if (voice && !voice.active && voiceRestoreAttempts < 1 && (data.type === 'episode' || data.type === 'movie')) {
                    voiceRestoreAttempts++;
                    loadOnline(voice.url, false); return;
                }
                if (data.type === 'episode' && items.length && jumpSeason) {
                    jumpSeason = false;
                    var finalEpisode = items.slice().sort(function (a,b) { return Number(b.episode) - Number(a.episode); })[0];
                    var progress = timelineFor(finalEpisode);
                    var followingSeason = seasonChoices.filter(function (entry) { return Number(entry.season) === Number(selectedSeason) + 1; })[0];
                    if (followingSeason && completed(progress) && !items.some(function (item) {
                        var record = timelineFor(item);
                        return record && record.updated > progress.updated;
                    })) {
                        selectedSeason = followingSeason.season; voiceRestoreAttempts = 0; voices = [];
                        loadOnline(followingSeason.online_url, false); return;
                    }
                }
                if (selectedSeason) saveChoice({season: selectedSeason});
                draw();
                enrichEpisodes();
            }, function (error) { if (alive && ticket === generation && !fallback()) message(error, function () { loadOnline(url, false); }); });
        }
        function enter(item) {
            if (item.browse) {
                if (item.kind === 'similar') { seasonChoices = []; selectedSeason = initialSeason(); autoSeasonOpened = false; voiceRestoreAttempts = 0; }
                loadOnline(item.url, true); return;
            }
            if (item.method !== 'call') { play(item, null, '720p'); return; }
            if (resolving) return;
            resolving = true;
            var ticket = generation;
            // Resolve silently; failures remain visible.
            readOnline(item.url, function (data, url) {
                if (!alive || ticket !== generation) return;
                resolving = false;
                var resolved = resolvedItem(data, url, item);
                if (!resolved.url && !Object.keys(resolved.quality).length) { Lampa.Noty.show('Нет доступного потока от 720p.'); return; }
                play(resolved, null, '720p');
            }, function (error) { if (alive && ticket === generation) { resolving = false; Lampa.Noty.show(error); } }, false);
        }
        function resolvedItem(data, url, item) {
            var resolved = onlineItem(data, item.kind || 'movie', url);
            ['id', 'title', 'season', 'episode', 'demo'].forEach(function (key) { resolved[key] = item[key]; });
            resolved.voice = item.voice || activeVoice();
            resolved.headers = resolved.headers || item.headers;
            resolved.hls_manifest_timeout = resolved.hls_manifest_timeout || item.hls_manifest_timeout;
            if (!resolved.subtitles.length) resolved.subtitles = item.subtitles || [];
            if (!resolved.audioTracks.length) resolved.audioTracks = audioTracks(item);
            resolved.ffprobe = resolved.ffprobe || item.ffprobe;
            return resolved;
        }
        function completed(record) {
            if (!record) return false;
            var duration = Number(record.duration), time = Number(record.time);
            // Lampa rounds the percentage, so 100% may still have credits left.
            return duration > 0 && isFinite(duration) && isFinite(time) && time >= duration;
        }
        function timelineFor(item) {
            var api = Lampa.Timeline;
            if (!api || typeof api.view !== 'function') return null;
            try {
                var hash = Lampa.Utils.hash([ID, movieKey(movie), item.season || '', item.episode || ''].join('|'));
                var meta = typeof api.link === 'function' ? api.link(movie, item.season, item.episode) : undefined;
                return api.view(hash, meta);
            } catch (error) { return null; }
        }
        function playbackData(item, preferred) {
            var quality = item.quality || {}, keys = qualityKeys(item);
            var key = qualityKey(keys, preferred);
            var raw = key ? quality[key] : item.url, url = directURL(raw);
            var reserve = key ? (item.qualityReserve || {})[key] || reserveURL(raw) : item.url_reserve || reserveURL(raw);
            if (!reserve && url === item.url) reserve = item.url_reserve;
            var data = {url: url, title: item.demo ? item.title : (movie.title || movie.name) + ' • ' + episodeTitle(item),
                subtitles: (Array.isArray(item.subtitles) ? item.subtitles : []).filter(function (sub) { return sub && httpURL(sub.url); })};
            if (httpURL(reserve) && !lowStream(reserve)) data.url_reserve = reserve;
            // Keep the requested start URL: Lampa overrides data.quality with its global default.
            if (keys.length > 1) {
                var levels = {}, reserves = {};
                keys.forEach(function (name) {
                    if (resolution(name) < 720 || !/^[0-9a-z×х ._-]+$/i.test(name)) return;
                    levels[name] = directURL(quality[name]);
                    var backup = (item.qualityReserve || {})[name] || reserveURL(quality[name]);
                    if (httpURL(backup)) reserves[name] = backup;
                });
                if (levels[key] && Object.keys(levels).length > 1) data.mycinema_levels = {urls: levels, reserves: reserves};
            }
            if (item.headers) data.headers = item.headers;
            if (item.hls_manifest_timeout) data.hls_manifest_timeout = item.hls_manifest_timeout;
            var tracks = audioTracks(item);
            if (tracks.length) data.translate = {tracks: tracks.map(function (track) {
                return {name: escapeText(track.name), language: escapeText(track.language || ''), label: escapeText(track.label || ''),
                    extra: {channels: track.extra && track.extra.channels, fourCC: escapeText(track.extra && track.extra.fourCC || '')}};
            })};
            if (item.ffprobe && typeof item.ffprobe === 'object') data.ffprobe = item.ffprobe;
            if (!item.demo) {
                data.card = movie;
                data.movie = movie;
                data.season = item.season; data.episode = item.episode;
                data.voice_name = item.voice || activeVoice();
                var timeline = timelineFor(item);
                if (timeline) {
                    // Replay a completed title from the beginning without clearing its stored history.
                    if (completed(timeline)) timeline = Object.assign({}, timeline, {time: 0, percent: 0});
                    // Some Lampa builds round both timestamps to whole seconds.
                    // Keep the last unfinished second resumable until playback ends.
                    // The native player mutates timeline.time during initial buffering.
                    data.mycinema_resume = Number(timeline.time) || 0;
                    var save = timeline.handler;
                    if (save) timeline.handler = function (percent, time, duration) {
                        if (progressState && progressState.work.timeline === timeline && progressState.target > 0 &&
                            Number(time) < progressState.target && !timeline.continued_bloc) return;
                        if (duration > 0 && time < duration) {
                            percent = Math.min(99, percent);
                            if (Math.round(time) === Math.round(duration)) time = Math.max(0, Math.round(duration) - 1);
                        }
                        return save.call(this, percent, time, duration);
                    };
                    data.timeline = timeline;
                }
            }
            return data;
        }
        function resolveNext(item, context, done, failed) {
            function resolved(data, url) {
                var result = resolvedItem(data, url, item);
                if (!result.url && !Object.keys(result.quality).length) { failed('Источник не вернул ссылку на серию.'); return; }
                done(result);
            }
            function call(row) {
                readOnline(row.url, resolved, failed, false, context.connection, playbackNetwork);
            }
            if (item.method === 'call') { call(item); return; }
            // Direct episode links can expire during a long season: refresh the list on demand.
            readOnline(context.listURL, function (data, url) {
                if (!data || data.type !== 'episode' || !Array.isArray(data.data)) { failed('Не удалось обновить список серий.'); return; }
                var row = data.data.filter(function (raw) { return raw && String(raw.e) === String(item.episode) && (raw.s == null || String(raw.s) === String(item.season)); })[0];
                if (!row) { failed('Серия больше не доступна в выбранном переводе.'); return; }
                var fresh = onlineItem(row, 'episode', url);
                if (fresh.method === 'call') call(fresh);
                else resolved(row, url);
            }, failed, true, context.connection, playbackNetwork);
        }
        var cancelRecoverySeek = function () {};
        function stopMonitor() {
            if (stallTimer !== null) clearInterval(stallTimer);
            stallTimer = null; monitored = null;
            recoveryNetwork.clear(); cancelRecoverySeek();
        }
        function onQuality(event) {
            var work = Lampa.Player.playdata(), levels = work && work.mycinema_levels;
            if (!levels || work.mycinema_session !== playbackID || !event || levels.urls[event.name] !== event.url) return;
            delete work.url_reserve;
            if (levels.reserves[event.name]) work.url_reserve = levels.reserves[event.name];
        }
        function playerLevels(work) {
            if (!alive || !work || work.mycinema_session !== playbackID) return;
            var panel = Lampa.PlayerPanel;
            if (work.mycinema_levels && panel.quality) panel.quality(work.mycinema_levels.urls, work.url);
            if (monitored === work || Lampa.Storage.field('mycinema_recovery') === 'no') return;
            stopMonitor();
            monitored = work;
            var context = playingContext, previous = -1, stalled = 0, tick = Date.now(), busy = false;
            var refreshed = false, reserveUsed = false, reduced = false, startPos = Number(work.timeline && work.timeline.time) || 0, stable = 0;
            function valid() { return alive && monitored === work && playbackID === work.mycinema_session && Lampa.Player.playdata() === work; }
            function offer() {
                if (!valid()) return;
                stopMonitor();
                Lampa.Select.show({title: 'Видео не загружается', items: [{title: 'Выбрать другой источник', change: true}, {title: 'Остаться в плеере'}],
                    onBack: function () { Lampa.Player.toggle(); },
                    onSelect: function (option) {
                        if (!option.change || !alive || Lampa.Player.playdata() !== work) { Lampa.Player.toggle(); return; }
                        Lampa.Player.close();
                        if (work.timeline && work.timeline.handler && startPos > 0) {
                            var duration = Number(work.timeline.duration) || 0;
                            work.timeline.handler(duration ? startPos * 100 / duration : work.timeline.percent, startPos, duration);
                        }
                        listCache = []; refocus();
                        if (isActive()) filter.render().find('.filter--sort').trigger('hover:enter');
                    }});
            }
            function restart(url, reason) {
                if (!valid() || !httpURL(url)) return;
                busy = true; stalled = 0;
                var timer;
                function seek() {
                    cancelRecoverySeek();
                    if (valid() && startPos > 0) {
                        if (work.timeline) work.timeline.continued = true;
                        Lampa.PlayerVideo.to(startPos);
                    }
                }
                cancelRecoverySeek = function () {
                    clearTimeout(timer); Lampa.PlayerVideo.listener.remove('loadeddata', seek);
                    cancelRecoverySeek = function () {}; busy = false; stalled = 0;
                };
                Lampa.PlayerVideo.listener.follow('loadeddata', seek);
                timer = setTimeout(function () { cancelRecoverySeek(); if (valid()) retry(); }, 18000);
                if (work.timeline && startPos > 0) work.timeline.time = startPos;
                Lampa.Noty.show(reason);
                panel.listener.send('flow', {url: url});
            }
            function retry() {
                if (!valid()) return;
                var urls = work.mycinema_levels && work.mycinema_levels.urls || {};
                var level = Object.keys(urls).filter(function (key) { return urls[key] === work.url; })[0];
                if (!reduced && resolution(level) > 1080 && (urls['1080p'] || urls['1080']) &&
                    sourceID === 'cinema-alloha' && Lampa.Storage.field('mycinema_alloha_recovery') === 'yes') {
                    reduced = true; delete work.url_reserve;
                    restart(urls['1080p'] || urls['1080'], 'Alloha · переход на 1080p'); return;
                }
                if (!refreshed && context) {
                    refreshed = true; busy = true;
                    var original = work.url, frozenAt = previous;
                    var index = context.rows.filter(function (row) {
                        return !row.browse && (work.episode != null ? String(row.episode) === String(work.episode) &&
                            String(row.season) === String(work.season) : row === context.selected);
                    })[0];
                    function current() {
                        if (!valid()) return false;
                        busy = false;
                        var video = Lampa.PlayerVideo.video();
                        return work.url === original && video && !video.paused && !video.seeking && !video.ended &&
                            !document.hidden && Number(video.currentTime) === frozenAt && video.readyState < 3;
                    }
                    function failed() { if (current()) retry(); }
                    function fresh(data, url) {
                        if (!current()) return;
                        var item = resolvedItem(data, url, index), result = playbackData(item, level || '720p');
                        if (!httpURL(result.url)) { retry(); return; }
                        if (result.mycinema_levels) work.mycinema_levels = result.mycinema_levels;
                        else delete work.mycinema_levels;
                        if (result.url_reserve) work.url_reserve = result.url_reserve;
                        restart(result.url, 'Обновляем ссылку на видео');
                    }
                    if (!index) { failed(); return; }
                    if (index.method === 'call') readOnline(index.url, fresh, failed, false, context.connection, recoveryNetwork);
                    else readOnline(context.listURL, function (result, url) {
                        if (!Array.isArray(result.data)) { failed(); return; }
                        var matches = result.data.filter(function (row) {
                            return row && (index.episode != null ? String(row.e) === String(index.episode) && (row.s == null || String(row.s) === String(index.season)) :
                                (row.voice_name || streamLabel(row.translate) || row.name || row.title) === (index.voice || index.title));
                        });
                        if (matches.length === 1 && matches[0].method !== 'call') fresh(matches[0], url);
                        else failed();
                    }, failed, true, context.connection, recoveryNetwork);
                    return;
                }
                if (!reserveUsed && httpURL(work.url_reserve) && work.url_reserve !== work.url) {
                    reserveUsed = true;
                    var reserve = work.url_reserve; delete work.url_reserve;
                    restart(reserve, 'Включаем резервную ссылку'); return;
                }
                offer();
            }
            stallTimer = setInterval(function () {
                if (!valid()) { stopMonitor(); return; }
                var video = Lampa.PlayerVideo.video(), now = Date.now(), gap = now - tick;
                tick = now;
                var pos = Number(video && video.currentTime);
                if (busy || !video || video.paused || video.ended || video.seeking || video.rewind || audioSeeking ||
                    episodeResolving || document.hidden || !isFinite(pos) || gap > 3500 || gap < 0) {
                    stalled = stable = 0; previous = pos; return;
                }
                if (pos > previous && video.readyState >= 3) {
                    stable += gap;
                    if (stable >= 60000) refreshed = reserveUsed = reduced = false;
                } else stable = 0;
                if (pos > 0) startPos = pos;
                if (pos !== previous || video.readyState >= 3) stalled = 0;
                else stalled += gap;
                previous = pos;
                if (stalled >= 20000) { stalled = 0; retry(); }
            }, 1000);
        }
        Lampa.PlayerPanel.listener.follow('quality', onQuality);
        var progressState = null, boundVideo = null;
        function detachEnd() {
            if (boundVideo) {
                boundVideo.removeEventListener('ended', markEnd, true);
                boundVideo.removeEventListener('pause', savePosition);
            }
            boundVideo = null;
        }
        function markEnd(event) {
            var work = Lampa.Player.playdata(), video = event.currentTarget;
            if (!alive || !work || work.mycinema_session !== playbackID || video !== boundVideo ||
                !video.ended || !work.timeline || work.timeline.stop_recording) return;
            var duration = Number(video.duration);
            if (!(duration > 0 && isFinite(duration))) return;
            if (progressState && progressState.work === work) progressState = null;
            work.mycinema_resume = 0;
            work.timeline.duration = work.timeline.time = duration;
            work.timeline.percent = 100;
            if (work.timeline.handler) work.timeline.handler(100, duration, duration);
        }
        function track(work) {
            if (!work.timeline || !playbackID || work.mycinema_session !== playbackID) return;
            var target = completed(work.timeline) ? 0 : Number(work.mycinema_resume || work.timeline.time) || 0;
            progressState = {work: work, target: target, position: target, duration: Number(work.timeline.duration) || 0,
                saved: Date.now(), attempts: 0, lastTry: 0, dirty: false};
        }
        function savePosition() {
            var state = progressState;
            if (!state || !state.dirty || !state.duration || state.target) return;
            var record = state.work.timeline;
            if (!record.handler || record.stop_recording || record.waiting_for_user) return;
            state.saved = Date.now();
            state.dirty = false;
            record.time = state.work.mycinema_resume = state.position;
            record.duration = state.duration;
            record.percent = Math.min(99, Math.round(100 * state.position / state.duration));
            record.handler(record.percent, record.time, record.duration);
        }
        function onProgress(event) {
            var state = progressState;
            if (!state || !alive || !event || audioSeeking || state.work.mycinema_session !== playbackID ||
                state.work !== Lampa.Player.playdata()) return;
            var record = state.work.timeline, duration = Number(event.duration), pos = Number(event.current);
            if (!isFinite(duration) || duration <= 0 || !isFinite(pos) || pos < 0 || record.stop_recording) return;
            if (record.continued_bloc) state.target = 0;
            else if (record.waiting_for_user) return;
            var video = Lampa.PlayerVideo.video();
            if (video && (video.seeking || video.rewind)) return;
            if (state.target > 0) {
                if (state.target >= duration || Math.abs(pos - state.target) < 0.75 || (pos > 10 && pos < state.target - 5 && pos < duration - 16)) {
                    state.target = 0;
                } else if (pos < state.target) {
                    // Retry a seek ignored before the stream became seekable, without looping.
                    if (state.attempts && Date.now() - state.lastTry < 1500) return;
                    if (state.attempts >= 3) {
                        state.target = 0;
                        Lampa.Noty.show('Поток не поддержал переход к сохранённой позиции.');
                    } else {
                        state.lastTry = Date.now(); state.attempts++;
                        record.time = state.target;
                        record.continued = true;
                        Lampa.PlayerVideo.to(state.target);
                        return;
                    }
                } else state.target = 0;
            }
            if (pos <= 0 || pos >= duration) return;
            state.position = pos; state.duration = duration; state.dirty = true;
            if (Date.now() - state.saved >= 15000) savePosition();
        }
        function playerClosed() {
            savePosition(); progressState = null;
            detachEnd(); stopMonitor(); audioRequest++; audioNetwork.clear(); cancelAudioSeek();
        }
        function configureAudio(data, embedded) {
            if (!alive || !data || data.mycinema_session !== playbackID || !data.mycinema_voiceovers) return;
            embedded = embedded || data.mycinema_native_tracks;
            var nativeTracks = embedded && embedded.length > 1;
            if (Lampa.PlayerPanel.setTranslate) Lampa.PlayerPanel.setTranslate(nativeTracks ? data.translate || {} : {});
            if (Lampa.PlayerPanel.setTracks) Lampa.PlayerPanel.setTracks(nativeTracks ? embedded : data.mycinema_voiceovers);
        }
        function playerStart(data) {
            if (data && data.mycinema_session === playbackID) {
                delete data.voiceovers;
                track(data);
            }
            configureAudio(data);
        }
        function playerReady(data) { configureAudio(data); playerLevels(data); }
        function playerLoaded() {
            var work = Lampa.Player.playdata();
            if (!work || work.mycinema_session !== playbackID) return;
            if (!progressState || progressState.work !== work) track(work);
            detachEnd();
            var video = Lampa.PlayerVideo.video();
            if (video && video.addEventListener && video.removeEventListener) {
                boundVideo = video;
                video.addEventListener('ended', markEnd, true);
                video.addEventListener('pause', savePosition);
            }
            playerReady(work);
        }
        function nativeAudio(event) {
            var data = Lampa.Player.playdata();
            if (data && data.mycinema_session === playbackID) data.mycinema_native_tracks = event && event.tracks;
            configureAudio(data, event && event.tracks);
        }
        function afterClose(event) {
            if (!alive || !event || !event.data || event.data.mycinema_session !== playbackID) return;
            if (progressState && progressState.work === event.data) playerClosed();
            restoreFocus = true; refocus();
        }
        Lampa.Player.listener.follow('close', afterClose);
        Lampa.Player.listener.follow('destroy', playerClosed);
        Lampa.Player.listener.follow('start', playerStart);
        Lampa.Player.listener.follow('ready', playerReady);
        Lampa.PlayerVideo.listener.follow('tracks', nativeAudio);
        Lampa.PlayerVideo.listener.follow('loadeddata', playerLoaded);
        Lampa.PlayerVideo.listener.follow('timeupdate', onProgress);
        function attachVoices(data, item, context, session, inner) {
            // Keep native track detection enabled; real multi-track streams take priority.
            if (item.demo) return;
            function singleTrack() {
                data.mycinema_voiceovers = [{name: escapeText(data.voice_name || 'Текущая аудиодорожка'), enabled: true, selected: true,
                    onSelect: function () { Lampa.Noty.show('Другие аудиодорожки в этом потоке недоступны.'); }}];
                data.voiceovers = data.mycinema_voiceovers;
            }
            if (!context.connection) { singleTrack(); return; }
            var options = context.voices.filter(function (voice) { return voice && voice.url && voice.name; }).map(function (voice) {
                return {name: voice.name, url: voice.url};
            });
            if (options.length < 2 && item.episode == null) options = context.rows.filter(function (row) {
                return !row.browse && row.voice;
            }).map(function (row) { return {name: row.voice, row: row}; });
            var names = [];
            options = options.filter(function (option) { if (names.indexOf(option.name) >= 0) return false; names.push(option.name); return true; });
            if (options.length < 2) { singleTrack(); return; }
            var selected = item.voice || context.voice;
            data.mycinema_voiceovers = options.map(function (option) {
                return {name: escapeText(option.name), enabled: option.name === selected, selected: option.name === selected, onSelect: function () {
                    var work = Lampa.Player.playdata();
                    if (!alive || session !== playbackID || !work || work.mycinema_session !== session || String(work.episode) !== String(item.episode)) return;
                    if (audioSeeking || episodeResolving) {
                        data.mycinema_voiceovers.forEach(function (voice) { voice.enabled = voice.selected = voice.name === escapeText(selected); });
                        Lampa.Noty.show('Дождитесь загрузки текущего переключения.'); return;
                    }
                    if (option.name === selected) return;
                    var ticket = ++audioRequest;
                    audioNetwork.clear();
                    function valid() { return alive && session === playbackID && ticket === audioRequest && Lampa.Player.playdata() === work; }
                    function failed(error) {
                        if (!valid()) return;
                        data.mycinema_voiceovers.forEach(function (voice) { voice.enabled = voice.selected = voice.name === escapeText(selected); });
                        Lampa.Noty.show(error);
                    }
                    function finish(resolved, rows, listURL, newVoices) {
                        if (!valid()) return;
                        if (!httpURL(playbackData(resolved, context.preferred).url)) { failed('В выбранной озвучке нет ссылки на видео.'); return; }
                        var video = Lampa.PlayerVideo.video(), time = video ? Number(video.currentTime) || 0 : Number(work.timeline && work.timeline.time) || 0;
                        var paused = video && video.paused;
                        rememberVoice(option.name); items = rows; voices = newVoices; currentOnlineURL = listURL;
                        draw(true);
                        play(Object.assign({}, resolved, {voice: option.name}), {work: work, time: time, paused: paused,
                            context: {connection: context.connection, listURL: listURL, rows: rows, voices: newVoices, voice: option.name, preferred: context.preferred}});
                    }
                    function resolve(row, rows, url, newVoices) {
                        row.voice = option.name;
                        if (row.method !== 'call') { finish(row, rows, url, newVoices); return; }
                        readOnline(row.url, function (result, resolvedURL) { finish(resolvedItem(result, resolvedURL, row), rows, url, newVoices); }, failed, false, context.connection, audioNetwork);
                    }
                    var url = option.url || context.listURL;
                    readOnline(url, function (result, listURL) {
                        if (!valid()) return;
                        if (!Array.isArray(result.data) || ['movie', 'episode'].indexOf(result.type) < 0) { failed('Не удалось получить выбранную озвучку.'); return; }
                        var rows = result.data.filter(function (raw) { return raw && typeof raw === 'object'; }).map(function (raw) { return onlineItem(raw, result.type, listURL); });
                        var row = rows.filter(function (entry) {
                            return !entry.browse && (item.episode != null ? String(entry.episode) === String(item.episode) && (entry.season == null || String(entry.season) === String(item.season)) :
                                !option.row || entry.voice === option.name);
                        })[0];
                        if (!row) { failed('Эта серия недоступна в выбранной озвучке.'); return; }
                        var newVoices = (Array.isArray(result.voice) ? result.voice : context.voices).filter(function (voice) { return voice && voice.url && typeof voice.name === 'string'; }).map(function (voice) { return Object.assign({}, voice, {active: voice.name === option.name}); });
                        resolve(row, rows, listURL, newVoices);
                    }, failed, true, context.connection, audioNetwork);
                }};
            });
            data.voiceovers = data.mycinema_voiceovers;
        }
        function play(item, change, preferred) {
            var player = Lampa.Storage.field('player'), inner = !player || player === 'inner' || player === 'lampa';
            var context = change ? change.context : {connection: currentBackend, listURL: currentOnlineURL, rows: items.slice(), voices: voices.slice(), voice: activeVoice(), preferred: preferred};
            var data = playbackData(item, context.preferred);
            if (!httpURL(data.url)) { Lampa.Noty.show('Нет доступного видео от 720p.'); return; }
            var session = ++playbackSequence;
            playbackID = session;
            episodeResolving = false;
            playbackNetwork.clear();
            playerClosed();
            function remember(row) {
                if (row.demo || !alive || session !== playbackID) return;
                lastPlayed = row; restoreFocus = true;
                var update = {};
                if (row.season != null) update.season = String(row.season);
                if (row.voice) update.voice = row.voice;
                saveChoice(update);
            }
            playingContext = context;
            context.selected = context.rows.filter(function (row) {
                return row === item || (item.episode == null && (row.id === item.id || row.voice && row.voice === item.voice));
            })[0] || item;
            data.mycinema_session = session;
            attachVoices(data, item, context, session, inner);
            var voice = item.voice || activeVoice(), seen = Object.create(null);
            var episodes = item.demo || item.episode == null ? [] : context.rows.filter(function (row) {
                var key = String(row.season) + ':' + String(row.episode);
                if (row.browse || row.episode == null || String(row.season) !== String(item.season) || seen[key]) return false;
                seen[key] = true; return true;
            }).sort(function (a, b) { return Number(a.episode) - Number(b.episode); });
            // External players receive concrete URLs; resolver callbacks belong to Lampa's inner player.
            if (!inner && episodes.some(function (row) { return row.method === 'call'; })) episodes = [];
            var playlist = episodes.map(function (row) {
                var selected = String(row.episode) === String(item.episode);
                var snapshot = Object.assign({}, row, {voice: row.voice || voice});
                var entry = selected ? Object.assign({}, data) : playbackData(snapshot, context.preferred);
                entry.callback = function () { remember(snapshot); };
                if (!selected && inner && context.connection && context.listURL) {
                    entry.url = function (ready) {
                        if (!alive || session !== playbackID) return;
                        episodeResolving = true;
                        var finished = false;
                        function finish(resolved, error) {
                            if (finished || !alive || session !== playbackID) return;
                            finished = true;
                            episodeResolving = false;
                            if (error) { entry.url = ''; Lampa.Noty.show(error); }
                            else {
                                delete entry.url_reserve; delete entry.mycinema_levels;
                                Object.assign(entry, playbackData(resolved, context.preferred));
                                entry.mycinema_session = session;
                                attachVoices(entry, resolved, context, session, inner);
                                if (!httpURL(entry.url)) { entry.url = ''; Lampa.Noty.show('Ссылка на серию недоступна.'); }
                            }
                            ready();
                        }
                        resolveNext(snapshot, context, function (resolved) { finish(resolved); }, function (error) { finish(null, error); });
                    };
                }
                return entry;
            });
            if (!playlist.length) playlist = [data];
            if (playlist.length > 1) data.playlist = playlist;
            context.playlist = playlist;
            remember(Object.assign({}, item, {voice: voice}));
            if (change) {
                var work = change.work, timeline = work.timeline;
                ['url_reserve', 'mycinema_levels', 'headers', 'segments', 'hls_manifest_timeout', 'translate', 'ffprobe', 'mycinema_native_tracks', 'mycinema_voiceovers', 'playlist'].forEach(function (key) { delete work[key]; });
                Object.assign(work, data);
                delete work.voiceovers;
                if (timeline) { work.timeline = timeline; timeline.time = change.time; timeline.continued = false; }
                work.mycinema_resume = change.time;
                track(work);
                if (progressState) progressState.target = 0;
                configureAudio(work);
                var timer;
                function seek() {
                    cancelAudioSeek();
                    if (!alive || session !== playbackID || Lampa.Player.playdata() !== work) return;
                    if (change.time > 0) Lampa.PlayerVideo.to(change.time);
                    if (timeline) timeline.continued = true;
                    if (change.paused) Lampa.PlayerVideo.pause();
                    if (Lampa.Player.subtitles) Lampa.Player.subtitles(work.subtitles || []);
                }
                audioSeeking = true;
                cancelAudioSeek = function () { audioSeeking = false; clearTimeout(timer); Lampa.PlayerVideo.listener.remove('loadeddata', seek); cancelAudioSeek = function () {}; };
                Lampa.PlayerVideo.listener.follow('loadeddata', seek);
                timer = setTimeout(cancelAudioSeek, 30000);
                Lampa.PlayerPanel.listener.send('flow', {url: data.url});
            } else Lampa.Player.play(data);
            Lampa.Player.playlist(playlist);
        }
        function artworkFor(item) {
            var images = [];
            function add(url) { if (httpURL(url) && images.indexOf(url) < 0) images.push(url); }
            function tmdb(path) {
                if (httpURL(path)) { add(path); return; }
                if (typeof path === 'string' && /^\/(?!\/).+/.test(path) && Lampa.TMDB && typeof Lampa.TMDB.image === 'function') add(Lampa.TMDB.image('t/p/w300' + path));
            }
            add(item.poster);
            if (!item.demo && !item.browse) {
                tmdb(episodeMetadata(item).still_path);
                tmdb(movie.backdrop_path);
                tmdb(movie.poster_path);
                add(movie.img);
            }
            return images;
        }
        function decorateArtwork(row, item) {
            var images = artworkFor(item), thumb = row.find('.mycinema-thumb');
            var key = JSON.stringify(images);
            if (thumb.attr('data-artwork') === key) return;
            thumb.attr('data-artwork', key).removeAttr('data-image').removeClass('mycinema-thumb--loaded').find('img').off().remove();
            if (!images.length) return;
            var index = 0, image = $('<img alt="" />');
            function nextImage() {
                if (!alive) return;
                thumb.removeClass('mycinema-thumb--loaded');
                if (index >= images.length) { image.off().remove(); thumb.removeAttr('data-image'); return; }
                var url = images[index++];
                thumb.attr('data-image', url);
                image.attr('src', url);
            }
            image.on('load', function () { if (alive) thumb.addClass('mycinema-thumb--loaded'); }).on('error', nextImage);
            thumb.prepend(image);
            nextImage();
        }
        function decorateRow(row, item) {
            var episode = episodeMetadata(item), voice = item.voice || activeVoice();
            var title = item.episode == null ? episodeTitle(item) : streamLabel(episodeTitle(item));
            var rating = Number(item.rating || episode.vote_average), date = item.date || episode.air_date;
            var labels = [];
            if (rating > 0 && rating <= 10) labels.push('★ ' + rating.toFixed(1));
            if (date) labels.push(dateText(date));
            if ((item.episode == null || !activeVoice()) && voice && voice !== title) labels.push(streamLabel(voice));
            if (item.info && item.episode == null) labels.push(item.info);

            row.find('.mycinema-title').text(title).attr('title', title);
            row.find('.mycinema-info').text(labels.join(' • '));
            row.find('.mycinema-duration').text(durationText(item.duration || (episode.runtime ? episode.runtime * 60 : 0)));
            var quality = qualityKeys(item).join(' / ') || item.qualityLabel || '';
            if (!quality && currentBackend && currentBackend.kind === 'rutube' && !item.browse) quality = 'Авто';
            if (item.episode != null || currentOnlineType === 'episode') row.find('.mycinema-quality').remove();
            else row.find('.mycinema-quality').text(quality).attr('title', quality);
            decorateArtwork(row, item);
            if (!item.demo && !item.browse) {
                var timeline = timelineFor(item);
                var percent = Number(timeline && timeline.percent) || 0;
                if (timeline && timeline.duration > 0 && timeline.time > 0) {
                    percent = 100 * timeline.time / timeline.duration;
                }
                percent = Math.max(0, Math.min(100, percent));
                row.find('.mycinema-progress').css('width', percent + '%');
                row.children('.mycinema-track').toggle(percent > 0)
                    .attr('aria-valuenow', String(Math.floor(percent)));
            }
        }
        function updateHistory() {
            if (!historyRow) return;
            var viewed = items.filter(function (item) { return !item.demo && !item.browse; }).map(function (item) {
                return {item: item, timeline: timelineFor(item)};
            }).filter(function (entry) { return entry.timeline && (Number(entry.timeline.time) > 0 || Number(entry.timeline.percent) > 0); });
            viewed.sort(function (a, b) { return (b.timeline.updated || 0) - (a.timeline.updated || 0); });
            var resume = viewed[0], next = false;
            if (resume && resume.item.episode != null && completed(resume.timeline)) {
                var following = items.filter(function (row) {
                    return String(row.season) === String(resume.item.season) && Number(row.episode) > Number(resume.item.episode);
                }).sort(function (a,b) { return Number(a.episode) - Number(b.episode); })[0];
                resume = following ? {item: following, timeline: timelineFor(following) || {}} : null;
                next = true;
            }
            if (resume && resume.item.episode == null && savedChoice().voice) {
                var dubbed = items.filter(function (entry) { return !entry.browse && entry.voice === savedChoice().voice; })[0];
                if (dubbed) resume.item = dubbed;
            }
            if (resume && resume.item.episode == null && completed(resume.timeline)) resume = null;
            historyRow.toggle(!!resume);
            resumeRow = resume && resume.item;
            historyRow.find('.mycinema-history-text').text(resume ? (next ? 'Следующая серия · ' : 'Продолжить · ') + (episodeMetadata(resume.item).name || resume.item.title || 'Видео') : '');
            historyRow.toggleClass('selector', !!resume).toggleClass('mycinema-history--empty', !resume).off('hover:enter');
            historyRow.find('.mycinema-history-time').text(resume && resume.timeline.time ? durationText(Number(resume.timeline.time)) : '');
            if (resume) historyRow.on('hover:enter', function () { enter(resume.item); });
        }
        function updateSourceMenu() {
            var selected = sources.filter(function (s) { return s.id === sourceID; })[0];
            filter.render().find('.filter--sort span').text('Источник');
            filter.render().find('.filter--search').toggleClass('hide', !currentBackend);
            filter.chosen('sort', selected ? [escapeText(selected.name)] : []);
            filter.render().find('.filter--sort > div').text(selected ? selected.name : '');
            filter.render().find('.filter--sort').attr('title', selected ? selected.name : 'Источник');
            var actions = [{title: 'Обновить список', refresh: true}];
            if (Lampa.Storage.get(sourceStorageKey, '')) actions.unshift({title: 'Выбирать автоматически', automatic: true});
            filter.set('sort', sources.map(function (s) { return {title: escapeText(s.name), source: s.id, selected: s.id === sourceID}; }).concat(actions));
        }
        // Lampa.Filter.show reopens the parent menu after a nested selection.
        // Return to the episode list instead, once the new results arrive.
        var filterOptions = [];
        // Lampa may skip translating a mouse click into hover:enter. Handle it once,
        // before Lampa schedules its delayed synthetic event on the same element.
        function bindFilterClick(item) {
            var node = item[0];
            if (!node || node.mycinemaClick) return;
            node.mycinemaClick = true;
            node.addEventListener('click', function (event) {
                if (event.button > 0 || !alive || !isActive()) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                item.trigger('hover:enter');
            }, true);
        }
        function openFilter() {
            if (!alive || !isActive()) return;
            var options = filterOptions;
            if (!options || !options.length) return;
            Lampa.Select.show({
                title: 'Фильтр', items: options, onBack: refocus, onDraw: bindFilterClick,
                onSelect: function (option) {
                    if (!option.items) { filter.onSelect('filter', option); return; }
                    Lampa.Select.show({
                        title: option.title, items: option.items, onBack: openFilter, onDraw: bindFilterClick,
                        onSelect: function (entry) { filter.onSelect('filter', option, entry); }
                    });
                }
            });
        }
        function updateFilters() {
            var seasons = [];
            items.forEach(function (item) { if (item.season != null && seasons.indexOf(String(item.season)) < 0) seasons.push(String(item.season)); });
            seasons.sort(function (a, b) { return Number(a) - Number(b); });
            var options = [];
            if (voices.length) options.push({title: 'Перевод', subtitle: escapeText(streamLabel(activeVoice())), noselect: true, kind: 'voice', items: voices.map(function (voice) {
                return {title: escapeText(streamLabel(voice.name) || 'Перевод'), online_url: voice.url, selected: !!voice.active};
            })});
            var seasonOptions = seasonChoices.length ? seasonChoices.map(function (choice) {
                return {title: escapeText(choice.title), season: choice.season, online_url: choice.online_url, selected: choice.season === selectedSeason};
            }) : (seasons.length ? [{title: 'Все сезоны', season: '', selected: !season}].concat(seasons.map(function (s) {
                return {title: 'Сезон ' + escapeText(s), season: s, selected: season === s};
            })) : []);
            if (seasonOptions.length) options.unshift({title: 'Сезон', subtitle: escapeText(selectedSeason || season || 'Все сезоны'), noselect: true, kind: 'season', items: seasonOptions});
            if (options.length) options.push({title: 'Сбросить фильтр', reset: true, noselect: true});
            filterOptions = options;
            filter.set('filter', options);
            filter.chosen('filter', [selectedSeason || season ? 'Сезон: ' + escapeText(selectedSeason || season) : '', escapeText(streamLabel(activeVoice()))].filter(Boolean));
        }
        function draw(quiet) {
            scroll.clear(); scroll.reset(); last = null;
            updateSourceMenu();
            updateFilters();
            historyRow = $('<div class="mycinema-history"><div class="mycinema-history-icon">' + ICON + '</div><div class="mycinema-history-text"></div><div class="mycinema-history-time"></div></div>');
            historyRow.on('hover:focus', function () { last = historyRow[0]; scroll.update(historyRow, true); });
            scroll.append(historyRow);
            updateHistory();
            var visible = items.filter(function (item) { return !season || String(item.season) === season; });
            if (currentBackend && currentBackend.kind === 'rutube' && !visible.some(function (item) { return !item.browse; })) {
                scroll.append($('<div class="mycinema-message"></div>').text('В этой выдаче Rutube фильм с подходящими названием и годом не найден. Можно проверить следующую страницу или другой источник.'));
            } else if (!visible.length) scroll.append($('<div class="mycinema-message"></div>').text(currentBackend && currentBackend.kind === 'veoveo' ?
                (currentOnlineType === 'similar' ? 'VeoVeo: фильм не найден в индексе этого источника. Уточните название или выберите другой источник.' : 'VeoVeo: источник не вернул доступных видео для выбранного фильма или сезона. Выберите другой источник.') :
                'Для этой карточки видео не найдено. Выберите другой источник или добавьте фильм в каталог сервера.'));
            visible.forEach(function (item) {
                var row = $('<div class="mycinema-row selector"><div class="mycinema-thumb"><div class="mycinema-number"></div><div class="mycinema-progress"></div></div><div class="mycinema-body"><div class="mycinema-title"></div><div class="mycinema-info"></div></div><div class="mycinema-meta"><div class="mycinema-duration"></div><div class="mycinema-quality"></div></div></div>');
                if (item.episode != null && !item.browse) {
                    var track = $('<div class="mycinema-track" role="progressbar" aria-label="Просмотрено" aria-valuemin="0" aria-valuemax="100"></div>');
                    track.append(row.find('.mycinema-progress')).appendTo(row);
                }
                row.data('mycinema-item', item);
                row.find('.mycinema-thumb').toggleClass('mycinema-thumb--episode', item.episode != null);
                row.find('.mycinema-number').text(item.browse ? '›' : item.episode != null ? ('0' + item.episode).slice(-Math.max(2, String(item.episode).length)) : '▶');
                decorateRow(row, item);
                row.on('hover:focus', function () { last = row[0]; scroll.update(row, true); });
                row.on('hover:enter', function () { enter(item); });
                scroll.append(row);
                if (!last) last = row[0];
            });
            restoreFocus = true;
            if (!quiet) refocus();
        }
        function load() {
            cancelStandby(); playbackID = 0; playbackNetwork.clear(); playerClosed();
            onlineStack = []; voices = []; seasonChoices = []; selectedSeason = initialSeason(); autoSeasonOpened = false; voiceRestoreAttempts = 0; resolving = false; currentOnlineURL = '';
            var selected = sources.filter(function (s) { return s.id === sourceID; })[0];
            currentBackend = selected && selected.connection;
            filterOptions = [];
            updateSourceMenu(); filter.set('filter', []); filter.chosen('filter', []);
            var needsIDs = currentBackend.kind === 'alloha' &&
                ['tmdb', 'cub'].indexOf(namespace(movie)) >= 0 && /^\d+$/.test(String(movie.id)) && (!movie.kinopoisk_id || !movie.imdb_id);
            if (needsIDs && !externalIDsTried[currentBackend.base] && !listCache.some(function (entry) { return entry.url === selected.url && entry.until > Date.now(); })) {
                externalIDsTried[currentBackend.base] = true;
                var lookupTicket = ++generation;
                network.clear(); message('Уточняем карточку фильма…');
                function continueLoad() {
                    if (!alive || lookupTicket !== generation) return;
                    selected.url = onlineURL(selected.url, onlineParams(movie), currentBackend);
                    loadOnline(searchURL(selected.url, currentBackend), false);
                }
                readOnline(onlineURL(currentBackend.base + '/externalids', onlineParams(movie), currentBackend), function (ids) {
                    if (!alive || lookupTicket !== generation) return;
                    if (!movie.kinopoisk_id && /^\d+$/.test(String(ids.kinopoisk_id || ''))) movie.kinopoisk_id = String(ids.kinopoisk_id);
                    if (!movie.imdb_id && /^tt\d+$/.test(String(ids.imdb_id || ''))) movie.imdb_id = String(ids.imdb_id);
                    continueLoad();
                }, continueLoad, false, currentBackend, network);
                return;
            }
            selected.url = onlineURL(selected.url, onlineParams(movie), currentBackend);
            loadOnline(searchURL(selected.url, currentBackend), false);
        }
        function discover() {
            // Fixed routes: never load a public list of unrelated providers.
            sources = [];
            function add(id, name, kind, path) {
                var connection = {kind: kind, base: kind === 'filmix' || kind === 'rezka' ? WTCH : kind === 'alloha' ? ALLOHA : DEVICE_ORIGIN};
                sources.push({id: id, name: name, connection: connection, url: onlineURL(path, onlineParams(movie), connection)});
            }
            add('public-fxapi', 'Filmix', 'filmix', '/lite/fxapi');
            add('cinema-alloha', 'Alloha', 'alloha', '/lite/alloha');
            if (mediaType(movie) !== 'tv') add('device-rutube', 'Rutube', 'rutube', '/rutube');
            add('device-veoveo', 'VeoVeo', 'veoveo', '/veoveo');
            add('public-rezka', 'Filmix Rezka', 'rezka', '/lite/filmixrezka');
            var saved = Lampa.Storage.get(sourceStorageKey, '');
            sourceID = sources.some(function (s) { return s.id === saved; }) ? saved : sources[0].id;
            load();
        }
        function back() { Lampa.Activity.backward(); }
        this.create = function () {
            files.render().addClass('mycinema-screen');
            files.render().addClass('mycinema-compact');
            files.appendHead(filter.render().addClass('mycinema-toolbar')); files.appendFiles(scroll.render());
            filter.render().on('hover:focus', '.selector', function () { scroll.minus(files.render().find('.explorer__files-head')); });
            scroll.minus(files.render().find('.explorer__files-head'));
            filter.render().find('.filter--search').insertAfter(filter.render().find('.filter--filter'));
            var filterButton = filter.render().find('.filter--filter');
            filterButton.off('hover:enter').on('hover:enter', openFilter);
            bindFilterClick(filterButton);
            filter.onBack = refocus;
            filter.onSearch = function (query, flags) {
                query = String(query || '').trim();
                if (!query) { refocus(); return; }
                queryOverride = query; globalSearch = !!(flags && flags.global);
                searchParams.search = query;
                filter.render().find('.filter--search > div').text(query).removeClass('hide');
                Lampa.Select.close(); load();
            };
            filter.onSelect = function (type, choice, subchoice) {
                if (type === 'sort') {
                    Lampa.Select.close();
                    if (choice.automatic) Lampa.Storage.set(sourceStorageKey, '');
                    if (choice.refresh || choice.automatic) { listCache = []; externalIDsTried = {}; discover(); return; }
                    sourceID = choice.source;
                    Lampa.Storage.set(sourceStorageKey, sourceID); load();
                }
                else if (choice.reset) { listCache = []; jumpSeason = false; forgetChoice(); load(); }
                else if (subchoice) {
                    choice.items.forEach(function (entry) { entry.selected = entry === subchoice; });
                    choice.subtitle = subchoice.title;
                    jumpSeason = false;
                    if (choice.kind === 'voice') {
                        voices.forEach(function (voice) { voice.active = voice.url === subchoice.online_url; });
                        var selectedVoice = voices.filter(function (voice) { return voice.active; })[0];
                        if (selectedVoice) { rememberVoice(selectedVoice.name); saveChoice({voice: selectedVoice.name}); }
                        voiceRestoreAttempts = 1;
                        loadOnline(subchoice.online_url, false);
                    } else if (subchoice.online_url) {
                        selectedSeason = subchoice.season; saveChoice({season: selectedSeason});
                        voiceRestoreAttempts = 0; voices = []; loadOnline(subchoice.online_url, false);
                    } else { season = subchoice.season; saveChoice({season: season}); draw(); }
                }
            };
            if (filter.addButtonBack) filter.addButtonBack();
            return this.render();
        };
        this.start = function () {
            if (!isActive()) return;
            updateMetadata(); updateHistory();
            if (restoreFocus && items.length) {
                restoreFocus = false;
                scroll.render().find('.mycinema-row').each(function () {
                    var item = $(this).data('mycinema-item');
                    if (item === resumeRow || (!resumeRow && lastPlayed && item.episode != null &&
                        String(item.season) === String(lastPlayed.season) && String(item.episode) === String(lastPlayed.episode))) last = this;
                });
            }
            Lampa.Controller.add('content', {
                toggle: function () { Lampa.Controller.collectionSet(files.render()); Lampa.Controller.collectionFocus(last || false, files.render()); },
                up: function () { if (Navigator.canmove('up')) Navigator.move('up'); else Lampa.Controller.toggle('head'); },
                down: function () { Navigator.move('down'); },
                right: function () {
                    var toolbar = filter.render().find('.selector.focus').length;
                    if (!toolbar && filterOptions.length) openFilter();
                    else if (Navigator.canmove('right')) Navigator.move('right');
                },
                left: function () {
                    if (filter.render().find('.selector.focus').length && Navigator.canmove('left')) Navigator.move('left');
                    else filter.render().find('.filter--sort').trigger('hover:enter');
                },
                back: back
            });
            Lampa.Controller.toggle('content');
            if (!ready) { ready = true; discover(); }
        };
        this.render = function () { return files.render(); };
        this.pause = this.stop = function () {};
        this.destroy = function () { alive = false; cancelStandby(); listCache = []; generation++; playbackID = 0; playerClosed(); Lampa.PlayerPanel.listener.remove('quality', onQuality); Lampa.Player.listener.remove('close', afterClose); Lampa.Player.listener.remove('destroy', playerClosed); Lampa.Player.listener.remove('start', playerStart); Lampa.Player.listener.remove('ready', playerReady); Lampa.PlayerVideo.listener.remove('tracks', nativeAudio); Lampa.PlayerVideo.listener.remove('timeupdate', onProgress); Lampa.PlayerVideo.listener.remove('loadeddata', playerLoaded); network.clear(); playbackNetwork.clear(); metadataNetwork.clear(); filter.destroy(); scroll.destroy(); files.destroy(); };
    }

    function onFull(event) {
        if (event.type !== 'complite' || !event.data || !event.data.movie) return;
        var body = event.body || event.object.activity.render();
        var container = body.find('.buttons--container');
        if (!container.length || container.find('.view--mycinema').length) return;
        var button = $('<div class="full-start__button selector view--mycinema">' + ICON + '<span>' + NAME + '</span></div>');
        button.data('subtitle', 'Озвучки и качество');
        button.on('hover:enter', function () { open(event.data.movie); });
        container.append(button);
    }
    function init() {
        if (initialized) return;
        initialized = true;
        Lampa.Component.add(ID, Screen);
        Lampa.SettingsApi.addComponent({component: ID, name: NAME, icon: ICON});
        Lampa.SettingsApi.addParam({component: ID, param: {name: 'mycinema_recovery', type: 'select', values: {no: 'Нет', yes: 'Да'}, default: 'yes'},
            field: {name: 'Восстановление просмотра', description: 'При зависании на 20 секунд обновить ссылку и попробовать резервную, если она есть.'}});
        Lampa.SettingsApi.addParam({component: ID, param: {name: 'mycinema_alloha_recovery', type: 'select', values: {no: 'Нет', yes: 'Да'}, default: 'no'},
            field: {name: 'Alloha · переход на 1080p', description: 'При остановке видео выше 1080p на 20 секунд встроенный плеер один раз попробует 1080p. Сохранённое качество не меняется.'}});
        Lampa.Manifest.plugins = {type: 'video', name: NAME, version: '0.9.4', component: ID,
            description: 'Каталог видео, выбор озвучки и качества',
            onContextMenu: function () { return {name: NAME, title: NAME}; }, onContextLauch: open};
        Lampa.Listener.follow('full', onFull);
        $('<style>' +
            '.mycinema-screen .explorer__files{background:rgba(0,0,0,.2)}' +
            '.mycinema-screen .filter--search>div{display:none}' +
            '.mycinema-row{display:flex;align-items:center;position:relative;margin:.65em 0 1.25em;padding:.3em;border:.15em solid transparent;border-radius:.2em;min-height:7.7em}' +
            '.mycinema-row.focus{border-color:#fff;background:rgba(255,255,255,.07)}' +
            '.mycinema-thumb{position:relative;width:12em;height:7.4em;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:linear-gradient(130deg,#242733,#11131b);border-radius:.2em;overflow:hidden}' +
            '.mycinema-thumb img{position:absolute;width:100%;height:100%;object-fit:cover}.mycinema-number{z-index:1;position:relative;font-size:3em;font-weight:600;text-shadow:0 2px 6px #000}' +
            '.mycinema-thumb--loaded .mycinema-number{display:none}.mycinema-thumb--loaded.mycinema-thumb--episode .mycinema-number{display:block;position:absolute;top:.5em;left:.5em;padding:.2em .4em;border-radius:.2em;background:rgba(0,0,0,.55);font-size:1em}' +
            '.mycinema-body{flex:1;min-width:0;padding:0 1.25em}.mycinema-title{font-size:1.45em;line-height:1.25;margin-bottom:.8em;overflow-wrap:break-word}' +
            '.mycinema-info{opacity:.82;font-size:.9em;line-height:1.5}.mycinema-meta{align-self:stretch;flex-shrink:0;text-align:right;min-width:4em;max-width:8em;padding-top:.35em}' +
            '.mycinema-duration{font-size:1.05em}.mycinema-quality{opacity:.75;font-size:.9em;line-height:1.4;margin-top:1.2em;overflow-wrap:break-word}' +
            '.mycinema-message{padding:.8em .4em;line-height:1.5;opacity:.7;font-size:.9em}.mycinema-progress{position:absolute;bottom:0;left:0;height:.24em;background:#4fc3ff;width:0;z-index:2}' +
            '.mycinema-track{position:absolute;left:.5em;right:.5em;bottom:.06em;height:.23em;min-height:3px;border-radius:1em;overflow:hidden;background:rgba(255,255,255,.2);pointer-events:none}' +
            '.mycinema-track>.mycinema-progress{height:100%;min-width:3px;border-radius:inherit}' +
            '.mycinema-history{display:flex;align-items:center;gap:.8em;margin:.8em 0 1.2em;padding:.85em 1em;border:.15em solid transparent;border-radius:.25em;background:rgba(255,255,255,.07)}' +
            '.mycinema-history.focus{border-color:#fff}.mycinema-history-icon{width:1.4em;height:1.4em;flex-shrink:0}.mycinema-history-icon svg{width:100%;height:100%}' +
            '.mycinema-history-text{flex:1}.mycinema-history-time{opacity:.7}.mycinema-history--empty{opacity:.75}' +
            '@media(max-width:580px){.mycinema-thumb{width:8em;height:5em}.mycinema-number{font-size:2.2em}.mycinema-title{font-size:1.15em;margin-bottom:.4em}.mycinema-body{padding:0 .7em}.mycinema-meta{min-width:3em;max-width:5em}.mycinema-quality{margin-top:.6em}}' +
            ".mycinema-compact .mycinema-row{min-height:4.9em;margin:.35em 0 .65em;padding:.4em .5em;border-radius:.45em;background:rgba(255,255,255,.035)}" +
            ".mycinema-compact .mycinema-row.focus{background:rgba(255,255,255,.12);border-color:#fff}" +
            ".mycinema-compact .mycinema-thumb{width:7.2em;height:4.4em;border-radius:.3em}" +
            ".mycinema-compact .mycinema-number{font-size:1.8em}" +
            ".mycinema-compact .mycinema-thumb--loaded.mycinema-thumb--episode .mycinema-number{font-size:.85em}" +
            ".mycinema-compact .mycinema-body{padding:0 .9em}" +
            ".mycinema-compact .mycinema-title{font-size:1.2em;line-height:1.3;margin-bottom:.25em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
            ".mycinema-compact .mycinema-row.focus .mycinema-title{white-space:normal;overflow-wrap:break-word}" +
            ".mycinema-compact .mycinema-info{font-size:.8em;opacity:.65;line-height:1.4}" +
            ".mycinema-compact .mycinema-meta{align-self:center;min-width:4em;max-width:10em;padding:0}" +
            ".mycinema-compact .mycinema-duration{font-size:.9em;opacity:.75}" +
            ".mycinema-compact .mycinema-quality{font-size:.75em;opacity:1;margin-top:.4em;line-height:1.4;color:#c9d7eb}" +
            ".mycinema-screen .mycinema-toolbar{width:100%;min-width:0}" +
            ".mycinema-toolbar .scroll__content,.mycinema-toolbar .scroll__body{width:100%;min-width:0}" +
            ".mycinema-toolbar .scroll__body{transform:none!important}" +
            ".mycinema-screen .torrent-filter{width:100%;display:flex;flex-wrap:wrap;align-items:stretch;white-space:normal}" +
            ".mycinema-screen .torrent-filter>.simple-button{box-sizing:border-box;min-width:0;max-width:100%;height:auto;min-height:2.8em;margin:0 .4em .4em 0;padding:.4em .65em;flex-shrink:0}" +
            ".mycinema-screen .torrent-filter>.filter--sort{flex:1 1 8em;max-width:14em;min-width:6em}" +
            ".mycinema-compact .torrent-filter>.filter--sort{flex-direction:column;align-items:flex-start;justify-content:center}" +
            ".mycinema-compact .filter--sort>span{font-size:.65em;opacity:.6;margin:0}" +
            ".mycinema-compact .filter--sort>div{margin:0;padding:0;background:transparent;font-size:1em;max-width:100%}" +
            ".mycinema-screen .torrent-filter>.filter--search{flex:0 0 2.8em;justify-content:center;padding:.4em}" +
            ".mycinema-screen .torrent-filter>.filter--filter{flex:1 1 8em;cursor:pointer;pointer-events:auto}" +
            ".mycinema-screen .filter--sort.focus>div{white-space:normal;overflow-wrap:break-word}" +
            '</style>').appendTo('head');
    }
    if (window.appready) init();
    else Lampa.Listener.follow('app', function (event) { if (event.type === 'ready') init(); });
}());
