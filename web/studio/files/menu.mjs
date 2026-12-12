import { setControlTitle } from '../../i18n.mjs?v=20261211-studio';
import { studioIcon } from '../icons.mjs';

export function setActionIcon(element, icon, label) {
    element.innerHTML = studioIcon(icon);
    setControlTitle(element, label);
    element.setAttribute('aria-label', label);
    return element;
}

export function appendActionMenu(row, label, actions) {
    const more = setActionIcon(document.createElement('button'), 'more', label);
    more.type = 'button';
    const menu = document.createElement('div');
    menu.className = 'projects-menu media-actions-menu';
    menu.popover = 'auto';
    more.popoverTargetElement = menu;
    for (const action of actions) action.append(action.getAttribute('aria-label'));
    menu.append(...actions);
    menu.addEventListener('click', event => {
        if (event.target.closest('button:enabled, a[href]') && menu.matches(':popover-open')) menu.hidePopover();
    });
    row.append(more, menu);
    return more;
}
