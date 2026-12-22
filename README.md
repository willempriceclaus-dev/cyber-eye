# Kerbside optic

An illegal eye implant in extreme close-up on a rainy neon street, drawn live with WebGL 2. Everything you see is generated in the browser: no photos, no textures to download, no readable signs or real brands.

Open `index.html` from any web server.

| Input | What it does |
| --- | --- |
| Move | The eye jumps to the pointer. When it stops, the rings turn and lock and the lens refocuses |
| Click, or 1 to 4 | Changes the iris display: normal, thermal, target scan, corrupted |
| Scroll or pinch | Zooms into whatever is under the pointer, up to 15x |
| Right-drag | Moves the camera around the eye |
| Space, F, M | Blink, full screen, mute |
| P | Shows frame rate, graphics card and drawing size |

Resolution follows your graphics card: the page starts below full size and climbs while there is room. If the browser is not using the graphics card at all, the still stays up with a note saying so.

Sound starts on the first click. With reduced motion turned on, the sign stops flickering, the falling rain is hidden and the display changes slowly.

`still.jpg` shows while the page loads and stays up if WebGL 2 is not available. The stills and preview are renders of this page, not photographs.

`three.min.js` is three.js r160 (MIT licence, https://threejs.org). It only builds the metal port, plug and cable. The renderer and shaders are in `eye.js`.
