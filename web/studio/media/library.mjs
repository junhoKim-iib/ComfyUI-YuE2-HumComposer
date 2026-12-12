import { setDisabled } from '../../i18n.mjs?v=20261211-studio';
import { formatStudioDate } from '../date.mjs';
import { nextTabIndex, showTabPanel } from '../tab_navigation.mjs';
import { projectPathTitle, indexProjectSongs } from '../projects/content.mjs';
import { setActionIcon, appendActionMenu } from '../files/menu.mjs';
import { compositionReason, displayArt } from './presentation.mjs';
import { downloadBlob } from '../files/actions.mjs';
import { createListLoader } from '../files/list_loader.mjs';
import { createMelodyDurations } from './catalog.mjs';
import { formatTime } from './player.mjs';

export function createProjectSongs(node, { api, catalog, outputUrl }) {
    let projectRecords = [], songIndex = indexProjectSongs([], []);

    function indexProjects(fileCount, entries = projectRecords) {
        projectRecords = entries;
        const props = node.properties;
        const records = projectRecords.map(record => {
            if (record.path !== props.humcomposer_project_path || !Array.isArray(props.humcomposer_song_files) ||
                (props.humcomposer_project_id && props.humcomposer_project_id !== record.id)) return record;
            return {...record, songFiles: [...new Set([...record.songFiles, ...props.humcomposer_song_files])]};
        });
        songIndex = indexProjectSongs(catalog.songs, records, records.length === fileCount);
    }

    function songCover(song) {
        if (!song) return '';
        if (song.cover) return outputUrl(song.cover);
        if (song.embeddedCover) return api.apiURL('/humcomposer/song-cover?' + new URLSearchParams({ id: song.id }));
        const props = node.properties;
        const owner = songIndex.bySong.get(song.id);
        const path = [song.audio.subfolder, song.audio.filename].join('/');
        const activeOwner = owner ? owner.path === props.humcomposer_project_path :
            song.project?.id ? song.project.id === props.humcomposer_project_id : props.humcomposer_song_files?.includes(path);
        const cover = activeOwner ? props.humcomposer_album_cover : owner?.cover;
        return typeof cover === 'string' && /^data:image\/(?:webp|png);base64,/.test(cover) ? cover : '';
    }

    return {
        indexProjects, songCover,
        get records() { return projectRecords; },
        ownerOf: song => songIndex.bySong.get(song.id),
        songsFor: id => catalog.loaded ? songIndex.byProject.get(id) || [] : null,
    };
}

