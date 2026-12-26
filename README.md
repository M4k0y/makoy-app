# Makoy

A local web app that brings my daily tools together: a music studio, file management, projects, clients and budget, and AI agents. It runs on your own computer and opens in the browser. Python (FastAPI) on the server, plain JavaScript in the browser, and Swift windows on macOS.

*The interface is in Spanish.*

![First-run setup](docs/bienvenida.png)

![Studio file explorer](docs/boveda.png)

## Run it

You need Python 3.11. In a virtual environment, from the project root:

```sh
python -m pip install -r requirements-base.txt
python lanzador.py
```

Makoy opens `http://localhost:8765` and listens on your computer only. Use `--sin-navegador` to start without opening the browser. **⌘K / Ctrl+K** switches between apps.

The first run shows a setup screen for your name and the modules you want. The profile is saved in `Documents/Makoy/perfil.json` in your user folder.

## Tests

```sh
python -m pip install httpx
python -m unittest discover -s tests -p "test_*.py"
node --test tests/*.cjs
```

## Limits

- It is a personal project, built around how I work. There are no packaged releases.
- Games, macOS maintenance, Finder actions, the installer and external-drive tools work on macOS only.
- FFmpeg is needed for media conversion. Stem separation and audio analysis need `requirements-audio.txt`; some of those engines only work on some systems.
- AI features need their own setup.
- Do not expose it to the internet. It is designed for one person on a local network or a private VPN.

## About

I built it with help from Claude and Codex: I plan the work, set the rules, test the result and decide what needs fixing. More of my work: **[m4k0y.github.io](https://m4k0y.github.io)**
