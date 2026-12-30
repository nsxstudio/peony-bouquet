# Peony Bouquet

An interactive 3D WebGL2 peony bouquet sculpted from glowing typographic characters—arranged in a full 360° dome with live color themes and custom name personalization.

[![Live Preview](https://img.shields.io/badge/LIVE_PREVIEW-ff6d9c?style=for-the-badge)](https://nsxstudio.github.io/peony-bouquet/)

## Features

* **360° Full-Dome Bouquet:** 13 layered peonies, curved Bézier stems, surrounding foliage, pleated wrapping paper, and a satin ribbon bow built from instanced text glyphs.
* **4 Color Themes:** Switch seamlessly between **Peony**, **Crimson**, **Lavender**, and **Gold** palettes in real time.
* **Live Name Personalization:** Type any name in the bottom dock to rewrite the bouquet and sky in real time (`I love you [Name]`).
* **Shareable Links:** Tap **Share** to copy a personalized recipient link (`?to=Name`) that opens in clean gift mode.
* **1080p MP4 Export:** Built-in WebCodecs H.264 exporter renders a 15-second vertical Reel (full-screen or split-screen Code View) directly in the browser.

## Tech Stack

* **Engine:** Vanilla HTML5, CSS3 & raw **WebGL2 / GLSL ES 3.00** (zero external libraries)
* **Video Export:** Browser WebCodecs API + pure-JS MP4 muxer

## Run Locally

```bash
git clone [https://github.com/nsxstudio/peony-bouquet.git](https://github.com/nsxstudio/peony-bouquet.git)
cd peony-bouquet
npx serve .
```

## Author

Built by **Nischay Soni** (NSX Studio)
