# Celestial Particle: Cinematic Hand-Tracked 3D Solar System

A cinematic, zero-asset 3D solar system built with **Three.js (`r128`)**, custom **GLSL 3D-FBM shaders**, **MediaPipe Hands** gesture navigation, and full **mobile touch** support.

## Features

- **Animated Plasma Sun & Volumetric Corona**: Boiling 3D noise solar granulation shader with a warm multi-layer additive corona halo and tuned `UnrealBloomPass` glow fading naturally into deep space.
- **Procedural 3D Planets with Real Day/Night Crescents**: Zero external textures or images. Every planet and moon is shaded in GLSL with seamless 3D FBM noise, real Sun-direction crescent lighting, atmospheric Fresnel rim glow, Earth ocean specular glint & animated clouds, Jupiter's turbulent bands & Great Red Spot, Uranus's ~97.8° axial tilt, Neptune's wispy cobalt bands & Dark Spot, and Saturn's rings with Cassini/Encke gaps and real circular planet shadows.
- **3D Rocky Asteroid & Kuiper Belts**: Irregular faceted rocky chunks rendered via `THREE.InstancedMesh` lit by the Sun's point light, layered with warm cosmic dust rings and pinpoint twinkling stars.
- **33 Orbiting Moons & Real NASA Moon Counts**: Detail views display official NASA Science confirmed moon counts (`Mercury: 0`, `Venus: 0`, `Earth: 1`, `Mars: 2`, `Jupiter: 115`, `Saturn: 293`, `Uranus: 29`, `Neptune: 16`).
- **Dual Views & Smart Return**: Seamlessly switch between the Solar System and high-detail planet/Moon views; double-clicking or double-tapping from any detail view returns focused on that same planet (**Moon** returns to **Earth**).
- **Full-Range Zoom (Including Saturn & Neptune)**: View-aware scroll-wheel and pinch zoom smoothly travels all the way from wide outer-moon framing right up to `1.65 × planet radius` on every body without shifting orbits.
- **Mobile Ready**: Responsive glassmorphic HUD, safe-area insets for notched screens, `touch-action: none` canvas, drag-vs-tap detection, `touchcancel` recovery, pixel-ratio capping, and scaled mobile geometry/belts.
- **Optional Webcam Hand Tracking**: Smooth, calibrated palm rotation, zoom-only pinch (rotation pauses while pinching), strict anti-phantom filtering (`minDetectionConfidence: 0.72`, `score >= 0.70`, `palmSize >= 0.06`), live skeleton overlay with `L`/`R` badge inside the preview box, and instant mouse/touch fallback.

## Technologies Used

- **Three.js (`r128`)**: WebGL rendering, `EffectComposer`, `UnrealBloomPass`, `InstancedMesh`, and `ACESFilmicToneMapping`.
- **GLSL Shaders**: Seamless 3D value/FBM noise, solar plasma, day/night lighting, Fresnel atmospheres, and Saturn ring shadows.
- **MediaPipe Hands**: Real-time hand landmark detection and gesture recognition.
- **Vanilla JavaScript & CSS3**: Zero build step, responsive glassmorphic UI.

## Controls

### Mouse
- **Left Click & Drag**: Rotate smoothly with inertia.
- **Scroll Wheel**: Zoom camera in/out (dynamic range for every planet, including Saturn & Neptune).
- **Single Click (on planet)**: Focus camera on that planet.
- **Double Click (on planet)**: Enter that planet's detail view.
- **Double Click (in detail view)**: Return to Solar System focused on that planet (Moon → Earth).

### Mobile Touch
- **1-Finger Drag**: Rotate smoothly with inertia.
- **2-Finger Pinch**: Zoom camera cleanly in/out.
- **Tap (on planet)**: Focus camera on that planet (tap empty space to unfocus).
- **Double Tap (on planet)**: Enter that planet's detail view.
- **Double Tap (in detail view)**: Return to Solar System focused on that planet (Moon → Earth).
- **Bottom Nav Bar**: Swipe horizontally and tap to jump directly to any body.

### Keyboard
- **`ArrowRight` / `ArrowLeft`**: Next / previous view.
- **`0`–`9`**: Jump directly to a view index (`0` = Solar System, `1` = Sun, etc.).
- **`O`**: Toggle subtle orbit lines (off by default for the clean cinematic look).
- **`R`**: Reset rotation, zoom, and focus.
- **`Escape`**: Clear current planet focus.

### Hand Tracking Gestures (Optional Webcam)
- **Move Palm (Left / Right / Up / Down)**: Rotate view smoothly (mirrored to match preview).
- **Pinch / Open (Thumb + Index)**: Zoom camera cleanly (orbits stay fixed; rotation pauses while fingers move).
- **Thumbs Up — Right Hand**: Next view (hold ~`200ms`, release to re-arm).
- **Thumbs Up — Left Hand**: Previous view (hold ~`200ms`, release to re-arm).

## Project Structure

- `index.html`: Entry point, CDN imports, and responsive HUD markup.
- `style.css`: Glassmorphic UI, safe-area insets, and mobile touch rules.
- `script.js`: GLSL 3D shaders, solar corona, `InstancedMesh` rocky belts, detail view builder, camera/touch/keyboard controls, and MediaPipe hand tracking.

## License

Creative Commons Attribution 4.0 International (CC BY 4.0).
