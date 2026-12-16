const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {JSDOM, VirtualConsole} = require('jsdom');
const runtime = path.resolve(process.argv[2] || '../lampa-runtime');
const dom = new JSDOM('<html><head></head><body><div id="app"></div><div class="welcome"></div></body></html>', {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole()
});
const w = dom.window;
w.console = {...console, log() {}, warn() {}, error() {}};
w.scrollTo = () => {};
w.localStorage.setItem('language', 'ru');
for (const file of ['vender/jquery/jquery.js', 'vender/navigator/navigator.js', 'vender/keypad/keypad.js']) w.eval(fs.readFileSync(path.join(runtime, file), 'utf8'));
w.$.ajax = o => {setTimeout(() => o.error && o.error({status: 0}, 'abort'), 0); return {abort() {}};};
try {w.eval(fs.readFileSync(process.argv[3] || path.join(runtime, 'app.min.js'), 'utf8'));} catch (_) {}
setTimeout(async () => {
    try {
        w.appready = true;
        w.eval(fs.readFileSync(path.join(__dirname, '../plugin.js'), 'utf8'));
        const L = w.Lampa, $ = w.$;
        const pending = [], played = [], playlists = [], notices = [];
        let client = 0;
        L.Reguest = function () {
            const id = ++client;
            this.clear = () => {};
            this.timeout = () => {};
            this.native = this.silent = (url, ok, fail, post, options) => pending.push({id, url, ok, fail, options});
        };
        let content;
        const addController = L.Controller.add;
        L.Controller.add = function(name, controller) {
            if (name === 'content') content = controller;
            return addController.apply(this, arguments);
        };
        L.Controller.toggle = () => {};
        function rightFilter(view) {
            view.html.find('.mycinema-row').first().trigger('hover:focus');
            content.right();
            assert.ok(L.Select.opened());
            const text = $('.selectbox').text();
            assert.match(text,/Сезон/);
            assert.match(text,/Перевод/);
            assert.doesNotMatch(text,/Filmix|Alloha|VeoVeo|Rutube/);
        }
        L.Timeline.init(); L.Select.init();
        if (!L.Head.render()) L.Head.init();
        if (!L.Settings.render()) L.Settings.init();
        let settingsBody;
        L.Settings.listener.follow('open', event => { if (event.name === 'mycinema') settingsBody = event.body; });
        assert.doesNotThrow(() => L.Settings.create('mycinema'), 'plugin settings must open with empty input values');
        assert.equal(settingsBody.find('[data-name="mycinema_quality"]').length,0);
        assert.equal(settingsBody.find('[data-name="mycinema_mode"], [data-name="mycinema_server"]').length,0);
        console.log('PASS: slim settings');
        L.Player.play = data => played.push(data);
        L.Player.playlist = list => playlists.push(list);
        L.Noty.show = text => notices.push(text);
        L.Storage.set('mycinema_mode', 'cinema');
        L.Storage.set('mycinema_access', 'private-lampac-token');
        L.Storage.set('mycinema_direct_access', 'private-adapter-token');
        L.Storage.set('account_email', 'not-for-public-api@example.test');
        L.Storage.set('kit_aesgcmkey', 'not-for-public-api');
        L.Storage.set('player', 'inner');
        L.Storage.set('mycinema_quality', 'ask');
        const Cls = L.Component.get('mycinema');
        const movie = {id: 100088, imdb_id: 'tt3581920', kinopoisk_id: '839458', source: 'tmdb', media_type: 'tv', name: 'Одни из нас', original_name: 'The Last of Us', first_air_date: '2023-01-15', overview: 'Fixture', genres: [], production_countries: [], backdrop_path: '/card-backdrop.jpg', poster_path: '/card-poster.jpg'};
        function create(card = movie) {
            const screen = new Cls({movie: {...card}}); screen.activity = {loader() {}};
            L.Activity.active = () => ({activity: screen.activity});
            const html = screen.create(); $('body').append(html); screen.start();
            return {screen, html};
        }
        function next() {const req = pending.shift(); assert.ok(req, 'expected API request'); return req;}
        function select(label) {
            const row = $('.selectbox .selector').toArray().find(e => e.textContent.trim() === label || e.textContent.trim().startsWith(label + '\n'));
            assert.ok(row, 'missing menu item: ' + label + '\n' + $('.selectbox').text()); $(row).trigger('hover:enter');
        }
        function menu(view, name) {view.find(name).trigger('hover:enter');}
        function discover() {
            const req = next(), u = new URL(req.url);
            assert.equal(u.origin, 'http://wtch.ch'); assert.equal(u.pathname, '/lite/fxapi');
            assert.equal(u.searchParams.get('rjson'),'true');
            assert.equal(pending.length,0);
            for (const name of ['token', 'account_email', 'uid', 'nws_id']) assert.equal(u.searchParams.get(name), null);
            return req;
        }
        function seasons(req, providerName = 'fxapi') {
            req.ok({type: 'season', maxquality: '1080p', data: [1, 2].map(s => ({name: s + ' сезон', id: s, method: 'link', url: '/lite/' + providerName + '?postid=10&s=' + s}))});
            return next();
        }
        function voices(s, active = 'A') {return ['A', 'B'].map(t => ({name: 'Студия ' + t, active: t === active, url: '/lite/fxapi?postid=10&s=' + s + '&t=' + t}));}
        function episodes(s = 1, version = 'old') {return [3, 1, 2].map(e => ({name: e + ' серия', method: 'play', s, e,
            url: 'https://cdn.example/' + version + '/' + s + '-' + e + '-480.mp4',
            quality: {'480p': 'https://cdn.example/' + version + '/' + s + '-' + e + '-480.mp4', '720p': 'https://cdn.example/' + version + '/' + s + '-' + e + '-720.mp4 or https://backup.example/' + version + '/' + s + '-' + e + '-720.mp4'},
            hls_manifest_timeout: 30000}));}
        function episodeResponse(req, s = 1, active = 'A', data = episodes(s)) {req.ok({type: 'episode', voice: voices(s, active), data});}
        function metadata() {
            if (pending[0] && pending[0].url.includes('/tv/100088/season/')) next().ok({episodes: [1, 2, 3].map(e => ({episode_number: e, name: 'Название серии ' + e, runtime: 52, air_date: '2023-01-15', vote_average: 8.2, still_path: e === 1 ? '/episode-1.jpg' : null}))});
        }
        const flush = ms => new Promise(resolve=>setTimeout(resolve,ms));
        L.Controller.observe();
        const tv = create();
        await flush(0);
        let req = seasons(discover()); assert.equal(new URL(req.url).searchParams.get('s'), '1');
        episodeResponse(req);
        assert.match(tv.html.find('.mycinema-row img').eq(1).attr('src'), /\/card-backdrop\.jpg$/, 'card artwork is available before optional metadata');
        metadata();
        assert.equal(tv.html.find('.mycinema-row').length, 3);
        assert.equal(tv.html.find('.mycinema-title').eq(1).text(), 'Название серии 1', 'real Lampac name format receives TMDB episode title');
        const episodeThumb = tv.html.find('.mycinema-thumb').eq(1);
        assert.match(episodeThumb.find('img').attr('src'), /\/episode-1\.jpg$/, 'episode still replaces card artwork');
        episodeThumb.find('img').trigger('error'); assert.match(episodeThumb.find('img').attr('src'), /\/card-backdrop\.jpg$/);
        episodeThumb.find('img').trigger('load'); assert.ok(episodeThumb.hasClass('mycinema-thumb--loaded'));
        menu(tv.html, '.filter--sort'); assert.doesNotMatch($('.selectbox').text(), /Hidden|• Cinema/); L.Select.close();
        assert.doesNotMatch(tv.html.find('.filter--sort').text(), /Cinema/);
        const playsBefore = played.length;
        tv.html.find('.mycinema-row').eq(1).trigger('hover:enter');
        assert.equal(played.length, playsBefore + 1, 'a row starts playback immediately without a quality dialog');
        assert.doesNotMatch($('.selectbox').text(), /Качество/);
        let data = played.at(-1), list = playlists.at(-1);
        assert.equal(data.url, 'https://cdn.example/old/1-1-720.mp4');
        assert.equal(data.url_reserve, 'https://backup.example/old/1-1-720.mp4');
        assert.equal(data.card.id, movie.id); assert.equal(data.episode, 1); assert.equal(data.hls_manifest_timeout, 30000);
        assert.equal(list.length, 3); assert.deepEqual(Array.from(list, x => x.episode), [1, 2, 3]);
        assert.equal(typeof list[1].url, 'function'); assert.notEqual(list[0], data);
        assert.doesNotThrow(() => JSON.stringify(data), 'native Player receives a non-circular playlist');
        assert.equal(pending.length, 0, 'no eager requests for the remaining episodes');
        let ready = 0;
        list[1].url(() => ready++); req = next();
        assert.equal(new URL(req.url).searchParams.get('s'), '1'); assert.equal(new URL(req.url).searchParams.get('rjson'), 'true');
        const callRows = episodes(1, 'refreshed'); callRows[2] = {name: '2 серия', s: 1, e: 2, method: 'call', url: '/lite/fxapi/video?s=1&e=2'};
        episodeResponse(req, 1, 'A', callRows); req = next(); assert.match(req.url, /\/video\?/);
        req.ok({url: 'https://cdn.example/fresh-2.mp4', quality: {'720p': 'https://cdn.example/fresh-2.mp4 or https://backup.example/fresh-2.mp4'}, headers: {Referer: 'https://provider.example'}, subtitles: [{label: 'RU', url: 'https://cdn.example/ru.vtt'}], segments: [{start: 0, end: 10}], hls_manifest_timeout: 15000});
        assert.equal(ready, 1); assert.equal(list[1].url, 'https://cdn.example/fresh-2.mp4');
        assert.equal(list[1].url_reserve, 'https://backup.example/fresh-2.mp4');
        assert.equal(list[1].headers.Referer, 'https://provider.example'); assert.equal(list[1].subtitles.length, 1);
        assert.equal(list[1].segments, undefined); assert.equal(list[1].hls_manifest_timeout, 15000); assert.equal(list[1].episode, 2);
        assert.notEqual(list[1].timeline.hash, data.timeline.hash);
        list[2].url(() => ready++); req = next(); req.ok({rch: true, script: 'window.untrustedExecuted = true'});
        assert.equal(ready, 2); assert.equal(list[2].url, ''); assert.match(notices.at(-1), /Remote Control Hub/); assert.equal(w.untrustedExecuted, undefined);
        console.log('PASS: Direct WTCH lookup, credential isolation, hidden sources, actual episode titles, sorted lazy playlist, fresh list/call resolution, reserves, metadata payload and RCH rejection');
        {
            assert.notEqual(tv.html.find('.filter--filter').css('display'),'none');
            assert.equal(tv.html.find('.mycinema-inline').length,0);
            assert.ok(tv.html.find('.filter--filter.selector:not(.hide)').length);
            rightFilter(tv); L.Select.close();
            assert.equal(tv.html.find('.mycinema-view-toggle').length,0);
            assert.equal(tv.html.find('.mycinema-history').css('display'),'none');
            assert.doesNotMatch(tv.html.text(),/Назад к выбору|Нет истории просмотра/);
            assert.doesNotMatch(tv.html.find('.mycinema-info').text(),/Студия/);
            content.left(); assert.match($('.selectbox').text(),/Filmix Rezka/); L.Select.close();
        }
        const button = tv.html.find('.filter--filter')[0];
        const click = node => node.dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true,button:0}));
        await flush(0);
        function clickOption(title) {
            const row = $('.selectbox .selector').toArray().find(el => el.textContent.trim().split('\n')[0] === title);
            assert.ok(row, 'missing filter item ' + title);
            click(row.querySelector('.selectbox-item__title') || row);
        }
        click(button.querySelector('span'));
        await flush(60);
        assert.ok(L.Select.opened(), 'clicking the filter label must open the menu');
        clickOption('Перевод'); clickOption('Студия B'); req = next(); assert.equal(new URL(req.url).searchParams.get('t'), 'B'); episodeResponse(req, 1, 'B');
        click(button.querySelector('div')); await flush(60);
        assert.ok(L.Select.opened(), 'clicking the current season must open the menu');
        clickOption('Сезон'); clickOption('2 сезон'); req = next(); assert.equal(new URL(req.url).searchParams.get('s'), '2');
        episodeResponse(req, 2, 'A'); req = next(); assert.equal(new URL(req.url).searchParams.get('t'), 'B', 'voice preference restores after changing seasons');
        episodeResponse(req, 2, 'B'); metadata();
        await flush(60);
        assert.equal(L.Select.opened(),false,'click must not reopen filter');
        click(button); await flush(60);
        assert.ok(L.Select.opened());L.Select.close();
        assert.equal(L.Select.opened(),false,'single click opens only one dialog');
        console.log('PASS: native clicks on filter, label, badge, season and translation');
        tv.screen.destroy();
        const restored = create(); req = seasons(discover()); assert.equal(new URL(req.url).searchParams.get('s'), '2');
        episodeResponse(req, 2, 'A'); req = next(); assert.equal(new URL(req.url).searchParams.get('t'), 'B'); episodeResponse(req, 2, 'B'); metadata();
        menu(restored.html, '.filter--filter'); select('Сбросить фильтр'); req = seasons(next()); assert.equal(new URL(req.url).searchParams.get('s'), '1'); episodeResponse(req); metadata();
        assert.equal(pending.length, 0, 'reset clears the voice preference');
        restored.html.find('.mycinema-row').eq(1).trigger('hover:enter'); list = playlists.at(-1);
        list[1].url(() => ready++); const stale = next(); restored.screen.destroy(); stale.ok({type: 'episode', data: episodes()}); assert.equal(ready, 2, 'destroyed screen cannot restart the Player');
        const other = create({...movie, id:309, source: 'other'}); req = seasons(discover()); assert.equal(new URL(req.url).searchParams.get('s'), '1'); episodeResponse(req);req=next();
        assert.equal(new URL(req.url).searchParams.get('t'),'B','preferred voice follows to another show');
        episodeResponse(req,1,'B'); L.Storage.set('mycinema_favorite_voice','');
        assert.equal(pending.length, 0, 'other namespaces do not request wrong TMDB metadata'); other.screen.destroy();
        console.log('PASS: saved season/voice, reopen restoration, explicit reset, namespace isolation and stale playback callback cleanup');
        L.Storage.set('player', 'android'); const external = create(); req = seasons(discover());
        const externalSeason = Number(new URL(req.url).searchParams.get('s'));
        episodeResponse(req, externalSeason, 'A', [1, 2].map(e => ({name: e + ' серия', s: externalSeason, e, method: 'call', url: '/lite/fxapi/video?s=' + externalSeason + '&e=' + e})));
        metadata(); external.html.find('.mycinema-row').first().trigger('hover:enter'); req = next(); req.ok({url: 'https://cdn.example/external.mp4'});
        assert.equal(playlists.at(-1).length, 1, 'no JavaScript resolver functions sent to external players'); external.screen.destroy();
        L.Storage.set('player', 'inner');
        const film = {...movie, id: 500, name: undefined, first_air_date: undefined, media_type: 'movie', title: 'Фильм', release_date: '2020-01-01'};
        const wtch = create(); req = discover();
        req.ok({type: 'season', data: [{method: 'link', id: 1, name: '1 сезон', url: 'http://wtch.ch/lite/fxapi?postid=163529&s=1'}]}); req = next();
        const wtchRows = version => [1, 2].map(e => ({name: e + ' серия', s: 1, e, method: 'play', url: 'https://cdn.example/' + version + '-' + e + '-720.mp4', quality: {'480p': 'https://cdn.example/' + version + '-' + e + '-480.mp4', '720p': 'https://cdn.example/' + version + '-' + e + '-720.mp4'}}));
        req.ok({type: 'episode', data: wtchRows('wtch')}); metadata(); wtch.html.find('.mycinema-row').first().trigger('hover:enter');
        assert.equal(played.at(-1).url, 'https://cdn.example/wtch-1-720.mp4'); list = playlists.at(-1); let wtchReady = 0;
        list[1].url(() => wtchReady++); req = next(); const upgraded = wtchRows('wtch-fresh');
        upgraded[1].quality['1080p'] = 'https://cdn.example/wtch-fresh-2-1080.mp4'; req.ok({type: 'episode', data: upgraded});
        assert.equal(wtchReady, 1); assert.equal(list[1].url, 'https://cdn.example/wtch-fresh-2-720.mp4'); wtch.screen.destroy(); assert.equal(pending.length, 0);
        console.log('PASS: Direct WTCH lookup, anonymous fxapi contract, automatic 720p including fresh next-episode links');
        function enterFilm(view) {view.html.find('.mycinema-row').first().trigger('hover:enter');}
        const card = {...film,title:'Клэйфейс',release_date:'2026-01-01'};
        const fx = create(card);
        discover().ok({type:'movie', data:[{method:'play',translate:'Дубляж [8K, Rus]',segments:{skip:[{start:0,end:90}],ad:[{start:90,end:120}]},maxquality:'8K',quality:{'480p':'https://cdn.example/low','4K':'https://cdn.example/4k?sign=123','1080p':'https://cdn.example/high','8K':'javascript:invalid'}}]});
        assert.doesNotMatch(fx.html.find('.mycinema-row').text(), /8K/);
        assert.match(fx.html.find('.mycinema-row').text(), /Дубляж \[Rus\]/);
        enterFilm(fx); assert.equal(played.at(-1).segments,undefined); assert.equal(played.at(-1).url,'https://cdn.example/high');
        menu(fx.html,'.filter--sort');
        const labels = $('.selectbox').text();
        for (const name of ['Filmix','Alloha','Rutube','VeoVeo','Filmix Rezka']) assert.ok(labels.includes(name));
        assert.doesNotMatch(labels,/WTCH|[0-9]{3,4}p|4K|напрямую|Cinema|HDVB|Vibix|Lampac/);
        select('Rutube'); req=next(); assert.equal(new URL(req.url).hostname,'rutube.ru');
        req.ok({results:[]}); assert.equal(pending.length,0);fx.screen.destroy();
        console.log('PASS: nearest HD Filmix stream, five providers, manual pin');
        L.Storage.set('mycinema_quality','best');
        const ru = create(card);
        next().ok({results:[{id:'a'.repeat(32),title:'Клэйфейс (2026)',duration:6535,category:{id:4}}]});
        const master = 'https://cdn.example/path/master.m3u8?sig=a';
        function ruStream() {
            enterFilm(ru); next().ok({video_balancer:{m3u8:master}});
            const m=next(); assert.equal(m.url,master); return m;
        }
        const variants = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=1280x720\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x800\nhigh.m3u8?sig=b';
        ruStream().ok(variants); assert.equal(played.at(-1).url,'https://cdn.example/path/low.m3u8');
        ruStream().fail(); assert.equal(played.at(-1).url,master);
        ruStream().ok(variants+'\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio"'); assert.equal(played.at(-1).url,master);
        ru.screen.destroy(); assert.equal(pending.length,0);
        console.log('PASS: Rutube HLS resolution, relative URIs, signed query, master fallback for CORS and separate audio');
        L.Storage.set('mycinema_source_simple','');
        const empty = create(card);
        discover().ok({type:'movie',data:[]});
        req=next();assert.equal(new URL(req.url).pathname,'/lite/alloha'); req.fail({status:502});
        req=next();assert.equal(new URL(req.url).hostname,'rutube.ru'); req.fail({status:502});
        req=next();assert.equal(new URL(req.url).hostname,'sargeryz.github.io'); req.fail({status:502});
        assert.equal(pending.length,0); empty.screen.destroy();
        const tvFallback=create();discover().fail({status:0});
        req=next();assert.equal(new URL(req.url).pathname,'/lite/alloha'); req.fail({status:502});
        assert.equal(new URL(next().url).hostname,'sargeryz.github.io');
        menu(tvFallback.html,'.filter--sort');assert.doesNotMatch($('.selectbox').text(),/Rutube/); L.Select.close();
        tvFallback.screen.destroy();
        console.log('PASS: automatic fallback, TV skips Rutube');
        const alt = create({...movie,id:201,source:'test'});
        discover().fail({status:502});
        req=seasons(next(),'alloha');
        function altResponse(req,s,v) {
            req.ok({type:'episode',voice:voices(s,v).map(x=>({...x,url:x.url.replace('fxapi','alloha')})),
                data:[{s,e:1,method:'call',name:'1 серия',url:'/lite/alloha/video?id=1'}]});
        }
        altResponse(req,1,'A');
        rightFilter(alt);select('Сезон');select('2 сезон');req=next();
        assert.equal(new URL(req.url).searchParams.get('s'),'2');altResponse(req,2,'A');
        assert.equal(L.Select.opened(),false);
        menu(alt.html,'.filter--filter');select('Перевод');select('Студия B');req=next();
        assert.equal(new URL(req.url).searchParams.get('t'),'B');altResponse(req,2,'B');
        assert.equal(L.Select.opened(),false);
        enterFilm(alt);req=next();assert.equal(new URL(req.url).pathname,'/lite/alloha/video');
        req.ok({method:'play',quality:{'480p':'https://cdn.example/low','720p':'https://cdn.example/start','2160p':'https://cdn.example/uhd','1080p':'https://cdn.example/hd'}});
        const active=played.at(-1);
        assert.equal(active.url,'https://cdn.example/start');
        assert.equal(active.mycinema_levels.urls['1080p'],'https://cdn.example/hd');
        assert.equal(active.mycinema_levels.urls['2160p'],'https://cdn.example/uhd');
        assert.equal(active.mycinema_levels.urls['480p'],undefined);
        assert.equal(alt.html.find('.mycinema-quality').length,0);
        L.PlayerPanel.init();
        L.Player.listener.send('ready',active);
        const qualityButton = L.PlayerPanel.render().find('.player-panel__quality');
        assert.equal(qualityButton.text(),'HD');
        let switched;
        L.PlayerPanel.listener.follow('quality', event => {switched=event;});
        qualityButton.trigger('hover:enter');
        assert.doesNotMatch($('.selectbox').text(),/480p/);
        select('1080p');
        assert.equal(switched.url,'https://cdn.example/hd');
        assert.equal(qualityButton.text(),'FHD');
        L.Select.close();
        alt.screen.destroy();
        console.log('PASS: Alloha episode, right arrow and filter button, 720p start and 1080p/2160p panel');
        const low=create(card);
        discover().ok({type:'movie',data:[{method:'play',url:'https://cdn.example/movie.mp4',quality:{'480p':'https://cdn.example/movie.mp4'}}]});
        assert.equal(new URL(next().url).pathname,'/lite/alloha');low.screen.destroy();
        console.log('PASS: 480-only provider skipped');
        L.Storage.set('mycinema_favorite_voice','');
        const trial = create({...movie,id:770,source:'stress'});
        const originalLookup=discover();
        let prime=seasons(originalLookup);episodeResponse(prime);
        const first=trial.html.find('.mycinema-row').eq(1);
        const track=first.children('.mycinema-track');
        assert.equal(track.length,1);
        assert.equal(track.css('display'),'none');
        assert.equal(first.find('.mycinema-thumb .mycinema-progress').length,0);
        first.trigger('hover:enter');
        const firstWork=played.at(-1);
        firstWork.timeline.handler(42,420,1000);
        let focus;
        const oldFocus=L.Controller.collectionFocus,oldSet=L.Controller.collectionSet;
        L.Controller.collectionFocus=(el)=>{focus=el;};L.Controller.collectionSet=()=>{};
        L.Player.listener.send('close',{data:firstWork});content.toggle();
        assert.equal(focus,first[0]);
        assert.notEqual(track.css('display'),'none');
        assert.equal(track.children('.mycinema-progress')[0].style.width,'42%');
        assert.equal(trial.html.find('.mycinema-row').eq(2).children('.mycinema-track').css('display'),'none');
        firstWork.timeline.handler(0,3,1000);
        L.Player.listener.send('close',{data:firstWork});
        assert.equal(track.children('.mycinema-progress')[0].style.width,'0.3%');
        for (const [percent,time] of [[90,900],[94,940],[99,990],[100,999.7]]) {
            firstWork.timeline.handler(percent,time,1000);
            L.Player.listener.send('close',{data:firstWork});content.toggle();
            assert.equal(focus,first[0]);
            assert.match(trial.html.find('.mycinema-history').text(),/Продолжить/);
        }
        first.trigger('hover:enter');
        const credits=played.at(-1),oldData=L.Player.playdata,oldSeek=L.PlayerVideo.to,oldMedia=L.PlayerVideo.video;
        const media=new w.EventTarget();
        Object.assign(media,{duration:1000,ended:false});
        let position;
        L.Player.playdata=()=>credits;L.PlayerVideo.to=t=>position=t;L.PlayerVideo.video=()=>media;
        L.Storage.set('player_timecode','continue');
        L.Player.listener.send('start',credits);
        L.PlayerVideo.listener.send('loadeddata',{});
        L.PlayerVideo.listener.send('timeupdate',{duration:1000,current:0});
        assert.equal(position,999);
        media.ended=true;media.dispatchEvent(new w.Event('ended'));
        assert.equal(credits.timeline.time,1000);
        L.Player.listener.send('destroy',{});
        L.Player.playdata=oldData;L.PlayerVideo.to=oldSeek;L.PlayerVideo.video=oldMedia;
        L.Player.listener.send('close',{data:credits});content.toggle();
        assert.equal(focus,trial.html.find('.mycinema-row')[2]);
        assert.match(trial.html.find('.mycinema-history').text(),/Следующая серия/);
        assert.equal(track.children('.mycinema-progress')[0].style.width,'100%');
        console.log('PASS: full-row episode progress hidden, partial, completed and other episodes unchanged');
        rightFilter(trial);select('Сезон');select('2 сезон');episodeResponse(next(),2);
        rightFilter(trial);select('Сезон');select('1 сезон');assert.equal(pending.length,0);
        L.Controller.collectionFocus=oldFocus;L.Controller.collectionSet=oldSet;
        trial.html.find('.mycinema-row').eq(2).trigger('hover:enter');
        played.at(-1).timeline.handler(38,380,1000);
        content.left();select('Alloha');
        req=seasons(next(),'alloha');altResponse(req,1,'A');
        // Replace the single-episode fixture with the matching episode in Filmix Rezka.
        content.left();select('Filmix Rezka');
        req=seasons(next(),'filmixrezka');
        req.ok({type:'episode',data:[{method:'play',s:1,e:2,url:'https://cdn.example/alternate.mp4'}]});
        enterFilm(trial);
        assert.equal(played.at(-1).timeline.time,380);
        trial.screen.destroy();
        L.Storage.set('mycinema_source_simple','');
        const endCard={...movie,id:771,source:'stress'};
        const beforeEnd=create(endCard);episodeResponse(seasons(discover()));
        enterFilm(beforeEnd);played.at(-1).timeline.handler(98,980,1000);beforeEnd.screen.destroy();
        const stillWatching=create(endCard);episodeResponse(seasons(discover()));
        assert.equal(pending.length,0,'98% must not advance season');
        enterFilm(stillWatching);played.at(-1).timeline.handler(100,1000,1000);stillWatching.screen.destroy();
        const afterEnd=create(endCard);episodeResponse(seasons(discover()));
        req=next();assert.equal(new URL(req.url).searchParams.get('s'),'2');
        episodeResponse(req,2);afterEnd.screen.destroy();
        console.log('PASS: shared playback time after source change and next season');
        console.log('PASS: credits resume, rounded 100%, ended, progress and cache');
        const timers={},origTimer=w.setTimeout;
        w.setTimeout=(fn,ms,...a)=>{if(ms===1200||ms===6000){timers[ms]=fn;return -ms;}return origTimer(fn,ms,...a);};
        const dual=create({...card,id:750});const slow=discover();
        timers[1200]();req=next();assert.equal(new URL(req.url).pathname,'/lite/alloha');
        req.ok({type:'movie',data:[{method:'play',translate:'Резерв',url:'https://cdn.example/backup.mp4'}]});
        assert.equal(dual.html.find('.mycinema-row').length,0);timers[6000]();
        slow.ok({type:'movie',data:[]});
        assert.match(dual.html.find('.mycinema-title').text(),/Резерв/);
        assert.equal(pending.length,0);dual.screen.destroy();w.setTimeout=origTimer;
        console.log('PASS: delayed parallel lookup and late response rejection');
        L.Storage.set('mycinema_source_simple','public-rezka');
        const spare=create({...card,id:760});req=next();
        assert.equal(new URL(req.url).pathname,'/lite/filmixrezka');
        req.ok({type:'movie',data:[{method:'play',translate:'Studio',quality:{'720p':'https://cdn.example/main.mp4 or https://cdn.example/backup.mp4'}}]});
        enterFilm(spare);const stalledWork=played.at(-1);
        const oldNow=w.Date.now,oldInterval=w.setInterval;
        const oldVideo=L.PlayerVideo.video,oldPlaydata=L.Player.playdata,oldTo=L.PlayerVideo.to;
        let now=10000,tick,seekTo,flows=[];
        const video={currentTime:125,paused:true,readyState:2};
        L.PlayerVideo.video=()=>video;L.Player.playdata=()=>stalledWork;L.PlayerVideo.to=t=>{seekTo=t;};
        w.Date.now=()=>now;w.setInterval=fn=>{tick=fn;return -1;};
        L.PlayerPanel.listener.follow('flow',e=>{flows.push(e.url);stalledWork.url=e.url;});
        L.Player.listener.send('ready',stalledWork);
        function advance(n){for(let i=0;i<n;i++){now+=1000;tick();}}
        advance(25);assert.equal(pending.length,0);video.paused=false;advance(22);
        req=next();assert.equal(new URL(req.url).pathname,'/lite/filmixrezka');
        req.ok({type:'movie',data:[{method:'play',translate:'Studio',quality:{'720p':'https://cdn.example/renew.mp4 or https://cdn.example/backup.mp4'}}]});
        assert.equal(flows[0],'https://cdn.example/renew.mp4');
        L.PlayerVideo.listener.send('loadeddata',{});assert.equal(seekTo,125);
        advance(22);assert.equal(flows[1],'https://cdn.example/backup.mp4');
        L.PlayerVideo.listener.send('loadeddata',{});advance(22);
        assert.match($('.selectbox').text(),/Выбрать другой источник/);
        spare.screen.destroy();L.Select.close();L.Storage.set('mycinema_source_simple','');
        w.Date.now=oldNow;w.setInterval=oldInterval;L.PlayerVideo.video=oldVideo;L.Player.playdata=oldPlaydata;L.PlayerVideo.to=oldTo;
        console.log('PASS: paused playback, stall, refresh, position, reserve and source prompt');
        // Drive the player events without calling timeline.handler to seed the saved point.
        let currentWork, element, seeks=[];
        L.Player.playdata=()=>currentWork; L.PlayerVideo.video=()=>element;
        L.PlayerVideo.to=t=>{seeks.push(t);};
        function openMedia(tv, id, alternative=false) {
            L.Storage.set('mycinema_source_simple',alternative?'cinema-alloha':'public-fxapi');
            const view=create({...(tv?movie:card),source:'playback',id});
            if(tv) {
                const r=seasons(next(),alternative?'alloha':'fxapi');
                r.ok({type:'episode',data:[{method:'play',name:'1 серия',s:1,e:1,url:'https://test.example/ep.mp4'}]});
            } else next().ok({type:'movie',data:[{method:'play',translate:'Кино',url:'https://test.example/movie.mp4'}]});
            enterFilm(view);
            currentWork=played.at(-1);
            element=new w.EventTarget();
            Object.assign(element,{duration:3600,currentTime:0,paused:false,seeking:false});
            L.Player.listener.send('start',currentWork);
            L.PlayerVideo.listener.send('loadeddata',{});
            return view;
        }
        function frame(time) {
            element.currentTime=time;
            L.PlayerVideo.listener.send('timeupdate',{duration:3600,current:time});
        }
        function leave(view) {
            const closing=currentWork;
            currentWork=null;
            L.Player.listener.send('destroy',{});
            L.Player.listener.send('close',{data:closing});
            view.screen.destroy();
        }
        for(const [tv,id,offset] of [[false,601,832],[true,602,7],[true,603,1975]]) {
            seeks=[];
            const opening=openMedia(tv,id);
            frame(0);frame(offset-1);
            const realNow=w.Date.now;
            w.Date.now=()=>realNow()+16000;
            frame(offset);
            w.Date.now=realNow;
            assert.equal(L.Timeline.view(currentWork.timeline.hash).time,offset,'periodic checkpoint');
            frame(offset+1);
            if(tv) element.dispatchEvent(new w.Event('pause'));
            assert.deepEqual(seeks,[]);
            leave(opening);
            const again=openMedia(tv,id,tv);
            assert.equal(currentWork.timeline.time,offset+1);
            currentWork.timeline.time=0;
            frame(0);
            assert.deepEqual(seeks,[offset+1]);
            frame(offset+1);frame(offset+6);
            frame(23);
            assert.deepEqual(seeks,[offset+1],'manual rewind is respected');
            leave(again);
            const third=openMedia(tv,id);
            assert.equal(currentWork.timeline.time,23);
            currentWork.timeline.waiting_for_user=true;frame(0);
            assert.deepEqual(seeks,[offset+1]);
            currentWork.timeline.waiting_for_user=false;
            currentWork.timeline.continued_bloc=true;frame(0);frame(3);
            assert.deepEqual(seeks,[offset+1],'explicit restart');
            leave(third);
        }
        L.PlayerVideo.video=oldVideo;L.Player.playdata=oldPlaydata;L.PlayerVideo.to=oldTo;
        L.Storage.set('mycinema_source_simple','');
        console.log('PASS: save on pause and exit, seek after reopen for movies, episodes, source switch, rewind and explicit restart');
        if (process.env.FILMIX_FIXTURE) {
            const [m,t,e] = JSON.parse(fs.readFileSync(process.env.FILMIX_FIXTURE));
            function expected(row) {
                const key = Object.keys(row.quality).filter(q=>parseInt(q,10)>=720).sort((a,b) => parseInt(a,10)-parseInt(b,10))[0];
                return row.quality[key].split(' or ')[0];
            }
            const live = create(card);discover().ok(m);enterFilm(live);
            assert.ok(played.at(-1).url===expected(m.data[0]));live.screen.destroy();
            const show=create({...movie,id:100088,source:'live'});discover().ok(t);next().ok(e);metadata();enterFilm(show);
            assert.ok(played.at(-1).url===expected(e.data[0]));
            assert.equal(show.html.find('.mycinema-quality').length,0);
            rightFilter(show);select('Перевод');select('Ultradox');
            assert.equal(new URL(next().url).searchParams.get('t'),new URL(e.voice.find(v=>v.name==='Ultradox').url).searchParams.get('t'));
            menu(show.html,'.filter--filter');select('Сезон');select('2 сезон');
            assert.equal(new URL(next().url).searchParams.get('s'),'2');
            show.screen.destroy();
            console.log('PASS: WTCH live fixture, movie and S01E01 CDN URLs');
        }
        console.log('Native Lampa:', L.Manifest.app_version);
    } catch (error) {console.error(error.stack); process.exitCode = 1;} finally {dom.window.close();}
}, 200);
