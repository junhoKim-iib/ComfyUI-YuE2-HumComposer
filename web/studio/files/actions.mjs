export function withProjectFileLock(action, signal) {
    if (!navigator.locks) return action();
    return navigator.locks.request('humcomposer-project-files', signal ? { signal } : {}, action);
}

export function downloadBlob(blob, filename, revokeAfterMs) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    try { link.click(); }
    finally { setTimeout(() => URL.revokeObjectURL(url), revokeAfterMs); }
}
