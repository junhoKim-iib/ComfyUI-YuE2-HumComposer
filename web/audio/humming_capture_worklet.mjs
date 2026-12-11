// Send interleaved PCM to the recorder and leave the monitor output silent.
const BLOCK_BYTES = 8192;

class HummingCaptureProcessor extends AudioWorkletProcessor {
    buffer = new DataView(new ArrayBuffer(BLOCK_BYTES));
    offset = 0;
    finished = false;

    constructor(options) {
        super();
        this.floatPCM = options.processorOptions?.floatPCM === true;
        this.port.onmessage = () => {
            this.finished = true;
            if (this.offset) {
                const tail = this.buffer.buffer.slice(0, this.offset);
                this.port.postMessage(tail, [tail]);
            }
            this.port.postMessage('finished');
        };
    }

    process(inputs) {
        if (this.finished) return false;
        const channels = inputs[0];
        if (!channels?.length) return true;
        for (let frame = 0; frame < channels[0].length; frame++) {
            for (const channel of channels) {
                if (this.floatPCM) {
                    this.buffer.setFloat32(this.offset, channel[frame], true);
                    this.offset += 4;
                } else {
                    const sample = Math.max(-1, Math.min(1, channel[frame]));
                    this.buffer.setInt16(this.offset, sample * (sample < 0 ? 32768 : 32767), true);
                    this.offset += 2;
                }
            }
            if (this.offset === BLOCK_BYTES) {
                const block = this.buffer.buffer;
                this.port.postMessage(block, [block]);
                this.buffer = new DataView(new ArrayBuffer(BLOCK_BYTES));
                this.offset = 0;
            }
        }
        return true;
    }
}

registerProcessor('yu-e2-humming-capture', HummingCaptureProcessor);
