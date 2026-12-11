import { t } from '../i18n.mjs?v=20261211-studio';

const value = ratio => ratio[0] / ratio[1];

export function scoreEnd(parts) {
    return Math.max(0, ...parts.map(part => {
        const bar = part?.measures.at(-1);
        return bar ? value(bar.onset) + value(bar.duration) : 0;
    }));
}

export function playbackClock(part, tempo) {
    const tempoRate = (text) => {
        const match = text?.match(/^([\d/]+) = ([\d/]+)$/);
        if (!match) return 60 / (104 / 4);
        const parse = (s) => { const [n, d = 1] = s.split('/').map(Number); return n / d; };
        return 60 / (parse(match[1]) * parse(match[2]));
    };
    const changes = [{ at: 0, rate: tempoRate(tempo) }];
    for (const bar of part.measures) for (const event of bar.events) {
        if (event.kind === 'tempo') changes.push({ at: value(bar.onset) + value(event.offset), rate: tempoRate(event.text) });
    }
    changes.sort((a, b) => a.at - b.at);
    const segments = [];
    for (const change of changes) {
        const previous = segments.at(-1);
        if (previous?.at === change.at) { previous.rate = change.rate; continue; }
        segments.push({ ...change, time: previous ? previous.time + (change.at - previous.at) * previous.rate : 0 });
    }
    const segmentAt = (at, field) => {
        let low = 0, high = segments.length;
        while (low + 1 < high) {
            const mid = Math.floor((low + high) / 2);
            if (segments[mid][field] <= at) low = mid; else high = mid;
        }
        return segments[low];
    };
    return {
        secondsAt(at) { const segment = segmentAt(at, 'at'); return segment.time + (at - segment.at) * segment.rate; },
        positionAt(seconds) { const segment = segmentAt(seconds, 'time'); return segment.at + (seconds - segment.time) / segment.rate; },
    };
}

export function playbackTimeline(score, start = [0, 1], voiceId) {
    const origin = value(start);
    const notes = [];
    let duration = 0;
    for (const part of score.voices.filter((voice) => !voiceId || voice.id === voiceId)) {
        const { secondsAt } = playbackClock(part, score.tempo);
        const tones = [];
        const tied = new Map();
        let end = 0;
        for (const bar of part.measures) {
            end = Math.max(end, value(bar.onset) + value(bar.duration));
            for (const event of bar.events) {
                const at = value(bar.onset) + value(event.offset);
                if (event.kind !== 'note') continue;
                const previous = tied.get(event.midi);
                let tone;
                if (event.tieIn && previous && Math.abs(previous.end - at) < 1e-8) {
                    tone = previous; tone.end = at + value(event.duration);
                } else {
                    tone = { midi: event.midi, start: at, end: at + value(event.duration) };
                    tones.push(tone);
                }
                if (event.tieOut) tied.set(event.midi, tone);
                else tied.delete(event.midi);
            }
        }
        const offset = secondsAt(origin);
        duration = Math.max(duration, secondsAt(end) - offset);
        for (const tone of tones) {
            if (tone.end <= origin) continue;
            const at = secondsAt(Math.max(origin, tone.start));
            notes.push({ midi: tone.midi, start: at - offset, duration: secondsAt(tone.end) - at });
        }
    }
    notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
    return { notes, duration };
}

export function createScorePlayback() {
    let audio;
    let version = 0;
    let session;
    let timer;
    let frame;
    const oscillators = new Set();

    function stop() {
        version++;
        session = undefined;
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        for (const oscillator of oscillators) {
            try { oscillator.stop(); }
            catch (error) { if (error.name !== 'InvalidStateError') throw error; }
        }
        oscillators.clear();
    }

    async function open(ticket) {
        audio ??= new AudioContext();
        if (audio.state === 'suspended') await audio.resume();
        if (ticket !== version) return;
        if (audio.state !== 'running') throw new Error(t('editor.audioUnavailable'));
        return audio;
    }

    function tone(context, midi, length, at) {
        for (const [multiple, gain] of [[1, .12], [2, .025], [3, .012]]) {
            const oscillator = context.createOscillator();
            const envelope = context.createGain();
            oscillator.type = 'sine';
            oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12) * multiple;
            envelope.gain.setValueAtTime(.0001, at);
            envelope.gain.exponentialRampToValueAtTime(gain, at + .008);
            envelope.gain.exponentialRampToValueAtTime(.0001, at + Math.max(.06, length));
            oscillator.connect(envelope).connect(context.destination);
            oscillator.onended = () => {
                oscillators.delete(oscillator);
                oscillator.disconnect();
                envelope.disconnect();
            };
            oscillator.start(at);
            oscillators.add(oscillator);
            oscillator.stop(at + Math.max(.08, length) + .02);
        }
    }

    function position() {
        if (!session) return undefined;
        const { context, end, clock, origin, startAt } = session;
        return Math.min(end, clock.positionAt(origin + Math.max(0, context.currentTime - startAt)));
    }

    async function sound(midi, onError) {
        const ticket = version;
        try {
            const context = await open(ticket);
            if (context && ticket === version) tone(context, midi, .3, context.currentTime);
        } catch (error) {
            if (ticket === version) onError(error);
        }
    }

    async function play({ score, from = 0, voiceId, referencePart, onPosition, onEnd, onError }) {
        stop();
        const ticket = version;
        function fail(error) {
            if (ticket !== version) return;
            stop();
            onError(error);
        }
        try {
            const parts = voiceId ? score.voices.filter(part => part.id === voiceId) : score.voices;
            const end = scoreEnd(parts);
            const timeline = playbackTimeline(score, [from, 1], voiceId);
            const clock = playbackClock(referencePart ?? parts[0], score.tempo);
            const context = await open(ticket);
            if (!context || ticket !== version) return;
            const startAt = context.currentTime + .03;
            session = { context, clock, origin: clock.secondsAt(from), startAt, end };
            const animate = () => {
                if (ticket !== version) return;
                onPosition(position());
                if (ticket === version) frame = requestAnimationFrame(animate);
            };
            let next = 0;
            // Only schedule a short window so stopping is immediate even for long scores.
            const schedule = () => {
                if (ticket !== version) return;
                try {
                    const now = context.currentTime;
                    const elapsed = now - startAt;
                    while (next < timeline.notes.length && timeline.notes[next].start < elapsed + .3) {
                        const note = timeline.notes[next++];
                        const length = note.duration - Math.max(0, elapsed - note.start);
                        if (length > 0) tone(context, note.midi, length, Math.max(now, startAt + note.start));
                    }
                    if (elapsed >= timeline.duration + .1) { stop(); onEnd(end); return; }
                    timer = setTimeout(schedule, 40);
                } catch (error) { fail(error); }
            };
            animate();
            schedule();
        } catch (error) { fail(error); }
    }

    return {
        play, sound, stop, position,
        destroy() {
            stop();
            if (audio) void audio.close();
            audio = undefined;
        },
    };
}
