export function createSongCatalog(outputUrl) {
    let songs = [], loaded = false;
    const byUrl = new Map();
    const urls = new WeakMap();
    const latest = new Set();
    const removed = new Set();

    function urlFor(song) {
        if (!urls.has(song)) urls.set(song, outputUrl(song.audio));
        return urls.get(song);
    }

    function index(list) {
        songs = list;
        byUrl.clear();
        for (const song of list) {
            const url = urlFor(song);
            if (!byUrl.has(url)) byUrl.set(url, song);
        }
    }

    function replace(list) {
        // An earlier scan can arrive before a new take is indexed. Once seen, it must stay in the catalog.
        const confirmed = [...latest].filter(url => byUrl.has(url));
        index(list);
        for (const url of confirmed) if (!byUrl.has(url)) latest.delete(url);
        loaded = true;
        // After a successful rescan the catalog determines which old outputs still exist.
        removed.clear();
    }

    function forget(paths) {
        for (const url of paths) {
            latest.delete(url);
            if (!loaded) removed.add(url);
        }
        index(songs.filter(song => !paths.has(urlFor(song))));
    }

    function forgetFiles(inputs, deletedOutputs) {
        const deletedAudioUrls = new Set();
        for (const [type, paths] of [['input', inputs], ['output', deletedOutputs]]) {
            for (const path of paths) {
                if (type === 'output' && !path.toLowerCase().endsWith('.wav')) continue;
                const parts = path.split('/');
                const url = outputUrl({type, filename: parts.pop(), subfolder: parts.join('/')});
                deletedAudioUrls.add(url);
            }
        }
        forget(deletedAudioUrls);
        return deletedAudioUrls;
    }

    function available(url) {
        return !removed.has(url) && (!loaded || latest.has(url) || byUrl.has(url));
    }

    function currentOutputUrl(files, project) {
        for (const file of files ?? []) {
            const url = outputUrl(file);
            if (project.humcomposer_empty_workspace &&
                !project.humcomposer_song_files?.includes([file.subfolder, file.filename].join('/'))) continue;
            if (available(url)) return url;
        }
        return '';
    }

    function generated(files) {
        latest.clear();
        for (const file of files) {
            const url = outputUrl(file);
            latest.add(url);
            removed.delete(url);
        }
    }

    return {
        replace, forget, generated, urlFor,
        get songs() { return songs; },
        get loaded() { return loaded; },
        find: url => byUrl.get(url),
        latest: song => latest.has(urlFor(song)),
        available, currentOutputUrl, forgetFiles,
    };
}

// Only the recent melodies shown on Home need audio metadata.
export function createMelodyDurations(createAudio = () => document.createElement('audio')) {
    const entries = new Map();

    function load(url) {
        if (entries.has(url)) return entries.get(url).promise;
        const audio = createAudio();
        const entry = {};
        entries.set(url, entry);
        entry.promise = new Promise(resolve => {
            function finish(seconds) {
                audio.onloadedmetadata = audio.onerror = audio.onabort = null;
                audio.removeAttribute('src');
                audio.load();
                entry.cancel = undefined;
                if (Number.isFinite(seconds)) entry.seconds = seconds;
                else entries.delete(url);
                resolve(entry.seconds);
            }
            entry.cancel = audio.onerror = audio.onabort = () => finish();
            audio.onloadedmetadata = () => finish(audio.duration);
            audio.preload = 'metadata';
            audio.src = url;
        });
        return entry.promise;
    }

    function retain(urls) {
        for (const [url, entry] of entries) {
            if (urls.includes(url)) continue;
            entry.cancel?.();
            entries.delete(url);
        }
    }

    return { load, retain, get: url => entries.get(url)?.seconds };
}