export function mountMediaLibrary(shadow, node, {
    api, tr, message, catalog, playback, recovery, projectSongs, melodyUrl, hummingEntries,
    getSignal, onSongsLoaded, projectName, showPage, isLibrary, isBusy, projectActionReason, mountMelodyMenu,
    folderAction, deleteOneFile, openSongScore, openProject, transcribe,
}) {
    const { listenButton, refreshPlayer } = playback;
    const { songCover, ownerOf } = projectSongs;
    const melodyDurations = createMelodyDurations();
    let mediaTab = 'songs', mediaScope = 'all';
    const mediaTabs = [...shadow.querySelectorAll('[data-media-tab]')];
    const scopeSelect = shadow.querySelector('[data-media-scope]');

    function mediaTile(cover) {
        const tile = document.createElement('i');
        tile.className = 'media-art';
        displayArt(tile, cover);
        return tile;
    }

    const newestMelody = (a, b) => (Date.parse(b.created) || 0) - (Date.parse(a.created) || 0);

    function refreshHomeMelodies() {
        const list = shadow.querySelector('[data-home-melodies]');
        const recent = hummingEntries().reverse().sort(newestMelody).slice(0, 3);
        melodyDurations.retain(recent.map(entry => melodyUrl(entry.file, entry.digest)));
        list.replaceChildren(...recent.map(entry => renderMelodyRow(entry)));
        if (!recent.length) list.textContent = tr('아직 녹음하거나 불러온 멜로디가 없습니다.','No recorded or imported melodies yet.');
    }

    function renderMelodyRow(entry, projectLabel = '', owner) {
        const row = document.createElement('div');
        const url = melodyUrl(entry.file, entry.digest);
        const title = document.createElement('span');
        title.textContent = entry.label;
        const detail = document.createElement('small');
        const date = formatStudioDate(Date.parse(entry.created), 'short');
        const showDuration = seconds => {
            detail.textContent = [projectLabel, Number.isFinite(seconds) ? formatTime(seconds) : '', date].filter(Boolean).join(' · ');
        };
        const seconds = melodyDurations.get(url);
        showDuration(seconds);
        if (!projectLabel && seconds === undefined) {
            void melodyDurations.load(url).then(value => {
                if (row.isConnected && value !== undefined) showDuration(value);
            });
        }
        title.append(detail);
        row.append(listenButton(url, entry.label), mediaTile(), title);
        mountMelodyMenu(row, { owner })(entry);
        return row;
    }

    function renderSongRow(song, showOrigin = true) {
        const row = document.createElement('div');
        const title = document.createElement('span');
        const displayTitle = song.displayTitle || (song.title || tr('제목 없는 곡', 'Untitled song')) +
            (song.count > 1 ? ' - Take ' + song.variation : '');
        title.textContent = displayTitle;
        const created = new Date(song.created);
        if (Number.isFinite(created.getTime())) {
            const timestamp = document.createElement('time');
            timestamp.dateTime = created.toISOString();
            timestamp.textContent = formatStudioDate(created, 'short');
            title.append(timestamp);
        }
        const listen = listenButton(catalog.urlFor(song));
        const download = document.createElement('a');
        download.href = catalog.urlFor(song);
        download.download = displayTitle + '.wav';
        setActionIcon(download, 'download', tr('다운로드','Download'));
        const cover = songCover(song);
        if (cover && !song.embeddedCover) download.onclick = async event => {
            event.preventDefault();
            try {
                const response = await api.fetchApi('/humcomposer/song-download', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: song.id, cover: cover.startsWith('data:') ? cover : undefined }),
                });
                if (!response.ok) throw Error(tr('커버가 포함된 WAV를 다운로드할 수 없습니다.', 'Could not download the WAV with its cover.') + ' HTTP ' + response.status);
                downloadBlob(await response.blob(), download.download, 60000);
            } catch (error) { message(error.message, true); }
        };
        const score = document.createElement('button');
        setActionIcon(score, 'abc', tr('생성에 사용한 악보 열기','Open input score'));
        score.dataset.songScoreAction = song.hasCompositionScore ? 'composition' : 'unavailable';
        if (!song.hasCompositionScore) score.dataset.songScoreReason = compositionReason(song);
        setDisabled(score, isBusy() ? 'job' : score.dataset.songScoreReason);
        score.onclick = () => openSongScore(song).catch(error => message(error.message, true));
        const transcription = document.createElement('button');
        setActionIcon(transcription, 'wave', song.hasTranscription ? tr('채보본 열기', 'Open transcription') : tr('음원 채보하기', 'Transcribe recording'));
        transcription.dataset.songScoreAction = 'transcription';
        setDisabled(transcription, isBusy() && 'job');
        transcription.onclick = () => (song.hasTranscription ? openSongScore(song, 'transcription') : transcribe(song))
            .catch(error => message(error.message, true));
        const remove = setActionIcon(document.createElement('button'), 'trash', tr('곡 파일 삭제','Delete song file'));
        remove.dataset.songDelete = '';
        setDisabled(remove, projectActionReason('delete'));
        const path = [song.audio.subfolder, song.audio.filename].filter(Boolean).join('/');
        remove.onclick = () => deleteOneFile({kind: 'song', id: song.id, path})
            .catch(error => message(error.message, true));
        row.append(listen, mediaTile(cover), title);
        const actions = [score, transcription, download, folderAction({kind:'output', path}), remove];
        if (showOrigin) {
            const owner = ownerOf(song);
            const name = song.project?.name || projectPathTitle(owner?.path);
            const project = document.createElement('button');
            const label = tr('프로젝트 열기', 'Open project');
            setActionIcon(project, 'projects', label);
            setDisabled(project, !owner && (name ? 'projectMissing' : 'projectUnknown'));
            project.dataset.songProject = owner?.path || '';
            project.onclick = () => {
                if (owner.path === node.properties.humcomposer_project_path &&
                    (!node.properties.humcomposer_project_id || owner.id === node.properties.humcomposer_project_id)) {
                    showPage('home');
                    message(tr('현재 열려 있는 프로젝트입니다.', 'This project is already open.'));
                } else void openProject(owner.path);
            };
            if (name) {
                const origin = document.createElement('small');
                origin.className = 'song-project-name';
                origin.textContent = name;
                title.append(origin);
            }
            actions.unshift(project);
        }
        appendActionMenu(row, tr('곡 옵션','Song options') + ' · ' + displayTitle, actions);
        return row;
    }

    function select(tab, scope) {
        mediaTab = tab;
        mediaScope = scope;
    }

    function openMediaLibrary(tab, scope) {
        select(tab, scope);
        if (isLibrary()) renderMediaLibrary();
        else showPage('library');
    }

    function renderMediaLibrary(syncPlayer = true) {
        const props = node.properties;
        const projectRecords = projectSongs.records;
        const currentPath = props.humcomposer_project_path;
        const currentId = props.humcomposer_project_id || projectRecords.find(record => record.path === currentPath)?.id;
        const others = new Map();
        for (const record of projectRecords) {
            if (record.id === currentId || record.path === currentPath || record.path === recovery.path) continue;
            const previous = others.get(record.id);
            if (!previous || (previous.recovery && !record.recovery)) others.set(record.id, record);
        }
        const labelOf = record => projectPathTitle(record.path);
        scopeSelect.replaceChildren(new Option(tr('전체 프로젝트','All projects'), 'all'),
            new Option(tr('현재 프로젝트','Current project') + ' · ' + projectName(), 'current'),
            ...Array.from(others.values(), item => new Option(labelOf(item), item.path)));
        if (mediaScope !== 'current' && ![...scopeSelect.options].some(option => option.value === mediaScope)) mediaScope = 'all';
        scopeSelect.value = mediaScope;
        showTabPanel(mediaTabs, mediaTabs.find(tab => tab.dataset.mediaTab === mediaTab));
        const list = shadow.getElementById('media-panel-' + mediaTab);
        list.replaceChildren();
        if (mediaTab === 'songs') {
            const selected = [...others.values()].find(record => record.path === mediaScope);
            const songs = catalog.songs.filter(song => {
                if (mediaScope === 'all') return true;
                const id = song.project?.id || ownerOf(song)?.id;
                if (mediaScope !== 'current') return id === selected?.id;
                return id ? id === currentId : props.humcomposer_song_files?.includes([song.audio.subfolder, song.audio.filename].join('/'));
            });
            for (const song of songs) list.append(renderSongRow(song));
        } else {
            const entries = [];
            if (mediaScope === 'all' || mediaScope === 'current') {
                for (const entry of hummingEntries().reverse()) entries.push({ entry, label: projectName() });
            }
            for (const owner of others.values()) {
                if (mediaScope !== 'all' && mediaScope !== owner.path) continue;
                for (const entry of [...owner.melodies].reverse()) entries.push({ entry, label: labelOf(owner), owner });
            }
            entries.sort((a,b) => newestMelody(a.entry,b.entry));
            for (const {entry, label, owner} of entries) list.append(renderMelodyRow(entry, label, owner));
        }
        if (!list.childElementCount) list.textContent = mediaTab === 'songs'
            ? tr('저장된 곡이 없습니다.','No saved songs.') : tr('저장된 멜로디가 없습니다.','No saved melodies.');
        if (syncPlayer) refreshPlayer();
    }

    scopeSelect.onchange = () => openMediaLibrary(mediaTab, scopeSelect.value);
    for (const tab of mediaTabs) {
        tab.onclick = () => openMediaLibrary(tab.dataset.mediaTab, mediaScope);
        tab.onkeydown = event => {
            const index = nextTabIndex(event.key, mediaTabs.indexOf(tab), mediaTabs.length);
            if (index === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            openMediaLibrary(mediaTabs[index].dataset.mediaTab, mediaScope);
            mediaTabs[index].focus();
        };
    }

    async function loadSongs(signal, current) {
        const lists = shadow.querySelectorAll('[data-song-list]');
        try {
            const response = await api.fetchApi('/humcomposer/songs', { signal, cache: 'no-store' });
            if (!response.ok) throw Error(response.status === 404 ? tr('곡 보관함을 사용하려면 ComfyUI 서버를 재시작하세요.','Restart ComfyUI to enable the song library.') :
                tr('저장된 곡을 불러올 수 없습니다.','Could not load saved songs.'));
            const songs = await response.json();
            if (!current()) return;
            catalog.replace(songs);
            onSongsLoaded();
        } catch (error) {
            if (!current()) return;
            for (const list of lists) list.textContent = error.message;
            message(error.message, true);
        }
    }

    function renderRecentSongs() {
        const lists = shadow.querySelectorAll('[data-song-list]');
        for (const list of lists) {
            const latest = list.dataset.songList === 'latest';
            const songs = latest ? catalog.songs.filter(catalog.latest) : catalog.songs.slice(0, 3);
            list.replaceChildren(...songs.map(song => renderSongRow(song)));
            if (latest) list.closest('[data-latest-result]').hidden = !songs.length;
            else if (!songs.length) list.textContent = tr('아직 저장된 곡이 없습니다.','No saved songs yet.');
        }
    }

    return {
        refreshSongs: createListLoader(getSignal, loadSongs),
        select, renderRecentSongs, refreshHomeMelodies, openMediaLibrary,
        renderMediaLibrary, renderSongRow,
        get hasProjects() { return projectSongs.records.length > 0; },
        clearDurations: () => melodyDurations.retain([]),
    };
}
