// Navigation can join a pending read. Mutations must start a fresh read and retire stale responses.
export function createListLoader(sessionSignal, load, listKey) {
    let pending;
    return function refresh({ reuse = false } = {}) {
        const key = listKey?.();
        const signal = sessionSignal();
        if (!signal || signal.aborted) return;
        if (reuse && pending?.signal === signal && pending.key === key) return pending.promise;
        const request = { signal, key };
        pending = request;
        const current = () => pending === request && !signal.aborted;
        request.promise = load(signal, current).finally(() => {
            if (pending === request) pending = undefined;
        });
        return request.promise;
    };
}
