# Watermark tool

A web page that puts the @jasonandlucia247 watermark on a video, entirely in the phone's browser. No server, no upload, no account.

## Files
- `index.html` the tool (page, styles, recording code)
- `watermark-core.js` the pure part: where marks sit and jump, black-border detection, layout, sizes (tested in Node)
- `sw.js` service worker: lets the tool open with no signal after the first load (network first, so updates arrive at once)
- `manifest.webmanifest`, `icon-180.png`, `icon-192.png`, `icon-512.png` home-screen install
- `test-core.js`, `test-sw.js` run with `node test-core.js` and `node test-sw.js`

## Put it online (free, any static host)
It is a static folder: upload these files as they are to any host that serves HTTPS (GitHub Pages, Cloudflare Pages, Netlify). HTTPS is required for the home-screen install, the offline copy and the screen-stay-awake request.

## Use it on an iPhone (iOS 15 or later)
1. Open the address in Safari.
2. Share button, Add to Home Screen. It then opens full screen like an app.
3. Choose video, pick the shape and marks, check the dashed outline, Make the marked video. Keep the screen on while it records (it records in real time).
4. Save video opens the share sheet: Save Video puts it in Photos.

## Limits
- Records in real time: a one minute video takes one minute, screen on, this page in front.
- If the phone cannot record a canvas, the page says so at the top.
