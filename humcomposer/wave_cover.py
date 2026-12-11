"""Attach a front cover to a Studio PCM WAV without re-encoding its audio."""
from io import BytesIO
import struct

def cover_chunk(image_bytes):
    from PIL import Image
    with Image.open(BytesIO(image_bytes), formats=['WEBP', 'PNG']) as image:
        if max(image.size) > 512:
            raise ValueError('Invalid cover dimensions')
        output = BytesIO()
        image.convert('RGBA').save(output, format='PNG')
    picture = b'\x00image/png\x00\x03\x00' + output.getvalue()
    frame = b'APIC' + struct.pack('>I', len(picture)) + b'\x00\x00' + picture
    size = bytes((len(frame) >> shift) & 0x7f for shift in (21, 14, 7, 0))
    tag = b'ID3\x03\x00\x00' + size + frame
    return b'id3 ' + struct.pack('<I', len(tag)) + tag + bytes(len(tag) % 2)


def tagged_header(stream, chunk):
    """Return the replacement RIFF header, leaving the input unmodified."""
    stream.seek(0)
    header = stream.read(12)
    end = stream.seek(0, 2)
    if (len(header) != 12 or header[:4] != b'RIFF' or header[8:] != b'WAVE'
            or struct.unpack_from('<I', header, 4)[0] != end - 8):
        raise ValueError('Expected a complete RIFF/WAVE file')
    size = end - 8 + len(chunk)
    if size > 0xffffffff:
        raise ValueError('Cover exceeds the RIFF size limit')
    return b'RIFF' + struct.pack('<I', size) + b'WAVE'


def embed_cover(path, chunk):
    # The caller owns this unpublished staging file.
    with path.open('r+b') as stream:
        header = tagged_header(stream, chunk)
        stream.write(chunk)
        stream.seek(0)
        stream.write(header)


def embedded_picture(path):
    # FFmpeg exposes ID3 APIC as an attached picture stream.
    import av
    with av.open(str(path)) as recording:
        for stream in recording.streams.video:
            if stream.disposition & av.stream.Disposition.attached_pic:
                for packet in recording.demux(stream):
                    if packet.size:
                        return bytes(packet)
    raise ValueError('No embedded cover')
