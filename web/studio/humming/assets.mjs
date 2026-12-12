import { melodyRoles, workflowRows, melodyAssets, listMelodies, roleMelodyFile, transcriptKey } from '../workflow/content.mjs';

const melodyLimit = 64;

// A melody may be stored in section_assets, referenced by one or more workflow slots, or both.
export function createMelodyIndex(node, { graph, tr }) {
    const { widget, targetNode, inputValue } = graph;
    const clipNames = { theme: tr('메인 테마', 'Main theme'), intro: tr('인트로', 'Intro'), bridge: tr('브리지', 'Bridge') };

    const assetWidget = widget(node, 'section_assets');
    let assetsSource, parsedAssets;
    function referenceAssets() {
        const value = assetWidget?.value;
        if (typeof value !== 'string') return melodyAssets(value);
        if (assetsSource !== value) {
            parsedAssets = melodyAssets(value);
            assetsSource = value;
        }
        return parsedAssets;
    }

    function hummingEntries() {
        return listMelodies(referenceAssets(), inputValue, role => targetNode(role)?.properties?.humcomposer_melody_title, clipNames);
    }

    return { entries: hummingEntries, referenceAssets, assetWidget };
}

export function createMelodyAssets(node, { graph, tr, index, transcripts, onChange }) {
    const { widget, setValue, targetNode, inputValue } = graph;
    const { transcriptFor, saveTranscript } = transcripts;
    const { entries: hummingEntries, referenceAssets, assetWidget } = index;
    const clipFile = role => roleMelodyFile(inputValue, role);

    const sectionPlan = () => widget(node, 'section_plan')?.value ?? '';
    const assignments = () => workflowRows(sectionPlan()).filter(row =>
        !(row?.section === '' && row.clip === '' && row.mode === 'LOCK'));
    const linkedRoles = entry => melodyRoles.filter(role => clipFile(role) === entry.file);

    function saveReferenceAssets(assets) {
        setValue(node, assetWidget, JSON.stringify(assets));
        onChange();
    }

    function setSlotAudio(role, asset) {
        const target = targetNode(role);
        if (!target) return;
        const audio = widget(target, 'audio');
        if (Array.isArray(audio?.options?.values) && !audio.options.values.includes(asset.file)) audio.options.values.push(asset.file);
        setValue(target, audio, asset.file);
        setValue(target, widget(target, 'source'), 'file');
        for (const key of ['mode', 'voice', 'retry']) setClipSetting(role, key, asset[key]);
    }

    function setClipSetting(slot, field, value) {
        if (value === undefined || !slot) return;
        const target = targetNode(slot + (field === 'voice' ? '-analyze' : '-transcribe'));
        if (target) setValue(target, widget(target, field === 'retry' ? 'retry_tail_padding' : field), value);
    }

    function storageReason(entry) {
        if (!assetWidget) return 'assetInput';
        const assets = referenceAssets();
        if (entry && assets.some(asset => asset.id === entry.id)) return false;
        return assets.length >= melodyLimit && 'melodyLimit';
    }

    function checkCapacity(assets) {
        if (assets.length >= melodyLimit) throw Error(tr('멜로디는 최대 64개까지 저장할 수 있습니다.', 'Save up to 64 melodies.'));
    }

    function replaceClipFile(entry, file, history, version, changes = {}) {
        const rows = referenceAssets();
        const old = rows.find(asset => asset.id === entry.id);
        if (!old) checkCapacity(rows);
        const updated = { ...(old ?? { id: 'file-' + crypto.randomUUID(), label: entry.label }),
            mode: entry.mode ?? old?.mode, voice: entry.voice ?? old?.voice, retry: entry.retry ?? old?.retry,
            file, history, version, ...changes };
        const transcript = entry.file !== file && transcriptFor(entry);
        if (entry.file !== file) transcripts.identifyMelodyRecords(entry);
        for (const role of linkedRoles(entry)) setSlotAudio(role, updated);
        if (transcript) saveTranscript(transcriptKey(updated), { ...transcript, sourceFile: file });
        saveReferenceAssets(old ? rows.map(asset => asset.id === old.id ? updated : asset) : [...rows, updated]);
        return updated.id;
    }

    function removeHumming(entry) {
        transcripts.identifyMelodyRecords(entry);
        const roles = linkedRoles(entry);
        for (const role of roles) {
            const enabled = targetNode(role + '-enabled');
            if (enabled) setValue(enabled, widget(enabled, 'value'), false);
            const target = targetNode(role);
            setValue(target, widget(target, 'audio'), '');
        }
        const rows = assignments();
        const remaining = rows.filter(row => row?.mode === 'AI' || (row?.clip !== entry.id && !roles.includes(row?.clip)));
        if (remaining.length !== rows.length) setValue(node, widget(node, 'section_plan'), JSON.stringify(remaining));
        saveReferenceAssets(referenceAssets().filter(asset => asset.id !== entry.id));
    }

    function add(file, label, kind, digest) {
        const assets = referenceAssets();
        const present = hummingEntries().find(clip => clip.file === file);
        if (present) return present.id;
        checkCapacity(assets);
        const asset = { id: 'file-' + crypto.randomUUID(), file, label, kind, digest,
            ownerProjectId:node.properties.humcomposer_project_id, created: new Date().toISOString(),
            mode: 'melody', voice: 'auto', retry: true };
        saveReferenceAssets([...assets, asset]);
        return asset.id;
    }

    function edit(entry, saved) {
        return replaceClipFile(entry, saved.file, undefined, undefined, saved);
    }

    function revision(entry, direction) {
        const version = entry.version + direction;
        if (entry.history?.[version]) replaceClipFile(entry, entry.history[version], entry.history, version);
    }

    function settings(entry, field, value) {
        for (const role of linkedRoles(entry)) setClipSetting(role, field, value);
        if (!melodyRoles.includes(entry.id)) saveReferenceAssets(referenceAssets().map(asset =>
            asset.id === entry.id ? { ...asset, [field]: value } : asset));
        else onChange();
    }

    function forgetFiles(inputs) {
        for (const entry of hummingEntries()) {
            if (!inputs.has(entry.file)) continue;
            removeHumming(entry);
        }
        const assets = referenceAssets();
        if (assets.some(asset => asset.history?.some(path => inputs.has(path)))) {
            saveReferenceAssets(assets.map(asset => {
                if (!asset.history) return asset;
                const history = asset.history.filter(file => !inputs.has(file));
                return {...asset, history, version: history.indexOf(asset.file)};
            }));
        }
    }

    return { entries: hummingEntries, storageReason, add, edit, revision, remove: removeHumming, settings, forgetFiles };
}
