import { formatStudioDate } from '../date.mjs';
import { studioIcon } from '../icons.mjs';

export function songLabel(song, { includeTitle = true } = {}) {
    if (!song) return '';
    const date = formatStudioDate(song.created, 'medium');
    if (includeTitle && song.displayTitle) return song.displayTitle + ' · ' + date;
    return (includeTitle && song.title ? song.title + ' · ' : '') + date + (song.count > 1 ? ' · ' + song.variation + '/' + song.count : '');
}

export function compositionReason(song) {
    if (song?.hasCompositionScore) return null;
    return song && typeof song.hasCompositionScore !== 'boolean' ? 'scoreServer' : 'noComposition';
}

export function displayArt(tile, source) {
    const image = tile.querySelector('img');
    if (source) {
        if (image?.getAttribute('src') === source) return;
        const next = document.createElement('img');
        next.alt = '';
        next.src = source;
        tile.replaceChildren(next);
    } else if (!tile.querySelector('svg')) tile.innerHTML = studioIcon('wave');
}
