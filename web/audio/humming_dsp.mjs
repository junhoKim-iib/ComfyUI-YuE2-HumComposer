import { wavHeader } from './capture_pcm.mjs';

export function trimSilence(channels, rate) {
    const length = channels[0].length;
    const frame = Math.max(1, Math.round(rate * .02));
    let peak = 0;
    for (const samples of channels) for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    const threshold = Math.max(.002, peak * .035);
    let first = -1, last = 0;
    for (let start = 0; start < length; start += frame) {
        const end = Math.min(start + frame, length);
        let energy = 0;
        for (const samples of channels) for (let index = start; index < end; index++) energy += samples[index] ** 2;
        if (Math.sqrt(energy / ((end - start) * channels.length)) < threshold) continue;
        if (first < 0) first = start;
        last = end;
    }
    const margin = Math.round(rate * .04);
    return first < 0 ? null : [Math.max(0, first - margin), Math.min(length, last + margin)];
}

export function editChannels(channels, rate, operation, start, end) {
    if (operation === 'trim' || operation === 'silence') {
        const range = operation === 'silence' ? trimSilence(channels, rate) :
            [Math.max(0, Math.round(start * rate)), Math.min(channels[0].length, Math.round(end * rate))];
        if (!range || !range.every(Number.isFinite) || range[1] <= range[0]) return null;
        return channels.map(samples => samples.subarray(...range));
    }
    if (operation === 'normalize') {
        let peak = 0;
        for (const samples of channels) for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        if (!peak) return null;
        const gain = .95 / peak;
        return channels.map(samples => samples.map(sample => sample * gain));
    }
    if (operation !== 'noise') return channels;

    // Estimate the floor from quiet frames, then attenuate them with a smoothed gate.
    const size = Math.max(1, Math.round(rate * .02));
    const levels = [];
    const length = channels[0].length;
    for (let start = 0; start < length; start += size) {
        const end = Math.min(start + size, length);
        let sum = 0;
        for (const samples of channels) for (let index = start; index < end; index++) sum += samples[index] ** 2;
        levels.push(Math.sqrt(sum / ((end - start) * channels.length)));
    }
    const sorted = [...levels].sort((a, b) => a - b);
    const threshold = Math.min(.035, sorted[Math.floor((sorted.length - 1) * .15)] * 2.5);
    return channels.map(samples => {
        let gain = 1;
        return samples.map((sample, index) => {
            const level = levels[Math.floor(index / size)];
            const target = threshold ? Math.max(.18, Math.min(1, level / threshold)) : 1;
            gain += (target - gain) / Math.max(1, rate * .008);
            return sample * gain;
        });
    });
}

export function encodeWav(channels, rate) {
    const channelCount = channels.length;
    const byteLength = channels[0].length * channelCount * 2;
    const header = wavHeader(byteLength, rate, channelCount, false);
    const buffer = new ArrayBuffer(byteLength);
    const view = new DataView(buffer);
    let offset = 0;
    for (let index = 0; index < channels[0].length; index++) {
        for (const samples of channels) {
            const sample = Math.max(-1, Math.min(1, samples[index]));
            view.setInt16(offset, sample * (sample < 0 ? 32768 : 32767), true);
            offset += 2;
        }
    }
    return new Blob([header, buffer], { type: 'audio/wav' });
}
