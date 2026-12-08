# name=Cajon
# supportedDevices=Cajon
"""Cajón para FL Studio: conecta el dock Cajón (app de Mac) con FL.

Cajón crea dos puertos MIDI virtuales llamados «Cajon». Como ese nombre está en supportedDevices, FL enlaza este
script solo, sin tocar MIDI Settings. Los scripts de FL no pueden escribir archivos ni abrir sockets, así que todo
viaja en SysEx: F0 7D 43 4A <json ASCII> F7.

FL -> Cajón  {"t": "e", ...}  estado (play, rec, bpm, canal y pista seleccionados, patrón, proyecto...)
Cajón -> FL  {"c": "play"}    órdenes de transporte, ventanas, tempo, deshacer y guardar
"""
import json

import channels
import device
import general
import midi
import mixer
import patterns
import transport
import ui

CABECERA = bytes([0xF0, 0x7D, 0x43, 0x4A])
VERSION = 1

_ultimo = ""
_tic = 0
_latido = 0


def _seguro(f, defecto=None):
    try:
        return f()
    except Exception:
        return defecto


def _estado():
    ch = _seguro(channels.selectedChannel, -1)
    mx = _seguro(mixer.trackNumber, -1)
    pat = _seguro(patterns.patternNumber, -1)
    return {
        "t": "e", "v": VERSION,
        "play": bool(_seguro(transport.isPlaying, False)),
        "rec": bool(_seguro(transport.isRecording, False)),
        "bpm": round(_seguro(mixer.getCurrentTempo, 0) / 1000.0, 3),
        "song": _seguro(transport.getLoopMode, 0) == 1,
        "met": bool(_seguro(ui.isMetronomeEnabled, False)),
        "pos": _seguro(transport.getSongPosHint, ""),
        "ch": _seguro(lambda: channels.getChannelName(ch), "") if ch >= 0 else "",
        "mx": mx,
        "mxn": _seguro(lambda: mixer.getTrackName(mx), "") if mx >= 0 else "",
        "pat": _seguro(lambda: patterns.getPatternName(pat), "") if pat >= 0 else "",
        "titulo": _seguro(ui.getProgTitle, ""),
        "foco": _seguro(_foco, -1),
    }


def _foco():
    for w in (midi.widPianoRoll, midi.widMixer, midi.widChannelRack, midi.widPlaylist, midi.widBrowser):
        if ui.getFocused(w):
            return w
    return -1


def _enviar(d):
    datos = json.dumps(d, ensure_ascii=True, separators=(",", ":")).encode("ascii")
    try:
        device.midiOutSysex(CABECERA + datos + bytes([0xF7]))
    except Exception:
        pass


def OnInit():
    _enviar(_estado())


def OnIdle():
    global _ultimo, _tic, _latido
    _tic += 1
    if _tic < 8:  # unas 5 veces por segundo basta
        return
    _tic = 0
    _latido += 1
    e = _estado()
    s = json.dumps(e, sort_keys=True)
    if s != _ultimo or _latido >= 10:  # y un latido cada ~2 s para que Cajón sepa que FL sigue ahí
        _ultimo, _latido = s, 0
        _enviar(e)


def OnRefresh(flags):
    global _tic
    _tic = 8  # algo cambió en FL: se manda en el siguiente OnIdle


VENTANAS = {"playlist": "widPlaylist", "rack": "widChannelRack", "piano": "widPianoRoll",
            "mixer": "widMixer", "browser": "widBrowser"}


def _orden(o):
    global _ultimo
    c = o.get("c")
    if c == "play":
        transport.start()
    elif c == "stop":
        transport.stop()
    elif c == "rec":
        transport.record()
    elif c == "song":
        transport.setLoopMode()
    elif c == "met":
        transport.globalTransport(midi.FPT_Metronome, 1)
    elif c == "bpm":
        bpm = float(o.get("v", 0))
        if 10 <= bpm <= 522:
            general.processRECEvent(midi.REC_Tempo, int(bpm * 1000), midi.REC_UpdateValue | midi.REC_UpdateControl)
    elif c == "ver":
        w = getattr(midi, VENTANAS.get(o.get("v", ""), ""), None)
        if w is not None:
            if ui.getVisible(w) and ui.getFocused(w):
                ui.hideWindow(w)
            else:
                ui.showWindow(w)
                ui.setFocused(w)
    elif c == "undo":
        general.undoUp()
    elif c == "guardar":
        transport.globalTransport(midi.FPT_Save, 1)
    elif c == "hola":
        _ultimo = ""
    _enviar(_estado())


def _recibir(event):
    sx = getattr(event, "sysex", None)
    if not sx:
        return False
    b = bytes(sx)
    if b[:1] == b"\xf0":
        b = b[1:]
    if b[-1:] == b"\xf7":
        b = b[:-1]
    if b[:3] != CABECERA[1:]:
        return False
    try:
        o = json.loads(b[3:].decode("ascii"))
    except Exception:
        return True
    if o.get("t") == "e":  # nuestro propio estado de vuelta: no es una orden
        return True
    try:
        _orden(o)
    except Exception as e:
        print("[Cajon] " + str(e))
    return True


def OnSysEx(event):
    event.handled = _recibir(event)


def OnMidiMsg(event):
    if getattr(event, "sysex", None):
        event.handled = _recibir(event)
