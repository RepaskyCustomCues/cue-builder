# Cue Forge

Interactive cue builder for Repasky Custom Cues. Configure woods, points, wraps, rings, and decorative inlays, then review a live 3D model and shop estimate.

## Run locally

Serve the repo root with any static file server:

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

Open `http://127.0.0.1:8765/`.

Save Cue opens the system Save As dialog so the `.RCF` file can be named and placed. Open Cue loads a saved `.RCF` file.

## Designers

- **Ring designer** — `ring-designer/` — stacked ring faces, grooves, and dots
- **Inlay designer** — `inlay-designer/` — round dots or 0.05 in strips on the butt sleeve, windows, points, forearm, or handle (handle blocked when a leather or linen wrap is selected)
