export const tabCaptureOptions = {
    video: { displaySurface: 'browser' },
    audio: { channelCount: { ideal: 2 }, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    systemAudio: 'exclude', surfaceSwitching: 'exclude',
};

export function tabAudioFormat(stream) {
    const { channelCount, sampleRate } = stream.getAudioTracks()[0].getSettings();
    return { channels: channelCount === 1 ? 1 : 2, sampleRate: sampleRate || 48000 };
}

export function captureWorklet(context, channels, floatPCM) {
    return new AudioWorkletNode(context, 'yu-e2-humming-capture', {
        channelCount: channels, channelCountMode: 'explicit', outputChannelCount: [1],
        processorOptions: { floatPCM },
    });
}

export function wavHeader(bytes, sampleRate, channels, floatPCM) {
    const frameSize = channels * (floatPCM ? 4 : 2);
    // IEEE float WAVE includes the format extension and a fact chunk with the frame count.
    const header = new DataView(new ArrayBuffer(floatPCM ? 58 : 44));
    header.setUint32(0, 0x52494646); // RIFF
    header.setUint32(4, bytes + header.byteLength - 8, true);
    header.setUint32(8, 0x57415645); // WAVE
    header.setUint32(12, 0x666d7420); // fmt
    header.setUint32(16, floatPCM ? 18 : 16, true);
    header.setUint16(20, floatPCM ? 3 : 1, true);
    header.setUint16(22, channels, true);
    header.setUint32(24, sampleRate, true);
    header.setUint32(28, sampleRate * frameSize, true);
    header.setUint16(32, frameSize, true);
    header.setUint16(34, floatPCM ? 32 : 16, true);
    if (floatPCM) {
        header.setUint32(38, 0x66616374); // fact
        header.setUint32(42, 4, true);
        header.setUint32(46, bytes / frameSize, true);
    }
    header.setUint32(header.byteLength - 8, 0x64617461); // data
    header.setUint32(header.byteLength - 4, bytes, true);
    return header.buffer;
}

export function makeWav(blocks, sampleRate, channels, floatPCM) {
    const bytes = blocks.reduce((sum, block) => sum + block.byteLength, 0);
    if (!bytes) return null;
    const header = wavHeader(bytes, sampleRate, channels, floatPCM);
    return new Blob([header, ...blocks], { type: 'audio/wav' });
}
