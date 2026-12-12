const historyAttempts = 12;
const historyDelay = 80;
const cancellationTimeout = 30000;
const cancellationPoll = 500;

export function createStudioJobs({ api, tr, message, isOpen, audioNodeId, missingSavePath }) {
    let job = null;
    let handlers;
    const listeners = new AbortController();

    function finish(active) {
        if (job !== active) return;
        job = null;
        active.confirmation?.abort();
        handlers.onChange();
    }

    function live(active) {
        return job === active && !active.signal.aborted && !active.cancelRequested;
    }

    async function submit(active, enqueue) {
        if (job || listeners.signal.aborted) return;
        if (!handlers) throw Error('Studio job handlers are not connected');
        job = active;
        let submitted;
        active.submission = new Promise(resolve => { submitted = resolve; });
        function canSubmit(reportCancellation = false) {
            if (job !== active) return false;
            if (live(active) && isOpen()) return true;
            if (reportCancellation) message(tr('실행을 취소했습니다.', 'Run cancelled.'));
            finish(active);
            return false;
        }
        try {
            handlers.onChange();
            await enqueue(canSubmit);
        } catch (error) {
            if (job !== active) return;
            message(error.message, true);
            finish(active);
        } finally {
            submitted();
        }
    }

    async function confirmCancellation(active, signal) {
        await api.cancelJob(active.id);
        while (job === active && !signal.aborted) {
            const response = await api.fetchApi('/jobs/' + active.id, { signal, cache: 'no-store' });
            if (response.status === 404) return;
            if (!response.ok) throw Error('HTTP ' + response.status);
            const { status } = await response.json();
            if (['completed', 'cancelled', 'failed'].includes(status)) return;
            if (!['in_progress', 'pending'].includes(status)) {
                throw Error(tr('알 수 없는 작업 상태입니다.', 'Unrecognized task status.'));
            }
            await new Promise(resolve => setTimeout(resolve, cancellationPoll));
        }
    }

    async function cancelSubmitted(active) {
        const controller = new AbortController();
        active.confirmation = controller;
        const signal = AbortSignal.any([active.signal, controller.signal]);
        const timer = setTimeout(() => controller.abort(Error(tr(
            '취소 확인 시간이 초과되었습니다.', 'Cancellation confirmation timed out.'))), cancellationTimeout);
        try {
            const stopped = new Promise((_, reject) => {
                signal.throwIfAborted();
                signal.addEventListener('abort', () => reject(signal.reason), { once: true });
            });
            await Promise.race([active.submission, stopped]);
            if (job !== active) return true;
            signal.throwIfAborted();
            await Promise.race([confirmCancellation(active, signal), stopped]);
            if (job === active) {
                message(tr('실행을 취소했습니다.', 'Run cancelled.'));
                finish(active);
            }
            return true;
        } catch (error) {
            if (job !== active) return true;
            active.cancelRequested = false;
            active.cancellation = undefined;
            handlers.onCancelling(false);
            message(tr('작업 취소를 확인할 수 없습니다. ', 'Could not confirm cancellation. ') + error.message, true);
            return false;
        } finally {
            clearTimeout(timer);
            controller.abort();
            active.confirmation = undefined;
        }
    }

    function cancel(active) {
        if (active !== job || !active) return Promise.resolve(true);
        if (active.cancellation) return active.cancellation;
        active.cancelRequested = true;
        handlers.onCancelling(true);
        if (active.preparation) {
            active.preparation.abort();
            message(tr('실행을 취소했습니다.', 'Run cancelled.'));
            finish(active);
            return Promise.resolve(true);
        }
        message(tr('작업 취소 중…', 'Cancelling task…'));
        active.cancellation = cancelSubmitted(active);
        return active.cancellation;
    }

    async function readRunOutput(active, select, missing = missingSavePath) {
        for (let attempt = 0; attempt < historyAttempts; attempt++) {
            if (!live(active)) return;
            const response = await api.fetchApi('/history/' + active.id, { signal: active.signal, cache: 'no-store' });
            if (!response.ok) throw Error(`HTTP ${response.status}`);
            const history = await response.json();
            if (!live(active)) return;
            const result = select(history[active.id]?.outputs ?? {});
            if (result) return result;
            if (attempt + 1 < historyAttempts) await new Promise(resolve => setTimeout(resolve, historyDelay));
        }
        throw missing();
    }

    async function succeeded(active) {
        if (active.completing) return;
        active.completing = true;
        try {
            if (live(active)) await handlers.complete(active);
        } catch (error) {
            if (live(active)) message(error.message, true);
        } finally {
            if (job === active) {
                const apply = live(active);
                finish(active);
                if (apply) handlers.afterCompletion(active);
            }
        }
    }

    function onJobEvent(name, handle) {
        api.addEventListener(name, ({ detail }) => {
            if (job && job.id === detail?.prompt_id) handle(job, detail);
        }, { signal: listeners.signal });
    }

    function connect(callbacks) {
        if (handlers) throw Error('Studio job handlers are already connected');
        handlers = callbacks;
        onJobEvent('executed', (active, detail) => {
            if (active.action === 'text-score' && detail.output?.saved_score_path?.[0] && detail.output.saved_file_paths?.[0])
                active.scoreOutput = detail.output;
            if (active.action === 'generate-audio' && String(detail.node) === audioNodeId())
                active.audioOutput = detail.output;
        });
        api.addEventListener('reconnecting', () => {
            if (job) message(tr('ComfyUI 연결이 끊겼습니다. 다시 연결하는 중입니다.', 'ComfyUI disconnected. Reconnecting.'), true);
        }, { signal: listeners.signal });
        onJobEvent('execution_start', () => message(tr('처리 중…', 'Processing…')));
        onJobEvent('progress', (_, detail) => {
            if (detail.max > 0) message(tr('처리 중','Processing') + ` · ${detail.value} / ${detail.max}`);
        });
        onJobEvent('execution_error', (active, detail) => {
            message(detail.exception_message || tr('실행이 실패했습니다.', 'Execution failed.'), true);
            finish(active);
        });
        onJobEvent('execution_interrupted', active => {
            message(tr('실행을 취소했습니다.', 'Run cancelled.'));
            finish(active);
        });
        onJobEvent('execution_success', succeeded);
    }

    return {
        get current() { return job; },
        connect, live, submit, cancel, readRunOutput,
        destroy() {
            listeners.abort();
            const active = job;
            job = null;
            active?.preparation?.abort();
            active?.confirmation?.abort();
        },
    };
}
