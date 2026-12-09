# name=Makoy SMK-37 Pro - Serato Chops
#
# Separate profile: never edits the existing SMK-37 Elite controller.
# Pad notes / LED protocol taken from the user's installed controller.
# Serato's first 16 cues: MIDI 36..51 (FL C3..D#4).
import device
import transport

TOP = (40, 38, 46, 44, 49, 55, 51, 53)
BOTTOM = (37, 36, 42, 54, 48, 47, 45, 43)
PAD_MAP = {note: 44 + i for i, note in enumerate(TOP)}
PAD_MAP.update({note: 36 + i for i, note in enumerate(BOTTOM)})
LIGHT_MAP = {note: 16 + i for i, note in enumerate(TOP + BOTTOM)}
COLORS = (0x07, 0x09, 0x11, 0x23)


def _send(data):
    if device.isAssigned():
        device.midiOutSysex(bytes(data))


def _light(note, pressed=False):
    cue = PAD_MAP[note] - 36
    color = 0x1C if pressed else COLORS[cue // 4]
    _send([0xF0, 0x35, LIGHT_MAP[note], color, 0x5A, 0xF7])


def OnInit():
    # Switch to the playable pad bank, not the DAW command bank.
    for section in (0, 1):
        _send([0xF0, 0x35, 0x36, section, 1, 0xF7])
    for note in PAD_MAP:
        _light(note)
    print('Makoy Serato: 16 chops, bottom row 1-8 / top row 9-16. Knobs: use FL MIDI Learn.')


def OnMidiMsg(event):
    # Channel 1 keyboard notes pass through untouched. Pads use channel 2
    # in the installed SMK profile. Modify the event rather than injecting
    # notes directly, so FL can record the remapped notes normally.
    status = event.status
    if status in (0x91, 0x81) and event.data1 in PAD_MAP:
        source = event.data1
        _light(source, status == 0x91 and event.data2 > 0)
        event.data1 = PAD_MAP[source]
        event.handled = False
        return
    if status in (0x91, 0x81) and event.data1 in (0x7B, 0x7C):
        if status == 0x91 and event.data2 > 0:
            if event.data1 == 0x7B:
                transport.start()
            else:
                transport.record()
        event.handled = True


def OnDeInit():
    # Restore the hardware LED state; no configuration is saved to flash.
    for index in range(16, 32):
        _send([0xF0, 0x35, index, 0, 0x5C, 0xF7])
