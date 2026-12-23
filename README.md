# Celestial Particle: Hand-Tracked 3D Solar System

<<<<<<< HEAD
An interactive 3D solar system visualization built with **Three.js**, a custom **GLSL `ShaderMaterial`**, and **MediaPipe Hands** for optional webcam gesture navigation. Explore 130,000 dynamic particles, procedurally colored planets, Saturn's tilted rings, 33 moons, asteroid and Kuiper belts, and crisp inclined orbital paths.
=======
>>>>>>> 97a385bd717d2b2f8e62b274a76fe311223c5686

## Features

- **130,000 GPU-Accelerated Particles**: Custom vertex and fragment shaders power true per-particle sizes, soft radial glow, additive blending, bloom, and spectral-color-preserving star twinkling in a single CPU pass.
- **Procedural Cosmos**: Zero external textures or 3D models. Surfaces for the Sun, all 8 planets, Earth's Moon, Saturn's rings (with Cassini & Encke gaps and 26.7° tilt), belts, and starfields are generated mathematically.
- **Inclined Orbital Paths & 33 Moons**: Crisp `LineLoop` orbits match each planet's inclination, and moon systems stay anchored to their parent planet's orbital plane across zooms and expansions.
- **Optional Hand Tracking with Fallback**: Navigate via webcam gestures when enabled, or dismiss/toggle the camera off anytime for smooth mouse and touch controls.
- **Glassmorphic HUD & Dual Views**: Jump straight to any body from the bottom selector bar, inspect gesture feedback, toggle the controls panel, and switch between Solar System and high-detail planet views.

## Technologies Used

- **Three.js (`r128`)**: WebGL rendering, `EffectComposer`, `UnrealBloomPass`, and custom GLSL `ShaderMaterial`.
- **MediaPipe Hands**: Real-time hand landmark detection and gesture recognition.
- **Vanilla JavaScript & CSS3**: Procedural generation, input handling, and responsive glassmorphic UI.

## Controls

### Mouse & Touch
- **Left Click & Drag / Single-Finger Drag**: Rotate the scene (with smooth inertia).
- **Scroll Wheel / Two-Finger Pinch**: Zoom in/out (and expand orbits on touch).
- **Single Click / Tap (on planet)**: Focus the camera on that planet.
- **Double Click / Double Tap (on planet)**: Enter that planet's high-detail view.
- **Double Click (in planet view)**: Return to the Solar System view.
- **Bottom Nav Bar**: Jump directly to Solar System, Sun, Moon, or any planet.

### Keyboard
- **`ArrowRight` / `ArrowLeft`**: Cycle to the next / previous view.
- **`0`–`9`**: Jump directly to a view index (`0` = Solar System, `1` = Sun, etc.).
- **`R`**: Reset rotation, zoom, and focus.
- **`Escape`**: Clear current planet focus.

### Hand Tracking Gestures (Optional Webcam)
- **Move Wrist**: Rotate the universe.
- **Pinch (Thumb + Index)**: Expand orbits and zoom.
- **Thumbs Up (Right Hand)**: Next view.
- **Thumbs Up (Left Hand)**: Previous view.

## Running Locally

Serve the folder over `http://localhost` (recommended so webcam permissions and MediaPipe work reliably):

```powershell
python -m http.server 8000
```

Then open **http://localhost:8000** in your browser. Internet access is required to load Three.js and MediaPipe from their CDNs.

## Project Structure

- `index.html`: Entry point, CDN imports, and HUD markup.
- `style.css`: Responsive glassmorphic layout and theme styling.
- `script.js`: Custom GLSL particle shader, procedural cosmos, inclined orbits, camera/input system, and MediaPipe hand tracking.

## License

Creative Commons Attribution 4.0 International (CC BY 4.0).
