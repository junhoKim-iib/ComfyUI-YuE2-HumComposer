export function nextTabIndex(key, index, count) {
    if (!count) return;
    switch (key) {
        case 'ArrowRight': return (index + 1) % count;
        case 'ArrowLeft': return (index + count - 1) % count;
        case 'Home': return 0;
        case 'End': return count - 1;
    }
}

export function showTabPanel(tabs, active) {
    for (const tab of tabs) {
        const selected = tab === active;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        tab.getRootNode().getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    }
}
