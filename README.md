# Body Double

Three original 3D characters copy your movement live through a webcam: **Coil** (a spring-limbed robot), **Moss** (a forest creature) and **Juno** (an astronaut).

## Run

Double-click `play.bat`. Your browser opens at http://127.0.0.1:8765. Close the black window to stop the camera.

On a new PC, install Python 3.12 first. The first run installs the packages and needs internet; after that it works offline.

By hand:

```powershell
python -m venv venv
venv\Scripts\python -m pip install -r requirements.txt
venv\Scripts\python server.py
```

## Use

- Stand where the camera sees your whole body, upright for the first second while it calibrates. Join your hands to calibrate again.
- If only your upper body is visible, the legs bend by themselves when you crouch.
- `1` `2` `3` pick a character, `4` shows all three, `F` is full screen, `H` hides the text. Drag to orbit, double-click to reset.
- **How it works** (or `I`) opens a live explanation: the 33 body points, the angle maths, the gesture limits and how the pose reaches the character.
- One person is tracked at a time. With nobody in view the characters play a demo.
- `venv\Scripts\python server.py --source clip.mp4` uses a video or image instead of the webcam.
- The server listens on this computer only and saves no camera footage.

## Files

| File | Job |
|---|---|
| `tracking.py` | Pose detection and gestures |
| `server.py` | Reads the camera and streams the pose to the page |
| `web/kin.js` | Turns body landmarks into a character pose |
| `web/characters.js` | The three models |
| `web/explain.js` | The How it works tab |
| `web/main.js`, `web/style.css` | Stage, controls and layout |
| `characters.html` | The built page |

After editing `web/`, rebuild with `node web/build.mjs` (needs Node and the `teardown` Claude skill).

## Credits

The idea of controlling things with your body grew out of [Subway-Surfers-Pose-Control](https://github.com/pritika-v/Subway-Surfers-Pose-Control) by Pritika Vijayakumar. Pose detection is by [MediaPipe](https://github.com/google-ai-edge/mediapipe).

`characters.html` bundles [three.js](https://threejs.org), styles and a build kit from the teardown skill (both MIT), and the Inter and JetBrains Mono fonts (SIL OFL 1.1). Their licenses are in `licenses/`.
