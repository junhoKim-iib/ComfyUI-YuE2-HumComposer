import { currentStudioNode } from './workflow/graph.mjs';
import { requestStudioFonts } from './host.mjs';

const workPages = ['text', 'hum', 'abc', 'generate'];

export function createStudioSession(host) {
    const { shadow, dialog, tr, deleteMelodyDialog } = host;
    const workspace = shadow.querySelector('.workspace');
    const interruptDialog = shadow.querySelector('.interrupt-task-dialog');
    const pages = [...shadow.querySelectorAll('[data-page]')];
    const navigation = [...shadow.querySelectorAll('[data-nav]')];
    let unmountHumming;
    let lifecycle, pageId;
    let lastWorkPage = '';
    const getSignal = () => lifecycle?.signal;
    const isOpen = () => dialog.open;
    const isScorePage = () => pageId === 'abc';

    function bind({
        app, node, graph, settings, expandedEditor, score, humming, melodies, media, projects, allowLeaving, updates,
    }) {
        const { playback, catalog, mediaLibrary, refreshVisibleMelodies, outputs } = media;
        const { projectSave, projectBrowser } = projects;

        function unmountPage() {
            if (isScorePage()) score.leave();
            unmountHumming?.();
            unmountHumming = undefined;
        }

        async function showPage(id, focus = true) {
            if (id === pageId) return true;
            if (!pages.some(page => page.id === id)) return false;
            if (pageId === 'hum' && humming.activeTask() &&
                !await allowLeaving(tr('화면 이동', 'Switch page'), false)) return false;
            expandedEditor.close();
            shadow.querySelector('[popover]:popover-open')?.hidePopover();
            unmountPage();
            pageId = id;
            if (workPages.includes(id)) lastWorkPage = id;
            refreshVisibleMelodies();
            for (const page of pages) page.hidden = page.id !== id;
            for (const item of navigation) {
                if (item.dataset.route === id) item.setAttribute('aria-current', 'page');
                else item.removeAttribute('aria-current');
            }
            host.resultOptions.open = false;
            const selected = id === 'abc' && score.enter();
            if (id === 'hum') unmountHumming = humming.mount();
            updates.inputs({ library: !selected });
            projects.refreshProjectControls();
            outputs();
            if (['home','generate','projects','library'].includes(id) || (id === 'abc' && !catalog.loaded)) {
                void mediaLibrary.refreshSongs({ reuse: true });
            }
            if (['home','projects','library'].includes(id) || (id === 'generate' && !mediaLibrary.hasProjects)) void projectBrowser.refreshProjects({ reuse: true });
            if (id === 'settings') { void settings.refreshDevices(); void settings.readFolders(); }
            workspace.scrollTop = 0;
            if (focus) shadow.getElementById(id).querySelector('h1').focus({ preventScroll: true });
            return true;
        }

        function continueProject() {
            if (lastWorkPage) return showPage(lastWorkPage);
            if (score.hasFinalScore()) return showPage('abc');
            return showPage(melodies.entries().length ? 'hum' : 'text');
        }

        function suspend() {
            if (!lifecycle) return;
            projects.stop(Boolean(pageId));
            if (interruptDialog.open) interruptDialog.close('stay');
            if (deleteMelodyDialog.open) deleteMelodyDialog.close('cancel');
            score.closeDialogs();
            expandedEditor.close();
            lifecycle?.abort();
            lifecycle = undefined;
            unmountPage();
            score.dispose();
            pageId = undefined;
            mediaLibrary.clearDurations();
            playback.reset();
            host.remove();
        }

        async function open(initialPage, fromSavedFile = false, melodyToOpen) {
            if (projects.retired || lifecycle || !app.isGraphReady) return;
            graph.refresh();
            if (graph.targetNode('studio') !== node) return;
            lifecycle = new AbortController();
            const { signal } = lifecycle;
            if (fromSavedFile !== true) {
                try {
                    const missing = await projects.isMissing(signal);
                    if (signal.aborted) return;
                    if (currentStudioNode(app.rootGraph) !== node) { suspend(); return; }
                    if (missing) {
                        await projects.openEmptyWorkspace('home');
                        if (lifecycle?.signal === signal) suspend();
                        return;
                    }
                } catch (error) {
                    if (!signal.aborted) {
                        suspend();
                        window.alert(tr('저장 프로젝트를 확인할 수 없습니다. 다시 열어 주세요.', 'Could not check the saved project. Please reopen Studio.') + ' ' + error.message);
                    }
                    return;
                }
            }
            const styled = await host.attach(signal);
            if (signal.aborted) return;
            if (!styled) {
                suspend();
                window.alert(tr('스튜디오 디자인을 불러오지 못했습니다. 다시 열어 주세요.','Studio styles could not load. Please try opening Studio again.'));
                return;
            }
            if (!app.isGraphReady || currentStudioNode(app.rootGraph) !== node) {
                suspend();
                return;
            }
            requestStudioFonts();
            settings.start(signal);
            dialog.showModal();
            const restored = initialPage === 'restore' ? app.rootGraph.extra?.humcomposer_workspace : undefined;
            score.restore(restored?.tab);
            const restoredPage = workPages.includes(restored?.page) ? restored.page : 'home';
            if (initialPage === 'library') {
                mediaLibrary.select('melodies', 'current');
            }
            showPage(melodyToOpen ? 'abc' : ['projects','text','library'].includes(initialPage) ? initialPage : restoredPage, false);
            if (melodyToOpen) score.openSavedMelody(melodyToOpen);
            projectSave.start(fromSavedFile === true);
            if (!['home','projects','library'].includes(pageId)) void projectBrowser.refreshProjects({ reuse: true });
        }

        dialog.addEventListener('close', () => { if (!dialog.open) suspend(); });
        return { open, suspend, showPage, continueProject };
    }

    return {
        getSignal, isOpen, isScorePage, bind,
        get page() { return pageId; },
        get lastWorkPage() { return lastWorkPage; },
    };
}
