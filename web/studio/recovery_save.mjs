// One recovery file per Studio instance and project directory. Only a confirmed write
// permits subsequent overwrites of that file.
export function createRecoverySave({ directory, enabled, store, onBusyChange, onSaved }) {
    const stem = 'Autosave ' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    let name = stem, number = 1, lastDirectory;
    let created = false, saving = false;
    let savedSnapshot, pendingSnapshot;

    return {
        get busy() { return saving; },
        get path() { return directory() + '/' + name + '.json'; },
        setBaseline(snapshot) { savedSnapshot = snapshot; },
        async save(snapshot) {
            pendingSnapshot = snapshot;
            if (saving || snapshot === savedSnapshot) return;
            saving = true;
            try {
                onBusyChange();
                while (enabled() && pendingSnapshot && pendingSnapshot !== savedSnapshot) {
                    const next = pendingSnapshot;
                    const folder = directory();
                    if (lastDirectory !== folder) {
                        lastDirectory = folder;
                        created = false;
                        name = stem;
                        number = 1;
                    }
                    const response = await store(folder + '/' + name + '.json', next,
                        { stringify: false, overwrite: created, throwOnError: false });
                    if (!created && response.status === 409) {
                        name = stem + ' (' + ++number + ')';
                        continue;
                    }
                    if (!response.ok) throw Error(`HTTP ${response.status}`);
                    savedSnapshot = next;
                    created = true;
                    onSaved();
                }
            } finally {
                saving = false;
                onBusyChange();
            }
        },
    };
}
