// The canvas scroll position is the camera position. Keep the navigation bar
// outside the zoomed content so its size and hit area stay constant.
export function mountSectionCanvas(canvas, world, track, scrollbar) {
    let scale = 1, camera, pan, suppressClick = false;

    function syncScrollbar() {
        scrollbar.value = String(canvas.scrollLeft);
    }
    function rememberCamera() {
        camera = { left: canvas.scrollLeft, top: canvas.scrollTop };
    }
    function layout(reset = false) {
        if (reset) {
            camera = undefined;
            scale = 1;
            world.style.zoom = scale;
        }
        if (!canvas.clientWidth || !canvas.clientHeight || !track.childElementCount) return;
        scrollbar.max = String(canvas.scrollWidth - canvas.clientWidth);
        scrollbar.style.setProperty('--visible-width', (100 * canvas.clientWidth / canvas.scrollWidth) + '%');
        // A newly attached editor can receive its preview before its stylesheet constrains the canvas.
        // Recompute the opening frame on resize, or restore the user's position after reattachment.
        if (camera) {
            canvas.scrollTo(camera);
        } else {
            const bounds = canvas.getBoundingClientRect(), row = track.getBoundingClientRect();
            canvas.scrollLeft += row.left - bounds.left - 16;
            canvas.scrollTop += row.top - bounds.top - Math.max(16, (canvas.clientHeight - row.height) / 2);
        }
        syncScrollbar();
    }
    const resize = new ResizeObserver(() => layout());
    resize.observe(canvas);
    resize.observe(world);
    canvas.addEventListener('scroll', syncScrollbar, { passive: true });
    scrollbar.addEventListener('input', () => {
        canvas.scrollLeft = scrollbar.valueAsNumber;
        rememberCamera();
    });
    canvas.addEventListener('drop', rememberCamera, { capture: true });
    canvas.addEventListener('dragend', rememberCamera);

    canvas.addEventListener('wheel', event => {
        if (!event.deltaY) return;
        event.preventDefault();
        event.stopPropagation();
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
        const factor = Math.exp(-Math.max(-240, Math.min(240, event.deltaY * unit)) / 600);
        const next = Math.max(0.45, Math.min(2.5, scale * factor));
        if (next === scale) return;
        const bounds = canvas.getBoundingClientRect();
        const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
        const left = (canvas.scrollLeft + x) * next / scale - x;
        const top = (canvas.scrollTop + y) * next / scale - y;
        world.style.zoom = scale = next;
        canvas.scrollTo(left, top);
        rememberCamera();
        layout();
    }, { passive: false });

    canvas.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick = false;
        if (event.target.closest('button:not(.section-title), [draggable=true], [popover]')) return;
        pan = { id: event.pointerId, x: event.clientX, y: event.clientY, left: canvas.scrollLeft, top: canvas.scrollTop };
        event.target.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
        if (pan?.id !== event.pointerId) return;
        const dx = event.clientX - pan.x, dy = event.clientY - pan.y;
        if (!suppressClick && Math.hypot(dx, dy) < 5) return;
        suppressClick = true;
        canvas.classList.add('is-panning');
        canvas.scrollTo(pan.left - dx, pan.top - dy);
        rememberCamera();
    });
    function endPan(event) {
        if (pan?.id !== event.pointerId) return;
        canvas.classList.remove('is-panning');
        pan = undefined;
    }
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(name, endPan);
    canvas.addEventListener('click', event => {
        if (!suppressClick || !event.detail) return;
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
    }, true);

    function reveal(card) {
        const view = canvas.getBoundingClientRect(), box = card.getBoundingClientRect();
        if (box.left < view.left) canvas.scrollLeft += box.left - view.left;
        else if (box.right > view.right) canvas.scrollLeft += Math.min(box.left - view.left, box.right - view.right);
        if (box.top < view.top) canvas.scrollTop += box.top - view.top;
        else if (box.bottom > view.bottom) canvas.scrollTop += Math.min(box.top - view.top, box.bottom - view.bottom);
        rememberCamera();
    }
    return { layout, reveal, destroy() { resize.disconnect(); } };
}
